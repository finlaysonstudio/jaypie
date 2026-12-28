import { JsonObject } from "@jaypie/types";

import { type LlmEffort } from "../constants.js";

import {
  LlmCache,
  LlmHistory,
  LlmMessageType,
  LlmOperateOptions,
  LlmUsageItem,
} from "../types/LlmProvider.interface.js";
import { Toolkit } from "../tools/Toolkit.class.js";

//
//
// Provider-Agnostic Types
//

/**
 * Standardized tool call representation across providers
 */
export interface StandardToolCall {
  /** Unique identifier for this tool call */
  callId: string;
  /** Name of the tool being called */
  name: string;
  /** JSON string of arguments */
  arguments: string;
  /** Original provider-specific tool call object */
  raw: unknown;
}

/**
 * An external tool call collected for a park, with its resolved message
 */
export interface PendingToolCall extends StandardToolCall {
  /** Resolved `LlmTool.message`, when the tool defines one */
  message?: string;
}

/**
 * Standardized tool result to send back to the provider
 */
export interface StandardToolResult {
  /** The call ID this result corresponds to */
  callId: string;
  /** JSON string of the result */
  output: string;
  /** Whether the tool call was successful */
  success: boolean;
  /** Error message if the tool call failed */
  error?: string;
}

/**
 * Parsed response from a provider API call
 */
export interface ParsedResponse {
  /** The text content of the response, if any */
  content?: string | JsonObject;
  /** Whether the response contains tool calls */
  hasToolCalls: boolean;
  /**
   * The provider's reason the model stopped before finishing (an output
   * token ceiling, a content filter); undefined when the model finished
   */
  incompleteReason?: string;
  /** The stop reason from the provider */
  stopReason?: string;
  /** Usage information for this response */
  usage?: LlmUsageItem;
  /** Raw provider response for storage */
  raw: unknown;
}

/**
 * Context passed to hooks and utilities during the operate loop
 */
export interface OperateContext {
  /** The hooks configuration */
  hooks: LlmOperateOptions["hooks"];
  /** The operate options */
  options: LlmOperateOptions;
}

//
//
// Provider Request/Response Types
//

/**
 * Provider-agnostic request options
 * Each adapter will convert this to provider-specific format
 */
/**
 * Operate options once the loop has resolved `effort` (a single level or a
 * per-model map) to the one level this attempt sends.
 */
export type ResolvedOperateOptions = Omit<LlmOperateOptions, "effort"> & {
  effort?: LlmEffort;
};

export interface OperateRequest {
  /** The model to use */
  model: string;
  /** The conversation history/messages */
  messages: LlmHistory;
  /** System instructions (if separate from messages) */
  system?: string;
  /** Additional instructions to append */
  instructions?: string;
  /** Tools available for the model */
  tools?: ProviderToolDefinition[];
  /** Structured output format */
  format?: JsonObject;
  /** Normalized reasoning effort; adapters translate to provider-native control */
  effort?: LlmEffort;
  /**
   * How many user prompts the call began with, set once messages were added
   * between turns. Instructions stay with the last of them.
   */
  promptCount?: number;
  /** Provider-specific options */
  providerOptions?: JsonObject;
  /**
   * Prompt-caching control for the stable prefix (system + tools). `true`/
   * omitted = enabled@1h, `false`/`0` = disabled, `"5m"`/`"1h"` = enabled@ttl.
   */
  cache?: LlmCache;
  /** Whether the request will execute over a streaming transport */
  stream?: boolean;
  /** Sampling temperature (0-2 for most providers) */
  temperature?: number;
  /**
   * Set by OperateLoop on a corrective turn after a format request came back
   * as prose. Adapters that support the retry (see
   * `ProviderAdapter.supportsStructuredOutputRetry`) should offer only the
   * structured-output mechanism on this turn.
   */
  structuredOutputRetry?: boolean;
  /** User identifier for tracking */
  user?: string;
}

/**
 * Tool definition in provider-agnostic format
 */
export interface ProviderToolDefinition {
  /** Tool name */
  name: string;
  /** Tool description */
  description: string;
  /** JSON Schema for parameters */
  parameters: JsonObject;
}

//
//
// Error Classification Types
//

/**
 * Categories of errors for retry logic
 */
export enum ErrorCategory {
  /** The caller aborted the request through its own AbortSignal */
  Aborted = "aborted",
  /**
   * The provider cut the answer short (output token ceiling, content
   * filter). Never retried on the same model; a fallback chain moves on.
   */
  Incomplete = "incomplete",
  /** Error is transient and can be retried */
  Retryable = "retryable",
  /** Error is due to short-term rate limiting (retry after a delay) */
  RateLimit = "rate_limit",
  /**
   * Provider quota is exhausted or the account cannot be billed
   * (insufficient funds, daily quota, plan limit). Terminal and actionable —
   * retrying within the request budget will not help.
   */
  Quota = "quota",
  /** Error cannot be recovered from */
  Unrecoverable = "unrecoverable",
  /** Error type is unknown */
  Unknown = "unknown",
}

/**
 * Classified error with metadata
 */
export interface ClassifiedError {
  /** The original error */
  error: unknown;
  /** Category of the error */
  category: ErrorCategory;
  /** Whether a retry should be attempted */
  shouldRetry: boolean;
  /** Suggested delay before retry (if applicable) */
  suggestedDelayMs?: number;
  /**
   * For {@link ErrorCategory.Quota}, distinguishes an exhausted usage quota
   * from an account that cannot be billed (insufficient funds).
   */
  reason?: "quota" | "billing";
}

//
//
// Operate Loop State
//

// Import ResponseBuilder for type declaration
import type { ResponseBuilder } from "./response/ResponseBuilder.js";

/**
 * Internal state of the operate loop
 */
export interface OperateLoopState {
  /** Count of consecutive tool errors (resets on success) */
  consecutiveToolErrors: number;
  /** Set when the loop has taken a corrective structured-output turn */
  structuredOutputRetry?: boolean;
  /** Current conversation input/messages */
  currentInput: LlmHistory;
  /** Current turn number (0-indexed, incremented at start of each turn) */
  currentTurn: number;
  /**
   * Where the exchange's history delta began. Carried across a resume so the
   * final settlement's historyDelta spans the whole exchange, not one segment.
   */
  exchangeInitialHistoryLength?: number;
  /** Formatted output schema for structured output */
  formattedFormat?: JsonObject;
  /** Usage entries seeded from a resumed envelope (excluded from the tally) */
  initialUsageCount?: number;
  /** External tool calls the loop parked on this segment */
  pending?: PendingToolCall[];
  /** Turn count seeded from a resumed envelope (excluded from the tally) */
  resumedFromTurn?: number;
  /** Stop reason from the most recent model response */
  lastStopReason?: string;
  /** Model-request retries across all turns (exchange envelope) */
  retries: number;
  /** Maximum allowed turns */
  maxTurns: number;
  /** Names of every tool offered to the model (exchange envelope) */
  offeredTools?: string[];
  /** Prompts the call began with, once messages have been added */
  promptCount?: number;
  /** Response builder instance */
  responseBuilder: ResponseBuilder;
  /** Names of tool calls executed across all turns (report tally) */
  toolCallNames: string[];
  /** The toolkit for tool calls */
  toolkit?: Toolkit;
}

//
//
// Message Type Constants
//

/**
 * Re-export message type for convenience in adapters
 */
export { LlmMessageType };
