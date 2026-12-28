/* eslint-disable no-console */
//
// Smoke-test matrix: runs each model in `models.ts` through every capability
// (plain, tools, reasoning, structured, both, pdf, image) and prints a grid of
// outcomes. Non-zero exit when a cell mismatches its expected outcome, or
// when a collective provider block (see COLLECTIVES) loses a row or column
// majority.
//
// Usage:
//   npm run test:matrix -w packages/llm
//   LOG_LEVEL=warn npm run test:matrix -w packages/llm   # quiet trace/debug
//   APP_MODELS=claude-sonnet-5,gpt-5.6-sol npm run test:matrix -w packages/llm
//   APP_GROUP=anthropic npm run test:matrix -w packages/llm
//   APP_CAPABILITIES=plain,tools npm run test:matrix -w packages/llm
//   APP_FORCE=1 APP_MODELS=mistral-medium-3-5 APP_CAPABILITIES=both npm run test:matrix -w packages/llm
//
// Env:
//   APP_MODELS       comma-separated id override for the model list
//   APP_GROUP        comma-separated provider names to shard by (e.g. google,xai)
//   APP_CAPABILITIES comma-separated subset of capabilities to run
//   APP_FORCE        run cells expected to "skip" and report what they do
//   APP_RPS          requests/second ceiling, overriding test/rateLimit.ts
//   APP_RETRIES      extra attempts for a cell that misses its expectation (2)
//   APP_TIMEOUT      seconds a single cell may run before it is abandoned (180)
//   APP_USER         user tag forwarded to provider calls
//   LOG_LEVEL        set to "warn" or higher to silence Jaypie trace/debug
//
// This script makes real API calls. It needs the relevant *_API_KEY env vars
// for whichever providers your model list touches (ANTHROPIC_API_KEY,
// OPENAI_API_KEY, GOOGLE_API_KEY, OPENROUTER_API_KEY, XAI_API_KEY).
//
import { config } from "dotenv";
import { appendFileSync, existsSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

import {
  Llm,
  LlmMessageRole,
  LlmOperateInput,
  LlmOperateResponse,
  LlmResponseErrorReason,
  LlmStreamChunkType,
  LlmTool,
  toolkit,
} from "../src/index.js";
import { determineModelProvider } from "../src/util/determineModelProvider.js";
import {
  ActualOutcome,
  CellResult,
  COLLECTIVES,
  collectiveFor,
  evaluateCollective,
  formatCollectiveReport,
} from "./collective.js";
import {
  CAPABILITIES,
  Capability,
  ExpectedOutcome,
  matrixExpect,
  MODELS,
  ModelConfig,
} from "./models.js";
import { RateLimiter, requestsPerSecondFor } from "./rateLimit.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Walk up from this file to find the nearest .env (handles being invoked via
// `npm run -w packages/llm`, which sets cwd to the package and would
// otherwise miss the repo-root .env).
function loadEnv(): void {
  let dir = __dirname;
  for (let i = 0; i < 6; i++) {
    const candidate = join(dir, ".env");
    if (existsSync(candidate)) {
      config({ path: candidate });
      return;
    }
    const parent = resolve(dir, "..");
    if (parent === dir) break;
    dir = parent;
  }
  config();
}
loadEnv();
const PDF_PATH = join(__dirname, "fixtures/page.pdf");
const IMAGE_PATH = join(__dirname, "fixtures/page.png");
const REQUIRED_DOC_STRINGS = [
  "mock page",
  "intentionally blank",
  "mit license",
];
const USER = process.env.APP_USER || "[matrix] Jaypie User";
// Debugging knob: run cells MATRIX_EXPECT pins to "skip" instead of returning
// early, so a skipped cell can be observed without editing models.ts.
const FORCE = /^(1|true|yes)$/i.test(process.env.APP_FORCE ?? "");
// Per-cell deadline. A provider request that never answers has no client-side
// deadline of its own, so one stalled call would consume the whole run and the
// grid would print nothing at all — which is how a Fireworks group burned its
// full 20-minute CI budget on its first cell with zero results. Bounding each
// cell keeps the rest of the grid observable.
const MILLISECONDS_PER_SECOND = 1000;
const DEFAULT_CELL_TIMEOUT_SECONDS = 180;
const CELL_TIMEOUT_SECONDS =
  Number(process.env.APP_TIMEOUT) > 0
    ? Number(process.env.APP_TIMEOUT)
    : DEFAULT_CELL_TIMEOUT_SECONDS;
const CELL_TIMEOUT_MS = CELL_TIMEOUT_SECONDS * MILLISECONDS_PER_SECOND;
// Extra attempts for a cell that misses its expectation or settles without a
// verdict. Live providers flake (a refusal, a rate limit, a turn budget that
// did not converge), and the same cell answers on the next call. Attempts that
// precede a pass are reported under FLAKY so a cell that keeps needing them
// stays visible.
const DEFAULT_RETRIES = 2;
const RETRIES =
  process.env.APP_RETRIES !== undefined &&
  Number.isInteger(Number(process.env.APP_RETRIES)) &&
  Number(process.env.APP_RETRIES) >= 0
    ? Number(process.env.APP_RETRIES)
    : DEFAULT_RETRIES;

//
//
// Warning capture
//

/**
 * Run `fn` while capturing anything sent to console.warn (which is what
 * @jaypie/logger's log.warn ultimately calls). Returns both the result and
 * the captured warning lines so the matrix can flag fallback paths that
 * engaged silently.
 */
async function captureWarnings<T>(
  fn: () => Promise<T>,
): Promise<{ result: T; warnings: string[] }> {
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(
      args.map((a) => (typeof a === "string" ? a : String(a))).join(" "),
    );
  };
  try {
    const result = await fn();
    return { result, warnings };
  } finally {
    console.warn = original;
  }
}

