import { describe, expect, it, vi } from "vitest";

import { Toolkit } from "../../tools/Toolkit.class.js";
import { LlmTool } from "../../types/LlmTool.interface.js";
import { OperateLoop } from "../OperateLoop.js";
import { StreamLoop } from "../StreamLoop.js";
import { AnthropicAdapter } from "../adapters/AnthropicAdapter.js";

//
//
// Fixtures
//

interface SentTool {
  cache_control?: unknown;
  name: string;
}

const tool = (name: string, call: LlmTool["call"] = () => "ok"): LlmTool => ({
  call,
  description: name,
  name,
  parameters: { properties: {}, type: "object" },
  type: "function",
});

async function* streamOf(events: unknown[]): AsyncGenerator<unknown> {
  yield* events;
}

/** Client that calls each named tool in turn, then answers. */
function clientCalling(names: string[]) {
  const sent: SentTool[][] = [];
  let turn = 0;
  const create = vi.fn(async (request: { tools?: SentTool[] }) => {
    sent.push(structuredClone(request.tools ?? []));
    const name = names[turn++];
    return streamOf([
      {
        message: {
          content: [],
          model: "claude-haiku-5-5",
          role: "assistant",
          usage: { input_tokens: 1, output_tokens: 1 },
        },
        type: "message_start",
      },
      {
        content_block: name
          ? { id: `t${turn}`, input: {}, name, type: "tool_use" }
          : { text: "Done", type: "text" },
        index: 0,
        type: "content_block_start",
      },
      { index: 0, type: "content_block_stop" },
      {
        delta: { stop_reason: name ? "tool_use" : "end_turn" },
        type: "message_delta",
        usage: { output_tokens: 1 },
      },
      { type: "message_stop" },
    ]);
  });
  return { client: { messages: { create } }, sent };
}

const namesOf = (sent: SentTool[][]) =>
  sent.map((tools) => tools.map(({ name }) => name));

const RUNNERS = {
  operate: async (client: unknown, options: object) => {
    await new OperateLoop({ adapter: new AnthropicAdapter(), client }).execute(
      "Go",
      options,
    );
  },
  stream: async (client: unknown, options: object) => {
    const loop = new StreamLoop({ adapter: new AnthropicAdapter(), client });
    for await (const chunk of loop.execute("Go", options)) void chunk;
  },
};

//
//
// Tests
//

describe.each(Object.entries(RUNNERS))("Tools between turns: %s", (_, run) => {
  it("Offers a tool added by extend on the next turn", async () => {
    const { client, sent } = clientCalling(["index", "found"]);
    const found = vi.fn(() => "ok");
    const toolkit: Toolkit = new Toolkit([
      tool("index", () => {
        toolkit.extend([tool("found", found)]);
        return "added";
      }),
    ]);
    await run(client, { model: "claude-haiku-5-5", tools: toolkit });
    expect(namesOf(sent)).toEqual([
      ["index"],
      ["index", "found"],
      ["index", "found"],
    ]);
    expect(found).toHaveBeenCalledTimes(1);
    // The cache marker follows the last tool
    expect(sent[1].map((t) => Boolean(t.cache_control))).toEqual([false, true]);
  });

  it("Limits each turn to activeTools while every tool stays callable", async () => {
    const { client, sent } = clientCalling(["index", "hidden"]);
    const hidden = vi.fn(() => "ok");
    const inHand = new Set(["index"]);
    const turns: number[] = [];
    await run(client, {
      activeTools: ({ turn }: { turn: number }) => {
        turns.push(turn);
        return ({ name }: LlmTool) => inHand.has(name);
      },
      model: "claude-haiku-5-5",
      tools: [
        tool("found"),
        tool("hidden", hidden),
        tool("index", () => {
          inHand.add("found");
          inHand.delete("index");
          return "added";
        }),
      ],
    });
    expect(turns).toEqual([1, 2, 3]);
    expect(namesOf(sent)).toEqual([["index"], ["found"], ["found"]]);
    expect(hidden).toHaveBeenCalledTimes(1);
  });

  it("Accepts filter criteria, undefined, and an empty selection", async () => {
    const { client, sent } = clientCalling(["read", "read"]);
    const choices = [{ readOnly: true }, undefined, () => false];
    await run(client, {
      activeTools: ({ turn }: { turn: number }) => choices[turn - 1],
      model: "claude-haiku-5-5",
      tools: [{ ...tool("read"), readOnly: true }, tool("write")],
    });
    expect(namesOf(sent)).toEqual([["read"], ["read", "write"], []]);
  });
});

describe("Exchange envelope", () => {
  it("Lists every tool offered across turns", async () => {
    const { client } = clientCalling(["index"]);
    const response = await new OperateLoop({
      adapter: new AnthropicAdapter(),
      client,
    }).execute("Go", {
      activeTools:
        ({ turn }) =>
        ({ name }) =>
          name === (turn === 1 ? "index" : "found"),
      model: "claude-haiku-5-5",
      onExchange: vi.fn(),
      tools: [tool("found"), tool("index"), tool("never")],
    });
    expect(response.exchange?.request.tools).toEqual(["index", "found"]);
  });

  it("Keeps the parked segment's tools on resume", async () => {
    const adapter = new AnthropicAdapter();
    const tools = [
      tool("found"),
      { ...tool("index"), call: undefined, external: true } as LlmTool,
    ];
    const activeTools =
      ({ turn }: { turn: number }) =>
      ({ name }: LlmTool) =>
        name === (turn === 1 ? "index" : "found");
    const { client, sent } = clientCalling(["index"]);
    const loop = new OperateLoop({ adapter, client });
    const options = {
      activeTools,
      model: "claude-haiku-5-5",
      onExchange: vi.fn(),
      tools,
    };
    const parked = await loop.execute("Go", options);
    const resumed = await loop.execute(undefined, {
      ...options,
      resume: {
        exchange: parked.exchange!,
        results: [{ output: "ok", xid: parked.pending![0].xid }],
      },
    });
    expect(namesOf(sent)).toEqual([["index"], ["found"]]);
    expect(resumed.exchange?.request.tools).toEqual(["index", "found"]);
  });
});
