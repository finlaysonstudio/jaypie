import { beforeEach, describe, expect, it, vi } from "vitest";

import { OperateLoop } from "../OperateLoop.js";
import { StreamLoop } from "../StreamLoop.js";
import { AnthropicAdapter } from "../adapters/AnthropicAdapter.js";
import { BedrockAdapter } from "../adapters/BedrockAdapter.js";
import { FireworksAdapter } from "../adapters/FireworksAdapter.js";
import { GoogleAdapter } from "../adapters/GoogleAdapter.js";
import { MetaAdapter } from "../adapters/MetaAdapter.js";
import { MistralAdapter } from "../adapters/MistralAdapter.js";
import { OpenAiAdapter } from "../adapters/OpenAiAdapter.js";
import { OpenRouterAdapter } from "../adapters/OpenRouterAdapter.js";
import { ProviderAdapter } from "../adapters/ProviderAdapter.interface.js";
import { XaiAdapter } from "../adapters/XaiAdapter.js";
import { Toolkit } from "../../tools/Toolkit.class.js";
import {
  LlmExchangeEnvelope,
  LlmHistory,
} from "../../types/LlmProvider.interface.js";

//
//
// Mock
//

vi.mock("@jaypie/logger", () => ({
  log: {
    debug: vi.fn(),
    lib: vi.fn(() => ({
      debug: vi.fn(),
      error: vi.fn(),
      trace: Object.assign(vi.fn(), { var: vi.fn() }),
      var: vi.fn(),
      warn: vi.fn(),
    })),
    tally: vi.fn(),
    warn: vi.fn(),
  },
}));

//
//
// Fixtures
//
// Turn 1 reasons and calls two tools in parallel, turn 2 reasons and calls
// one, turn 3 answers. Each provider supplies the wire shape of a turn on
// both transports and reads the conversation back off the sent request.
//

type Item = Record<string, any>;

const INSTRUCTIONS = "Answer briefly.";
const PROMPT = "Look it up";
const SYSTEM = "You look things up.";

const TURNS = [
  { calls: ["c1", "c2"], think: "think one" },
  { calls: ["c3"], think: "think two" },
  { calls: [], think: "" },
];

interface Provider {
  adapter: () => ProviderAdapter;
  /** Assistant turns as the provider must receive them back */
  assistant: (turn: number) => Item[];
  client: (reply: (body: Item) => number) => unknown;
  /** Conversation items as sent */
  conversation: (body: Item) => Item[];
  isAssistant: (item: Item) => boolean;
}

async function* iterate(events: Item[]): AsyncGenerator<Item> {
  for (const event of events) yield structuredClone(event);
}

const args = (id: string) => ({ id });

//
// Anthropic
//

function anthropicContent(turn: number): Item[] {
  const { calls, think } = TURNS[turn];
  if (calls.length === 0) return [{ text: "done", type: "text" }];
  return [
    { signature: `sig ${think}`, thinking: think, type: "thinking" },
    { data: `redacted ${think}`, type: "redacted_thinking" },
    { text: `before`, type: "text" },
    ...calls.map((id) => ({
      id,
      input: args(id),
      name: "lookup",
      type: "tool_use",
    })),
  ];
}

function anthropicEvents(turn: number): Item[] {
  const content = anthropicContent(turn);
  return [
    {
      message: {
        content: [],
        model: "m",
        role: "assistant",
        usage: { input_tokens: 1, output_tokens: 1 },
      },
      type: "message_start",
    },
    ...content.flatMap((block, index) => {
      const start = { index, type: "content_block_start" };
      const delta = (value: Item) => ({
        delta: value,
        index,
        type: "content_block_delta",
      });
      const stop = { index, type: "content_block_stop" };
      switch (block.type) {
        case "redacted_thinking":
          return [{ ...start, content_block: block }, stop];
        case "text":
          return [
            { ...start, content_block: { text: "", type: "text" } },
            delta({ text: block.text, type: "text_delta" }),
            stop,
          ];
        case "thinking":
          return [
            {
              ...start,
              content_block: { signature: "", thinking: "", type: "thinking" },
            },
            delta({ thinking: block.thinking, type: "thinking_delta" }),
            delta({ signature: block.signature, type: "signature_delta" }),
            stop,
          ];
        default:
          return [
            { ...start, content_block: { ...block, input: {} } },
            delta({
              partial_json: JSON.stringify(block.input),
              type: "input_json_delta",
            }),
            stop,
          ];
      }
    }),
    {
      delta: {
        stop_reason: TURNS[turn].calls.length ? "tool_use" : "end_turn",
      },
      type: "message_delta",
      usage: { output_tokens: 2 },
    },
    { type: "message_stop" },
  ];
}

