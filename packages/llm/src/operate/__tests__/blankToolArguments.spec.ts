import { describe, expect, it, vi } from "vitest";

import { Toolkit } from "../../tools/Toolkit.class.js";
import { LlmTool } from "../../types/LlmTool.interface.js";
import {
  LlmStreamChunk,
  LlmStreamChunkType,
} from "../../types/LlmStreamChunk.interface.js";
import { anthropicAdapter } from "../adapters/AnthropicAdapter.js";
import { bedrockAdapter } from "../adapters/BedrockAdapter.js";
import { openAiAdapter } from "../adapters/OpenAiAdapter.js";

//
//
// Helpers
//

async function* streamOf(events: unknown[]): AsyncGenerator<unknown> {
  yield* events;
}

async function toolArguments(
  stream: AsyncIterable<LlmStreamChunk>,
): Promise<string[]> {
  const found: string[] = [];
  for await (const chunk of stream) {
    if (chunk.type === LlmStreamChunkType.ToolCall) {
      found.push(chunk.toolCall.arguments);
    }
  }
  return found;
}

//
//
// Tests
//

describe("Tool calls without arguments", () => {
  it("Anthropic streams {}", async () => {
    const client = {
      messages: {
        create: vi.fn(async () =>
          streamOf([
            {
              message: { content: [], model: "m", role: "assistant" },
              type: "message_start",
            },
            {
              content_block: {
                id: "t1",
                input: {},
                name: "list",
                type: "tool_use",
              },
              index: 0,
              type: "content_block_start",
            },
            {
              delta: { partial_json: "", type: "input_json_delta" },
              index: 0,
              type: "content_block_delta",
            },
            { index: 0, type: "content_block_stop" },
            { delta: { stop_reason: "tool_use" }, type: "message_delta" },
            { type: "message_stop" },
          ]),
        ),
      },
    };
    const stream = anthropicAdapter.executeStreamRequest(client, {
      messages: [],
      model: "m",
    });
    expect(await toolArguments(stream)).toEqual(["{}"]);
  });

  it("Bedrock streams {}", async () => {
    const client = {
      send: vi.fn(async () => ({
        stream: streamOf([
          { messageStart: { role: "assistant" } },
          {
            contentBlockStart: {
              contentBlockIndex: 0,
              start: { toolUse: { name: "list", toolUseId: "t1" } },
            },
          },
          { contentBlockStop: { contentBlockIndex: 0 } },
          { messageStop: { stopReason: "tool_use" } },
        ]),
      })),
    };
    const stream = bedrockAdapter.executeStreamRequest(client, {
      messages: [],
      modelId: "m",
    });
    expect(await toolArguments(stream)).toEqual(["{}"]);
  });

  it("OpenAI streams {}", async () => {
    const item = {
      call_id: "c1",
      id: "f1",
      name: "list",
      type: "function_call",
    };
    const client = {
      responses: {
        create: vi.fn(async () =>
          streamOf([
            { item, output_index: 0, type: "response.output_item.added" },
            {
              item: { ...item, arguments: "" },
              output_index: 0,
              type: "response.output_item.done",
            },
            {
              response: { output: [{ ...item, arguments: "" }] },
              type: "response.completed",
            },
          ]),
        ),
      },
    };
    const stream = openAiAdapter.executeStreamRequest(client, {
      input: [],
      model: "m",
    });
    expect(await toolArguments(stream)).toEqual(["{}"]);
  });

  it.each(["", "  "])("Toolkit reads %j as {}", async (args) => {
    const call = vi.fn();
    const message = vi.fn(() => "Listing");
    const tool: LlmTool = {
      call,
      description: "List",
      message,
      name: "list",
      parameters: { type: "object" },
      type: "function",
    };
    await new Toolkit([tool]).call({ arguments: args, name: "list" });
    expect(call).toHaveBeenCalledWith({});
    expect(message).toHaveBeenCalledWith({}, { name: "list" });
  });
});
