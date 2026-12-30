import {
  AnyValue,
  JsonObject,
  JsonReturn,
  NaturalMap,
  NaturalSchema,
} from "@jaypie/types";
import { z } from "zod/v4";
import { type LlmEffort, type LlmEffortMap } from "../constants.js";
import { type LlmRetryOptions } from "../operate/retry/RetryPolicy.js";
import { LlmTool } from "./LlmTool.interface.js";
import type {
  LlmQuestionOptions,
  LlmQuestionResponse,
  LlmQuestionState,
} from "./LlmQuestion.interface.js";
import type {
  LlmOcrDocument,
  LlmOcrOptions,
  LlmOcrResolvedDocument,
  LlmOcrResponse,
} from "./LlmOcr.interface.js";
import { LlmStreamChunk } from "./LlmStreamChunk.interface.js";
import { Toolkit, ToolkitFilter } from "../tools/Toolkit.class.js";

// Enums

export enum LlmMessageRole {
  Assistant = "assistant",
  Developer = "developer",
  System = "system",
  User = "user",
}

export enum LlmMessageType {
  FunctionCall = "function_call",
  FunctionCallOutput = "function_call_output",
  InputFile = "input_file",
  InputImage = "input_image",
  InputText = "input_text",
  ItemReference = "item_reference",
  Message = "message",
  OutputText = "output_text",
  Refusal = "refusal",
}

export enum LlmResponseStatus {
  Completed = "completed",
  Incomplete = "incomplete",
  InProgress = "in_progress",
}

// Errors

/**
 * Why the operate/stream loop settled a response with an error of its own
 * rather than relaying a provider failure. Present only on loop policy stops,
 * so a caller can tell an exhausted turn budget (`MaxTurns`, which shares
 * status 429 with a genuine provider rate limit) from a provider that refused
 * the request.
 */
export enum LlmResponseErrorReason {
  Incomplete = "incomplete",
  MaxTurns = "max_turns",
  ToolErrors = "tool_errors",
}

/**
 * Why the model stopped, normalized across providers. Each provider names
 * the same stops differently (Gemini `MAX_TOKENS`, Chat Completions
 * `length`, Anthropic `max_tokens`, OpenAI `max_output_tokens`); this is the
 * one vocabulary a caller branches on.
 */
export enum LlmStopReason {
  /** Blocked by a provider safety, recitation, or guardrail filter */
  ContentFilter = "content_filter",
  /** The model finished its answer */
  EndTurn = "end_turn",
  /** The output token ceiling cut the answer off */
  MaxTokens = "max_tokens",
  /** The model stopped short for a reason with no standard mapping */
  Other = "other",
  /** The model declined to answer */
  Refusal = "refusal",
  /** The model requested tool calls (turn budget spent, or calls parked) */
  ToolUse = "tool_use",
}

/**
 * What `operate` does with a response the provider cut short (an output
 * token ceiling, a content filter). A configured fallback chain moves past
 * one either way; this decides what reaches the caller once the chain is
 * spent.
 */
export type LlmIncompleteMode = "return" | "throw";

export interface LlmError {
  detail?: string;
  reason?: LlmResponseErrorReason;
  status: number | string;
  title: string;
}

// Input

export interface LlmInputContentFile {
  type: LlmMessageType.InputFile;
  file_data: File | string;
  file_id?: string;
  filename?: string;
}

export interface LlmInputContentImage {
  type: LlmMessageType.InputImage;
  detail?: File;
  file_id?: string;
  image_url?: string;
}

export interface LlmInputContentText {
  type: LlmMessageType.InputText;
  text: string;
}

export type LlmInputContent =
  LlmInputContentFile | LlmInputContentImage | LlmInputContentText;

/**
 * Represents the "Input message object" in the "input item list"
 * from [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses/create)
 */
export interface LlmInputMessage {
  content: string | Array<LlmInputContent>;
  role: LlmMessageRole;
  type?: LlmMessageType.Message;
}

// LlmOperateInput - Simplified input format with automatic file resolution