const ANTHROPIC: Provider = {
  adapter: () => new AnthropicAdapter(),
  assistant: (turn) => [{ content: anthropicContent(turn), role: "assistant" }],
  client: (reply) => ({
    messages: {
      create: async (body: Item) => iterate(anthropicEvents(reply(body))),
    },
  }),
  conversation: (body) => body.messages,
  isAssistant: (item) => item.role === "assistant",
};

//
// Bedrock
//

function bedrockContent(turn: number): Item[] {
  const { calls, think } = TURNS[turn];
  if (calls.length === 0) return [{ text: "done" }];
  return [
    {
      reasoningContent: {
        reasoningText: { signature: `sig ${think}`, text: think },
      },
    },
    {
      reasoningContent: { redactedContent: new Uint8Array([turn, 200, 3]) },
    },
    { text: `before` },
    ...calls.map((id) => ({
      toolUse: { input: args(id), name: "lookup", toolUseId: id },
    })),
  ];
}

function bedrockEvents(turn: number): Item[] {
  return [
    ...bedrockContent(turn).flatMap((block, contentBlockIndex) => {
      const delta = (value: Item) => ({
        contentBlockDelta: { contentBlockIndex, delta: value },
      });
      const stop = { contentBlockStop: { contentBlockIndex } };
      if (block.toolUse) {
        const { input, ...toolUse } = block.toolUse;
        return [
          { contentBlockStart: { contentBlockIndex, start: { toolUse } } },
          delta({ toolUse: { input: JSON.stringify(input) } }),
          stop,
        ];
      }
      if (block.reasoningContent?.reasoningText) {
        const { signature, text } = block.reasoningContent.reasoningText;
        return [
          delta({ reasoningContent: { text } }),
          delta({ reasoningContent: { signature } }),
          stop,
        ];
      }
      return [delta(block), stop];
    }),
    {
      messageStop: {
        stopReason: TURNS[turn].calls.length ? "tool_use" : "end_turn",
      },
    },
  ];
}

const BEDROCK: Provider = {
  adapter: () => new BedrockAdapter(),
  assistant: (turn) => [{ content: bedrockContent(turn), role: "assistant" }],
  client: (reply) => ({
    send: async (command: { constructor: { name: string }; input: Item }) => {
      const turn = reply(command.input);
      if (command.constructor.name.includes("Stream")) {
        // structuredClone keeps Uint8Array
        return { stream: iterate(bedrockEvents(turn)) };
      }
      return {
        output: {
          message: { content: bedrockContent(turn), role: "assistant" },
        },
        stopReason: TURNS[turn].calls.length ? "tool_use" : "end_turn",
      };
    },
  }),
  conversation: (body) => body.messages,
  isAssistant: (item) => item.role === "assistant",
};

//
// Chat Completions (Fireworks, Mistral, OpenRouter)
//

function chatCalls(turn: number): Item[] {
  return TURNS[turn].calls.map((id) => ({
    function: { arguments: JSON.stringify(args(id)), name: "lookup" },
    id,
    type: "function",
  }));
}

