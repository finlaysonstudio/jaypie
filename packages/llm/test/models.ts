//
// Model matrix configuration for `test/matrix.ts`.
//
// The model list is DERIVED from `src/constants.ts` (the MODEL.* catalog,
// including the BEDROCK and OPENROUTER subtrees, plus each PROVIDER.*.DEFAULT),
// so adding a model to the matrix only means editing constants — this file
// holds no model ids, and neither does the CI workflow. What lives here is
// test-only knowledge: which catalog ids the live matrix skips
// (`MATRIX_EXCLUDE`) and which capabilities a model is known not to support
// (`MATRIX_EXPECT`).
//
// Bedrock, Fireworks, and OpenRouter models are judged as collectives by
// `matrix.ts` — their expectations still drive the grid and the issue list, but
// the run fails on a lost row or column majority rather than on any one cell.
//
// `expect` documents the *expected* outcome per capability. The harness
// compares actual outcomes to these and flags mismatches:
//
//   "ok"   — capability works and produces no warnings
//   "warn" — capability works but is expected to emit a log.warn (e.g., an
//            adapter discarding content the provider cannot accept). A
//            structured_output emulation path is not one: it settles correctly
//            and logs at debug, so those cells expect "ok"
//   "skip" — capability is not exercised (e.g., model is text-only)
//   "fail" — capability is expected to fail outright
//
// Any capability not listed in `expect` defaults to "ok".

import {
  FORMAT_WITH_TOOLS_UNSUPPORTED,
  MODEL,
  PROVIDER,
} from "../src/constants.js";
import { determineModelProvider } from "../src/util/determineModelProvider.js";

export type Capability =
  | "plain"
  | "tools"
  | "reasoning"
  | "structured"
  | "both"
  | "pdf"
  | "image"
  | "temperature";

export type ExpectedOutcome = "ok" | "warn" | "skip" | "fail";

export interface ModelConfig {
  /** Model id, e.g. "claude-sonnet-4-5" or "openai/gpt-4o" (when provider="openrouter") */
  model: string;
  /** Optional explicit provider; auto-detected from the model id when omitted */
  provider?: string;
  /** Friendly label for the matrix output; defaults to `model` */
  label?: string;
  /** Per-capability expected outcomes; missing entries default to "ok" */
  expect?: Partial<Record<Capability, ExpectedOutcome>>;
}

export const CAPABILITIES: readonly Capability[] = [
  "plain",
  "tools",
  "reasoning",
  "structured",
  "both",
  "pdf",
  "image",
  "temperature",
] as const;

// MODEL.* ids the live matrix skips: unavailable, or deprecated aliases
// superseded by a first-class name.
const MATRIX_EXCLUDE = new Set<string>([
  // Retired from Fireworks serverless on 2026-11-07 ("Model not found").
  // The constant stays, deprecated, so callers get a type hint before a 404.
  MODEL.FIREWORKS.GPT_OSS,
  MODEL.MYTHOS,
  // Deprecated: Argon routes to Carbon for existing projects and refuses new
  // ones (2026-12-15); the contributor tier left the Meta Model API
  // 2026-12-16; Medium 3.5 is deprecated in favor of Large 4 (2026-10-31).
  MODEL.GEMINI_ARGON,
  MODEL.MISTRAL.MEDIUM,
  MODEL.MUSE_SPARK_CONTRIBUTOR,
  MODEL.GPT,
  MODEL.GPT_MINI,
  MODEL.GPT_NANO,
  // Document extraction over POST /v1/ocr, not chat completions — every
  // capability cell would fail by construction.
  MODEL.MISTRAL.OCR,
  // Document extraction over the LlamaCloud Parse API, not chat completions
  // — same reasoning as MODEL.MISTRAL.OCR. Exercised by `tsx test/ocr.ts`
  // and by the LlamaCloud hot spec instead.
  ...Object.values(MODEL.LLAMAPARSE),
  // A System One model answers typed questions and generates no text, so it
  // implements neither operate() nor send() and every capability cell would
  // fail by construction. It is exercised by `tsx test/question.ts` and by
  // the TypeSafe hot spec instead.
  MODEL.JEV,
]);

// Flatten MODEL.* (including the BEDROCK and OPENROUTER subtrees) into ids.
function catalogIds(node: unknown = MODEL, out: string[] = []): string[] {
  if (typeof node === "string") out.push(node);
  else if (node && typeof node === "object")
    for (const value of Object.values(node)) catalogIds(value, out);
  return out;
}

// Per-model expected-outcome overrides. Fireworks has no file/PDF input
// support (documents cannot be delivered as data: URIs) and only some catalog
// models are vision-capable (verified live 2026-07-19). Fireworks also rejects
// response_format combined with tools, so `both` engages the structured_output
// tool emulation on every Fireworks model — that path settles correctly and
// logs at debug, so those cells expect "ok". Mistral accepts the pair
// natively, but one model still needs the corrective turn — see below.
const MATRIX_EXPECT: Record<
  string,
  Partial<Record<Capability, ExpectedOutcome>>
