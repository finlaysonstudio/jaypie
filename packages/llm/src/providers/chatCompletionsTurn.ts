import { JsonObject } from "@jaypie/types";

//
//
// Types
//

type ReasoningDetail = Record<string, unknown> & { type?: string };

interface ToolCall {
  function: { arguments: string; name: string };
  id: string;
  type: "function";
}

export interface ChatTurn {
  content: string | null;
  reasoning?: string;
  reasoning_content?: string;
  reasoning_details?: JsonObject[];
  role: "assistant";
  toolCalls: ToolCall[];
}

interface ChatDelta {
  content?: string | null;
  reasoning?: string | null;
  reasoning_content?: string | null;
  reasoning_details?: ReasoningDetail[] | null;
  tool_calls?: {
    function?: { arguments?: string; name?: string };
    id?: string;
    index?: number;
  }[];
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

//
//
// Main
//

/**
 * Accumulate an OpenAI-compatible Chat Completions stream into the assistant
 * message of a tool turn: reasoning in each form a provider sends it, text,
 * and tool calls with joined arguments.
 */
export async function accumulateChatTurn(
  stream: AsyncIterable<JsonObject>,
): Promise<ChatTurn> {
  const calls = new Map<number, ToolCall>();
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
      // Without an index, an id starts a call and its absence continues one
      const key =
        piece.index ?? (piece.id ? calls.size : Math.max(calls.size - 1, 0));
      const call = calls.get(key) ?? {
        function: { arguments: "", name: "" },
        id: "",
        type: "function" as const,
      };
      calls.set(key, call);
      if (piece.id) call.id = piece.id;
      call.function.name += piece.function?.name ?? "";
      call.function.arguments += piece.function?.arguments ?? "";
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
    toolCalls: [...calls.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, call]) => call),
  };
}
