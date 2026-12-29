import { log } from "@jaypie/logger";
import { JsonObject } from "@jaypie/types";

import { EFFORT, type LlmEffort, type LlmEffortMap } from "../constants.js";
import { rankModelKey } from "./modelKey.js";

/**
 * Result of translating the provider-neutral {@link LlmEffort} scale to a
 * provider's native reasoning control.
 */
export interface LlmEffortMapping<T extends string | number = string> {
  /**
   * True when the papering follows from the provider's native scale alone
   * (e.g. Grok has no rung above `high`, so `highest` always lands on `high`).
   * A known outcome tells the caller nothing it could act on, so it is never
   * logged. Absent means the papering depends on the specific model, which is
   * logged at trace. Only meaningful alongside `papered`.
   */
  known?: boolean;
  /**
   * True when the requested neutral level had no distinct native rung and was
   * collapsed or clamped onto a neighbor (e.g. `highest` -> Grok `high`, or
   * `highest` -> OpenAI `high` on a model predating `xhigh`).
   */
  papered: boolean;
  /** Native effort value for the target provider. */
  value: T;
}

/**
 * An adapter's answer to "what would this effort level send on this model":
 * the scale mapping plus the request fragment it merges in. Adapters return
 * `undefined` when the model has no reasoning control.
 */
export interface LlmEffortNative {
  mapping: LlmEffortMapping<string | number>;
  /** Request fragment, e.g. `{ thinkingConfig: { thinkingLevel: "LOW" } }` */
  native: JsonObject;
}

//
//
// Effort Map Resolution
//

/**
 * Resolve a call's `effort` (a single level or a per-model map) to the level
 * one attempt sends. A single level applies everywhere. A map resolves by
 * exact model id, then `MODEL` catalog key, then provider (or alias), then
 * `default`; no match returns `undefined`, leaving the provider default.
 */
export function resolveEffortLevel(
  effort: LlmEffort | LlmEffortMap | undefined,
  { model, provider }: { model?: string; provider?: string } = {},
): LlmEffort | undefined {
  if (effort === undefined || effort === null) return undefined;
  if (typeof effort === "string") return effort;

  let best: { level: LlmEffort; rank: number } | undefined;
  for (const [key, level] of Object.entries(effort)) {
    if (level === undefined) continue;
    const rank = rankModelKey(key, { model, provider });
    if (rank !== undefined && (!best || rank > best.rank)) {
      best = { level, rank };
    }
  }
  return best?.level;
}

/**
 * Replace a call's `effort` with the level this attempt resolves to. The
 * operate and stream loops run this first, so every request and exchange
 * downstream carries a single level.
 */
export function withResolvedEffort<
  TOptions extends { effort?: LlmEffort | LlmEffortMap; model?: string },
>(
  options: TOptions,
  { defaultModel, provider }: { defaultModel: string; provider: string },
): Omit<TOptions, "effort"> & { effort?: LlmEffort } {
  return {
    ...options,
    effort: resolveEffortLevel(options.effort, {
      model: options.model ?? defaultModel,
      provider,
    }),
  };
}

/**
 * Per-provider translation of the provider-neutral {@link LlmEffort} scale.
 *
 * The neutral enum (lowest → low → medium → high → highest) is a relative
 * five-point scale. Each table below maps it onto the target provider's native
 * effort control, keeping `medium`/`high` semantically aligned across providers
 * and using each provider's extra bottom (`minimal`) or top (`xhigh`/`max`)
 * rung where one exists. Providers with fewer levels collapse the ends and mark
 * the result `papered`. A single `effort` value is therefore safe to reuse
 * across providers and fallback chains.
 */

/**
 * Record a papered-over effort level. Papering that is `known` from the
 * provider's scale stays silent; model-dependent papering logs at debug so the
 * substitution stands out on the record.
 */
export function logPaperedEffort({
  mapping,
  model,
  provider,
  requested,
}: {
  mapping: LlmEffortMapping<string | number>;
  model: string;
  provider: string;
  requested: LlmEffort;
}): void {
  if (!mapping.papered || mapping.known) return;
  log.debug(
    `[llm] effort '${requested}' has no distinct tier on ${provider} model '${model}'; using '${mapping.value}'`,
  );
}

// OpenAI Responses API `reasoning.effort`.
// Full ladder: minimal | low | medium | high | xhigh | max (plus `none`).
// Availability is not uniform across the line:
//   - `xhigh` was introduced at gpt-5.2 and has been continuous since, so it is
//     safe for our gpt-5.4 default and everything newer.
//   - `minimal` shipped on gpt-5/5.1, was dropped at gpt-5.2, and returned on
//     the gpt-5.4 line; because that history is non-monotonic we only trust it
//     from gpt-5.4 (our default floor) through gpt-5. gpt-6 drops it again: the
//     gpt-6-astra model page lists low | medium | high | xhigh | max
//     (verified 2026-09-04).
//   - `max` sits above `xhigh` from gpt-6 onward, so `highest` reaches a real
//     top rung there instead of stopping at `xhigh`.
// Outside those windows (older gpt-5, o-series) the extreme rung is clamped and
// the mapping reports `papered: true`.
const OPENAI_EFFORT: Record<LlmEffort, string> = {
  [EFFORT.LOWEST]: "minimal",
  [EFFORT.LOW]: "low",
  [EFFORT.MEDIUM]: "medium",
  [EFFORT.HIGH]: "high",
  [EFFORT.HIGHEST]: "xhigh",
};

