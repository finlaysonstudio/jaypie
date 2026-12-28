import { describe, expect, it, vi } from "vitest";

import { Toolkit } from "../../tools/Toolkit.class.js";
import {
  LlmExchangeEnvelope,
  LlmHistory,
  LlmInputMessage,
  LlmMessageRole,
  LlmOperateOptions,
} from "../../types/LlmProvider.interface.js";
import { LlmTool } from "../../types/LlmTool.interface.js";
import { OperateLoop } from "../OperateLoop.js";
import { StreamLoop } from "../StreamLoop.js";
import { replayMessages } from "../addMessages.js";
import { AnthropicAdapter } from "../adapters/AnthropicAdapter.js";
import { BedrockAdapter } from "../adapters/BedrockAdapter.js";
import { FireworksAdapter } from "../adapters/FireworksAdapter.js";
import { GoogleAdapter } from "../adapters/GoogleAdapter.js";
import { MetaAdapter } from "../adapters/MetaAdapter.js";
import { MistralAdapter } from "../adapters/MistralAdapter.js";
import { OpenAiAdapter } from "../adapters/OpenAiAdapter.js";
import { OpenRouterAdapter } from "../adapters/OpenRouterAdapter.js";
import { XaiAdapter } from "../adapters/XaiAdapter.js";
import { RetryPolicy } from "../retry/index.js";

//
//
// Fixtures
//

const MODEL = "claude-haiku-5-5";

const look: LlmTool = {
  call: () => "ok",
  description: "look",
  name: "look",
  parameters: { properties: {}, type: "object" },
  type: "function",
};

const external = {
  ...look,
  call: undefined,
  external: true,
} as unknown as LlmTool;

const retryPolicy = new RetryPolicy({ initialDelayMs: 1, maxDelayMs: 1 });

async function* streamOf(events: unknown[]): AsyncGenerator<unknown> {
  yield* events;
}

/** Client that calls `look` for a number of turns, then answers. */
function clientCalling(toolTurns: number) {
  const sent: { content: unknown; role: string }[][] = [];
  const create = vi.fn(async (request: { messages: (typeof sent)[number] }) => {
    sent.push(structuredClone(request.messages));
    const calls = sent.length <= toolTurns;
    return streamOf([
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
        content_block: calls
          ? { id: `t${sent.length}`, input: {}, name: "look", type: "tool_use" }
          : { text: "Done", type: "text" },
        index: 0,
        type: "content_block_start",
      },
      { index: 0, type: "content_block_stop" },
      {
        delta: { stop_reason: calls ? "tool_use" : "end_turn" },
        type: "message_delta",
        usage: { output_tokens: 1 },
      },
      { type: "message_stop" },
    ]);
  });
  return { client: { messages: { create } }, sent };
}

const user = (content: string): LlmInputMessage => ({
  content,
  role: LlmMessageRole.User,
});

const userTexts = (history: LlmHistory = []) =>
  (history as LlmInputMessage[])
    .filter(({ role }) => role === LlmMessageRole.User)
    .map(({ content }) => content);

type Runner = (
  client: unknown,
  options: LlmOperateOptions,
) => Promise<LlmExchangeEnvelope | undefined>;

/** Run a loop with an instant retry policy and return its exchange */
const RUNNERS: Record<string, Runner> = {
  operate: async (client, options) => {
    const { exchange } = await new OperateLoop({
      adapter: new AnthropicAdapter(),
      client,
      retryPolicy,
    }).execute(options.resume ? undefined : "Go", options);
    return exchange;
  },
  stream: async (client, options) => {
    let exchange: LlmExchangeEnvelope | undefined;
    const loop = new StreamLoop({
      adapter: new AnthropicAdapter(),
      client,
      retryPolicy,
    });
    for await (const chunk of loop.execute(options.resume ? undefined : "Go", {
      ...options,
      onExchange: (envelope) => {
        exchange = envelope;
      },
    })) {
      void chunk;
    }
    return exchange;
  },
};

//
//
// Tests
//

