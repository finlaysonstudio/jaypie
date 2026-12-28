import type {
  BedrockRuntimeClient,
  ConverseCommandInput,
  ConverseCommandOutput,
  ConverseStreamOutput,
  DocumentFormat,
} from "@aws-sdk/client-bedrock-runtime";
import { JsonObject, NaturalSchema } from "@jaypie/types";
import { z } from "zod/v4";

import { PROVIDER } from "../../constants.js";
import { Toolkit } from "../../tools/Toolkit.class.js";
import {
  INCOMPLETE_STOP_REASONS,
  incompleteReasonFrom,
} from "../incompleteReason.js";
import { incompleteStop } from "../loopStop.js";
import {
  LlmHistory,
  LlmInputContent,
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
  cacheWriteTtlFrom,
  isJsonSchema,
  naturalZodSchema,
  resolveCache,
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
import { accumulateBedrockMessage } from "../../providers/bedrock/accumulateMessage.js";
import {
  appendInstructions,
  findLastAssistant,
  groupHistory,
  parseCallArguments,
  settleStreamedTurn,
} from "../toolTurn.js";
import { BaseProviderAdapter } from "./ProviderAdapter.interface.js";

//
//
// Types
//

type BedrockContentBlock =
  | { reasoningContent: Record<string, unknown> }
  | { text: string }
  | { toolUse: { toolUseId: string; name: string; input: JsonObject } }
  | {
      toolResult: {
        content: Array<{ text: string }>;
        status?: "error";
        toolUseId: string;
      };
    }
  | { image: { format: string; source: { bytes: Uint8Array } } }
  | {
      document: {
        format: DocumentFormat;
        name: string;
        source: { bytes: Uint8Array };
      };
    };

type BedrockMessage = {
  role: "user" | "assistant";
  content: BedrockContentBlock[];
};

type BedrockRequest = Omit<ConverseCommandInput, "messages"> & {
  messages: BedrockMessage[];
};

type BedrockUsage = {
  cacheDetails?: Array<{ inputTokens?: number; ttl?: string }>;
  cacheReadInputTokens?: number;
  cacheWriteInputTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
};

/**
 * Bedrock Claude routes that accept a one-hour cachePoint `ttl` (Claude 4.5
 * and later). Older Claude and Nova take no TTL and cache for five minutes.
 */
const BEDROCK_CLAUDE_PATTERN = /anthropic\.claude-[a-z]+-(?:4-[5-9]|[5-9])/;

/** Models that accept `toolResult.status` (Converse API reference) */
const BEDROCK_TOOL_STATUS_PATTERN = /anthropic\.claude-|amazon\.nova-/;

/**
 * Bedrock models known to reject `temperature`, matched anywhere in the id so
 * the `us.` and `global.` inference profiles are covered. Listed models skip
 * the field up front rather than spending a 400 on the first request. Models
 * not listed still drop it on the rejection (see `isTemperatureRejectedError`).
 */
const BEDROCK_MODELS_WITHOUT_TEMPERATURE: RegExp[] = [/amazon\.ergo-/];

/**
 * Output token limit for models whose maximum `maxOutputTokens` does not
 * know. Known models resolve their own maximum (issue #644).
 */
const DEFAULT_MAX_TOKENS = 4096;

//
//
// Helpers
//

// Regular expression to parse data URLs
const DATA_URL_REGEX = /^data:([^;]+);base64,(.+)$/;

const MIME_TO_DOCUMENT_FORMAT: Record<string, DocumentFormat> = {
  "application/pdf": "pdf",
  "text/csv": "csv",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/html": "html",
  "text/plain": "txt",
  "text/markdown": "md",
};

// Converse content blocks are keyed by kind and carry no `type`. After a tool
// call the loop carries the provider request's own messages into the next
// turn, so `buildRequest` receives these alongside the standardized input types.
const NATIVE_BLOCK_KEYS = [
  "document",
  "image",
  "reasoningContent",
  "text",
  "toolResult",
  "toolUse",
];

function isNativeBlock(item: object): boolean {
  return !("type" in item) && NATIVE_BLOCK_KEYS.some((key) => key in item);
}

/**
 * Convert standardized content items to Converse format. Native blocks pass
 * through unchanged; serializing them as text nests on every turn (#649).
 */
function convertContentToBedrock(
  content: string | LlmInputContent[],
): BedrockContentBlock[] {
  if (typeof content === "string") {
    return [{ text: content }];
  }

  return content.map((item): BedrockContentBlock => {
    if (isNativeBlock(item)) {
      return item as unknown as BedrockContentBlock;
    }

    if (item.type === LlmMessageType.InputText) {
      return { text: item.text };
    }

    if (item.type === LlmMessageType.InputImage) {
      const imageUrl = item.image_url || "";
      const match = imageUrl.match(DATA_URL_REGEX);
      if (match) {
        const format = match[1].split("/")[1] || "jpeg";
        const bytes = Buffer.from(match[2], "base64");
        return {
          image: {
            format,
            source: { bytes: new Uint8Array(bytes) },
          },
        };
      }
      return { text: `[Image: ${imageUrl}]` };
    }

    if (item.type === LlmMessageType.InputFile) {
      const fileData = typeof item.file_data === "string" ? item.file_data : "";
      const match = fileData.match(DATA_URL_REGEX);
      if (match) {
        const mimeType = match[1];
        const documentFormat = MIME_TO_DOCUMENT_FORMAT[mimeType];
        if (documentFormat) {
          const bytes = Buffer.from(match[2], "base64");
          const rawName = item.filename || "document";
          const name = rawName.replace(/[^a-zA-Z0-9 \-()[\]]/g, "_");
          return {
            document: {
              format: documentFormat,
              name,
              source: { bytes: new Uint8Array(bytes) },
            },
          };
        }
      }
      return { text: `[File: ${item.filename || "unknown"}]` };
    }

    return { text: JSON.stringify(item) };
  });
}

//
//
// Constants / helpers
//

const STRUCTURED_OUTPUT_TOOL_NAME = "structured_output";

type AnnotatedBedrockResponse = ConverseCommandOutput & {
  /** The request's model id; Converse responses do not echo it */
  __jaypieModelId?: string;
  __jaypieStructuredOutput?: boolean;
};

function isOutputConfigUnsupportedError(error: unknown): boolean {
  const msg = (error as Error)?.message ?? "";
  return /outputConfig|output_config/i.test(msg);
}

/**
 * A rejection of the `temperature` field. Bedrock words it either as a
 * deprecation or as missing support: Ergo answers "This model doesn't support
 * the temperature field" (issue #641).
 */
const TEMPERATURE_REJECTION_PATTERN =
  /temperature.*(?:deprecated|not support|n't support|unsupported)|(?:deprecated|not support|n't support|unsupported).*temperature/i;

/** Exported for tests; not part of the package's public surface. */
export function isTemperatureRejectedError(error: unknown): boolean {
  const msg = (error as Error)?.message ?? "";
  return TEMPERATURE_REJECTION_PATTERN.test(msg);
}

/** Exported for tests; not part of the package's public surface. */
export function isCachePointUnsupportedError(error: unknown): boolean {
  const name =
    (error as Error)?.name ?? (error as Error)?.constructor?.name ?? "";
  const msg = (error as Error)?.message ?? "";
  // A model that cannot cache rejects the cachePoint block with a
  // ValidationException naming caching / cachePoint. Bedrock words this as
  // "You invoked an unsupported model or your request did not allow prompt
  // caching" — "unsupported" is one word, so it must be matched separately
  // from "not support".
  return (
    /ValidationException|invalid|not support|unsupported/i.test(
      name + " " + msg,
    ) && /cachePoint|cache_point|prompt caching|caching/i.test(msg)
  );
}

function extractJson(text: string): JsonObject | undefined {
  // Try direct parse first
  try {
    const parsed = JSON.parse(text) as JsonObject;
    if (typeof parsed === "object" && parsed !== null) return parsed;
  } catch {
    // fall through
  }
  // Try stripping markdown code fences
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim()) as JsonObject;
      if (typeof parsed === "object" && parsed !== null) return parsed;
    } catch {
      // fall through
    }
  }
  return undefined;
}