function chatProvider({
  adapter,
  deltas,
  message,
  replay,
}: {
  adapter: () => ProviderAdapter;
  /** Streamed deltas that carry the reasoning and text of a tool turn */
  deltas: (turn: number) => Item[];
  /** Reasoning and content fields of a non-streamed tool turn */
  message: (turn: number) => Item;
  /** Reasoning and content fields expected back on the wire */
  replay: (turn: number) => Item;
}): Provider {
  const chunk = (delta: Item, finish_reason: string | null = null) => ({
    choices: [{ delta, finish_reason, index: 0 }],
  });
  return {
    adapter,
    assistant: (turn) => [
      { role: "assistant", ...replay(turn), tool_calls: chatCalls(turn) },
    ],
    client: (reply) => ({
      chatCompletion: async (body: Item) => {
        const turn = reply(body);
        const calls = chatCalls(turn);
        return {
          choices: [
            {
              finishReason: calls.length ? "tool_calls" : "stop",
              message: calls.length
                ? {
                    role: "assistant",
                    ...message(turn),
                    tool_calls: calls,
                    toolCalls: calls,
                  }
                : { content: "done", role: "assistant" },
            },
          ],
        };
      },
      streamChatCompletion: (body: Item) => {
        const turn = reply(body);
        const calls = chatCalls(turn);
        if (calls.length === 0) {
          return iterate([chunk({ content: "done" }), chunk({}, "stop")]);
        }
        return iterate([
          ...deltas(turn).map((delta) => chunk(delta)),
          ...calls.flatMap((call, index) => [
            chunk({
              tool_calls: [
                { ...call, function: { arguments: "", name: "lookup" }, index },
              ],
            }),
            chunk({
              tool_calls: [
                { function: { arguments: call.function.arguments }, index },
              ],
            }),
          ]),
          chunk({}, "tool_calls"),
        ]);
      },
    }),
    conversation: (body) => body.messages,
    isAssistant: (item) => item.role === "assistant",
  };
}

const halves = (text: string) => [text.slice(0, 4), text.slice(4)];

const FIREWORKS = chatProvider({
  adapter: () => new FireworksAdapter(),
  deltas: (turn) => [
    ...halves(TURNS[turn].think).map((text) => ({ reasoning_content: text })),
    { content: "before" },
  ],
  message: (turn) => ({
    content: "before",
    reasoning_content: TURNS[turn].think,
  }),
  replay: (turn) => ({
    content: "before",
    reasoning_content: TURNS[turn].think,
  }),
});

const mistralContent = (turn: number) => [
  {
    closed: true,
    thinking: [{ text: TURNS[turn].think, type: "text" }],
    type: "thinking",
  },
  { text: "before", type: "text" },
];

const MISTRAL = chatProvider({
  adapter: () => new MistralAdapter(),
  deltas: (turn) => [
    { content: [mistralContent(turn)[0]] },
    { content: "before" },
  ],
  message: (turn) => ({ content: mistralContent(turn) }),
  replay: (turn) => ({ content: mistralContent(turn) }),
});

const openRouterDetails = (turn: number) => [
  {
    format: "anthropic-claude-v1",
    index: 0,
    signature: `sig ${TURNS[turn].think}`,
    text: TURNS[turn].think,
    type: "reasoning.text",
  },
  {
    data: `encrypted ${TURNS[turn].think}`,
    format: "google-gemini-v1",
    id: TURNS[turn].calls[0],
    index: 1,
    type: "reasoning.encrypted",
  },
];

const OPENROUTER = chatProvider({
  adapter: () => new OpenRouterAdapter(),
  deltas: (turn) => {
    const [{ signature, ...text }, encrypted] = openRouterDetails(
      turn,
    ) as Item[] as [Item, Item];
    return [
      ...halves(TURNS[turn].think).map((half) => ({
        reasoning: half,
        reasoning_details: [{ ...text, text: half }],
      })),
      {
        reasoning_details: [
          {
            format: text.format,
            index: 0,
            signature,
            type: "reasoning.text",
          },
        ],
      },
      { content: "before", reasoning_details: [encrypted] },
    ];
  },
  message: (turn) => ({
    content: "before",
    reasoning: TURNS[turn].think,
    reasoning_details: openRouterDetails(turn),
  }),
  replay: (turn) => ({
    content: "before",
    reasoning_details: openRouterDetails(turn),
  }),
});

//
// Google
//

function googleParts(turn: number): Item[] {
  const { calls, think } = TURNS[turn];
  if (calls.length === 0) return [{ text: "done" }];
  return [
    { text: think, thought: true },
    { text: "before" },
    // Gemini signs only the first call of a parallel batch
    ...calls.map((id, index) => ({
      functionCall: { args: args(id), id, name: "lookup" },
      ...(index === 0 ? { thoughtSignature: `sig ${think}` } : {}),
    })),
  ];
}