//
//
// Capability runners
//
// Each runner returns a CellResult-shaped object minus expected/matches —
// the matrix runner fills those in based on per-model expectations.
//

export interface CapabilityResult {
  ok: boolean;
  detail?: string;
  /**
   * The run ended without demonstrating anything about the capability, so the
   * cell carries no verdict to compare against its expectation — an exhausted
   * turn budget, a request that outlived the cell deadline, or a provider
   * refusal. Reported as a warning and excluded from the mismatch count. See
   * `errorResult` and `earlyResult`.
   */
  inconclusive?: boolean;
}

/**
 * Render an error as a single readable line. `operate()` resolves failures to
 * an `LlmError` object (`{ status, title, detail }`), which `String()` renders
 * as "[object Object]" — useless in CI, where the log is the only record of a
 * live-provider failure. Falls back to `Error.message`, then JSON, then
 * `String()`.
 */
function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const { detail, status, title } = error as {
      detail?: string;
      status?: number | string;
      title?: string;
    };
    if (title || status !== undefined) {
      const head = status === undefined ? title : `${title} (${status})`;
      return detail ? `${head}: ${detail}` : String(head);
    }
    try {
      return JSON.stringify(error);
    } catch {
      // Circular or otherwise unserializable — name the keys rather than
      // falling back to String() and printing "[object Object]" again.
      return `unserializable object with keys: ${Object.keys(error).join(", ")}`;
    }
  }
  return String(error);
}

/** Raised when a cell exceeds CELL_TIMEOUT_MS. See `withCellTimeout`. */
export class CellTimeoutError extends Error {
  constructor(seconds: number) {
    super(`no response within ${seconds}s`);
    this.name = "CellTimeoutError";
  }
}

/**
 * Reject with a `CellTimeoutError` if `promise` has not settled within
 * CELL_TIMEOUT_MS.
 *
 * The abandoned request keeps running — there is no cancellation to reach
 * through `operate()` — so this bounds how long the matrix waits, not how long
 * the provider takes. That is the point: the run moves to the next cell and
 * `main()` exits the process explicitly when the grid is done, because an
 * orphaned request inside a retry loop (backoff timers plus an open socket)
 * would otherwise hold the event loop open long after the verdict printed.
 */
export async function withCellTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new CellTimeoutError(CELL_TIMEOUT_SECONDS)),
          CELL_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    // Without this the pending timer holds the event loop open for the rest of
    // the budget after a cell that answered in time.
    clearTimeout(timer);
  }
}

/**
 * Turn an `operate()` error into a failed cell, marking the outcomes that say
 * nothing about the capability.
 *
 * A cell that ran out its deadline is one such outcome: an unanswered request
 * is an absence of evidence, not evidence the capability is missing, so it is
 * reported and excluded from the mismatch count rather than failing the run.
 *
 * An exhausted turn budget is the case in hand (issue #505): a model that keeps
 * calling tools until `turns` runs out has not shown it lacks the capability,
 * it has shown that this run did not converge. The outcome is nondeterministic
 * — the same cell passed and failed twelve minutes apart — so failing the run
 * on it reports a flake as a defect. The detail still reaches the ISSUES block,
 * so a model that stops converging stays visible.
 *
 * `status` alone cannot make the call: a provider rate limit is also 429. The
 * discriminator is `LlmResponseErrorReason.MaxTurns`, set by the operate loop.
 */
