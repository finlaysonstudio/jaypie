import { type LlmEffort, PROVIDER } from "../../constants.js";
import { BadRequestError } from "../../providers/openai/client.js";
import {
  grokVersion,
  type LlmEffortMapping,
  toXaiEffort,
} from "../../util/effort.js";
import { ClassifiedError, ErrorCategory } from "../types.js";
import { OpenAiAdapter } from "./OpenAiAdapter.js";

/**
 * Error-message substrings that indicate a transient xAI media-ingest flake.
 * The xAI ingest service enters a bad state after ~12 consecutive file-bearing
 * calls and rejects subsequent requests with HTTP 400. The condition is
 * self-clearing, so these errors should be retried with backoff rather than
 * surfaced as unrecoverable.
 *
 * See: github.com/finlaysonstudio/jaypie issue #301
 */
const TRANSIENT_INGEST_MESSAGE_PATTERNS = [
  "failed to ingest inline file bytes",
] as const;

function isTransientIngestError(error: unknown): boolean {
  if (!(error instanceof BadRequestError)) return false;
  const message = (error.message ?? "").toLowerCase();
  return TRANSIENT_INGEST_MESSAGE_PATTERNS.some((pattern) =>
    message.includes(pattern),
  );
}

// First bare Grok release that accepts `reasoning_effort`.
const GROK_EFFORT_FLOOR = { major: 4, minor: 3 } as const;

function atLeastGrok(
  model: string,
  { major, minor }: { major: number; minor: number },
): boolean {
  const version = grokVersion(model);
  if (!version) return false;
  return (
    version.major > major || (version.major === major && version.minor >= minor)
  );
}

/**
 * XaiAdapter extends OpenAiAdapter since xAI (Grok) uses an OpenAI-compatible API.
 * Name, default model, and transient-ingest-error detection are overridden;
 * all request building, response parsing, tool handling, and streaming are
 * inherited.
 */
export class XaiAdapter extends OpenAiAdapter {
  // @ts-expect-error Narrowing override: xAI name differs from parent's literal "openai"
  readonly name = PROVIDER.XAI.NAME;
  readonly defaultModel = PROVIDER.XAI.DEFAULT;

  /**
   * Grok gates reasoning effort by model, not by the OpenAI `gpt-*`/`o*`
   * patterns. Bare grok-4 reasons implicitly and rejects `reasoning_effort`;
   * explicit `*-reasoning` models and grok-4.3 onward accept it (grok-4.7
   * takes low | medium | high | xhigh, docs.x.ai verified 2026-12-21).
   */
  protected supportsReasoningEffort(model: string): boolean {
    if (/non-reasoning/.test(model)) return false;
    if (/reasoning/.test(model)) return true;
    return atLeastGrok(model, GROK_EFFORT_FLOOR);
  }

  protected mapReasoningEffort(
    effort: LlmEffort,
    model: string,
  ): LlmEffortMapping {
    return toXaiEffort(effort, { model });
  }

  /** xAI does not document `strict` on function tools, so it is never sent. */
  protected supportsToolStrict(): boolean {
    return false;
  }

  classifyError(error: unknown): ClassifiedError {
    if (isTransientIngestError(error)) {
      return {
        error,
        category: ErrorCategory.Retryable,
        shouldRetry: true,
      };
    }
    return super.classifyError(error);
  }
}

// Export singleton instance
export const xaiAdapter = new XaiAdapter();
