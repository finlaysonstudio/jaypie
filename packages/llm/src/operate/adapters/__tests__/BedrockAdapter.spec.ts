import { beforeEach, describe, expect, it, vi } from "vitest";

import { BedrockAdapter, bedrockAdapter } from "../BedrockAdapter.js";
import { PROVIDER } from "../../../constants.js";
import { Toolkit } from "../../../tools/Toolkit.class.js";
import { ErrorCategory, OperateRequest } from "../../types.js";
import {
  LlmMessageRole,
  LlmMessageType,
} from "../../../types/LlmProvider.interface.js";

//
//
// Mock
//

vi.mock("@aws-sdk/client-bedrock-runtime", () => ({
  BedrockRuntimeClient: vi.fn(),
  ConverseCommand: vi.fn(function (input) {
    return input;
  }),
  ConverseStreamCommand: vi.fn(function (input) {
    return input;
  }),
}));

//
//
// Fixtures
//

const mockConverseResponse = {
  output: {
    message: {
      role: "assistant",
      content: [{ text: "Hello, world!" }],
    },
  },
  stopReason: "end_turn",
  usage: {
    inputTokens: 10,
    outputTokens: 5,
    totalTokens: 15,
  },
};

const mockToolUseResponse = {
  output: {
    message: {
      role: "assistant",
      content: [
        {
          toolUse: {
            toolUseId: "tool-123",
            name: "get_weather",
            input: { city: "NYC" },
          },
        },
      ],
    },
  },
  stopReason: "tool_use",
  usage: {
    inputTokens: 20,
    outputTokens: 8,
    totalTokens: 28,
  },
};

const baseRequest: OperateRequest = {
  messages: [{ role: LlmMessageRole.User, content: "Hello" }],
  model: PROVIDER.BEDROCK.DEFAULT,
};

//
//
// Tests
//