export function errorResult(error: unknown): CapabilityResult {
  if (error instanceof CellTimeoutError) {
    return { ok: false, detail: error.message, inconclusive: true };
  }
  // A cut-off that brought nothing back throws `LlmIncompleteError` instead of
  // settling, so an empty refusal arrives here rather than at `earlyResult`.
  // The error carries the settled response; read its stop reason the same way.
  const refused = refusalResult(
    error && typeof error === "object"
      ? (error as { response?: LlmOperateResponse }).response
      : undefined,
  );
  if (refused) return refused;
  const reason =
    error && typeof error === "object"
      ? (error as { reason?: string }).reason
      : undefined;
  return {
    ok: false,
    detail: describeError(error),
    inconclusive: reason === LlmResponseErrorReason.MaxTurns,
  };
}

/** Anthropic `stop_reason` when a streaming classifier ends the response. */
const REFUSAL_STOP_REASON = "refusal";

/**
 * Settle a cell early when the response carries no verdict.
 *
 * A provider refusal is the outcome that says nothing about the capability:
 * the classifier, not the model, ended the response, and the same cell
 * answers on the next call (the `claude-opus-5` pdf cell refused on five of
 * seven CI runs and answered on every local one). The stop reason reaches the
 * result on the exchange envelope, which `observed` requests for every cell,
 * whether the call completed or settled as incomplete — a refusal now
 * settles as `result.error` (issue: OpenAI `incomplete` status), so this
 * check runs before `errorResult` rather than after it. The detail still
 * reaches the ISSUES block, so a model that keeps refusing stays visible.
 */
export function earlyResult(
  result: LlmOperateResponse,
): CapabilityResult | undefined {
  const refused = refusalResult(result);
  if (refused) return refused;
  if (result.error) return errorResult(result.error);
  return undefined;
}

/**
 * An inconclusive result when `response` ended on a provider refusal. Reads
 * the raw stop reason on the exchange envelope, then the standardized one on
 * the response, so a refusal is recognized whichever the path recorded.
 */
function refusalResult(
  response: LlmOperateResponse | undefined,
): CapabilityResult | undefined {
  if (!response) return undefined;
  const stopReason =
    response.exchange?.response.stopReason ?? response.stopReason;
  if (stopReason !== REFUSAL_STOP_REASON) return undefined;
  return {
    ok: false,
    detail: `provider refused (stop reason '${stopReason}')`,
    inconclusive: true,
  };
}

async function runPlain(llm: Llm): Promise<CapabilityResult> {
  const result = await llm.operate(
    "Reply with one word: 'pong'. No punctuation.",
    { user: USER },
  );
  const early = earlyResult(result);
  if (early) return early;
  if (typeof result.content !== "string" || result.content.length === 0) {
    return {
      ok: false,
      detail: `expected non-empty string, got ${typeof result.content}`,
    };
  }
  return { ok: true };
}

async function runTools(llm: Llm): Promise<CapabilityResult> {
  let toolCalled = false;
  const result = await llm.operate("Roll five six-sided dice.", {
    // Providers differ on a user message that follows tool results
    messages: ({ turn }) =>
      turn === 2
        ? [{ content: "Also say thanks.", role: LlmMessageRole.User }]
        : undefined,
    tools: toolkit,
    user: USER,
    hooks: {
      beforeEachTool: (tool) => {
        if (tool.toolName === "roll") toolCalled = true;
      },
    },
  });
  const early = earlyResult(result);
  if (early) return early;
  if (!toolCalled) return { ok: false, detail: "roll tool was not called" };
  return { ok: true };
}

/**
 * A two-step lookup no model can shortcut: both halves of the code, then the
 * password it opens. Values are random, so only the tools can supply them.
 */
