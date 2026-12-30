---
description: Using @jaypie/llm for unified LLM access
related: fabric, streaming, tests, tools
---

# @jaypie/llm

Unified interface for calling LLM providers with multi-turn conversations, tool calling, streaming, and structured output.

## Quick Start

```typescript
import Llm from "@jaypie/llm";

// Auto-detect provider from model name
const response = await Llm.operate("What is 2+2?", {
  model: "claude-sonnet-5",
});
console.log(response.content); // "4"
```

Examples below name models as `LLM.MODEL.*` (`import Llm, { LLM } from
"@jaypie/llm"`) rather than as literal ids. The alias is the stable reference;
`constants.ts` is the only place an id lives, so a doc that repeats one goes
stale the day the alias is repointed. Literal ids appear here only where the id
itself is the subject: provider keyword matching, `COST` keys, and a documented
per-model behavior.

## Providers and Models

Each `PROVIDER.*.DEFAULT` is itself a `MODEL.*` reference, so this table names
the alias rather than the id it currently resolves to. Read the id off
`constants.ts`, which is the only place any id lives.

| Provider   | Match Keywords                                                                                                   | Default Model (`PROVIDER.*.DEFAULT`) |
| ---------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| OpenAI     | "openai", "gpt", "astra", "sol", "terra", "luna", /^o\d/                                                         | `MODEL.SOL`                          |
| Anthropic  | "anthropic", "claude", "fable", "haiku", "mythos", "opus", "sonnet"                                              | `MODEL.SONNET`                       |
| Google     | "google", "gemini"                                                                                               | `MODEL.GEMINI_FLASH`                 |
| Fireworks  | "fireworks" (also matched inside ids like `accounts/fireworks/models/...`)                                       | `MODEL.FIREWORKS.GLM`                |
| Mistral    | "mistral", "ministral", "codestral", "devstral", "magistral", "pixtral", "voxtral"                               | `MODEL.MISTRAL.LARGE`                |
| OpenRouter | "openrouter"                                                                                                     | `MODEL.OPENROUTER.SONNET`            |
| xAI        | "xai", "grok"                                                                                                    | `MODEL.GROK`                         |
| Meta       | "muse" (plus the exact name `meta` and a `meta:` prefix)                                                         | `MODEL.MUSE_SPARK`                   |
| Bedrock    | "amazon.ergo", "amazon.nova", "anthropic.claude", "meta.llama", "deepseek.", "google.gemma", "moonshotai.", "openai.gpt-oss", … | `MODEL.NOVA_PRO`                     |
| TypeSafe   | "jev", "typesafe"                                                                                                | `MODEL.JEV`                          |
| LlamaCloud | "llamacloud", "llamaindex", "llamaparse"                                                                         | `MODEL.LLAMAPARSE.AGENTIC`           |

The provider name for Gemini models is `"google"` — `"gemini"` is accepted as a deprecated alias.

Mistral's family names mostly do not contain the substring "mistral" (`ministral` is m-i-n-i-s-t-r-a-l; `codestral`/`devstral`/`pixtral`/`voxtral` share only the `-tral` suffix), so each family carries its own match word. Bedrock-hosted `mistral.mistral-*` ids still resolve to `bedrock`, and `mistralai/*` routes still resolve to `openrouter`; use the `mistral:` prefix to force the direct API.

"meta" is deliberately not a Meta match word: `meta.llama-*` is a Bedrock id and `meta-llama/*` an OpenRouter route. Muse Spark ids resolve on "muse"; use the `meta:` prefix to force the Meta Model API for any other id.

