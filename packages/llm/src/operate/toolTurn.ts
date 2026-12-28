import { JsonObject } from "@jaypie/types";

import { LlmHistory, LlmMessageType } from "../types/LlmProvider.interface.js";
import { getLogger } from "../util/logger.js";

//
//
// Types
//

/**
 * The provider's own message(s) for a turn that called tools, kept whole:
 * reasoning, signatures, text, and every call in the order the model produced
 * them. Providers require (or strongly prefer) this back verbatim with the
 * tool results.
 */
export interface NativeTurn {
  items: unknown[];
  /** Reasoning is only readable by the model that wrote it */
  model: string;
  provider: string;
}

type HistoryRecord = Record<string, unknown>;

/** A neutral `function_call` item; the first of a turn carries the turn */
export type FunctionCallRecord = HistoryRecord & {
  arguments?: string;
  call_id?: string;
  id?: string;
  name?: string;
  nativeTurn?: NativeTurn;
};

/** A neutral `function_call_output` item */
export type FunctionOutputRecord = HistoryRecord & {
  call_id?: string;
  /** The tool failed; `output` carries the error */
  is_error?: boolean;
  name?: string;
  output?: string;
};

export type HistoryGroup =
  | { calls: FunctionCallRecord[]; kind: "calls"; native?: unknown[] }
  | { kind: "message"; message: HistoryRecord }
  | { kind: "outputs"; outputs: FunctionOutputRecord[] };

//
//
// Constants
//

/** Marks bytes encoded for JSON (Bedrock redacted reasoning) */
const BYTES_KEY = "__jaypieBytes";

//
//
// Helpers
//

/**
 * Copy a value, replacing what `replace` handles. Returns the same reference
 * when nothing inside changed, so an adapter that edits a replayed message
 * (dropping rejected thinking) edits the recorded one.
 */
function mapDeep(
  value: unknown,
  replace: (value: object) => unknown | undefined,
): unknown {
  if (!value || typeof value !== "object") return value;
  const replaced = replace(value);
  if (replaced !== undefined) return replaced;
  if (Array.isArray(value)) {
    const mapped = value.map((entry) => mapDeep(entry, replace));
    return mapped.some((entry, index) => entry !== value[index])
      ? mapped
      : value;
  }
  let changed = false;
  const mapped: HistoryRecord = {};
  for (const [key, entry] of Object.entries(value)) {
    mapped[key] = mapDeep(entry, replace);
    if (mapped[key] !== entry) changed = true;
  }
  return changed ? mapped : value;
}

function encodeBytes(value: unknown): unknown {
  return mapDeep(value, (entry) =>
    entry instanceof Uint8Array
      ? { [BYTES_KEY]: Buffer.from(entry).toString("base64") }
      : undefined,
  );
}

function decodeBytes(value: unknown): unknown {
  return mapDeep(value, (entry) => {
    const encoded = (entry as HistoryRecord)[BYTES_KEY];
    return typeof encoded === "string"
      ? new Uint8Array(Buffer.from(encoded, "base64"))
      : undefined;
  });
}

function typeOf(item: unknown): unknown {
  return (item as { type?: unknown } | undefined)?.type;
}

//
//
// Main
//

/** Build the record of a tool turn, JSON-safe so it survives a park */
export function toNativeTurn({
  items,
  model,
  provider,
}: {
  items: unknown[] | undefined;
  model: string;
  provider: string;
}): NativeTurn | undefined {
  if (!items || items.length === 0) return undefined;
  return { items: encodeBytes(items) as unknown[], model, provider };
}

/**
 * Split history into plain messages, the calls of one turn, and the results
 * of one turn. A turn's calls are adjacent, so a run of `function_call` items
 * is one assistant message; providers reject or misread parallel calls split
 * across several. `native` is present when this provider and model produced
 * the turn; otherwise the adapter rebuilds it from `calls`.
 */
export function groupHistory(
  messages: LlmHistory,
  { model, provider }: { model: string; provider: string },
): HistoryGroup[] {
  const groups: HistoryGroup[] = [];
  for (const item of messages) {
    const record = item as unknown as HistoryRecord;
    const last = groups[groups.length - 1];
    if (typeOf(item) === LlmMessageType.FunctionCall) {
      const { nativeTurn } = record as FunctionCallRecord;
      // A recorded turn always opens a new group
      if (last?.kind === "calls" && !nativeTurn) {
        last.calls.push(record);
        continue;
      }
      const readable =
        nativeTurn?.provider === provider && nativeTurn.model === model;
      groups.push({
        calls: [record],
        kind: "calls",
        ...(readable
          ? { native: decodeBytes(nativeTurn.items) as unknown[] }
          : {}),
      });
    } else if (typeOf(item) === LlmMessageType.FunctionCallOutput) {
      if (last?.kind === "outputs") {
        last.outputs.push(record);
      } else {
        groups.push({ kind: "outputs", outputs: [record] });
      }
    } else {
      groups.push({ kind: "message", message: record });
    }
  }
  return groups;
}

/**
 * A recorded call's arguments as an object. Models can emit malformed JSON;
 * the failed result beside the call already says so, and rebuilding the turn
 * must not throw over it.
 */
export function parseCallArguments(call: FunctionCallRecord): JsonObject {
  try {
    const parsed: unknown = JSON.parse(call.arguments || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as JsonObject)
      : {};
  } catch {
    return {};
  }
}

/** The assistant message a tool result answers */
export function findLastAssistant<TMessage extends { role?: string }>(
  messages: TMessage[],
): TMessage | undefined {
  return [...messages].reverse().find(({ role }) => role === "assistant");
}