const GOOGLE: Provider = {
  adapter: () => new GoogleAdapter(),
  assistant: (turn) => [{ parts: googleParts(turn), role: "model" }],
  client: (reply) => ({
    models: {
      generateContentStream: async (body: Item) => {
        const parts = googleParts(reply(body));
        return iterate(
          parts.map((part, index) => ({
            candidates: [
              {
                content: { parts: [part], role: "model" },
                ...(index === parts.length - 1 ? { finishReason: "STOP" } : {}),
              },
            ],
          })),
        );
      },
    },
  }),
  conversation: (body) => body.contents,
  isAssistant: (item) => item.role === "model",
};

//
// OpenAI Responses (OpenAI, Meta, xAI)
//

function openAiOutput(turn: number): Item[] {
  const { calls, think } = TURNS[turn];
  const message = (text: string, phase: string) => ({
    content: [{ text, type: "output_text" }],
    id: `msg_${turn}`,
    phase,
    role: "assistant",
    type: "message",
  });
  if (calls.length === 0) return [message("done", "final_answer")];
  return [
    {
      encrypted_content: `encrypted ${think}`,
      id: `rs_${turn}`,
      summary: [{ text: think, type: "summary_text" }],
      type: "reasoning",
    },
    message("before", "commentary"),
    ...calls.map((id) => ({
      arguments: JSON.stringify(args(id)),
      call_id: id,
      id: `fc_${id}`,
      name: "lookup",
      type: "function_call",
    })),
  ];
}

const openAiProvider = (adapter: () => ProviderAdapter): Provider => ({
  adapter,
  assistant: openAiOutput,
  client: (reply) => ({
    responses: {
      create: async (body: Item) => {
        const output = openAiOutput(reply(body));
        return iterate([
          ...output.flatMap((item, output_index) => [
            { item, output_index, type: "response.output_item.added" },
            ...(item.type === "function_call"
              ? [
                  {
                    delta: item.arguments,
                    output_index,
                    type: "response.function_call_arguments.delta",
                  },
                ]
              : []),
            { item, output_index, type: "response.output_item.done" },
          ]),
          {
            response: { output, status: "completed" },
            type: "response.completed",
          },
        ]);
      },
    },
  }),
  conversation: (body) => body.input,
  isAssistant: (item) =>
    item.role === "assistant" ||
    item.type === "reasoning" ||
    item.type === "function_call",
});

const PROVIDERS: [string, Provider][] = [
  ["Anthropic", ANTHROPIC],
  ["Bedrock", BEDROCK],
  ["Fireworks", FIREWORKS],
  ["Google", GOOGLE],
  ["Meta", openAiProvider(() => new MetaAdapter())],
  ["Mistral", MISTRAL],
  ["OpenAI", openAiProvider(() => new OpenAiAdapter())],
  ["OpenRouter", OPENROUTER],
  ["xAI", openAiProvider(() => new XaiAdapter())],
];

//
//
// Harness
//

const call = vi.fn();

/** `external` parks the loop on `lookup` instead of calling it */
function toolkit({ external = false } = {}): Toolkit {
  return new Toolkit([
    {
      ...(external ? { external: true } : { call }),
      description: "Look something up",
      name: "lookup",
      parameters: { properties: { id: { type: "string" } }, type: "object" },
      type: "function",
    } as never,
  ]);
}

type LoopName = "operate" | "stream";

/**
 * Run a loop on a real adapter with a scripted client. Returns every request
 * body sent and the parked envelope, when the run parks.
 */
async function run({
  external,
  history,
  loop,
  model,
  onRequest,
  provider,
  resume,
  start = 0,
}: {
  external?: boolean;
  history?: LlmHistory;
  loop: LoopName;
  model?: string;
  /** Inspect a request before it is answered; throw to reject it */
  onRequest?: (body: Item) => void;
  provider: Provider;
  resume?: { exchange: LlmExchangeEnvelope; results: Item[] };
  start?: number;
}): Promise<{
  exchange?: LlmExchangeEnvelope;
  response?: Item;
  sent: Item[];
}> {
  const sent: Item[] = [];
  let turn = start;
  const client = provider.client((body) => {
    sent.push(structuredClone(body));
    onRequest?.(body);
    return turn++;
  });
  let exchange: LlmExchangeEnvelope | undefined;
  const options = {
    history,
    instructions: INSTRUCTIONS,
    model,
    onExchange: (envelope: LlmExchangeEnvelope) => {
      exchange = envelope;
    },
    resume: resume as never,
    system: SYSTEM,
    tools: toolkit({ external }),
    turns: 6,
  };
  const input = resume ? (undefined as never) : PROMPT;
  const config = { adapter: provider.adapter(), client };
  if (loop === "operate") {
    const response = await new OperateLoop(config).execute(input, options);
    return {
      exchange: response.exchange,
      response: response as unknown as Item,
      sent,
    };
  }
  for await (const chunk of new StreamLoop(config).execute(input, options)) {
    void chunk;
  }
  return { exchange, sent };
}