/**
 * File input that can be loaded from local filesystem, S3, or provided as base64 data.
 * For PDFs, specific pages can be extracted via the `pages` property.
 * If the file extension is an image type, it will be treated as an image internally.
 */
export interface LlmOperateInputFile {
  /** Path or filename (extension determines type via /\.(\w+)$/) */
  file: string;
  /** S3 bucket name (if present, load from S3) */
  bucket?: string;
  /** Specific pages to extract from PDF (omit = all pages) */
  pages?: number[];
  /** Base64 data (if present, use directly instead of loading from file) */
  data?: string;
}

/**
 * Image input that can be loaded from local filesystem, S3, or provided as base64 data.
 */
export interface LlmOperateInputImage {
  /** Path or filename */
  image: string;
  /** S3 bucket name (if present, load from S3) */
  bucket?: string;
  /** Base64 data (if present, use directly instead of loading from file) */
  data?: string;
}

/**
 * Content item in LlmOperateInput array.
 * Can be a string (text), file object, or image object.
 */
export type LlmOperateInputContent =
  string | LlmOperateInputFile | LlmOperateInputImage;

/**
 * Simplified input format for operate() that supports automatic file resolution.
 * Files/images are loaded from local filesystem, S3, or provided data.
 *
 * @example
 * ```typescript
 * const input: LlmOperateInput = [
 *   "Extract text from these documents",
 *   { file: "document.pdf", bucket: "my-bucket", pages: [1, 2, 3] },
 *   { image: "photo.png" },  // loads from local filesystem
 * ];
 * ```
 */
export type LlmOperateInput = LlmOperateInputContent[];

// Output
export interface LlmOutputContentText {
  annotations?: AnyValue[];
  text: string;
  type: LlmMessageType.OutputText;
}

interface LlmOutputRefusal {
  refusal: string;
  type: LlmMessageType.Refusal;
}

type LlmOutputContent = LlmOutputContentText | LlmOutputRefusal;

/**
 * Represents the "Output message object" in the "input item list"
 * from [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses/create)
 */
export interface LlmOutputMessage {
  content: string | Array<LlmOutputContent>;
  id?: string;
  role: LlmMessageRole.Assistant;
  status?: LlmResponseStatus;
  type?: LlmMessageType.Message;
}

type LlmOutputItem = LlmToolCall | LlmToolResult | LlmOutputMessage;

type LlmOutput = LlmOutputItem[];

// Tools

export interface LlmToolCall {
  arguments: string;
  call_id: string;
  id: string;
  name: string;
  type: LlmMessageType.FunctionCall;
  status: LlmResponseStatus;
}
export interface LlmToolResult {
  call_id: string;
  output: string;
  status?: LlmResponseStatus;
  type: LlmMessageType.FunctionCallOutput;
}

interface LlmItemReference {
  type: LlmMessageType.ItemReference;
  id: string;
}

// Options

export type LlmHistoryItem =
  LlmInputMessage | LlmItemReference | LlmOutputItem | LlmToolResult;

export type LlmHistory = LlmHistoryItem[];

/**
 * Configuration for a fallback provider.
 * Used when the primary provider fails with an unrecoverable error.
 */
export interface LlmFallbackConfig {
  /** Provider name (e.g., "openai", "anthropic", "google") */
  provider: string;
  /** Model to use with this provider (optional, uses provider default if not specified) */
  model?: string;
  /** API key for this provider (optional, uses environment variable if not specified) */
  apiKey?: string;
  /**
   * Reasoning effort for this entry only, replacing the call's `effort`
   * (single level or map) when it serves the request.
   */
  effort?: LlmEffort;
  /**
   * Provider-specific options for this entry only. A fallback never receives
   * the primary's `providerOptions`: they are shaped for another provider
   * (or model) and would break the request. Ignored when the call sets
   * `modelOptions`.
   *
   * @deprecated Use the call's `modelOptions` keyed by this entry's model or
   * provider. `providerOptions` is removed in 2.0.
   */
  providerOptions?: JsonObject;
  /**
   * Per-attempt deadline in milliseconds for this entry only, replacing the
   * call's `timeout` when it serves the request. `false` disables it.
   */
  timeout?: number | false;
}

