import {
  LlmHistory,
  LlmInputMessage,
  LlmMessageType,
  LlmOperateOptions,
  LlmTurnMessages,
} from "../types/LlmProvider.interface.js";
import { countPrompts } from "./toolTurn.js";

//
//
// Types
//

/** The loop state messages are added to, carried by both loops */
export interface MessageTurnState {
  currentInput: LlmHistory;
  /** Turns already taken; the messages are for the one after */
  currentTurn: number;
  /** Prompts the call began with, once messages have been added */
  promptCount?: number;
}

//
//
// Main
//

/**
 * Ask the caller for messages before a turn is requested and append them to
 * the input. Runs once per turn, outside the retry loop, so a queue drained
 * on read loses nothing. Returns what was added, for the loop to record.
 */
export async function addMessages(
  state: MessageTurnState,
  { messages, signal }: Pick<LlmOperateOptions, "messages" | "signal"> = {},
): Promise<LlmInputMessage[]> {
  // An aborted call sends nothing, so leave the caller's queue alone
  if (!messages || signal?.aborted) return [];

  const returned = await messages({ turn: state.currentTurn + 1 });
  if (!returned || returned.length === 0) return [];

  const added = returned.map((message) => ({
    ...message,
    type: LlmMessageType.Message as const,
  }));
  state.promptCount ??= countPrompts(state.currentInput);
  // A new array: the current one can be shared with recorded history
  state.currentInput = [...state.currentInput, ...added];
  return added;
}

/**
 * Share one `messages` callback across the attempts of a fallback chain.
 * Every attempt restarts from the original input, so messages an earlier
 * attempt drained are delivered again ahead of new ones. Call the result once
 * per attempt.
 */
export function replayMessages(
  messages: LlmTurnMessages,
): () => LlmTurnMessages {
  const heard: LlmInputMessage[] = [];
  return () => {
    let replay = [...heard];
    return async (context) => {
      const fresh = (await messages(context)) ?? [];
      heard.push(...fresh);
      const delivered = [...replay, ...fresh];
      replay = [];
      return delivered;
    };
  };
}
