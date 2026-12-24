import { JsonObject } from "@jaypie/types";

import {
  LlmStreamChunk,
  LlmStreamChunkType,
} from "../types/LlmStreamChunk.interface.js";

//
//
// Types
//

type ReasoningDetail = Record<string, unknown> & { type?: string };

export interface ChatToolCall {
  function: { arguments: string; name: string };
  id: string;
  type: "function";
}

/** One streamed piece of a tool call */
export interface ChatToolCallPiece {
  function?: { arguments?: string; name?: string };
  id?: string;
  index?: number;
}

export interface ChatTurn {
  content: string | null;
  reasoning?: string;
  reasoning_content?: string;
  reasoning_details?: JsonObject[];
  role: "assistant";
  toolCalls: ChatToolCall[];
}

interface ChatDelta {
  content?: string | null;
  reasoning?: string | null;
  reasoning_content?: string | null;
  reasoning_details?: ReasoningDetail[] | null;
  tool_calls?: ChatToolCallPiece[];
}

//
//
// Constants
//

/** Fields that stream in pieces, by detail type; other types arrive whole */
const STREAMED_FIELD: Record<string, string> = {
  "reasoning.summary": "summary",
  "reasoning.text": "text",
};

//
//
// Helpers
//

/**
 * Join a streamed reasoning detail to the block it continues. The provider
 * validates the sequence, so blocks are never reordered and only adjacent
 * pieces of one block join.
 */
function appendDetail(
  details: ReasoningDetail[],
  detail: ReasoningDetail,
): void {
  const previous = details[details.length - 1];
  const field = STREAMED_FIELD[detail.type ?? ""];
  if (
    !field ||
    previous?.type !== detail.type ||
    previous.index !== detail.index
  ) {
    details.push({ ...detail });
    return;
  }
  for (const [key, value] of Object.entries(detail)) {
    if (value === null || value === undefined) continue;
    previous[key] =
      key === field ? `${(previous[field] as string) ?? ""}${value}` : value;
  }
}

function inOrder(calls: Map<number, ChatToolCall>): ChatToolCall[] {
  return [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call);
}

//
//
// Main
//

/**
 * Add a streamed piece to the call it belongs to. `index` identifies the call,
 * since parallel calls can interleave. Without one, a new id starts a call and
 * anything else continues the last.
 */
export function collectToolCall(
  calls: Map<number, ChatToolCall>,
  piece: ChatToolCallPiece,
): void {
  const last = calls.size - 1;
  const starts = piece.id && piece.id !== calls.get(last)?.id;
  const key = piece.index ?? (starts ? calls.size : Math.max(last, 0));
  const call = calls.get(key) ?? {
    function: { arguments: "", name: "" },
    id: "",
    type: "function" as const,
  };
  calls.set(key, call);
  // Some servers repeat the id and name on every piece
  const repeated = piece.id !== undefined && piece.id === call.id;
  if (piece.id) call.id = piece.id;
  if (!repeated) call.function.name += piece.function?.name ?? "";
  call.function.arguments += piece.function?.arguments ?? "";
}

/** Emit the collected calls in order, once */
export function* streamedToolCalls(
  calls: Map<number, ChatToolCall>,
): Generator<LlmStreamChunk> {
  for (const call of inOrder(calls)) {
    yield {
      type: LlmStreamChunkType.ToolCall,
      toolCall: {
        id: call.id,
        name: call.function.name,
        arguments: call.function.arguments,
      },
    };
  }
  calls.clear();
}

/**
 * Accumulate an OpenAI-compatible Chat Completions stream into the assistant
 * message of a tool turn: reasoning in each form a provider sends it, text,
 * and tool calls with joined arguments.
 */
export async function accumulateChatTurn(
  stream: AsyncIterable<JsonObject>,
): Promise<ChatTurn> {
  const calls = new Map<number, ChatToolCall>();
  const details: ReasoningDetail[] = [];
  let content = "";
  let reasoning = "";
  let reasoningContent = "";

  for await (const chunk of stream) {
    const { delta } =
      (chunk as { choices?: { delta?: ChatDelta }[] }).choices?.[0] ?? {};
    if (!delta) continue;
    content += delta.content ?? "";
    reasoning += delta.reasoning ?? "";
    reasoningContent += delta.reasoning_content ?? "";
    for (const detail of delta.reasoning_details ?? []) {
      appendDetail(details, detail);
    }
    for (const piece of delta.tool_calls ?? []) {
      collectToolCall(calls, piece);
    }
  }

  return {
    content: content || null,
    ...(reasoning ? { reasoning } : {}),
    ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
    ...(details.length > 0
      ? { reasoning_details: details as JsonObject[] }
      : {}),
    role: "assistant",
    toolCalls: inOrder(calls),
  };
}
