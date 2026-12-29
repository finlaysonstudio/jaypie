/**
 * Provider-neutral reasoning-effort levels — a five-point relative scale that
 * deliberately borrows no provider's vocabulary. Each adapter translates these
 * to its provider's native control (OpenAI `reasoning.effort`, Anthropic
 * `output_config.effort`, Gemini `thinkingLevel`/`thinkingBudget`, Grok
 * `reasoning_effort`, OpenRouter `reasoning.effort`), spreading the scale across
 * the provider's available range. Omitting `effort` leaves the provider default
 * untouched, so it is safe to set across a fallback chain.
 */
export const EFFORT = {
  LOWEST: "lowest",
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
  HIGHEST: "highest",
} as const;

export type LlmEffort = (typeof EFFORT)[keyof typeof EFFORT];

/**
 * Per-model reasoning effort. Each attempt (primary, fallback, linger pass)
 * resolves its level in this order, first match wins:
 *
 * 1. Exact model id (`"gpt-6-sol"`)
 * 2. `MODEL` catalog key whose value is exactly the model (`"sol"`,
 *    `"gemini_flash"`, `"fireworks.glm"`); case-insensitive
 * 3. Provider name (`"openai"`, `"anthropic"`, `"google"`), or a provider
 *    alias (`"gemini"`)
 * 4. `default`
 * 5. No match leaves the provider default untouched
 */
export type LlmEffortMap = {
  default?: LlmEffort;
  [key: string]: LlmEffort | undefined;
};

export const MODEL = {
  // Amazon (Ergo and Nova; the only first-class models served over Bedrock.
  // Bedrock also resells other vendors, but those routes are not catalogued —
  // reach them by passing the literal id, which determineModelProvider resolves
  // to bedrock.) Ergo serves only cross-Region profiles (`global.`, `us.`); the
  // catalog names `global.`, the cheaper and wider of the two.
  ERGO: "global.amazon.ergo-1.0",
  NOVA_LITE: "us.amazon.nova-2-lite-v1:0",
  NOVA_PRO: "amazon.nova-pro-v1:0",
  // Anthropic
  FABLE: "claude-fable-5-2",
  OPUS: "claude-opus-5-6",
  SONNET: "claude-sonnet-5-6",
  HAIKU: "claude-haiku-5-5",
  MYTHOS: "claude-mythos-5-2",
  // Fireworks (serverless open models; ids provided by operator)
  FIREWORKS: {
    // deepseek-v4-pro-0813 left serverless on 2026-09-26 (supportsServerless:
    // false, no deprecation date); DEEPSEEK now shares the flash id. Both name
    // the 1214 checkpoint as of 2026-12-20; no V4.1 Pro is on serverless.
    DEEPSEEK: "accounts/fireworks/models/deepseek-v4p1-flash-1214",
    DEEPSEEK_FLASH: "accounts/fireworks/models/deepseek-v4p1-flash-1214",
    GLM: "accounts/fireworks/models/glm-5p4",
    GLM_FLASH: "accounts/fireworks/models/glm-5p3-flash",
    /**
     * @deprecated Fireworks retired gpt-oss-120b from serverless on
     * 2026-11-07; requests return "Model not found". Use a dedicated
     * deployment, or another `MODEL.FIREWORKS.*` id.
     */
    GPT_OSS: "accounts/fireworks/models/gpt-oss-120b",
    // The original inkling left serverless on 2026-11-07; INKLING names its
    // successor as of 2026-12-28.
    INKLING: "accounts/fireworks/models/inkling-2-small",
    // Inkling 2 Mini is deliberately absent. inkling-2-mini answers operate()
    // but not stream() after tool turns: the vault password was missing from
    // the final answer on 3 of 3 live attempts of the reasoning cell
    // (2026-12-28). It passed the other cells. Its COST entry is retained.
    KIMI: "accounts/fireworks/models/kimi-k3p1-pro",
    MINIMAX: "accounts/fireworks/models/minimax-m4",
    MINIMAX_FLASH: "accounts/fireworks/models/minimax-m3p1-flash",
    // Muse Glimmer is absent here: Fireworks no longer serves it (404,
    // 2026-12-28). Glimmer 1.5 is MODEL.OPENROUTER.MUSE_GLIMMER. The older
    // muse-glimmer-30b was never cataloged. It ignores the native
    // response_format and answers a format request in prose, then writes the
    // corrective turn's tool call as *text*
    // (`structured_output(colors=["Red", "Yellow", "Blue"])`) rather than
    // emitting a real call, so the loop burns its whole turn budget and settles
    // with nothing usable — 0 for 6 live (2026-08-17). Structured output is a
    // baseline expectation of operate(), so the model is not cataloged. Its
    // COST entry is retained per policy.
    NEMOTRON: "accounts/fireworks/models/nemotron-3-ultra-nvfp4",
    // NEMOTRON_LIGHTNING is deliberately absent. nemotron-lightning-3p5-30b-a3b
    // does not support tools or structured output: a json_schema
    // response_format hangs with no response, and after a tool call it answers
    // in prose, so the tools, structured, and both cells time out at 180s
    // (2026-09-24). Tools and structured output are baseline expectations of
    // operate(), so the model is not listed as supported. Its COST entry is
    // retained per policy.
    // NEMOTRON_LIGHTNING: "accounts/fireworks/models/nemotron-lightning-3p5-30b-a3b",
    QWEN: "accounts/fireworks/models/qwen4-max",
  },
  // Google. Gemini 4 ranks Carbon > Neon > Hydrogen, with Helium succeeding
  // Hydrogen at the same price (verified 2026-12-20). Helium's id carries no
  // "4"; Google gives no reason.
  /**
   * @deprecated Google deprecated Argon; since 2026-12-15 existing projects
   * route to gemini-4-carbon at Carbon rates and new projects cannot call it.
   * Use MODEL.GEMINI_CARBON.
   */
  GEMINI_ARGON: "gemini-4-argon",
  GEMINI_CARBON: "gemini-4-carbon",
  GEMINI_FLASH: "gemini-3.8-flash",
  GEMINI_FLASH_LITE: "gemini-3.5-flash-lite",
  GEMINI_HELIUM: "gemini-helium",
  GEMINI_HYDROGEN: "gemini-4-hydrogen",
  GEMINI_NEON: "gemini-4-neon",
  GEMINI_PRO: "gemini-3.1-pro-preview",
  // LlamaCloud (LlamaParse; https://developers.llamaindex.ai/python/cloud/llamaparse)
  // Document extraction over the Parse API v2, not chat completions. The
  // parse tier is the model id: `determineModelProvider` routes each id to
  // the llamacloud provider, which maps the suffix to the API's `tier`, so a
  // fallback chain reads as a plain model list. Priced per page in PAGE_COST,
  // never in COST; excluded from the chat matrix. The API version is pinned
  // at PROVIDER.LLAMACLOUD.VERSION.
  LLAMAPARSE: {
    AGENTIC: "llamaparse-agentic",
    AGENTIC_PLUS: "llamaparse-agentic-plus",
    COST_EFFECTIVE: "llamaparse-cost-effective",
    FAST: "llamaparse-fast",
  },
  // Meta (Model API; https://dev.meta.ai/docs/models)
  // Meta's smallest model, for high-volume tool calls and subtasks. Takes the
  // same requests as Muse Spark and accepts reasoning.effort `max`.
  MUSE_EMBER: "muse-ember-1.1",
  MUSE_SPARK: "muse-spark-1.3",
  /**
   * @deprecated Meta removed every `-contributor` id from the Model API on
   * 2026-12-16; requests fail. Use MODEL.MUSE_SPARK.
   */
  MUSE_SPARK_CONTRIBUTOR: "muse-spark-1.3-contributor",
  // Meta's larger model for long-running work (preview as of 2026-12-20).
  // Takes the same requests as Muse Spark and accepts reasoning.effort `max`.
  MUSE_WONDER: "muse-wonder-1.0",
  // Mistral
  MISTRAL: {
    // Large 4, GA (public preview from 2026-10-06; GA per the model card as
    // of 2026-12-20). Two known gaps, both verified live on 2026-10-09: it cannot combine tools
    // with response_format (marked in FORMAT_WITH_TOOLS_UNSUPPORTED), and its
    // document_url input answers "The model `mistral-ocr-2512` does not exist
    // for router `ocr`", so PDFs fail until Mistral fixes the route.
    LARGE: "mistral-large-4-0",
    // Cataloged again as of 2026-10-09, having been removed 2026-08-02 because
    // it will not converge when tools and response_format are combined: it
    // re-calls the tool instead of answering from the result, and has been
    // observed emitting concatenated JSON as the tool *name* and hanging a
    // request to a headers timeout. That limit is now marked in
    // FORMAT_WITH_TOOLS_UNSUPPORTED rather than keeping the model out.
    /**
     * @deprecated Mistral deprecated Medium 3.5 on 2026-10-31 (retires
     * 2027-04-30) and names Large 4 for new integrations. Use
     * MODEL.MISTRAL.LARGE.
     */
    MEDIUM: "mistral-medium-3-5", // mistral-medium-latest
    // Document extraction over POST /v1/ocr, not chat completions. Priced per
    // page, so it carries no COST entry and is excluded from the chat matrix.
    OCR: "mistral-ocr-4-1",
    SMALL: "mistral-small-2603", // mistral-small-latest
  },
  // OpenAI
  ASTRA: "gpt-6.3-astra",
  SOL: "gpt-6.2-sol",
  TERRA: "gpt-6.1-terra",
  LUNA: "gpt-6-luna",
  /** @deprecated use MODEL.SOL (gpt-6-sol) */
  GPT: "gpt-5.5",
  /** @deprecated use MODEL.TERRA (gpt-5.6-terra) */
  GPT_MINI: "gpt-5.4-mini",
  /** @deprecated use MODEL.LUNA (gpt-6-luna) */
  GPT_NANO: "gpt-5.4-nano",
  // TypeSafe (System One; answers typed questions, generates no text)
  // Pinned to the versioned id the API echoes on every response. `jev-latest`
  // and `jev-preview` are aliases TypeSafe repoints; COST is keyed by literal
  // id, so the catalog names the version it prices. Both aliases still route
  // to the provider through MODEL_MATCH_WORDS.
  // 1.16 is TypeSafe's first long-term-support release (2026-12-16), supported
  // through at least 2028-12-16. 1.15 was never public.
  JEV: "jev-1.16.0",
  // xAI
  // Pinned to a literal version rather than the `grok-latest` alias. COST is
  // keyed by literal id, so an alias xAI repoints would leave the catalog
  // priced for a model it no longer names. That is not hypothetical here:
  // `grok-latest` resolved to `grok-4.3` on 2026-08-02 (verified against the
  // API, which echoes the resolved id) at $1.25/$2.50, while Grok 4.5 bills
  // $2.00/$6.00. The day xAI moves the alias, an unpinned catalog understates
  // output cost by 140% with nothing to signal it.
  GROK: "grok-4.7",
  // OpenRouter (provider-prefixed routes; traversed by the OpenRouter hot test)
  OPENROUTER: {
    GLM: "z-ai/glm-5.3-flash",
    LUNA: "openai/gpt-6-luna",
    MIMO: "xiaomi/mimo-v2.6-flash-mopd",
    // Open-weight, and not served by the Meta Model API. Passed every matrix
    // cell on 3 of 3 live runs (2026-12-28). The older meta/muse-glimmer-30b
    // failed `both` on 3 of 3.
    MUSE_GLIMMER: "meta/muse-glimmer-1.5",
    SONNET: "anthropic/claude-sonnet-5.6",
  },
};

