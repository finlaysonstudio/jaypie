import { beforeEach, describe, expect, it, vi } from "vitest";

import { OperateLoop } from "../OperateLoop.js";
import { StreamLoop } from "../StreamLoop.js";
import { BaseProviderAdapter } from "../adapters/index.js";
import { Toolkit } from "../../tools/Toolkit.class.js";
import {
  LlmError,
  LlmExchangeEnvelope,
  LlmOperateOptions,
  LlmResponseErrorReason,
} from "../../types/LlmProvider.interface.js";
import {
  LlmStreamChunk,
  LlmStreamChunkType,
} from "../../types/LlmStreamChunk.interface.js";
import { MAX_TURNS_ABSOLUTE_LIMIT } from "../../util/maxTurnsFromOptions.js";
import { ErrorCategory, ParsedResponse, StandardToolCall } from "../types.js";

//
//
// Mock
//

vi.mock("@jaypie/kit", () => ({
  JAYPIE: {
    LIB: {
      LLM: "@jaypie/llm",
    },
  },
  placeholders: vi.fn((str: string) => str),
  resolveValue: vi.fn((val) => val),
  sleep: vi.fn(() => Promise.resolve()),
}));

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

const RAISED_LIMIT = 100;

const MOCK_USAGE = {
  input: 10,
  model: "mock-model",
  output: 20,
  provider: "mock",
  reasoning: 0,
  total: 30,
};

const TOOL_CALL = { arguments: "{}", id: "call-1", name: "work" };

/** Requests another tool call on every turn, so only the turn budget stops it. */
class EndlessAdapter extends BaseProviderAdapter {
  readonly name = "mock";
  readonly defaultModel = "mock-model";

  buildRequest = vi.fn((request) => request);
  formatTools = vi.fn(() => []);
  formatOutputSchema = vi.fn((schema) => schema);
  executeRequest = vi.fn((): Promise<unknown> => Promise.resolve({}));
  executeStreamRequest = vi.fn(
    async function* (): AsyncIterable<LlmStreamChunk> {
      yield { toolCall: TOOL_CALL, type: LlmStreamChunkType.ToolCall };
      yield { type: LlmStreamChunkType.Done, usage: [MOCK_USAGE] };
    },
  );
  parseResponse = vi.fn((response): ParsedResponse => ({
    content: undefined,
    hasToolCalls: true,
    raw: response,
    stopReason: "tool_use",
    usage: MOCK_USAGE,
  }));
  extractToolCalls = vi.fn((): StandardToolCall[] => [
    {
      arguments: TOOL_CALL.arguments,
      callId: TOOL_CALL.id,
      name: TOOL_CALL.name,
      raw: {},
    },
  ]);
  extractUsage = vi.fn(() => MOCK_USAGE);
  formatToolResult = vi.fn(() => ({}));
  appendToolResult = vi.fn((request) => request);
  responseToHistoryItems = vi.fn(() => []);
  classifyError = vi.fn((error: unknown) => ({
    category: ErrorCategory.Unrecoverable,
    error,
    shouldRetry: false,
  }));
  isComplete = vi.fn(() => false);
  isRetryableError = vi.fn(() => false);
}

/**
 * Runs a method to its turn budget; reports the exchange, requests made, and
 * stop reason. OperateLoop attaches the exchange and leaves emitting to Llm;
 * StreamLoop emits it.
 */
const RUN = {
  operate: async (options: LlmOperateOptions) => {
    const adapter = new EndlessAdapter();
    const loop = new OperateLoop({ adapter, client: {} });
    const response = await loop.execute("Work", {
      ...options,
      onExchange: () => undefined,
    });
    return {
      exchange: response.exchange,
      reason: response.error?.reason,
      requests: adapter.executeRequest.mock.calls.length,
    };
  },
  stream: async (options: LlmOperateOptions) => {
    const adapter = new EndlessAdapter();
    const loop = new StreamLoop({ adapter, client: {} });
    let exchange: LlmExchangeEnvelope | undefined;
    let reason: string | undefined;
    const onExchange = (envelope: LlmExchangeEnvelope) => {
      exchange = envelope;
    };
    for await (const chunk of loop.execute("Work", {
      ...options,
      onExchange,
    })) {
      if (chunk.type === LlmStreamChunkType.Error) {
        const error: LlmError = chunk.error;
        reason = error.reason;
      }
    }
    return {
      exchange,
      reason,
      requests: adapter.executeStreamRequest.mock.calls.length,
    };
  },
};

//
//
// Tests
//

describe.each(["operate", "stream"] as const)(
  "maxTurnsLimit on %s() (Issue #665)",
  (method) => {
    let tools: Toolkit;

    beforeEach(() => {
      vi.clearAllMocks();
      tools = new Toolkit([
        {
          call: () => "result",
          description: "Does some work",
          name: TOOL_CALL.name,
          parameters: { type: "object" },
          type: "function",
        },
      ]);
    });

    it("stops at the default cap", async () => {
      const result = await RUN[method]({ tools, turns: RAISED_LIMIT });
      expect(result.requests).toBe(MAX_TURNS_ABSOLUTE_LIMIT);
      expect(result.reason).toBe(LlmResponseErrorReason.MaxTurns);
    });

    it("runs past the default cap when raised", async () => {
      const result = await RUN[method]({
        maxTurnsLimit: RAISED_LIMIT,
        tools,
        turns: RAISED_LIMIT,
      });
      expect(result.requests).toBe(RAISED_LIMIT);
      expect(result.reason).toBe(LlmResponseErrorReason.MaxTurns);
    });

    it("records the limit on the exchange request", async () => {
      const { exchange } = await RUN[method]({
        maxTurnsLimit: 2,
        tools,
        turns: 2,
      });
      expect(exchange?.request.maxTurnsLimit).toBe(2);
    });
  },
);
