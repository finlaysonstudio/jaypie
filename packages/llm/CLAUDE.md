# @jaypie/llm

LLM provider abstraction for multi-provider support with unified API.

## Package Overview

`@jaypie/llm` provides a unified interface for interacting with multiple LLM providers (OpenAI, Anthropic, Google, Meta, OpenRouter, xAI). It supports multi-turn conversations, tool calling, structured output, streaming, and retry logic.

It also provides `Llm.question`, a fourth entry point in TypeSafe's (Jev's)
shape: typed questions about a state, answered natively by a System One model
or by any other provider through the emulator. See "Questions" below.

`Llm.ocr` is a fifth entry point: a document in, per-page markdown out, served
by Mistral OCR or LlamaParse (LlamaCloud) behind one request and response
shape. See "OCR" below.

## Directory Structure

```
src/
├── Llm.ts                    # Main facade class
├── constants.ts              # Provider/model constants
├── index.ts                  # Package exports
├── ocr/                      # Llm.ocr support
│   ├── answerOcr.ts          # instructions/format answered over finished markdown
│   ├── expandPageSelection.ts # "1,3-5" or [1, 3] → sorted 1-indexed pages
│   ├── OcrEmulator.ts        # Per-page operate() transcription for chat models
│   ├── pageCost.ts           # USD from PAGE_COST (PAGE_COST_ANNOTATED when annotated)
│   ├── resolveOcrDocument.ts # URL, data: URI, S3, or disk → url | buffer
│   └── runOcrAttempts.ts     # Shared rate-limit / transient retry loop
├── operate/                  # Core operation loop
│   ├── OperateLoop.ts        # Multi-turn conversation orchestrator
│   ├── StreamLoop.ts         # Streaming variant
│   ├── adapters/             # Provider-specific adapters
│   │   ├── AnthropicAdapter.ts
│   │   ├── GoogleAdapter.ts
│   │   ├── OpenAiAdapter.ts
│   │   ├── FireworksAdapter.ts
│   │   ├── OpenRouterAdapter.ts
│   │   ├── MetaAdapter.ts
│   │   ├── XaiAdapter.ts
│   │   └── ProviderAdapter.interface.ts
│   ├── hooks/                # Lifecycle hooks
│   │   └── HookRunner.ts
│   ├── input/                # Input processing
│   │   └── InputProcessor.ts
│   ├── response/             # Response building
│   │   └── ResponseBuilder.ts
│   ├── retry/                # Retry logic
│   │   ├── RetryExecutor.ts
│   │   ├── RetryPolicy.ts
│   │   └── isTransientNetworkError.ts  # Network error detection
│   └── types.ts              # Internal types
├── providers/                # Provider implementations
│   ├── anthropic/
│   │   ├── AnthropicProvider.class.ts
│   │   └── utils.ts
│   ├── google/
│   │   ├── GoogleProvider.class.ts
│   │   └── utils.ts
│   ├── openai/
│   │   ├── OpenAiProvider.class.ts
│   │   └── utils.ts
│   ├── fireworks/
│   │   ├── FireworksProvider.class.ts
│   │   └── utils.ts
│   ├── openrouter/
│   │   ├── OpenRouterProvider.class.ts
│   │   └── utils.ts
│   ├── meta/
│   │   ├── MetaProvider.class.ts
│   │   └── utils.ts
│   ├── llamacloud/
│   │   ├── client.ts         # Parse API v2: create, upload, poll, image
│   │   ├── LlamaCloudProvider.class.ts
│   │   └── utils.ts          # resolveTier
│   ├── mistral/
│   │   ├── client.ts         # Chat Completions plus POST /v1/ocr
│   │   ├── MistralProvider.class.ts
│   │   ├── ocrPage.ts        # OCR page → markdown: blocks, tables, image descriptions
│   │   └── utils.ts
│   ├── typesafe/
│   │   ├── client.ts
│   │   ├── TypeSafeProvider.class.ts
│   │   └── utils.ts
│   └── xai/
│       ├── XaiProvider.class.ts
│       └── utils.ts
├── question/                 # Llm.question support
│   ├── confidence.ts         # normalizeDistribution, peakConfidence
│   ├── QuestionEmulator.ts   # prompt, format, parse, emulate
│   └── validateQuestions.ts  # TypeSafe limits, enforced everywhere
├── tools/                    # Tool system
│   ├── Toolkit.class.ts      # Tool container with logging
│   ├── index.ts              # JaypieToolkit with built-in tools
│   ├── random.ts             # Built-in: random number
│   ├── roll.ts               # Built-in: dice roll
│   ├── time.ts               # Built-in: current time
│   └── weather.ts            # Built-in: weather lookup
├── types/                    # Type definitions
│   ├── LlmOcr.interface.ts
│   ├── LlmProvider.interface.ts
│   ├── LlmQuestion.interface.ts
│   ├── LlmStreamChunk.interface.ts
│   └── LlmTool.interface.ts
└── util/                     # Utilities
    ├── determineModelProvider.ts
    ├── formatOperateInput.ts
    ├── formatOperateMessage.ts
    ├── naturalZodSchema.ts
    └── random.ts
```

## Architecture

### Template Method + Strategy Pattern

The package uses a Template Method + Strategy pattern:

1. **OperateLoop** - Orchestrates multi-turn conversations (template)
2. **ProviderAdapter** - Handles provider-specific API differences (strategy)
3. **Provider Classes** - Manage client lifecycle and expose `operate()` method

```
Provider Class → OperateLoop → ProviderAdapter → Provider API
```

### Key Components

- **Llm** (`Llm.ts`): Main facade that auto-selects provider based on model name
- **OperateLoop** (`operate/OperateLoop.ts`): Handles multi-turn conversations, tool execution, retry logic (non-streaming)
- **StreamLoop** (`operate/StreamLoop.ts`): Streaming variant with automatic tool execution, retry for transient network errors (yields chunks as they arrive)
- **ProviderAdapter** (`operate/adapters/`): Translates between standardized format and provider APIs
- **Toolkit** (`tools/Toolkit.class.ts`): Container for LlmTool definitions with call execution

## Usage

### Basic Usage

```typescript
import Llm, { LLM } from "@jaypie/llm";

// Auto-detect provider from model
const response = await Llm.operate("Hello", { model: LLM.MODEL.SONNET });

// Or specify provider explicitly
const llm = new Llm("openai", { model: LLM.MODEL.SOL });
const result = await llm.operate("What is 2+2?");

// The constructor's first arg may be a provider name OR a model name —
// a model name auto-detects the provider and is retained
const claude = new Llm("claude-sonnet-4-6"); // -> anthropic, claude-sonnet-4-6
```

### Reasoning Effort

The `effort` option (`lowest | low | medium | high | highest`, exported as
`LLM.EFFORT` / type `LlmEffort`) is a provider-neutral reasoning control — a
five-point relative scale (only the anchored `medium` borrows a provider word).
Each adapter's `buildRequest` translates it to the provider's native knob via
`src/util/effort.ts` (OpenAI/Grok/Meta `reasoning.effort`, Anthropic
`output_config.effort`, Gemini 3/4/Helium `thinkingLevel` (the `gemini-4-*`
ids, 3.8 Flash, and 3.1 Pro reject `MINIMAL`, so `lowest` collapses onto `LOW`;
Helium accepts it),
Gemini 2.5 `thinkingBudget`,
OpenRouter `reasoning.effort`, Fireworks `reasoning_effort`), spreading the
scale across the provider's range.
It is threaded through `OperateRequest` by both loops and is gated per provider
so unsupported models silently ignore it. Omitting `effort` leaves the provider
default untouched, so it is safe across a fallback chain. Bedrock is not yet
wired. First-class `effort` wins over a raw `reasoning` in `modelOptions` or
`providerOptions`.

`effort` may also be an `LlmEffortMap`. `withResolvedEffort` (`src/util/effort.ts`)
runs first in `OperateLoop.execute` and `StreamLoop.execute`, resolving the map
against the serving model and adapter name (exact id → `MODEL` catalog key whose
value is exactly the model → provider or alias → `default`), so every request
and exchange downstream carries one `LlmEffort` (`ResolvedOperateOptions`).
`LlmFallbackConfig.effort` replaces the call's value for its entry in
`Llm.operate` and `Llm.question`. Each adapter's `resolveEffort(effort, { model })` owns its gating
and returns `{ mapping, native }` (the request fragment `buildRequest` merges);
the exported `resolveEffort` (`src/util/resolveEffort.ts`) routes the model to
an adapter and returns that fragment, so the export and the wire request cannot
drift.

Each mapper returns `{ value, papered, known? }`. `papered` is `true` when the
neutral level had no distinct native rung and was collapsed or clamped onto a
neighbor (e.g. `lowest` → Grok `low`, or `highest` → OpenAI `high` on a model
that predates `xhigh`). The rule: `highest` always reaches the model's own top
rung. `known` marks papering that follows from the provider's
scale alone, which is always the outcome for that provider and is therefore
never logged. `logPaperedEffort` logs the rest at debug, where the substitution
depends on the specific model. OpenAI availability is version-gated: `xhigh`
(`highest`) only for gpt-5.2+, `minimal` (`lowest`) only for gpt-5.4 through
gpt-5 (its history is non-monotonic — present on 5/5.1, dropped at 5.2, back on
the gpt-5.4 line, gone again at gpt-6); outside those windows the end clamps to
`high`/`low`. gpt-6 adds `max` above `xhigh`, so `highest` reaches `max` there.
Gemini `highest` sends `XHIGH` on `gemini-4-neon`, `gemini-4-hydrogen`, and
`gemini-helium` (`GEMINI_XHIGH_PATTERN`) and `HIGH` elsewhere, logged at debug.
Grok accepts effort from grok-4.3 (or any `*-reasoning` id); `highest` sends
`xhigh` from grok-4.6 and `high` before it. OpenRouter `highest` sends `max`.
Meta walks the full `minimal..xhigh` ladder on every Muse Ember, Spark, and
Wonder id; `max` is limited to the Standard-tier `muse-spark-1.3`, Muse Ember,
and Muse Wonder, so `highest` on the contributor id or an older Spark release
clamps to `xhigh` and logs at debug. Muse always reasons:
`none` is rejected by the API and never emitted.

### Output Token Limits

Anthropic, Bedrock, Google, and Mistral requests resolve a default output-token limit
from the model's documented maximum output (`src/util/maxOutputTokens.ts`),
so long generations do not silently truncate:

- **Streamed transport** (`stream()`, and `operate()` on adapters with
  `executeStreamedRequest`): the model maximum — 128,000 for current Claude
  models (64,000 for Haiku 4.5), 65,536 for Gemini 2.5/3.x/4/Helium, 131,072 for
  Ergo, 65,535 for Nova 2, 10,000 for Nova v1 (Bedrock limits confirmed live
  against Converse, 2026-12-09)
- **Non-streaming** (a request built without `stream`): capped at
  `PROVIDER.ANTHROPIC.MAX_TOKENS.DEFAULT` (16,384) — larger non-streaming
  responses risk HTTP timeouts. The deprecated Anthropic `send()` sends the
  same default

