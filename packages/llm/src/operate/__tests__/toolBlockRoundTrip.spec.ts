import { beforeEach, describe, expect, it, vi } from "vitest";

import { OperateLoop } from "../OperateLoop.js";
import { AnthropicAdapter } from "../adapters/AnthropicAdapter.js";
import { BedrockAdapter } from "../adapters/BedrockAdapter.js";
import { FireworksAdapter } from "../adapters/FireworksAdapter.js";
import { GoogleAdapter } from "../adapters/GoogleAdapter.js";
import { MistralAdapter } from "../adapters/MistralAdapter.js";
import { OpenAiAdapter } from "../adapters/OpenAiAdapter.js";
import { OpenRouterAdapter } from "../adapters/OpenRouterAdapter.js";
import { ProviderAdapter } from "../adapters/ProviderAdapter.interface.js";
import { Toolkit } from "../../tools/Toolkit.class.js";
import { LlmMessageRole } from "../../types/LlmProvider.interface.js";

//
//
// Mock
//

vi.mock("@jaypie/logger", () => ({
  log: {
    lib: vi.fn(() => ({
      debug: vi.fn(),
      error: vi.fn(),
      trace: Object.assign(vi.fn(), { var: vi.fn() }),
      var: vi.fn(),
      warn: vi.fn(),
    })),
    tally: vi.fn(),
  },
}));

//
//
// Fixtures
//

// The growth only shows from the third request on (issue #649)
const TOOL_TURNS = 4;
const RESULT = { items: [{ id: 1, name: "one" }] };

type Block = Record<string, unknown>;
type SentMessage = { content: Block[] | string; role: string };

const call = vi.fn();

function toolkit(): Toolkit {
  return new Toolkit([
    {
      call,
      description: "Look something up",
      name: "lookup",
      parameters: { properties: {}, type: "object" },
      type: "function",
    },
  ]);
}

function blocksOf(messages: SentMessage[]): Block[] {
  return messages.flatMap(({ content }) =>
    Array.isArray(content) ? content : [],
  );
}

const IMAGE_DATA = "AAAA";
const PROMPT = "Look it up";
const MULTIMODAL_INPUT = [
  {
    content: [
      { text: PROMPT, type: "input_text" },
      {
        image_url: `data:image/png;base64,${IMAGE_DATA}`,
        type: "input_image",
      },
    ],
    role: LlmMessageRole.User,
    type: "message",
  },
] as Parameters<OperateLoop["execute"]>[0];

/** Run the loop on a real adapter; return `messages` as sent on each request */
async function run({
  adapter,
  input = PROMPT,
  respond,
}: {
  adapter: ProviderAdapter;
  input?: Parameters<OperateLoop["execute"]>[0];
  respond: (turn: number) => unknown;
}): Promise<SentMessage[][]> {
  const sent: SentMessage[][] = [];
  const answer = async (_client: unknown, request: unknown) => {
    const { contents, input, messages } = request as Record<
      string,
      SentMessage[]
    >;
    sent.push(structuredClone(messages ?? input ?? contents));
    return respond(sent.length) as never;
  };
  vi.spyOn(adapter, "executeRequest").mockImplementation(answer);
  if (adapter.executeStreamedRequest) {
    adapter.executeStreamedRequest = answer;
  }
  const loop = new OperateLoop({ adapter, client: {} });
  await loop.execute(input, { tools: toolkit(), turns: TOOL_TURNS + 2 });
  return sent;
}

function respondAnthropic(turn: number) {
  const isTool = turn <= TOOL_TURNS;
  return {
    content: isTool
      ? [{ id: `t${turn}`, input: {}, name: "lookup", type: "tool_use" }]
      : [{ text: "done", type: "text" }],
    role: "assistant",
    stop_reason: isTool ? "tool_use" : "end_turn",
    usage: { input_tokens: 1, output_tokens: 1 },
  };
}

function respondBedrock(turn: number) {
  const isTool = turn <= TOOL_TURNS;
  return {
    output: {
      message: {
        content: isTool
          ? [{ toolUse: { input: {}, name: "lookup", toolUseId: `t${turn}` } }]
          : [{ text: "done" }],
        role: "assistant",
      },
    },
    stopReason: isTool ? "tool_use" : "end_turn",
    usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
  };
}

function respondChat(turn: number) {
  const isTool = turn <= TOOL_TURNS;
  return {
    choices: [
      {
        finishReason: isTool ? "tool_calls" : "stop",
        message: isTool
          ? {
              content: null,
              role: "assistant",
              toolCalls: [
                {
                  function: { arguments: "{}", name: "lookup" },
                  id: `t${turn}`,
                  type: "function",
                },
              ],
            }
          : { content: "done", role: "assistant" },
      },
    ],
  };
}

function respondGoogle(turn: number) {
  const part =
    turn <= TOOL_TURNS
      ? { functionCall: { args: {}, id: `t${turn}`, name: "lookup" } }
      : { text: "done" };
  return {
    candidates: [
      { content: { parts: [part], role: "model" }, finishReason: "STOP" },
    ],
  };
}

