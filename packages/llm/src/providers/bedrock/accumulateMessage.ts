import type { ConverseStreamOutput } from "@aws-sdk/client-bedrock-runtime";

//
//
// Types
//

type Block = Record<string, unknown>;

interface BlockState {
  input: string;
  redacted: Uint8Array[];
  signature?: string;
  start?: Block;
  text?: string;
  thinking?: string;
}

//
//
// Helpers
//

function parseInput(input: string): unknown {
  if (input.trim() === "") return {};
  return JSON.parse(input);
}

function finishBlock(state: BlockState): Block | undefined {
  if (state.start) {
    return { toolUse: { ...state.start, input: parseInput(state.input) } };
  }
  if (state.redacted.length > 0) {
    return {
      reasoningContent: {
        redactedContent: new Uint8Array(Buffer.concat(state.redacted)),
      },
    };
  }
  // A signature with no text is still valid reasoning (omitted display)
  if (state.thinking !== undefined || state.signature !== undefined) {
    return {
      reasoningContent: {
        reasoningText: {
          text: state.thinking ?? "",
          ...(state.signature !== undefined
            ? { signature: state.signature }
            : {}),
        },
      },
    };
  }
  // Converse rejects a blank text block
  return state.text?.trim() ? { text: state.text } : undefined;
}

//
//
// Main
//

/**
 * Accumulate a ConverseStream into the assistant message Converse returns:
 * reasoning (text, signature, redacted bytes), text, and tool use with parsed
 * input, in block order.
 */
export async function accumulateBedrockMessage(
  stream: AsyncIterable<ConverseStreamOutput>,
): Promise<{ content: Block[]; role: "assistant" }> {
  const blocks = new Map<number, BlockState>();
  const blockAt = (index = 0): BlockState => {
    let state = blocks.get(index);
    if (!state) {
      state = { input: "", redacted: [] };
      blocks.set(index, state);
    }
    return state;
  };

  for await (const event of stream) {
    if (event.contentBlockStart?.start?.toolUse) {
      const { contentBlockIndex, start } = event.contentBlockStart;
      blockAt(contentBlockIndex).start = { ...start.toolUse };
    } else if (event.contentBlockDelta?.delta) {
      const { contentBlockIndex, delta } = event.contentBlockDelta;
      const state = blockAt(contentBlockIndex);
      if (delta.text !== undefined) {
        state.text = (state.text ?? "") + delta.text;
      } else if (delta.toolUse?.input !== undefined) {
        state.input += delta.toolUse.input;
      } else if (delta.reasoningContent) {
        const { redactedContent, signature, text } = delta.reasoningContent;
        if (text !== undefined) state.thinking = (state.thinking ?? "") + text;
        if (signature !== undefined) state.signature = signature;
        if (redactedContent) state.redacted.push(redactedContent);
      }
    }
  }

  return {
    content: [...blocks.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, state]) => finishBlock(state))
      .filter((block): block is Block => block !== undefined),
    role: "assistant",
  };
}