/** Price of one million tokens, in US dollars. */
export interface LlmModelCost {
  /**
   * Cache-read (cached input) tokens. Omitted when the provider does not price
   * cache reads separately from uncached input.
   */
  cachedInputRead?: number;
  /**
   * Cache-write tokens. A scalar when the rate does not vary by TTL (`0` where
   * the provider publishes a free write); keyed by the same `"5m"` / `"1h"`
   * literals as `LlmCache` when it does, so a cost calculation reads the TTL
   * straight off `OperateRequest.cache`. Omitted means cache writes bill at the
   * `input` rate.
   */
  cachedInputWrite?: number | { "1h": number; "5m": number };
  /** Uncached input tokens. */
  input: number;
  /** Output tokens. */
  output: number;
  /**
   * Reasoning tokens, when billed at a rate other than `output`. Omitted means
   * reasoning bills as output, which is true of every provider listed here.
   */
  reasoning?: number;
}

/**
 * Standard list price per million tokens, keyed by literal model id (verified
 * 2026-08-17). Keys are string literals rather than `MODEL.*` references so a
 * model retired from the catalog keeps its price here: historic ids stay
 * priceable after they leave `MODEL.*`, which is what makes replaying old
 * usage records possible.
 *
 * Caveats the numbers cannot carry:
 * - **Standard rate only.** Introductory, batch, flex, priority, fast-mode, and
 *   data-residency rates are excluded. An introductory rate that a provider
 *   later adopts as its standard price is no longer introductory and is listed:
 *   Sonnet 5's launch rate is now its standard rate.
 * - **Cache writes are Anthropic-only.** Bedrock publishes a literal $0 write
 *   for Amazon's own models, recorded here as `cachedInputWrite: 0`. Fireworks
 *   writes bill at the input rate. Meta, OpenAI, and xAI discount reads
 *   automatically and publish no write premium. Google charges nothing to write an implicit
 *   cache; explicit caching bills storage per hour, a unit this table does not
 *   carry (and one `@jaypie/llm` does not wire).
 * - **Short-context tier.** Long-prompt surcharges are not modeled: Gemini 3.1
 *   Pro doubles above 200K, Grok doubles at 200K, GPT-5.5 is 2x in / 1.5x out
 *   above 272K.
 * - **Text rates.** Gemini prices audio input higher than text/image/video.
 * - **Proxy routes are deliberately absent.** `MODEL.OPENROUTER.*`, and any
 *   uncatalogued Bedrock id reselling a third-party model, are another vendor's
 *   model behind a gateway, priced per route and per region, so no single rate
 *   here would be correct. Price those against the backend model, or against
 *   the gateway's own published rate. Amazon's own Ergo and Nova models are
 *   first-class, not proxies, and are priced below at the standard on-demand
 *   rate (`us.` geo profile for Nova 2 Lite, whose `global.` profile is cheaper
 *   and is not modeled; both Ergo profiles).
 *
 * Unlisted ids return `undefined` — callers must handle a miss.
 */