function vault(): { password: string; tools: LlmTool[] } {
  const token = () => Math.random().toString(36).slice(2, 8).padEnd(6, "x");
  const halves: Record<string, string> = { left: token(), right: token() };
  const password = token();
  return {
    password,
    tools: [
      {
        name: "get_code_half",
        description: "Look up one half of the vault code",
        parameters: {
          type: "object",
          properties: { side: { type: "string", enum: ["left", "right"] } },
          required: ["side"],
        },
        type: "function",
        call: ({ side }: { side: string }) => ({ half: halves[side] }),
      } as LlmTool,
      {
        name: "open_vault",
        description:
          "Open the vault with the full code: the left half followed directly by the right half",
        parameters: {
          type: "object",
          properties: { code: { type: "string" } },
          required: ["code"],
        },
        type: "function",
        call: ({ code }: { code: string }) =>
          code === `${halves.left}${halves.right}`
            ? { password }
            : { error: "Wrong code" },
      } as LlmTool,
    ],
  };
}

const VAULT_PROMPT =
  "Look up both halves of the vault code, open the vault, and reply with the password inside.";

function checkPassword(text: unknown, password: string): CapabilityResult {
  return typeof text === "string" && text.includes(password)
    ? { ok: true }
    : { ok: false, detail: "password missing from the answer" };
}

/**
 * One line naming each item of a request, with the tail of the call it belongs
 * to: `user reasoning function_call#ab12 function_call_output#ab12`. A provider
 * that refuses a tool turn is refusing this sequence.
 */
export function requestShape(request: unknown): string {
  const { contents, input, messages } = (request ?? {}) as Record<
    string,
    unknown
  >;
  const items = [input, messages, contents].find(Array.isArray) ?? [];
  return (items as Record<string, unknown>[])
    .map(({ call_id, role, type }) => {
      const name = String(type ?? role);
      return typeof call_id === "string"
        ? `${name}#${call_id.slice(-4)}`
        : name;
    })
    .join(" ");
}

/**
 * Reasoning across tool turns, on both loops. A provider that validates
 * replayed reasoning rejects the second or third request when it comes back
 * altered. The loops recover from some rejections with a warning, which is a
 * mismatch here, so a broken replay cannot pass as a recovery.
 */
async function runReasoning(llm: Llm): Promise<CapabilityResult> {
  for (const loop of ["operate", "stream"] as const) {
    let request: unknown;
    const { password, tools } = vault();
    const options = {
      effort: "high" as const,
      hooks: {
        beforeEachModelRequest: ({
          providerRequest,
        }: {
          providerRequest: unknown;
        }) => {
          request = providerRequest;
        },
      },
      tools,
      user: USER,
    };
    const run = async (): Promise<CapabilityResult> => {
      if (loop === "operate") {
        const result = await llm.operate(VAULT_PROMPT, options);
        return earlyResult(result) ?? checkPassword(result.content, password);
      }
      let text = "";
      for await (const chunk of llm.stream(VAULT_PROMPT, options)) {
        if (chunk.type === LlmStreamChunkType.Text) text += chunk.content;
        if (chunk.type === LlmStreamChunkType.Error) {
          return errorResult(chunk.error);
        }
      }
      return checkPassword(text, password);
    };
    const result = await run().catch(errorResult);
    if (!result.ok) {
      const shape = requestShape(request);
      return { ...result, detail: `${loop}: ${result.detail} [${shape}]` };
    }
  }
  return { ok: true };
}

async function runStructured(llm: Llm): Promise<CapabilityResult> {
  const result = await llm.operate("List exactly three primary colors.", {
    format: { colors: [String] },
    user: USER,
  });
  const early = earlyResult(result);
  if (early) return early;
  const content = result.content as { colors?: unknown } | string | undefined;
  if (!content || typeof content !== "object") {
    return { ok: false, detail: `expected object, got ${typeof content}` };
  }
  if (!Array.isArray(content.colors) || content.colors.length === 0) {
    return { ok: false, detail: "colors array missing or empty" };
  }
  return { ok: true };
}

async function runBoth(llm: Llm): Promise<CapabilityResult> {
  let toolCalled = false;
  const result = await llm.operate(
    "Roll five six-sided dice and return the rolls and total.",
    {
      tools: toolkit,
      format: { values: String, total: Number },
      user: USER,
      hooks: {
        beforeEachTool: (tool) => {
          if (tool.toolName === "roll") toolCalled = true;
        },
      },
    },
  );
  const early = earlyResult(result);
  if (early) return early;
  const content = result.content as
    { values?: unknown; total?: unknown } | string | undefined;
  if (!content || typeof content !== "object") {
    return { ok: false, detail: `expected object, got ${typeof content}` };
  }
  if (content.values === undefined) {
    return { ok: false, detail: "values missing" };
  }
  if (typeof content.total !== "number") {
    return { ok: false, detail: "total missing or not a number" };
  }
  // Tool invocation is reported, not required. `both` asks whether a model can
  // combine tools with structured output, and a model that fills the schema
  // itself has answered the prompt — declining to delegate a task it can do
  // unaided is a preference, not a missing capability. Asserting the call made
  // this cell fail on capable models (issue #440); the outcome is recorded so
  // a shift in behavior is still visible in the matrix output.
  return {
    ok: true,
    detail: toolCalled ? undefined : "answered without calling the roll tool",
  };
}