/**
 * Converse requires user and assistant messages to alternate. Join a user
 * message to the one before it, so text added between turns follows the tool
 * results in the same message.
 */
function mergeUserMessages(messages: BedrockMessage[]): void {
  for (let index = messages.length - 1; index > 0; index--) {
    const previous = messages[index - 1];
    if (messages[index].role !== "user" || previous.role !== "user") continue;
    messages.splice(index - 1, 2, {
      ...previous,
      content: [...previous.content, ...messages[index].content],
    });
  }
}

//
//
// Main
//

export class BedrockAdapter extends BaseProviderAdapter {
  readonly name = PROVIDER.BEDROCK.NAME;
  readonly defaultModel = PROVIDER.BEDROCK.DEFAULT;

  private _modelsFallbackToStructuredOutputTool = new Set<string>();
  private _modelsWithoutTemperature = new Set<string>();
  private _modelsWithoutCachePoint = new Set<string>();

  private rememberModelRejectsCachePoint(model: string): void {
    this._modelsWithoutCachePoint.add(model);
  }

  private supportsCachePoint(model: string): boolean {
    return !this._modelsWithoutCachePoint.has(model);
  }

  private rememberModelRejectsOutputConfig(model: string): void {
    this._modelsFallbackToStructuredOutputTool.add(model);
  }

