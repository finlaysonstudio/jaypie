import { log } from "@jaypie/logger";
import { JsonObject, NaturalSchema } from "@jaypie/types";
import { z } from "zod/v4";

import { type LlmEffort, PROVIDER } from "../../constants.js";
import {
  type LlmEffortNative,
  logPaperedEffort,
  toGeminiThinkingBudget,
  toGeminiThinkingLevel,
} from "../../util/effort.js";
import { Toolkit } from "../../tools/Toolkit.class.js";
import {
  INCOMPLETE_STOP_REASONS,
  incompleteReasonFrom,
} from "../incompleteReason.js";
import { incompleteStop } from "../loopStop.js";
import {
  LlmHistory,
  LlmMessageRole,
  LlmMessageType,
  LlmOperateOptions,
  LlmOutputMessage,
  LlmUsageItem,
} from "../../types/LlmProvider.interface.js";
import {
  LlmStreamChunk,
  LlmStreamChunkType,
} from "../../types/LlmStreamChunk.interface.js";
import {
  isJsonSchema,
  jsonSchemaToOpenApi3,
  naturalZodSchema,
  resolveMaxOutputTokens,
} from "../../util/index.js";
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
import {
  appendInstructions,
  groupHistory,
  parseCallArguments,
  settleStreamedTurn,
} from "../toolTurn.js";
import { accumulateGoogleResponse } from "../../providers/google/accumulateResponse.js";
import {
  GenerateContentParams,
  GoogleClient,
} from "../../providers/google/client.js";
import {
  BaseProviderAdapter,
  type StreamedRequestOptions,
} from "./ProviderAdapter.interface.js";
import {
  GeminiContent,
  GeminiErrorInfo,
  GeminiFunctionCall,
  GeminiFunctionDeclaration,
  GeminiPart,
  GeminiRawResponse,
  GeminiRequest,
  GeminiUsageMetadata,
} from "../../providers/google/types.js";

//
//
// Constants
//

const STRUCTURED_OUTPUT_TOOL_NAME = "structured_output";

// Gemini 3 and 4 families support combining tools (function calling) with
// native structured output via `responseJsonSchema`. Earlier Gemini families
// (including 2.5 thinking) do not support the combo and fall back to the
// legacy `structured_output` fake-tool emulation.
// Gemini Helium belongs to the Gemini 4 line despite carrying no "4" in its id.
const GEMINI_3_PATTERN = /^gemini-([34]|helium)/;

// Gemini 4 takes the same `thinkingLevel` enum as 3.x but rejects MINIMAL.
const GEMINI_4_PATTERN = /^gemini-4/;

// Models whose thinkingLevel ladder reaches XHIGH (Gemini thinking docs,
// verified 2026-12-21). gemini-4-carbon and Gemini 3.x top out at HIGH.
const GEMINI_XHIGH_PATTERN = /^gemini-(4-(neon|hydrogen)|helium)/;

// Reasoning-effort control differs by generation: Gemini 3.x takes the
// `thinkingLevel` enum, Gemini 2.5 takes an integer `thinkingBudget`. Sending
// the wrong one errors, and models outside these families have no thinking
// control, so effort is only applied when one of these matches.
const GEMINI_25_PATTERN = /^gemini-2\.5/;

/**
 * Detect 4xx errors that indicate the model itself does not support the
 * `responseJsonSchema` + tools combo. Triggers the runtime fallback to the
 * fake-tool emulation path. Other 400s propagate.
 */
function isStructuredOutputComboUnsupportedError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as {
    status?: number;
    code?: number;
    message?: string;
    error?: { message?: string };
  };
  const status = err.status ?? err.code;
  if (status !== 400) return false;
  const messages = [err.message, err.error?.message].filter(
    (m): m is string => typeof m === "string",
  );
  return messages.some((m) =>
    /response[_ ]?json[_ ]?schema|response[_ ]?schema|response[_ ]?mime|function[_ ]?call|tools/i.test(
      m,
    ),
  );
}

// Gemini uses HTTP status codes for error classification
// Documented at: https://ai.google.dev/api/rest/v1beta/Status
const RETRYABLE_STATUS_CODES = [
  408, // Request Timeout
  429, // Too Many Requests (Rate Limit)
  500, // Internal Server Error
  502, // Bad Gateway
  503, // Service Unavailable
  504, // Gateway Timeout
];

const NOT_RETRYABLE_STATUS_CODES = [
  400, // Bad Request
  401, // Unauthorized
  403, // Forbidden
  404, // Not Found
  409, // Conflict
  422, // Unprocessable Entity
];

//
//
// Helpers
//