function respondOpenAi(turn: number) {
  return {
    output: [
      turn <= TOOL_TURNS
        ? {
            arguments: "{}",
            call_id: `t${turn}`,
            id: `fc_t${turn}`,
            name: "lookup",
            type: "function_call",
          }
        : {
            content: [{ text: "done", type: "output_text" }],
            role: "assistant",
            type: "message",
          },
    ],
  };
}

const PROVIDERS = [
  ["Anthropic", () => new AnthropicAdapter(), respondAnthropic],
  ["Bedrock", () => new BedrockAdapter(), respondBedrock],
  ["Fireworks", () => new FireworksAdapter(), respondChat],
  ["Google", () => new GoogleAdapter(), respondGoogle],
  ["Mistral", () => new MistralAdapter(), respondChat],
  ["OpenAI", () => new OpenAiAdapter(), respondOpenAi],
  ["OpenRouter", () => new OpenRouterAdapter(), respondChat],
] as [string, () => ProviderAdapter, (turn: number) => unknown][];

/** Characters added by each request after the first */
function growth(sent: SentMessage[][]): number[] {
  const sizes = sent.map((messages) => JSON.stringify(messages).length);
  return sizes.slice(1).map((size, index) => size - sizes[index]);
}

//
//
// Tests
//

describe("Tool block round trip (issue #649)", () => {
  beforeEach(() => {
    call.mockReset();
    call.mockResolvedValue(RESULT);
  });

  describe("Anthropic", () => {
    it("Resends native tool_use and tool_result blocks on every turn", async () => {
      const sent = await run({
        adapter: new AnthropicAdapter(),
        respond: respondAnthropic,
      });
      expect(sent).toHaveLength(TOOL_TURNS + 1);
      const blocks = blocksOf(sent[TOOL_TURNS]);
      expect(blocks).toHaveLength(TOOL_TURNS * 2);
      for (let turn = 1; turn <= TOOL_TURNS; turn++) {
        expect(blocks[(turn - 1) * 2]).toEqual({
          id: `t${turn}`,
          input: {},
          name: "lookup",
          type: "tool_use",
        });
        expect(blocks[(turn - 1) * 2 + 1]).toEqual({
          content: JSON.stringify(RESULT),
          tool_use_id: `t${turn}`,
          type: "tool_result",
        });
      }
    });

    it("Grows by a constant amount per turn", async () => {
      const sent = await run({
        adapter: new AnthropicAdapter(),
        respond: respondAnthropic,
      });
      expect(new Set(growth(sent)).size).toBe(1);
    });

    it("Keeps text and image input native across turns", async () => {
      const sent = await run({
        adapter: new AnthropicAdapter(),
        input: MULTIMODAL_INPUT,
        respond: respondAnthropic,
      });
      expect(sent[0][0].content).toMatchObject([
        { text: PROMPT, type: "text" },
        { type: "image" },
      ]);
      expect(sent[TOOL_TURNS][0]).toEqual(sent[0][0]);
    });
  });

  describe("Bedrock", () => {
    it("Resends native toolUse and toolResult blocks on every turn", async () => {
      const sent = await run({
        adapter: new BedrockAdapter(),
        respond: respondBedrock,
      });
      expect(sent).toHaveLength(TOOL_TURNS + 1);
      expect(sent[TOOL_TURNS][0]).toEqual(sent[0][0]);
      const blocks = blocksOf(sent[TOOL_TURNS].slice(1));
      expect(blocks.map((block) => Object.keys(block)[0])).toEqual(
        Array.from({ length: TOOL_TURNS }, () => [
          "toolUse",
          "toolResult",
        ]).flat(),
      );
    });

    it("Grows by a constant amount per turn", async () => {
      const sent = await run({
        adapter: new BedrockAdapter(),
        respond: respondBedrock,
      });
      expect(new Set(growth(sent)).size).toBe(1);
    });
  });

  describe.each(PROVIDERS)("%s", (name, createAdapter, respond) => {
    it("Keeps the text and image of the prompt on every turn", async () => {
      const sent = await run({
        adapter: createAdapter(),
        input: MULTIMODAL_INPUT,
        respond,
      });
      expect(sent).toHaveLength(TOOL_TURNS + 1);
      // Bedrock carries image bytes, which JSON renders by index
      const image = name === "Bedrock" ? '"bytes":{"0":0' : IMAGE_DATA;
      for (const messages of sent) {
        const text = JSON.stringify(messages);
        expect(text).toContain(`"${PROMPT}"`);
        expect(text).toContain(image);
      }
    });

    it("Sends a failed tool's error to the model", async () => {
      call.mockReset();
      call.mockRejectedValueOnce(new Error("lookup exploded"));
      call.mockResolvedValue(RESULT);
      const sent = await run({ adapter: createAdapter(), respond });
      expect(sent).toHaveLength(TOOL_TURNS + 1);
      expect(JSON.stringify(sent[0])).not.toContain("lookup exploded");
      expect(JSON.stringify(sent[1])).toContain("lookup exploded");
    });
  });
});