  private useFakeToolForStructuredOutput(model: string): boolean {
    return this._modelsFallbackToStructuredOutputTool.has(model);
  }

  private rememberModelRejectsTemperature(model: string): void {
    this._modelsWithoutTemperature.add(model);
  }

  private supportsTemperature(model: string): boolean {
    if (BEDROCK_MODELS_WITHOUT_TEMPERATURE.some((p) => p.test(model))) {
      return false;
    }
    return !this._modelsWithoutTemperature.has(model);
  }

  //
  // Request Building
  //

  buildRequest(request: OperateRequest): BedrockRequest {
    const messages: BedrockMessage[] = [];

    const model = request.model || this.defaultModel;

    for (const group of groupHistory(request.messages, {
      model,
      provider: this.name,
    })) {
      // One tool turn: the model's own message, or a rebuilt one
      if (group.kind === "calls") {
        if (group.native) {
          messages.push(...(group.native as BedrockMessage[]));
          continue;
        }
        messages.push({
          role: "assistant",
          content: group.calls.map((call) => ({
            toolUse: {
              toolUseId: call.call_id || "",
              name: call.name || "",
              input: parseCallArguments(call),
            },
          })),
        });
        continue;
      }

      // Converse expects every result of the turn in one user message
      if (group.kind === "outputs") {
        messages.push({
          role: "user",
          content: group.outputs.map((output) =>
            this.toolResultBlock({
              failed: output.is_error,
              model,
              output: output.output || "",
              toolUseId: output.call_id || "",
            }),
          ),
        });
        continue;
      }

      const typedMsg = group.message as {
        role?: string;
        content?: string | LlmInputContent[];
      };

      if (typedMsg.role === "system") continue;

      if (typedMsg.role && typedMsg.content !== undefined) {
        messages.push({
          role: typedMsg.role as "user" | "assistant",
          content: convertContentToBedrock(typedMsg.content),
        });
      }
    }

    const bedrockRequest: BedrockRequest = {
      modelId: model,
      messages,
      inferenceConfig: {
        maxTokens:
          resolveMaxOutputTokens(model, { stream: request.stream }) ??
          DEFAULT_MAX_TOKENS,
      },
    };

    if (request.system) {
      bedrockRequest.system = [{ text: request.system }];
    }

    if (request.temperature !== undefined && this.supportsTemperature(model)) {
      bedrockRequest.inferenceConfig = {
        ...bedrockRequest.inferenceConfig,
        temperature: request.temperature,
      };
    }

    if (request.tools && request.tools.length > 0) {
      bedrockRequest.toolConfig = {
        tools: request.tools.map((tool) => ({
          toolSpec: {
            name: tool.name,
            description: tool.description,
            inputSchema: {
              json: tool.parameters as Record<string, unknown>,
            },
          },
        })) as NonNullable<ConverseCommandInput["toolConfig"]>["tools"],
      };
    }

    appendInstructions(messages, request);
    mergeUserMessages(messages);

    if (request.format) {
      if (this.useFakeToolForStructuredOutput(model)) {
        const fakeTool = {
          toolSpec: {
            name: STRUCTURED_OUTPUT_TOOL_NAME,
            description:
              "REQUIRED: You MUST call this tool to provide your final response. " +
              "After gathering all necessary information (including results from other tools), " +
              "call this tool with the structured data to complete the request.",
            inputSchema: { json: request.format as Record<string, unknown> },
          },
        };
        bedrockRequest.toolConfig = {
          tools: [
            ...(bedrockRequest.toolConfig?.tools ?? []),
            fakeTool,
          ] as NonNullable<ConverseCommandInput["toolConfig"]>["tools"],
        };
      } else {
        bedrockRequest.outputConfig = {
          textFormat: {
            type: "json_schema",
            structure: {
              jsonSchema: {
                schema: JSON.stringify(request.format),
                name: "structured_output",
              },
            },
          },
        };
      }
    }

    // Prompt caching via Converse cachePoint blocks. Claude routes take the
    // resolved TTL; other models (Nova) cache on Bedrock's five-minute default.
    // Gated per model — cachePoint 400s on unsupported models, which
    // executeRequest catches and denylists.
    const cache = resolveCache(request.cache);
    if (cache.enabled && this.supportsCachePoint(model)) {
      const cachePoint = {
        cachePoint: {
          type: "default" as const,
          ...(cache.ttl === "1h" && BEDROCK_CLAUDE_PATTERN.test(model)
            ? { ttl: cache.ttl }
            : {}),
        },
      };
      if (bedrockRequest.system && bedrockRequest.system.length > 0) {
        bedrockRequest.system = [
          ...bedrockRequest.system,
          cachePoint,
        ] as BedrockRequest["system"];
      }
      if (bedrockRequest.toolConfig?.tools?.length) {
        bedrockRequest.toolConfig = {
          ...bedrockRequest.toolConfig,
          tools: [
            ...bedrockRequest.toolConfig.tools,
            cachePoint,
          ] as NonNullable<ConverseCommandInput["toolConfig"]>["tools"],
        };
      }
    }

    if (request.providerOptions) {
      // inferenceConfig merges so first-class settings survive a caller's
      // providerOptions.inferenceConfig (#644)
      const builtInference = bedrockRequest.inferenceConfig;
      Object.assign(bedrockRequest, request.providerOptions);
      const optionInference = (
        request.providerOptions as Partial<BedrockRequest>
      ).inferenceConfig;
      if (optionInference && typeof optionInference === "object") {
        bedrockRequest.inferenceConfig = {
          ...builtInference,
          ...optionInference,
          // First-class temperature takes precedence over providerOptions
          ...(builtInference?.temperature !== undefined
            ? { temperature: builtInference.temperature }
            : {}),
        };
      }
    }

    return bedrockRequest;
  }