/**
 * Gemini's `functionResponse.response` is a protobuf Struct, which only
 * accepts plain objects. Some models accept scalars silently and others
 * reject them, so any other value is wrapped in `{ result: value }`.
 */
function toResponseStruct(output: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    return { result: output };
  }
  return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : { result: parsed };
}

//
//
// Main
//

/**
 * GoogleAdapter implements the ProviderAdapter interface for Google's Gemini API.
 * It handles request building, response parsing, and error classification
 * specific to Gemini's generateContent API.
 */
export class GoogleAdapter extends BaseProviderAdapter {
  readonly name = PROVIDER.GOOGLE.NAME;
  readonly defaultModel = PROVIDER.GOOGLE.DEFAULT;

  /**
   * Gemini 3.x and 4 take the `thinkingLevel` enum, 2.5 an integer
   * `thinkingBudget`; other models have no thinking control.
   */
  resolveEffort(
    effort: LlmEffort,
    { model }: { model: string },
  ): LlmEffortNative | undefined {
    if (GEMINI_3_PATTERN.test(model)) {
      const mapping = toGeminiThinkingLevel(effort, {
        minimal: !GEMINI_4_PATTERN.test(model),
        xhigh: GEMINI_XHIGH_PATTERN.test(model),
      });
      return {
        mapping,
        native: { thinkingConfig: { thinkingLevel: mapping.value } },
      };
    }
    if (GEMINI_25_PATTERN.test(model)) {
      const mapping = toGeminiThinkingBudget(effort);
      return {
        mapping,
        native: { thinkingConfig: { thinkingBudget: mapping.value } },
      };
    }
    return undefined;
  }

  // Gemini can answer a format request with prose — on the legacy path because
  // structured output rides the structured_output tool emulation, and on the
  // native path because compliance is still a model decision. Opt in to
  // OperateLoop's corrective retry turn so a prose answer is re-asked rather
  // than returned to the caller as a string.
  override readonly supportsStructuredOutputRetry = true;

  // Session-level cache of Gemini 3 models observed to reject the native
  // `responseJsonSchema` + tools combo. When a model is in this set,
  // buildRequest engages the legacy fake-tool path instead.
  private runtimeNoStructuredOutputComboModels = new Set<string>();

  rememberModelRejectsStructuredOutputCombo(model: string): void {
    this.runtimeNoStructuredOutputComboModels.add(model);
  }

  clearRuntimeNoStructuredOutputComboModels(): void {
    this.runtimeNoStructuredOutputComboModels.clear();
  }

  private supportsStructuredOutputCombo(model: string): boolean {
    if (this.runtimeNoStructuredOutputComboModels.has(model)) return false;
    return GEMINI_3_PATTERN.test(model);
  }

  //
  // Request Building
  //

  buildRequest(request: OperateRequest): GeminiRequest {
    // Convert messages to Gemini format (Content[])
    const contents: GeminiContent[] = this.convertMessagesToContents(
      request.messages,
      { model: request.model || this.defaultModel, system: request.system },
    );

    const geminiRequest: GeminiRequest = {
      model: request.model || this.defaultModel,
      contents,
    };

    // Add system instruction if provided
    if (request.system) {
      geminiRequest.config = {
        ...geminiRequest.config,
        systemInstruction: request.system,
      };
    }

    appendInstructions(contents, request);

    // On a corrective retry turn (the model answered a format request with
    // prose), offer only the structured_output tool so the demanded call is the
    // sole option — the caller's own tools are withheld for this turn.
    const isStructuredOutputRetry = Boolean(
      request.structuredOutputRetry && request.format,
    );
    const hasUserTools =
      !isStructuredOutputRetry && !!(request.tools && request.tools.length > 0);
    const useNativeCombo =
      Boolean(request.format) &&
      hasUserTools &&
      this.supportsStructuredOutputCombo(geminiRequest.model);

    // When tools+format are combined and the model does not support the native
    // combo, inject the legacy `structured_output` fake tool here so the model
    // is forced to call it before its final answer.
    const allTools: ProviderToolDefinition[] =
      request.tools && !isStructuredOutputRetry ? [...request.tools] : [];
    if (request.format && (isStructuredOutputRetry || !useNativeCombo)) {
      if (hasUserTools) {
        log.debug(
          `[GoogleAdapter] Using legacy structured_output tool fallback for model ${geminiRequest.model}; native responseJsonSchema + tools combo is only available on Gemini 3.`,
        );
      }
      if (isStructuredOutputRetry || hasUserTools) {
        allTools.push({
          name: STRUCTURED_OUTPUT_TOOL_NAME,
          description:
            "Output a structured JSON object, " +
            "use this before your final response to give structured outputs to the user",
          parameters: request.format,
        });
      }
    }

    // Gemini rejects JSON Schema keywords outside its OpenAPI 3.0 subset
    // (e.g., the `additionalProperties` Zod always emits), failing the whole
    // request, so tool parameters are converted like `responseSchema`
    if (allTools.length > 0) {
      const functionDeclarations: GeminiFunctionDeclaration[] = allTools.map(
        (tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: jsonSchemaToOpenApi3(tool.parameters),
        }),
      );

      geminiRequest.config = {
        ...geminiRequest.config,
        tools: [{ functionDeclarations }],
      };
    }