The `stream` flag on `OperateRequest` (set by `StreamLoop`, and by
`OperateLoop` when the adapter streams) tells adapters which transport the
request uses. Callers override per model via `modelOptions` (`max_tokens` for
Anthropic, `maxOutputTokens` for Google, `inferenceConfig.maxTokens` for
Bedrock). Bedrock merges `inferenceConfig` from options into the built config
rather than replacing it, so first-class `temperature` survives, and strips a
`[region.]anthropic.` prefix so Claude routes resolve through the Anthropic
patterns. A Bedrock model the table does not know keeps 4,096 (issue #644). OpenAI, xAI, Meta, and OpenRouter
leave the limit unset. **Mistral is capped** at 32,768 on every transport
even though it publishes no low ceiling: a Mistral model can degenerate into
restating its answer when `format` and tools are combined, and uncapped that
ran a single live matrix cell for 7m57s against under 1.5s for every other
cell (observed on `mistral-medium-3-5`). When adding models, update the table
in `src/util/maxOutputTokens.ts`.

### Streamed Operate Transport

`operate()` streams its provider transport internally on Anthropic, Google,
Mistral, OpenAI, xAI, and Meta, and still returns one settled
`LlmOperateResponse` (issue #603). Each of those adapters implements
`executeStreamedRequest(client, request, signal, { onActivity })`, which sends
the same request with streaming on and accumulates the events back into the
raw payload `executeRequest` returns, so `parseResponse`, `extractToolCalls`,
`responseToHistoryItems`, `hasStructuredOutput`, stop reasons, and ids are
untouched. The accumulators are pure functions beside each client:

| Adapter             | Accumulator                                 | Source                                                                                                             |
| ------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Anthropic           | `providers/anthropic/accumulateMessage.ts`  | `message_start`, `content_block_*` deltas (text, thinking, signature, tool input JSON, citations), `message_delta` |
| OpenAI / xAI / Meta | `providers/openai/accumulateResponse.ts`    | The `response.completed` / `response.incomplete` object                                                            |
| Google              | `providers/google/accumulateResponse.ts`    | `streamGenerateContent` chunks merged by candidate; adjacent text parts of one kind concatenated                   |
| Mistral             | `providers/mistral/accumulateCompletion.ts` | Chat Completions deltas (content, thinking chunks, tool calls by index, usage)                                     |

Both transports share one `sendRequest` per adapter, so parameter rejections
(temperature, `reasoning_effort`, native structured output) are remembered and
retried the same way, and Mistral's `__jaypieStructuredOutput` annotation
still applies. A streamed error event (`error`, `response.failed`) throws an
error typed by status, so it classifies like the HTTP failure it stands for;
a stream that closes before it settles throws a retryable 500. Every received
event calls `onActivity`, which `RetryExecutor` wires to the attempt deadline
reset, so `timeout` is an idle timeout on the streamed transport. Bedrock,
Fireworks, and OpenRouter keep the non-streaming `executeRequest`, where
`timeout` bounds the whole attempt.

### Prompt Caching

`operate()` and `stream()` cache the stable request prefix (the system prompt
and the tool list) **by default**, so re-sending the same system prompt across
calls — and across every turn of a tool-calling loop — is billed at the
provider's cache-read rate (~0.1x input) after the first write.

Control it with the scalar `cache` option (`LlmCache = boolean | 0 | "5m" | "1h"`):

```typescript
await Llm.operate(input, { system: SYSTEM }); // cached @ 1h
await Llm.operate(input, { system: SYSTEM, cache: "5m" }); // cached @ 5m
await Llm.operate(input, { system: SYSTEM, cache: false }); // opt out
```

- `true` / omitted → enabled at `CACHE_TTL_DEFAULT` (`"1h"`)
- `false` / `0` → disabled
- `"5m"` / `"1h"` → enabled at that TTL

Threaded via `OperateRequest.cache`; each adapter's `buildRequest` resolves it
with `resolveCache` (`src/util/cacheControl.ts`) and applies the provider-native
mechanism. One hour is the default wherever a provider takes a TTL: Anthropic's
1h write costs 2x input against 1.25x for 5m, but reads stay at ~0.1x, so the
hour pays for itself after ~three reads and survives the gaps between turns.

| Provider     | Mechanism                                                                                                                                                                        | TTL                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Anthropic    | `cache_control: {type:"ephemeral"}` on the system block + last tool                                                                                                              | 5m / **1h default**               |
| Bedrock      | `cachePoint` blocks after `system` and `toolConfig.tools`; model-gated (unsupported models are denylisted after a 400 and the request transparently retried without cachePoints) | 5m; **1h default** on Claude 4.5+ |
| OpenAI / xAI | automatic server-side caching + a stable `prompt_cache_key` derived from the prefix                                                                                              | provider default                  |
| Meta         | automatic prefix caching + the same `prompt_cache_key`; reads surface as `cached_tokens`                                                                                         | provider default                  |
| OpenRouter   | `cache_control` breakpoint on the system message (forwarded to Anthropic/Gemini backends, ignored by others)                                                                     | 5m / **1h default**               |
| Google       | **implicit** context caching only (automatic on Gemini 2.5+); explicit `cachedContent` is not wired — pass `providerOptions.cachedContent` to manage it yourself                 | provider default                  |

Below a provider's minimum cacheable prefix, annotations silently no-op. Cache
tokens are surfaced on `LlmUsageItem` as `cacheRead` / `cacheWrite`, flow into
the exchange envelope `usageTotals`, and appear in the handler report tally.
Anthropic (`usage.cache_creation`) and Bedrock (`usage.cacheDetails`) also split
writes by TTL; adapters record that as `cacheWriteTtl` via `cacheWriteTtlFrom`
so pricing bills each TTL at its own rate.

The cached prefix must stay byte-identical to hit — keep the system prompt
static (no interpolated timestamps/IDs), which callers already do.

### Model Ids in Prose

Every id lives in `src/constants.ts` and nowhere else. Prose that repeats one
goes stale the day the alias is repointed, and nothing fails to announce it —
the documentation simply becomes wrong. Default to naming the `LLM.MODEL.*`
alias instead. That covers this file, `packages/mcp/skills/llm.md`, and the
`jaypie.net` pages under `workspaces/documentation/`.

A literal id earns its place only where the id **is** the subject, because an
alias would hide the thing being explained:

| Keep the literal                                                                      | Why                                                                    |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Provider keyword matching (`"gpt"`, `"claude"`, `"gemini"`)                           | The match runs against the id's characters; an alias shows nothing     |
| `COST` keys and the alias-pricing rule                                                | `COST` is keyed by literal id by design, aliases deliberately unpriced |
| Version-gated behavior (`xhigh` needs gpt-5.2+, `thinkingLevel` needs `^gemini-[34]`) | The version boundary is the rule                                       |
| A documented per-model defect or exclusion (`mistral-medium-3-5`, `muse-glimmer-30b`) | The note is about that exact model and outlives its catalog membership |
| Live-matrix evidence (sample counts against a specific id)                            | Evidence is only meaningful attached to what was measured              |
| A constructor argument demonstrating that a raw string works                          | The point is that any string resolves, cataloged or not                |

Everything else — filler in an example, a "current models" column, a comment
echoing what an alias resolves to — takes the alias. When an example needs a
model only incidentally, `LLM.MODEL.SONNET` and `LLM.MODEL.SOL` are the house
choices.

### Model Pricing

`LLM.COST` (`src/constants.ts`, type `LlmModelCost`) maps a **literal model id**
to its standard list price per million tokens. Keys are string literals rather
than `MODEL.*` references so a model retired from the catalog keeps its price
and historic usage records stay replayable.

**Provider aliases are never priced.** A `-latest` id has no stable rate: the
provider repoints it whenever it likes, and an entry under the alias would keep
returning the old price with nothing to signal the move. `MODEL.MISTRAL.*` names
aliases, so `COST[MODEL.MISTRAL.LARGE]` returns `undefined` by design — resolve
the alias to the id the API echoes on the response and price that. A constants
test asserts every `-latest` id in the catalog is absent from `COST`.

```typescript
import { LLM, type LlmModelCost } from "@jaypie/llm";

const rate: LlmModelCost | undefined = LLM.COST[response.model];
```

Writes are a scalar when TTL-invariant, or keyed `{ "5m", "1h" }` using the
same literals as `LlmCache`; omitting the field means writes bill at `input`.
Only Anthropic publishes a write premium today. `reasoning` exists for
providers that bill reasoning apart from output and is unset everywhere.

**Usage contract.** Every adapter reports `LlmUsageItem` the same way, on
`operate()` and `stream()` alike: `input` counts all prompt tokens with
`cacheRead` / `cacheWrite` (and `cacheWriteTtl`) as subsets of it, `output`
counts all billed output with `reasoning` as a subset of it, and `total` is
`input + output`. Providers that report cache or thinking tokens outside their
input/output counts (Anthropic, Bedrock, Gemini) are folded in by the adapter;
OpenAI-compatible APIs already include them.

**Cost.** `tokenCost(usage, { model?, ttl? })` (`src/util/tokenCost.ts`,
exported) is the one pricing path — `Llm.ocr` and `MistralProvider` use it.
Per item it bills:

| Tokens                                 | Rate                                         |
| -------------------------------------- | -------------------------------------------- |
| `input − cacheRead − cacheWrite`       | `input`                                      |
| `cacheRead`                            | `cachedInputRead`, else `input`              |
| `cacheWriteTtl["1h"]` / `["5m"]`       | `cachedInputWrite` at that TTL               |
| `cacheWrite` not split by the provider | `cachedInputWrite` at `ttl` (default `"1h"`) |
| `output − reasoning`                   | `output`                                     |
| `reasoning`                            | `reasoning`, else `output`                   |

An item is priced by its own `model`, else by the `model` option (a vendor may
echo a dated id the table does not carry). Any unpriced item makes the result
`undefined` so callers can tell "unknown" from "free". Never subtract or add
subsets by hand at a call site; extend `tokenCost` instead.

Rates are the standard short-context text tier — introductory, batch, flex,
priority, fast-mode, and data-residency pricing are excluded, as are long-prompt
surcharges. Amazon's Nova models (`MODEL.NOVA_PRO`, `MODEL.NOVA_LITE`) are
priced at the standard US on-demand rate from the AWS Price List API, where a
cache write is a published `0`. Amazon's Ergo (`MODEL.ERGO`) is priced from its
Bedrock model card on both cross-Region profiles (`global.` and `us.`); the
in-Region `amazon.ergo-1.0` is not invocable. Ergo rejects `temperature`, so
`BedrockAdapter` omits it for any `amazon.ergo-` id, and any other Bedrock
model that rejects it (worded "deprecated" or "doesn't support") is remembered
and retried without it (issue #641). Gateway routes are deliberately absent:
`MODEL.OPENROUTER.*`, and any Bedrock id reselling a third-party model, cost per
route and per region, so no single rate is correct. Unlisted ids return
`undefined`; callers must handle a miss.

### Fallback Providers

Configure a chain of fallback providers. While working down the chain, any
error (rate limit, 5xx, network flake, bad request) moves to the next entry at
once: every entry, the last included, runs with `retry: { rateLimit: false,
transient: false }`. When the whole chain fails, the primary runs once more
with its full retry policy (the **linger pass**), and its error is final. A
caller abort (`LlmAbortError`) is terminal and never falls over, and so is a
caller `BadRequestError` from `@jaypie/errors` (empty file `data`, a missing
local file, an invalid resume), since the input fails the same way on every
model. Provider 400s are normalized to `LlmUnrecoverableError` and still fall
over. A file part's `data` is present when it is not `undefined`/`null`:
`data: ""` throws `BadRequestError` rather than loading `file` from S3 or disk
(issue #626), and `loadLocalFile` turns ENOENT into `BadRequestError`. The loop lives
in `src/util/runWithFallback.ts` and serves `operate`, `ocr`, and `question`.

`timeout` (on the call or a fallback entry, which replaces the call's) is a
per-attempt deadline, with no default. `src/util/attemptTimeout.ts` races each
attempt against it: on expiry it rejects with `LlmTimeoutError` _before_
aborting the attempt's controller, because adapters swallow errors and resolve
empty once their signal aborts. `RetryExecutor` treats the timeout as transient
without consulting the adapter's classifier, so a chain falls over and a lone
model or linger pass retries. `StreamLoop` makes it an idle timeout, armed only
while awaiting the provider's next chunk; `operate()` on a streamed transport
makes it an idle timeout too, reset on every provider event. `ocr` keeps `timeout` as its
LlamaParse job ceiling.

**Incomplete responses fail over.** A cut-off (`status: "incomplete"` with
`error.reason: "incomplete"`) is a soft failure: `Llm.operate` passes
`shouldFailover` to `runWithFallback`, which moves past the result like a
thrown error but keeps it. When nothing better arrives the latest incomplete is
returned rather than an error, and a primary that cut off skips the linger
pass. `settle` finalizes whichever result reaches the caller (exchange
settlement, total `fallbackAttempts`) and runs outside the attempt's `try`, so
its throw is not another failed attempt. `incomplete: "throw"` makes `settle`
raise `LlmIncompleteError` (category `incomplete`, `.response` carries the
settled response); `"return"` is the 1.x default and Jaypie 2 flips it to
`"throw"`. Loop stops (`max_turns`, `tool_errors`) never fail over (issue
#602).

**Empty format responses fail over.** A `format` request that comes back
with no content (`undefined`, `null`, or whitespace) settles incomplete via
`emptyStop` (`src/operate/loopStop.ts`), with `stopReason: "other"` and the
provider's raw stop reason in `error.detail`. The loop tries the corrective
turn once first (salvage and fresh-context conversion are skipped: there is no
text). `Llm.operate` passes `isEmptyResult` to `runWithFallback` so an
empty soft failure never displaces a kept partial, and `settle` throws
`LlmIncompleteError` on an empty cut-off regardless of `incomplete`, since
there is no partial to prefer. Gemini reports `promptFeedback.blockReason`
as the stop reason when a blocked prompt returns no candidate, and `OTHER`,
`LANGUAGE`, `IMAGE_SAFETY`, and `MALFORMED_FUNCTION_CALL` are incomplete
finishes (issue #608).

`modelOptions` (`LlmModelOptions`) is the per-model replacement for
`providerOptions`. `withResolvedModelOptions` (`src/util/modelOptions.ts`) runs
first in both loops, beside `withResolvedEffort`, and replaces the attempt's
`providerOptions` with every matching key merged least to most specific
(`default` → provider or alias → `MODEL` catalog key → exact id; objects merge
deeply, arrays and scalars replace). Key ranking is shared with effort maps in
`src/util/modelKey.ts`. When `modelOptions` is set, `providerOptions` (call and
chain entry) is ignored, so adapters keep reading `request.providerOptions`
unchanged and first-class fields still win. `scopeFallbackOptions` keeps
`modelOptions` on fallbacks. The exported `resolveModelOptions` returns the
merged object and matched keys.

`providerOptions` is deprecated and removed in 2.0. Until then it never
travels down the chain: per-call `providerOptions` reach the primary only (its
linger pass included); a fallback gets its own entry's `providerOptions` or
none. `src/util/scopeFallbackOptions.ts` also clears the per-call `model` for
fallbacks. `question` takes no `providerOptions`. `Llm.send` is deprecated and
receives no new features (fallback, `effort`, `modelOptions`).

```typescript
import Llm, { LLM } from "@jaypie/llm";

// Instance-level fallback configuration
const llm = new Llm("anthropic", {
  model: LLM.MODEL.SONNET,
  fallback: [
    { provider: "openai", model: LLM.MODEL.SOL },
    { provider: "google", model: LLM.MODEL.GEMINI_FLASH },
  ],
});

// Per-call override
const response = await llm.operate(input, {
  fallback: [{ provider: "openai", model: LLM.MODEL.SOL }],
});

// Disable fallback for specific call
const response = await llm.operate(input, { fallback: false });

// Static method with fallback
const response = await Llm.operate(input, {
  model: LLM.MODEL.SONNET,
  fallback: [{ provider: "openai", model: LLM.MODEL.SOL }],
});
```

**Response metadata:**

- `provider`: Which provider actually handled the request
- `fallbackUsed`: `true` if a fallback provider was used
- `fallbackAttempts`: Attempts made (1 = primary only; chain length + 2 when the linger pass served it)

### Error Handling

When a request cannot be completed, `operate()`/`stream()` throw a normalized,
provider-agnostic `LlmError` (extends `JaypieError`) instead of a bare gateway
error. Consumers catch a stable type regardless of which provider failed; the
original provider error is preserved on `.cause`, and `.provider`/`.model` name
the failed call. `.cause` comes from `JaypieError` (`@jaypie/errors` 1.2.5 and
later); `LlmError` passes the option through and declares no field of its own.

| Class                   | `category`      | `status` | When                                                                               |
| ----------------------- | --------------- | -------- | ---------------------------------------------------------------------------------- |
| `LlmAbortError`         | `aborted`       | 499      | The caller's `signal` aborted the request; never retried                           |
| `LlmRateLimitError`     | `rate_limit`    | 429      | Short-term rate limit survived the rate-limit retry budget; carries `retryAfterMs` |
| `LlmQuotaError`         | `quota`         | 402      | Quota exhausted or insufficient funds; `reason: "quota" \| "billing"`              |
| `LlmUnrecoverableError` | `unrecoverable` | 502      | Bad request / auth / not found                                                     |
| `LlmTransientError`     | `retryable`     | 504      | A transient/unknown error survived the retry budget                                |
| `LlmTimeoutError`       | `retryable`     | 504      | Extends `LlmTransientError`; an attempt outlived `timeout`; carries `timeoutMs`    |
| `LlmIncompleteError`    | `incomplete`    | 502      | `incomplete: "throw"` and the provider cut the answer short; carries `response`    |

```typescript
import { Llm, LLM, LlmQuotaError, LlmRateLimitError } from "@jaypie/llm";

try {
  await Llm.operate(input, { model: LLM.MODEL.SONNET });
} catch (error) {
  if (error instanceof LlmQuotaError) {
    // terminal: exhausted quota or unbillable account (error.reason)
  } else if (error instanceof LlmRateLimitError) {
    // the wait already happened and did not clear; error.retryAfterMs
    // reports what was waited
  }
}
```

**Turn budget** (`src/util/maxTurnsFromOptions.ts`, used by both loops):
`turns` defaults to 24 and is capped at 72. `maxTurnsLimit` replaces the cap
(issue #665) and grants no turns by itself. A numeric `turns` above the cap is
reduced to it with a `log.warn`.

**Loop stops** are different: the loop settles `status: "incomplete"` with an
error it built itself when a policy budget runs out (`src/operate/loopStop.ts`,
used by both loops in-loop and on resume). Those errors carry
`error.reason` (`LlmResponseErrorReason`), because status alone cannot identify
them: `max_turns` is a 429, exactly like a provider rate limit. `max_turns`
means the model asked for another tool call after `turns` ran out — nothing
failed, the run did not converge — and `tool_errors` means tool execution failed
`MAX_CONSECUTIVE_TOOL_ERRORS` times in a row. `incomplete` (502) means the
provider cut the model off before it finished: the adapter reports the
provider's reason on `ParsedResponse.incompleteReason` (OpenAI, xAI, and Meta
read `status: "incomplete"` plus `incomplete_details.reason`, such as
`max_output_tokens` or `content_filter`; every other adapter maps its stop
reason through `src/operate/incompleteReason.ts`: Anthropic `max_tokens` and
`refusal`, Google `MAX_TOKENS`, `OTHER`, and the safety finishes, Bedrock `max_tokens`
and the guardrail stops, and Chat Completions `length` and `content_filter`;
streams emit an error chunk from the same event), and the loop settles with
the partial text as
`content` rather than completing or treating it as prose that failed the
format contract. `content` stays the raw partial string even with `format`.
`response.stopReason` (`LlmStopReason`) normalizes the stop across providers
through `standardStopReason` in the same file: `max_tokens`,
`content_filter`, `refusal`, `other` for an unmapped cut-off, `tool_use` when
the parsed response has tool calls, else `end_turn` (a `structured_output`
tool answer is `end_turn`). It is derived from `ParsedResponse`, not the raw
reason, because providers disagree on how tool calls report. The OCR emulator wraps that body in `LlmUnrecoverableError`
so a chain logs the reason and moves on. The live matrix uses the
discriminator to report an exhausted budget as inconclusive rather than as a
missing capability (issue #505).

Classification lives in each provider adapter's `classifyError`, which first
consults the shared `classifyProviderError` pass so that cross-provider
conditions agree: retryable structured-output compile timeouts (e.g. Anthropic
`Grammar compilation timed out.`, issue #422), retryable numerical overflow
(e.g. Fireworks `Floating point NaN (not-a-number) is detected in
generation.`), exhausted quota, and billing failures classify the same
everywhere. A daily-quota `429` is classified as
`Quota` (terminal), not `RateLimit`. Quota errors are never retried: waiting
does not refill an exhausted plan. Anthropic's spending cap (`You have
reached your specified API usage limits`) is a billing `Quota` error.

Adapters classify by HTTP `status` before any class name. A bundler renames
classes (esbuild emits `BadRequestError3`), so a name match strips a numeric
suffix (Anthropic) or reads the literal `error.name` the AWS SDK sets
(Bedrock). The Anthropic and OpenAI clients give every error class a literal
`name` (issue #604).

### Rate Limit Backoff

A rate-limited request waits and retries by default. The wait draws on a budget
**separate from the transient-error retries**, so throttling never spends the
retries reserved for a flaky socket, and a transient failure never eats the
allowance for a 429.

| Knob                  | Default | Meaning                                                |
| --------------------- | ------- | ------------------------------------------------------ |
| `rateLimitRetries`    | 2       | Attempts granted to a rate-limited request; 0 disables |
| `rateLimitMaxDelayMs` | 90,000  | Ceiling on a single wait                               |

The wait itself is the provider's `suggestedDelayMs` (every adapter reports
60,000 today) when there is one, otherwise it grows from a one-minute floor by
the policy's backoff factor. Either way it is capped. Waits are interruptible:
a caller `signal` that aborts mid-wait ends the call immediately rather than
holding the request for the remaining minute.

```typescript
await Llm.operate(input, { model: LLM.MODEL.MISTRAL.SMALL }); // waits and retries

await Llm.operate(input, { retry: { rateLimit: false } }); // throws at once
await Llm.operate(input, {
  retry: { rateLimit: { maxDelayMs: 30_000, maxRetries: 1 } },
});
```

**A configured fallback chain wins over waiting.** Reaching for another
provider is strictly faster than sleeping or backing off, so every chain
attempt fails fast on rate limits and transient errors alike. Only the linger
pass on the primary keeps a budget, and an explicit `retry` option from the
caller applies there. `retry: { transient: false }` disables transient
retries on a single call. The Bedrock SDK client is built with
`maxAttempts: 1` so `RetryExecutor` is the only retry authority.

**Model array sugar:**

`model` (constructor, static/instance `operate`/`send`/`stream`, and per-call
`operate` options) accepts a preference-ordered `string[]`. Index `0` is the
primary; each later entry becomes a fallback with its provider auto-detected via
`determineModelProvider` (exactly as the constructor's first argument does). Any
explicit `fallback` is appended after the array-derived chain. An empty array
throws `ConfigurationError`. `send` has no fallback machinery, so it uses the
primary and ignores the rest.

```typescript
// Preference-ordered chain (provider auto-detected per entry)
await Llm.operate(input, {
  model: [LLM.MODEL.GEMINI_FLASH, LLM.MODEL.SONNET, LLM.MODEL.LUNA],
});

// Equivalent verbose form
await Llm.operate(input, {
  model: LLM.MODEL.GEMINI_FLASH,
  fallback: [
    { provider: "anthropic", model: LLM.MODEL.SONNET },
    { provider: "openai", model: LLM.MODEL.LUNA },
  ],
});
```

The verbose `fallback` form remains for advanced needs (per-entry `apiKey`, or an
explicit provider override that disagrees with the model name).

### Questions

`Llm.question(state, { questions })` asks `noul`, `choice`, and `score`
questions about a body of text and returns one typed answer each, with
probabilities. TypeSafe's System One models answer natively
(`TypeSafeProvider.question`); every other provider answers through
`src/question/QuestionEmulator.ts`, which builds a prompt and a JSON Schema
from the questions, makes one `operate()` call at `temperature: 0` and
`turns: 1`, and derives choice (argmax), score (probability-weighted level
index), and confidence from the reported distribution. `effort` (a level or a
map) is forwarded to that call; `TypeSafeProvider` ignores it.

```typescript
const { answers, emulated } = await Llm.question(ticket, {
  model: [LLM.MODEL.JEV, LLM.MODEL.HAIKU],
  questions: {
    department: {
      type: "choice",
      instructions: "Which team handles this?",
      criteria: {
        billing: "Charges, invoices",
        technical: "Bugs",
        sales: null,
      },
    },
    is_urgent: { type: "noul", instructions: "Does this convey urgency?" },
    frustration: {
      type: "score",
      instructions: "How frustrated is the customer?",
      criteria: ["Calm", "Frustrated", "Very angry"],
    },
  },
});
```

Everything the emulator adds is marked: `emulated: true` says the
probabilities are model-reported and `confidence` is Jaypie's normalized peak
probability (`peakConfidence`, `src/question/confidence.ts`) rather than a
calibrated System One statistic — TypeSafe has not published its formula, and
normalized peak reproduces its documented examples and a live Jev call within
rounding.

TypeSafe's limits (1 to 255 choice options, 2 to 10 score levels, non-empty
instructions) are enforced on **every** provider by
`src/question/validateQuestions.ts` before any call goes out. That is what
makes a mixed chain safe: a question that validates is answerable by whoever
picks it up.

`MODEL.JEV` is excluded from the live capability matrix — a System One model
implements neither `operate()` nor `send()`, so every cell would fail by
construction. It is covered by `tsx test/question.ts` (`npm run
test:llm:question`) and the TypeSafe hot spec.

### OCR

`Llm.ocr(document, options?)` turns a document into per-page markdown. Two
engines answer natively behind one shape, and every chat provider answers
through the emulator (below), so a chain can fall from a native engine to
any model that accepts files:

- **Mistral OCR** (`MODEL.MISTRAL.OCR`, `POST /v1/ocr`): one synchronous
  call. The default when neither `llm` nor `model` is given (`DEFAULT.OCR`).
- **LlamaParse** over the LlamaCloud Parse API v2 (provider `llamacloud`,
  `LLAMA_CLOUD_API_KEY`): a job that is submitted, polled, and fetched. The
  parse **tier is the model id** — `MODEL.LLAMAPARSE.{FAST, COST_EFFECTIVE,
AGENTIC, AGENTIC_PLUS}` — so a fallback chain is a plain model list and
  `determineModelProvider` routes it (match words `llamacloud`, `llamaindex`,
  `llamaparse`). `PROVIDER.LLAMACLOUD.DEFAULT` is the agentic tier.

```typescript
const { markdown, pages, usage } = await Llm.ocr("./scans/invoice.pdf", {
  model: [
    LLM.MODEL.MISTRAL.OCR,
    LLM.MODEL.LLAMAPARSE.COST_EFFECTIVE,
    LLM.MODEL.HAIKU,
  ],
  pages: "1,3-5",
});
```

`document` is a string (`https://` URL passed to the vendor, `data:` URI,
S3 key when `CDK_ENV_BUCKET` is set, or local path) or the `{ file, bucket?,
data?, pages? }` / `{ image, ... }` objects `operate()` accepts. It is
resolved once (`src/ocr/resolveOcrDocument.ts`) before the fallback chain runs,
so S3 and disk are read a single time per call.

Options: `instructions` and `format` (see below), `pages` (1-indexed array or `"1,3,5-10"` range string), `tables`
(table syntax, `"markdown"` or `"html"`; tables are always inline), `images` (fetch extracted images as
`data:` URIs; off by default), `timeout` (asynchronous job ceiling, default
ten minutes), `retry`, `signal`, `providerOptions` — vendor fields spread
last onto the request (Mistral `OCRRequest` fields such as
`document_annotation_format`; LlamaParse `ParseRequestConfiguration` fields
such as `version`, `agentic_options`, `processing_options`, `output_options`)
— and, for emulated engines only, `concurrency` (pages in flight, default 5)
and `user`.

Response: `markdown` (pages joined with a blank line), `pages[]` (`page`
1-indexed, `markdown`, `header`/`footer`, `images`, `success`/`error`, the
vendor page untouched at `raw`, and `confidence` when emulated), `images[]`,
`usage` (`pages`, LlamaParse `credits`, `cost` in USD from `PAGE_COST` or
from `COST` tokens when emulated, and `tokens` when emulated), `responses[]`
(the raw vendor payloads), `emulated`, and the `provider`/`model`/
`fallbackAttempts`/`fallbackUsed` fields `operate` carries. Mistral pages are
0-indexed on the wire and converted on both sides; Mistral
`document_annotation` arrives as a JSON string and surfaces parsed as
`annotations`.

**Instructions and format.** `instructions` (a task such as "Classify the
document and describe it in one sentence") and `format` (Natural Schema,
JSON Schema, or Zod, as on `operate()`) ask for more than transcription. The
answer lands on `content`: an object shaped by `format`, or a string when
only `instructions` is given. Each engine answers its own way:

- **Mistral** answers in the same call: `format` becomes a strict
  `document_annotation_format` (through `mistralAdapter.formatOutputSchema`)
  and `instructions` becomes `document_annotation_prompt`. Mistral rejects a
  prompt without a format, so bare instructions ride in a
  `{ content: String }` schema that is unwrapped to a string. Document annotation reads only the
  first 8 pages and says nothing past them (a 10-page PDF returns 200), so
  when `pages_processed` exceeds 8 the answer comes from one text-only
  `operate()` over the markdown on `PROVIDER.MISTRAL.DEFAULT`; its tokens join
  `usage.tokens` and `usage.cost`, and the truncated native answer stays on
  `annotations`. `providerOptions.document_annotation_format` still wins.
- **Emulated** engines see one page per call, so no call sees the document.
  After transcription, `src/ocr/answerOcr.ts` makes one more text-only
  `operate()` on the same model: the markdown in `<document>` tags, then the
  task last so a long document does not pull the model back into
  transcribing.
- **LlamaParse** generates no text and throws `NotImplementedError` before
  submitting a job, so a chain moves to the next engine at no cost.

**Mistral markdown is self-contained** (`src/providers/mistral/ocrPage.ts`).
Mistral replaces extracted elements with links to entries elsewhere on the
page: `[tbl-0.md](tbl-0.md)` whenever `table_format` is sent, and
`![img-0.jpeg](img-0.jpeg)` for every image. The provider resolves both, with
no option to turn it on:

- **Tables are inlined.** Each placeholder becomes the table's `content`, in
  the syntax `tables` selects.
- **Images are described.** Every request carries
  `DEFAULT_BBOX_ANNOTATION_FORMAT`, a `{ image_type, description }` schema
  whose enum names signatures, seals, and stamps (a generic schema labeled a
  signature a "line graph"). The parsed annotation lands on the image as
  `annotation`, `description`, and `type`, and the description replaces the
  alt text: `![Notary seal](img-2.jpeg)`. A caller replaces the schema with
  `providerOptions.bbox_annotation_format` or disables it with `null`; a
  non-JSON annotation is used as the description verbatim.
- **Blocks are rendered.** OCR 4 returns `blocks` in reading order, typed
  (`title`, `text`, `table`, `image`, `caption`, `signature`, `header`,
  `footer`, ...). When present, page markdown is rebuilt from them so the
  type survives: a `signature` block, which the vendor markdown flattens to a
  bare name, renders as `[Signature: Jane Q Doe]`. Header and footer blocks
  are skipped once `extract_header`/`extract_footer` moves them to their own
  fields. A page without blocks keeps the vendor markdown with placeholders
  resolved.

Annotation bills at `PAGE_COST_ANNOTATED` ($5 per 1,000 pages on
`mistral-ocr-4-1`, against $4 unannotated), so `usage.cost` uses that rate
unless the caller disables annotation.

**Emulation.** A provider with `operate` but no `ocr` transcribes through
`src/ocr/OcrEmulator.ts`, which mirrors `question`'s emulator: one
structured `operate()` call per page, `temperature: 0`, `turns: 1`,
placeholders off, `fallback: false`. The practices come from two production
call sites that OCR through chat models:

- **One page per call.** A PDF is counted with pdf-lib and trimmed to a
  single page per request (`extractPdfPages`), so the model never counts or
  numbers pages and the page-count-mismatch failure mode does not exist. An
  image or other file is one page. A URL is fetched first, since chat
  providers take bytes.
- **Fixed schema, verbatim rules.** The format is `{ confidence, markdown,
notes }` with no extra keys. The system prompt asks for verbatim
  transcription in reading order, `[UNCLEAR: best guess]` for illegible
  text, `[ELEMENT: description]` for non-text visuals (logos with readable
  text are transcribed), and the table rule `tables` selects.
- **Low-confidence re-transcription.** A page the model scores under 0.4 is
  sent once more and the higher score wins (`pages[].raw.transcriptions`
  records how many ran). Native engines report no confidence.
- **Bounded concurrency, quiet failure.** `concurrency` pages run at once
  (default 5). The first failure aborts the rest through an internal
  `AbortSignal` wrapped around the caller's, then rethrows, so the next
  engine in a chain starts from a quiet line. Unreadable content throws
  `InternalError`, which also moves the chain on, in place of the
  hand-rolled "parse failed, try the other model" second instance the
  production sites carry.
- **Cost from tokens.** `usage.tokens` is every call's usage and
  `usage.cost` prices it through `COST` (`src/util/tokenCost.ts`). An item
  whose vendor-echoed id is unpriced (Anthropic reports the dated
  `claude-haiku-4-5-20251001` for `claude-haiku-4-5`) prices at the model
  that served the call; a model neither prices leaves `cost` undefined.

A provider with a native `ocr` always answers natively: on the Mistral
provider that is Mistral OCR even when the instance model is a chat model.
A provider with neither (`typesafe`) fails the attempt with
`NotImplementedError` and the chain moves on.

**Pricing.** OCR bills per page, which `LlmModelCost` cannot express, so the
engines are absent from `COST` and priced in `PAGE_COST` (USD per 1,000
pages, keyed by literal id). An engine that bills annotated pages at their own
rate carries it in `PAGE_COST_ANNOTATED`. LlamaParse bills credits at
`PROVIDER.LLAMACLOUD.CREDIT_COST` per 1,000; a job's recorded `credits` win
over the per-page estimate when the API has them.

**LlamaParse versions are per tier.** `PROVIDER.LLAMACLOUD.VERSION` maps each
API tier to the dated version sent with it. The API rejects a version the
tier does not serve (verified live 2026-09-19: the agentic tier's newest date
is invalid on the other three), so one pin cannot cover all four. Override
per call with `providerOptions.version` (`"latest"` is accepted). The
response `model` is `<tier id>@<version>` so usage records name the
configuration that ran. The fast tier returns text only; the provider
requests `text` and copies it into `markdown`, logged at debug.

**Errors and fallback.** A job that reports `FAILED` throws
`LlmUnrecoverableError` with the API's `error_message`; `CANCELLED` throws
`LlmAbortError`; a job that outlives `timeout` throws `LlmTransientError` so
a chain can try the next engine. HTTP failures classify like the other
`fetch` clients (429 rate limit with `retry-after`, 5xx transient, else
unrecoverable) and both providers share `src/ocr/runOcrAttempts.ts`, so
`retry` and `signal` mean the same thing on each. The emulator forwards
`retry` and `signal` to every `operate()` call it makes.

`MODEL.MISTRAL.OCR` and `MODEL.LLAMAPARSE.*` are excluded from the live
capability matrix. They are covered by `tsx test/ocr.ts` (`npm run
test:llm:ocr`; `APP_MODELS` filters engines, `APP_DOCUMENTS` names files or
URLs to run instead of the fixtures, `APP_IMAGES=true` downloads images) and
by the Mistral and LlamaCloud hot specs. Each hot spec also simulates a
failing primary engine: an id that resolves to the provider by match word
but names no real model, chained ahead of a real engine on the same key,
asserting two attempts and a native (not emulated) transcription. The
Mistral API rejects `mistral-ocr-does-not-exist` with "Invalid model"; the
LlamaCloud provider rejects `llamaparse-does-not-exist` in tier validation
before any request. In CI the
mistral matrix shard runs `test:llm:ocr` after the matrix, and the Unit Test
job carries the Mistral and LlamaCloud keys so the hot specs run on every
push.

### Structured Outputs

Pass `format` (or `response` for `provider.send`) with a Natural Schema, Zod, or JSON Schema definition to receive guaranteed-valid JSON.

```typescript
import { z } from "zod/v4";
import Llm, { LLM } from "@jaypie/llm";

const Greeting = z.object({
  salutation: z.string(),
  name: z.string(),
});

const response = await Llm.operate("Greet the world", {
  model: LLM.MODEL.OPUS,
  format: Greeting,
});
// response.content is parsed JSON: { salutation: "Hello", name: "World" }
```

`format` accepts three shapes, all converging on JSON Schema before hitting the provider:

- **Natural Schema** — plain object of type constructors (`{ name: String, age: Number }`), converted via `naturalZodSchema()` → Zod → JSON Schema.
- **Zod schema** (`instanceof z.ZodType`) — converted directly to JSON Schema.
- **JSON Schema** — either the OpenAI-style `{ type: "json_schema", ... }` envelope, or a bare `{ type: "object", properties: {...}, required: [...] }` node (duck-typed via `isJsonSchema`, used as-is with `required` honored).

`naturalSchemaToJsonSchema`/`jsonSchemaToNaturalSchema` (exported from `src/util/jsonSchema.ts`) convert between the first and third forms directly. The Natural→JSON direction is lossless; JSON→Natural is lossy (constraints, descriptions, defaults, unions, and optionality have no Natural Schema equivalent) — it never throws, and every dropped keyword is logged at `log.debug` with the keyword name and JSON path.

**Anthropic notes:**

- Uses Anthropic's native `output_config.format` field (GA 2025-11; Claude 4.5+). The earlier `output_format` field name is deprecated by the API.
- Schema constraints not supported by Anthropic's grammar (`minLength`, `maxLength`, `minimum`, `maximum`, `multipleOf`, regex `pattern`, recursive schemas, `additionalProperties: true`) are stripped at request time and folded into the field's `description`. The caller's Zod schema still validates the response, so all original constraints are enforced client-side.
- `additionalProperties: false` is forced on every object.
- Streaming structured outputs arrive as `LlmStreamChunkType.Text` deltas — concat to assemble JSON, or use `operate()` to get a parsed object directly.
- `stop_reason: "refusal"` and `stop_reason: "max_tokens"` are surfaced as text rather than parsed JSON. `provider.send(..., { response })` throws on these; `operate()` surfaces them via `response.content` as a string.
- A model that rejects `output_config` is cached for the session and transparently retried via the legacy fake-tool emulation. Citations + structured output (a 400 documented as incompatible) and `output_format`-deprecation 400s are **not** retried — those errors propagate so callers can see the real cause.
- Native structured output rejects a schema with more than 16 union-typed parameters (`anyOf` or a `type` array; every `.nullable()` field is one). `buildRequest` counts them (`countUnionParameters`) and sends a schema over the limit straight to the `structured_output` tool path, logged at debug. The API's 400 ("too many parameters with union types") is also retried through the tool path, for a schema the count misjudges. Neither demotes the model: the limit belongs to the schema, so the same model keeps native `output_config.format` for smaller schemas (issue #616).

**Fireworks notes:**

- Uses the OpenAI-style native `response_format: { type: "json_schema", ... }` for format-only requests.
- Format **and** tools combined is rejected by the API ("You cannot specify response format and function call at the same time"), so those requests preemptively use the `structured_output` fake-tool emulation (logged at debug) — same approach as Gemini 2.5.
- A model that 400/422s on `response_format` alone is cached for the session and retried via the emulation path.
- Emulation compliance is enforced by the operate loop: when a format request completes as prose, the loop first tries to parse the text as JSON (fence-stripped), then takes a corrective turn offering **only** the `structured_output` tool (`OperateRequest.structuredOutputRetry`), once per run and within the `turns` budget (issue #610: repeating it until `turns` ran out cost 24 requests by default). Adapters opt in via `supportsStructuredOutputRetry`; Fireworks is currently the only one.

**OpenRouter notes:**

- Uses the OpenAI-style native `response_format: { type: "json_schema", json_schema: { name, schema, strict: true } }`. OpenRouter routes to a backend provider; many but not all backends support this — the SDK accepts the field on every model, and unsupported routes 4xx.
- `additionalProperties: false` is forced on every object (required for `strict: true`).
- A model that 400/422s on the `response_format` field is cached for the session and transparently retried via the legacy `structured_output` fake-tool emulation. The error message must mention `response_format`/`json_schema`/`structured_output`/`require_parameters` to trigger the fallback — generic 400s propagate.
- For pre-flight enforcement, callers can pass `providerOptions: { provider: { require_parameters: true } }` to force OpenRouter to error rather than silently drop the field on backends that don't honor it.

**Google notes (Gemini models):**

- Tool schemas travel as `parametersJsonSchema` and a tool-less `format` as `responseJsonSchema`. The older `parameters` and `responseSchema` fields take an OpenAPI 3.0 subset and 400 on keywords such as `propertyNames` and `exclusiveMinimum` (#662). `responseJsonSchema` once leaked `items` into array values (#299); 240 live responses across 12 models showed no leak (2026-12-28).
- Both fields silently ignore part of JSON Schema, so `toGeminiSchema` (`src/providers/google/toGeminiSchema.ts`) rewrites a schema into the equivalent Gemini follows: `const` to a one-value `enum`, exclusive integer bounds to inclusive ones, `allOf` of objects merged, enum-keyed records to named properties, tuples closed. What has no equivalent (`multipleOf`, boolean literals, exclusive bounds on a number, key patterns) is stated in `description`. An `allOf` of several `$ref`s is not merged and stays ignored.
- Format **and** tools combined always uses the `structured_output` tool emulation with a system-prompt nudge. Gemini 3 and 4 accept `responseJsonSchema` beside tools, but measured live on 2026-12-28 Gemini 3.8 Flash and 3.5 Flash Lite repeated finished calls until the turns ran out, and 3.5 and 3.6 Flash sometimes invented an answer without calling a tool. The emulation answered 180 of 180 runs across six models.
- A streamed turn often ends with an empty text part after the `structured_output` call, so the adapter looks for the last function call, never the last part. `executeStreamRequest` yields that call as JSON text, as the native path would.
- Compliance is enforced by the operate loop the same way Fireworks is: a `format` request that completes as prose is first parsed as JSON (fence-stripped), then re-asked on a corrective turn offering **only** the `structured_output` tool (`supportsStructuredOutputRetry`). That turn withholds the caller's tools and does not send the schema natively, so the demanded call is the sole way to answer.

**Models that cannot combine `format` with tools.**
`LLM.FORMAT_WITH_TOOLS_UNSUPPORTED` (`src/constants.ts`) lists, by literal id,
the models known not to converge when given both: they restate the answer or
re-call the tool, and a single request can run for minutes. Each capability
works alone. `guardFormatWithTools` (`src/util/guardFormatWithTools.ts`) runs
at the top of `OperateLoop.execute` and `StreamLoop.execute`:

- A lone model, or the linger pass, logs a **warn** and runs the call anyway.
- A fallback chain with another model waiting sets the internal `failFast`
  option on each attempt, and the guard throws `LlmUnrecoverableError` before
  any request goes out, so the chain moves on at once.
- The live matrix forces `both: "skip"` for every listed id
  (`test/models.ts`); `APP_FORCE=1` still runs the cell.

The list is `mistral-large-4` / `mistral-large-4-0` (9 of 10 live `both`
cells timed out, 2026-10-09) and `mistral-medium-3-5`, which are
`MODEL.MISTRAL.LARGE` and `MODEL.MISTRAL.MEDIUM`. Medium was out of the catalog
from 2026-08-02 to 2026-10-09 for this reason; the marker replaced the
exclusion. A model earns a place
on live evidence against that exact id, and leaves it the same way. Jaypie 2.0
splits `operate` into `ask` (structured) and `loop` (tools), which removes the
combination.

**Fresh-context conversion (`supportsStructuredOutputConversion`).** An
alternative to the corrective turn, tried first when an adapter opts in
(Mistral today). Instead of re-asking inside the conversation, the loop makes
one context-free call whose only job is to transcribe the prose into the
schema — no history, no tools, no system prompt. Prefer it where re-asking in
context makes things worse: a model that has degenerated into restating its
answer keeps doing so while that text is in its context, and re-deriving lets
it substitute values it never produced (observed: a tool rolled 5,2,4,3,5
totalling 19; the corrective turn answered 4,1,6,2,5 totalling 18). A call that
only sees the text cannot invent. Falls through to the corrective turn when the
conversion yields nothing, and never replaces the original outcome with its own
error. Usage is tallied onto the response.

### With Tools

```typescript
import Llm, { Toolkit } from "@jaypie/llm";

const toolkit = new Toolkit([
  {
    name: "get_weather",
    description: "Get current weather",
    parameters: { type: "object", properties: { city: { type: "string" } } },
    call: async ({ city }) => `Weather in ${city}: sunny`,
  },
]);

const response = await Llm.operate("What's the weather in NYC?", {
  tools: toolkit,
});
```

Tools may define `message` — a human-readable status line (static string or
function of the parsed args). The operate/stream loops resolve it once per
call via `Toolkit.resolveMessage()` and surface it in the Toolkit `log`
option, the `beforeEachTool`/`afterEachTool`/`onToolError` hooks (as
`message`), and the `tool_call` progress event (as `tool.message`).

Tools may also declare `readOnly: true` (mirroring MCP's `readOnlyHint`) to
state they carry no side effects. `Toolkit.filter()` derives a new Toolkit from
that annotation, so a verification or critique pass can re-run `operate()`
against the read set without repeating side effects:

```typescript
const verification = toolkit.filter({ readOnly: true }); // annotated only
const effectful = toolkit.filter({ readOnly: false }); // the complement
const custom = toolkit.filter((tool) => tool.name.startsWith("search_"));
```

Tools are side-effecting unless annotated, so new tools stay excluded from the
read set by default. The derived Toolkit shares the same tool implementations
and inherits `explain`/`log`; extending either toolkit leaves the other
unchanged. `readOnly` is stripped from `Toolkit.tools`, so it never reaches a
provider payload. The built-in tools (`random`, `roll`, `time`, `weather`) are
annotated read-only, and `fabricService({ readOnly: true })` propagates through
`fabricTool`.

### Optional Tool Parameters

When `strict` is omitted, OpenAI's Responses API normalizes a tool's schema
into strict mode, which makes every optional parameter required (issue #667).
`OpenAiAdapter` sends `strict: false` unless `isStrictSchema` finds every object
closed with all properties required; those tools omit the field and keep strict
adherence. It never sends `strict: true`, which rejects a schema using any
keyword outside the strict subset. `MetaAdapter` inherits this. xAI does not
document the field, so `XaiAdapter` turns it off with `supportsToolStrict()`.

`explain` is deprecated. It adds `__Explanation` to each tool's properties and
`required`, on a copy of the schema.

### Changing Tools Between Turns

The tools offered to the model are formatted before every turn of `operate()`
and `stream()`. Tools a running tool adds with `toolkit.extend()` are offered on
the next turn. `activeTools` limits what a turn offers:

```typescript
const inHand = new Set(["find_tools"]);

await Llm.operate("Book the trip", {
  activeTools: ({ turn }) => (tool) => inHand.has(tool.name),
  tools: toolkit, // find_tools adds names to inHand
});
```

- Asked before each turn, starting at `turn` 1; a resumed exchange continues its count
- Returns what `toolkit.filter()` accepts (a predicate or `{ readOnly }`), or `undefined` to offer every tool
- Limits what the model reads; every tool in the toolkit stays callable
- Cache markers and structured output tools stay with the adapter
- Changing the tools changes the cached prompt prefix, so change them only when needed
- Keep at least one tool offered once the conversation holds tool calls; Bedrock rejects the request otherwise
- `exchange.request.tools` lists every tool offered across the turns

### Adding Messages Between Turns

`messages` adds to the conversation while `operate()` or `stream()` runs, so a user who writes during a long tool loop is heard on the next turn:

```typescript
await Llm.operate("Plan the trip", {
  messages: async ({ turn }) => inbox.drain(), // LlmInputMessage[] | undefined
  tools: toolkit,
});
```

- Asked once before each turn, starting at `turn` 1; a resumed exchange continues its count
- Messages follow the previous turn's tool results, and join `history` and the exchange envelope
- `undefined` or an empty array adds nothing
- A retry does not ask again, and a fallback model receives what earlier attempts were given, so a queue may drain on read
- `instructions` stay with the original prompt; `data` placeholders are not applied to added messages
- Not asked after the final answer. Messages that arrive while the model writes it stay with the caller, who can start a new call with `history`

### External (Client-Side) Tools and Suspend/Resume

A tool may declare `external: true` (type `LlmExternalTool`, no `call`) to
state its execution is owned by the caller — a browser tab, a device, a queue
worker, a human. The definition travels to the provider; when the model calls
it, the loop **parks** instead of executing: internal tools in the same turn
run as usual, then `operate()` returns normally with `status: "in_progress"`,
the outstanding calls on `response.pending`, and the exchange envelope
attached unconditionally — the envelope (with its `pending` block) **is** the
resume payload and survives `JSON.stringify` across any process boundary.

```typescript
const toolkit = new Toolkit([
  {
    name: "open_card",
    description: "Open a card in the canvas",
    parameters: { type: "object", properties: { card: { type: "string" } } },
    external: true, // no call — the loop parks
  },
]);

const parked = await Llm.operate("Open the jobs card", { tools: toolkit });
// parked.status === "in_progress"; dispatch parked.pending to the client

// ...later, in another process:
const done = await Llm.operate(undefined, {
  resume: {
    exchange: parked.exchange!,
    results: [{ xid: parked.pending![0].xid, output: { opened: true } }],
  },
  tools: toolkit, // tools are code; re-supply them each segment
});
```

Contract:

- Outstanding calls correlate on `xid` — the provider's tool-call id, an
  external identifier. Results must cover the pending calls exactly; report a
  failure as `{ xid, error }` rather than omitting it (no provider accepts a
  partial tool-result turn). Violations throw `BadRequestError`.
- On resume the model defaults to the envelope's served model and the fallback
  chain is skipped: call ids and history are provider-bound. Resuming on a
  different provider throws `BadRequestError`.
- The turn budget carries across the suspension; the wait consumes zero turns.
  A resume parked at the budget settles `incomplete` unless `turns` is raised.
- Usage, `historyDelta`, and `timing` on the final settlement span the whole
  exchange (the parked settlement is superseded — a replacement, not an
  addition). `timing.duration` counts active loop time only. The handler
  report tally counts each segment once.
- Progress emits `tool_pending` (with `xid`) instead of `tool_call`; the
  `beforeEachTool`/`afterEachTool` hooks do not fire for external calls; no
  `done` event fires on a park. Consecutive parks compose.
- `stream()` parks the same way: a `tool_pending` chunk, then the final `done`
  chunk; the parked envelope arrives via `onExchange` or the exchange store —
  a generator has no response object. `stream()` accepts the same `resume`
  option.
- With `LLM_EXCHANGE_ENABLED`, the parked exchange persists at status
  `in_progress` (already in the fabric `exchange` vocabulary) with the resume
  payload under `state.pending`.
- Fire-and-forget is the degenerate case: dispatch `pending` and never resume.
- `fabricTool({ service, external: true })` emits a call-less external tool
  from a fabric service definition.

Long-running **in-process** tools remain fully supported and need no parking:
`Toolkit.call` awaits the tool's promise directly with no library timeout, so
a `call` implemented as a round trip is bounded only by the host. Retries
apply to model requests only, never tool execution; the caller's
`AbortSignal` does not reach `Toolkit.call`. Prefer `external: true` when the
wait must survive the process (a Lambda cannot hold an invocation open for a
human).

Tool turns are recorded in history as provider-neutral `function_call` /
`function_call_output` items for every provider (the shape `stream()` and
OpenAI always used); each adapter's `buildRequest` converts them back to its
native format. This is what makes recorded history — and therefore the parked
envelope — re-entrant.

### Progress Events

`operate()` accepts an `onProgress` callback that receives lightweight,
serializable events as the loop runs — suitable for forwarding directly to
websockets, queues, or UI updates:

```typescript
import Llm, { LlmProgressEventType } from "@jaypie/llm";

const response = await Llm.operate(input, {
  tools: toolkit,
  onProgress: (event) => {
    // event.type: start, model_request, model_response, tool_call,
    //             tool_pending, tool_result, tool_error, retry, done
    websocket.send(JSON.stringify(event));
  },
});
```

Fields carried by each event (`turn` is 1-indexed):

| Event            | Fields                                                                                                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start`          | `model`, `provider`, `maxTurns`                                                                                                                                             |
| `model_request`  | `turn`, `model`                                                                                                                                                             |
| `model_response` | `turn`, `content` (text, if any), `toolCalls` (`[{ name, arguments }]`, if any), `usage` (this turn)                                                                        |
| `tool_call`      | `turn`, `tool: { name, arguments, message }` — before the tool runs; `arguments` is the JSON string; `message` is the resolved `LlmTool.message`, when the tool defines one |
| `tool_pending`   | `turn`, `tool: { name, arguments, message, xid }` — the model called an external tool; the loop parks instead of executing                                                  |
| `tool_result`    | `turn`, `tool: { name }` — result value deliberately omitted; use `afterEachTool` to receive it                                                                             |
| `tool_error`     | `turn`, `tool: { name }`, `error` (message string)                                                                                                                          |
| `retry`          | `turn`, `error` (message string)                                                                                                                                            |
| `done`           | `turn` (total turns used), `content` (final), `usage` (cumulative)                                                                                                          |

Errors thrown by the callback are logged at warn and never interrupt the
loop. The `hooks` option remains the right choice when the full provider
request/response payloads are needed. `stream()` communicates progress
through its chunks; `onProgress` applies to `operate()`.

### Cancellation

`operate()` and `stream()` accept a caller-owned `signal: AbortSignal`
(`LlmOperateOptions.signal`). The loops link it into the per-attempt controller
they already create (`src/util/abortSignal.ts`), so it reaches the provider
request every adapter already forwards a signal to.

- A caller abort is terminal and never retried. `operate()` rejects with
  `LlmAbortError`; `stream()` yields an error chunk carrying the same
  status/title, then its final `done` chunk, so a consumer's `for await` ends
  normally rather than throwing.
- An already-aborted signal fails before the first request goes out.
- `StreamLoop`'s retry `finally` aborts the active controller on teardown, so
  abandoning the generator (`break`, `return`, consumer throw) stops the
  upstream request whether or not a `signal` was passed.
- The exchange envelope still settles on an abort, with `status: "incomplete"`
  and whatever usage and history accumulated.

### Exchange Capture

`operate()` and `stream()` accept `onExchange`, fired once per settlement
(success or failure) with a fully serializable `LlmExchangeEnvelope`: `request` (raw
pre-interpolation input, data, placeholders, system, instructions, model,
format as JSON Schema, tool names, turns, maxTurnsLimit, temperature, effort,
providerOptions, user), `response` (content, historyDelta, per-call usage +
`usageTotals` keyed `provider:model`, reasoning, status, error, stopReason),
`resolution` (served provider/model, fallbackUsed, fallbackAttempts,
retries), `timing`, and provider response `ids`. Callback errors are logged
and never interrupt the call. For `operate()`, `OperateLoop` assembles the
envelope (`src/operate/exchange/`), attaches it as `response.exchange` (or onto
a thrown error), and the `Llm` facade stamps `resolution` and fires the
callback exactly once per call. Setting `LLM_EXCHANGE_ENABLED` also
persists each envelope via `@jaypie/dynamodb`'s `storeExchange`
(`src/observability/exchangeStore.ts`, same lazy bundler-safe pattern as
LLMObs; silent no-op when the optional peer is absent).

`stream()` settles from `StreamLoop` rather than the facade: every provider's
`stream()` delegates to the loop, and a stream has no fallback chain for the
facade to resolve, so the loop stamps `fallbackUsed: false` /
`fallbackAttempts: 1` itself. Settlement runs from a `finally`, which an
abandoned generator closes through, so a consumer that stops reading still
records the turn it consumed (`status: "incomplete"`). A generator has no
response object, so `onExchange` and the store are the whole surface — there is
no `response.exchange`. `historyDelta` is assembled from a parallel
`deltaHistory` that carries the streamed assistant text as well as tool calls
and results; that text stays out of `currentInput`, leaving the history resent
to the provider unchanged. `stopReason` and `ids` are unset — the streamed
transport does not surface them.

#### Registering the store instance

`useExchangeStore` (also `Llm.useExchangeStore`) names the `@jaypie/dynamodb`
instance persistence should use, bypassing the dynamic import:

```typescript
import * as dynamodb from "@jaypie/dynamodb";
import { Llm } from "@jaypie/llm";

dynamodb.initClient();
Llm.useExchangeStore(dynamodb);
```

It accepts the module namespace, a namespace wrapping the surface under
`default`, a bare `storeExchange` function, or `null` to clear the
registration. A value carrying no `storeExchange` throws `ConfigurationError`,
so a misregistration is loud at bootstrap rather than silently dropping every
exchange. Resolution order is registered → dynamic import.

The import resolves from `node_modules`, which is a _different copy_ than the
one a host holds when its `@jaypie/dynamodb` is bundler-managed — a Next.js
server bundle, for instance. That copy is the initialized one; the imported one
is not, and every exchange is dropped with `[storeExchange] DynamoDB client is
not initialized` (issue #474). The dynamic import stays the default because it
is right whenever both copies are the same file (issue #429); registration
covers the case where they cannot be.

### Tool Turn Round Trip

A turn that calls tools goes back to the provider as the model produced it:
reasoning, signatures, text, and every call in one message, then the results.
Anthropic, Gemini 3+, and OpenAI reject or degrade a turn whose reasoning is
missing, reordered, or altered. `src/operate/toolTurn.ts` holds the shared
parts.

- **Capture.** `adapter.responseToNativeTurn(response)` returns the provider's
  own message(s). `OperateLoop` appends them to the request once, before the
  results; `appendToolResult` then adds only the result. In a stream the adapter
  keeps the raw events, rebuilds the turn with the provider's accumulator, and
  puts it on its `Done` chunk as `nativeTurn`, which `StreamLoop` consumes.
- **Parallel calls.** A stream can hold several calls open at once (Meta opens
  every call before finishing the first), so pieces join by `output_index` or
  `index`. A dropped call leaves the replayed turn without a result, which
  providers refuse.
- **Record.** The first `function_call` item of a turn carries
  `nativeTurn: { items, model, provider }`. It exists only in loop state and
  `exchange.pending.history`, so a parked call resumes with its reasoning.
  `response.history`, `historyDelta`, and the input of a new call never have it.
- **Rebuild.** `groupHistory()` splits history into messages, the calls of one
  turn, and the results of one turn. Another provider or model cannot read the
  reasoning, so a mismatch rebuilds the turn from its neutral calls.
- **Append only.** Each request extends the one before it. `appendInstructions()`
  keeps instructions on the prompt, once, on every turn; Anthropic rejects
  replayed thinking when earlier content moves.
- **Results.** Anthropic, Bedrock, and Gemini take every result of a turn in one
  user message. A failed tool sends `{"error": message}`, marked `is_error` on
  Anthropic and `status: "error"` on Bedrock Claude and Nova.
- **Recovery.** When the provider refuses replayed reasoning
  (`isRejectedReasoningError`), the loop calls `adapter.dropReasoning(request)`,
  warns, and retries once. A resume with different tools or system causes this.

After a tool call, `OperateLoop.syncInputFromRequest` stores the request's own
messages as the next turn's input, so each adapter's converter must return its
native blocks unchanged (#649).

`reasoningRoundTrip.spec.ts` and `toolBlockRoundTrip.spec.ts` in
`src/operate/__tests__` cover every adapter; add new adapters to both. The
`reasoning` cell of the live matrix covers both loops against real providers.

### Operate Logging

The operate loop logs `operate.input`, `operate.options`, `operate.request`,
and `operate.response` vars at **trace**. Request and response vars are
draconian subsets — the request logs `{ model, turn, messages, latest }` and
the response logs only the text content or the requested tool calls. Full
provider payloads are never logged; use `hooks`
(`beforeEachModelRequest` / `afterEachModelResponse`) or LLM Observability
to capture them.

**Level policy.** `warn` means the call is running but not as expected —
content discarded, a provider rejecting a native field, a rate-limit wait, a
tool erroring, a loop stopped on its turn or tool-error budget. A path that
recovers and delivers the requested result logs at **debug**: transient-error
retries, and the per-call notice that an adapter is serving `format` through
`structured_output` emulation. The one-time rejection that demoted a model to
emulation stays at `warn`; the emulated calls that follow do not.

### Report Tally

On completion, `operate()` and `stream()` tally loop totals onto the root
logger's report session via `log.tally()` (`src/util/tallyOperate.ts`).
Inside a Jaypie handler, the report emitted at teardown includes an `llm`
key: `{ operates, toolCalls, tools?, turns, usage? }`, where `usage` is
keyed `provider:model` and sums `input`/`output`/`reasoning`/`total` and
`tools` is a per-tool-name count (present only when tools were called).
Repeated calls in one request combine (numbers sum). Outside an active
session the tally is skipped entirely: `tallyOperate` guards on
`log.sessionActive`, so a CLI or script calling `operate()` directly builds
no payload and the logger emits nothing.

Every failed provider attempt in `runWithFallback` (`operate()`, `ocr()`,
`question()`) also tallies through `src/util/tallyFailure.ts`:
`failures` counts by `provider:model` and kind (`timeout`, or the
`LlmError` category), and `fallbacks` counts each hand-off to another model
(including the linger pass back to the primary). Failures tally even when
the call ultimately fails.

Log levels follow the outcome. A zero retry budget (every fail-fast attempt
down a chain) logs the failure at `debug` in `RetryExecutor` rather than
"failed after 0 retries" at `error`; a timeout names its deadline. In
`runWithFallback`, a failure that hands off to another model logs
`Provider X failed; failing over` at `debug`; only the failure that reaches
the caller logs at `warn`. Exhausting a nonzero budget still logs `error`.

### Streaming with Automatic Tool Execution

The `stream()` method provides real-time streaming while **automatically executing tools** - combining the responsiveness of streaming with the full tool-calling lifecycle of `operate()`.

```typescript
import Llm, { Toolkit, LlmStreamChunkType } from "@jaypie/llm";

const toolkit = new Toolkit([
  {
    name: "get_weather",
    description: "Get current weather",
    parameters: { type: "object", properties: { city: { type: "string" } } },
    call: async ({ city }) => `Weather in ${city}: sunny, 72°F`,
  },
]);

// Stream with tools - tools are executed automatically
for await (const chunk of Llm.stream("What's the weather in NYC?", {
  tools: toolkit,
})) {
  switch (chunk.type) {
    case LlmStreamChunkType.Text:
      // Real-time text as tokens arrive
      process.stdout.write(chunk.content);
      break;
    case LlmStreamChunkType.ToolCall:
      // Tool was requested (informational - already being executed)
      console.log(`\n[Calling ${chunk.toolCall.name}...]`);
      break;
    case LlmStreamChunkType.ToolResult:
      // Tool finished executing
      console.log(`[Result: ${JSON.stringify(chunk.toolResult.result)}]`);
      break;
    case LlmStreamChunkType.Done:
      // Stream complete, usage available
      console.log(
        `\n[Tokens: ${chunk.usage.reduce((sum, u) => sum + u.total, 0)}]`,
      );
      break;
    case LlmStreamChunkType.Error:
      console.error(`Error: ${chunk.error.title}`);
      break;
  }
}
```

**Key behaviors:**

- Text chunks stream in real-time as tokens are generated
- When the LLM requests a tool, `stream()` executes it automatically
- Tool results are fed back to the LLM and streaming continues
- Multi-turn conversations work seamlessly (use `turns` option; default 24, capped at 72 unless `maxTurnsLimit` raises it)
- All lifecycle hooks (`beforeEachTool`, `afterEachTool`, etc.) are supported

**Stream chunk types:**

| Type           | Description                                                    |
| -------------- | -------------------------------------------------------------- |
| `text`         | Streamed text content                                          |
| `tool_call`    | LLM requested a tool (informational)                           |
| `tool_pending` | LLM called an external tool; the stream parks after this chunk |
| `tool_result`  | Tool execution completed                                       |
| `done`         | Stream finished with usage stats                               |
| `error`        | Error occurred                                                 |

**Simple streaming (no tools):**

```typescript
for await (const chunk of Llm.stream("Tell me a story")) {
  if (chunk.type === LlmStreamChunkType.Text) {
    process.stdout.write(chunk.content);
  }
}
```

## Provider Clients

The first-class providers talk to their APIs over `fetch` — no provider SDK is
installed. Each has a minimal client under `src/providers/<provider>/client.ts`
that mirrors only the surface the adapters use (request, streaming via SSE, and
HTTP errors shaped to drive `classifyError`):

- OpenAI — `OpenAIClient` (Responses API for `operate`/`stream`, Chat
  Completions for `send`)
- xAI — reuses `OpenAIClient` with `PROVIDER.XAI.BASE_URL` (OpenAI-compatible)
- Meta — reuses `OpenAIClient` with `PROVIDER.META.BASE_URL`. The Model API
  serves the Responses protocol (typed `input` items, `reasoning` items,
  `function_call` / `function_call_output`, `text.format`, `prompt_cache_key`,
  `input_file` data URIs), so `MetaAdapter` extends `OpenAiAdapter` the way
  `XaiAdapter` does. Divergences: `user` is renamed `safety_identifier`
  (Meta deprecates `user`); reasoning is gated on the `muse-ember`,
  `muse-spark`, and `muse-wonder` names rather than
  OpenAI's `gpt-5+` / o-series patterns; a 402 is a terminal billing failure. `tool_choice` accepts only `"auto"`, which the adapter never sends.
- Anthropic — `AnthropicClient` (Messages API)
- Google — `GoogleClient` (Gemini REST)
- Fireworks — `FireworksClient` (OpenAI-compatible Chat Completions). Images
  are `image_url` parts (vision models only; non-vision models 4xx). File/PDF
  inputs are warned and discarded — Fireworks has no `file` part and rejects
  document `data:` URIs ("Unsupported URL scheme 'data'"; Document Inlining's
  `#transform=inline` did not engage in live testing 2026-07-19)
- Mistral — `MistralClient` (OpenAI-compatible Chat Completions, plus
  `POST /v1/ocr`). Images are `image_url` parts; **files are carried**, as
  Mistral's own `document_url` part accepts the base64 `data:` URI
  `resolveOperateInput` already produces. Two divergences from its
  OpenAI-compatible siblings, both verified live 2026-08-01:
  - **Unknown request fields are rejected with a 422 `extra_forbidden`.**
    Mistral has no `user` field and names the seed `random_seed`, so the
    adapter never sends `user` and `providerOptions` is not a free-form
    passthrough — values must belong to Mistral's own schema.
  - **The error `message` is polymorphic** — a string on model-level errors,
    an object (`{ detail: [{ loc, msg }] }`) on schema validation. The client
    renders the object form as `body.field: message` rather than
    `[object Object]`.
- OpenRouter — `OpenRouterClient` (OpenAI-compatible Chat Completions)
- LlamaCloud — `LlamaCloudClient` (Parse API v2: `POST /parse` by
  `source_url`, `POST /parse/upload` as multipart `file` plus a
  `configuration` JSON string, `GET /parse/{job_id}?expand=…`, and presigned
  image download). `ocr` is the provider's whole surface; `send` throws
  `NotImplementedError`. FastAPI validation details are rendered
  `body.field: message`.

Bedrock is the one provider that keeps an SDK: `@aws-sdk/client-bedrock-runtime`
is an **optional peer dependency**, loaded lazily via dynamic `import()` only
when the Bedrock provider runs (SigV4 auth + binary eventstream make a hand-
rolled client impractical). Non-Bedrock consumers never need it installed.

Each provider has env-gated live "hot" tests at
`src/providers/<provider>/__tests__/client.hot.spec.ts` — they run automatically
when the matching `*_API_KEY` is set and skip otherwise. The CI Unit Test job
sets only `MISTRAL_API_KEY` and `LLAMA_CLOUD_API_KEY` (the OCR engines the
matrix cannot cover), so every other hot spec skips in CI and its provider is
verified by the capability matrix instead.

## Environment Variables

- `OPENAI_API_KEY` - OpenAI API key
- `ANTHROPIC_API_KEY` - Anthropic API key
- `GOOGLE_API_KEY` - Google API key (`GEMINI_API_KEY` is a deprecated fallback; a `log.warn` fires when it is used)
- `FIREWORKS_API_KEY` - Fireworks API key
- `MISTRAL_API_KEY` - Mistral API key
- `OPENROUTER_API_KEY` - OpenRouter API key
- `XAI_API_KEY` - xAI (Grok) API key
- `META_API_KEY` - Meta Model API key (`MODEL_API_KEY`, the name Meta's own docs use, is read as a fallback)
- `TYPESAFE_API_KEY` - TypeSafe API key for System One models (Jev); only `Llm.question` uses it
- `LLAMA_CLOUD_API_KEY` - LlamaCloud API key for LlamaParse; only `Llm.ocr` uses it
- `LLM_EXCHANGE_ENABLED` - Persist each `operate()` and `stream()` call as an `exchange` entity via `@jaypie/dynamodb` `storeExchange` (optional peer, lazily resolved; silent no-op when absent)

Keys are resolved via `getEnvSecret` from `@jaypie/aws` (supports AWS Secrets Manager).

## LLM Observability (Datadog)

When `DD_LLMOBS_ENABLED` is set to a truthy value (anything but `false`/`0`),
`operate()` and `stream()` emit Datadog [LLM Observability](https://docs.datadoghq.com/llm_observability/)
spans without any code changes:

- An enclosing span per call — `agent` when tools are configured, otherwise `llm`
- A child `llm` span per model request (annotated with input, output, token metrics)
- A child `tool` span per tool execution (annotated with args + result)

Behavior:

- **Opt-in** — entirely no-op unless `DD_LLMOBS_ENABLED` is set.
- **Lazy + bundler-safe** — `dd-trace` is resolved at runtime via a computed
  module specifier (`src/observability/llmobs.ts`), so esbuild does not bundle
  it. It is **not** a dependency; absence is a silent no-op. Instrumentation
  failures never break the underlying LLM call.
- **Parenting** is AsyncLocalStorage-based: every span attaches to whatever
  LLMObs span is active when it is created. If a consumer (or an
  auto-instrumented SDK call) opens an enclosing span — e.g.
  `llmobs.trace({ kind: "workflow" }, () => Llm.operate(...))` — our spans nest
  under it. With no enclosing LLMObs span, ours are LLMObs roots. (The Datadog
  Lambda layer provides APM spans automatically, but not an enclosing _LLMObs_
  span around an arbitrary handler.)
- **`operate()`** spans form a full tree: the enclosing span stays active while
  children run, so model + tool spans nest under it.
- **`stream()`** emits per-turn `llm` spans and per-call `tool` spans that still
  attach to any active enclosing span, but within a single stream they are
  **siblings** (the `tool` span does not nest under the `llm` span). The model
  span is held open across `yield` boundaries, so it is not the active span when
  tools run — a limitation of the callback-based `dd-trace` JS SDK +
  AsyncLocalStorage across async generators.

For esbuild-bundled Lambda handlers, wire the `dd-trace/esbuild` plugin and
`keepNames: true` so dd-trace's own auto-instrumentation survives bundling; the
`@jaypie/llm` spans above do not require it.

## Adding New Providers

See `GUIDE.md` for detailed instructions on adding new LLM providers.

## Exports

```typescript
// Main class
export { default as Llm } from "./Llm.js";
export * as LLM from "./constants.js";

// Types
export type {
  LlmHistory,
  LlmInputMessage,
  LlmOcrDocument,
  LlmOcrOptions,
  LlmOcrResponse,
  LlmOperateOptions,
  LlmOperateResponse,
  LlmProvider,
  LlmTool,
  LlmStreamChunk,
};

// Enums
export {
  LlmMessageRole,
  LlmMessageType,
  LlmResponseErrorReason,
  LlmStopReason,
  LlmStreamChunkType,
};

// Tools
export { JaypieToolkit, toolkit, Toolkit, tools };

// Exchange persistence
export { useExchangeStore };
export type { ExchangeStore, ExchangeStoreFunction };

// Utilities
export {
  extractReasoning,
  jsonSchemaToNaturalSchema,
  naturalSchemaToJsonSchema,
};

// Providers (for direct use)
export {
  FireworksProvider,
  GoogleProvider,
  LlamaCloudClient,
  LlamaCloudProvider,
  MetaProvider,
  MistralProvider,
  OpenRouterProvider,
  TypeSafeProvider,
  XaiProvider,
};
// GeminiProvider remains as a deprecated alias of GoogleProvider
```

## Used By

- `packages/jaypie` - Re-exports LLM functionality

## Testing

```bash
npm run test -w packages/llm     # Unit tests
npm run typecheck -w packages/llm
```

Integration tests in `test/` directory require API keys:

- `test/client.ts` - Real API calls
- `test/joke.ts` - Streaming test
- `test/format.ts` - Multi-word `format` key fidelity (issue #393); run `tsx test/format.ts`, override providers with `APP_PROVIDER=openai,anthropic,...`
- `test/ocr.ts` - `Llm.ocr` across Mistral OCR and every LlamaParse tier plus a fallback chain; run `npm run test:ocr`, filter with `APP_MODELS`, supply documents with `APP_DOCUMENTS`

### Live Capability Matrix

`npm run test:matrix -w packages/llm` runs every catalog model through every
capability against the real API. It loads the repo-root `.env` itself. Env
knobs: `APP_MODELS`, `APP_GROUP`, `APP_CAPABILITIES`, `APP_USER`, `APP_FORCE`
(run cells pinned to `skip` and report what they do), `APP_RETRIES` (extra
attempts for a cell that misses its expectation, default 2), `APP_RPS`,
`APP_TIMEOUT` (seconds a single cell may run before it is abandoned, default
180).

**Collective evaluation** (`test/collective.ts`) governs how a run passes.
Most models are judged cell by cell against `MATRIX_EXPECT`. Bedrock,
Fireworks, and OpenRouter are judged as blocks: a block passes when the
majority of every row (one model across every capability) and every column
(one capability across every model in the block) succeeds, with skipped cells
excluded from the denominator. The reason differs by provider — OpenRouter
picks the backend it routes to, Bedrock resells third-party models, Fireworks
serves open models whose structured output varies run to run — but the
consequence is the same: one red cell is as likely to be a flake as a defect,
while a whole row or column going red is a defect either way. A failure inside
a block still prints in the ISSUES list and displays as ⚠️ in the grid; it just
does not fail the run on its own. `test/__tests__/collective.spec.ts` covers
the majority rule without touching a provider.

**Inconclusive cells.** A cell whose `operate()` call ends in
`LlmResponseErrorReason.MaxTurns` demonstrated nothing about the capability, so
it reports ⚠️ and is excluded from the mismatch count instead of failing the
run. The outcome is nondeterministic — the same `both` cell passed on a PR run
and failed on the merge run twelve minutes later — so failing on it reports a
flake as a defect. The detail still prints in the ISSUES block, so a model that
stops converging stays visible. `test/__tests__/matrix.spec.ts` covers the
classification without touching a provider.

**Cell deadline.** Every cell is bounded by `CELL_TIMEOUT_MS` (180 seconds,
`APP_TIMEOUT` to override). A provider request carries no client-side deadline
of its own, so before this a single unanswered call consumed the whole run: a
Fireworks group spent its full 20-minute CI budget inside its first cell and
printed no grid at all. A cell that runs out its deadline is inconclusive by
the rule above — an unanswered request is an absence of evidence, not evidence
the capability is missing — so it reports ⚠️ with `no response within 180s` and
does not fail the run. The abandoned request keeps running; there is no
cancellation to reach through `operate()`, so the deadline bounds how long the
matrix waits, not how long the provider takes.

**Provider refusal.** A response that settles with `stopReason: "refusal"` is
inconclusive by the same rule: the provider's classifier ended the response,
not the model's capability, and the same cell answers on the next call. The
`claude-opus-5` pdf cell refused on five of seven CI runs across two branches
(2026-09-05) and answered on every local run of the same fixture, including
after the CI key was rotated. The stop reason only reaches the result on the
exchange envelope, so the matrix requests one on every call (`observed`) and
`earlyResult` reads it. A refusal that brought back no text does not settle:
`Llm.operate` throws `LlmIncompleteError` for an empty cut-off, so
`errorResult` reads the stop reason from the error's `response` the same way.
Without that, `claude-sonnet-5-5 / tools` failed the merge run of #639 on
`Model stopped before finishing: refusal` (run 45872115484). The cell reports
⚠️ with the stop reason in ISSUES, so a model that keeps refusing stays
visible.

**Retries.** A cell that misses its expectation, or settles inconclusive, runs
again up to `APP_RETRIES` more times (default 2) and keeps the first attempt
that meets its expectation. Every earlier attempt is recorded on the cell
(`CellResult.retries`) and printed under FLAKY, and appended to the GitHub
Actions job summary when `GITHUB_STEP_SUMMARY` is set, so a cell that only
passes on a retry stays visible. A deterministic failure (a retired model's 404) still fails after three attempts. `test/ocr.ts` retries a failed test the
same way and reports its own FLAKY block; its text checks collapse whitespace
first, because LlamaParse fast once returned "Mock Page" split by whitespace
the raw match missed.

An inconclusive or force-run cell prints in ISSUES tagged `unverified`, since a
cell excused from the mismatch count would otherwise leave no summary line.

**Request pacing** (`test/rateLimit.ts`) exists because Mistral enforces a
requests-per-second ceiling that varies by tier and by model, and returns a
bare 429 with no `Retry-After`. Pacing keeps the run under that ceiling rather
than relying on recovery. Pacing is applied per **model request** via the
`beforeEachModelRequest` hook, not per cell — one cell is a multi-turn loop
issuing many requests. Limiters are keyed by model and outlive the cell;
scoping one to a cell lets each cell's first request fire unspaced, which is
its own source of spurious `Rate limit exceeded` cells. Current rates: Mistral
Large 0.07 req/s, the rest of the Mistral catalog 0.83 req/s. The rates
predate the 2026-09-19 tier upgrade and are deliberately conservative; `APP_RPS`
overrides them for a run.

**Fireworks withdraws serverless models without notice.** `minimax-m2p7`
began answering "Model not found, inaccessible, and/or not deployed" on every
capability on 2026-08-31 (deprecated 2026-08-27), and `qwen3p7-plus` did the
same on 2026-09-10 with no announcement. Fireworks' `/inference/v1/models` list
still carried both; the account API (`GET /v1/accounts/fireworks/models`)
showed `supportsServerless: false`. The operator confirmed the successors on
2026-09-10: `MODEL.FIREWORKS.MINIMAX` is `accounts/fireworks/models/minimax-m3`
and `MODEL.FIREWORKS.QWEN` is `accounts/fireworks/models/qwen3p8-max`, so both
run the matrix. The retired ids keep their `COST` entries per policy. When a
Fireworks row fails every cell with that message, check `supportsServerless`
on the account API and ask the operator for the replacement id rather than
excluding the model indefinitely.

`deepseek-v4-pro` was excluded alongside `minimax-m2p7` on 2026-08-31 (it never
responded, burning five cells at the 180-second deadline). The cause was a
rename: the operator confirmed the id as
`accounts/fireworks/models/deepseek-v4-pro-0813` on 2026-09-07, so
`MODEL.FIREWORKS.DEEPSEEK` carried the dated id and ran the matrix again. The
retired id keeps its `COST` entry per policy.

`deepseek-v4-pro-0813` left serverless on 2026-09-26 (`supportsServerless:
false`, no deprecation date). The operator named
`accounts/fireworks/models/deepseek-v4p1-flash` as the replacement, so
`MODEL.FIREWORKS.DEEPSEEK` and `MODEL.FIREWORKS.DEEPSEEK_FLASH` share one id.
The matrix and hot specs dedupe by id, so it runs once. The dated id keeps its
`COST` entry per policy.

**Mistral Large was excluded from the live matrix** from 2026-08-30 to
2026-09-19: the Mistral key answered every capability with "This model is not
available in your subscription tier", so all seven cells failed on an
entitlement rather than on the model, while Mistral Small passed all seven on
the same key. The account was upgraded on 2026-09-19 and both models pass all
seven cells, so the `MATRIX_EXCLUDE` line is gone and CI shards `mistral`
again. An entitlement failure reads as a model failure in the matrix; check
the error text before concluding a model is broken.

Pacing is not sufficient on its own: a paced run still lost a
Mistral Large `pdf` cell to `Rate limit exceeded` while spacing
correctly at 14.3s, which points at a token-per-minute ceiling that
request-count pacing cannot see. The matrix now also inherits the library's
rate-limit backoff, so a 429 that slips past pacing waits and retries instead
of failing the cell.

## Commands

```bash
npm run build -w packages/llm    # Build package
npm run test -w packages/llm     # Run tests
npm run lint -w packages/llm     # Lint code
npm run format -w packages/llm   # Fix lint issues
npm run typecheck -w packages/llm
```