export const COST: Record<string, LlmModelCost> = {
  // Amazon. Nova: AWS Price List API, AmazonBedrock/us-east-1 (published
  // 2026-07-20; us-west-2 identical). https://aws.amazon.com/bedrock/pricing/
  // renders its tables in JavaScript, so the Price List offer file is the
  // citable source. Nova 2 Lite is quoted at the `us.` geo rate this catalog's
  // id bills against; the `global.` profile is $0.30/$2.50 and is not modeled.
  // Ergo: https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html
  // (Standard tier; Flex and Batch match; cache writes hold 30 minutes). Both
  // cross-Region profiles are priced; the in-Region `amazon.ergo-1.0` is not
  // invocable.
  "amazon.nova-lite-v1:0": {
    cachedInputRead: 0.015,
    cachedInputWrite: 0,
    input: 0.06,
    output: 0.24,
  },
  "amazon.nova-pro-v1:0": {
    cachedInputRead: 0.2,
    cachedInputWrite: 0,
    input: 0.8,
    output: 3.2,
  },
  "global.amazon.ergo-1.0": {
    cachedInputRead: 0.03,
    cachedInputWrite: 1.25,
    input: 1.0,
    output: 3.0,
  },
  "us.amazon.ergo-1.0": {
    cachedInputRead: 0.033,
    cachedInputWrite: 1.375,
    input: 1.1,
    output: 3.3,
  },
  "us.amazon.nova-2-lite-v1:0": {
    cachedInputRead: 0.0825,
    cachedInputWrite: 0,
    input: 0.33,
    output: 2.75,
  },
  // Anthropic — https://platform.claude.com/docs/en/about-claude/pricing
  "claude-3-5-haiku-20241022": {
    cachedInputRead: 0.08,
    cachedInputWrite: { "1h": 1.6, "5m": 1.0 },
    input: 0.8,
    output: 4.0,
  },
  "claude-fable-5": {
    cachedInputRead: 1.0,
    cachedInputWrite: { "1h": 20.0, "5m": 12.5 },
    input: 10.0,
    output: 50.0,
  },
  // Fable 5.1 keeps Fable 5's $10/$50 and cache-write rates but reads cache at
  // $0.25/MTok — 0.025x input, a quarter of Fable 5's rate.
  "claude-fable-5-1": {
    cachedInputRead: 0.25,
    cachedInputWrite: { "1h": 20.0, "5m": 12.5 },
    input: 10.0,
    output: 50.0,
  },
  // Fable 5.2 drops to $8/$40; cache reads stay at 0.025x input ($0.20/MTok).
  "claude-fable-5-2": {
    cachedInputRead: 0.2,
    cachedInputWrite: { "1h": 16.0, "5m": 10.0 },
    input: 8.0,
    output: 40.0,
  },
  "claude-haiku-4-5": {
    cachedInputRead: 0.1,
    cachedInputWrite: { "1h": 2.0, "5m": 1.25 },
    input: 1.0,
    output: 5.0,
  },
  // Haiku 5.5 is $0.10/$0.50 for prompts up to 100K tokens; the $0.50/$2.50
  // long-prompt rate card is a surcharge and is not priced here.
  "claude-haiku-5-5": {
    cachedInputRead: 0.01,
    cachedInputWrite: { "1h": 0.2, "5m": 0.125 },
    input: 0.1,
    output: 0.5,
  },
  "claude-mythos-5": {
    cachedInputRead: 1.0,
    cachedInputWrite: { "1h": 20.0, "5m": 12.5 },
    input: 10.0,
    output: 50.0,
  },
  // Mythos tracks Fable's pricing release for release.
  "claude-mythos-5-1": {
    cachedInputRead: 0.25,
    cachedInputWrite: { "1h": 20.0, "5m": 12.5 },
    input: 10.0,
    output: 50.0,
  },
  "claude-mythos-5-2": {
    cachedInputRead: 0.2,
    cachedInputWrite: { "1h": 16.0, "5m": 10.0 },
    input: 8.0,
    output: 40.0,
  },
  "claude-opus-4-1": {
    cachedInputRead: 1.5,
    cachedInputWrite: { "1h": 30.0, "5m": 18.75 },
    input: 15.0,
    output: 75.0,
  },
  "claude-opus-4-5": {
    cachedInputRead: 0.5,
    cachedInputWrite: { "1h": 10.0, "5m": 6.25 },
    input: 5.0,
    output: 25.0,
  },
  "claude-opus-4-6": {
    cachedInputRead: 0.5,
    cachedInputWrite: { "1h": 10.0, "5m": 6.25 },
    input: 5.0,
    output: 25.0,
  },
  "claude-opus-4-7": {
    cachedInputRead: 0.5,
    cachedInputWrite: { "1h": 10.0, "5m": 6.25 },
    input: 5.0,
    output: 25.0,
  },
  "claude-opus-4-8": {
    cachedInputRead: 0.5,
    cachedInputWrite: { "1h": 10.0, "5m": 6.25 },
    input: 5.0,
    output: 25.0,
  },
  "claude-opus-5": {
    cachedInputRead: 0.5,
    cachedInputWrite: { "1h": 10.0, "5m": 6.25 },
    input: 5.0,
    output: 25.0,
  },
  // Opus 5.5 undercuts Opus 5 at $4/$20 and reads cache at $0.20/MTok —
  // 0.05x input, half the standard 0.1x multiplier.
  "claude-opus-5-5": {
    cachedInputRead: 0.2,
    cachedInputWrite: { "1h": 8.0, "5m": 5.0 },
    input: 4.0,
    output: 20.0,
  },
  "claude-opus-5-6": {
    cachedInputRead: 0.2,
    cachedInputWrite: { "1h": 8.0, "5m": 5.0 },
    input: 4.0,
    output: 20.0,
  },
  "claude-sonnet-4-20250514": {
    cachedInputRead: 0.3,
    cachedInputWrite: { "1h": 6.0, "5m": 3.75 },
    input: 3.0,
    output: 15.0,
  },
  "claude-sonnet-4-5": {
    cachedInputRead: 0.3,
    cachedInputWrite: { "1h": 6.0, "5m": 3.75 },
    input: 3.0,
    output: 15.0,
  },
  "claude-sonnet-4-6": {
    cachedInputRead: 0.3,
    cachedInputWrite: { "1h": 6.0, "5m": 3.75 },
    input: 3.0,
    output: 15.0,
  },
  // Sonnet 5 launched at $2/$10 as an introductory rate through 2026-08-31.
  // Anthropic has since made that the standard price and cancelled the
  // scheduled increase to $3/$15, so these are standard rates, not launch ones.
  "claude-sonnet-5": {
    cachedInputRead: 0.2,
    cachedInputWrite: { "1h": 4.0, "5m": 2.5 },
    input: 2.0,
    output: 10.0,
  },
  "claude-sonnet-5-5": {
    cachedInputRead: 0.1,
    cachedInputWrite: { "1h": 4.0, "5m": 2.5 },
    input: 2.0,
    output: 10.0,
  },
  "claude-sonnet-5-6": {
    cachedInputRead: 0.1,
    cachedInputWrite: { "1h": 4.0, "5m": 2.5 },
    input: 2.0,
    output: 10.0,
  },
  // Fireworks — https://docs.fireworks.ai/serverless/pricing
  // Retired catalog id; priced per policy so historical tallies still resolve.
  "accounts/fireworks/models/deepseek-v4-pro": {
    cachedInputRead: 0.145,
    input: 1.74,
    output: 3.48,
  },
  "accounts/fireworks/models/deepseek-v4-pro-0813": {
    cachedInputRead: 0.044,
    input: 1.32,
    output: 3.96,
  },
  "accounts/fireworks/models/deepseek-v4p1-flash": {
    cachedInputRead: 0.006,
    input: 0.3,
    output: 1.2,
  },
  "accounts/fireworks/models/deepseek-v4p1-flash-1214": {
    cachedInputRead: 0.003,
    input: 0.15,
    output: 0.6,
  },
  // Superseded by glm-5p3 on 2026-09-23; priced here so historic usage stays
  // replayable.
  "accounts/fireworks/models/glm-5p2": {
    cachedInputRead: 0.14,
    input: 1.4,
    output: 4.4,
  },
  // Superseded by glm-5p4 on 2026-12-28; still on serverless.
  "accounts/fireworks/models/glm-5p3": {
    cachedInputRead: 0.26,
    input: 1.4,
    output: 4.4,
  },
  "accounts/fireworks/models/glm-5p3-flash": {
    cachedInputRead: 0.03,
    input: 0.15,
    output: 0.5,
  },
  "accounts/fireworks/models/glm-5p4": {
    cachedInputRead: 0.26,
    input: 1.4,
    output: 4.4,
  },
  "accounts/fireworks/models/gpt-oss-120b": {
    cachedInputRead: 0.015,
    input: 0.15,
    output: 0.6,
  },
  // Retired from serverless 2026-11-07; priced per policy so historical tallies
  // still resolve.
  "accounts/fireworks/models/inkling": {
    cachedInputRead: 0.17,
    input: 1.0,
    output: 4.05,
  },
  // Priced but not in MODEL.FIREWORKS: see the note there.
  "accounts/fireworks/models/inkling-2-mini": {
    cachedInputRead: 0.015,
    input: 0.15,
    output: 0.5,
  },
  "accounts/fireworks/models/inkling-2-small": {
    cachedInputRead: 0.03,
    input: 0.3,
    output: 1.0,
  },
  // Superseded by kimi-k3 on 2026-08-02; priced here so historic usage stays
  // replayable.
  "accounts/fireworks/models/kimi-k2p7-code": {
    cachedInputRead: 0.19,
    input: 0.95,
    output: 4.0,
  },
  "accounts/fireworks/models/kimi-k3": {
    cachedInputRead: 0.3,
    input: 3.0,
    output: 15.0,
  },
  "accounts/fireworks/models/kimi-k3p1-pro": {
    cachedInputRead: 0.2,
    input: 2.0,
    output: 10.0,
  },
  // Withdrawn from serverless 2026-08-27, superseded by minimax-m3; priced per
  // policy so historical tallies still resolve.
  "accounts/fireworks/models/minimax-m2p7": {
    cachedInputRead: 0.06,
    input: 0.3,
    output: 1.2,
  },
  "accounts/fireworks/models/minimax-m3": {
    cachedInputRead: 0.06,
    input: 0.3,
    output: 1.2,
  },
  "accounts/fireworks/models/minimax-m3p1-flash": {
    cachedInputRead: 0.015,
    input: 0.15,
    output: 0.6,
  },
  "accounts/fireworks/models/minimax-m4": {
    cachedInputRead: 0.05,
    input: 0.8,
    output: 3.1,
  },
  // Never cataloged; priced so a caller passing the literal id can still cost
  // it. See the note in MODEL.FIREWORKS for why it is absent.
  "accounts/fireworks/models/muse-glimmer-30b": {
    cachedInputRead: 0.04,
    input: 0.35,
    output: 1.5,
  },
  // Returned to MODEL.* on 2026-08-02. It was retired 2026-07-21 for
  // nondeterministic structured output (clean JSON, prose, or an empty array
  // from the same request); watch the `structured` matrix cell.
  "accounts/fireworks/models/nemotron-3-ultra-nvfp4": {
    cachedInputRead: 0.12,
    input: 0.6,
    output: 2.4,
  },
  // Priced but not in MODEL.FIREWORKS: it does not support tools or structured
  // output. A caller can still pass the id directly.
  "accounts/fireworks/models/nemotron-lightning-3p5-30b-a3b": {
    cachedInputRead: 0.01,
    input: 0.05,
    output: 0.2,
  },
  // Withdrawn from serverless 2026-09-10, superseded by qwen3p8-max; priced per
  // policy so historical tallies still resolve.
  "accounts/fireworks/models/qwen3p7-plus": {
    cachedInputRead: 0.08,
    input: 0.4,
    output: 1.6,
  },
  "accounts/fireworks/models/qwen3p8-max": {
    cachedInputRead: 0.25,
    input: 2.0,
    output: 6.0,
  },
  "accounts/fireworks/models/qwen4-max": {
    cachedInputRead: 0.075,
    input: 1.5,
    output: 4.5,
  },
  // Google — https://ai.google.dev/gemini-api/docs/pricing
  "gemini-2.5-flash": { cachedInputRead: 0.03, input: 0.3, output: 2.5 },
  "gemini-3.1-flash-lite": {
    cachedInputRead: 0.025,
    input: 0.25,
    output: 1.5,
  },
  "gemini-3.1-flash-lite-preview": {
    cachedInputRead: 0.025,
    input: 0.25,
    output: 1.5,
  },
  "gemini-3.1-pro-preview": { cachedInputRead: 0.2, input: 2.0, output: 12.0 },
  "gemini-3.5-flash": { cachedInputRead: 0.15, input: 1.5, output: 9.0 },
  // Flash-Lite 3.5 has no separate cache-read rate on the standard tier
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.6-flash": { cachedInputRead: 0.15, input: 1.5, output: 7.5 },
  // Flash 3.6, 3.7, and 3.8 all carry an introductory rate that runs through
  // 2026-12-31. These are the standard rates that take over on 2027-01-01.
  "gemini-3.7-flash": { cachedInputRead: 0.15, input: 1.5, output: 7.5 },
  "gemini-3.8-flash": { cachedInputRead: 0.15, input: 1.5, output: 7.5 },
  // Argon carries an introductory rate ($2/$10, cache $0.10) through
  // 2026-11-30. These are the standard rates that take over on 2026-12-01.
  "gemini-4-argon": { cachedInputRead: 0.2, input: 4.0, output: 20.0 },
  // Gemini 4 and Helium carry one standard rate with no short-context split
  // (verified 2026-12-20). Cache writes rise to 1.25x input on 2027-01-12;
  // Google's implicit cache writes are otherwise free and not modeled.
  "gemini-4-carbon": { cachedInputRead: 0.2, input: 4.0, output: 20.0 },
  "gemini-4-hydrogen": { cachedInputRead: 0.075, input: 1.5, output: 7.5 },
  "gemini-4-neon": { cachedInputRead: 0.15, input: 3.0, output: 15.0 },
  "gemini-helium": { cachedInputRead: 0.075, input: 1.5, output: 7.5 },
  // OpenAI — https://developers.openai.com/api/docs/pricing
  "gpt-5.4": { cachedInputRead: 0.25, input: 2.5, output: 15.0 },
  "gpt-5.4-mini": { cachedInputRead: 0.075, input: 0.75, output: 4.5 },
  "gpt-5.4-nano": { cachedInputRead: 0.02, input: 0.2, output: 1.25 },
  "gpt-5.5": { cachedInputRead: 0.5, input: 5.0, output: 30.0 },
  // Luna and Terra were repriced downward after their launch rates ($1/$6 and
  // $2.50/$15, the figures this table carried through 2026-07-21).
  "gpt-5.6-luna": { cachedInputRead: 0.02, input: 0.2, output: 1.2 },
  "gpt-5.6-sol": { cachedInputRead: 0.5, input: 5.0, output: 30.0 },
  "gpt-5.6-terra": { cachedInputRead: 0.2, input: 2.0, output: 12.0 },
  // GPT-5.6 Sol's standard rate is the $5/$30 above; the $4/$20 on the pricing
  // page runs through 2026-11-21 and is excluded as promotional. The GPT-6
  // trio all launched at their standard rates, with no promotional window
  // footnoted. Their long-context tiers (roughly double input, and $15/$0.75
  // output for Sol and Luna) are the long-prompt surcharge COST excludes.
  "gpt-6-astra": { cachedInputRead: 1.0, input: 10.0, output: 50.0 },
  "gpt-6-luna": { cachedInputRead: 0.01, input: 0.1, output: 0.5 },
  "gpt-6-sol": { cachedInputRead: 0.2, input: 2.0, output: 10.0 },
  // GPT-6.1 Terra, GPT-6.2 Sol, and GPT-6.3 Astra (verified 2026-12-20).
  // Astra's 272K+ long-context tier ($16 / $0.80 / $60) is excluded.
  "gpt-6.1-terra": { cachedInputRead: 0.05, input: 1.0, output: 5.0 },
  "gpt-6.2-sol": { cachedInputRead: 0.1, input: 2.0, output: 10.0 },
  "gpt-6.3-astra": { cachedInputRead: 0.4, input: 8.0, output: 40.0 },
  // xAI — https://docs.x.ai/docs/models
  // Rates are the sub-200K tier; xAI doubles every figure at or above 200K
  // input tokens, which is the long-prompt surcharge COST excludes by policy.
  // Ids verified against GET /v1/models (2026-08-02). Release order is
  // 4.1 < 4.20 < 4.3 < 4.5: "4.20" is 4.2.0 with the patch segment kept, not
  // minor version twenty. Read as semver it looks newer than 4.3, and both a
  // string sort and a numeric sort of the minor segment put it there. It is
  // not. Do not "fix" the ordering of these keys.
  // The grok-4-1-fast pair is retired — absent from both the models endpoint
  // and the pricing table — and keeps its entry so usage stays replayable.
  // grok-imagine-* are image and video models, priced per asset rather than
  // per token, which LlmModelCost cannot express; they are deliberately absent.
  "grok-4-1-fast-non-reasoning": {
    cachedInputRead: 0.05,
    input: 0.2,
    output: 0.5,
  },
  "grok-4-1-fast-reasoning": {
    cachedInputRead: 0.05,
    input: 0.2,
    output: 0.5,
  },
  "grok-4.20-0309-non-reasoning": {
    cachedInputRead: 0.2,
    input: 1.25,
    output: 2.5,
  },
  "grok-4.20-0309-reasoning": {
    cachedInputRead: 0.2,
    input: 1.25,
    output: 2.5,
  },
  "grok-4.20-multi-agent-0309": {
    cachedInputRead: 0.2,
    input: 1.25,
    output: 2.5,
  },
  "grok-4.3": { cachedInputRead: 0.2, input: 1.25, output: 2.5 },
  "grok-4.5": { cachedInputRead: 0.3, input: 2.0, output: 6.0 },
  "grok-4.6": { cachedInputRead: 0.5, input: 2.0, output: 6.0 },
  "grok-4.7": { cachedInputRead: 0.5, input: 2.0, output: 6.0 },
  "grok-build-0.1": { cachedInputRead: 0.2, input: 1.0, output: 2.0 },
  // Meta — https://dev.meta.ai/docs/pricing-rate-limits
  // Every Muse Spark id serves a 1,048,576-token context. Reasoning tokens
  // bill as output. The `-contributor` ids are the same models at a discount
  // in exchange for data use: prompts and completions may train Meta models.
  // `reasoning.effort: "max"` is accepted only on muse-spark-1.3 (Standard),
  // Muse Ember, and muse-wonder-1.0; every other id tops out at `xhigh`. The
  // `-contributor` ids were removed from the API on 2026-12-16 and keep their
  // prices per policy. Muse Image ($0.01/image) and Muse
  // Voice Transcribe ($0.18/hour) bill by units LlmModelCost cannot express and
  // are unpriced. Muse Glimmer is open-weight and not served by this API; the
  // Fireworks-hosted `muse-glimmer-30b` above is unrelated to these rows.
  // Muse Ember 1.0 is never cataloged; its rate is the tier up to 200K input
  // tokens. 1.1 charges one rate at any context length.
  "muse-ember-1.0": { cachedInputRead: 0.004, input: 0.1, output: 0.5 },
  "muse-ember-1.1": { cachedInputRead: 0.002, input: 0.07, output: 0.35 },
  "muse-spark-1.1": { cachedInputRead: 0.15, input: 1.25, output: 4.25 },
  "muse-spark-1.2": { cachedInputRead: 0.15, input: 1.25, output: 4.25 },
  "muse-spark-1.2-contributor": {
    cachedInputRead: 0.002,
    input: 0.1,
    output: 0.2,
  },
  "muse-spark-1.3": { cachedInputRead: 0.15, input: 1.25, output: 4.25 },
  "muse-spark-1.3-contributor": {
    cachedInputRead: 0.002,
    input: 0.1,
    output: 0.2,
  },
  // Muse Wonder has no contributor tier on pay-as-you-go (2026-12-20).
  "muse-wonder-1.0": { cachedInputRead: 0.2, input: 4.0, output: 20.0 },
  // Mistral — https://docs.mistral.ai/models/overview
  // Cached prompt tokens bill at 10% of the standard input rate. Note the
  // marketing FAQ at mistral.ai/pricing still quotes $2/$6 for "Mistral
  // Large" — that is stale copy describing Large 2; the model cards govern.
  // mistral-ocr-4-1 is deliberately unpriced: it bills per page ($4/1000
  // pages, $0.4/1000 cached; verified 2026-09-19), which LlmModelCost cannot
  // express.
  // Keys are dated ids only. `MODEL.MISTRAL.*` names dated ids as of
  // 2026-09-19, so those lookups now hit. A `-latest` alias still misses by
  // design: an alias has no stable price, and an entry under one would
  // quietly go stale the moment Mistral repointed it. Resolve an alias to the
  // id the API echoes on the response and price that. Callers must handle a
  // miss regardless.
  //
  // mistral-large-2512 (Large 3) left the catalog on 2026-10-09 and keeps
  // its price per policy.
  //
  // mistral-large-4-0 carries its list price. Mistral bills it at half that
  // ($0.68 / $0.07 / $2.09) under a "sale price" with no announced end
  // (verified 2026-10-09); promotional rates are not modeled.
  "mistral-large-2512": { cachedInputRead: 0.05, input: 0.5, output: 1.5 },
  "mistral-large-4-0": { cachedInputRead: 0.14, input: 1.36, output: 4.18 },
  "mistral-medium-3-5": { cachedInputRead: 0.15, input: 1.5, output: 7.5 },
  "mistral-small-2603": { cachedInputRead: 0.015, input: 0.15, output: 0.6 },
  // TypeSafe — https://docs.typesafe.ai (verified 2026-09-18). Output tokens
  // are free: a System One answer is a handful of numbers, and TypeSafe does
  // not bill them.
  "jev-1.13.0": { input: 0.042, output: 0 },
  // 1.16 bills $0.021 through 2026-12-31, an introductory rate; $0.042 is
  // the standard rate from 2027-01-01.
  "jev-1.16.0": { input: 0.042, output: 0 },
};

