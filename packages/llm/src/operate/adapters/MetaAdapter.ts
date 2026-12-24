import { type LlmEffort, PROVIDER } from "../../constants.js";
import { OpenAiApiError } from "../../providers/openai/client.js";
import { type LlmEffortMapping, toMetaEffort } from "../../util/effort.js";
import { LlmMessageType } from "../../types/LlmProvider.interface.js";
import { ClassifiedError, ErrorCategory, OperateRequest } from "../types.js";
import { OpenAiAdapter } from "./OpenAiAdapter.js";

//
//
// Constants
//

/** Meta returns 402 when the account cannot be billed. */
const HTTP_PAYMENT_REQUIRED = 402;

type InputItem = Record<string, unknown>;

/** Every Muse Spark id reasons; `reasoning.effort` and summaries apply. */
const REASONING_MODEL_PATTERN = /^muse-(spark|wonder)/;

//
//
// Helpers
//

function isPaymentRequiredError(error: unknown): boolean {
  return (
    error instanceof OpenAiApiError && error.status === HTTP_PAYMENT_REQUIRED
  );
}

/**
 * Place each `function_call_output` directly after the call it answers. An
 * output with no matching call keeps its place.
 */
function pairOutputsWithCalls(input: InputItem[]): InputItem[] {
  const outputs = new Map<unknown, InputItem>();
  for (const item of input) {
    if (item.type === LlmMessageType.FunctionCallOutput) {
      outputs.set(item.call_id, item);
    }
  }
  const paired = new Set<InputItem>();
  for (const { call_id, type } of input) {
    const output = outputs.get(call_id);
    if (type === LlmMessageType.FunctionCall && output) paired.add(output);
  }
  return input.flatMap((item) => {
    if (paired.has(item)) return [];
    const output =
      item.type === LlmMessageType.FunctionCall && outputs.get(item.call_id);
    return output ? [item, output] : [item];
  });
}

//
//
// Main
//

/**
 * MetaAdapter extends OpenAiAdapter since Meta's Model API serves the OpenAI
 * Responses protocol: typed `input` items, `reasoning` items with
 * `encrypted_content`, `function_call` / `function_call_output`,
 * `text.format`, `prompt_cache_key`, and `input_file` data URIs. Request
 * building, response parsing, tool handling, and streaming are inherited.
 *
 * Divergences handled here:
 * - `user` is deprecated on Meta in favor of `safety_identifier`, so the
 *   field is renamed on the outgoing request.
 * - Reasoning is gated by the `muse-spark` and `muse-wonder` names rather than OpenAI's
 *   `gpt-5+` / o-series patterns, for both `reasoning.effort` and
 *   `reasoning.summary`.
 * - The effort ladder is minimal..max, with `max` limited to the Standard-tier
 *   `muse-spark-1.3` and `muse-wonder`; `none` is rejected and never emitted.
 * - Parallel calls followed by their outputs are refused with "No tool output
 *   found for function call" (live matrix, 2026-12-24), so each output is sent
 *   directly after its call.
 * - A 402 is a billing failure, not a transient fault, and is not retried.
 */
export class MetaAdapter extends OpenAiAdapter {
  // @ts-expect-error Narrowing override: Meta name differs from parent's literal "openai"
  readonly name = PROVIDER.META.NAME;
  readonly defaultModel = PROVIDER.META.DEFAULT;

  protected supportsReasoningEffort(model: string): boolean {
    return REASONING_MODEL_PATTERN.test(model);
  }

  protected supportsReasoningSummary(model: string): boolean {
    return REASONING_MODEL_PATTERN.test(model);
  }

  protected mapReasoningEffort(
    effort: LlmEffort,
    model: string,
  ): LlmEffortMapping {
    return toMetaEffort(effort, { model });
  }

  buildRequest(request: OperateRequest): unknown {
    const metaRequest = super.buildRequest(request) as Record<string, unknown>;

    // Meta names `safety_identifier` as the successor to the deprecated
    // `user` field; carry the same value under the current name.
    if (metaRequest.user !== undefined) {
      metaRequest.safety_identifier = metaRequest.user;
      delete metaRequest.user;
    }

    return metaRequest;
  }

  protected toWireRequest(
    request: Record<string, unknown>,
  ): Record<string, unknown> {
    return Array.isArray(request.input)
      ? { ...request, input: pairOutputsWithCalls(request.input) }
      : request;
  }

  classifyError(error: unknown): ClassifiedError {
    if (isPaymentRequiredError(error)) {
      return {
        category: ErrorCategory.Quota,
        error,
        reason: "billing",
        shouldRetry: false,
      };
    }
    return super.classifyError(error);
  }
}

// Export singleton instance
export const metaAdapter = new MetaAdapter();
