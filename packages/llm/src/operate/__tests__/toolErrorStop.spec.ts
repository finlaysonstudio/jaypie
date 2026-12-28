import { describe, expect, it, vi } from "vitest";

import {
  LlmExchangeEnvelope,
  LlmOperateOptions,
  LlmResponseErrorReason,
  LlmResponseStatus,
} from "../../types/LlmProvider.interface.js";
import { LlmStreamChunkType } from "../../types/LlmStreamChunk.interface.js";
import { LlmTool } from "../../types/LlmTool.interface.js";
import { MAX_CONSECUTIVE_TOOL_ERRORS, OperateLoop } from "../OperateLoop.js";
import { StreamLoop } from "../StreamLoop.js";
import { AnthropicAdapter } from "../adapters/AnthropicAdapter.js";

//
//
// Fixtures
//

const MODEL = "claude-haiku-5-5";
const TURNS = 12;

const broken: LlmTool = {
  call: () => {
    throw new Error("Broken");
  },
  description: "broken",
  name: "broken",
  parameters: { properties: {}, type: "object" },
  type: "function",
};

async function* streamOf(events: unknown[]): AsyncGenerator<unknown> {
  yield* events;
}

/** Client that calls the broken tool on every turn */
function brokenClient() {
  let turn = 0;
  const create = vi.fn(async () =>
    streamOf([
      {
        message: {
          content: [],
          model: MODEL,
          role: "assistant",
          usage: { input_tokens: 1, output_tokens: 1 },
        },
        type: "message_start",
      },
      {
        content_block: {
          id: `t${++turn}`,
          input: {},
          name: "broken",
          type: "tool_use",
        },
        index: 0,
        type: "content_block_start",
      },
      { index: 0, type: "content_block_stop" },
      {
        delta: { stop_reason: "tool_use" },
        type: "message_delta",
        usage: { output_tokens: 1 },
      },
      { type: "message_stop" },
    ]),
  );
  return { client: { messages: { create } }, create };
}

const options: LlmOperateOptions = {
  model: MODEL,
  tools: [broken],
  turns: TURNS,
};

//
//
// Tests
//

describe("Consecutive tool errors", () => {
  it("Stops operate at the limit", async () => {
    const { client, create } = brokenClient();
    const { error, status } = await new OperateLoop({
      adapter: new AnthropicAdapter(),
      client,
    }).execute("Go", options);
    expect(create).toHaveBeenCalledTimes(MAX_CONSECUTIVE_TOOL_ERRORS);
    expect(error?.reason).toBe(LlmResponseErrorReason.ToolErrors);
    expect(status).toBe(LlmResponseStatus.Incomplete);
  });

  it("Stops stream at the limit", async () => {
    const { client, create } = brokenClient();
    let exchange: LlmExchangeEnvelope | undefined;
    const types: string[] = [];
    const loop = new StreamLoop({ adapter: new AnthropicAdapter(), client });
    for await (const { type } of loop.execute("Go", {
      ...options,
      onExchange: (envelope) => {
        exchange = envelope;
      },
    })) {
      types.push(type);
    }
    expect(create).toHaveBeenCalledTimes(MAX_CONSECUTIVE_TOOL_ERRORS);
    expect(types.at(-1)).toBe(LlmStreamChunkType.Done);
    expect(exchange?.response.error?.reason).toBe(
      LlmResponseErrorReason.ToolErrors,
    );
    expect(exchange?.response.status).toBe(LlmResponseStatus.Incomplete);
  });
});