> = {
  // DEEPSEEK_FLASH and GLM_FLASH advertise supports_image_input (Fireworks
  // models API, 2026-09-23). So do GLM (glm-5p4), INKLING, and INKLING_MINI
  // (Fireworks model pages, 2026-12-28).
  [MODEL.FIREWORKS.DEEPSEEK_FLASH]: { pdf: "skip" },
  [MODEL.FIREWORKS.GLM]: { pdf: "skip" },
  [MODEL.FIREWORKS.GLM_FLASH]: { pdf: "skip" },
  [MODEL.FIREWORKS.INKLING]: { pdf: "skip" },
  [MODEL.FIREWORKS.INKLING_MINI]: { pdf: "skip" },
  // KIMI advertised supports_image_input as kimi-k3 (Fireworks models API,
  // 2026-08-02), so it does not skip the image cell. kimi-k3p1-pro, named as
  // of 2026-12-20, is unverified live.
  [MODEL.FIREWORKS.KIMI]: { pdf: "skip" },
  // minimax-m3 advertised no image input (Fireworks models API, 2026-09-10);
  // M4 and M3.1 Flash, named as of 2026-12-20, are unverified live and keep
  // the skip until a run shows otherwise.
  [MODEL.FIREWORKS.MINIMAX]: { pdf: "skip", image: "skip" },
  [MODEL.FIREWORKS.MINIMAX_FLASH]: { pdf: "skip", image: "skip" },
  // NEMOTRON returned to the catalog on 2026-08-02 after being retired
  // 2026-07-21 for nondeterministic structured output (clean JSON, prose, or an
  // empty array from the same request). The nondeterminism persists: 6 for 6 on
  // resample (2026-08-02) and 8 for 8 again (2026-08-21), yet CI lost the cell
  // to "colors array missing or empty" on both 2026-08-19 and 2026-08-21. No
  // single expectation is right for a cell that answers differently to the same
  // request, so `structured` stays "ok" — the outcome the model reaches on the
  // large majority of samples — and the Fireworks collective in `matrix.ts`
  // absorbs the miss. One flaky cell no longer fails the run; a NEMOTRON row or
  // a `structured` column that goes red across the Fireworks block still does.
  // It advertises no image input.
  [MODEL.FIREWORKS.NEMOTRON]: { pdf: "skip", image: "skip" },
  // QWEN named qwen3p8-max from 2026-09-10 and names qwen4-max as of
  // 2026-12-20 (unverified live). Only pdf skips. The `structured` evidence
  // from issue #438 (12 of 13 samples) was measured against qwen3p7-plus and
  // does not carry over.
  [MODEL.FIREWORKS.QWEN]: { pdf: "skip" },
  // Ergo takes text only (model card, 2026-12-08): no image or document input.
  [MODEL.ERGO]: { image: "skip", pdf: "skip" },
  // MODEL.GROK carried `pdf: "skip"` while the alias named Grok 4.5, which read
  // the fixture PDF in only 2 of 9 live samples (2026-08-02) — the other seven
  // narrated a tool call in a cell that configures no tools and returned none
  // of the document's text. Grok 4.6 reads it 9 for 9 (2026-08-17), so the skip
  // is gone and every Grok cell is expected to pass. Grok 4.3 also passed 2 for
  // 2, which makes 4.5 the outlier rather than the fixture. Grok 4.7, which the
  // alias names as of 2026-09-21, passed all seven cells on its first live run.
  //
  // Mistral sends response_format and tools together natively. Large and
  // Medium cannot do so reliably; FORMAT_WITH_TOOLS_UNSUPPORTED marks them and
  // matrixExpect() skips their `both` cell, so it is not pinned here. Small
  // is expected to answer every cell cleanly.
  //
  // Large 4's document_url input fails on Mistral's side: "The model
  // `mistral-ocr-2512` does not exist for router `ocr`" on every sample
  // (2026-10-09, public preview). Drop the skip once the route answers.
  [MODEL.MISTRAL.LARGE]: { pdf: "skip" },
  [MODEL.NOVA_LITE]: { both: "skip" },
  [MODEL.NOVA_PRO]: { structured: "skip" },
};

/**
 * Expected outcomes for a model id, cataloged or not. A model marked in
 * FORMAT_WITH_TOOLS_UNSUPPORTED never runs `both`: the cell is known not to
 * settle, and operate() already warns about it.
 */
export function matrixExpect(
  model: string,
): Partial<Record<Capability, ExpectedOutcome>> | undefined {
  return FORMAT_WITH_TOOLS_UNSUPPORTED.includes(model)
    ? { ...MATRIX_EXPECT[model], both: "skip" }
    : MATRIX_EXPECT[model];
}

// Models under test = the whole MODEL.* catalog plus each provider's resolved
// default, deduped, minus the exclude set. Provider is resolved from the id so
// the matrix shards correctly by group (APP_GROUP).
//
// Mistral models stay in this list but no longer run in CI: the workflows drop
// the `mistral` shard because the provider's availability does not survive a
// per-push run (a 429 across all seven cells on 2026-09-05, an entitlement
// refusal before that). Run them on demand with APP_GROUP=mistral.
const MATRIX_MODELS: ModelConfig[] = [
  ...new Set([
    ...catalogIds(),
    PROVIDER.ANTHROPIC.DEFAULT,
    PROVIDER.BEDROCK.DEFAULT,
    PROVIDER.FIREWORKS.DEFAULT,
    PROVIDER.GOOGLE.DEFAULT,
    PROVIDER.META.DEFAULT,
    PROVIDER.MISTRAL.DEFAULT,
    PROVIDER.OPENAI.DEFAULT,
    PROVIDER.OPENROUTER.DEFAULT,
    PROVIDER.XAI.DEFAULT,
  ]),
]
  .filter((model) => !MATRIX_EXCLUDE.has(model))
  .map((model) => {
    const provider = determineModelProvider(model).provider;
    const expect = matrixExpect(model);
    return {
      model,
      ...(provider ? { provider } : {}),
      ...(expect ? { expect } : {}),
    };
  });

/**
 * Full matrix model list. The harness honors APP_MODELS (comma-separated ids)
 * to override, or APP_GROUP (comma-separated provider names) to shard by
 * provider. Defaults assume "ok" everywhere; only known limitations are pinned.
 */
export const MODELS: readonly ModelConfig[] = MATRIX_MODELS;