/**
 * Provider-specific request fields keyed by exact model id, `MODEL` catalog
 * key, provider (or alias), or `default`. Every matching key merges into the
 * attempt's request.
 */
export type LlmModelOptions = {
  default?: JsonObject;
  [key: string]: JsonObject | undefined;
};

export interface LlmMessageOptions {
  data?: NaturalMap;
  model?: string;
  placeholders?: {
    message?: boolean;
    system?: boolean;
  };
  response?: NaturalSchema | z.ZodType;
  system?: string;
}

// Progress

export enum LlmProgressEventType {
  Done = "done",
  ModelRequest = "model_request",
  ModelResponse = "model_response",
  Retry = "retry",
  Start = "start",
  ToolCall = "tool_call",
  ToolError = "tool_error",
  ToolPending = "tool_pending",
  ToolResult = "tool_result",
}

export interface LlmProgressToolCall {
  /** JSON string of arguments (tool_call and tool_pending events only) */
  arguments?: string;
  /** Resolved `LlmTool.message`, when the tool defines one (tool_call and tool_pending events only) */
  message?: string;
  /** Tool name */
  name: string;
  /** Provider tool-call id — correlate the external result on this (tool_pending events only) */
  xid?: string;
}

/**
 * Lightweight, serializable progress event emitted by the operate loop.
 * Suitable for forwarding directly to websockets, queues, or UI updates.
 */
export interface LlmProgressEvent {
  /** Text or structured content (model_response, done) */
  content?: string | JsonObject;
  /** Error message (tool_error, retry) */
  error?: string;
  /** Maximum turns allowed for the loop (start) */
  maxTurns?: number;
  /** Model handling the request (start, model_request) */
  model?: string;
  /** Provider name (start) */
  provider?: string;
  /** The tool involved (tool_call, tool_result, tool_error) */
  tool?: LlmProgressToolCall;
  /** Tools the model requested (model_response) */
  toolCalls?: LlmProgressToolCall[];
  /** Current turn, 1-indexed */
  turn?: number;
  /** Event type */
  type: LlmProgressEventType;
  /** Usage: this turn for model_response, cumulative for done */
  usage?: LlmUsage;
}

export type LlmProgressCallback = (
  event: LlmProgressEvent,
) => unknown | Promise<unknown>;

// Exchange

/**
 * Serializable snapshot of the request side of one operate() call.
 * `input` is the raw, pre-interpolation input with multimodal parts preserved.
 */
export interface LlmExchangeRequest {
  cache?: LlmCache;
  data?: NaturalMap;
  /** Level this attempt resolved from the call's `effort` (single or map) */
  effort?: LlmEffort;
  explain?: boolean;
  /** Format normalized to JSON Schema (Zod/Natural already rendered) */
  format?: JsonObject;
  input: string | LlmHistory | LlmInputMessage | LlmOperateInput;
  instructions?: string;
  maxTurnsLimit?: number;
  /** Requested model (pre-fallback) */
  model?: string;
  placeholders?: {
    input?: boolean;
    instructions?: boolean;
    system?: boolean;
  };
  /** Options this attempt sent: resolved `modelOptions`, else `providerOptions` */
  providerOptions?: JsonObject;
  system?: string;
  temperature?: number;
  /** Names of every tool offered to the model, across all turns */
  tools?: string[];
  turns?: boolean | number;
  user?: string;
}

/**
 * Serializable snapshot of the response side of one operate() call.
 */
export interface LlmExchangeResponse {
  content?: string | JsonObject;
  error?: LlmError;
  /** Turns this call added to history (tool calls/results included); never the resent history */
  historyDelta: LlmHistory;
  reasoning?: string[];
  status: LlmResponseStatus;
  stopReason?: string;
  /** Per-model-call usage items (provider/model on each item) */
  usage: LlmUsage;
  /** Cumulative usage keyed `provider:model` */
  usageTotals?: Record<string, LlmUsageItem>;
}

/**
 * How the call was actually served after fallback and retry resolution.
 */