function checkDocStrings(content: unknown): CapabilityResult {
  if (typeof content !== "string" || content.length === 0) {
    return {
      ok: false,
      detail: `expected non-empty string, got ${typeof content}`,
    };
  }
  const lower = content.toLowerCase();
  const missing = REQUIRED_DOC_STRINGS.filter((s) => !lower.includes(s));
  if (missing.length > 0) {
    return { ok: false, detail: `missing strings: ${missing.join(", ")}` };
  }
  return { ok: true };
}

async function runPdf(llm: Llm): Promise<CapabilityResult> {
  const input: LlmOperateInput = [
    "Extract the text from this PDF document.",
    { file: PDF_PATH },
  ];
  const result = await llm.operate(input, { user: USER });
  const early = earlyResult(result);
  if (early) return early;
  return checkDocStrings(result.content);
}

async function runImage(llm: Llm): Promise<CapabilityResult> {
  const input: LlmOperateInput = [
    "Extract the text from this image.",
    { image: IMAGE_PATH },
  ];
  const result = await llm.operate(input, { user: USER });
  const early = earlyResult(result);
  if (early) return early;
  return checkDocStrings(result.content);
}

async function runTemperature(llm: Llm): Promise<CapabilityResult> {
  const result = await llm.operate(
    "Reply with one word: 'pong'. No punctuation.",
    { temperature: 0, user: USER },
  );
  const early = earlyResult(result);
  if (early) return early;
  if (typeof result.content !== "string" || result.content.length === 0) {
    return {
      ok: false,
      detail: `expected non-empty string, got ${typeof result.content}`,
    };
  }
  return { ok: true };
}

const RUNNERS: Record<Capability, (llm: Llm) => Promise<CapabilityResult>> = {
  plain: runPlain,
  tools: runTools,
  reasoning: runReasoning,
  structured: runStructured,
  both: runBoth,
  pdf: runPdf,
  image: runImage,
  temperature: runTemperature,
};

//
//
// Matrix runner
//

function expectedFor(
  model: ModelConfig,
  capability: Capability,
): ExpectedOutcome {
  return model.expect?.[capability] ?? "ok";
}

// Limiters are per model and outlive the cell. A limiter scoped to one cell
// would let each cell's first request fire immediately, so the boundary
// between two cells would be unspaced no matter the configured rate — which
// is exactly how a paced run still collected `Rate limit exceeded` on the
// three cells that followed a long multi-turn one.
const LIMITERS = new Map<string, RateLimiter>();

function limiterFor(model: ModelConfig): RateLimiter | undefined {
  const requestsPerSecond = requestsPerSecondFor({
    model: model.model,
    provider: model.provider,
  });
  if (requestsPerSecond <= 0) return undefined;
  const existing = LIMITERS.get(model.model);
  if (existing) return existing;
  const limiter = new RateLimiter({ requestsPerSecond });
  LIMITERS.set(model.model, limiter);
  return limiter;
}

/**
 * Wrap an Llm so every model request it issues waits on the model's rate
 * limiter first. Shadowing `operate` on the instance keeps the capability
 * runners unchanged and covers multi-turn loops, where one cell issues many
 * requests.
 */
/**
 * Request the exchange envelope on every call so `earlyResult` can read the
 * stop reason. The callback itself has nothing to do; asking is what attaches
 * the envelope to the result.
 */
function observed(llm: Llm): Llm {
  const operate = llm.operate.bind(llm);
  llm.operate = (async (input, options = {}) =>
    operate(input, {
      onExchange: () => undefined,
      ...options,
    })) as typeof llm.operate;
  return llm;
}

