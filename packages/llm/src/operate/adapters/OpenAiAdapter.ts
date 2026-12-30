import { JsonObject, NaturalSchema } from "@jaypie/types";
import { z } from "zod/v4";

import { type LlmEffort, PROVIDER } from "../../constants.js";
import {
  type LlmEffortMapping,
  type LlmEffortNative,
  logPaperedEffort,
  toOpenAiEffort,
} from "../../util/effort.js";
import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  ConflictError,
  InternalServerError,
  NotFoundError,
  OpenAIClient,
  PermissionDeniedError,
  RateLimitError,
  UnprocessableEntityError,
} from "../../providers/openai/client.js";
import { accumulateOpenAiResponse } from "../../providers/openai/accumulateResponse.js";
import { zodResponseFormat } from "../../providers/openai/responseFormat.js";

// Patterns for OpenAI reasoning models that support extended thinking
const REASONING_MODEL_PATTERNS = [
  /^gpt-[5-9]/, // GPT-5 and above (gpt-5, gpt-5.1, gpt-5.2, gpt-6, etc.)
  /^o\d/, // O-series (o1, o3, o4, o5, etc.)
] as const;

/**
 * Check if a model is a reasoning model that supports extended thinking
 */
function isReasoningModel(model: string): boolean {
  return REASONING_MODEL_PATTERNS.some((pattern) => pattern.test(model));
}
import { Toolkit } from "../../tools/Toolkit.class.js";
import { incompleteStop } from "../loopStop.js";
import {
  LlmHistory,
  LlmMessageType,
  LlmOperateOptions,
  LlmResponseStatus,
  LlmToolResult,
  LlmUsageItem,
} from "../../types/LlmProvider.interface.js";
import {
  LlmStreamChunk,
  LlmStreamChunkType,
} from "../../types/LlmStreamChunk.interface.js";
import {
  isJsonSchema,
  isStrictSchema,
  naturalZodSchema,
  promptCacheKey,
  resolveCache,
} from "../../util/index.js";
import { OpenAIRawResponse } from "../../providers/openai/types.js";
import {
  ClassifiedError,
  ErrorCategory,
  OperateRequest,
  ParsedResponse,
  ProviderToolDefinition,
  StandardToolCall,
  StandardToolResult,
} from "../types.js";
import { isTransientNetworkError } from "../retry/isTransientNetworkError.js";
import { classifyProviderError } from "../../util/classifyProviderError.js";
import { groupHistory, settleStreamedTurn } from "../toolTurn.js";
import {
  BaseProviderAdapter,
  type StreamedRequestOptions,
} from "./ProviderAdapter.interface.js";

//
//
// Constants
//

const RETRYABLE_ERROR_TYPES = [
  APIConnectionError,
  APIConnectionTimeoutError,
  InternalServerError,
];

const NOT_RETRYABLE_ERROR_TYPES = [
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  ConflictError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
  UnprocessableEntityError,
];

// Models known not to accept `temperature`.
// Patterns (not exact names) so dated variants and future releases are covered
// without code changes — OpenAI is removing temperature on newer reasoning
// models.
const MODELS_WITHOUT_TEMPERATURE: RegExp[] = [
  /^gpt-5\.5/, // gpt-5.5 series deprecated temperature
  /^o\d/, // o-series reasoning models (o1, o3, o4, ...)
];

/**
 * Why a Responses API payload stopped short, or undefined when it finished.
 * The API marks a cut-off answer `status: "incomplete"` and names the cause
 * in `incomplete_details.reason` (`max_output_tokens`, `content_filter`).
 */
function incompleteReasonOf(
  response: OpenAIRawResponse | undefined,
): string | undefined {
  if (response?.status !== LlmResponseStatus.Incomplete) return undefined;
  return response.incomplete_details?.reason || LlmResponseStatus.Incomplete;
}

interface StreamedFunctionCall {
  arguments: string;
  callId: string;
  id: string;
  name: string;
}