export interface LlmExchangeResolution {
  fallbackAttempts?: number;
  fallbackUsed?: boolean;
  /** Served model */
  model?: string;
  /** Served provider */
  provider?: string;
  /** Model-request retries within the served attempt */
  retries?: number;
}

export interface LlmExchangeTiming {
  /** Milliseconds of active loop time — a parked wait is not counted */
  duration: number;
  /** ISO 8601 */
  startedAt: string;
}

/**
 * One outstanding external tool call on a parked exchange.
 */
export interface LlmExchangePendingCall {
  /** JSON string of arguments */
  arguments: string;
  /** Resolved `LlmTool.message`, when the tool defines one */
  message?: string;
  name: string;
  /** Provider-native tool-call object; preserved for fidelity, JSON-serializable */
  raw?: unknown;
  /** Provider tool-call id — the external identifier results are correlated on */
  xid: string;
}

/**
 * Resume payload carried by a parked exchange envelope. Present only when
 * the loop suspended at one or more external tool calls; the envelope with
 * this block is everything `resume` needs to continue the turn later,
 * across process boundaries.
 */
export interface LlmExchangePending {
  calls: LlmExchangePendingCall[];
  consecutiveToolErrors: number;
  /** Full processed provider-neutral history at park, including the function_call items for `calls` */
  history: LlmHistory;
  /** Where this exchange's delta began, so the final settlement's historyDelta spans the whole exchange */
  initialHistoryLength: number;
  /** Turns consumed so far; counts against the resumed budget */
  turn: number;
}

/**
 * One serializable request/response envelope per operate() settlement
 * (success or failure). Contains no functions.
 */
export interface LlmExchangeEnvelope {
  /** Provider response id(s) per model turn, when available */
  ids?: string[];
  /** Present when the exchange is parked at external tool calls */
  pending?: LlmExchangePending;
  request: LlmExchangeRequest;
  resolution: LlmExchangeResolution;
  response: LlmExchangeResponse;
  timing: LlmExchangeTiming;
}

/**
 * The result of one external tool call, supplied on resume and correlated
 * on `xid`. Set `error` to report the call failed; it is formatted like the
 * loop's own error tool_result.
 */
export interface LlmToolResultInput {
  error?: string;
  output?: AnyValue;
  xid: string;
}

/**
 * Resume a parked exchange: pass the parked envelope back with one result
 * per outstanding call. Results must cover the pending calls exactly — no
 * provider accepts a partial tool-result turn; report a missing outcome as
 * an `error` result instead.
 */
export interface LlmResumeOption {
  exchange: LlmExchangeEnvelope;
  results: LlmToolResultInput[];
}

export type LlmExchangeCallback = (
  envelope: LlmExchangeEnvelope,
) => unknown | Promise<unknown>;

/**
 * Prompt-caching control for operate()/stream().
 * - `true` / omitted → caching enabled at the default TTL, `"1h"`
 * - `false` / `0` → caching disabled
 * - `"5m"` / `"1h"` → enabled at that TTL (TTL honored by Anthropic,
 *   OpenRouter, and Claude on Bedrock; other providers ignore it and cache
 *   with their own defaults)
 */
export type LlmCache = boolean | 0 | "5m" | "1h";

/** Chooses the tools a turn offers the model */
export type LlmActiveTools = (context: {
  /** The turn about to be requested, from 1 */
  turn: number;
}) => ToolkitFilter | undefined;

/** Supplies messages to add before a turn is requested */
export type LlmTurnMessages = (context: {
  /** The turn about to be requested, from 1 */
  turn: number;
}) => LlmInputMessage[] | undefined | Promise<LlmInputMessage[] | undefined>;