function paced(llm: Llm, model: ModelConfig): Llm {
  const limiter = limiterFor(model);
  if (!limiter) return llm;

  const operate = llm.operate.bind(llm);
  llm.operate = (async (input, options = {}) =>
    operate(input, {
      ...options,
      hooks: {
        ...options.hooks,
        beforeEachModelRequest: async (context) => {
          await limiter.acquire();
          return options.hooks?.beforeEachModelRequest?.(context);
        },
      },
    })) as typeof llm.operate;

  const stream = llm.stream.bind(llm);
  llm.stream = ((input, options = {}) =>
    stream(input, {
      ...options,
      hooks: {
        ...options.hooks,
        beforeEachModelRequest: async (context) => {
          await limiter.acquire();
          return options.hooks?.beforeEachModelRequest?.(context);
        },
      },
    })) as typeof llm.stream;
  return llm;
}

export function classifyActual(
  capability: CapabilityResult,
  warnings: string[],
): ActualOutcome {
  if (!capability.ok) return capability.inconclusive ? "warn" : "fail";
  if (warnings.length > 0) return "warn";
  return "ok";
}

/**
 * Whether a finished attempt earns another. A cell that met its expectation
 * with a verdict is settled; a mismatch or an inconclusive run (refusal, turn
 * budget, deadline) is retried, because a live provider answers the same
 * request differently from one call to the next.
 */
export function shouldRetry(cell: CellResult): boolean {
  if (cell.expected === "skip") return false;
  return !cell.matches || cell.actual !== cell.expected;
}

/**
 * Run a cell up to `1 + RETRIES` times, keeping the first attempt that meets
 * its expectation. Every attempt before it is recorded on `retries`, so a
 * cell that passed only on a retry still reaches the FLAKY report.
 */
export async function runWithRetries(
  attempt: () => Promise<CellResult>,
  { retries = RETRIES }: { retries?: number } = {},
): Promise<CellResult> {
  const failures: string[] = [];
  let cell = await attempt();
  for (let i = 0; i < retries && shouldRetry(cell); i++) {
    failures.push(describeAttempt(cell));
    cell = await attempt();
  }
  return failures.length > 0 ? { ...cell, retries: failures } : cell;
}

function describeAttempt(cell: CellResult): string {
  return cell.detail ? `${cell.actual}: ${cell.detail}` : cell.actual;
}

async function runCell(
  model: ModelConfig,
  capability: Capability,
): Promise<CellResult> {
  const expected = expectedFor(model, capability);

  if (expected === "skip" && !FORCE) {
    return { actual: "skip", expected, matches: true, warnings: [] };
  }

  return runWithRetries(() => runAttempt(model, capability, expected));
}

async function runAttempt(
  model: ModelConfig,
  capability: Capability,
  expected: ExpectedOutcome,
): Promise<CellResult> {
  const llm = paced(
    observed(new Llm(model.provider, { model: model.model })),
    model,
  );
  let outcome: CapabilityResult;
  let warnings: string[] = [];
  try {
    const captured = await captureWarnings(() =>
      withCellTimeout(RUNNERS[capability](llm)),
    );
    outcome = captured.result;
    warnings = captured.warnings;
  } catch (error) {
    outcome = errorResult(error);
  }

  const actual = classifyActual(outcome, warnings);
  // A forced skip cell has no expectation to meet — the point is to observe
  // what it does, so whatever happened counts as a match and the run still
  // exits zero. An inconclusive cell is the same case for a different reason:
  // the run produced no verdict to compare.
  const matches =
    expected === "skip" || outcome.inconclusive
      ? true
      : matchesExpected(actual, expected);
  return {
    actual,
    expected,
    matches,
    warnings,
    detail: outcome.detail,
  };
}

export function matchesExpected(
  actual: ActualOutcome,
  expected: ExpectedOutcome,
): boolean {
  if (expected === "skip") return actual === "skip";
  if (expected === "fail") return actual === "fail";
  if (expected === "ok") return actual === "ok"; // warnings count as a mismatch
  if (expected === "warn") return actual === "warn"; // missing the warning is a mismatch
  return false;
}

//
//
// Output formatting
//

const SYMBOLS: Record<ActualOutcome, string> = {
  ok: "✅",
  warn: "⚠️",
  fail: "❌",
  skip: "—",
};

function displayActual(cell: CellResult, collective: boolean): ActualOutcome {
  // Surface an individual failure inside a collective as a warning so one
  // flaky cell does not paint the block red.
  if (collective && cell.actual === "fail") return "warn";
  return cell.actual;
}

function cellSymbol(cell: CellResult, collective: boolean): string {
  const actual = displayActual(cell, collective);
  const sym = SYMBOLS[actual];
  // Collective cells skip the mismatch indicator — the block's row and column
  // majorities carry the verdict. Otherwise, suppress `!` when the actual
  // outcome is already a failure: the ❌ glyph conveys the problem on its own.
  if (collective) return sym;
  if (actual === "fail") return sym;
  return cell.matches ? sym : `${sym}!`;
}