  /** Remove any cachePoint blocks so the request can be retried unsupported. */
  private stripCachePoints(request: BedrockRequest): BedrockRequest {
    const stripped: BedrockRequest = { ...request };
    if (stripped.system) {
      stripped.system = stripped.system.filter(
        (block) => !("cachePoint" in block),
      ) as BedrockRequest["system"];
    }
    if (stripped.toolConfig?.tools) {
      stripped.toolConfig = {
        ...stripped.toolConfig,
        tools: stripped.toolConfig.tools.filter(
          (tool) => !("cachePoint" in tool),
        ) as NonNullable<ConverseCommandInput["toolConfig"]>["tools"],
      };
    }
    return stripped;
  }

  private requestHasCachePoints(request: BedrockRequest): boolean {
    const inSystem = (request.system ?? []).some(
      (block) => "cachePoint" in block,
    );
    const inTools = (request.toolConfig?.tools ?? []).some(
      (tool) => "cachePoint" in tool,
    );
    return inSystem || inTools;
  }

  formatTools(toolkit: Toolkit): ProviderToolDefinition[] {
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
    // Bare JSON Schema node: `{ type: "object", properties: {...} }`
    if (isJsonSchema(schema)) {
      return structuredClone(schema);
    }

    const zodSchema =
      schema instanceof z.ZodType
        ? schema
        : naturalZodSchema(schema as NaturalSchema);
    return z.toJSONSchema(zodSchema) as JsonObject;
  }

  //
  // API Execution
  //