/** The fields of the stream events that build a function call */
interface FunctionCallEvent {
  delta?: string;
  item?: {
    arguments?: string;
    call_id?: string;
    id?: string;
    name?: string;
    type?: string;
  };
  item_id?: string;
  output_index?: number;
}

/**
 * Whether the model output that closes `items` includes its reasoning. Looks
 * back only as far as the last user message or tool result.
 */
function endsWithReasoning(items: unknown[]): boolean {
  for (const item of [...items].reverse()) {
    const { role, type } = item as { role?: string; type?: string };
    if (type === "reasoning") return true;
    if (type !== LlmMessageType.FunctionCall && role !== "assistant") {
      return false;
    }
  }
  return false;
}

function isTemperatureDeprecationError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if (
    !(error instanceof BadRequestError) &&
    (error as { status?: number }).status !== 400
  ) {
    return false;
  }
  const messages = [
    (error as { message?: string }).message,
    (error as { error?: { message?: string } }).error?.message,
  ].filter((m): m is string => typeof m === "string");
  return messages.some((m) => m.toLowerCase().includes("temperature"));
}

//
//
// Main
//

/**
 * OpenAiAdapter implements the ProviderAdapter interface for OpenAI's API.
 * It handles request building, response parsing, and error classification
 * specific to OpenAI's Responses API.
 */
export class OpenAiAdapter extends BaseProviderAdapter {
  readonly name = PROVIDER.OPENAI.NAME;
  readonly defaultModel = PROVIDER.OPENAI.DEFAULT;

  // Session-level cache of models observed to reject `temperature` at runtime.
  // Populated by executeRequest on 400 errors so repeat calls skip the param.
  private runtimeNoTemperatureModels = new Set<string>();

  rememberModelRejectsTemperature(model: string): void {
    this.runtimeNoTemperatureModels.add(model);
  }

  clearRuntimeNoTemperatureModels(): void {
    this.runtimeNoTemperatureModels.clear();
  }

  private supportsTemperature(model: string): boolean {
    if (this.runtimeNoTemperatureModels.has(model)) return false;
    return !MODELS_WITHOUT_TEMPERATURE.some((pattern) => pattern.test(model));
  }

  /** Whether `reasoning.effort` may be sent for this model. Overridden by xAI. */
  protected supportsReasoningEffort(model: string): boolean {
    return isReasoningModel(model);
  }

  /**
   * Whether to request `reasoning.summary: "auto"` for this model so reasoning
   * text can be extracted from the response. OpenAI gates this on its own
   * `gpt-5+` / o-series patterns; OpenAI-compatible subclasses whose reasoning
   * models carry other names override it.
   */
  protected supportsReasoningSummary(model: string): boolean {
    return isReasoningModel(model);
  }

  /**
   * Whether to emit `prompt_cache_key` (OpenAI Responses API). Overridable by
   * OpenAI-compatible subclasses whose backend rejects the field.
   */
  protected supportsPromptCacheKey(): boolean {
    return true;
  }

  /**
   * Whether function tools may carry `strict`. Overridable by
   * OpenAI-compatible subclasses whose backend does not document the field.
   */
  protected supportsToolStrict(): boolean {
    return true;
  }

  /** Translate a normalized effort to this provider's `reasoning.effort` value. */
  protected mapReasoningEffort(
    effort: LlmEffort,
    model: string,
  ): LlmEffortMapping {
    return toOpenAiEffort(effort, { model });
  }

  resolveEffort(
    effort: LlmEffort,
    { model }: { model: string },
  ): LlmEffortNative | undefined {
    if (!this.supportsReasoningEffort(model)) return undefined;
    const mapping = this.mapReasoningEffort(effort, model);
    return { mapping, native: { reasoning: { effort: mapping.value } } };
  }

  //
  // Request Building
  //