/**
 * Price of one thousand pages, in US dollars, for document-extraction models
 * (`Llm.ocr`). Keyed by literal id like COST, so a retired id keeps its price.
 * LlamaParse bills in credits ($1.25 per 1,000) at a per-page rate that
 * depends on the tier: fast 1, cost_effective 3, agentic 10, agentic_plus 45.
 * Mistral OCR bills $4 per 1,000 pages ($0.40 cached; verified 2026-09-19).
 * `usage.cost` on an OCR response is computed from this table and is absent
 * for an id it does not price.
 */
export const PAGE_COST: Record<string, number> = {
  "llamaparse-agentic": 12.5,
  "llamaparse-agentic-plus": 56.25,
  "llamaparse-cost-effective": 3.75,
  "llamaparse-fast": 1.25,
  "mistral-ocr-4-1": 4,
};

/**
 * Price of one thousand annotated pages, in US dollars, for engines that bill
 * annotation as its own page rate. Mistral OCR 4.1 bills $5 per 1,000
 * annotated pages in place of the $4 base rate (verified 2026-09-25).
 * `Llm.ocr` always annotates images on Mistral, so this is the rate it
 * reports unless the caller opts out through `providerOptions`.
 */
export const PAGE_COST_ANNOTATED: Record<string, number> = {
  "mistral-ocr-4-1": 5,
};