    // Native structured output: send schema as `responseJsonSchema`
    // (or `responseSchema` for Gemini 2.5+ no-tools path). The legacy
    // fake-tool emulation only runs when format+tools is combined on a model
    // that doesn't support the native combo.
    // A corrective retry turn is deliberately tool-only: the loop's corrective
    // message demands a structured_output call, so sending the schema natively
    // as well would give the model two contradictory ways to answer.
    const wantsNativeStructured =
      Boolean(request.format) &&
      !isStructuredOutputRetry &&
      (!hasUserTools || useNativeCombo);

    if (wantsNativeStructured) {
      const useJsonSchema =
        useNativeCombo || request.providerOptions?.useJsonSchema === true;

      if (useJsonSchema) {
        geminiRequest.config = {
          ...geminiRequest.config,
          responseMimeType: "application/json",
          responseJsonSchema: request.format,
        };
      } else {
        geminiRequest.config = {
          ...geminiRequest.config,
          responseMimeType: "application/json",
          responseSchema: jsonSchemaToOpenApi3(request.format!),
        };
      }
    }

    // Legacy fake-tool path needs a system-prompt nudge so the model actually
    // calls the synthetic tool before its final answer.
    if (request.format && hasUserTools && !useNativeCombo) {
      const structuredOutputInstruction =
        "IMPORTANT: Before providing your final response, you MUST use the structured_output tool " +
        "to output your answer in the required JSON format.";

      const existingSystem = geminiRequest.config?.systemInstruction || "";
      geminiRequest.config = {
        ...geminiRequest.config,
        systemInstruction: existingSystem
          ? `${existingSystem}\n\n${structuredOutputInstruction}`
          : structuredOutputInstruction,
      };
    }

    // Default output ceiling: Google's own default (8,192) silently
    // truncates long generations, so resolve to the model maximum (capped
    // for non-streaming); providerOptions below override
    const maxOutputTokens = resolveMaxOutputTokens(geminiRequest.model, {
      stream: request.stream,
    });
    if (maxOutputTokens !== undefined) {
      geminiRequest.config = {
        ...geminiRequest.config,
        maxOutputTokens,
      };
    }

    // Add provider-specific options
    if (request.providerOptions) {
      geminiRequest.config = {
        ...geminiRequest.config,
        ...request.providerOptions,
      };
    }

    // Normalized reasoning effort -> thinkingConfig. Gemini 3.x uses the
    // thinkingLevel enum; 2.5 uses an integer thinkingBudget. Merged so a
    // providerOptions.thinkingConfig survives; first-class effort wins.
    if (request.effort) {
      const model = geminiRequest.model;
      const effort = this.resolveEffort(request.effort, { model });
      if (effort) {
        logPaperedEffort({
          mapping: effort.mapping,
          model,
          provider: this.name,
          requested: request.effort,
        });
        geminiRequest.config = {
          ...geminiRequest.config,
          thinkingConfig: {
            ...geminiRequest.config?.thinkingConfig,
            ...(effort.native.thinkingConfig as {
              thinkingBudget?: number;
              thinkingLevel?: string;
            }),
          },
        };
      }
    }

    // First-class temperature takes precedence over providerOptions
    if (request.temperature !== undefined) {
      geminiRequest.config = {
        ...geminiRequest.config,
        temperature: request.temperature,
      };
    }