interface GptVersion {
  major: number;
  minor: number;
}

function openAiGptVersion(model: string): GptVersion | null {
  const match = model.match(/^gpt-(\d+)(?:\.(\d+))?/);
  if (!match) return null;
  return { major: Number(match[1]), minor: match[2] ? Number(match[2]) : 0 };
}

function atLeast(
  version: GptVersion | null,
  major: number,
  minor: number,
): boolean {
  if (!version) return false;
  return (
    version.major > major || (version.major === major && version.minor >= minor)
  );
}

export function toOpenAiEffort(
  effort: LlmEffort,
  { model }: { model: string },
): LlmEffortMapping {
  const native = OPENAI_EFFORT[effort];
  const version = openAiGptVersion(model);
  // `minimal` only from gpt-5.4 through the gpt-5 line (non-monotonic history;
  // absent on o-series, dropped again at gpt-6)
  if (
    native === "minimal" &&
    (!atLeast(version, 5, 4) || atLeast(version, 6, 0))
  ) {
    return { papered: true, value: "low" };
  }
  // `max` from gpt-6 onward; `xhigh` from gpt-5.2 onward (absent on older
  // gpt-5 and o-series)
  if (native === "xhigh") {
    if (atLeast(version, 6, 0)) return { papered: false, value: "max" };
    if (!atLeast(version, 5, 2)) return { papered: true, value: "high" };
  }
  return { papered: false, value: native };
}

// xAI Grok `reasoning_effort` — low | medium | high | xhigh. No sub-low rung,
// so `lowest` collapses onto `low`. `xhigh` exists from grok-4.6 onward
// (docs.x.ai reasoning guide, verified 2026-12-21), so `highest` reaches it
// there and is model-dependent papering onto `high` on older Grok.
const XAI_EFFORT: Record<LlmEffort, LlmEffortMapping> = {
  [EFFORT.LOWEST]: { known: true, papered: true, value: "low" },
  [EFFORT.LOW]: { papered: false, value: "low" },
  [EFFORT.MEDIUM]: { papered: false, value: "medium" },
  [EFFORT.HIGH]: { papered: false, value: "high" },
  [EFFORT.HIGHEST]: { papered: false, value: "xhigh" },
};

/** Parse `grok-<major>.<minor>`; bare `grok-4` reads as 4.0. */
export function grokVersion(model: string): GptVersion | null {
  const match = model.match(/^grok-(\d+)(?:\.(\d+))?/);
  if (!match) return null;
  return { major: Number(match[1]), minor: match[2] ? Number(match[2]) : 0 };
}

export function toXaiEffort(
  effort: LlmEffort,
  { model }: { model: string },
): LlmEffortMapping {
  const mapping = XAI_EFFORT[effort];
  if (mapping.value === "xhigh" && !atLeast(grokVersion(model), 4, 6)) {
    return { papered: true, value: "high" };
  }
  return mapping;
}

// Anthropic `output_config.effort` — low | medium | high | xhigh | max. No
// sub-low rung, so `lowest` collapses onto `low`; `highest` reaches `max`.
const ANTHROPIC_EFFORT: Record<LlmEffort, LlmEffortMapping> = {
  [EFFORT.LOWEST]: { known: true, papered: true, value: "low" },
  [EFFORT.LOW]: { papered: false, value: "low" },
  [EFFORT.MEDIUM]: { papered: false, value: "medium" },
  [EFFORT.HIGH]: { papered: false, value: "high" },
  [EFFORT.HIGHEST]: { papered: false, value: "max" },
};

export function toAnthropicEffort(effort: LlmEffort): LlmEffortMapping {
  return ANTHROPIC_EFFORT[effort];
}

// Gemini 3.x and 4 `thinkingConfig.thinkingLevel` — MINIMAL | LOW | MEDIUM |
// HIGH | XHIGH. XHIGH exists only on gemini-4-neon, gemini-4-hydrogen, and
// gemini-helium (Gemini thinking docs, verified 2026-12-21); elsewhere
// `highest` is model-dependent papering onto HIGH.
const GEMINI_THINKING_LEVEL: Record<LlmEffort, LlmEffortMapping> = {
  [EFFORT.LOWEST]: { papered: false, value: "MINIMAL" },
  [EFFORT.LOW]: { papered: false, value: "LOW" },
  [EFFORT.MEDIUM]: { papered: false, value: "MEDIUM" },
  [EFFORT.HIGH]: { papered: false, value: "HIGH" },
  [EFFORT.HIGHEST]: { papered: false, value: "XHIGH" },
};