const GOOGLE_PROVIDER = {
  // https://ai.google.dev/gemini-api/docs/models
  DEFAULT: MODEL.GEMINI_FLASH,
  /** @deprecated Size tiers are retired in 2.0 and these values are frozen; repointing a tier at a newer model only prolongs its use. Use PROVIDER.GOOGLE.DEFAULT, or pick a specific model from MODEL.*. */
  MODEL: {
    DEFAULT: "gemini-3.1-pro-preview",
    LARGE: "gemini-3.1-pro-preview",
    SMALL: "gemini-3.5-flash",
    TINY: "gemini-3.1-flash-lite",
  },
  MODEL_MATCH_WORDS: ["gemini", "google"] as const,
  NAME: "google" as const,
  ROLE: {
    MODEL: "model" as const,
    USER: "user" as const,
  },
} as const;

/**
 * Models that do not reliably combine `format` with `tools` in one call:
 * given both, they restate the answer or re-call the tool instead of
 * settling, and a request can run for minutes. `operate()` and `stream()`
 * warn when such a model is asked for the pair, a fallback chain skips it at
 * once, and the live matrix skips its `both` cell. Each capability works on
 * its own. Keyed by literal id like COST, so an uncataloged id stays marked.
 *
 * - mistral-large-4 / mistral-large-4-0: 9 of 10 live `both` cells timed out
 *   and none of 7 direct replays of the post-tool turn answered cleanly, with
 *   or without reasoning (2026-10-09). Both spellings are accepted by the API.
 * - mistral-medium-3-5: re-calls the tool instead of answering from the
 *   result, and has emitted concatenated JSON as the tool name (2026-08-02).
 */