describe.each(Object.entries(RUNNERS))(
  "Messages between turns: %s",
  (_, run) => {
    it("Adds a message after the previous turn's tool results", async () => {
      const { client, sent } = clientCalling(2);
      const added: LlmInputMessage = {
        content: "Also check the cellar",
        role: LlmMessageRole.User,
      };
      const messages = vi.fn(async ({ turn }: { turn: number }) =>
        turn === 2 ? [added] : undefined,
      );
      await run(client, { messages, model: MODEL, tools: [look] });

      expect(messages.mock.calls.map(([{ turn }]) => turn)).toEqual([1, 2, 3]);
      expect(sent[1].at(-1)).toMatchObject({
        content: "Also check the cellar",
        role: "user",
      });
      // The next request only appends to this one
      expect(sent[2].slice(0, sent[1].length)).toEqual(sent[1]);
    });

    it("Changes nothing for undefined or an empty array", async () => {
      const plain = clientCalling(1);
      await run(plain.client, { model: MODEL, tools: [look] });
      const asked = clientCalling(1);
      await run(asked.client, {
        messages: ({ turn }: { turn: number }) => (turn === 1 ? [] : undefined),
        model: MODEL,
        tools: [look],
      });
      expect(asked.sent).toEqual(plain.sent);
    });

    it("Keeps instructions on the original prompt", async () => {
      const { client, sent } = clientCalling(2);
      await run(client, {
        instructions: "Be brief",
        messages: ({ turn }: { turn: number }) => [user(`Added ${turn}`)],
        model: MODEL,
        tools: [look],
      });
      expect(sent[0]).toEqual([
        { content: "Go\n\nBe brief", role: "user" },
        { content: "Added 1", role: "user" },
      ]);
      expect(sent[1].at(-1)).toEqual({ content: "Added 2", role: "user" });
      expect(sent[1].slice(0, sent[0].length)).toEqual(sent[0]);
      expect(sent[2].slice(0, sent[1].length)).toEqual(sent[1]);
    });

    it("Does not ask again when a turn is retried", async () => {
      const { client, sent } = clientCalling(1);
      const create = client.messages.create;
      let failed = false;
      client.messages.create = vi.fn(async (request) => {
        if (sent.length === 1 && !failed) {
          failed = true;
          throw Object.assign(new Error("fetch failed"), {
            code: "ECONNRESET",
          });
        }
        return create(request);
      }) as unknown as typeof create;
      const queue = [user("Drained once")];
      const messages = vi.fn(({ turn }: { turn: number }) =>
        turn === 2 ? queue.splice(0) : undefined,
      );
      await run(client, { messages, model: MODEL, tools: [look] });
      expect(failed).toBe(true);
      expect(messages).toHaveBeenCalledTimes(2);
      expect(sent[1].at(-1)).toEqual({ content: "Drained once", role: "user" });
    });

    it("Records messages in the exchange and across a park and resume", async () => {
      const { client, sent } = clientCalling(2);
      const options = {
        instructions: "Be brief",
        messages: ({ turn }: { turn: number }) => [user(`Added ${turn}`)],
        model: MODEL,
      };
      // Turn 1 runs the tool; turn 2 parks at the same tool made external
      const toolkit = new Toolkit([look]);
      const parked = (await run(client, {
        ...options,
        hooks: {
          afterEachTool: () => {
            toolkit.extend([external]);
          },
        },
        tools: toolkit,
      }))!;
      expect(userTexts(parked.response.historyDelta)).toEqual([
        "Added 1",
        "Added 2",
      ]);

      await run(client, {
        ...options,
        resume: {
          exchange: JSON.parse(JSON.stringify(parked)),
          results: [{ output: "ok", xid: parked.pending!.calls[0].xid }],
        },
        tools: [external],
      });
      expect(sent[2].at(-1)).toEqual({ content: "Added 3", role: "user" });
      expect(sent[2].slice(0, sent[1].length)).toEqual(sent[1]);
    });

    it("Leaves the queue alone once aborted", async () => {
      const { client } = clientCalling(1);
      const messages = vi.fn();
      await run(client, {
        messages,
        model: MODEL,
        signal: AbortSignal.abort(),
      }).catch(() => undefined);
      expect(messages).not.toHaveBeenCalled();
    });
  },
);

