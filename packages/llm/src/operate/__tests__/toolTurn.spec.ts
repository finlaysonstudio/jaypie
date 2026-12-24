import type { ConverseStreamOutput } from "@aws-sdk/client-bedrock-runtime";
import { JsonObject } from "@jaypie/types";
import { describe, expect, it } from "vitest";

import { accumulateBedrockMessage } from "../../providers/bedrock/accumulateMessage.js";
import { accumulateChatTurn } from "../../providers/chatCompletionsTurn.js";
import { LlmHistory } from "../../types/LlmProvider.interface.js";
import { openAiAdapter } from "../adapters/OpenAiAdapter.js";
import {
  appendInstructions,
  dropRecordedReasoning,
  groupHistory,
  isRejectedReasoningError,
  parseCallArguments,
  stripNativeTurns,
  toNativeTurn,
} from "../toolTurn.js";

//
//
// Helpers
//

async function* streamOf<T>(events: T[]): AsyncGenerator<T> {
  yield* events;
}

const chat = (delta: unknown) => ({ choices: [{ delta }] }) as JsonObject;

const call = (call_id: string, extra = {}) => ({
  arguments: "{}",
  call_id,
  name: "find",
  type: "function_call",
  ...extra,
});

//
//
// Tests
//

describe("toolTurn", () => {
  describe("groupHistory", () => {
    const serving = { model: "m", provider: "p" };

    it("Keeps adjacent recorded turns apart", () => {
      const turn = (id: string) => toNativeTurn({ items: [id], ...serving });
      const groups = groupHistory(
        [
          call("c1", { nativeTurn: turn("a") }),
          call("c2"),
          call("c3", { nativeTurn: turn("b") }),
        ] as unknown as LlmHistory,
        serving,
      );
      expect(groups).toMatchObject([
        { calls: [{ call_id: "c1" }, { call_id: "c2" }], native: ["a"] },
        { calls: [{ call_id: "c3" }], native: ["b"] },
      ]);
    });

    it("Restores bytes after JSON", () => {
      const bytes = new Uint8Array([0, 200, 255]);
      const nativeTurn = toNativeTurn({ items: [{ bytes }], ...serving });
      const history = JSON.parse(JSON.stringify([call("c1", { nativeTurn })]));
      expect(groupHistory(history, serving)).toMatchObject([
        { native: [{ bytes }] },
      ]);
    });
  });

  describe("stripNativeTurns", () => {
    it("Leaves the source history alone", () => {
      const history = [
        call("c1", { nativeTurn: { items: [], model: "m", provider: "p" } }),
      ] as unknown as LlmHistory;
      expect(stripNativeTurns(history)).toEqual([call("c1")]);
      expect(history[0]).toHaveProperty("nativeTurn");
    });
  });

  describe("parseCallArguments", () => {
    it.each(["{broken", "[1]", "null", ""])("Reads %j as {}", (args) => {
      expect(parseCallArguments({ arguments: args })).toEqual({});
    });
  });

  describe("appendInstructions", () => {
    it("Skips tool results, repeats nothing, and spares the caller", () => {
      const content = [{ text: "Hi", type: "text" }];
      const messages = [
        { content, role: "user" },
        { content: [{ type: "tool_result" }], role: "user" },
      ];
      appendInstructions(messages, { instructions: "Be brief." });
      appendInstructions(messages, { instructions: "Be brief." });
      expect(messages[0].content).toEqual([
        { text: "Hi\n\nBe brief.", type: "text" },
      ]);
      expect(messages[1].content).toEqual([{ type: "tool_result" }]);
      expect(content).toEqual([{ text: "Hi", type: "text" }]);
    });

    it("Adds a text part to a prompt without one", () => {
      const messages = [{ parts: [{ inlineData: {} }], role: "user" }];
      appendInstructions(messages, { instructions: "Describe." });
      expect(messages[0].parts).toEqual([
        { inlineData: {} },
        { text: "Describe." },
      ]);
    });
  });

  describe("Rejected reasoning", () => {
    it.each([
      "messages.1.content.0: Invalid `signature` in `thinking` block",
      "`thinking` or `redacted_thinking` blocks in the latest assistant message cannot be modified",
      "Item 'fc_1' of type 'function_call' was provided without its required 'reasoning' item: 'rs_1'.",
      "Item with id 'rs_1' not found.",
    ])("Recognizes %s", (message) => {
      expect(isRejectedReasoningError(new Error(message))).toBe(true);
      expect(isRejectedReasoningError({ error: { message } })).toBe(true);
    });

    it.each(["prompt is too long", "thinking.budget_tokens is not supported"])(
      "Ignores %s",
      (message) => {
        expect(isRejectedReasoningError(new Error(message))).toBe(false);
      },
    );

    it("Drops Responses API reasoning from recorded turns", () => {
      const nativeTurn = {
        items: [{ id: "rs_1", type: "reasoning" }, call("c1", { id: "fc_1" })],
        model: "m",
        provider: "openai",
      };
      dropRecordedReasoning(
        [call("c1", { nativeTurn })] as unknown as LlmHistory,
        { adapter: openAiAdapter },
      );
      expect(nativeTurn.items).toEqual([call("c1")]);
    });
  });

  describe("accumulateChatTurn", () => {
    it("Joins pieces of one reasoning block and keeps the order", async () => {
      const turn = await accumulateChatTurn(
        streamOf([
          chat({
            reasoning_details: [
              { index: 0, text: "a", type: "reasoning.text" },
            ],
          }),
          chat({
            reasoning_details: [
              { index: 0, signature: "s", text: "b", type: "reasoning.text" },
            ],
          }),
          chat({
            reasoning_details: [
              { data: "x", index: 1, type: "reasoning.encrypted" },
              { data: "y", index: 1, type: "reasoning.encrypted" },
            ],
          }),
        ]),
      );
      expect(turn.reasoning_details).toEqual([
        { index: 0, signature: "s", text: "ab", type: "reasoning.text" },
        { data: "x", index: 1, type: "reasoning.encrypted" },
        { data: "y", index: 1, type: "reasoning.encrypted" },
      ]);
    });

    it("Keeps interleaved calls apart", async () => {
      const piece = (index: number, value: string, id?: string) => ({
        function: { arguments: value, ...(id ? { name: `do_${id}` } : {}) },
        id,
        index,
      });
      const turn = await accumulateChatTurn(
        streamOf([
          chat({ tool_calls: [piece(0, "{", "c1"), piece(1, "[", "c2")] }),
          // The id and name repeated, as some servers do
          chat({ tool_calls: [piece(0, "}", "c1"), piece(1, "]")] }),
        ]),
      );
      expect(turn.toolCalls).toMatchObject([
        { function: { arguments: "{}", name: "do_c1" }, id: "c1" },
        { function: { arguments: "[]", name: "do_c2" }, id: "c2" },
      ]);
    });

    it("Joins tool calls streamed without an index", async () => {
      const turn = await accumulateChatTurn(
        streamOf([
          chat({
            tool_calls: [{ function: { arguments: "{", name: "a" }, id: "c1" }],
          }),
          chat({ tool_calls: [{ function: { arguments: "}" } }] }),
          chat({
            tool_calls: [
              { function: { arguments: "{}", name: "b" }, id: "c2" },
            ],
          }),
        ]),
      );
      expect(turn.toolCalls).toEqual([
        {
          function: { arguments: "{}", name: "a" },
          id: "c1",
          type: "function",
        },
        {
          function: { arguments: "{}", name: "b" },
          id: "c2",
          type: "function",
        },
      ]);
    });
  });

  describe("accumulateBedrockMessage", () => {
    it("Keeps a signature that arrives without text", async () => {
      const delta = (contentBlockIndex: number, value: unknown) =>
        ({
          contentBlockDelta: { contentBlockIndex, delta: value },
        }) as ConverseStreamOutput;
      const { content } = await accumulateBedrockMessage(
        streamOf([
          delta(0, { reasoningContent: { signature: "s" } }),
          delta(1, { text: " " }),
          {
            contentBlockStart: {
              contentBlockIndex: 2,
              start: { toolUse: { name: "a", toolUseId: "c1" } },
            },
          } as ConverseStreamOutput,
        ]),
      );
      expect(content).toEqual([
        { reasoningContent: { reasoningText: { signature: "s", text: "" } } },
        { toolUse: { input: {}, name: "a", toolUseId: "c1" } },
      ]);
    });
  });
});