/**
 * Remove recorded turns from history. Reasoning is replayed only inside the
 * tool loop that produced it (including its resume): a later call may carry
 * different tools, system, or edited history, which invalidates it.
 */
export function stripNativeTurns(history: LlmHistory): LlmHistory {
  return history.map((item) => {
    if (!(item as unknown as FunctionCallRecord)?.nativeTurn) return item;
    const { nativeTurn: _nativeTurn, ...rest } =
      item as unknown as FunctionCallRecord;
    return rest as unknown as typeof item;
  });
}

/**
 * Rebuild a streamed tool turn from its raw events with the accumulator the
 * settled transport uses. A turn that cannot be rebuilt falls back to the
 * neutral calls, which lose the reasoning but keep the loop running.
 */
export async function settleStreamedTurn<TEvent>({
  accumulate,
  events,
}: {
  accumulate: (stream: AsyncIterable<TEvent>) => Promise<unknown[]>;
  events: TEvent[];
}): Promise<unknown[] | undefined> {
  async function* replay(): AsyncGenerator<TEvent> {
    yield* events;
  }
  try {
    return await accumulate(replay());
  } catch (error) {
    const log = getLogger();
    log.warn(
      "[stream] Tool turn could not be rebuilt; its reasoning will not be sent back",
    );
    log.var({ error });
    return undefined;
  }
}

//
//
// Rejected Reasoning
//

/**
 * How providers word a refusal of replayed reasoning: Anthropic's prefix and
 * signature checks (also behind Bedrock and OpenRouter), a Responses API item
 * whose stored or paired reasoning is gone, and undecryptable reasoning.
 */
const REJECTED_REASONING_PATTERNS = [
  /thinking[\s\S]*(?:bound to a different conversation|cannot be modified)/i,
  /invalid `?signature`? in `?thinking/i,
  /required (?:following item|'reasoning' item)/i,
  /item with id '?rs_/i,
  /encrypted[_ ]content/i,
];

/**
 * Whether a request failed because of the reasoning sent back with it. A
 * resume with different tools or system invalidates recorded reasoning, and
 * the same conversation succeeds without it.
 */
export function isRejectedReasoningError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { error: body, message } = error as {
    error?: { message?: unknown };
    message?: unknown;
  };
  return [message, body?.message].some(
    (text) =>
      typeof text === "string" &&
      REJECTED_REASONING_PATTERNS.some((pattern) => pattern.test(text)),
  );
}

/**
 * Drop reasoning from recorded turns after the provider rejected it, so the
 * requests rebuilt from them do not send it again. Text and calls stay.
 */
export function dropRecordedReasoning(
  history: LlmHistory,
  { adapter }: { adapter: { dropReasoning(request: unknown): boolean } },
): void {
  for (const item of history) {
    const { nativeTurn } = item as unknown as FunctionCallRecord;
    if (!nativeTurn) continue;
    // Chat formats edit `messages` in place; the Responses API replaces `input`
    const request = { input: nativeTurn.items, messages: nativeTurn.items };
    adapter.dropReasoning(request);
    nativeTurn.items = request.input;
  }
}

//
//
// Instructions
//

type MessageRecord = HistoryRecord & {
  content?: unknown;
  parts?: unknown;
  role?: string;
};
type PartRecord = HistoryRecord & { text?: unknown; type?: unknown };

function isToolResultPart(part: PartRecord): boolean {
  return (
    part.type === "tool_result" ||
    part.toolResult !== undefined ||
    part.functionResponse !== undefined
  );
}

function isPrompt(message: MessageRecord): boolean {
  if (message.role !== "user") return false;
  const body = message.content ?? message.parts;
  return !Array.isArray(body) || !body.some(isToolResultPart);
}

/** User messages that are not tool results, in neutral or provider shape */
export function countPrompts(messages: unknown[]): number {
  return (messages as MessageRecord[]).filter(isPrompt).length;
}

/**
 * Append instructions to the prompt: the last user message that is not a tool
 * result, or the last the call began with (`promptCount`) when messages were
 * added between turns. The position holds across tool turns, and instructions already in
 * place are not repeated, so each request only appends to the one before it.
 * Anthropic rejects replayed thinking when earlier content moves.
 */
export function appendInstructions(
  messages: unknown[],
  {
    instructions,
    promptCount,
  }: { instructions?: string; promptCount?: number } = {},
): void {
  if (!instructions) return;
  const prompts = (messages as MessageRecord[]).filter(isPrompt);
  const message = prompts[(promptCount || prompts.length) - 1];
  if (!message) return;

  const append = (text: string): string =>
    text.endsWith(instructions) ? text : `${text}\n\n${instructions}`;

  const key = message.content !== undefined ? "content" : "parts";
  const body = message[key];
  if (typeof body === "string") {
    message[key] = append(body);
    return;
  }
  if (!Array.isArray(body)) return;

  const parts = [...body] as PartRecord[];
  // Already in place, ahead of a message merged in after it
  if (
    parts.some(
      ({ text }) => typeof text === "string" && text.endsWith(instructions),
    )
  ) {
    return;
  }
  const index = parts
    .map(({ text }) => typeof text === "string")
    .lastIndexOf(true);
  if (index === -1) {
    const typed = parts.some(({ type }) => type !== undefined);
    parts.push({ text: instructions, ...(typed ? { type: "text" } : {}) });
  } else {
    parts[index] = {
      ...parts[index],
      text: append(parts[index].text as string),
    };
  }
  message[key] = parts;
}