    return geminiRequest;
  }

  formatTools(
    toolkit: Toolkit,
    // outputSchema is part of the interface contract but Gemini now handles
    // structured output via `responseJsonSchema`/`responseSchema` (or the
    // legacy fake-tool injected in buildRequest as a fallback). We no longer
    // inject a synthetic structured-output tool here.

    _outputSchema?: JsonObject,
  ): ProviderToolDefinition[] {
    return toolkit.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: {
        ...tool.parameters,
        type: "object",
      } as JsonObject,
    }));
  }

  formatOutputSchema(
    schema: JsonObject | NaturalSchema | z.ZodType,
  ): JsonObject {
    let jsonSchema: JsonObject;

    // Check if schema is already a JsonObject — either the OpenAI-style
    // `{ type: "json_schema", ... }` envelope or a bare `{ type: "object", properties }` node
    if (
      (typeof schema === "object" &&
        schema !== null &&
        !Array.isArray(schema) &&
        (schema as JsonObject).type === "json_schema") ||
      isJsonSchema(schema)
    ) {
      jsonSchema = structuredClone(schema) as JsonObject;
      jsonSchema.type = "object";
    } else {
      // Convert NaturalSchema to JSON schema through Zod
      const zodSchema =
        schema instanceof z.ZodType
          ? schema
          : naturalZodSchema(schema as NaturalSchema);
      jsonSchema = z.toJSONSchema(zodSchema) as JsonObject;
    }

    return jsonSchemaToOpenApi3(jsonSchema);
  }

  //
  // API Execution
  //

  async executeRequest(
    client: unknown,
    request: unknown,
    signal?: AbortSignal,
  ): Promise<GeminiRawResponse> {
    const genAI = client as GoogleClient;
    return this.sendRequest({
      request: request as GeminiRequest,
      send: async (params) =>
        (await genAI.models.generateContent(
          params,
          signal ? { signal } : undefined,
        )) as unknown as GeminiRawResponse,
      signal,
    });
  }

  /**
   * Same request as `executeRequest`, sent to `streamGenerateContent` and
   * merged back into the response `generateContent` returns.
   */
  async executeStreamedRequest(
    client: unknown,
    request: unknown,
    signal?: AbortSignal,
    { onActivity }: StreamedRequestOptions = {},
  ): Promise<GeminiRawResponse> {
    const genAI = client as GoogleClient;
    return this.sendRequest({
      request: request as GeminiRequest,
      send: async (params) =>
        accumulateGoogleResponse(
          await genAI.models.generateContentStream(
            params,
            signal ? { signal } : undefined,
          ),
          { onActivity },
        ),
      signal,
    });
  }

  /**
   * Send a request over the given transport. A Gemini 3 model that rejects
   * the native responseJsonSchema + tools combo is remembered and the
   * request retried through the fake-tool emulation, on either transport.
   */
  private async sendRequest({
    request: geminiRequest,
    send,
    signal,
  }: {
    request: GeminiRequest;
    send: (params: GenerateContentParams) => Promise<GeminiRawResponse>;
    signal?: AbortSignal;
  }): Promise<GeminiRawResponse> {
    const wantsNativeCombo =
      !!geminiRequest.config?.responseJsonSchema &&
      !!geminiRequest.config?.tools;
    // Cast config to any to bypass strict type checking between our internal
    // types and the client's types. The API validates at runtime.
    const toParams = (params: GeminiRequest): GenerateContentParams => ({
      model: params.model,
      contents: params.contents as any,
      config: params.config as any,
    });

    try {
      return await send(toParams(geminiRequest));
    } catch (error) {
      if (signal?.aborted) return undefined as unknown as GeminiRawResponse;

      // If the model rejected the native responseJsonSchema + tools combo,
      // cache it and retry with the legacy fake-tool emulation path.
      if (wantsNativeCombo && isStructuredOutputComboUnsupportedError(error)) {
        const model = geminiRequest.model;
        this.rememberModelRejectsStructuredOutputCombo(model);
        log.warn(
          `[GoogleAdapter] Model ${model} rejected native responseJsonSchema + tools combo; falling back to legacy structured_output tool emulation.`,
        );
        return send(
          toParams(this.toFallbackStructuredOutputRequest(geminiRequest)),
        );
      }

      throw error;
    }
  }

  /**
   * Rebuild a Gemini 3 native-combo request without `responseJsonSchema`/
   * `responseMimeType`, swapping in the legacy fake-tool emulation. Used as
   * a runtime fallback when a Gemini 3 model rejects the combo.
   */
  private toFallbackStructuredOutputRequest(
    request: GeminiRequest,
  ): GeminiRequest {
    if (!request.config?.responseJsonSchema) return request;
    const schema = request.config.responseJsonSchema as JsonObject;
    const newConfig: GeminiRequest["config"] = { ...request.config };
    delete (newConfig as Record<string, unknown>).responseJsonSchema;
    delete (newConfig as Record<string, unknown>).responseMimeType;

    const fakeTool: GeminiFunctionDeclaration = {
      name: STRUCTURED_OUTPUT_TOOL_NAME,
      description:
        "Output a structured JSON object, " +
        "use this before your final response to give structured outputs to the user",
      parameters: jsonSchemaToOpenApi3(schema),
    };
    const existingDeclarations =
      newConfig.tools?.[0]?.functionDeclarations ?? [];
    newConfig.tools = [
      { functionDeclarations: [...existingDeclarations, fakeTool] },
    ];

    const structuredOutputInstruction =
      "IMPORTANT: Before providing your final response, you MUST use the structured_output tool " +
      "to output your answer in the required JSON format.";
    const existingSystem = newConfig.systemInstruction || "";
    newConfig.systemInstruction = existingSystem
      ? `${existingSystem}\n\n${structuredOutputInstruction}`
      : structuredOutputInstruction;

    return {
      ...request,
      config: newConfig,
    };
  }

  async *executeStreamRequest(
    client: unknown,
    request: unknown,
    signal?: AbortSignal,
  ): AsyncIterable<LlmStreamChunk> {
    const genAI = client as GoogleClient;
    const geminiRequest = request as GeminiRequest;

    // Use generateContentStream for streaming
    const stream = await genAI.models.generateContentStream(
      {
        model: geminiRequest.model,
        contents: geminiRequest.contents as any,
        config: geminiRequest.config as any,
      },
      signal ? { signal } : undefined,
    );

    // Track usage for final chunk
    let usageMetadata: GeminiUsageMetadata | undefined;
    const model = geminiRequest.model || this.defaultModel;

    // Kept so a tool turn can be rebuilt whole, signatures included
    const events: GeminiRawResponse[] = [];
    let calledTool = false;

    for await (const chunk of stream) {
      events.push(chunk);
      const candidate = chunk.candidates?.[0];
      // The provider cut the response short (MAX_TOKENS, a safety finish)
      const incompleteReason = incompleteReasonFrom(
        candidate?.finishReason,
        INCOMPLETE_STOP_REASONS.GOOGLE,
      );
      if (incompleteReason) {
        yield {
          type: LlmStreamChunkType.Error,
          error: incompleteStop(incompleteReason),
        };
      }
      // Extract text content from the chunk
      if (candidate?.content?.parts) {
        for (const part of candidate.content.parts) {
          // Handle text content (excluding thought parts)
          if (part.text && !part.thought) {
            yield {
              type: LlmStreamChunkType.Text,
              content: part.text,
            };
          }

          // Handle function calls
          if (part.functionCall) {
            calledTool = true;
            const functionCall = part.functionCall as GeminiFunctionCall;
            const currentFunctionCall = {
              id: functionCall.id || this.generateCallId(),
              name: functionCall.name || "",
              arguments: functionCall.args || {},
            };

            // Preserve thoughtSignature for Gemini 3 models
            // Required to maintain tool call context between turns
            const metadata: Record<string, unknown> | undefined =
              part.thoughtSignature
                ? { thoughtSignature: part.thoughtSignature }
                : undefined;

            // Emit the function call immediately
            yield {
              type: LlmStreamChunkType.ToolCall,
              toolCall: {
                id: currentFunctionCall.id,
                name: currentFunctionCall.name,
                arguments: JSON.stringify(currentFunctionCall.arguments),
                metadata,
              },
            };
          }
        }
      }

      // Extract usage metadata if present
      if (chunk.usageMetadata) {
        usageMetadata = chunk.usageMetadata;
      }
    }

    const nativeTurn = calledTool
      ? await settleStreamedTurn({
          accumulate: async (replay) =>
            this.responseToNativeTurn(await accumulateGoogleResponse(replay)),
          events,
        })
      : undefined;

    // Emit done chunk with final usage
    yield {
      type: LlmStreamChunkType.Done,
      ...(nativeTurn ? { nativeTurn } : {}),
      usage: [this.usageFromMetadata(usageMetadata, model)],
    };
  }

  //
  // Response Parsing
  //

  parseResponse(
    response: unknown,
    options?: LlmOperateOptions,
  ): ParsedResponse {
    const geminiResponse = response as GeminiRawResponse;

    const content = this.extractContent(geminiResponse, options);
    const hasToolCalls = this.hasToolCalls(geminiResponse);

    const stopReason = this.getFinishReason(geminiResponse);

    return {
      content,
      hasToolCalls,
      incompleteReason: incompleteReasonFrom(
        stopReason,
        INCOMPLETE_STOP_REASONS.GOOGLE,
      ),
      stopReason,
      usage: this.extractUsage(
        geminiResponse,
        options?.model || this.defaultModel,
      ),
      raw: geminiResponse,
    };
  }

  extractToolCalls(response: unknown): StandardToolCall[] {
    const geminiResponse = response as GeminiRawResponse;
    const toolCalls: StandardToolCall[] = [];

    const candidate = geminiResponse.candidates?.[0];
    if (!candidate?.content?.parts) {
      return toolCalls;
    }

    for (const part of candidate.content.parts) {
      if (part.functionCall) {
        const functionCall = part.functionCall as GeminiFunctionCall;
        toolCalls.push({
          callId: functionCall.id || this.generateCallId(),
          name: functionCall.name || "",
          arguments: JSON.stringify(functionCall.args || {}),
          raw: part,
        });
      }
    }

    return toolCalls;
  }

  extractUsage(response: unknown, model: string): LlmUsageItem {
    const geminiResponse = response as GeminiRawResponse;
    return this.usageFromMetadata(geminiResponse.usageMetadata, model);
  }

  /**
   * Gemini counts thinking (`thoughtsTokenCount`) apart from candidates and
   * tool-use prompts apart from the prompt; both bill, so `output` and `input`
   * fold them in. Cached content is already inside `promptTokenCount`.
   */
  private usageFromMetadata(
    usage: GeminiUsageMetadata | undefined,
    model: string,
  ): LlmUsageItem {
    const input =
      (usage?.promptTokenCount || 0) + (usage?.toolUsePromptTokenCount || 0);
    const reasoning = usage?.thoughtsTokenCount || 0;
    const output = (usage?.candidatesTokenCount || 0) + reasoning;
    const cacheRead = usage?.cachedContentTokenCount;
    return {
      input,
      output,
      reasoning,
      total: usage?.totalTokenCount || input + output,
      ...(cacheRead ? { cacheRead } : {}),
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
  ): GeminiPart {
    const { id } = (toolCall.raw as GeminiPart | undefined)?.functionCall ?? {};
    return {
      functionResponse: {
        ...(id ? { id } : {}),
        name: toolCall.name,
        response: toResponseStruct(result.output),
      },
    };
  }

  appendToolResult(
    request: unknown,
    toolCall: StandardToolCall,
    result: StandardToolResult,
  ): GeminiRequest {
    const geminiRequest = request as GeminiRequest;
    const { contents } = geminiRequest;
    const toolCallRaw = toolCall.raw as GeminiPart;
    const toolResponse = this.formatToolResult(toolCall, result);

    // Gemini requires every call of a batch, then every response. The loop
    // appends the model's content ahead of its responses; a call that is not
    // there yet joins the open batch or starts one.
    const isResponseContent = (content?: GeminiContent) =>
      content?.role === "user" &&
      Boolean(content.parts?.some((part) => part.functionResponse));
    const last = contents[contents.length - 1];
    const responses = isResponseContent(last) ? last : undefined;
    const turn = contents[contents.length - (responses ? 2 : 1)];
    const calls = turn?.parts?.some((part) => part.functionCall)
      ? turn
      : undefined;

    if (!calls) {
      contents.push(
        { role: "model", parts: [toolCallRaw] },
        { role: "user", parts: [toolResponse] },
      );
      return geminiRequest;
    }
    if (!calls.parts!.includes(toolCallRaw)) {
      calls.parts!.push(toolCallRaw);
    }
    if (responses) {
      responses.parts!.push(toolResponse);
    } else {
      contents.push({ role: "user", parts: [toolResponse] });
    }
    return geminiRequest;
  }

  responseToNativeTurn(response: unknown): unknown[] {
    const parts = (response as GeminiRawResponse).candidates?.[0]?.content
      ?.parts;
    if (!parts) return [];
    return [
      {
        role: "model",
        // Streams open and close with empty text parts, which carry nothing
        // unless they hold a signature
        parts: parts.filter(
          (part) => part.text !== "" || part.thoughtSignature,
        ),
      },
    ];
  }

  //
  // History Management
  //

  responseToHistoryItems(response: unknown): LlmHistory {
    const geminiResponse = response as GeminiRawResponse;
    const historyItems: LlmHistory = [];

    const candidate = geminiResponse.candidates?.[0];
    if (!candidate?.content?.parts) {
      return historyItems;
    }

    // Check if this is a function call response
    const hasFunctionCalls = candidate.content.parts.some(
      (part) => part.functionCall,
    );

    if (hasFunctionCalls) {
      // Don't add to history yet - will be added after tool execution
      return historyItems;
    }

    // Extract text content for non-tool responses
    const textParts = candidate.content.parts.filter(
      (part) => part.text && !part.thought,
    );

    if (textParts.length > 0) {
      const textContent = textParts.map((part) => part.text).join("");
      historyItems.push({
        content: textContent,
        role: LlmMessageRole.Assistant,
        type: LlmMessageType.Message,
      } as LlmOutputMessage);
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

    const geminiError = error as GeminiErrorInfo;

    // Extract status code from error
    const statusCode = geminiError.status || geminiError.code;

    // Check for rate limit error (429)
    if (statusCode === 429) {
      return {
        error,
        category: ErrorCategory.RateLimit,
        shouldRetry: false,
        suggestedDelayMs: 60000,
      };
    }

    // Check for retryable errors
    if (
      typeof statusCode === "number" &&
      RETRYABLE_STATUS_CODES.includes(statusCode)
    ) {
      return {
        error,
        category: ErrorCategory.Retryable,
        shouldRetry: true,
      };
    }

    // Check for non-retryable errors
    if (
      typeof statusCode === "number" &&
      NOT_RETRYABLE_STATUS_CODES.includes(statusCode)
    ) {
      return {
        error,
        category: ErrorCategory.Unrecoverable,
        shouldRetry: false,
      };
    }

    // Check error message for common patterns
    const errorMessage = geminiError.message || String(error) || "";

    if (
      errorMessage.includes("rate limit") ||
      errorMessage.includes("quota exceeded")
    ) {
      return {
        error,
        category: ErrorCategory.RateLimit,
        shouldRetry: false,
        suggestedDelayMs: 60000,
      };
    }

    if (
      errorMessage.includes("timeout") ||
      errorMessage.includes("connection") ||
      errorMessage.includes("ECONNREFUSED")
    ) {
      return {
        error,
        category: ErrorCategory.Retryable,
        shouldRetry: true,
      };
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
    const geminiResponse = response as GeminiRawResponse;

    const candidate = geminiResponse.candidates?.[0];
    if (!candidate?.content?.parts) {
      return true;
    }

    // Check if there are any function calls
    const hasFunctionCalls = candidate.content.parts.some(
      (part) => part.functionCall,
    );

    return !hasFunctionCalls;
  }

  override hasStructuredOutput(response: unknown): boolean {
    const geminiResponse = response as GeminiRawResponse;

    const candidate = geminiResponse.candidates?.[0];
    if (!candidate?.content?.parts) {
      return false;
    }

    // Check if the last part is a function call with structured_output
    const lastPart =
      candidate.content.parts[candidate.content.parts.length - 1];
    return lastPart?.functionCall?.name === STRUCTURED_OUTPUT_TOOL_NAME;
  }

  override extractStructuredOutput(response: unknown): JsonObject | undefined {
    const geminiResponse = response as GeminiRawResponse;

    const candidate = geminiResponse.candidates?.[0];
    if (!candidate?.content?.parts) {
      return undefined;
    }

    const lastPart =
      candidate.content.parts[candidate.content.parts.length - 1];
    if (lastPart?.functionCall?.name === STRUCTURED_OUTPUT_TOOL_NAME) {
      return lastPart.functionCall.args as JsonObject;
    }

    return undefined;
  }

  //
  // Private Helpers
  //

  private convertMessagesToContents(
    messages: LlmHistory,
    { model, system }: { model: string; system?: string },
  ): GeminiContent[] {
    const contents: GeminiContent[] = [];

    // Calls sent with an id; a response names the id it answers
    const callIds = new Set<string>();

    for (const group of groupHistory(messages, {
      model,
      provider: this.name,
    })) {
      // One tool turn: the model's own content, or a rebuilt one
      if (group.kind === "calls") {
        const turn = (group.native as GeminiContent[] | undefined) ?? [
          {
            role: "model" as const,
            parts: group.calls.map((call): GeminiPart => ({
              functionCall: {
                name: call.name as string,
                args: parseCallArguments(call),
                id: call.call_id,
              },
              // Required for Gemini 3 and later
              ...(call.thoughtSignature
                ? { thoughtSignature: call.thoughtSignature as string }
                : {}),
            })),
          },
        ];
        for (const { parts } of turn) {
          for (const { functionCall } of parts ?? []) {
            if (functionCall?.id) callIds.add(functionCall.id);
          }
        }
        contents.push(...turn);
        continue;
      }

      // Every response of the turn belongs in one content; interleaving them
      // with calls is a 400
      if (group.kind === "outputs") {
        contents.push({
          role: "user",
          parts: group.outputs.map((output) => ({
            functionResponse: {
              ...(output.call_id && callIds.has(output.call_id)
                ? { id: output.call_id }
                : {}),
              name: output.name || "function",
              response: toResponseStruct(output.output || "{}"),
            },
          })),
        });
        continue;
      }

      const message = group.message as {
        content?: unknown;
        parts?: GeminiPart[];
        role?: string;
      };

      // Content already in Gemini's format, carried from the previous request
      if (Array.isArray(message.parts)) {
        contents.push(message as GeminiContent);
        continue;
      }

      // Handle input/output messages
      if ("role" in message && "content" in message) {
        // The loop prepends the system prompt to history and also passes it
        // as `system` (sent as systemInstruction); send it once.
        if (
          system &&
          message.role === LlmMessageRole.System &&
          message.content === system
        ) {
          continue;
        }
        const role = this.mapRole(message.role as LlmMessageRole);
        const parts = this.convertContentToParts(message.content);

        contents.push({
          role,
          parts,
        });
      }
    }

    return contents;
  }

  private convertContentToParts(content: unknown): GeminiPart[] {
    // Handle string content
    if (typeof content === "string") {
      return [{ text: content }];
    }

    // Handle array content
    if (Array.isArray(content)) {
      const parts: GeminiPart[] = [];

      for (const item of content) {
        // Handle Gemini-native parts (already have inlineData, text, etc.)
        if (item.inlineData) {
          parts.push({ inlineData: item.inlineData });
          continue;
        }

        if (item.text && !item.type) {
          // Plain text part
          parts.push({ text: item.text });
          continue;
        }

        if (item.fileData) {
          parts.push({ fileData: item.fileData });
          continue;
        }

        // Handle standardized LlmInputContentText
        if (item.type === LlmMessageType.InputText) {
          parts.push({ text: item.text });
          continue;
        }

        // Handle standardized LlmInputContentImage
        if (item.type === LlmMessageType.InputImage) {
          const imageUrl = item.image_url as string;
          // Parse data URL format: data:image/png;base64,<data>
          if (imageUrl?.startsWith("data:")) {
            const match = imageUrl.match(/^data:([^;]+);base64,(.+)$/);
            if (match) {
              parts.push({
                inlineData: {
                  mimeType: match[1],
                  data: match[2],
                },
              });
              continue;
            }
          }
          // If not a data URL, try to use as file URI
          if (imageUrl) {
            parts.push({
              fileData: {
                mimeType: "image/png",
                fileUri: imageUrl,
              },
            });
          }
          continue;
        }

        // Handle standardized LlmInputContentFile
        if (item.type === LlmMessageType.InputFile) {
          const fileData = item.file_data as string;
          // Parse data URL format: data:application/pdf;base64,<data>
          if (fileData?.startsWith("data:")) {
            const match = fileData.match(/^data:([^;]+);base64,(.+)$/);
            if (match) {
              parts.push({
                inlineData: {
                  mimeType: match[1],
                  data: match[2],
                },
              });
              continue;
            }
          }
          // If not a data URL, just add as text (fallback)
          if (typeof fileData === "string") {
            parts.push({ text: `[File: ${item.filename || "unknown"}]` });
          }
          continue;
        }

        // Fallback: stringify unknown content
        parts.push({ text: JSON.stringify(item) });
      }

      return parts;
    }

    // Fallback for other types
    return [{ text: JSON.stringify(content) }];
  }

  private mapRole(role: LlmMessageRole): "user" | "model" {
    switch (role) {
      case LlmMessageRole.User:
      case LlmMessageRole.System:
      case LlmMessageRole.Developer:
        return "user";
      case LlmMessageRole.Assistant:
        return "model";
      default:
        return "user";
    }
  }

  private hasToolCalls(response: GeminiRawResponse): boolean {
    const candidate = response.candidates?.[0];
    if (!candidate?.content?.parts) {
      return false;
    }

    return candidate.content.parts.some((part) => part.functionCall);
  }

  /**
   * The candidate's finish reason. A blocked prompt returns no candidate at
   * all, so the prompt feedback's block reason stands in for it.
   */
  private getFinishReason(response: GeminiRawResponse): string | undefined {
    const candidate = response.candidates?.[0];
    return candidate?.finishReason ?? response.promptFeedback?.blockReason;
  }

  private extractContent(
    response: GeminiRawResponse,
    options?: LlmOperateOptions,
  ): string | JsonObject | undefined {
    // Check for structured output first
    if (this.hasStructuredOutput(response)) {
      return this.extractStructuredOutput(response);
    }

    const candidate = response.candidates?.[0];
    if (!candidate?.content?.parts) {
      return undefined;
    }

    // Extract text content (excluding thought parts)
    const textParts = candidate.content.parts.filter(
      (part) => part.text && !part.thought,
    );

    if (textParts.length === 0) {
      return undefined;
    }

    const textContent = textParts.map((part) => part.text).join("");

    // If format is provided, try to parse the content as JSON
    if (options?.format && typeof textContent === "string") {
      try {
        return JSON.parse(textContent);
      } catch {
        // Strip markdown code fences and retry (Gemini sometimes wraps JSON in fences)
        const jsonMatch =
          textContent.match(/```(?:json)?\s*([\s\S]*?)\s*```/) ||
          textContent.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          try {
            return JSON.parse(jsonMatch[1] || jsonMatch[0]);
          } catch {
            // Fall through to return original string
          }
        }
        return textContent;
      }
    }

    return textContent;
  }

  private generateCallId(): string {
    return `call_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
  }
}

// Export singleton instance
export const googleAdapter = new GoogleAdapter();