function formatTable(
  models: readonly ModelConfig[],
  capabilities: readonly Capability[],
  rows: Map<string, Map<Capability, CellResult>>,
): string {
  const labelOf = (m: ModelConfig) => m.label || m.model;
  const labelWidth = Math.max(
    ...models.map((m) => labelOf(m).length),
    "model".length,
  );
  const colWidth = (c: Capability) => Math.max(c.length, 4);

  const header = [
    "model".padEnd(labelWidth),
    ...capabilities.map((c) => c.padStart(colWidth(c))),
  ].join("  ");
  const sep = "─".repeat(header.length);

  const lines = [header, sep];
  for (const model of models) {
    const cells = rows.get(labelOf(model));
    if (!cells) continue;
    const collective = Boolean(collectiveFor(model));
    const row = [
      labelOf(model).padEnd(labelWidth),
      ...capabilities.map((c) => {
        const cell = cells.get(c);
        if (!cell) return "?".padStart(colWidth(c));
        return cellSymbol(cell, collective).padStart(colWidth(c));
      }),
    ].join("  ");
    lines.push(row);
  }
  lines.push(sep);
  lines.push(
    "Legend: ✅ ok   ⚠️ warn   ❌ fail   — skip   `!` mismatch vs expected",
  );
  lines.push(
    `Collective rows (${COLLECTIVES.map((b) => b.name).join(", ")}): failures ` +
      "display as ⚠️ and pass/fail as a block (row+column majority).",
  );
  return lines.join("\n");
}

function formatIssues(
  models: readonly ModelConfig[],
  rows: Map<string, Map<Capability, CellResult>>,
): string[] {
  const issues: string[] = [];
  for (const model of models) {
    const label = model.label || model.model;
    const cells = rows.get(label);
    if (!cells) continue;
    const collective = collectiveFor(model);
    for (const [cap, cell] of cells) {
      const excused = cell.matches && cell.actual !== cell.expected;
      if (cell.matches && !excused && cell.warnings.length === 0) continue;
      const parts = [`[${label} / ${cap}]`];
      if (!cell.matches) {
        const tag = collective
          ? `${collective.name.toLowerCase()}-fail`
          : "mismatch";
        parts.push(`${tag} expected=${cell.expected}, got=${cell.actual}`);
      } else if (excused) {
        // The cell missed its expectation but was not counted against the run:
        // a forced skip, or a run that produced no verdict (turn budget, cell
        // deadline). Silence would bury a provider that answered nothing.
        parts.push(`unverified expected=${cell.expected}, got=${cell.actual}`);
      }
      if (cell.detail) parts.push(`detail=${cell.detail}`);
      if (cell.warnings.length > 0) {
        parts.push(`warnings=${cell.warnings.length}`);
        for (const w of cell.warnings) parts.push(`  • ${w}`);
      }
      issues.push(parts.join(" "));
    }
  }
  return issues;
}

/**
 * Cells that needed more than one attempt, with what each earlier attempt did.
 * A cell listed here passed in the end (or failed every attempt, in which case
 * it is also in ISSUES); either way the retries are the record of the flake.
 */
export function formatFlaky(
  models: readonly ModelConfig[],
  rows: Map<string, Map<Capability, CellResult>>,
): string[] {
  const lines: string[] = [];
  for (const model of models) {
    const label = model.label || model.model;
    const cells = rows.get(label);
    if (!cells) continue;
    for (const [cap, cell] of cells) {
      if (!cell.retries || cell.retries.length === 0) continue;
      const attempts = cell.retries.length + 1;
      const verdict = shouldRetry(cell)
        ? `still ${cell.actual} after ${attempts} attempts`
        : `${cell.actual} on attempt ${attempts}`;
      lines.push(`[${label} / ${cap}] ${verdict}`);
      cell.retries.forEach((retry, index) =>
        lines.push(`  • attempt ${index + 1}: ${retry}`),
      );
    }
  }
  return lines;
}

/** Append markdown to the GitHub Actions job summary when one is available. */
function writeStepSummary(markdown: string): void {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  try {
    appendFileSync(path, `${markdown}\n`);
  } catch {
    // A summary is a convenience; the log still carries the record
  }
}

//
//
// Main
//