export function toGeminiThinkingLevel(
  effort: LlmEffort,
  {
    minimal = true,
    xhigh = false,
  }: { minimal?: boolean; xhigh?: boolean } = {},
): LlmEffortMapping {
  // Gemini 4, 3.8 Flash, and 3.1 Pro reject MINIMAL with a 400 (verified
  // 2026-12-28), so `lowest` collapses onto LOW there.
  if (!minimal && effort === EFFORT.LOWEST) {
    return { known: true, papered: true, value: "LOW" };
  }
  if (!xhigh && effort === EFFORT.HIGHEST) {
    return { papered: true, value: "HIGH" };
  }
  return GEMINI_THINKING_LEVEL[effort];
}

// Gemini 2.5 `thinkingConfig.thinkingBudget` — every tier is a distinct token
// budget, so nothing is papered over. Floor (512) clears every 2.5 minimum;
// ceiling (24,576) is valid across 2.5 Pro (max 32,768) and Flash (max 24,576).
const GEMINI_THINKING_BUDGET: Record<LlmEffort, number> = {
  [EFFORT.LOWEST]: 512,
  [EFFORT.LOW]: 4096,
  [EFFORT.MEDIUM]: 8192,
  [EFFORT.HIGH]: 16384,
  [EFFORT.HIGHEST]: 24576,
};

export function toGeminiThinkingBudget(
  effort: LlmEffort,
): LlmEffortMapping<number> {
  return { papered: false, value: GEMINI_THINKING_BUDGET[effort] };
}

// Fireworks `reasoning_effort` — low | medium | high. Accepted on every model
// (the API no-ops where unsupported). No sub-low or top rung, so `lowest`
// collapses onto `low` and `highest` onto `high`.
const FIREWORKS_EFFORT: Record<LlmEffort, LlmEffortMapping> = {
  [EFFORT.LOWEST]: { known: true, papered: true, value: "low" },
  [EFFORT.LOW]: { papered: false, value: "low" },
  [EFFORT.MEDIUM]: { papered: false, value: "medium" },
  [EFFORT.HIGH]: { papered: false, value: "high" },
  [EFFORT.HIGHEST]: { known: true, papered: true, value: "high" },
};

export function toFireworksEffort(effort: LlmEffort): LlmEffortMapping {
  return FIREWORKS_EFFORT[effort];
}

// OpenRouter `reasoning.effort` — accepts minimal | low | medium | high |
// xhigh | max (plus `none`) and maps to the routed provider's nearest supported
// level itself, so nothing is papered here. `highest` sends `max`, the top of
// OpenRouter's ladder (verified 2026-12-21).
const OPENROUTER_EFFORT: Record<LlmEffort, string> = {
  [EFFORT.LOWEST]: "minimal",
  [EFFORT.LOW]: "low",
  [EFFORT.MEDIUM]: "medium",
  [EFFORT.HIGH]: "high",
  [EFFORT.HIGHEST]: "max",
};

export function toOpenRouterEffort(effort: LlmEffort): LlmEffortMapping {
  return { papered: false, value: OPENROUTER_EFFORT[effort] };
}

// Meta Model API `reasoning.effort` — minimal | low | medium | high | xhigh |
// max. `none` is rejected (Muse models always reason) and is never emitted.
// `max` is limited to the Standard-tier `muse-spark-1.3`, `muse-ember`, and
// `muse-wonder`; every other id (older Spark releases and every `-contributor`
// id) tops out at `xhigh`, so `highest` there is model-dependent papering and logs at debug.
const META_EFFORT: Record<LlmEffort, string> = {
  [EFFORT.LOWEST]: "minimal",
  [EFFORT.LOW]: "low",
  [EFFORT.MEDIUM]: "medium",
  [EFFORT.HIGH]: "high",
  [EFFORT.HIGHEST]: "xhigh",
};

const META_MAX_EFFORT_MODELS = [
  /^muse-ember-/,
  /^muse-spark-1\.3$/,
  /^muse-wonder-/,
] as const;

export function toMetaEffort(
  effort: LlmEffort,
  { model }: { model: string },
): LlmEffortMapping {
  const native = META_EFFORT[effort];
  if (native === "xhigh") {
    if (META_MAX_EFFORT_MODELS.some((pattern) => pattern.test(model))) {
      return { papered: false, value: "max" };
    }
    return { papered: true, value: "xhigh" };
  }
  return { papered: false, value: native };
}

// Mistral `reasoning_effort` — the request schema advertises
// none | minimal | low | medium | high | xhigh | max, but per-model validation
// is far tighter: every model that reasons at all accepts only `none` and
// `high` (verified live 2026-08-01), so the neutral scale collapses to a
// binary. Only the explicit floor disables reasoning outright; everything from
// `low` up asks for it.
const MISTRAL_EFFORT: Record<LlmEffort, LlmEffortMapping> = {
  [EFFORT.LOWEST]: { known: true, papered: true, value: "none" },
  [EFFORT.LOW]: { known: true, papered: true, value: "high" },
  [EFFORT.MEDIUM]: { known: true, papered: true, value: "high" },
  [EFFORT.HIGH]: { papered: false, value: "high" },
  [EFFORT.HIGHEST]: { known: true, papered: true, value: "high" },
};

export function toMistralEffort(effort: LlmEffort): LlmEffortMapping {
  return MISTRAL_EFFORT[effort];
}