  async executeRequest(
    client: unknown,
    request: unknown,
    signal?: AbortSignal,
  ): Promise<AnnotatedBedrockResponse> {
    const response = await this.converse(client, request, signal);
    const modelId = (request as BedrockRequest).modelId;
    if (response && modelId) response.__jaypieModelId = modelId;
    return response;
  }

  private async converse(
    client: unknown,
    request: unknown,
    signal?: AbortSignal,
  ): Promise<AnnotatedBedrockResponse> {
    const bedrockClient = client as BedrockRuntimeClient;
    const bedrockRequest = request as BedrockRequest;

    const { ConverseCommand } = await import("@aws-sdk/client-bedrock-runtime");
    const wantsStructuredOutput = Boolean(bedrockRequest.outputConfig);

    try {
      const response = (await bedrockClient.send(
        new ConverseCommand(bedrockRequest as ConverseCommandInput),
        signal ? { abortSignal: signal } : undefined,
      )) as AnnotatedBedrockResponse;
      if (wantsStructuredOutput) response.__jaypieStructuredOutput = true;
      return response;
    } catch (error) {
      if (
        bedrockRequest.inferenceConfig?.temperature !== undefined &&
        isTemperatureRejectedError(error)
      ) {
        this.rememberModelRejectsTemperature(
          bedrockRequest.modelId || this.defaultModel,
        );
        const retryRequest: BedrockRequest = {
          ...bedrockRequest,
          inferenceConfig: { ...bedrockRequest.inferenceConfig },
        };
        delete retryRequest.inferenceConfig!.temperature;
        const response = (await bedrockClient.send(
          new ConverseCommand(retryRequest as ConverseCommandInput),
          signal ? { abortSignal: signal } : undefined,
        )) as AnnotatedBedrockResponse;
        if (wantsStructuredOutput) response.__jaypieStructuredOutput = true;
        return response;
      }

      if (wantsStructuredOutput && isOutputConfigUnsupportedError(error)) {
        const model = bedrockRequest.modelId || this.defaultModel;
        this.rememberModelRejectsOutputConfig(model);
        const fallbackRequest =
          this.toFallbackStructuredOutputRequest(bedrockRequest);
        return (await bedrockClient.send(
          new ConverseCommand(fallbackRequest as ConverseCommandInput),
          signal ? { abortSignal: signal } : undefined,
        )) as AnnotatedBedrockResponse;
      }

      if (
        this.requestHasCachePoints(bedrockRequest) &&
        isCachePointUnsupportedError(error)
      ) {
        this.rememberModelRejectsCachePoint(
          bedrockRequest.modelId || this.defaultModel,
        );
        const retryRequest = this.stripCachePoints(bedrockRequest);
        const response = (await bedrockClient.send(
          new ConverseCommand(retryRequest as ConverseCommandInput),
          signal ? { abortSignal: signal } : undefined,
        )) as AnnotatedBedrockResponse;
        if (wantsStructuredOutput) response.__jaypieStructuredOutput = true;
        return response;
      }
      throw error;
    }
  }

  private toFallbackStructuredOutputRequest(
    request: BedrockRequest,
  ): BedrockRequest {
    const { outputConfig, ...rest } = request;
    if (!outputConfig?.textFormat?.structure) return request;
    let schema: Record<string, unknown>;
    try {
      schema = JSON.parse(
        (
          outputConfig.textFormat.structure as {
            jsonSchema?: { schema?: string };
          }
        ).jsonSchema?.schema ?? "{}",
      ) as Record<string, unknown>;
    } catch {
      schema = {};
    }
    const fakeTool = {
      toolSpec: {
        name: STRUCTURED_OUTPUT_TOOL_NAME,
        description:
          "REQUIRED: You MUST call this tool to provide your final response. " +
          "After gathering all necessary information (including results from other tools), " +
          "call this tool with the structured data to complete the request.",
        inputSchema: { json: schema },
      },
    };
    return {
      ...rest,
      toolConfig: {
        tools: [...(rest.toolConfig?.tools ?? []), fakeTool] as NonNullable<
          ConverseCommandInput["toolConfig"]
        >["tools"],
      },
    };
  }