export const FORMAT_WITH_TOOLS_UNSUPPORTED: readonly string[] = [
  "mistral-large-4",
  "mistral-large-4-0",
  "mistral-medium-3-5",
];

export const PROVIDER = {
  // https://docs.aws.amazon.com/bedrock/latest/userguide/models-supported.html
  BEDROCK: {
    // nova-pro is the Amazon-native model that reliably does tools+structured.
    DEFAULT: MODEL.NOVA_PRO,
    /** @deprecated Size tiers are retired in 2.0 and these values are frozen; repointing a tier at a newer model only prolongs its use. Use PROVIDER.BEDROCK.DEFAULT, or pick a specific model from MODEL.NOVA_*. */
    MODEL: {
      DEFAULT: MODEL.NOVA_LITE,
      LARGE: MODEL.NOVA_PRO,
      SMALL: MODEL.NOVA_LITE,
      TINY: MODEL.NOVA_LITE,
    },
    MODEL_MATCH_WORDS: [
      "ai21.",
      "amazon.ergo",
      "amazon.nova",
      "amazon.titan",
      "anthropic.claude",
      "cohere.command",
      "deepseek.",
      "google.gemma",
      "meta.llama",
      "mistral.mistral",
      "moonshotai.",
      "openai.gpt-oss",
      "qwen.",
    ] as const,
    NAME: "bedrock" as const,
    REGION: "AWS_REGION" as const,
  },
  ANTHROPIC: {
    // https://docs.anthropic.com/en/docs/about-claude/models/overview
    DEFAULT: MODEL.SONNET,
    MAX_TOKENS: {
      // Non-streaming ceiling: responses above ~16K output tokens risk HTTP
      // timeouts; streaming requests resolve to the model maximum instead
      // (see util/maxOutputTokens.ts)
      DEFAULT: 16384 as const,
    },
    /** @deprecated Size tiers are retired in 2.0 and these values are frozen; repointing a tier at a newer model only prolongs its use. Use PROVIDER.ANTHROPIC.DEFAULT, or pick a specific model from MODEL.*. */
    MODEL: {
      DEFAULT: "claude-sonnet-4-6",
      LARGE: "claude-opus-4-8",
      SMALL: "claude-sonnet-4-6",
      TINY: "claude-haiku-4-5",
    },
    MODEL_MATCH_WORDS: [
      "anthropic",
      "claude",
      "fable",
      "haiku",
      "mythos",
      "opus",
      "sonnet",
    ] as const,
    NAME: "anthropic" as const,
    PROMPT: {
      AI: "\n\nAssistant:" as const,
      HUMAN: "\n\nHuman:" as const,
    },
    ROLE: {
      ASSISTANT: "assistant" as const,
      SYSTEM: "system" as const,
      USER: "user" as const,
    },
    TOOLS: {
      SCHEMA_VERSION: "v2" as const,
    },
  },
  FIREWORKS: {
    // https://docs.fireworks.ai/
    API_KEY: "FIREWORKS_API_KEY" as const,
    BASE_URL: "https://api.fireworks.ai/inference/v1" as const,
    DEFAULT: MODEL.FIREWORKS.GLM,
    MODEL_MATCH_WORDS: ["fireworks"] as const,
    NAME: "fireworks" as const,
  },
  /** @deprecated Use PROVIDER.GOOGLE — "Google" is the provider; Gemini is the model family */
  GEMINI: GOOGLE_PROVIDER,
  GOOGLE: GOOGLE_PROVIDER,
  LLAMACLOUD: {
    // https://developers.llamaindex.ai/python/cloud/llamaparse
    // LlamaParse is the product; LlamaCloud is the account, key, and host.
    API_KEY: "LLAMA_CLOUD_API_KEY" as const,
    BASE_URL: "https://api.cloud.llamaindex.ai/api/v2" as const,
    /** USD per 1,000 credits; a job's `usage.credits` times this is its cost */
    CREDIT_COST: 1.25 as const,
    DEFAULT: MODEL.LLAMAPARSE.AGENTIC,
    // No deprecated size-tier MODEL block: tiers are frozen and new providers
    // do not add one.
    MODEL_MATCH_WORDS: ["llamacloud", "llamaindex", "llamaparse"] as const,
    NAME: "llamacloud" as const,
    // Parse API version sent on every request, keyed by API tier. Each tier
    // accepts its own set of dated versions (verified live 2026-09-19: the
    // API rejects `agentic`'s newest date on every other tier), so a single
    // pin cannot serve all four. Pinned so a result does not change shape
    // under a caller when LlamaIndex moves `latest`; override per call
    // through `providerOptions.version`.
    VERSION: {
      agentic: "2026-09-13",
      agentic_plus: "2026-09-11",
      cost_effective: "2026-08-19",
      fast: "2026-06-15",
    } as const,
  },
  META: {
    // https://dev.meta.ai/docs/models
    API_KEY: "META_API_KEY" as const,
    // The name Meta's docs and SDK examples use; read when META_API_KEY is unset
    API_KEY_FALLBACK: "MODEL_API_KEY" as const,
    BASE_URL: "https://api.meta.ai/v1" as const,
    DEFAULT: MODEL.MUSE_SPARK,
    // "meta" is deliberately not a match word: `meta.llama-*` is a Bedrock id
    // and `meta-llama/*` an OpenRouter route. The bare provider name and the
    // `meta:` prefix are handled explicitly in determineModelProvider.
    MODEL_MATCH_WORDS: ["muse"] as const,
    NAME: "meta" as const,
  },
  MISTRAL: {
    // https://docs.mistral.ai/models/overview
    API_KEY: "MISTRAL_API_KEY" as const,
    BASE_URL: "https://api.mistral.ai/v1" as const,
    DEFAULT: MODEL.MISTRAL.LARGE,
    // Most Mistral family names do not contain the substring "mistral" —
    // "ministral" is m-i-n-i-s-t-r-a-l, and codestral/devstral/pixtral/voxtral
    // share only the "-tral" suffix — so each family needs its own word.
    MODEL_MATCH_WORDS: [
      "codestral",
      "devstral",
      "magistral",
      "ministral",
      "mistral",
      "pixtral",
      "voxtral",
    ] as const,
    NAME: "mistral" as const,
    OCR: MODEL.MISTRAL.OCR,
  },
  OPENAI: {
    // https://platform.openai.com/docs/models
    DEFAULT: MODEL.SOL,
    /** @deprecated Size tiers are retired in 2.0 and these values are frozen; repointing a tier at a newer model only prolongs its use. Use PROVIDER.OPENAI.DEFAULT, or pick a specific model from MODEL.*. */
    MODEL: {
      DEFAULT: "gpt-5.4",
      LARGE: "gpt-5.5",
      SMALL: "gpt-5.4-mini",
      TINY: "gpt-5.4-nano",
    },
    MODEL_MATCH_WORDS: [
      "astra",
      "gpt",
      "luna",
      "openai",
      "sol",
      "terra",
      /^o\d/,
    ],
    NAME: "openai" as const,
  },
  OPENROUTER: {
    DEFAULT: MODEL.OPENROUTER.SONNET,
    /** @deprecated Size tiers are retired in 2.0 and these values are frozen; repointing a tier at a newer model only prolongs its use. Use PROVIDER.OPENROUTER.DEFAULT, or pick a specific route from MODEL.OPENROUTER.*. */
    MODEL: {
      DEFAULT: "anthropic/claude-sonnet-4-6" as const,
      LARGE: "anthropic/claude-opus-4-8" as const,
      SMALL: "anthropic/claude-sonnet-4-6" as const,
      TINY: "anthropic/claude-haiku-4-5" as const,
    },
    MODEL_MATCH_WORDS: ["openrouter"] as const,
    NAME: "openrouter" as const,
    ROLE: {
      ASSISTANT: "assistant" as const,
      SYSTEM: "system" as const,
      TOOL: "tool" as const,
      USER: "user" as const,
    },
  },
  TYPESAFE: {
    // https://docs.typesafe.ai
    API_KEY: "TYPESAFE_API_KEY" as const,
    BASE_URL: "https://api.typesafe.ai/v1" as const,
    DEFAULT: MODEL.JEV,
    // No deprecated size-tier MODEL block: tiers are frozen and new providers
    // do not add one.
    MODEL_MATCH_WORDS: ["jev", "typesafe"] as const,
    NAME: "typesafe" as const,
  },
  XAI: {
    // https://docs.x.ai/docs/models
    API_KEY: "XAI_API_KEY" as const,
    BASE_URL: "https://api.x.ai/v1" as const,
    DEFAULT: MODEL.GROK,
    /** @deprecated Size tiers are retired in 2.0 and these values are frozen; repointing a tier at a newer model only prolongs its use. Use PROVIDER.XAI.DEFAULT, or pick a specific model from MODEL.*. */
    MODEL: {
      DEFAULT: "grok-latest",
      LARGE: "grok-latest",
      SMALL: "grok-4-1-fast-reasoning",
      TINY: "grok-4-1-fast-non-reasoning",
    },
    MODEL_MATCH_WORDS: ["grok", "xai"] as const,
    NAME: "xai" as const,
  },
} as const;