TypeSafe serves System One models (Jev), which answer typed questions and generate no text. The provider implements `question()` only: `operate()`, `send()`, and `stream()` throw. See [Questions](#questions-jev-shape).

LlamaCloud serves LlamaParse, which extracts documents and generates no text. The provider implements `ocr()` only. The parse tier is the model id (`MODEL.LLAMAPARSE.FAST`, `COST_EFFECTIVE`, `AGENTIC`, `AGENTIC_PLUS`). See [OCR](#ocr).

### Model Constants

- **`PROVIDER.<name>.DEFAULT`** — the single default model per provider (above), used when no `model` is given.
- **`LLM.MODEL.*`** — the named model catalog (e.g. `MODEL.SONNET`, `MODEL.ASTRA`, `MODEL.SOL`, `MODEL.GEMINI_CARBON`, `MODEL.GEMINI_NEON`, `MODEL.GEMINI_HYDROGEN`, `MODEL.GEMINI_HELIUM`, `MODEL.GEMINI_FLASH`, `MODEL.GROK`, `MODEL.MUSE_EMBER`, `MODEL.MUSE_SPARK`, `MODEL.MUSE_WONDER`, `MODEL.ERGO`, `MODEL.NOVA_PRO`, `MODEL.NOVA_LITE`), plus three nested subtrees: `MODEL.FIREWORKS.*` for Fireworks serverless models (`DEEPSEEK`, `DEEPSEEK_FLASH`, `GLM`, `GLM_FLASH`, `INKLING`, `KIMI`, `MINIMAX`, `MINIMAX_FLASH`, `NEMOTRON`, `QWEN`; `GPT_OSS` is deprecated, retired from serverless 2026-11-07), `MODEL.MISTRAL.*` (`LARGE`, `OCR`, `SMALL`; `MEDIUM` is deprecated), `MODEL.LLAMAPARSE.*` for LlamaParse tiers (`FAST`, `COST_EFFECTIVE`, `AGENTIC`, `AGENTIC_PLUS`), and `MODEL.OPENROUTER.*` for provider-prefixed routes (`GLM`, `LUNA`, `MIMO`, `MUSE_GLIMMER`, `SONNET`). Pick specific models from here. `MODEL.MISTRAL.OCR` and `MODEL.LLAMAPARSE.*` are document-extraction engines reached through `Llm.ocr`, not chat completions: they are priced per page in `LLM.PAGE_COST` (USD per 1,000 pages, keyed by literal id) and carry no `COST` entry. Amazon's Ergo and Nova models are first-class ids served over Bedrock (Ergo is text-only and rejects `temperature`, which the adapter omits); Bedrock's third-party routes are not catalogued — pass the literal id (e.g. `us.anthropic.claude-sonnet-4-6`) and `determineModelProvider` resolves it to `bedrock`.
- **Bedrock output limit.** `inferenceConfig.maxTokens` resolves from the model's maximum output: 16,384 on `operate()` (non-streaming), the full maximum on `stream()` (Ergo 131,072, Nova 2 65,535, Nova v1 10,000; Claude routes use the Anthropic limits). Unknown Bedrock models keep 4,096. `providerOptions.inferenceConfig` merges into the built config, and first-class `temperature` wins.
- `MODEL.MUSE_EMBER` is Meta's smallest model, for high-volume tool calls and subtasks. It takes the same requests as Muse Spark and accepts `reasoning.effort: "max"`. `MODEL.OPENROUTER.MUSE_GLIMMER` is Meta's open-weight model, served through OpenRouter and not by the Meta Model API.
- `MODEL.MUSE_WONDER` is Meta's larger model for long-running work (preview). It takes the same requests as Muse Spark and accepts `reasoning.effort: "max"`. `MODEL.MUSE_SPARK_CONTRIBUTOR` is deprecated: Meta removed every `-contributor` id from the Model API on 2026-12-16.
- Gemini 4 ranks `MODEL.GEMINI_CARBON` > `MODEL.GEMINI_NEON` > `MODEL.GEMINI_HYDROGEN`; `MODEL.GEMINI_HELIUM` succeeds Hydrogen at the same price. `MODEL.GEMINI_ARGON` is deprecated: Google routes it to Carbon and refuses new projects.
- The catalog is the **single source of truth for CI coverage**: `packages/llm/test/models.ts` derives the live capability matrix from `MODEL.*` plus each `PROVIDER.*.DEFAULT`, and the workflow shards it by provider. Adding a model to `MODEL.*` puts it under test; no id list exists anywhere else.
- **Deprecated:** the size-tier map `PROVIDER.<name>.MODEL.{DEFAULT,LARGE,SMALL,TINY}`, the `DEFAULT.MODEL` bundle, and `ALL` are `@deprecated` and retired in 2.0 — use `PROVIDER.*.DEFAULT` for defaults and `MODEL.*` for named models.

### Model Pricing

`LLM.COST` maps a literal model id to its standard list price per **million** tokens (`LlmModelCost`). Keys are string literals, not `MODEL.*` references, so a model retired from the catalog keeps its price and historic usage stays replayable. **Provider aliases are never priced.** A `-latest` id has no stable rate — the provider can repoint it at any time, and an entry under the alias would keep returning the old price with nothing to signal the move. `MODEL.MISTRAL.*` names aliases, so `COST[MODEL.MISTRAL.LARGE]` returns `undefined` by design: resolve the alias to the id the API echoes on the response (`response.model`) and price that.

```typescript
import { Llm, LLM, tokenCost } from "@jaypie/llm";

const response = await Llm.operate(input, { model: LLM.MODEL.SONNET });
const dollars: number | undefined = tokenCost(response.usage, {
  model: LLM.MODEL.SONNET, // fallback price when an item's echoed id is unpriced
});
```

`tokenCost(usage, { model?, ttl? })` returns USD for a usage list, or `undefined` when the list is empty or any item is unpriced, so "free" and "unknown" stay distinct. It bills each token once. Usage is normalized across every provider and both `operate()` and `stream()`: `input` counts all prompt tokens with `cacheRead`/`cacheWrite` as subsets of it, `output` counts all billed output with `reasoning` (thinking) as a subset of it, and `total` is `input + output`. Per item:

| Tokens                                  | Rate                                                     |
| --------------------------------------- | -------------------------------------------------------- |
| `input − cacheRead − cacheWrite`        | `input`                                                  |
| `cacheRead`                             | `cachedInputRead` (else `input`)                         |
| `cacheWriteTtl["1h"]`, `["5m"]`         | `cachedInputWrite` at that TTL (scalar rates ignore TTL) |
| `cacheWrite` the provider did not split | `cachedInputWrite` at the `ttl` option (default `"1h"`)  |
| `output − reasoning`                    | `output`                                                 |
| `reasoning`                             | `reasoning` (else `output`)                              |

Anthropic and Bedrock report writes per TTL (`cacheWriteTtl`); pass `ttl: "5m"` when the call used `cache: "5m"` on a provider that does not. `Llm.ocr` prices emulated calls with `tokenCost`.

`LlmModelCost` fields (USD per million tokens):

| Field              | Meaning                                                                                                                                                                                                                                              |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `input`            | Uncached input tokens (`usage.input` less `cacheRead` and `cacheWrite`)                                                                                                                                                                              |
| `output`           | Output tokens                                                                                                                                                                                                                                        |
| `cachedInputRead`  | Cache-read (hit) tokens. Omitted when the provider does not price reads separately                                                                                                                                                                   |
| `cachedInputWrite` | Cache-write tokens. Scalar when TTL-invariant (`0` where the provider publishes a free write, as Bedrock does for Nova), or keyed `{ "5m", "1h" }` matching `LlmCache`. Omitted means writes bill at `input` (a TTL-keyed premium is Anthropic-only) |
| `reasoning`        | Reasoning tokens when billed apart from `output`. Unset everywhere today                                                                                                                                                                             |

Rates are the standard short-context text tier. Introductory, batch, flex, priority, fast-mode, and data-residency pricing are excluded, as are long-prompt surcharges (Gemini 3.1 Pro above 200K, Grok at 200K, GPT-5.5 above 272K). Amazon's Nova models are priced at the standard US on-demand rate (`us.` geo profile for Nova 2 Lite; the cheaper `global.` profile is not modeled). Amazon's Ergo is priced on both cross-Region profiles (`global.`, which `MODEL.ERGO` names, and `us.`). **Gateway routes are deliberately unpriced**: `MODEL.OPENROUTER.*`, and any Bedrock id reselling a third-party model, cost per route and per region, so `COST` returns `undefined` for them — price those against the backend model or the gateway's own published rate. Unlisted ids return `undefined` — always handle a miss.

```typescript
// Provider auto-detected from the model string. Literal ids here on purpose:
// the match is on a keyword inside the id, which an alias would hide.
await Llm.operate(input, { model: "gpt-5.6-sol" }); // "gpt"    -> OpenAI
await Llm.operate(input, { model: "claude-opus-5" }); // "claude" -> Anthropic
await Llm.operate(input, { model: "gemini-3.8-flash" }); // "gemini" -> Google
```

## Core Methods

### operate() - Multi-turn with Tools

The primary method for complex interactions:

```typescript
const response = await Llm.operate(input, {
  model: LLM.MODEL.SOL,
  system: "You are a helpful assistant",
  tools: toolkit,
  turns: 5, // Allow up to 5 conversation turns
});

// Response structure
response.content; // string | object (structured output)
response.history; // LlmHistory - for follow-up calls
response.usage; // Token usage per turn: { input, output, reasoning, total, cacheRead?, cacheWrite?, cacheWriteTtl? }; reasoning ⊂ output, cache ⊂ input; price with tokenCost()
response.reasoning; // Extended thinking (if available)
response.status; // "completed" | "incomplete" | "in_progress"
response.stopReason; // LlmStopReason: "end_turn" | "max_tokens" | "content_filter" | "refusal" | "tool_use" | "other"
```

`stopReason` is normalized across providers (Gemini `MAX_TOKENS`, Chat
Completions `length`, Anthropic `max_tokens`, and OpenAI `max_output_tokens`
all read `max_tokens`). The provider's own value rides
`exchange.response.stopReason`.

### send() - Simple Completions (deprecated)

`send()` is deprecated and receives no new features (fallback, `effort`,
`modelOptions`, tools). Prefer `operate()`, with `format` for structured
output. For single-shot text completions:

```typescript
const response = await Llm.send("Explain REST APIs", {
  model: LLM.MODEL.SONNET,
  system: "You are a technical writer",
});
```

### stream() - Streaming Responses

For real-time output:

```typescript
for await (const chunk of Llm.stream("Tell me a story", {
  model: LLM.MODEL.SOL,
})) {
  switch (chunk.type) {
    case "text":
      process.stdout.write(chunk.content);
      break;
    case "tool_call":
      console.log(`Tool: ${chunk.toolCall.name}`);
      break;
    case "done":
      console.log("Usage:", chunk.usage);
      break;
  }
}
```

## Tool Calling

### Define Tools with Toolkit

```typescript
import Llm, { Toolkit } from "@jaypie/llm";

const toolkit = new Toolkit([
  {
    name: "get_weather",
    description: "Get current weather for a city",
    type: "function",
    parameters: {
      type: "object",
      properties: {
        city: { type: "string", description: "City name" },
      },
      required: ["city"],
    },
    call: async ({ city }) => {
      // Actual implementation
      return { temp: 72, conditions: "sunny" };
    },
  },
]);

const response = await Llm.operate("What's the weather in NYC?", {
  model: LLM.MODEL.SOL,
  tools: toolkit,
});
```

`parameters` is JSON Schema; `z.toJSONSchema(...)` output works directly. Each provider receives a schema it accepts. Gemini ignores or rejects some JSON Schema keywords, so tool and `format` schemas are rewritten into equivalents it follows: `z.literal()`, `z.record()`, `z.tuple()`, `z.intersection()` of objects, discriminated unions, and `.positive()` all work. `.multipleOf()` and boolean literals are passed as description text.

### Built-in Tools

```typescript
import Llm, { tools, JaypieToolkit } from "@jaypie/llm";

// Use individual tools
const response = await Llm.operate("Roll 2d6", {
  model: LLM.MODEL.SOL,
  tools, // Includes: random, roll, time, weather
});

// Or use the pre-configured toolkit
const toolkit = new JaypieToolkit();
```

### Fabric Services as Tools

```typescript
import { fabricTool } from "@jaypie/fabric/llm";

const { tool: greetTool } = fabricTool({ service: greetService });
const toolkit = new Toolkit([greetTool]);
```

### Optional Tool Parameters

A parameter left out of `required` stays optional on every provider. On OpenAI and Meta, a tool with an optional parameter or an open object is sent with `strict: false`. A tool whose objects all list every property in `required` and set `additionalProperties: false` is sent without `strict`, which lets OpenAI apply strict mode.

### Explain Mode (deprecated)

`explain` is deprecated.

Explain mode adds transparency to tool calling by requiring the LLM to state its reasoning when invoking tools.

```typescript
// Enable via Toolkit constructor
const toolkit = new Toolkit([myTool], { explain: true });

// Or via operate options
const response = await Llm.operate("What's the weather?", {
  model: LLM.MODEL.SOL,
  tools: myTools,
  explain: true,
});
```

When enabled:

- Each tool receives a required `__Explanation` parameter in which the model states why it is calling the tool
- The explanation is stripped before the tool executes (tools receive clean arguments)
- Useful for debugging and understanding LLM decision-making

### Tool Messages

Tools may define a `message` — a human-readable status line for the call, either a static string or a function of the parsed arguments:

```typescript
const toolkit = new Toolkit([
  {
    name: "get_weather",
    description: "Get current weather for a city",
    type: "function",
    parameters: { type: "object", properties: { city: { type: "string" } } },
    call: async ({ city }) => ({ temp: 72 }),
    message: ({ city }) => `Checking weather in ${city}`,
  },
]);
```

The resolved message surfaces in three places during `operate()`/`stream()`:

- The Toolkit's `log` option: `new Toolkit(tools, { log: (message, { name, args }) => ... })`
- The `beforeEachTool`, `afterEachTool`, and `onToolError` hooks as `message`
- The `tool_call` progress event as `tool.message` (`operate()` only)

Resolve one directly with `toolkit.resolveMessage({ name, arguments })` — returns the resolved string, or `undefined` when the tool is missing or defines no message; it never throws.

### Read-Only Tools

Tools may declare `readOnly: true` (mirroring MCP's `readOnlyHint`) to state they carry no side effects. `toolkit.filter()` derives a new Toolkit from the annotation, so a verification or critique pass can re-run `operate()` against facts without repeating side effects:

```typescript
const toolkit = new Toolkit([
  { name: "search_docs", readOnly: true /* ... */ },
  { name: "post_message" /* ... */ },
]);

const verification = toolkit.filter({ readOnly: true }); // search_docs only
const effectful = toolkit.filter({ readOnly: false }); // post_message only
const custom = toolkit.filter((tool) => tool.name.startsWith("search_"));
```

- A tool is side-effecting unless annotated, so new tools stay excluded from the read-only set by default
- The derived Toolkit shares the same tool implementations and inherits `explain`/`log`; extending either toolkit leaves the other unchanged
- `readOnly` never reaches the provider payload
- The built-in tools (`random`, `roll`, `time`, `weather`) are annotated read-only
- `fabricService({ readOnly: true })` propagates through `fabricTool` to the tool; `fabricTool({ readOnly })` overrides the service

### Changing Tools Between Turns

The tools offered to the model are formatted before every turn of `operate()` and `stream()`. Tools a running tool adds with `toolkit.extend()` are offered on the next turn. `activeTools` limits what a turn offers:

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

A tool may declare `external: true` (and no `call`) to state its execution is owned by the caller — a browser tab, a device, a queue worker, a human. The definition travels to the provider; when the model calls it, the loop **parks** instead of executing:

```typescript
const toolkit = new Toolkit([
  {
    name: "open_card",
    description: "Open a card in the canvas",
    parameters: { type: "object", properties: { card: { type: "string" } } },
    external: true, // no call — the loop parks when the model calls this
  },
]);

const parked = await Llm.operate("Open the jobs card", { tools: toolkit });
// parked.status === "in_progress"
// parked.pending → [{ name, arguments, xid, ... }] — dispatch these to the client
// parked.exchange → serializable envelope; envelope.pending is the resume payload
```

The parked envelope is always attached (even without `onExchange`) — it **is** the resume payload and survives `JSON.stringify` across any process boundary. Resume by passing it back with one result per outstanding call, correlated on `xid` (the provider tool-call id):

```typescript
const done = await Llm.operate(undefined, {
  resume: {
    exchange: parked.exchange,
    results: [{ xid: parked.pending[0].xid, output: { opened: true } }],
  },
  tools: toolkit, // tools are code; re-supply them each segment
});
```

- Results must cover the pending calls exactly — report a failure as `{ xid, error: "..." }` rather than omitting it; anything else is `BadRequestError`
- The model defaults to the served model from the envelope and the fallback chain is skipped (call ids and history are provider-bound); resuming on a different provider is `BadRequestError`
- `pending.history` includes the parked turn's reasoning (Anthropic thinking, Gemini signatures, OpenAI reasoning items), replayed when the same provider and model resume. Another model resumes without it. Store and return the payload unmodified
- Turn budget carries across the suspension (the wait consumes zero turns); pass a larger `turns` on resume to extend it
- Usage and `historyDelta` on the final settlement span the whole exchange — treat a later settlement of the same exchange as a replacement, not an addition
- `timing.duration` accumulates active loop time only; the parked wait is not counted
- Progress emits `tool_pending` (with `xid`) instead of `tool_call`; the `beforeEachTool`/`afterEachTool` hooks do not fire for external calls; no `done` event fires on a park
- `stream()` parks the same way: a `tool_pending` chunk, then the final `done` chunk; the parked envelope arrives via `onExchange` (or the exchange store) — a stream has no response object
- Fire-and-forget is the degenerate case: dispatch `pending` to the client and never resume
- With `LLM_EXCHANGE_ENABLED`, the parked exchange persists at status `in_progress` with the resume payload under `state.pending`
- `fabricTool({ service, external: true })` emits a call-less external tool from a fabric service definition

**Long-running in-process tools** remain fully supported: `Toolkit.call` awaits the tool's promise directly with no library timeout — a `call` implemented as a round trip is bounded only by the host. Retries apply to model requests only, never tool execution; the turn budget counts model turns, not wall time; the caller's `AbortSignal` does not reach `Toolkit.call`. Prefer `external: true` when the wait must survive the process (e.g., a Lambda cannot hold the invocation open).

## Structured Output

### Natural Schema

```typescript
const result = await Llm.operate(
  "Extract contact info from: John Doe, john@example.com, 555-1234",
  {
    model: LLM.MODEL.SOL,
    format: {
      name: String,
      email: String,
      phone: String,
    },
  },
);
// result.content = { name: "John Doe", email: "john@example.com", phone: "555-1234" }
```

#### Declared arrays always present

A declared `format` is a schema contract. `operate()` guarantees every array field declared in `format` is present in `content` as an array — an empty list surfaces as `[]`, never `undefined` or a dropped key. This holds across providers/models, including those that omit empty array fields, so `content.someArray.length` is always safe without defensive normalization. The backfill recurses into nested objects and arrays of objects.

```typescript
const res = await Llm.operate(message, {
  format: {
    "Merchant Request": String,
    "Merchant Attachments": [String],
    "Recommended Actions": [String],
  },
});
// Even when the model returns no recommendations:
// res.content["Recommended Actions"] === []  (never undefined)
```

#### Format contract enforcement

A `format` request that completes as prose does not reach the caller as a
string. The operate loop first parses the text as JSON, stripping a Markdown
code fence — this runs for every provider. If that fails, adapters that opt in
(`supportsStructuredOutputRetry`: **Fireworks** and **Google**) take a
corrective turn offering only the `structured_output` tool and demanding it be
called. The corrective turn is taken once per run, within the `turns` budget. That turn withholds the caller's own
tools and does not send the schema natively, leaving one unambiguous way to
answer.

### Zod Schema

```typescript
import { z } from "zod";

const PersonSchema = z.object({
  name: z.string(),
  age: z.number(),
  hobbies: z.array(z.string()),
});

const result = await Llm.operate(
  "Parse: Alice is 30 and likes hiking and reading",
  {
    model: LLM.MODEL.SOL,
    format: PersonSchema,
  },
);
```

Anthropic's native structured output accepts at most 16 union-typed parameters per schema, and every `.nullable()` field counts as one. A larger schema is answered through a `structured_output` tool call instead and still returns parsed JSON in `content`.

### Bare JSON Schema

`format` also duck-types a bare JSON Schema object node — `{ type: "object", properties: {...} }` — without needing the OpenAI-style `{ type: "json_schema", ... }` envelope. `required` is honored.

```typescript
const result = await Llm.operate("Analyze this chargeback", {
  model: LLM.MODEL.SOL,
  format: {
    type: "object",
    properties: {
      code: { type: "string", description: "The chargeback reason code" },
      cardBrand: { type: "string", description: "Visa, Mastercard, etc." },
    },
    required: ["code"],
  },
});
```

### Converting between Natural Schema and JSON Schema

```typescript
import {
  jsonSchemaToNaturalSchema,
  naturalSchemaToJsonSchema,
} from "@jaypie/llm";

naturalSchemaToJsonSchema({ name: String, age: Number });
// { type: "object", properties: { name: { type: "string" }, age: { type: "number" } }, required: ["name", "age"] }

jsonSchemaToNaturalSchema({
  type: "object",
  properties: { name: { type: "string" } },
  required: ["name"],
});
// { name: String }
```

`naturalSchemaToJsonSchema` is lossless — Natural Schema is a strict subset of JSON Schema. `jsonSchemaToNaturalSchema` is lossy: JSON Schema constraints, descriptions, defaults, unions, and optionality have no Natural Schema equivalent and are dropped. It never throws; every dropped keyword is logged at `log.debug` with the keyword name and JSON path.

## Questions (Jev Shape)

`Llm.question(state, { questions })` asks typed questions about a body of
text and returns one typed answer each, with probabilities. The request and
response shapes are TypeSafe's, so a question written once is answered the
same way by every provider: TypeSafe's System One models (Jev) answer
natively, and every other provider answers through an emulator that rigs up
one structured `operate()` call. Traditional models fit the question shape;
the question shape does not bend to fit them.

```typescript
import { Llm, LLM } from "@jaypie/llm";

const { answers, emulated } = await Llm.question(ticket, {
  model: [LLM.MODEL.JEV, LLM.MODEL.HAIKU], // native first, emulated if Jev is down
  questions: {
    department: {
      type: "choice",
      instructions: "Which team should handle this?",
      criteria: {
        billing: "Charges, invoices, refunds",
        sales: null, // the option name speaks for itself
        technical: "Bugs, outages",
      },
    },
    is_urgent: { type: "noul", instructions: "Does this convey urgency?" },
    frustration: {
      type: "score",
      instructions: "How frustrated is the customer?",
      criteria: ["Calm", "Frustrated", "Very angry"], // 2 to 10, lowest first
    },
  },
});

answers.department; // { type: "choice", choice: "billing", confidence: 0.98, probabilities: {...} }
answers.is_urgent; // { type: "noul", noul: 0.94 }
answers.frustration; // { type: "score", score: 1.7, confidence: 0.56, legend: {...}, probabilities: {...} }
```

### Question Types

| Type     | Criteria                                                | Answer                                                                                                                                                                |
| -------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `noul`   | optional `{ true, false }` descriptions                 | `{ type, noul }` — probability 0 to 1, no confidence: the number is the degree of belief                                                                              |
| `choice` | `Record<option, description \| null>`, 1 to 255 options | `{ type, choice, confidence, probabilities }` — `choice` is the argmax, `probabilities` keyed by option name                                                          |
| `score`  | ordered `string[]`, 2 to 10 levels lowest first         | `{ type, score, confidence, legend, probabilities }` — `score` is the probability-weighted level index, `legend` and `probabilities` keyed by level index as a string |

`instructions` and every criteria value accept a string, an object, or an
array. `state` accepts the same three and is text only: no files, no images,
no conversation. Question ids are the caller's and never reach the model.
TypeSafe's limits are enforced on every provider at the entry point, so a
question that validates works anywhere in a chain; a violation throws
`BadRequestError` naming the question id.

### Effort

`effort` sets the reasoning level for emulated answers, as a single level or a
[per-model map](#per-model-effort). It resolves per attempt as in `operate()`,
and a fallback entry's own `effort` replaces it. System One models have no
reasoning control and ignore it.

```typescript
await Llm.question(ticket, {
  effort: "low",
  model: [LLM.MODEL.JEV, LLM.MODEL.HAIKU],
  questions,
});
```

### Response

```typescript
{
  answers,          // Record<question id, answer>
  emulated,         // false when a System One model answered natively
  fallbackAttempts, // providers tried (1 = primary only)
  fallbackUsed,
  model,            // the versioned id that served the request
  provider,
  responses,        // raw provider payloads
  usage,            // LlmUsage, same shape operate() reports
}
```

`emulated: true` marks an answer a traditional model produced. Its
`probabilities` are model-reported (normalized in code) and its `confidence`
is a Jaypie statistic over them — normalized peak probability,
`(max(p) - 1/n) / (1 - 1/n)`, exported as `peakConfidence` — not a calibrated
System One output. Threshold on it knowing that.

Chains work exactly as they do for `operate()`: `model` accepts a
preference-ordered array, `fallback` accepts explicit entries or `false`, and
an attempt with somewhere left to go skips the rate-limit wait. A provider
that can neither `question` nor `operate` counts as a failed attempt and the
chain moves on.

## OCR

`Llm.ocr(document, options?)` turns a document into per-page markdown. Two
engines answer natively behind one request and response shape: Mistral OCR
(`MODEL.MISTRAL.OCR`, one synchronous call, the default when no provider or
model is named) and LlamaParse over LlamaCloud (`MODEL.LLAMAPARSE.*`, a job
that is submitted, polled, and fetched; `LLAMA_CLOUD_API_KEY`). Every other
provider answers through emulation, as `Llm.question` does: one structured
`operate()` call per page. A `model` array is therefore a fallback chain
across native engines and chat models alike.

```typescript
import { Llm, LLM } from "@jaypie/llm";

const { emulated, markdown, pages, usage } = await Llm.ocr(
  "./scans/invoice.pdf",
  {
    model: [
      LLM.MODEL.MISTRAL.OCR,
      LLM.MODEL.LLAMAPARSE.COST_EFFECTIVE,
      LLM.MODEL.HAIKU, // emulated: any provider that accepts files
    ],
    pages: "1,3-5", // 1-indexed; [1, 3, 4, 5] also works
    tables: "markdown", // table syntax; tables are always inline
  },
);

pages[0].page; // 1
pages[0].markdown;
pages[0].confidence; // emulated only: the model's self-reported 0..1
emulated; // true when a chat model transcribed the pages
usage.pages; // pages billed
usage.cost; // USD from LLM.PAGE_COST (LlamaParse: from recorded credits; emulated: from COST tokens)
usage.tokens; // emulated only: every operate() call's usage
```

`instructions` and `format` ask for more than transcription; the answer
lands on `content` (an object shaped by `format`, or a string with only
`instructions`):

```typescript
const { content, markdown } = await Llm.ocr("./scans/intake.pdf", {
  format: {
    category: ["deed", "invoice", "medical intake", "other"],
    description: String,
  },
  instructions: "Classify the document and describe it in one sentence.",
});
content.category; // "medical intake"
```

Mistral answers in the same call (`document_annotation_prompt` and a strict
`document_annotation_format`). Past its 8-page annotation limit, and on every
emulated engine, the answer comes from one more text-only `operate()` over the
markdown, priced into `usage`. LlamaParse does not support either option and
fails over to the next engine in the chain. Mistral's own
`document_annotation` surfaces parsed as `annotations`.

Mistral markdown is self-contained. Tables are inlined in place of
`[tbl-0.md](tbl-0.md)` placeholders. Every image is annotated, and its
description becomes the alt text (`![Notary signature of Jane Doe](img-1.jpeg)`)
and lands on `images[].description`, `.type` (`signature`, `seal`, `stamp`,
`photo`, ...), and `.annotation`. Typed blocks are rendered, so a signature
reads `[Signature: Jane Q Doe]` rather than a bare name. Annotation bills at
`LLM.PAGE_COST_ANNOTATED`; replace the schema with
`providerOptions.bbox_annotation_format` or pass `null` to disable it.

Emulation sends each page alone (a PDF is trimmed to one page per call, so
the model never numbers pages), asks for verbatim Markdown with
`[UNCLEAR: best guess]` and `[ELEMENT: description]` markers, transcribes a
page scored under 0.4 once more and keeps the higher score, and runs
`concurrency` pages at a time (default 5); the first failure stops the rest
so the next engine starts clean. Unreadable content fails the attempt so the
chain moves on. A provider with native `ocr` (Mistral) always answers
natively; a provider with neither `ocr` nor `operate` (`typesafe`) fails its
attempt and the chain moves on.

`document` is an `https://` URL (fetched by the vendor), a `data:` URI, an S3
key (when `CDK_ENV_BUCKET` is set), a local path, or the `{ file, bucket?,
data?, pages? }` / `{ image, ... }` objects `operate()` accepts. Set
`images: true` to download extracted images as `data:` URIs onto
`images[]` and `pages[].images`. `providerOptions` spreads last onto the
vendor request: Mistral `OCRRequest` fields (`document_annotation_format`,
`include_blocks`, ...) or LlamaParse `ParseRequestConfiguration` fields
(`version`, `agentic_options.custom_prompt`, `processing_options`,
`output_options`, `disable_cache`, ...). `timeout` (default ten minutes)
bounds a LlamaParse job; expiry throws `LlmTransientError` so a chain can try
the next engine. `retry` and `signal` behave as on `operate()`.

LlamaParse's API version is pinned per tier in `PROVIDER.LLAMACLOUD.VERSION`
(each tier accepts its own dated versions); the response `model` reads
`llamaparse-agentic@2026-09-13` so usage records name the configuration. The
fast tier returns text only, copied into `markdown`. Failed pages arrive with
`success: false` and `error` rather than failing the call.

## Conversation History

Continue conversations across calls:

```typescript
const first = await Llm.operate("My name is Alice", { model: LLM.MODEL.SOL });

const second = await Llm.operate("What's my name?", {
  model: LLM.MODEL.SOL,
  history: first.history,
});
// second.content = "Your name is Alice"
```

## Input with Files and Images

```typescript
const response = await Llm.operate(
  [
    "Analyze these documents",
    { file: "report.pdf", bucket: "my-bucket" },
    { image: "chart.png" },
  ],
  {
    model: LLM.MODEL.SONNET,
  },
);
```

Each item loads from `data` (base64) when present, else S3 (`bucket` or `CDK_ENV_BUCKET`), else the local path. `data: ""` is a 0-byte document and throws `BadRequestError`; it never falls through to S3 or disk. A missing local file also throws `BadRequestError`. Both are terminal: a fallback chain does not retry them.

## Placeholders and Data

Substitute data into prompts:

```typescript
const response = await Llm.operate("Summarize the article about {{topic}}", {
  model: LLM.MODEL.SOL,
  data: { topic: "climate change" },
  placeholders: { input: true },
});
```

## Lifecycle Hooks

Monitor and react to LLM operations:

```typescript
const response = await Llm.operate(input, {
  model: LLM.MODEL.SOL,
  hooks: {
    beforeEachModelRequest: ({ providerRequest }) => {
      console.log("Sending request...");
    },
    afterEachModelResponse: ({ content, usage }) => {
      console.log(`Tokens: ${usage.total}`);
    },
    beforeEachTool: ({ toolName, args, message }) => {
      console.log(message ?? `Calling ${toolName} with ${args}`);
    },
    afterEachTool: ({ result, toolName, message }) => {
      console.log(`${toolName} returned:`, result);
    },
    onToolError: ({ error, toolName, message }) => {
      console.error(`${toolName} failed:`, error);
    },
  },
});
```

The tool hooks receive `message` — the tool's resolved `LlmTool.message`, when the tool defines one (see Tool Messages).

## Progress Events

For progress reporting (UI updates, websockets, queue notifications), prefer `onProgress` over wiring individual hooks. It receives lightweight, serializable events as the loop runs:

```typescript
import { LlmProgressEventType } from "@jaypie/llm";

const response = await Llm.operate(input, {
  model: LLM.MODEL.SOL,
  tools: toolkit,
  onProgress: (event) => {
    // event.type: start, model_request, model_response,
    //             tool_call, tool_result, tool_error, retry, done
    websocket.send(JSON.stringify(event));
  },
});
```

Fields carried by each event (`turn` is 1-indexed):

| Event            | Fields                                                                                                                                                                            |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start`          | `model`, `provider`, `maxTurns`                                                                                                                                                   |
| `model_request`  | `turn`, `model`                                                                                                                                                                   |
| `model_response` | `turn`, `content` (text, if any), `toolCalls` (`[{ name, arguments }]`, if any), `usage` (this turn)                                                                              |
| `tool_call`      | `turn`, `tool: { name, arguments, message }` — fires before the tool runs; `arguments` is the JSON string; `message` is the resolved `LlmTool.message`, when the tool defines one |
| `tool_result`    | `turn`, `tool: { name }` — the result value is deliberately omitted (it can be arbitrarily large); use the `afterEachTool` hook to receive it                                     |
| `tool_error`     | `turn`, `tool: { name }`, `error` (message string)                                                                                                                                |
| `retry`          | `turn`, `error` (message string)                                                                                                                                                  |
| `done`           | `turn` (total turns used), `content` (final text or structured output), `usage` (cumulative)                                                                                      |

Errors thrown by the callback are logged and never interrupt the loop. Hooks remain the right choice when you need the full provider request/response payloads. `stream()` communicates progress through its chunks; `onProgress` applies to `operate()`.

## Exchange Capture

For a durable record of each `operate()` or `stream()` call (replay, labeling pipelines, cost accounting, dataset export), `onExchange` fires once per settlement (success or failure) with a fully serializable envelope:

```typescript
const response = await Llm.operate(input, {
  model: LLM.MODEL.SONNET,
  onExchange: (envelope) => {
    // envelope.request  — raw pre-interpolation input, data, placeholders,
    //                     system, instructions, model, format (JSON Schema),
    //                     tool names, turns, maxTurnsLimit, temperature, effort,
    //                     providerOptions, user
    // envelope.response — content, historyDelta (turns this call added),
    //                     usage (per model call) + usageTotals (keyed
    //                     provider:model), reasoning, status, error, stopReason
    // envelope.resolution — served provider/model, fallbackUsed,
    //                     fallbackAttempts, retries
    // envelope.timing   — startedAt, duration
    // envelope.ids      — provider response id(s) per model turn
    queue.send(JSON.stringify(envelope));
  },
});
```

Callback errors are logged and never interrupt the call. The envelope contains no functions. When exchange capture is active, `operate()` also carries the same envelope on `response.exchange`.

### Streamed Exchanges

`stream()` settles an envelope too, from the stream loop rather than the facade. A generator has no response object, so the callback and the store are the whole surface — there is no `response.exchange`.

- Settles once the stream terminates: normally, on error, or when the consumer stops reading. An abandoned generator still records what it consumed, with `status: "incomplete"`.
- `historyDelta` carries the streamed assistant text alongside the turn's tool calls and results. The text is recorded for the envelope only; the history resent to the provider is unchanged.
- `resolution` reports `fallbackUsed: false` and `fallbackAttempts: 1` — `stream()` has no fallback chain.
- `stopReason` is unset and `ids` are absent; the streamed transport does not surface them.

### Default Persistence

Set `LLM_EXCHANGE_ENABLED` (truthy, except `false`/`0`) and every `operate()` and `stream()` call persists as an `exchange` entity via `storeExchange` from `@jaypie/dynamodb` (optional peer dependency, resolved lazily and bundler-safe; silent no-op when absent). Requires `initClient()` to have run — warns, never throws, when uninitialized. Consumers with custom needs use the raw `onExchange` hook instead. See `skill("vocabulary")` for the exchange model and `skill("dynamodb")` for `storeExchange`.

### Registering the Store

The lazy resolution loads `@jaypie/dynamodb` from `node_modules`. When the host's copy is bundler-managed instead — a Next.js server bundle, for example — that is a _second_ instance: the host initialized its copy, the loaded one is uninitialized, and every exchange is dropped with `[storeExchange] DynamoDB client is not initialized`. Register the instance at bootstrap to name which copy to use:

```typescript
import * as dynamodb from "@jaypie/dynamodb";
import { Llm } from "@jaypie/llm";

dynamodb.initClient();
Llm.useExchangeStore(dynamodb);
```

- Accepts the module namespace, a bare `storeExchange` function, or `null` to clear the registration.
- A value with no `storeExchange` throws `ConfigurationError` — a misregistration fails at bootstrap rather than silently.
- Resolution order is registered → lazy import, so nothing changes for hosts that load the peer from `node_modules`.
- Also exported standalone as `useExchangeStore` from `@jaypie/llm`.

## Cancellation

`operate()` and `stream()` accept a caller-owned `signal`. Aborting it cancels the in-flight provider request instead of paying for tokens nobody will read:

```typescript
const controller = new AbortController();
request.on("close", () => controller.abort("client disconnected"));

for await (const chunk of Llm.stream(input, {
  model: LLM.MODEL.SONNET,
  signal: controller.signal,
})) {
  response.write(chunk.content);
}
```

- A caller abort is terminal and is never retried. `operate()` rejects with `LlmAbortError` (`category: "aborted"`, status 499); `stream()` yields an error chunk with the same status, then its final `done` chunk.
- An already-aborted signal fails before the first request goes out.
- Every provider forwards the signal to its request, Google included.
- Abandoning a `stream()` generator (`break`, `return`, or a thrown error in the consumer) aborts the upstream request on teardown, with or without a `signal`.
- The exchange envelope still settles on an abort, carrying the partial usage and history with `status: "incomplete"`.

## Fallback Providers

Configure a chain of fallback providers. Any error (rate limit, 5xx, network flake, bad request) moves to the next entry at once, with no retry or wait. When every entry has failed, the primary runs once more with its full retry policy; if that fails, the call throws. A caller abort (`LlmAbortError`) and a caller `BadRequestError` (empty file `data`, a missing local file, an invalid resume) never fall over; a provider 400 still does.

A response the provider cut short (`status: "incomplete"` with `error.reason: "incomplete"`: an output token ceiling or a content filter) also moves to the next entry. When no entry finishes, the latest incomplete response is returned rather than an error, and a primary that cut off does not linger (the same model would cut off the same way). Loop stops (`max_turns`, `tool_errors`) never fall over:

```typescript
// Instance-level configuration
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

### Incomplete Responses

`incomplete` decides what reaches the caller once the chain is spent. `"return"` (the default) returns the partial with `status: "incomplete"`; `"throw"` raises `LlmIncompleteError` (status 502) carrying the settled response on `.response`. Either way a chain moves past an incomplete first. Jaypie 2 will default to `"throw"`.

```typescript
import { LlmIncompleteError, LlmStopReason } from "@jaypie/llm";

try {
  const response = await Llm.operate(input, {
    format: Extraction,
    incomplete: "throw",
    model: [LLM.MODEL.GEMINI_FLASH, LLM.MODEL.SOL],
  });
} catch (error) {
  if (error instanceof LlmIncompleteError) {
    error.response.stopReason; // LlmStopReason.MaxTokens
  }
}
```

An incomplete `content` is the raw partial text, a string even when `format` was requested: a truncated answer is not the object the format promises. Check `status` (or use `incomplete: "throw"`) before reading `content` as the formatted object.

A `format` request answered with **no content** (zero output tokens, an empty candidate, a blocked prompt) settles incomplete with `error.detail` `Model returned no content: <stop reason>`, logged at `warn`, and `stopReason: "other"`. An adapter that supports the corrective turn tries it once first. A chain moves past an empty response like any cut-off, and an earlier partial is kept over a later empty one. When nothing but empty responses come back, `operate` throws `LlmIncompleteError` whatever `incomplete` says: there is no partial to return (issue #608).

### Model Options in a Chain

`modelOptions` sets provider-specific request fields per model. Every attempt (primary, each fallback, and the linger pass) resolves the map against its own model, so options shaped for one provider (OpenAI `reasoning`, Gemini `thinkingConfig`) reach every model they fit and no other. Keys match the way [effort maps](#per-model-effort) do: exact model id, `MODEL` catalog key, provider (or alias such as `gemini`), `default`.

Every matching key merges, least to most specific: `default` → provider → catalog key → exact id. Objects merge deeply; arrays and scalars replace. First-class fields (`effort`, `temperature`, `format`) still win.

```typescript
await llm.operate(input, {
  model: LLM.MODEL.SOL,
  fallback: [
    { provider: "google", model: LLM.MODEL.GEMINI_FLASH },
    { provider: "openai", model: "gpt-6-mini" },
  ],
  effort: { gemini_flash: "low", default: "medium" },
  modelOptions: {
    openai: { reasoning: { summary: "detailed" } },
    gemini_flash: { thinkingConfig: { includeThoughts: true } },
  },
});
// gpt-6.2-sol, gpt-6-mini: reasoning { summary: "detailed", effort: "medium" }
// gemini-3.8-flash: thinkingConfig { includeThoughts: true, thinkingLevel: "LOW" }
```

The exchange records the merged options each attempt sent (`LlmExchangeRequest.providerOptions`). `resolveModelOptions` returns them for one model, with the keys that matched in merge order:

```typescript
import { resolveModelOptions } from "@jaypie/llm";

resolveModelOptions({ model: LLM.MODEL.SOL, modelOptions });
// → { keys: ["openai"], model: "gpt-6.2-sol", provider: "openai",
//     options: { reasoning: { summary: "detailed" } } }
```

`providerOptions` is deprecated and removed in 2.0. Until then, per-call `providerOptions` reach the primary only (including its linger pass) and a fallback receives only the `providerOptions` on its own entry. When `modelOptions` is set, `providerOptions` (call and chain entry) is ignored.

### Attempt Timeout

`timeout` sets a per-attempt deadline in milliseconds. Without it, a provider that accepts the connection but never answers holds the chain until the runtime gives up (undici waits 300 s for response headers). A stalled attempt is aborted and throws `LlmTimeoutError` (a `LlmTransientError`, status 504, with `timeoutMs`):

```typescript
const response = await llm.operate(input, {
  fallback: [
    { provider: "openai", model: LLM.MODEL.SOL },
    { provider: "anthropic", model: LLM.MODEL.OPUS, timeout: 180_000 },
  ],
  timeout: 60_000,
});
```

- Down a chain, a timeout moves to the next entry at once. On a single model or the linger pass it retries on the transient budget, each retry with the same deadline.
- A timeout is never an `LlmAbortError`: the caller's `signal` still owns cancellation.
- An entry's own `timeout` replaces the call's for that entry; `false` disables it.
- `stream()` treats `timeout` as an idle timeout: it restarts with every chunk and pauses while the consumer holds one. A stall after partial output yields an error chunk.
- `operate()` on Anthropic, Google, Mistral, OpenAI, xAI, and Meta streams its transport internally, so `timeout` is an idle timeout there too: it restarts with every event the provider sends, catching a stall without cutting off a long generation that is still producing. On Bedrock, Fireworks, and OpenRouter `operate()` sends non-streaming requests and `timeout` bounds the whole attempt.
- No default applies; unset means no deadline. On the non-streaming providers, size it above the slowest legitimate response (long reasoning runs take minutes).
- `Llm.ocr` keeps `timeout` as the LlamaParse job deadline.
- A timeout that hands off to the next model logs at `debug` (`API call timed out after 60000ms; not retrying`, then `Provider openai failed; failing over`). Only the failure that reaches the caller logs at `warn`. The report tally counts it under `failures` and `fallbacks`.

### Fallback Response Metadata

```typescript
response.provider; // Which provider handled the request
response.fallbackUsed; // true if a fallback was used
response.fallbackAttempts; // Attempts made (1 = primary only; chain length + 2 when the linger pass served it)
```

## Instance Usage

For repeated calls with same configuration:

```typescript
const llm = new Llm("anthropic", {
  model: LLM.MODEL.SONNET,
  system: "You are a code reviewer",
});

const review1 = await llm.operate(code1);
const review2 = await llm.operate(code2);
```

The first constructor argument may be a provider name **or** a model name. When a model name is passed, the provider is auto-detected and the model is retained:

```typescript
import Llm, { LLM } from "@jaypie/llm";

const llm = new Llm("claude-sonnet-4-6"); // -> anthropic, retained verbatim
const flash = new Llm(LLM.MODEL.GEMINI_FLASH); // -> google, whatever the alias names
```

## Environment Variables

```bash
ANTHROPIC_API_KEY   # Required for Anthropic
FIREWORKS_API_KEY   # Required for Fireworks
GOOGLE_API_KEY      # Required for Google (Gemini models)
MISTRAL_API_KEY     # Required for Mistral
OPENAI_API_KEY      # Required for OpenAI
OPENROUTER_API_KEY  # Required for OpenRouter
XAI_API_KEY         # Required for xAI (Grok)
META_API_KEY        # Required for Meta (Muse Ember, Spark, Wonder); MODEL_API_KEY is read as a fallback
TYPESAFE_API_KEY    # Required for TypeSafe (Jev); emulated questions use the answering provider's key
LLAMA_CLOUD_API_KEY # Required for LlamaParse (Llm.ocr); Mistral OCR uses MISTRAL_API_KEY
```

Keys are resolved via `getEnvSecret()` which supports AWS Secrets Manager.
Google also accepts the deprecated `GEMINI_API_KEY` as a fallback (a `log.warn`
fires); prefer `GOOGLE_API_KEY`.

## Report Totals

Inside a Jaypie handler (`expressHandler`, `lambdaHandler`, and stream variants), `operate()` and `stream()` tally totals onto the logger's report session via `log.tally()` (requires `@jaypie/llm` >= 1.3.9 and `@jaypie/logger` >= 1.2.21). The report emitted at teardown includes an `llm` key with no code changes:

```json
{
  "llm": {
    "failures": { "openai:gpt-5.5": { "timeout": 1 } },
    "fallbacks": 1,
    "operates": 2,
    "toolCalls": 3,
    "tools": { "get_weather": 2, "roll": 1 },
    "turns": 5,
    "usage": {
      "anthropic:claude-sonnet-4-6": {
        "input": 1840,
        "output": 912,
        "reasoning": 0,
        "total": 2752
      }
    }
  }
}
```

- `operates` counts loop executions; repeated calls sum every number
- `usage` is keyed `provider:model` — fallback providers appear as separate keys
- `tools` appears only when tools were called
- `failures` counts failed provider attempts by `provider:model` and kind (`timeout`, `rate_limit`, `retryable`, `quota`, `unrecoverable`, `unknown`), from `operate()`, `ocr()`, and `question()`
- `fallbacks` counts hand-offs to another model, including the final retry of the primary once a chain is spent
- Outside a handler session the tally is skipped entirely (guarded on `log.sessionActive`), so a CLI or script calling `operate()` directly emits nothing

## LLM Observability (Datadog)

Set `DD_LLMOBS_ENABLED` (any truthy value except `false`/`0`) and `operate()`/`stream()` emit Datadog [LLM Observability](https://docs.datadoghq.com/llm_observability/) spans with **no code changes**:

- Enclosing span per call (`agent` when tools are configured, else `llm`)
- Child `llm` span per model request — annotated with input, output, token metrics
- Child `tool` span per tool execution — annotated with args + result

```bash
DD_LLMOBS_ENABLED=true   # opt in; unset = fully no-op
DD_LLMOBS_ML_APP=my-app  # ML app name (dd-trace standard)
```

Behavior:

- **Opt-in and lazy** — `dd-trace` is resolved at runtime via a computed module specifier, so it is **bundler-safe** (esbuild will not bundle it) and **not** a dependency. Absence is a silent no-op; instrumentation failures never break the LLM call.
- **Parenting is AsyncLocalStorage-based** — spans attach to whatever LLMObs span is active when created. Wrapping a call in a consumer span (e.g. `llmobs.trace({ kind: "workflow" }, () => Llm.operate(...))`) nests ours under it. The Datadog Lambda layer provides APM spans automatically, but not an enclosing _LLMObs_ span around an arbitrary handler.
- **`operate()`** spans form a full tree (model + tool nest under the enclosing span).
- **`stream()`** spans attach to any active enclosing span, but within a single stream the `llm` and `tool` spans are **siblings** — the streamed model span is held open across `yield` boundaries, so it is not the active span when tools run.

For esbuild-bundled Lambda handlers that also want dd-trace auto-instrumentation, wire the `dd-trace/esbuild` plugin with `keepNames: true`; the spans above do not require it.

### Availability

Span emission ships in the **`@jaypie/llm` 1.2.x line** (current `latest`). Note that the `1.3.0` build published to npm predates this feature and contains **no** LLM Obs code — a `^1.2` range resolves to `1.3.0` and silently loses emission. Until a release **above** `1.3.0` ships with the feature, pin to a `latest` 1.2.x that includes it (grep the installed dist for `llmobs` to confirm).

### Flushing on Lambda

On Lambda the runtime freezes the instant the handler resolves, so buffered LLM Obs spans are dropped unless flushed first. Jaypie handler wrappers flush automatically in teardown — no per-handler code:

- `@jaypie/lambda` — `lambdaHandler`, `lambdaStreamHandler`
- `@jaypie/express` — `createLambdaHandler`, `createLambdaStreamHandler`

Outside those wrappers, flush manually before returning with the bundler-safe `flushLlmObs()` from `@jaypie/datadog`; reach the runtime SDK singleton for manual spans/annotations/`submitEvaluation` via `getLlmObs()`.

```typescript
import { flushLlmObs, getLlmObs } from "@jaypie/datadog";

getLlmObs()?.trace({ kind: "workflow", name: "my-job" }, async () => {
  await Llm.operate(input);
});
flushLlmObs(); // no-op unless DD_LLMOBS_ENABLED; never throws
```

## Error Handling

The package auto-retries rate limits and transient errors:

```typescript
try {
  const response = await Llm.operate(input, { model: LLM.MODEL.SOL });
  if (response.status !== "completed") {
    console.log("Incomplete:", response.error);
  }
} catch (error) {
  // Unrecoverable errors (auth, validation) throw
}
```

Rate limits and transient errors draw on **separate budgets**, so throttling
never spends the retries reserved for a flaky connection. A 429 waits the
provider's suggested delay (60s today) up to twice, capped at 90s per wait;
a transient error follows the usual exponential backoff. Quota errors are
never retried — waiting does not refill an exhausted plan.

```typescript
await Llm.operate(input, { retry: { rateLimit: false } }); // throw at once
await Llm.operate(input, {
  retry: { rateLimit: { maxDelayMs: 30_000, maxRetries: 1 } },
});
```

A configured fallback chain wins over waiting. Every entry, the last included,
fails fast on any error (`retry: { rateLimit: false, transient: false }`) so the
next model takes over at once. When the whole chain fails, the primary runs one
more time with the full policy (the caller's `retry` applies here) and its error
is final. `transient: false` also works on a single call. Waits are
interruptible by the caller's `signal`.

### Loop Stops

The loop settles `status: "incomplete"` with an error of its own when a policy
budget runs out. Those errors carry `error.reason` (`LlmResponseErrorReason`)
because status alone cannot identify them: an exhausted turn budget is a 429,
exactly like a provider rate limit.

| `reason`      | Status | Meaning                                                                                                                                                                                                                                                                                                                       |
| ------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `max_turns`   | 429    | The model asked for another tool call after `turns` ran out. Nothing failed; the run did not converge.                                                                                                                                                                                                                        |
| `tool_errors` | 502    | Tool execution failed six times in a row and the loop stopped.                                                                                                                                                                                                                                                                |
| `incomplete`  | 502    | The provider cut the model off before it finished (an output token ceiling, a content filter). `content` holds the partial text; `error.detail` names the provider's reason and `stopReason` normalizes it. A fallback chain moves past it. With `format`, empty content settles here too and throws once the chain is spent. |

```typescript
import { LlmResponseErrorReason } from "@jaypie/llm";

const response = await Llm.operate(input, { tools: toolkit, turns: 12 });
if (response.error?.reason === LlmResponseErrorReason.MaxTurns) {
  // Retry with a larger budget rather than reporting a capability failure
}
```

### Turn Budget

`operate()` and `stream()` allow 24 turns by default. `turns` sets the number,
up to a cap of 72; a larger number is reduced to the cap with a warning.
`maxTurnsLimit` raises the cap for long agentic tasks:

```typescript
const response = await Llm.operate(input, {
  maxTurnsLimit: 100, // Cap on turns (default 72)
  tools: toolkit,
  turns: 100, // Turns allowed (default 24)
});
```

`maxTurnsLimit` grants no turns by itself: without `turns`, the default remains
24. Pass both again when resuming a parked exchange.

## Testing Pattern

```typescript
import { describe, expect, it, vi } from "vitest";
import Llm, { Toolkit } from "@jaypie/llm";

describe("LLM Integration", () => {
  it("calls tool and returns response", async () => {
    const mockTool = {
      name: "calculate",
      description: "Perform calculation",
      type: "function",
      parameters: { type: "object", properties: { expr: { type: "string" } } },
      call: vi.fn().mockResolvedValue("42"),
    };

    const toolkit = new Toolkit([mockTool]);
    const response = await Llm.operate("Calculate 6*7", {
      model: LLM.MODEL.SOL,
      tools: toolkit,
    });

    expect(mockTool.call).toHaveBeenCalled();
    expect(response.status).toBe("completed");
  });
});
```

## Best Practices

1. **Use operate() over send()** - More flexible, handles tools and structure
2. **Set turns appropriately** - Default is 24, capped at 72; raise the cap with `maxTurnsLimit` for long agentic tasks
3. **Provide clear tool descriptions** - LLMs use these to decide which tool to call
4. **Use structured output** - More reliable than parsing free text
5. **Track usage** - Monitor `response.usage` for cost management
6. **Handle incomplete status** - Check `response.status` for tool errors or limits. A tool that throws sends `{"error": message}` to the model as its result, and the loop continues until consecutive errors reach the limit
7. **Configure fallbacks** - Set up fallback providers for resilience against outages

## Common Options

```typescript
interface LlmOperateOptions {
  cache?: boolean | 0 | "5m" | "1h"; // Prompt caching (default on at 1h; false/0 disables)
  data?: Record<string, any>; // Placeholder substitution data
  effort?: LlmEffort | LlmEffortMap; // Reasoning effort (lowest|low|medium|high|highest), or a per-model map
  fallback?: LlmFallbackConfig[] | false; // Fallback provider chain
  format?: NaturalSchema | JsonObject | ZodType; // Structured output schema (natural syntax preferred)
  history?: LlmHistory; // Previous conversation
  hooks?: LlmHooks; // Lifecycle callbacks
  instructions?: string; // Additional instructions
  maxTurnsLimit?: number; // Cap on turns (default 72)
  model?: string; // Model override
  modelOptions?: LlmModelOptions; // Provider-specific request fields per model, every attempt
  providerOptions?: JsonObject; // Deprecated: primary only; ignored when modelOptions is set
  system?: string; // System prompt
  temperature?: number; // Sampling temperature (0-2)
  tools?: LlmTool[] | Toolkit; // Available tools
  turns?: boolean | number; // Max conversation turns (default 24)
  user?: string; // User ID for logging
}

interface LlmFallbackConfig {
  provider: string; // Provider name (e.g., "openai", "anthropic", "google")
  model?: string; // Model to use (optional, uses provider default)
  apiKey?: string; // API key (optional, uses environment variable)
  effort?: LlmEffort; // Effort for this entry only, replacing the call's effort
  providerOptions?: JsonObject; // Deprecated: this entry only; ignored when modelOptions is set
  timeout?: number | false; // Per-attempt deadline for this entry only
}
```

## Reasoning Effort

`effort` is a provider-neutral reasoning control — a five-point relative scale
(`lowest | low | medium | high | highest`, exported as `LLM.EFFORT`) where only
the anchored `medium` borrows a provider word. Each adapter translates it to the
provider's native knob, spreading the scale across that provider's available
range, so one value works across providers and fallback chains. Omitting
`effort` leaves the provider default untouched — it is **safe to set regardless
of which model handles the call**.

```typescript
import Llm, { LLM } from "@jaypie/llm";

await Llm.operate("Solve this step by step", {
  model: LLM.MODEL.SOL,
  effort: "high", // or LLM.EFFORT.HIGH
});
```

Per-provider translation (`medium`/`high` stay aligned across providers; ends
collapse where a provider has fewer rungs):

| `effort`  | OpenAI `reasoning.effort` | Anthropic `output_config.effort` | Gemini 3/4 `thinkingLevel` | Gemini 2.5 `thinkingBudget` | Grok `reasoning_effort` | Meta `reasoning.effort` | OpenRouter `reasoning.effort` | Fireworks `reasoning_effort` | Mistral `reasoning_effort` |
| --------- | ------------------------- | -------------------------------- | -------------------------- | --------------------------- | ----------------------- | ----------------------- | ----------------------------- | ---------------------------- | -------------------------- |
| `lowest`  | minimal                   | low                              | MINIMAL                    | 512                         | low                     | minimal                 | minimal                       | low                          | none                       |
| `low`     | low                       | low                              | LOW                        | 4096                        | low                     | low                     | low                           | low                          | high                       |
| `medium`  | medium                    | medium                           | MEDIUM                     | 8192                        | medium                  | medium                  | medium                        | medium                       | high                       |
| `high`    | high                      | high                             | HIGH                       | 16384                       | high                    | high                    | high                          | high                         | high                       |
| `highest` | max (gpt-6+)              | max                              | XHIGH (Neon/Hydrogen/Helium) | 24576                     | xhigh (grok-4.6+)       | max                     | max                           | high                         | high                       |

`highest` always reaches the model's own top rung. Where a model's ladder
ends lower (Gemini 4 Carbon and 3.x at `HIGH`, Grok before 4.6 at `high`),
`highest` clamps there and logs at `log.debug`.

When a neutral level has no distinct native rung and collapses onto a neighbor
it is "papered over." Papering that follows from the provider's native scale
alone (Fireworks `highest`; Grok and Anthropic `lowest`; Mistral's none/high
binary) is the only possible outcome for that provider and is not logged. Papering that depends on the specific model, such as OpenAI clamping
`highest` on a model predating `xhigh`, logs at `log.debug`. OpenAI's extremes
are also version-gated: `xhigh` (`highest`) applies
only to gpt-5.2+ and `minimal` (`lowest`) only to gpt-5.4 through gpt-5 (its
history is non-monotonic and gpt-6 drops it again); older gpt-5 / o-series
clamp the end to `high`/`low`. From gpt-6 onward `highest` reaches `max`, the
rung above `xhigh`, and `lowest` clamps to `low`.

Gating (effort is silently ignored where reasoning is unavailable, never
erroring):

- **OpenAI** — only reasoning models (`gpt-5+`, `o`-series); merges with the
  auto `reasoning.summary`. `xhigh` requires gpt-5.2+, `minimal` requires
  gpt-5.4 through gpt-5, and gpt-6+ takes `max` for `highest` (else clamped).
- **Anthropic** — only Claude 4.5+ / 5 models (`output_config.effort`); merges
  alongside a structured-output `format` config.
- **Google** — `thinkingLevel` for Gemini 3.x, 4, and Helium, `thinkingBudget`
  for Gemini 2.5; other models get nothing. The `gemini-4-*` ids,
  3.8 Flash, and 3.1 Pro reject `MINIMAL`, so `lowest` collapses onto `LOW`
  there; Helium accepts it.
  `highest` sends `XHIGH` on Neon, Hydrogen, and Helium, `HIGH` elsewhere.
- **xAI** — grok-4.3 onward and any `*-reasoning` id; bare grok-4 and
  `*-non-reasoning` are skipped. `highest` sends `xhigh` from grok-4.6.
- **Meta** — every `muse-ember`, `muse-spark`, and `muse-wonder` id; merges with
  the auto `reasoning.summary`. `max` is limited to the Standard-tier
  `muse-spark-1.3`, Muse Ember, and Muse Wonder, so `highest` on the
  contributor id or an older Spark release
  clamps to `xhigh` (logged at debug).
  Muse always reasons: `none` is rejected by the API and never emitted.
- **OpenRouter** — always forwarded; `highest` sends `max` and OpenRouter maps
  to the routed model's nearest supported level.
- **Fireworks** — always forwarded (`reasoning_effort`); the API accepts it on
  every model and no-ops where unsupported. Structured output combined with
  tools uses a tool emulation (the API rejects the pair); the operate loop
  enforces the format contract with a corrective retry turn when a model
  answers in prose.
- **Mistral** — only models that reason accept the field, and they accept only
  `none` and `high`, so the neutral scale collapses to a binary: `lowest` maps
  to `none`, everything else to `high`. Mistral Large 3 (`mistral-large-2512`)
  rejects the field outright and is skipped, while Large 4
  (`MODEL.MISTRAL.LARGE`) accepts it and reasons by default when `effort` is
  unset; a model that rejects it at runtime is cached and the
  request transparently retried without it. Structured output combines with
  tools natively — no emulation.

### Models that cannot combine `format` with tools

`LLM.FORMAT_WITH_TOOLS_UNSUPPORTED` lists, by literal id, the models known not
to settle when one call carries both `format` and `tools` (currently
`mistral-large-4`, `mistral-large-4-0`, and `mistral-medium-3-5`, which are
`MODEL.MISTRAL.LARGE` and `MODEL.MISTRAL.MEDIUM`). They restate
the answer or re-call the tool, and a request can run for minutes. Either
option alone works.

- `operate()` and `stream()` log a warning and run the call anyway when such a
  model is the only one.
- In a fallback chain (a `model` array or `fallback`), the attempt throws
  `LlmUnrecoverableError` before any request goes out and the next model takes
  over. If every model fails, the primary still runs once more as usual.

Jaypie 2.0 splits `operate` into `ask` (structured) and `loop` (tools).

- **Bedrock** — not yet wired; `effort` is ignored.

### Per-model effort

Reasoning cost differs sharply between providers at the same level, so a
fallback chain can set `effort` per model with a map. Each attempt (primary,
every fallback, and the linger pass) resolves its own level, first match wins:

1. **Exact model id** (`"gpt-6.1-sol"`)
2. **`MODEL` catalog key** whose value is exactly the serving model (`"sol"`
   for `MODEL.SOL`, `"gemini_flash"`, `"fireworks.glm"`); case-insensitive,
   any separator. Keys never match by name fragment: `"flash"` matches nothing.
3. **Provider** (`"openai"`, `"anthropic"`, `"google"`, `"xai"`,
   `"openrouter"`, ...) or an alias (`"gemini"` → `google`)
4. **`default`**
5. No match leaves the provider default untouched

```typescript
await llm.operate(input, {
  model: "gemini-3-flash",
  fallback: [
    { provider: "openai", model: "gpt-6.1-sol" },
    { provider: "anthropic", model: "claude-opus-5-6", effort: "highest" },
  ],
  effort: { gemini: "low", "gpt-6.1-sol": "medium", default: "high" },
});
```

A single `LlmEffort` keeps its meaning everywhere. A fallback entry's own
`effort` replaces the call's value (single or map) for that entry. The exchange
records the level each attempt resolved (`LlmExchangeRequest.effort`).

### `resolveEffort`

`resolveEffort` returns the level a model resolves to and the request fragment
its adapter would send (`native`), or no `native` when the model has no
reasoning control:

```typescript
import { resolveEffort } from "@jaypie/llm";

resolveEffort({ model: "gemini-3-flash", effort: "low" });
// → { level: "low", model: "gemini-3-flash", provider: "google", papered: false,
//     native: { thinkingConfig: { thinkingLevel: "LOW" } } }

resolveEffort({ model: "claude-opus-5-6", effort: { anthropic: "high" } });
// → { level: "high", ..., native: { output_config: { effort: "high" } } }
```

Accepts an optional `provider` when the model id alone does not route (e.g. an
OpenRouter path). Comparing `native` across levels shows which are distinct on
a model: `lowest` and `low` on Claude both send `{ effort: "low" }`, so one of
the two is redundant in an effort sweep.

First-class `effort` takes precedence over a raw `reasoning` in
`modelOptions` (same convention as `temperature`). For control the neutral
scale does not express (an exact token budget, OpenAI `none`), use
`modelOptions` directly.

## Prompt Caching

The stable request prefix (system prompt + tool list) is cached **by default**,
so repeating the same system prompt across calls and across every turn of a
tool-calling loop is billed at the provider's cache-read rate (~0.1x input)
after the first write. Control with the scalar `cache` option:

```typescript
await Llm.operate(input, { system: SYSTEM }); // cached @ 1h
await Llm.operate(input, { system: SYSTEM, cache: "5m" }); // cached @ 5m
await Llm.operate(input, { system: SYSTEM, cache: false }); // opt out
```

`true`/omitted = enabled at `"1h"`; `false`/`0` = disabled; `"5m"`/`"1h"` =
that TTL. A one-hour write costs more than a five-minute one (2x input vs
1.25x on Anthropic) but reads cost the same, so it pays for itself after about
three reads and survives the gaps between turns.

Per provider: Anthropic `cache_control` on system + last tool; Bedrock
`cachePoint` blocks (model-gated, auto-denylisted and retried without on a 400;
`ttl` sent on Claude 4.5+ routes, Nova and older Claude cache for 5m); OpenAI/xAI/Meta automatic caching + a stable `prompt_cache_key`; OpenRouter
`cache_control` on the system message (forwarded to Anthropic/Gemini backends);
Google implicit caching only (Gemini 2.5+; `cachedContentTokenCount` surfaces as `cacheRead`). TTL applies to Anthropic, OpenRouter, and Bedrock Claude 4.5+;
others use provider defaults. Sub-threshold prefixes silently no-op. Cache
tokens surface as `cacheRead`/`cacheWrite` on usage (with `cacheWriteTtl`
splitting writes by TTL on Anthropic and Bedrock), in the exchange envelope
`usageTotals`, and in the report tally.

## Model Options and Output Limits

`modelOptions` passes provider-specific request fields straight through to
the underlying API: Anthropic merges them into the Messages request body;
Google merges them into the generation config.

### Default Output Token Limits

Anthropic, Google, and Mistral requests resolve a default output-token limit
from the model's documented maximum output, so long generations do not
silently truncate:

- **Streamed transport** (`stream()`, and `operate()` on Anthropic, Google,
  Mistral, OpenAI, xAI, and Meta): the model maximum — e.g., 128,000 for
  current Claude models (64,000 for Haiku 4.5), 65,536 for Gemini 2.5/3.x/4
- **Non-streaming**: an adapter request built without the streamed
  transport is capped at 16,384 (larger non-streaming responses risk HTTP
  timeouts). The deprecated `send()` on Anthropic sends 16,384 as well

`operate()` consumes the provider stream internally and still returns one
settled response (same `content`, tool calls, history, stop reason, and
usage), so streaming there is a transport detail with no caller-facing change.
Bedrock, Fireworks, and OpenRouter keep non-streaming `operate()` requests.

Override per model with `modelOptions`:

```typescript
await Llm.operate(input, {
  model: LLM.MODEL.SONNET,
  fallback: [{ provider: "google", model: LLM.MODEL.GEMINI_PRO }],
  modelOptions: {
    anthropic: { max_tokens: 32000 }, // Anthropic: max_tokens
    google: { maxOutputTokens: 32000 }, // Google: maxOutputTokens
  },
});
```

OpenAI, xAI, and Meta leave the limit unset (their defaults do not truncate early).
A chain that mixes them with Anthropic, Google, or Mistral therefore mixes
output budgets: a Gemini primary resolves to its 65,536 model maximum while an
OpenAI fallback sends no ceiling, so swapping the primary moves the effective
budget with nothing at the call site changing. Reasoning tokens count against
the ceiling. Set `maxOutputTokens` (Google) or `max_tokens` (Anthropic,
Mistral) in `modelOptions` to pin it per model.
Mistral is capped at 32,768 on every transport despite publishing no low
ceiling: a Mistral model can degenerate into restating its answer when
`format` and tools are combined, and an uncapped completion turns that into a
multi-minute request. Override with `modelOptions: { mistral: { max_tokens } }`.
OpenRouter varies by routed model; pass `max_tokens` via `modelOptions`
when needed. A truncated response settles `status: "incomplete"` with
`stopReason: "max_tokens"` and moves a fallback chain to its next entry;
raise the limit through `modelOptions`.

## See Also

- **`skill("streaming")`** - Streaming LLM responses to Lambda and Express with `createLambdaStream`
- **`skill("tools")`** - Writing LLM tools with Toolkit and Fabric services