  async *executeStreamRequest(
    client: unknown,
    request: unknown,
    signal?: AbortSignal,
  ): AsyncIterable<LlmStreamChunk> {
    const bedrockClient = client as BedrockRuntimeClient;
    const bedrockRequest = request as BedrockRequest;

    const { ConverseStreamCommand } =
      await import("@aws-sdk/client-bedrock-runtime");

    const response = await bedrockClient.send(
      new ConverseStreamCommand(bedrockRequest as ConverseCommandInput),
      signal ? { abortSignal: signal } : undefined,
    );

    if (!response.stream) return;

    let currentToolCall: {
      toolUseId: string;
      name: string;
      arguments: string;
    } | null = null;

    // ConverseStream sends `metadata` (usage) after `messageStop`, so the done
    // chunk waits for the stream to end
    let usage: BedrockUsage | undefined;
    const model = bedrockRequest.modelId || this.defaultModel;

    // Kept so a tool turn can be rebuilt whole, reasoning included
    const events: ConverseStreamOutput[] = [];
    let calledTool = false;

    for await (const event of response.stream) {
      events.push(event);
      if (event.contentBlockStart?.start?.toolUse) {
        const toolUse = event.contentBlockStart.start.toolUse;
        currentToolCall = {
          toolUseId: toolUse.toolUseId || "",
          name: toolUse.name || "",
          arguments: "",
        };
      } else if (event.contentBlockDelta?.delta) {
        const delta = event.contentBlockDelta.delta;
        if (delta.text !== undefined) {
          yield { type: LlmStreamChunkType.Text, content: delta.text };
        } else if (delta.toolUse?.input && currentToolCall) {
          currentToolCall.arguments += delta.toolUse.input;
        }
      } else if (event.contentBlockStop && currentToolCall) {
        calledTool = true;
        yield {
          type: LlmStreamChunkType.ToolCall,
          toolCall: {
            id: currentToolCall.toolUseId,
            name: currentToolCall.name,
            arguments: currentToolCall.arguments.trim() || "{}",
          },
        };
        currentToolCall = null;
      } else if (event.metadata?.usage) {
        usage = event.metadata.usage;
      } else if (event.messageStop) {
        // The provider cut the response short (max_tokens, a guardrail)
        const incompleteReason = incompleteReasonFrom(
          event.messageStop.stopReason,
          INCOMPLETE_STOP_REASONS.BEDROCK,
        );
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
          accumulate: async (replay) => [
            await accumulateBedrockMessage(replay),
          ],
          events,
        })
      : undefined;

    yield {
      type: LlmStreamChunkType.Done,
      ...(nativeTurn ? { nativeTurn } : {}),
      usage: [this.usageFrom(usage, model)],
    };
  }

  //
  // Response Parsing
  //

  parseResponse(
    response: unknown,
    options?: LlmOperateOptions,
  ): ParsedResponse {
    const bedrockResponse = response as ConverseCommandOutput;
    const message = bedrockResponse.output?.message;
    const rawContent = this.extractContentFromMessage(message);

    let content: string | JsonObject | undefined = rawContent;
    if (options?.format && typeof rawContent === "string") {
      content = extractJson(rawContent) ?? rawContent;
    }

    // Don't surface structured_output fake tool as a real tool call
    const allToolUses = (
      (bedrockResponse.output?.message?.content ?? []) as BedrockContentBlock[]
    ).filter((b) => "toolUse" in b) as {
      toolUse: { name: string };
    }[];
    const hasOnlyStructuredOutputTool =
      allToolUses.length > 0 &&
      allToolUses.every((b) => b.toolUse.name === STRUCTURED_OUTPUT_TOOL_NAME);
    const hasToolCalls =
      bedrockResponse.stopReason === "tool_use" && !hasOnlyStructuredOutputTool;

    return {
      content,
      hasToolCalls,
      incompleteReason: incompleteReasonFrom(
        bedrockResponse.stopReason,
        INCOMPLETE_STOP_REASONS.BEDROCK,
      ),
      stopReason: bedrockResponse.stopReason ?? undefined,
      usage: this.extractUsage(
        bedrockResponse,
        (bedrockResponse as AnnotatedBedrockResponse).__jaypieModelId ||
          this.defaultModel,
      ),
      raw: bedrockResponse,
    };
  }