  buildRequest(request: OperateRequest): unknown {
    const model = request.model || this.defaultModel;
    const openaiRequest: Record<string, unknown> = {
      model,
      input: this.sanitizeInputItems(request.messages, { model }),
    };

    if (request.user) {
      openaiRequest.user = request.user;
    }

    if (request.instructions) {
      openaiRequest.instructions = request.instructions;
    }

    if (request.tools && request.tools.length > 0) {
      // When `strict` is omitted, Responses normalizes the schema into strict
      // mode, which makes optional parameters required. Opt out unless the
      // schema has nothing optional to lose; those omit the field rather than
      // send `true`, which rejects any keyword outside the strict subset.
      openaiRequest.tools = request.tools.map((tool) => ({
        type: "function",
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
        ...(this.supportsToolStrict() &&
          !isStrictSchema(tool.parameters) && { strict: false }),
      }));
    }

    if (request.format) {
      openaiRequest.text = {
        format: request.format,
      };
    }

    // Enable reasoning summary for reasoning models (o1, o3, etc.)
    // This allows us to extract reasoning text from the response
    if (this.supportsReasoningSummary(model)) {
      openaiRequest.reasoning = {
        summary: "auto",
      };
    }

    // OpenAI prompt caching is automatic (prefix-based). Setting a stable
    // prompt_cache_key routes repeat traffic to the same cache across
    // instances. Keyed on the stable prefix only (system + instructions +
    // tools + model), never the volatile user turn.
    if (this.supportsPromptCacheKey() && resolveCache(request.cache).enabled) {
      openaiRequest.prompt_cache_key = promptCacheKey(
        JSON.stringify([
          model,
          request.system ?? "",
          request.instructions ?? "",
          request.tools ?? [],
        ]),
      );
    }

    if (request.providerOptions) {
      Object.assign(openaiRequest, request.providerOptions);
    }

    // Normalized reasoning effort -> reasoning.effort (merged so the
    // summary:auto above survives). First-class effort wins over providerOptions.
    const effort = request.effort
      ? this.resolveEffort(request.effort, { model })
      : undefined;
    if (request.effort && effort) {
      logPaperedEffort({
        mapping: effort.mapping,
        model,
        provider: this.name,
        requested: request.effort,
      });
      const existingReasoning =
        (openaiRequest.reasoning as Record<string, unknown> | undefined) ?? {};
      openaiRequest.reasoning = {
        ...existingReasoning,
        ...(effort.native.reasoning as JsonObject),
      };
    }

    // First-class temperature takes precedence over providerOptions
    if (request.temperature !== undefined) {
      openaiRequest.temperature = request.temperature;
    }

    // Strip temperature for models that don't support it (denylist + runtime cache)
    if (
      openaiRequest.temperature !== undefined &&
      !this.supportsTemperature(openaiRequest.model as string)
    ) {
      delete openaiRequest.temperature;
    }

    return openaiRequest;
  }