function selectModels(): readonly ModelConfig[] {
  // Explicit id override wins.
  const modelsEnv = process.env.APP_MODELS;
  if (modelsEnv) {
    const ids = modelsEnv
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return ids.map((id) => {
      const existing = MODELS.find((m) => m.model === id);
      return existing ?? { model: id, expect: matrixExpect(id) ?? {} };
    });
  }
  // Otherwise shard by provider group (CI passes APP_GROUP per matrix cell).
  const groupEnv = process.env.APP_GROUP;
  if (groupEnv) {
    const groups = new Set(
      groupEnv
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
    return MODELS.filter((m) => {
      const provider = m.provider ?? determineModelProvider(m.model).provider;
      return provider ? groups.has(provider) : false;
    });
  }
  return MODELS;
}

function selectCapabilities(): readonly Capability[] {
  const env = process.env.APP_CAPABILITIES;
  if (!env) return CAPABILITIES;
  const wanted = new Set(env.split(",").map((s) => s.trim().toLowerCase()));
  return CAPABILITIES.filter((c) => wanted.has(c));
}

async function main(): Promise<void> {
  const models = selectModels();
  const capabilities = selectCapabilities();

  console.log("\n========================================");
  console.log("       LLM CAPABILITY MATRIX");
  console.log("========================================");
  console.log(`Models: ${models.length}`);
  console.log(`Capabilities: ${capabilities.join(", ")}\n`);

  const rows = new Map<string, Map<Capability, CellResult>>();

  for (const model of models) {
    const label = model.label || model.model;
    const collective = Boolean(collectiveFor(model));
    console.log(`▸ ${label}`);
    const cells = new Map<Capability, CellResult>();
    for (const capability of capabilities) {
      process.stdout.write(`  ${capability} … `);
      const cell = await runCell(model, capability);
      cells.set(capability, cell);
      const status = cellSymbol(cell, collective);
      const note = cell.detail ? ` (${cell.detail})` : "";
      const retried = cell.retries
        ? ` [${cell.retries.length + 1} attempts]`
        : "";
      console.log(`${status}${note}${retried}`);
    }
    rows.set(label, cells);
  }

  console.log("\n========================================");
  console.log("       MATRIX");
  console.log("========================================\n");
  console.log(formatTable(models, capabilities, rows));

  const issues = formatIssues(models, rows);
  if (issues.length > 0) {
    console.log("\n========================================");
    console.log("       ISSUES");
    console.log("========================================");
    for (const line of issues) console.log(line);
  }

  const flaky = formatFlaky(models, rows);
  if (flaky.length > 0) {
    console.log("\n========================================");
    console.log("       FLAKY");
    console.log("========================================");
    for (const line of flaky) console.log(line);
    writeStepSummary(
      [
        `### LLM matrix flaky cells (${process.env.APP_GROUP || "all"})`,
        "",
        "```",
        ...flaky,
        "```",
      ].join("\n"),
    );
  }

  // Collective blocks are judged as a whole rather than cell by cell.
  const failedBlocks: string[] = [];
  for (const block of COLLECTIVES) {
    const evaluation = evaluateCollective(
      block.matches,
      models,
      capabilities,
      rows,
    );
    if (!evaluation) continue;
    console.log("\n========================================");
    console.log(`       ${block.name.toUpperCase()}`);
    console.log("========================================");
    for (const line of formatCollectiveReport(block.name, evaluation)) {
      console.log(line);
    }
    if (!evaluation.passed) failedBlocks.push(block.name);
  }

  // Exit non-zero if a cell outside every collective mismatched its expected
  // outcome, or if a collective block failed its majority threshold.
  let mismatches = 0;
  for (const model of models) {
    if (collectiveFor(model)) continue;
    const cells = rows.get(model.label || model.model);
    if (!cells) continue;
    for (const cell of cells.values()) {
      if (!cell.matches) mismatches++;
    }
  }

  console.log("\n========================================");
  if (mismatches === 0 && failedBlocks.length === 0) {
    console.log(
      `🎉 Matrix passed: expectations met, collectives held their majority.`,
    );
    // An abandoned cell (see `withCellTimeout`) may still be retrying; do not
    // let it keep the process alive after the verdict.
    process.exit(0);
  } else {
    if (mismatches > 0) {
      console.error(`💀 ${mismatches} cell(s) mismatched expectation.`);
    }
    for (const name of failedBlocks) {
      console.error(`💀 ${name} block failed: row/column majority not met.`);
    }
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