  extractToolCalls(response: unknown): StandardToolCall[] {
    const bedrockResponse = response as ConverseCommandOutput;
    const content = bedrockResponse.output?.message?.content ?? [];
    const toolCalls: StandardToolCall[] = [];

    for (const block of content) {
      const typedBlock = block as BedrockContentBlock;
      if ("toolUse" in typedBlock && typedBlock.toolUse) {
        const toolUse = typedBlock.toolUse;
        toolCalls.push({
          callId: toolUse.toolUseId,
          name: toolUse.name,
          arguments: JSON.stringify(toolUse.input),
          raw: typedBlock,
        });
      }
    }

    return toolCalls;
  }

  extractUsage(response: unknown, model: string): LlmUsageItem {
    const bedrockResponse = response as ConverseCommandOutput;
    return this.usageFrom(bedrockResponse.usage, model);
  }

  /**
   * Converse's `inputTokens` excludes cache reads and writes; `input` folds
   * them in so `cacheRead`/`cacheWrite` are subsets of it.
   */
  private usageFrom(
    usage: BedrockUsage | undefined,
    model: string,
  ): LlmUsageItem {
    const cacheRead = usage?.cacheReadInputTokens;
    const cacheWrite = usage?.cacheWriteInputTokens;
    const input =
      (usage?.inputTokens ?? 0) + (cacheRead ?? 0) + (cacheWrite ?? 0);
    const output = usage?.outputTokens ?? 0;
    const cacheWriteTtl = cacheWriteTtlFrom(
      (usage?.cacheDetails ?? []).map(({ inputTokens, ttl }) => ({
        tokens: inputTokens,
        ttl,
      })),
    );
    return {
      input,
      output,
      reasoning: 0,
      total: usage?.totalTokens ?? input + output,
      ...(cacheRead !== undefined ? { cacheRead } : {}),
      ...(cacheWrite !== undefined ? { cacheWrite } : {}),
      ...(cacheWriteTtl ? { cacheWriteTtl } : {}),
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
  ): BedrockContentBlock {
    return {
      toolResult: {
        toolUseId: toolCall.callId,
        content: [{ text: result.output }],
      },
    };
  }

  appendToolResult(
    request: unknown,
    toolCall: StandardToolCall,
    result: StandardToolResult,
  ): BedrockRequest {
    const bedrockRequest = request as BedrockRequest;
    const { messages } = bedrockRequest;
    const toolCallRaw = toolCall.raw as BedrockContentBlock;
    const toolResult = this.toolResultBlock({
      failed: result.success === false,
      model: bedrockRequest.modelId || this.defaultModel,
      output: result.output,
      toolUseId: toolCall.callId,
    });

    // The loop appends the model's message ahead of its results
    const turn = findLastAssistant(messages);
    const hasCall = turn?.content.some(
      (block) =>
        "toolUse" in block && block.toolUse.toolUseId === toolCall.callId,
    );
    if (!hasCall) {
      messages.push({ role: "assistant", content: [toolCallRaw] });
    }

    // Results of one turn share one user message
    const last = messages[messages.length - 1];
    if (last.role === "user") {
      last.content.push(toolResult);
    } else {
      messages.push({ role: "user", content: [toolResult] });
    }

    return bedrockRequest;
  }

  private toolResultBlock({
    failed,
    model,
    output,
    toolUseId,
  }: {
    failed?: boolean;
    model: string;
    output: string;
    toolUseId: string;
  }): BedrockContentBlock {
    return {
      toolResult: {
        toolUseId,
        content: [{ text: output }],
        ...(failed && BEDROCK_TOOL_STATUS_PATTERN.test(model)
          ? { status: "error" as const }
          : {}),
      },
    };
  }

  responseToNativeTurn(response: unknown): unknown[] {
    const message = (response as ConverseCommandOutput).output?.message;
    if (!message) return [];
    // Converse can return a blank text block but rejects one sent to it
    const content = (message.content ?? []).filter(
      ({ text }) => text === undefined || text.trim() !== "",
    );
    return [{ role: "assistant", content }];
  }

  dropReasoning(request: unknown): boolean {
    let dropped = false;
    for (const message of (request as BedrockRequest).messages) {
      const kept = message.content.filter(
        (block) => !("reasoningContent" in block),
      );
      if (kept.length === message.content.length) continue;
      message.content = kept;
      dropped = true;
    }
    return dropped;
  }

  //
  // History Management
  //

  responseToHistoryItems(response: unknown): LlmHistory {
    const bedrockResponse = response as ConverseCommandOutput;
    const historyItems: LlmHistory = [];

    if (bedrockResponse.stopReason === "tool_use") {
      return historyItems;
    }

    const content = bedrockResponse.output?.message?.content ?? [];
    const textBlock = (content as BedrockContentBlock[]).find(
      (block) => "text" in block,
    ) as { text: string } | undefined;

    if (textBlock) {
      historyItems.push({
        content: textBlock.text,
        role: "assistant",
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

    // The AWS SDK sets a literal `name`; the class name does not survive
    // bundling (esbuild emits `ThrottlingException2`) (#604)
    const errorName =
      (error as Error)?.name ?? (error as Error)?.constructor?.name;
    const errorMessage = (error as Error)?.message ?? "";

    if (
      errorName === "ThrottlingException" ||
      errorMessage.includes("ThrottlingException") ||
      errorMessage.includes("Too Many Requests")
    ) {
      return {
        error,
        category: ErrorCategory.RateLimit,
        shouldRetry: false,
        suggestedDelayMs: 60000,
      };
    }

    if (
      errorName === "ServiceUnavailableException" ||
      errorName === "InternalServerException" ||
      errorMessage.includes("ServiceUnavailableException") ||
      errorMessage.includes("InternalServerException")
    ) {
      return {
        error,
        category: ErrorCategory.Retryable,
        shouldRetry: true,
      };
    }

    if (
      errorName === "AccessDeniedException" ||
      errorName === "ValidationException" ||
      errorName === "ResourceNotFoundException" ||
      errorMessage.includes("AccessDeniedException") ||
      errorMessage.includes("ValidationException")
    ) {
      return {
        error,
        category: ErrorCategory.Unrecoverable,
        shouldRetry: false,
      };
    }

    if (isTransientNetworkError(error)) {
      return {
        error,
        category: ErrorCategory.Retryable,
        shouldRetry: true,
      };
    }

    return {
      error,
      category: ErrorCategory.Unknown,
      shouldRetry: true,
    };
  }

  //
  // Structured Output
  //

  override hasStructuredOutput(response: unknown): boolean {
    const bedrockResponse = response as AnnotatedBedrockResponse;
    if (bedrockResponse.__jaypieStructuredOutput) {
      return this.extractStructuredOutput(response) !== undefined;
    }
    // Fake-tool path: last content block is a structured_output toolUse
    const content = (bedrockResponse.output?.message?.content ??
      []) as BedrockContentBlock[];
    const last = content[content.length - 1];
    return (
      !!last &&
      "toolUse" in last &&
      last.toolUse.name === STRUCTURED_OUTPUT_TOOL_NAME
    );
  }

  override extractStructuredOutput(response: unknown): JsonObject | undefined {
    const bedrockResponse = response as AnnotatedBedrockResponse;

    if (bedrockResponse.__jaypieStructuredOutput) {
      const content = (bedrockResponse.output?.message?.content ??
        []) as BedrockContentBlock[];
      const textBlock = content.find((b) => "text" in b) as
        { text: string } | undefined;
      if (!textBlock) return undefined;
      return extractJson(textBlock.text);
    }

    // Fake-tool path
    const content = (bedrockResponse.output?.message?.content ??
      []) as BedrockContentBlock[];
    const last = content[content.length - 1];
    if (
      last &&
      "toolUse" in last &&
      last.toolUse.name === STRUCTURED_OUTPUT_TOOL_NAME
    ) {
      return last.toolUse.input as JsonObject;
    }
    return undefined;
  }

  //
  // Completion Detection
  //

  isComplete(response: unknown): boolean {
    const bedrockResponse = response as ConverseCommandOutput;
    return bedrockResponse.stopReason !== "tool_use";
  }

  //
  // Private Helpers
  //

  private extractContentFromMessage(
    message: { content?: unknown[] } | undefined,
  ): string | JsonObject | undefined {
    if (!message?.content) return undefined;

    const content = message.content as BedrockContentBlock[];
    const textBlock = content.find((block) => "text" in block) as
      { text: string } | undefined;

    return textBlock?.text;
  }
}

export const bedrockAdapter = new BedrockAdapter();