  formatTools(
    toolkit: Toolkit,
    _outputSchema?: JsonObject,
  ): ProviderToolDefinition[] {
    return toolkit.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters as JsonObject,
    }));
  }

  formatOutputSchema(
    schema: JsonObject | NaturalSchema | z.ZodType,
  ): JsonObject {
    // Check if schema is already a JsonObject with type "json_schema"
    if (
      typeof schema === "object" &&
      schema !== null &&
      !Array.isArray(schema) &&
      (schema as JsonObject).type === "json_schema"
    ) {
      return schema as JsonObject;
    }

    // Bare JSON Schema node: `{ type: "object", properties: {...} }`
    // Skip the zod round-trip and use it directly (still needs the
    // additionalProperties + envelope treatment below).
    let jsonSchema: Record<string, unknown>;
    let name = "response";
    let strict = true;
    if (isJsonSchema(schema)) {
      jsonSchema = { ...structuredClone(schema) };
      delete jsonSchema.$schema;
    } else {
      // Convert NaturalSchema to Zod schema if needed
      const zodSchema =
        schema instanceof z.ZodType
          ? schema
          : naturalZodSchema(schema as NaturalSchema);

      const responseFormat = zodResponseFormat(zodSchema as any, "response");
      // Re-spread to drop zod v4's non-enumerable `~standard` Standard-Schema
      // interop marker, then strip `$schema`: OpenAI's strict json_schema subset
      // does not recognize the draft-2020-12 `$schema` keyword, and shipping it
      // can leave strict structured-output enforcement silently disabled (the
      // model then free-forms, omitting required fields and corrupting keys).
      // Mirrors the OpenRouter adapter's sanitization.
      jsonSchema = {
        ...(z.toJSONSchema(zodSchema) as Record<string, unknown>),
      };
      delete jsonSchema.$schema;
      name = responseFormat.json_schema.name;
      strict = responseFormat.json_schema.strict as boolean;
    }

    // OpenAI requires additionalProperties to be false on all objects
    const checks = [jsonSchema];
    while (checks.length > 0) {
      const current = checks[0] as Record<string, unknown>;
      if (current.type === "object") {
        current.additionalProperties = false;
      }
      Object.keys(current).forEach((key) => {
        if (typeof current[key] === "object" && current[key] !== null) {
          checks.push(current[key] as Record<string, unknown>);
        }
      });
      checks.shift();
    }

    return {
      name,
      schema: jsonSchema as JsonObject,
      strict,
      type: "json_schema",
    };
  }

  //
  // API Execution
  //

  async executeRequest(
    client: unknown,
    request: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const openai = client as OpenAIClient;
    return this.sendRequest({
      request: request as Record<string, unknown>,
      send: (params) =>
        openai.responses.create(params, signal ? { signal } : undefined),
      signal,
    });
  }

  /**
   * Same request as `executeRequest`, sent with `stream: true` and settled
   * from the terminal event, which carries the full response object.
   */
  async executeStreamedRequest(
    client: unknown,
    request: unknown,
    signal?: AbortSignal,
    { onActivity }: StreamedRequestOptions = {},
  ): Promise<unknown> {
    const openai = client as OpenAIClient;
    return this.sendRequest({
      request: request as Record<string, unknown>,
      send: async (params) =>
        accumulateOpenAiResponse(
          await openai.responses.create(
            { ...params, stream: true as const },
            signal ? { signal } : undefined,
          ),
          { onActivity },
        ),
      signal,
    });
  }

  /**
   * Send a request over the given transport. A rejected `temperature` is
   * remembered and the request retried without it, on either transport.
   */
  private async sendRequest({
    request: openaiRequest,
    send,
    signal,
  }: {
    request: Record<string, unknown>;
    send: (params: Record<string, unknown>) => Promise<unknown>;
    signal?: AbortSignal;
  }): Promise<unknown> {
    try {
      return await send(openaiRequest);
    } catch (error) {
      if (signal?.aborted) return undefined;

      // If the model rejected `temperature`, cache it and retry without the param
      if (
        openaiRequest.temperature !== undefined &&
        isTemperatureDeprecationError(error)
      ) {
        this.rememberModelRejectsTemperature(openaiRequest.model as string);
        const retryRequest = { ...openaiRequest };
        delete retryRequest.temperature;
        return await send(retryRequest);
      }

      throw error;
    }
  }

  async *executeStreamRequest(
    client: unknown,
    request: unknown,
    signal?: AbortSignal,
  ): AsyncIterable<LlmStreamChunk> {
    const openai = client as OpenAIClient;
    const baseRequest = request as Record<string, unknown>;
    const streamRequest = {
      ...baseRequest,
      stream: true as const,
    };

    const stream = await openai.responses.create(
      streamRequest,
      signal ? { signal } : undefined,
    );

    // Calls being built. Parallel calls can be open at once (Meta opens every
    // call before finishing the first), so each event finds its own.
    const openCalls = new Map<unknown, StreamedFunctionCall>();
    const keyOf = ({ item, item_id, output_index }: FunctionCallEvent) =>
      output_index ?? item_id ?? item?.id ?? [...openCalls.keys()].pop();

    // Track usage for final chunk. The Responses API ends on a settled event
    // (`response.completed`/`response.incomplete`) with no `[DONE]`, so the
    // done chunk follows the stream's end.
    let usageResponse: OpenAIRawResponse | undefined;
    const model = (baseRequest.model as string) || this.defaultModel;

    // Cast to async iterable - when stream: true, this is always a Stream<ResponseStreamEvent>
    const asyncStream = stream as AsyncIterable<Record<string, unknown>>;
    // Kept so a tool turn can be rebuilt whole, reasoning items included
    const events: Record<string, unknown>[] = [];
    let calledTool = false;

    for await (const event of asyncStream) {
      events.push(event);
      const eventType = event.type as string;

      if (eventType === "response.output_text.delta") {
        // Text content delta
        const delta = (event as { delta?: string }).delta;
        if (delta) {
          yield {
            type: LlmStreamChunkType.Text,
            content: delta,
          };
        }
      } else if (eventType === "response.function_call_arguments.delta") {
        const { delta } = event as FunctionCallEvent;
        const call = openCalls.get(keyOf(event));
        if (delta && call) {
          call.arguments += delta;
        }
      } else if (eventType === "response.output_item.added") {
        const { item } = event as FunctionCallEvent;
        if (item?.type === LlmMessageType.FunctionCall) {
          openCalls.set(keyOf(event) ?? openCalls.size, {
            arguments: "",
            callId: item.call_id || "",
            id: item.id || "",
            name: item.name || "",
          });
        }
      } else if (eventType === "response.output_item.done") {
        const { item } = event as FunctionCallEvent;
        const key = keyOf(event);
        const call = openCalls.get(key);
        if (
          call &&
          (!item?.type || item.type === LlmMessageType.FunctionCall)
        ) {
          openCalls.delete(key);
          calledTool = true;
          yield {
            type: LlmStreamChunkType.ToolCall,
            toolCall: {
              id: call.callId,
              name: call.name,
              arguments: call.arguments || item?.arguments || "{}",
              // Preserve the item ID (fc_...) separately from call_id (call_...)
              // OpenAI Responses API requires both with correct prefixes
              metadata: { itemId: call.id },
            },
          };
        }
      } else if (
        eventType === "response.completed" ||
        eventType === "response.incomplete"
      ) {
        // Response settled - extract final usage; an incomplete response
        // (output token ceiling, content filter) also reports why it stopped
        const response = (event as { response?: OpenAIRawResponse }).response;
        if (response?.usage) {
          usageResponse = response;
        }
        const incompleteReason = incompleteReasonOf(response);
        if (incompleteReason) {
          yield {
            type: LlmStreamChunkType.Error,
            error: incompleteStop(incompleteReason),
          };
        }
      }
    }

    const nativeTurn = calledTool
      ? await settleStreamedTurn({
          accumulate: async (replay) =>
            this.responseToNativeTurn(await accumulateOpenAiResponse(replay)),
          events,
        })
      : undefined;

    yield {
      type: LlmStreamChunkType.Done,
      ...(nativeTurn ? { nativeTurn } : {}),
      usage: [this.extractUsage(usageResponse ?? {}, model)],
    };
  }

  //
  // Response Parsing
  //

  parseResponse(
    response: unknown,
    options?: LlmOperateOptions,
  ): ParsedResponse {
    const openaiResponse = response as OpenAIRawResponse;

    const content = this.extractContent(openaiResponse, options);
    const hasToolCalls = this.hasToolCalls(openaiResponse);

    return {
      content,
      hasToolCalls,
      incompleteReason: incompleteReasonOf(openaiResponse),
      stopReason: openaiResponse.status as string | undefined,
      usage: this.extractUsage(
        openaiResponse,
        options?.model || this.defaultModel,
      ),
      raw: openaiResponse,
    };
  }

  extractToolCalls(response: unknown): StandardToolCall[] {
    const openaiResponse = response as OpenAIRawResponse;
    const toolCalls: StandardToolCall[] = [];

    if (!openaiResponse.output || !Array.isArray(openaiResponse.output)) {
      return toolCalls;
    }

    for (const output of openaiResponse.output) {
      if (output.type === LlmMessageType.FunctionCall) {
        toolCalls.push({
          callId: output.call_id,
          name: output.name,
          arguments: output.arguments,
          raw: output,
        });
      }
    }

    return toolCalls;
  }

  extractUsage(response: unknown, model: string): LlmUsageItem {
    const openaiResponse = response as OpenAIRawResponse;

    if (!openaiResponse.usage) {
      return {
        input: 0,
        output: 0,
        reasoning: 0,
        total: 0,
        provider: this.name,
        model,
      };
    }

    const cachedTokens =
      openaiResponse.usage.input_tokens_details?.cached_tokens;
    return {
      input: openaiResponse.usage.input_tokens || 0,
      output: openaiResponse.usage.output_tokens || 0,
      reasoning:
        openaiResponse.usage.output_tokens_details?.reasoning_tokens || 0,
      total: openaiResponse.usage.total_tokens || 0,
      ...(cachedTokens !== undefined ? { cacheRead: cachedTokens } : {}),
      provider: this.name,
      model,
    };
  }

  //
  // Tool Result Handling
  //

  formatToolResult(
    toolCall: StandardToolCall,
    result: StandardToolResult,
  ): LlmToolResult {
    return {
      call_id: toolCall.callId,
      output: result.output,
      type: LlmMessageType.FunctionCallOutput,
    };
  }

  appendToolResult(
    request: unknown,
    toolCall: StandardToolCall,
    result: StandardToolResult,
  ): unknown {
    const openaiRequest = request as Record<string, unknown>;
    const input = openaiRequest.input as unknown[];

    // Note: The function_call item has already been added via responseToNativeTurn
    // which is called before processing tool calls. This includes any required
    // reasoning items that precede the function_call.

    // Add only the function call result
    input.push({
      call_id: toolCall.callId,
      output: result.output,
      type: LlmMessageType.FunctionCallOutput,
    });

    return openaiRequest;
  }

  //
  // History Management
  //

  responseToHistoryItems(response: unknown): LlmHistory {
    const openaiResponse = response as OpenAIRawResponse;
    const historyItems: LlmHistory = [];

    if (!openaiResponse.output || !Array.isArray(openaiResponse.output)) {
      return historyItems;
    }

    // Include all output items, including reasoning items
    // OpenAI requires reasoning items to be present when a function_call references them
    for (const output of openaiResponse.output) {
      historyItems.push(output);
    }

    return historyItems;
  }

  //
  // Error Classification
  //

  classifyError(error: unknown): ClassifiedError {
    // Shared first pass: retryable structured-output timeouts (#422),
    // quota exhaustion, and billing failures classify the same across providers.
    const shared = classifyProviderError(error);
    if (shared) return shared;

    // Check for rate limit error
    if (error instanceof RateLimitError) {
      return {
        error,
        category: ErrorCategory.RateLimit,
        shouldRetry: false, // Rate limit requires waiting, not immediate retry
        suggestedDelayMs: 60000, // 1 minute default
      };
    }

    // Check for retryable errors
    for (const ErrorType of RETRYABLE_ERROR_TYPES) {
      if (error instanceof ErrorType) {
        return {
          error,
          category: ErrorCategory.Retryable,
          shouldRetry: true,
        };
      }
    }

    // Check for non-retryable errors
    for (const ErrorType of NOT_RETRYABLE_ERROR_TYPES) {
      if (error instanceof ErrorType) {
        return {
          error,
          category: ErrorCategory.Unrecoverable,
          shouldRetry: false,
        };
      }
    }

    // Check for transient network errors (ECONNRESET, etc.)
    if (isTransientNetworkError(error)) {
      return {
        error,
        category: ErrorCategory.Retryable,
        shouldRetry: true,
      };
    }

    // Unknown error - treat as potentially retryable
    return {
      error,
      category: ErrorCategory.Unknown,
      shouldRetry: true,
    };
  }

  //
  // Provider-Specific Features
  //

  isComplete(response: unknown): boolean {
    const openaiResponse = response as OpenAIRawResponse;

    // Check if there are any function calls in the output
    if (!openaiResponse.output || !Array.isArray(openaiResponse.output)) {
      return true;
    }

    for (const output of openaiResponse.output) {
      if (output.type === LlmMessageType.FunctionCall) {
        return false;
      }
    }

    return true;
  }

  //
  // Private Helpers
  //

  /**
   * Convert history to Responses API input items. A recorded tool turn is
   * replayed as the output items the model produced. Fields the API does not
   * accept are stripped to prevent 400 "Unknown parameter" errors.
   */
  private sanitizeInputItems(
    messages: LlmHistory,
    { model }: { model: string },
  ): unknown[] {
    const items: unknown[] = [];
    for (const group of groupHistory(messages, {
      model,
      provider: this.name,
    })) {
      if (group.kind === "message") {
        items.push(group.message);
      } else if (group.kind === "outputs") {
        // function_call_output only accepts: type, call_id, output, id, status
        for (const { call_id, id, output, status, type } of group.outputs) {
          items.push({
            type,
            call_id,
            output,
            ...(id ? { id } : {}),
            ...(status ? { status } : {}),
          });
        }
      } else if (group.native) {
        items.push(...group.native);
      } else {
        // An item id ties a call to the reasoning item stored beside it, and
        // the API rejects one without the other
        const hasReasoning = endsWithReasoning(items);
        for (const {
          nativeTurn: _nativeTurn,
          thoughtSignature: _thoughtSignature,
          ...call
        } of group.calls) {
          if (!hasReasoning) delete call.id;
          items.push(call);
        }
      }
    }
    return items;
  }

  dropReasoning(request: unknown): boolean {
    const openaiRequest = request as { input: Record<string, unknown>[] };
    const kept = openaiRequest.input.filter(({ type }) => type !== "reasoning");
    if (kept.length === openaiRequest.input.length) return false;
    openaiRequest.input = kept.map((item) => {
      const { id: _id, ...rest } = item;
      return rest;
    });
    return true;
  }

  private hasToolCalls(response: OpenAIRawResponse): boolean {
    if (!response.output || !Array.isArray(response.output)) {
      return false;
    }

    return response.output.some(
      (output) => output.type === LlmMessageType.FunctionCall,
    );
  }

  private extractContent(
    response: OpenAIRawResponse,
    options?: LlmOperateOptions,
  ): string | JsonObject | undefined {
    if (!response.output || !Array.isArray(response.output)) {
      return undefined;
    }

    for (const output of response.output) {
      if (output.type === LlmMessageType.Message) {
        if (
          output.content?.[0] &&
          output.content[0].type === LlmMessageType.OutputText
        ) {
          const rawContent = output.content[0].text;

          // If format is provided, try to parse the content as JSON
          if (options?.format && typeof rawContent === "string") {
            try {
              return JSON.parse(rawContent);
            } catch {
              // If parsing fails, return the original string
              return rawContent;
            }
          }

          return rawContent;
        }
      }

      // Skip reasoning and function call items when extracting content
      if (
        output.type === "reasoning" ||
        output.type === LlmMessageType.FunctionCall
      ) {
        continue;
      }
    }

    return undefined;
  }
}

// Export singleton instance
export const openAiAdapter = new OpenAiAdapter();