export type LlmProviderName =
  | typeof PROVIDER.ANTHROPIC.NAME
  | typeof PROVIDER.BEDROCK.NAME
  | typeof PROVIDER.FIREWORKS.NAME
  | typeof PROVIDER.GOOGLE.NAME
  | typeof PROVIDER.LLAMACLOUD.NAME
  | typeof PROVIDER.META.NAME
  | typeof PROVIDER.MISTRAL.NAME
  | typeof PROVIDER.OPENAI.NAME
  | typeof PROVIDER.OPENROUTER.NAME
  | typeof PROVIDER.TYPESAFE.NAME
  | typeof PROVIDER.XAI.NAME;

// Last: Defaults
export const DEFAULT = {
  /** @deprecated Size tiers are retired in 2.0 and these values are frozen; repointing a tier at a newer model only prolongs its use. Use DEFAULT.PROVIDER.DEFAULT, or pick a specific model from MODEL.*. */
  MODEL: {
    BASE: PROVIDER.OPENAI.MODEL.DEFAULT,
    LARGE: PROVIDER.OPENAI.MODEL.LARGE,
    SMALL: PROVIDER.OPENAI.MODEL.SMALL,
    TINY: PROVIDER.OPENAI.MODEL.TINY,
  },
  /** Engine `Llm.ocr` uses when neither a provider nor a model is named:
   * one synchronous call, already integrated, and the cheapest markdown
   * tier on offer. */
  OCR: {
    MODEL: MODEL.MISTRAL.OCR,
    PROVIDER: PROVIDER.MISTRAL,
  },
  PROVIDER: PROVIDER.OPENAI,
} as const;