export interface LlmOperateOptions {
  /**
   * Limits the tools offered to the model, asked before each turn (from 1).
   * Return what `Toolkit.filter` accepts, or undefined to offer every tool.
   * It narrows what the model reads; every tool stays callable.
   */
  activeTools?: LlmActiveTools;
  /**
   * Prompt caching for the stable request prefix (system prompt + tools).
   * Enabled by default; pass `false`/`0` to opt out, or `"5m"`/`"1h"` to set
   * the TTL. See {@link LlmCache}.
   */
  cache?: LlmCache;
  data?: NaturalMap;
  /**
   * Provider-neutral reasoning effort (lowest | low | medium | high | highest).
   * Each provider translates it to its native control, spreading the scale
   * across the provider's range; omitting it leaves the provider default
   * untouched, so it is safe across a fallback chain. Providers without
   * reasoning control ignore it.
   *
   * A map sets the level per attempt: exact model id, then `MODEL` catalog
   * key, then provider (or alias such as `gemini`), then `default`; no match
   * leaves the provider default. See {@link LlmEffortMap}.
   */
  effort?: LlmEffort | LlmEffortMap;
  /**
   * Adds a required `__Explanation` parameter to each tool.
   *
   * @deprecated
   */
  explain?: boolean;
  /**
   * Set by the fallback chain while another model is waiting to take over, so
   * the attempt gives up at once on a call it is known not to finish (see
   * `FORMAT_WITH_TOOLS_UNSUPPORTED`) instead of warning and running it.
   *
   * @internal
   */
  failFast?: boolean;
  /** Chain of fallback providers to try if primary fails. Set to false to disable instance-level fallback. */
  fallback?: LlmFallbackConfig[] | false;
  format?: JsonObject | NaturalSchema | z.ZodType;
  history?: LlmHistory;
  hooks?: {
    afterEachModelResponse?: ({
      input,
      options,
      providerRequest,
      providerResponse,
      content,
      usage,
    }: {
      input: string | LlmHistory | LlmInputMessage;
      options?: LlmOperateOptions;
      providerRequest: any;
      providerResponse: any;
      content: string | JsonObject;
      usage: LlmUsage;
    }) => unknown | Promise<unknown>;
    afterEachTool?: ({
      result,
      toolName,
      args,
      message,
    }: {
      result: unknown;
      toolName: string;
      args: string;
      /** Resolved `LlmTool.message`, when the tool defines one */
      message?: string;
    }) => unknown | Promise<unknown>;
    beforeEachModelRequest?: ({
      input,
      options,
      providerRequest,
    }: {
      input: string | LlmHistory | LlmInputMessage;
      options?: LlmOperateOptions;
      providerRequest: any;
    }) => unknown | Promise<unknown>;
    beforeEachTool?: ({
      toolName,
      args,
      message,
    }: {
      toolName: string;
      args: string;
      /** Resolved `LlmTool.message`, when the tool defines one */
      message?: string;
    }) => unknown | Promise<unknown>;
    onRetryableModelError?: ({
      input,
      options,
      providerRequest,
      error,
    }: {
      input: string | LlmHistory | LlmInputMessage;
      options?: LlmOperateOptions;
      providerRequest: any;
      error: any;
    }) => unknown | Promise<unknown>;
    onToolError?: ({
      error,
      toolName,
      args,
      message,
    }: {
      error: Error;
      toolName: string;
      args: string;
      /** Resolved `LlmTool.message`, when the tool defines one */
      message?: string;
    }) => unknown | Promise<unknown>;
    onUnrecoverableModelError?: ({
      input,
      options,
      providerRequest,
      error,
    }: {
      input: string | LlmHistory | LlmInputMessage;
      options?: LlmOperateOptions;
      providerRequest: any;
      error: any;
    }) => unknown | Promise<unknown>;
  };
  /**
   * What reaches the caller when the provider cuts the answer short (output
   * token ceiling, content filter). A fallback chain advances past an
   * incomplete either way. `"return"` (default) hands back the partial with
   * `status: "incomplete"`; `"throw"` raises `LlmIncompleteError` carrying
   * that response. Loop policy stops (max turns, tool errors) are unaffected.
   */
  incomplete?: LlmIncompleteMode;
  instructions?: string;
  /**
   * Cap on `turns`, 72 when unset. Raise it to let a long agentic run use
   * more: `{ maxTurnsLimit: 100, turns: 100 }`. It grants no turns by itself;
   * `turns` still defaults to 24. A `turns` above the cap is reduced to it
   * with a warning.
   */
  maxTurnsLimit?: number;
  /**
   * Adds messages to the running conversation, asked once before each turn
   * (from 1). Returned messages follow the previous turn's tool results and
   * join `history` and the exchange envelope; undefined or an empty array adds
   * nothing. A retry does not ask again, and a fallback model receives what
   * earlier attempts were given. Not asked after the final answer.
   */
  messages?: LlmTurnMessages;
  model?: string;
  /**
   * Provider-specific request fields per model, resolved for every attempt
   * (primary, each fallback, and the linger pass). Every matching key merges,
   * least to most specific: `default`, provider (or alias such as `gemini`),
   * `MODEL` catalog key, exact model id. Objects merge deeply; arrays and
   * scalars replace. First-class fields (`effort`, `temperature`, `format`)
   * still win. When set, `providerOptions` is ignored. See
   * {@link LlmModelOptions}.
   */
  modelOptions?: LlmModelOptions;
  /**
   * Fires once per operate() settlement (success or failure) with a fully
   * serializable request/response envelope. Errors thrown by the callback
   * are logged and never interrupt the call.
   */
  onExchange?: LlmExchangeCallback;
  /**
   * Receives lightweight progress events as the operate loop runs:
   * start, model_request, model_response, tool_call, tool_result,
   * tool_error, retry, done. Errors thrown by the callback are logged
   * and never interrupt the loop.
   */
  onProgress?: LlmProgressCallback;
  placeholders?: {
    input?: boolean;
    instructions?: boolean;
    system?: boolean;
  };
  /**
   * Provider-specific request fields for the primary attempt only. Ignored
   * when `modelOptions` is set.
   *
   * @deprecated Use `modelOptions`, which reaches every attempt in a chain.
   * `providerOptions` is removed in 2.0.
   */
  providerOptions?: JsonObject;
  /**
   * Resume a parked exchange (one suspended at external tool calls) with
   * the outstanding results. The input argument must be omitted — the
   * conversation travels inside the envelope. The model defaults to the
   * envelope's served model and the fallback chain is skipped: call ids
   * and history are provider-bound.
   */
  resume?: LlmResumeOption;
  /**
   * Retry controls. A rate-limited request waits and retries by default
   * (`{ rateLimit: true }`), drawing on a budget separate from the
   * transient-error retries. Pass `{ rateLimit: false }` to restore the
   * terminal behavior where a 429 throws `LlmRateLimitError` immediately, or
   * `{ rateLimit: { maxRetries, maxDelayMs } }` to tune the budget. Quota
   * errors are never retried: waiting does not refill an exhausted plan.
   */
  retry?: LlmRetryOptions;
  /**
   * Caller-owned cancellation. Aborting it cancels the in-flight provider
   * request and settles the call: `operate()` rejects with `LlmAbortError`
   * and `stream()` yields a matching error chunk. A caller abort is never
   * retried. Abandoning a `stream()` generator aborts the upstream request
   * as well, with or without this option.
   */
  signal?: AbortSignal;
  system?: string;
  temperature?: number;
  /**
   * Per-attempt deadline in milliseconds. An `operate()` attempt still
   * unanswered at the deadline is aborted and throws `LlmTimeoutError`: it
   * retries on the transient budget, and a fallback chain moves straight to
   * its next model (the linger pass keeps the deadline). For `stream()` it is
   * an idle timeout, reset by every chunk. Unset or `false` applies none,
   * leaving the runtime's own socket timeouts (undici waits 300 s for
   * headers). A fallback entry's `timeout` replaces it for that entry.
   */
  timeout?: number | false;
  tools?: LlmTool[] | Toolkit;
  /**
   * Model requests allowed before the loop stops with `max_turns`. Default 24
   * (also `true` or a negative number); `false` or 0 allows one. Capped at 72
   * unless `maxTurnsLimit` raises it.
   */
  turns?: boolean | number;
  user?: string;
}