it("Returns messages in history", async () => {
  const { client } = clientCalling(1);
  const { history } = await new OperateLoop({
    adapter: new AnthropicAdapter(),
    client,
  }).execute("Go", {
    messages: ({ turn }) => (turn === 2 ? [user("Hello")] : undefined),
    model: MODEL,
    tools: [look],
  });
  expect(
    history.map((item) => (item as { type?: string; content?: unknown }).type),
  ).toEqual([
    "message",
    "function_call",
    "function_call_output",
    "message",
    "message",
  ]);
  expect(history[3]).toMatchObject({ content: "Hello", role: "user" });
});

describe("Fallback", () => {
  it("Gives the next attempt what earlier attempts drained", async () => {
    const queue = [["a"], ["b"], ["c"]];
    const attempt = replayMessages(() => queue.shift()?.map(user));
    const texts = async (ask: ReturnType<typeof attempt>, turn: number) =>
      (await ask({ turn }))?.map(({ content }) => content);

    const first = attempt();
    expect(await texts(first, 1)).toEqual(["a"]);
    expect(await texts(first, 2)).toEqual(["b"]);
    const second = attempt();
    expect(await texts(second, 1)).toEqual(["a", "b", "c"]);
    expect(await texts(second, 2)).toEqual([]);
    expect(await texts(attempt(), 1)).toEqual(["a", "b", "c"]);
  });
});

describe("Adapters", () => {
  const history = [
    user("Go"),
    {
      arguments: "{}",
      call_id: "t1",
      id: "t1",
      name: "look",
      type: "function_call",
    },
    {
      call_id: "t1",
      name: "look",
      output: '"ok"',
      type: "function_call_output",
    },
    user("Added"),
  ] as unknown as LlmHistory;

  /** The items that follow the model's tool call */
  const afterCall = (adapter: {
    buildRequest: (request: never) => unknown;
    defaultModel: string;
  }) => {
    const request = adapter.buildRequest({
      messages: history,
      model: adapter.defaultModel,
    } as never) as Record<string, Record<string, unknown>[]>;
    return (request.messages ?? request.input ?? request.contents).slice(2);
  };

  it.each([
    AnthropicAdapter,
    FireworksAdapter,
    GoogleAdapter,
    MetaAdapter,
    OpenAiAdapter,
    OpenRouterAdapter,
    XaiAdapter,
  ])("%o sends the message after the tool result", (Adapter) => {
    const items = afterCall(new Adapter());
    expect(items).toHaveLength(2);
    expect(items[1]).toMatchObject({ role: "user" });
    expect(JSON.stringify(items[1])).toContain("Added");
  });

  it("Bedrock joins the message to the tool results", () => {
    expect(afterCall(new BedrockAdapter())).toEqual([
      {
        content: [
          expect.objectContaining({ toolResult: expect.anything() }),
          { text: "Added" },
        ],
        role: "user",
      },
    ]);
  });

  it("Mistral separates the message from the tool result", () => {
    expect(
      afterCall(new MistralAdapter()).map(({ content, role }) => [
        role,
        content,
      ]),
    ).toEqual([
      ["tool", '"ok"'],
      ["assistant", " "],
      ["user", "Added"],
    ]);
  });

  it("Bedrock keeps instructions in place when a merged request is rebuilt", () => {
    const adapter = new BedrockAdapter();
    const build = (messages: unknown) =>
      adapter.buildRequest({
        instructions: "Be brief",
        messages,
        model: adapter.defaultModel,
        promptCount: 1,
      } as never).messages;
    const first = build([user("Go"), user("Added")]);
    expect(first).toEqual([
      {
        content: [{ text: "Go\n\nBe brief" }, { text: "Added" }],
        role: "user",
      },
    ]);
    expect(build(structuredClone(first))).toEqual(first);
  });
});