describe("BedrockAdapter", () => {
  let adapter: BedrockAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new BedrockAdapter();
  });

  describe("Base Cases", () => {
    it("Adapter instance exists", () => {
      expect(adapter).toBeDefined();
      expect(bedrockAdapter).toBeDefined();
    });

    it("Has correct name", () => {
      expect(adapter.name).toBe(PROVIDER.BEDROCK.NAME);
    });

    it("Has correct default model", () => {
      expect(adapter.defaultModel).toBe(PROVIDER.BEDROCK.DEFAULT);
    });
  });

  describe("buildRequest", () => {
    it("Builds a basic request with modelId and messages", () => {
      const result = adapter.buildRequest(baseRequest) as {
        modelId: string;
        messages: Array<{ role: string; content: Array<{ text: string }> }>;
      };

      expect(result.modelId).toBe(PROVIDER.BEDROCK.DEFAULT);
      expect(result.messages).toHaveLength(1);
      expect(result.messages[0].role).toBe("user");
      expect(result.messages[0].content[0].text).toBe("Hello");
    });

    it("Includes system prompt when provided", () => {
      const result = adapter.buildRequest({
        ...baseRequest,
        cache: false,
        system: "You are helpful.",
      }) as { system: Array<{ text: string }> };

      expect(result.system).toEqual([{ text: "You are helpful." }]);
    });

    it("Sets temperature in inferenceConfig when provided", () => {
      const result = adapter.buildRequest({
        ...baseRequest,
        temperature: 0.5,
      }) as { inferenceConfig: { temperature: number } };

      expect(result.inferenceConfig.temperature).toBe(0.5);
    });

    describe("maxTokens (#644)", () => {
      type Built = {
        inferenceConfig: { maxTokens?: number; temperature?: number };
      };

      it("Resolves Ergo to the non-streaming cap", () => {
        const result = adapter.buildRequest({
          ...baseRequest,
          model: "global.amazon.ergo-1.0",
        }) as Built;
        expect(result.inferenceConfig.maxTokens).toBe(16384);
      });

      it("Resolves Ergo to its model maximum when streaming", () => {
        const result = adapter.buildRequest({
          ...baseRequest,
          model: "global.amazon.ergo-1.0",
          stream: true,
        }) as Built;
        expect(result.inferenceConfig.maxTokens).toBe(131072);
      });

      it("Resolves Bedrock Claude routes through the Anthropic table", () => {
        const result = adapter.buildRequest({
          ...baseRequest,
          model: "global.anthropic.claude-sonnet-4-5-20250929-v1:0",
          stream: true,
        }) as Built;
        expect(result.inferenceConfig.maxTokens).toBe(64000);
      });

      it("Falls back to 4096 for models with unknown maximums", () => {
        const result = adapter.buildRequest({
          ...baseRequest,
          model: "meta.llama3-70b-instruct-v1:0",
        }) as Built;
        expect(result.inferenceConfig.maxTokens).toBe(4096);
      });

      it("Merges providerOptions.inferenceConfig into the built config", () => {
        const result = adapter.buildRequest({
          ...baseRequest,
          providerOptions: { inferenceConfig: { maxTokens: 8192 } },
          temperature: 0,
        }) as Built;
        expect(result.inferenceConfig.maxTokens).toBe(8192);
        expect(result.inferenceConfig.temperature).toBe(0);
      });

      it("First-class temperature wins over providerOptions", () => {
        const result = adapter.buildRequest({
          ...baseRequest,
          providerOptions: { inferenceConfig: { temperature: 1 } },
          temperature: 0.2,
        }) as Built;
        expect(result.inferenceConfig.temperature).toBe(0.2);
      });
    });

    it("Skips system role messages", () => {
      const result = adapter.buildRequest({
        ...baseRequest,
        messages: [
          { role: "system" as LlmMessageRole, content: "System prompt" },
          { role: LlmMessageRole.User, content: "Hello" },
        ],
      }) as { messages: Array<{ role: string }> };

      expect(result.messages).toHaveLength(1);
      expect(result.messages[0].role).toBe("user");
    });

    it("Converts FunctionCall messages to assistant toolUse", () => {
      const result = adapter.buildRequest({
        ...baseRequest,
        messages: [
          {
            type: LlmMessageType.FunctionCall,
            call_id: "call-1",
            name: "get_weather",
            arguments: '{"city":"NYC"}',
            id: "call-1",
            status: "pending",
          } as unknown as (typeof baseRequest.messages)[number],
        ],
      }) as {
        messages: Array<{
          role: string;
          content: Array<{
            toolUse: { toolUseId: string; name: string; input: object };
          }>;
        }>;
      };

      expect(result.messages[0].role).toBe("assistant");
      expect(result.messages[0].content[0].toolUse.toolUseId).toBe("call-1");
      expect(result.messages[0].content[0].toolUse.name).toBe("get_weather");
      expect(result.messages[0].content[0].toolUse.input).toEqual({
        city: "NYC",
      });
    });

    it("Converts FunctionCallOutput messages to user toolResult", () => {
      const result = adapter.buildRequest({
        ...baseRequest,
        messages: [
          {
            type: LlmMessageType.FunctionCallOutput,
            call_id: "call-1",
            output: "Sunny and 72°F",
          } as unknown as (typeof baseRequest.messages)[number],
        ],
      }) as {
        messages: Array<{
          role: string;
          content: Array<{
            toolResult: { toolUseId: string; content: Array<{ text: string }> };
          }>;
        }>;
      };

      expect(result.messages[0].role).toBe("user");
      expect(result.messages[0].content[0].toolResult.toolUseId).toBe("call-1");
      expect(result.messages[0].content[0].toolResult.content[0].text).toBe(
        "Sunny and 72°F",
      );
    });

    it("Includes toolConfig when tools are provided", () => {
      const result = adapter.buildRequest({
        ...baseRequest,
        cache: false,
        tools: [
          {
            name: "get_weather",
            description: "Get weather",
            parameters: {
              type: "object",
              properties: { city: { type: "string" } },
            },
          },
        ],
      }) as {
        toolConfig: {
          tools: Array<{
            toolSpec: {
              name: string;
              description: string;
              inputSchema: { json: object };
            };
          }>;
        };
      };

      expect(result.toolConfig.tools).toHaveLength(1);
      expect(result.toolConfig.tools[0].toolSpec.name).toBe("get_weather");
      expect(result.toolConfig.tools[0].toolSpec.description).toBe(
        "Get weather",
      );
    });
  });

  describe("formatTools", () => {
    it("Converts Toolkit tools to ProviderToolDefinition format", () => {
      const toolkit = new Toolkit([
        {
          name: "my_tool",
          description: "Does something",
          type: "function",
          parameters: {
            type: "object",
            properties: { param: { type: "string" } },
          },
          call: async () => "result",
        },
      ]);

      const result = adapter.formatTools(toolkit);
      expect(result).toHaveLength(1);
      expect(result[0].name).toBe("my_tool");
      expect(result[0].description).toBe("Does something");
    });
  });

  describe("parseResponse", () => {
    it("Extracts text content from response", () => {
      const result = adapter.parseResponse(mockConverseResponse);

      expect(result.content).toBe("Hello, world!");
      expect(result.hasToolCalls).toBe(false);
      expect(result.stopReason).toBe("end_turn");
    });

    it("Detects tool calls from stop reason", () => {
      const result = adapter.parseResponse(mockToolUseResponse);

      expect(result.hasToolCalls).toBe(true);
      expect(result.stopReason).toBe("tool_use");
    });

    it("Reports why an incomplete response stopped", () => {
      const result = adapter.parseResponse({
        ...mockConverseResponse,
        stopReason: "guardrail_intervened",
      });

      expect(result.incompleteReason).toBe("guardrail_intervened");
    });

    it("Reports no incomplete reason when the model finished", () => {
      const result = adapter.parseResponse(mockConverseResponse);

      expect(result.incompleteReason).toBeUndefined();
    });
  });

  describe("extractToolCalls", () => {
    it("Extracts tool calls from response content", () => {
      const toolCalls = adapter.extractToolCalls(mockToolUseResponse);

      expect(toolCalls).toHaveLength(1);
      expect(toolCalls[0].callId).toBe("tool-123");
      expect(toolCalls[0].name).toBe("get_weather");
      expect(toolCalls[0].arguments).toBe('{"city":"NYC"}');
    });

    it("Returns empty array when no tool calls", () => {
      const toolCalls = adapter.extractToolCalls(mockConverseResponse);
      expect(toolCalls).toHaveLength(0);
    });
  });

  describe("usage model", () => {
    it("Attributes operate usage to the requested model", async () => {
      const modelId = "us.anthropic.claude-haiku-4-5-20251001-v1:0";
      const client = { send: vi.fn().mockResolvedValue(mockConverseResponse) };
      const response = await adapter.executeRequest(client, {
        messages: [{ role: "user", content: [{ text: "Hello" }] }],
        modelId,
      });
      const result = adapter.parseResponse(response);
      expect(result.usage?.model).toBe(modelId);
    });
  });

  describe("temperature rejection", () => {
    // Issue #641: Ergo words the rejection "doesn't support", not "deprecated"
    const ERGO_MESSAGE =
      "This model doesn't support the temperature field. Remove temperature and try again.";

    function validationError(message: string): Error {
      const error = new Error(message);
      error.name = "ValidationException";
      return error;
    }

    function rejectingClient(message: string) {
      return {
        send: vi
          .fn()
          .mockRejectedValueOnce(validationError(message))
          .mockResolvedValue(mockConverseResponse),
      };
    }

    it.each([
      ["doesn't support (amazon.ergo-1.0)", ERGO_MESSAGE],
      ["deprecated", "The temperature parameter is deprecated for this model."],
      ["does not support", "This model does not support temperature."],
      ["unsupported", "temperature is unsupported for this model"],
    ])(
      "Drops temperature and retries on %s wording",
      async (_label, message) => {
        const modelId = "global.amazon.ergo-1.0";
        const client = rejectingClient(message);
        const response = await adapter.executeRequest(client, {
          inferenceConfig: { temperature: 0 },
          messages: [{ role: "user", content: [{ text: "Hello" }] }],
          modelId,
        });

        expect(response.output?.message?.content).toEqual(
          mockConverseResponse.output.message.content,
        );
        expect(client.send).toHaveBeenCalledTimes(2);
        const retried = client.send.mock.calls[1][0] as {
          inferenceConfig?: { temperature?: number };
        };
        expect(retried.inferenceConfig?.temperature).toBeUndefined();

        const next = adapter.buildRequest({
          messages: [{ role: LlmMessageRole.User, content: "Hello" }],
          model: modelId,
          temperature: 0,
        }) as { inferenceConfig?: { temperature?: number } };
        expect(next.inferenceConfig?.temperature).toBeUndefined();
      },
    );

    it("Does not retry an unrelated validation error", async () => {
      const client = rejectingClient("Malformed input request: messages");
      await expect(
        adapter.executeRequest(client, {
          inferenceConfig: { temperature: 0 },
          messages: [{ role: "user", content: [{ text: "Hello" }] }],
          modelId: "amazon.nova-pro-v1:0",
        }),
      ).rejects.toThrow("Malformed input request");
      expect(client.send).toHaveBeenCalledTimes(1);
    });

    it("Omits temperature for Ergo before the first request", () => {
      for (const model of [
        "amazon.ergo-1.0",
        "global.amazon.ergo-1.0",
        "us.amazon.ergo-1.0",
      ]) {
        const request = new BedrockAdapter().buildRequest({
          messages: [{ role: LlmMessageRole.User, content: "Hello" }],
          model,
          temperature: 0,
        }) as { inferenceConfig?: { temperature?: number } };
        expect(request.inferenceConfig?.temperature).toBeUndefined();
      }
    });
  });

  describe("extractUsage", () => {
    it("Extracts token counts from response", () => {
      const usage = adapter.extractUsage(
        mockConverseResponse,
        PROVIDER.BEDROCK.DEFAULT,
      );

      expect(usage.input).toBe(10);
      expect(usage.output).toBe(5);
      expect(usage.total).toBe(15);
      expect(usage.provider).toBe(PROVIDER.BEDROCK.NAME);
    });

    it("Handles missing usage gracefully", () => {
      const usage = adapter.extractUsage(
        { output: { message: { content: [] } }, stopReason: "end_turn" },
        PROVIDER.BEDROCK.DEFAULT,
      );

      expect(usage.input).toBe(0);
      expect(usage.output).toBe(0);
      expect(usage.total).toBe(0);
    });
  });

  describe("formatToolResult", () => {
    it("Formats tool result as Bedrock toolResult block", () => {
      const toolCall = {
        callId: "call-1",
        name: "get_weather",
        arguments: "{}",
        raw: {},
      };
      const result = {
        callId: "call-1",
        name: "get_weather",
        output: "Sunny",
        success: true,
      };

      const formatted = adapter.formatToolResult(toolCall, result) as {
        toolResult: { toolUseId: string; content: Array<{ text: string }> };
      };

      expect(formatted.toolResult.toolUseId).toBe("call-1");
      expect(formatted.toolResult.content[0].text).toBe("Sunny");
    });
  });

  describe("appendToolResult", () => {
    it("Appends assistant toolUse and user toolResult messages", () => {
      const request = {
        modelId: PROVIDER.BEDROCK.DEFAULT,
        messages: [{ role: "user", content: [{ text: "Hello" }] }],
      };
      const toolCall = {
        callId: "call-1",
        name: "get_weather",
        arguments: "{}",
        raw: { toolUse: { toolUseId: "call-1", name: "get_weather" } },
      };
      const result = {
        callId: "call-1",
        name: "get_weather",
        output: "Sunny",
        success: true,
      };

      const updated = adapter.appendToolResult(request, toolCall, result) as {
        messages: Array<{ role: string }>;
      };

      expect(updated.messages).toHaveLength(3);
      expect(updated.messages[1].role).toBe("assistant");
      expect(updated.messages[2].role).toBe("user");
    });
  });

  describe("responseToHistoryItems", () => {
    it("Returns text history item for completed response", () => {
      const history = adapter.responseToHistoryItems(mockConverseResponse);
      expect(history).toHaveLength(1);
      expect((history[0] as { content: string }).content).toBe("Hello, world!");
    });

    it("Returns empty array for tool_use stop reason", () => {
      const history = adapter.responseToHistoryItems(mockToolUseResponse);
      expect(history).toHaveLength(0);
    });
  });

  describe("classifyError", () => {
    it("Classifies throttling as rate limit", () => {
      const error = new Error("ThrottlingException: Too many requests");
      Object.defineProperty(error, "constructor", {
        value: { name: "ThrottlingException" },
      });
      const mockError = { constructor: { name: "ThrottlingException" } };
      const classified = adapter.classifyError(mockError);
      expect(classified.category).toBe(ErrorCategory.RateLimit);
      expect(classified.shouldRetry).toBe(false);
    });

    it("Classifies access denied as unrecoverable", () => {
      const mockError = {
        constructor: { name: "AccessDeniedException" },
        message: "AccessDeniedException",
      };
      const classified = adapter.classifyError(mockError);
      expect(classified.category).toBe(ErrorCategory.Unrecoverable);
      expect(classified.shouldRetry).toBe(false);
    });

    it("Classifies service unavailable as retryable", () => {
      const mockError = {
        constructor: { name: "ServiceUnavailableException" },
        message: "ServiceUnavailableException",
      };
      const classified = adapter.classifyError(mockError);
      expect(classified.category).toBe(ErrorCategory.Retryable);
      expect(classified.shouldRetry).toBe(true);
    });

    it("Classifies a bundler-renamed exception by its name property (#604)", () => {
      class ThrottlingException2 extends Error {}
      const error = new ThrottlingException2("Rate exceeded");
      error.name = "ThrottlingException";
      const classified = adapter.classifyError(error);
      expect(classified.category).toBe(ErrorCategory.RateLimit);
      expect(classified.shouldRetry).toBe(false);
    });

    it("Classifies a bundler-renamed validation exception as unrecoverable (#604)", () => {
      class ValidationException5 extends Error {}
      const error = new ValidationException5("Malformed input request");
      error.name = "ValidationException";
      const classified = adapter.classifyError(error);
      expect(classified.category).toBe(ErrorCategory.Unrecoverable);
      expect(classified.shouldRetry).toBe(false);
    });

    it("Returns unknown for unrecognized errors", () => {
      const classified = adapter.classifyError(new Error("Unknown error"));
      expect(classified.category).toBe(ErrorCategory.Unknown);
      expect(classified.shouldRetry).toBe(true);
    });
  });

  describe("isComplete", () => {
    it("Returns true for end_turn stop reason", () => {
      expect(adapter.isComplete(mockConverseResponse)).toBe(true);
    });

    it("Returns false for tool_use stop reason", () => {
      expect(adapter.isComplete(mockToolUseResponse)).toBe(false);
    });
  });
});