/**
 * A single model name, or a preference-ordered array of model names.
 * An array is interpreted as a fallback chain: index 0 is primary, later
 * entries are tried in order when earlier ones fail (provider auto-detected
 * per entry). Accepted by the `Llm` constructor and static/instance
 * `operate`/`send`/`stream` methods; normalized to a scalar model plus a
 * derived fallback chain before reaching providers.
 */
export type LlmModelOption = string | string[];

export interface LlmOptions {
  apiKey?: string;
  /** Chain of fallback providers to try if primary fails */
  fallback?: LlmFallbackConfig[];
  model?: string;
}

// Responses

/** Cache-write tokens keyed by TTL, using the same literals as `LlmCache` */
export interface LlmCacheWriteTtl {
  "1h"?: number;
  "5m"?: number;
}

/**
 * Token usage for one provider call, normalized so every provider reports the
 * same shape: `cacheRead` and `cacheWrite` are subsets of `input`, `reasoning`
 * is a subset of `output`, and `total` is `input + output`.
 */
export interface LlmUsageItem {
  /** All prompt tokens, including any served from or written to cache */
  input: number;
  /** All billed output tokens, including reasoning (thinking) */
  output: number;
  /** Reasoning (thinking) tokens; included in `output` */
  reasoning: number;
  /** `input + output` (the provider's own total when it reports one) */
  total: number;
  /** Prompt-cache tokens served from cache this call; included in `input` */
  cacheRead?: number;
  /** Prompt-cache tokens written to cache this call; included in `input` */
  cacheWrite?: number;
  /**
   * `cacheWrite` split by cache TTL, when the provider reports it (Anthropic,
   * Bedrock). Pricing reads each TTL's rate from it; unsplit writes bill at
   * the default TTL.
   */
  cacheWriteTtl?: LlmCacheWriteTtl;
  provider?: string;
  model?: string;
}