/**
 * @deprecated Size-tier catalogs are retired in 2.0. Pick specific models from
 * MODEL.* (grouped by provider via MODEL_MATCH_WORDS / determineModelProvider).
 */
// Only include "first class" models, not OpenRouter or other proxy services
export const ALL = {
  BASE: [
    PROVIDER.ANTHROPIC.MODEL.DEFAULT,
    PROVIDER.GOOGLE.MODEL.DEFAULT,
    PROVIDER.OPENAI.MODEL.DEFAULT,
    PROVIDER.XAI.MODEL.DEFAULT,
  ],
  COMBINED: [
    ...new Set([
      PROVIDER.ANTHROPIC.MODEL.DEFAULT,
      PROVIDER.ANTHROPIC.MODEL.LARGE,
      PROVIDER.ANTHROPIC.MODEL.SMALL,
      PROVIDER.ANTHROPIC.MODEL.TINY,
      PROVIDER.GOOGLE.MODEL.DEFAULT,
      PROVIDER.GOOGLE.MODEL.LARGE,
      PROVIDER.GOOGLE.MODEL.SMALL,
      PROVIDER.GOOGLE.MODEL.TINY,
      PROVIDER.OPENAI.MODEL.DEFAULT,
      PROVIDER.OPENAI.MODEL.LARGE,
      PROVIDER.OPENAI.MODEL.SMALL,
      PROVIDER.OPENAI.MODEL.TINY,
      PROVIDER.XAI.MODEL.DEFAULT,
      PROVIDER.XAI.MODEL.LARGE,
      PROVIDER.XAI.MODEL.SMALL,
      PROVIDER.XAI.MODEL.TINY,
    ]),
  ],
  LARGE: [
    PROVIDER.ANTHROPIC.MODEL.LARGE,
    PROVIDER.GOOGLE.MODEL.LARGE,
    PROVIDER.OPENAI.MODEL.LARGE,
    PROVIDER.XAI.MODEL.LARGE,
  ],
  SMALL: [
    PROVIDER.ANTHROPIC.MODEL.SMALL,
    PROVIDER.GOOGLE.MODEL.SMALL,
    PROVIDER.OPENAI.MODEL.SMALL,
    PROVIDER.XAI.MODEL.SMALL,
  ],
  TINY: [
    PROVIDER.ANTHROPIC.MODEL.TINY,
    PROVIDER.GOOGLE.MODEL.TINY,
    PROVIDER.OPENAI.MODEL.TINY,
    PROVIDER.XAI.MODEL.TINY,
  ],
} as const;