//
//
// Tests
//

describe("Reasoning round trip", () => {
  beforeEach(() => {
    call.mockReset();
    call.mockImplementation(async ({ id }: { id: string }) => ({ found: id }));
  });

  it.each(["operate", "stream"] as LoopName[])(
    "Sends each result directly after its call on Meta (%s)",
    async (loop) => {
      const { sent } = await run({
        loop,
        provider: openAiProvider(() => new MetaAdapter()),
      });
      const ids = (sent[2].input as Item[])
        .filter(({ call_id }) => call_id)
        .map(({ call_id, type }) => `${type} ${call_id}`);
      expect(ids).toEqual(
        ["c1", "c2", "c3"].flatMap((id) => [
          `function_call ${id}`,
          `function_call_output ${id}`,
        ]),
      );
    },
  );

  describe.each(PROVIDERS)("%s", (_name, provider) => {
    const assistantItems = (body: Item) =>
      provider.conversation(body).filter(provider.isAssistant);
    const resultIds = (body: Item) =>
      [
        ...JSON.stringify(provider.conversation(body)).matchAll(
          /found\\*":\\*"(c\d)/g,
        ),
      ].map(([, id]) => id);

    describe.each(["operate", "stream"] as LoopName[])("%s", (loop) => {
      it("Sends each tool turn back whole, once, in order", async () => {
        const { sent } = await run({ loop, provider });
        expect(sent).toHaveLength(TURNS.length);
        expect(assistantItems(sent[1])).toEqual(provider.assistant(0));
        expect(assistantItems(sent[2])).toEqual([
          ...provider.assistant(0),
          ...provider.assistant(1),
        ]);
        expect(resultIds(sent[2])).toEqual(["c1", "c2", "c3"]);
      });

      it("Only appends to the conversation", async () => {
        const { sent } = await run({ loop, provider });
        for (let index = 1; index < sent.length; index++) {
          const previous = provider.conversation(sent[index - 1]);
          expect(
            provider.conversation(sent[index]).slice(0, previous.length),
          ).toEqual(previous);
        }
      });

      it("Sends the instructions exactly once on every request", async () => {
        const { sent } = await run({ loop, provider });
        for (const body of sent) {
          const text = JSON.stringify({
            instructions: body.instructions,
            messages: provider.conversation(body),
          });
          expect(text.split(INSTRUCTIONS)).toHaveLength(2);
        }
      });

      it("Survives a park, serialization, and resume", async () => {
        const whole = await run({ loop, provider });
        const parked = await run({ external: true, loop, provider });
        expect(parked.sent).toHaveLength(1);
        const exchange = JSON.parse(JSON.stringify(parked.exchange));
        const { sent } = await run({
          loop,
          provider,
          resume: {
            exchange,
            results: ["c1", "c2"].map((id) => ({
              output: { found: id },
              xid: id,
            })),
          },
          start: 1,
        });
        expect(sent).toHaveLength(2);
        expect(provider.conversation(sent[0])).toEqual(
          provider.conversation(whole.sent[1]),
        );
        expect(provider.conversation(sent[1])).toEqual(
          provider.conversation(whole.sent[2]),
        );
      });

      it("Rebuilds without another model's reasoning on resume", async () => {
        const parked = await run({
          external: true,
          loop,
          model: "model-one",
          provider,
        });
        const { sent } = await run({
          loop,
          model: "model-two",
          provider,
          resume: {
            exchange: parked.exchange!,
            results: ["c1", "c2"].map((id) => ({
              output: { found: id },
              xid: id,
            })),
          },
          start: 1,
        });
        const text = JSON.stringify(provider.conversation(sent[0]));
        expect(text).not.toContain("encrypted think");
        expect(text).not.toContain('"think one"');
        // Both calls still precede both results
        expect(resultIds(sent[0])).toEqual(["c1", "c2"]);
        expect(text.lastIndexOf('lookup"')).toBeGreaterThan(-1);
      });
    });

    it("Keeps native turns out of the returned history", async () => {
      const { response } = await run({ loop: "operate", provider });
      const calls = response!.history.filter(
        ({ type }: Item) => type === "function_call",
      );
      expect(calls).toHaveLength(3);
      for (const item of calls) expect(item).not.toHaveProperty("nativeTurn");
    });

    it("Omits earlier calls' reasoning from a new call", async () => {
      const { response } = await run({ loop: "operate", provider });
      const { sent } = await run({
        history: response!.history,
        loop: "operate",
        provider,
        start: 2,
      });
      const text = JSON.stringify(provider.conversation(sent[0]));
      expect(text).not.toContain("encrypted think");
      expect(text).not.toContain("fc_c1");
      expect(resultIds(sent[0])).toEqual(["c1", "c2", "c3"]);
    });
  });

  //
  // Provider rules
  //

  it.each(["operate", "stream"] as LoopName[])(
    "Groups parallel Anthropic results in one user message (%s)",
    async (loop) => {
      const { sent } = await run({ loop, provider: ANTHROPIC });
      expect(sent[2].messages.map(({ role }: Item) => role)).toEqual([
        "user",
        "assistant",
        "user",
        "assistant",
        "user",
      ]);
      expect(
        sent[2].messages[2].content.map(({ tool_use_id }: Item) => tool_use_id),
      ).toEqual(["c1", "c2"]);
    },
  );

  it.each(["operate", "stream"] as LoopName[])(
    "Marks a failed Anthropic tool result (%s)",
    async (loop) => {
      call.mockRejectedValueOnce(new Error("exploded"));
      const { sent } = await run({ loop, provider: ANTHROPIC });
      const [failed, succeeded] = sent[1].messages[2].content;
      expect(failed).toMatchObject({ is_error: true, tool_use_id: "c1" });
      expect(succeeded).not.toHaveProperty("is_error");
    },
  );

  it.each(["operate", "stream"] as LoopName[])(
    "Matches Gemini responses to calls by id (%s)",
    async (loop) => {
      const { sent } = await run({ loop, provider: GOOGLE });
      expect(
        sent[1].contents[2].parts.map(
          ({ functionResponse }: Item) => functionResponse.id,
        ),
      ).toEqual(["c1", "c2"]);
    },
  );

  it.each(["operate", "stream"] as LoopName[])(
    "Wraps a non-object tool result for Gemini (%s)",
    async (loop) => {
      call.mockResolvedValue([1, 2]);
      const { sent } = await run({ loop, provider: GOOGLE });
      expect(sent[1].contents[2].parts[0].functionResponse.response).toEqual({
        result: [1, 2],
      });
    },
  );

  describe.each([
    ["Anthropic", ANTHROPIC, "thinking"],
    ["Bedrock", BEDROCK, "reasoningContent"],
  ] as [string, Provider, string][])(
    "Rejected thinking on %s",
    (_name, provider, marker) => {
      it.each(["operate", "stream"] as LoopName[])(
        "Drops all thinking and retries (%s)",
        async (loop) => {
          let rejections = 0;
          const { sent } = await run({
            loop,
            onRequest: (body) => {
              if (JSON.stringify(body.messages).includes("think one")) {
                rejections++;
                throw Object.assign(
                  new Error(
                    "messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation.",
                  ),
                  { name: "ValidationException", status: 400 },
                );
              }
            },
            provider,
          });
          expect(rejections).toBe(1);
          const last = sent[sent.length - 1];
          expect(JSON.stringify(last.messages[1])).not.toContain(marker);
          expect(resultIdsOf(last)).toEqual(["c1", "c2", "c3"]);
        },
      );
    },
  );
});

function resultIdsOf(body: Item): string[] {
  return [
    ...JSON.stringify(body.messages).matchAll(/found\\*":\\*"(c\d)/g),
  ].map(([, id]) => id);
}