export type LlmUsage = LlmUsageItem[];

export interface LlmOperateResponse {
  content?: string | JsonObject;
  error?: LlmError;
  /**
   * Serializable exchange envelope for this call. Present only when
   * `onExchange` was passed or exchange persistence is enabled.
   */
  exchange?: LlmExchangeEnvelope;
  /** Number of providers attempted (1 = primary only, >1 = fallback(s) used) */
  fallbackAttempts?: number;
  /** Whether a fallback provider was used instead of the primary */
  fallbackUsed?: boolean;
  history: LlmHistory;
  model?: string;
  output: LlmOutput;
  /**
   * Outstanding external tool calls when the loop parked
   * (`status: "in_progress"`). Mirrors `exchange.pending.calls`.
   */
  pending?: LlmExchangePendingCall[];
  /** Which provider actually handled the request */
  provider?: string;
  reasoning: string[];
  responses: JsonReturn[];
  status: LlmResponseStatus;
  /**
   * Why the final model call stopped, normalized across providers. The
   * provider's own value rides `exchange.response.stopReason`.
   */
  stopReason?: LlmStopReason;
  usage: LlmUsage;
}

// Main

export interface LlmProvider {
  /**
   * Turn a document into per-page markdown. Implemented by document
   * extraction providers (Mistral OCR, LlamaParse); a chat provider without
   * it fails the attempt and a fallback chain moves on.
   */
  ocr?(
    document: LlmOcrDocument | LlmOcrResolvedDocument,
    options?: LlmOcrOptions,
  ): Promise<LlmOcrResponse>;
  operate?(
    input?: string | LlmHistory | LlmInputMessage | LlmOperateInput,
    options?: LlmOperateOptions,
  ): Promise<LlmOperateResponse>;
  /**
   * Answer typed questions about a state. Implemented natively by System One
   * providers; every other provider is served by the shared emulator.
   */
  question?(
    state: LlmQuestionState,
    options: LlmQuestionOptions,
  ): Promise<LlmQuestionResponse>;
  send(
    message: string,
    options?: LlmMessageOptions,
  ): Promise<string | JsonObject>;
  stream?(
    input?: string | LlmHistory | LlmInputMessage | LlmOperateInput,
    options?: LlmOperateOptions,
  ): AsyncIterable<LlmStreamChunk>;
}
