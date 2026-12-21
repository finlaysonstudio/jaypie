import { PROVIDER } from "../constants.js";

//
//
// Constants
//

// Non-streaming requests above ~16K output tokens risk HTTP timeouts
// (Anthropic guidance is to stream anything larger), so non-streaming
// defaults are capped here and only streaming requests resolve to the
// full model maximum. `operate()` streams its transport internally on
// Anthropic, Google, Mistral, OpenAI, xAI, and Meta (issue #603), so the cap
// now binds only `send()` and the adapters that still send non-streaming
// requests (Bedrock without streaming, Fireworks, OpenRouter).
const NON_STREAMING_MAX_TOKENS = PROVIDER.ANTHROPIC.MAX_TOKENS.DEFAULT;

// Bedrock routes Claude as `[region.]anthropic.<model>`; stripping the prefix
// lets those ids resolve through the Anthropic patterns below.
const BEDROCK_ANTHROPIC_PREFIX = /^(?:[a-z-]+\.)?anthropic\./;

// Maximum output tokens by model; first match wins.
// Providers without low output ceilings (OpenAI, xAI) are intentionally
// absent — their requests leave the limit unset.
const MODEL_MAX_OUTPUT_TOKENS: { pattern: RegExp; tokens: number }[] = [
  // Anthropic — https://platform.claude.com/docs/en/about-claude/models/overview
  { pattern: /^claude-opus-4-(0$|1$|1-|2025)/, tokens: 32_000 },
  { pattern: /^claude-opus-4-5/, tokens: 64_000 },
  { pattern: /^claude-sonnet-4-(0$|5$|5-|2025)/, tokens: 64_000 },
  { pattern: /claude-haiku-([5-9]|\d{2,})/, tokens: 128_000 },
  { pattern: /haiku/, tokens: 64_000 },
  { pattern: /claude|fable|mythos|opus|sonnet/, tokens: 128_000 },
  // Amazon (Bedrock) — limits confirmed live against Converse (2026-12-09)
  { pattern: /amazon\.ergo/, tokens: 131_072 },
  { pattern: /amazon\.nova-2-/, tokens: 65_535 },
  { pattern: /amazon\.nova-(lite|micro|pro)-v1/, tokens: 10_000 },
  // Google — https://ai.google.dev/gemini-api/docs/models
  { pattern: /gemini-(2\.5|3|4|helium)/, tokens: 65_536 },
  { pattern: /gemini/, tokens: 8_192 },
  // Mistral — https://docs.mistral.ai/models/overview
  // Listed not because Mistral publishes a low ceiling (context is 256K) but
  // because an unbounded completion is a real latency hazard here: with
  // response_format and tools together a Mistral model can degenerate into
  // restating its answer, and one uncapped `both` cell ran 7m57s in CI
  // (2026-08-02, on mistral-medium-3-5) against under 1.5s
  // for every other cell. This ceiling bounds that tail on every transport,
  // streamed operate() included (it guards degenerate restating, not HTTP
  // timeouts).
  { pattern: /^(ministral|mistral)/, tokens: 32_768 },
];

//
//
// Main
//

/**
 * Maximum output tokens the model supports, or undefined when unknown.
 */
export function maxOutputTokens(model: string): number | undefined {
  const normalized = model.replace(BEDROCK_ANTHROPIC_PREFIX, "");
  const match = MODEL_MAX_OUTPUT_TOKENS.find(({ pattern }) =>
    pattern.test(normalized),
  );
  return match?.tokens;
}

/**
 * Default output token limit for a request: the model maximum when
 * streaming, capped at the non-streaming maximum otherwise. Returns
 * undefined when the model's maximum is unknown.
 */
export function resolveMaxOutputTokens(
  model: string,
  { stream = false }: { stream?: boolean } = {},
): number | undefined {
  const max = maxOutputTokens(model);
  if (max === undefined) return undefined;
  return stream ? max : Math.min(max, NON_STREAMING_MAX_TOKENS);
}
