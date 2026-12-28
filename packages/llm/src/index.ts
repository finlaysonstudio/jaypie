export { default as Llm } from "./Llm.js";
export * as LLM from "./constants.js";
export type { LlmEffort, LlmEffortMap, LlmModelCost } from "./constants.js";
export type {
  LlmActiveTools,
  LlmCache,
  LlmCacheWriteTtl,
  LlmExchangeCallback,
  LlmExchangeEnvelope,
  LlmExchangePending,
  LlmExchangePendingCall,
  LlmExchangeRequest,
  LlmExchangeResolution,
  LlmExchangeResponse,
  LlmExchangeTiming,
  LlmFallbackConfig,
  LlmHistory,
  LlmIncompleteMode,
  LlmInputContent,
  LlmInputContentFile,
  LlmInputContentImage,
  LlmInputContentText,
  LlmInputMessage,
  LlmMessageOptions,
  LlmModelOption,
  LlmModelOptions,
  LlmOperateInput,
  LlmOperateInputContent,
  LlmOperateInputFile,
  LlmOperateInputImage,
  LlmOperateOptions,
  LlmOperateResponse,
  LlmOptions,
  LlmProgressCallback,
  LlmProgressEvent,
  LlmProgressToolCall,
  LlmProvider,
  LlmResumeOption,
  LlmToolResultInput,
  LlmTurnMessages,
  LlmUsage,
  LlmUsageItem,
} from "./types/LlmProvider.interface.js";
export {
  LlmMessageRole,
  LlmMessageType,
  LlmProgressEventType,
  LlmResponseErrorReason,
  LlmStopReason,
} from "./types/LlmProvider.interface.js";
export type {
  LlmOcrDocument,
  LlmOcrImage,
  LlmOcrOptions,
  LlmOcrPage,
  LlmOcrResolvedDocument,
  LlmOcrResponse,
  LlmOcrTableFormat,
  LlmOcrUsage,
} from "./types/LlmOcr.interface.js";
export type {
  LlmAnswer,
  LlmChoiceAnswer,
  LlmChoiceQuestion,
  LlmNoulAnswer,
  LlmNoulQuestion,
  LlmQuestion,
  LlmQuestionOptions,
  LlmQuestionResponse,
  LlmQuestions,
  LlmQuestionState,
  LlmQuestionText,
  LlmScoreAnswer,
  LlmScoreQuestion,
} from "./types/LlmQuestion.interface.js";
export { LlmQuestionType } from "./types/LlmQuestion.interface.js";
export {
  isLlmOperateInput,
  isLlmOperateInputContent,
  isLlmOperateInputFile,
  isLlmOperateInputImage,
} from "./types/LlmOperateInput.guards.js";
export type {
  LlmCallableTool,
  LlmExternalTool,
  LlmTool,
} from "./types/LlmTool.interface.js";
export type {
  LlmStreamChunk,
  LlmStreamChunkDone,
  LlmStreamChunkError,
  LlmStreamChunkText,
  LlmStreamChunkToolCall,
  LlmStreamChunkToolPending,
  LlmStreamChunkToolResult,
} from "./types/LlmStreamChunk.interface.js";
export { LlmStreamChunkType } from "./types/LlmStreamChunk.interface.js";

export { JaypieToolkit, toolkit, Toolkit, tools } from "./tools/index.js";
export type {
  ToolkitFilter,
  ToolkitFilterCriteria,
  ToolkitOptions,
} from "./tools/Toolkit.class.js";

// Errors
export {
  LlmAbortError,
  LlmError,
  LlmIncompleteError,
  LlmQuotaError,
  LlmRateLimitError,
  LlmTimeoutError,
  LlmTransientError,
  LlmUnrecoverableError,
} from "./errors/LlmError.js";
export type { LlmErrorOptions } from "./errors/LlmError.js";
export { ErrorCategory } from "./operate/types.js";

// Retry
export { RetryPolicy } from "./operate/retry/index.js";
export type {
  LlmRetryOptions,
  RetryPolicyConfig,
} from "./operate/retry/index.js";

// Exchange persistence
export { useExchangeStore } from "./observability/exchangeStore.js";
export type {
  ExchangeStore,
  ExchangeStoreFunction,
} from "./observability/exchangeStore.js";

// Utilities
export { extractReasoning } from "./util/extractReasoning.js";
export { resolveEffort } from "./util/resolveEffort.js";
export type { LlmEffortResolution } from "./util/resolveEffort.js";
export { resolveModelOptions } from "./util/modelOptions.js";
export type { LlmModelOptionsResolution } from "./util/modelOptions.js";
export { tokenCost } from "./util/tokenCost.js";
export {
  jsonSchemaToNaturalSchema,
  naturalSchemaToJsonSchema,
} from "./util/jsonSchema.js";
export { normalizeDistribution, peakConfidence } from "./question/index.js";

// Providers
export { BedrockProvider } from "./providers/bedrock/index.js";
export { FireworksProvider } from "./providers/fireworks/index.js";
/** @deprecated Use GoogleProvider — "Google" is the provider; Gemini is the model family */
export { GoogleProvider as GeminiProvider } from "./providers/google/index.js";
export { GoogleProvider } from "./providers/google/index.js";
export {
  LlamaCloudClient,
  LlamaCloudProvider,
} from "./providers/llamacloud/index.js";
export type {
  LlamaCloudFailedPage,
  LlamaCloudImageMetadata,
  LlamaCloudMarkdownPage,
  LlamaCloudParseConfiguration,
  LlamaCloudParseJob,
  LlamaCloudParseResult,
  LlamaCloudParseStatus,
  LlamaCloudParseTier,
  LlamaCloudTextPage,
} from "./providers/llamacloud/index.js";
export { MetaProvider } from "./providers/meta/index.js";
export { MistralProvider } from "./providers/mistral/index.js";
export type { OcrRequest } from "./providers/mistral/index.js";
export { OpenRouterProvider } from "./providers/openrouter/index.js";
export {
  TypeSafeClient,
  TypeSafeProvider,
} from "./providers/typesafe/index.js";
export type {
  TypeSafeModel,
  TypeSafeModelsResponse,
  TypeSafeSystemOneRequest,
  TypeSafeSystemOneResponse,
} from "./providers/typesafe/index.js";
export { XaiProvider } from "./providers/xai/index.js";
