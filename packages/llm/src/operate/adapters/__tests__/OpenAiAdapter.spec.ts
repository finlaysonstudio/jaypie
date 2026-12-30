import { beforeEach, describe, expect, it, vi } from "vitest";

import { OpenAiAdapter, openAiAdapter } from "../OpenAiAdapter.js";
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

vi.mock("../../../providers/openai/client.js", () => ({
  APIConnectionError: class APIConnectionError extends Error {
    constructor(..._args: any[]) {
      super("Connection error");
      this.name = "APIConnectionError";
    }
  },
  APIConnectionTimeoutError: class APIConnectionTimeoutError extends Error {
    constructor(..._args: any[]) {
      super("Timeout");
      this.name = "APIConnectionTimeoutError";
    }
  },
  APIUserAbortError: class APIUserAbortError extends Error {
    constructor(..._args: any[]) {
      super("User abort");
      this.name = "APIUserAbortError";
    }
  },
  AuthenticationError: class AuthenticationError extends Error {
    constructor(..._args: any[]) {
      super("Auth error");
      this.name = "AuthenticationError";
    }
  },
  BadRequestError: class BadRequestError extends Error {
    constructor(..._args: any[]) {
      super("Bad request");
      this.name = "BadRequestError";
    }
  },
  ConflictError: class ConflictError extends Error {
    constructor(..._args: any[]) {
      super("Conflict");
      this.name = "ConflictError";
    }
  },
  InternalServerError: class InternalServerError extends Error {
    constructor(..._args: any[]) {
      super("Internal error");
      this.name = "InternalServerError";
    }
  },
  NotFoundError: class NotFoundError extends Error {
    constructor(..._args: any[]) {
      super("Not found");
      this.name = "NotFoundError";
    }
  },
  OpenAIClient: vi.fn(),
  PermissionDeniedError: class PermissionDeniedError extends Error {
    constructor(..._args: any[]) {
      super("Permission denied");
      this.name = "PermissionDeniedError";
    }
  },
  RateLimitError: class RateLimitError extends Error {
    constructor(..._args: any[]) {
      super("Rate limit");
      this.name = "RateLimitError";
    }
  },
  UnprocessableEntityError: class UnprocessableEntityError extends Error {
    constructor(..._args: any[]) {
      super("Unprocessable");
      this.name = "UnprocessableEntityError";
    }
  },
}));

vi.mock("../../../providers/openai/responseFormat.js", () => ({
  zodResponseFormat: vi.fn(() => ({
    json_schema: {
      name: "response",
      strict: true,
    },
    type: "json_schema",
  })),
}));

vi.mock("zod/v4", () => ({
  z: {
    ZodType: class ZodType {},
    toJSONSchema: vi.fn(() => ({ type: "object", properties: {} })),
  },
}));

//
//
// Tests
//

describe("OpenAiAdapter", () => {
  // Base Cases
  describe("Base Cases", () => {
    it("exports OpenAiAdapter class", () => {
      expect(OpenAiAdapter).toBeDefined();
      expect(typeof OpenAiAdapter).toBe("function");
    });

    it("exports openAiAdapter singleton", () => {
      expect(openAiAdapter).toBeDefined();
      expect(openAiAdapter).toBeInstanceOf(OpenAiAdapter);
    });

    it("has correct name", () => {
      expect(openAiAdapter.name).toBe(PROVIDER.OPENAI.NAME);
    });

    it("has correct default model", () => {
      expect(openAiAdapter.defaultModel).toBe(PROVIDER.OPENAI.DEFAULT);
    });
  });

  // Happy Paths
  describe("Happy Paths", () => {
    describe("buildRequest", () => {
      it("builds basic request", () => {
        const request: OperateRequest = {
          model: PROVIDER.OPENAI.MODEL.LARGE,
          messages: [
            {
              content: "Hello",
              role: LlmMessageRole.User,
              type: LlmMessageType.Message,
            },
          ],
        };

        const result = openAiAdapter.buildRequest(request) as Record<
          string,
          unknown
        >;

        expect(result.model).toBe(PROVIDER.OPENAI.MODEL.LARGE);
        expect(result.input).toEqual(request.messages);
      });

      it("includes user when provided", () => {
        const request: OperateRequest = {
          model: PROVIDER.OPENAI.MODEL.LARGE,
          messages: [],
          user: "test-user",
        };

        const result = openAiAdapter.buildRequest(request) as Record<
          string,
          unknown
        >;

        expect(result.user).toBe("test-user");
      });

      it("includes instructions when provided", () => {
        const request: OperateRequest = {
          model: PROVIDER.OPENAI.MODEL.LARGE,
          messages: [],
          instructions: "Be helpful",
        };

        const result = openAiAdapter.buildRequest(request) as Record<
          string,
          unknown
        >;

        expect(result.instructions).toBe("Be helpful");
      });

      it("includes tools when provided", () => {
        const request: OperateRequest = {
          model: PROVIDER.OPENAI.MODEL.LARGE,
          messages: [],
          tools: [
            {
              name: "test_tool",
              description: "A test tool",
              parameters: { type: "object" },
            },
          ],
        };

        const result = openAiAdapter.buildRequest(request) as Record<
          string,
          unknown
        >;

        expect(result.tools).toHaveLength(1);
      });

      it("keeps optional tool parameters optional (#667)", () => {
        const parameters = {
          properties: {
            datePreset: { enum: ["this-month", "this-year"], type: "string" },
            interval: { type: "string" },
          },
          required: ["interval"],
          type: "object",
        };

        const result = openAiAdapter.buildRequest({
          messages: [],
          model: PROVIDER.OPENAI.DEFAULT,
          tools: [{ description: "Report", name: "report", parameters }],
        }) as { tools: Array<Record<string, unknown>> };

        expect(result.tools[0].strict).toBe(false);
        expect(result.tools[0].parameters).toEqual(parameters);
      });

      it("omits strict when the schema has nothing optional", () => {
        const parameters = {
          additionalProperties: false,
          properties: { city: { type: "string" } },
          required: ["city"],
          type: "object",
        };

        const result = openAiAdapter.buildRequest({
          messages: [],
          model: PROVIDER.OPENAI.DEFAULT,
          tools: [{ description: "Weather", name: "weather", parameters }],
        }) as { tools: Array<Record<string, unknown>> };

        expect(result.tools[0]).not.toHaveProperty("strict");
        expect(result.tools[0].parameters).toEqual(parameters);
      });

      it("leaves structured output strict alongside a non-strict tool", () => {
        const format = {
          name: "response",
          schema: { type: "object" },
          strict: true,
          type: "json_schema",
        };

        const result = openAiAdapter.buildRequest({
          format,
          messages: [],
          model: PROVIDER.OPENAI.DEFAULT,
          tools: [
            {
              description: "Report",
              name: "report",
              parameters: { type: "object" },
            },
          ],
        }) as Record<string, unknown>;

        expect(result.text).toEqual({ format });
      });
    });

    describe("parseResponse", () => {
      it("parses response with text content", () => {
        const response = {
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: "Hello there!" }],
            },
          ],
          usage: {
            input_tokens: 10,
            output_tokens: 20,
            total_tokens: 30,
          },
        };

        const result = openAiAdapter.parseResponse(response);

        expect(result.content).toBe("Hello there!");
        expect(result.hasToolCalls).toBe(false);
      });

      it("detects tool calls", () => {
        const response = {
          output: [
            {
              type: "function_call",
              name: "test_tool",
              arguments: "{}",
              call_id: "call-123",
            },
          ],
          usage: {
            input_tokens: 10,
            output_tokens: 20,
            total_tokens: 30,
          },
        };

        const result = openAiAdapter.parseResponse(response);

        expect(result.hasToolCalls).toBe(true);
      });

      it("reports no incomplete reason for a completed response", () => {
        const result = openAiAdapter.parseResponse({
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: "Done" }],
            },
          ],
          status: "completed",
        });

        expect(result.incompleteReason).toBeUndefined();
      });

      it("reports why an incomplete response stopped", () => {
        // The API cuts a response short on an output token ceiling or a
        // content filter and leaves the partial text in place
        const result = openAiAdapter.parseResponse({
          incomplete_details: { reason: "content_filter" },
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: '{"markdown": "Half' }],
              status: "incomplete",
            },
          ],
          status: "incomplete",
        });

        expect(result.content).toBe('{"markdown": "Half');
        expect(result.incompleteReason).toBe("content_filter");
        expect(result.stopReason).toBe("incomplete");
      });

      it("falls back to the status when an incomplete response names no reason", () => {
        const result = openAiAdapter.parseResponse({
          output: [],
          status: "incomplete",
        });

        expect(result.incompleteReason).toBe("incomplete");
      });
    });

    describe("executeStreamRequest", () => {
      async function* events(items: Record<string, unknown>[]) {
        for (const item of items) yield item;
      }

      async function collect(client: unknown) {
        const chunks = [];
        for await (const chunk of openAiAdapter.executeStreamRequest!(client, {
          model: "gpt-test",
        } as OperateRequest)) {
          chunks.push(chunk);
        }
        return chunks;
      }

      it("emits an error chunk when the stream settles incomplete", async () => {
        const client = {
          responses: {
            create: vi.fn(async () =>
              events([
                { type: "response.output_text.delta", delta: "Half" },
                {
                  type: "response.incomplete",
                  response: {
                    incomplete_details: { reason: "max_output_tokens" },
                    status: "incomplete",
                    usage: { input_tokens: 4, output_tokens: 2 },
                  },
                },
                { type: "response.done" },
              ]),
            ),
          },
        };

        const chunks = await collect(client);

        expect(chunks.map((chunk) => chunk.type)).toEqual([
          "text",
          "error",
          "done",
        ]);
        expect(chunks[1]).toMatchObject({
          error: {
            detail: "Model stopped before finishing: max_output_tokens",
            reason: "incomplete",
          },
        });
        // Usage still tallies from the incomplete event
        expect(chunks[2]).toMatchObject({
          usage: [expect.objectContaining({ input: 4, output: 2 })],
        });
      });

      it("emits no error chunk when the stream completes", async () => {
        const client = {
          responses: {
            create: vi.fn(async () =>
              events([
                { type: "response.output_text.delta", delta: "All" },
                {
                  type: "response.completed",
                  response: {
                    status: "completed",
                    usage: { input_tokens: 4, output_tokens: 1 },
                  },
                },
                { type: "response.done" },
              ]),
            ),
          },
        };

        const chunks = await collect(client);

        expect(chunks.map((chunk) => chunk.type)).toEqual(["text", "done"]);
      });

      it("emits usage when the stream ends without response.done", async () => {
        const client = {
          responses: {
            create: vi.fn(async () =>
              events([
                { type: "response.output_text.delta", delta: "All" },
                {
                  type: "response.completed",
                  response: {
                    status: "completed",
                    usage: {
                      input_tokens: 40,
                      input_tokens_details: { cached_tokens: 30 },
                      output_tokens: 12,
                      output_tokens_details: { reasoning_tokens: 8 },
                      total_tokens: 52,
                    },
                  },
                },
              ]),
            ),
          },
        };

        const chunks = await collect(client);

        expect(chunks.at(-1)).toMatchObject({
          type: "done",
          usage: [
            { cacheRead: 30, input: 40, output: 12, reasoning: 8, total: 52 },
          ],
        });
      });
    });

    describe("extractToolCalls", () => {
      it("extracts tool calls from response", () => {
        const response = {
          output: [
            {
              type: "function_call",
              name: "test_tool",
              arguments: '{"key": "value"}',
              call_id: "call-123",
            },
          ],
        };

        const result = openAiAdapter.extractToolCalls(response);

        expect(result).toHaveLength(1);
        expect(result[0].name).toBe("test_tool");
        expect(result[0].callId).toBe("call-123");
        expect(result[0].arguments).toBe('{"key": "value"}');
      });

      it("returns empty array when no tool calls", () => {
        const response = {
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: "Hello" }],
            },
          ],
        };

        const result = openAiAdapter.extractToolCalls(response);

        expect(result).toHaveLength(0);
      });
    });

    describe("extractUsage", () => {
      it("extracts usage from response", () => {
        const response = {
          usage: {
            input_tokens: 100,
            output_tokens: 200,
            total_tokens: 300,
            output_tokens_details: {
              reasoning_tokens: 50,
            },
          },
        };

        const result = openAiAdapter.extractUsage(
          response,
          PROVIDER.OPENAI.MODEL.LARGE,
        );

        expect(result.input).toBe(100);
        expect(result.output).toBe(200);
        expect(result.total).toBe(300);
        expect(result.reasoning).toBe(50);
        expect(result.provider).toBe(PROVIDER.OPENAI.NAME);
        expect(result.model).toBe(PROVIDER.OPENAI.MODEL.LARGE);
      });

      it("handles missing usage", () => {
        const response = {};

        const result = openAiAdapter.extractUsage(
          response,
          PROVIDER.OPENAI.MODEL.LARGE,
        );

        expect(result.input).toBe(0);
        expect(result.output).toBe(0);
        expect(result.total).toBe(0);
      });
    });
  });

  // Features
  describe("Features", () => {
    describe("formatTools", () => {
      it("formats toolkit to provider definitions", () => {
        const toolkit = new Toolkit([
          {
            name: "test",
            description: "Test tool",
            parameters: { type: "object" },
            type: "function",
            call: vi.fn(),
          },
        ]);

        const result = openAiAdapter.formatTools(toolkit);

        expect(result).toHaveLength(1);
        expect(result[0].name).toBe("test");
        expect(result[0].description).toBe("Test tool");
      });
    });

    describe("formatToolResult", () => {
      it("formats tool result correctly", () => {
        const toolCall = {
          callId: "call-123",
          name: "test_tool",
          arguments: "{}",
          raw: {},
        };
        const result = {
          callId: "call-123",
          output: '{"result": "success"}',
          success: true,
        };

        const formatted = openAiAdapter.formatToolResult(toolCall, result);

        expect(formatted.call_id).toBe("call-123");
        expect(formatted.output).toBe('{"result": "success"}');
        expect(formatted.type).toBe(LlmMessageType.FunctionCallOutput);
      });
    });

    describe("isComplete", () => {
      it("returns true when no function calls", () => {
        const response = {
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: "Done" }],
            },
          ],
        };

        expect(openAiAdapter.isComplete(response)).toBe(true);
      });

      it("returns false when has function calls", () => {
        const response = {
          output: [
            {
              type: "function_call",
              name: "test",
              arguments: "{}",
              call_id: "123",
            },
          ],
        };

        expect(openAiAdapter.isComplete(response)).toBe(false);
      });
    });

    describe("classifyError", () => {
      it("classifies rate limit error", async () => {
        const { RateLimitError } =
          await import("../../../providers/openai/client.js");
        // @ts-expect-error Mock doesn't require constructor args
        const error = new RateLimitError();

        const result = openAiAdapter.classifyError(error);

        expect(result.category).toBe(ErrorCategory.RateLimit);
        expect(result.shouldRetry).toBe(false);
      });

      it("classifies retryable error", async () => {
        const { InternalServerError } =
          await import("../../../providers/openai/client.js");
        // @ts-expect-error Mock doesn't require constructor args
        const error = new InternalServerError();

        const result = openAiAdapter.classifyError(error);

        expect(result.category).toBe(ErrorCategory.Retryable);
        expect(result.shouldRetry).toBe(true);
      });

      it("classifies unrecoverable error", async () => {
        const { AuthenticationError } =
          await import("../../../providers/openai/client.js");
        // @ts-expect-error Mock doesn't require constructor args
        const error = new AuthenticationError();

        const result = openAiAdapter.classifyError(error);

        expect(result.category).toBe(ErrorCategory.Unrecoverable);
        expect(result.shouldRetry).toBe(false);
      });

      it("classifies unknown error as retryable", () => {
        const error = new Error("Unknown error");

        const result = openAiAdapter.classifyError(error);

        expect(result.category).toBe(ErrorCategory.Unknown);
        expect(result.shouldRetry).toBe(true);
      });
    });
  });

  // AbortSignal Support
  describe("AbortSignal Support", () => {
    describe("executeRequest", () => {
      it("passes signal to SDK call when provided", async () => {
        const mockCreate = vi.fn().mockResolvedValue({
          output: [
            { type: "message", content: [{ type: "output_text", text: "Hi" }] },
          ],
          usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
        });
        const mockClient = { responses: { create: mockCreate } };
        const request = { model: "gpt-4o", input: [] };
        const controller = new AbortController();

        await openAiAdapter.executeRequest(
          mockClient,
          request,
          controller.signal,
        );

        expect(mockCreate).toHaveBeenCalledTimes(1);
        const [, options] = mockCreate.mock.calls[0];
        expect(options).toEqual({ signal: controller.signal });
      });

      it("does not pass options when no signal provided", async () => {
        const mockCreate = vi.fn().mockResolvedValue({
          output: [],
          usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
        });
        const mockClient = { responses: { create: mockCreate } };
        const request = { model: "gpt-4o", input: [] };

        await openAiAdapter.executeRequest(mockClient, request);

        expect(mockCreate).toHaveBeenCalledTimes(1);
        const [, options] = mockCreate.mock.calls[0];
        expect(options).toBeUndefined();
      });

      it("suppresses errors after signal is aborted", async () => {
        const controller = new AbortController();
        controller.abort("retry");

        const mockCreate = vi
          .fn()
          .mockRejectedValue(new TypeError("terminated"));
        const mockClient = { responses: { create: mockCreate } };
        const request = { model: "gpt-4o", input: [] };

        const result = await openAiAdapter.executeRequest(
          mockClient,
          request,
          controller.signal,
        );

        expect(result).toBeUndefined();
      });

      it("throws errors when signal is not aborted", async () => {
        const controller = new AbortController();

        const mockCreate = vi.fn().mockRejectedValue(new Error("real error"));
        const mockClient = { responses: { create: mockCreate } };
        const request = { model: "gpt-4o", input: [] };

        await expect(
          openAiAdapter.executeRequest(mockClient, request, controller.signal),
        ).rejects.toThrow("real error");
      });
    });
  });

  // Specific Scenarios
  describe("Specific Scenarios", () => {
    it("uses default model when not specified", () => {
      const request: OperateRequest = {
        model: "",
        messages: [],
      };

      const result = openAiAdapter.buildRequest(request) as Record<
        string,
        unknown
      >;

      expect(result.model).toBe(PROVIDER.OPENAI.DEFAULT);
    });

    it("sets temperature on request when provided", () => {
      const request: OperateRequest = {
        model: PROVIDER.OPENAI.DEFAULT,
        messages: [
          {
            content: "Hello",
            role: LlmMessageRole.User,
            type: LlmMessageType.Message,
          },
        ],
        temperature: 0.7,
      };

      const result = openAiAdapter.buildRequest(request) as Record<
        string,
        unknown
      >;

      expect(result.temperature).toBe(0.7);
    });

    it("temperature takes precedence over providerOptions", () => {
      const request: OperateRequest = {
        model: PROVIDER.OPENAI.DEFAULT,
        messages: [],
        providerOptions: { temperature: 0.3 },
        temperature: 0.9,
      };

      const result = openAiAdapter.buildRequest(request) as Record<
        string,
        unknown
      >;

      expect(result.temperature).toBe(0.9);
    });

    it("does not set temperature when not provided", () => {
      const request: OperateRequest = {
        model: PROVIDER.OPENAI.DEFAULT,
        messages: [],
      };

      const result = openAiAdapter.buildRequest(request) as Record<
        string,
        unknown
      >;

      expect(result.temperature).toBeUndefined();
    });

    it("strips name field from function_call_output items in buildRequest", () => {
      const request: OperateRequest = {
        model: PROVIDER.OPENAI.MODEL.LARGE,
        messages: [
          {
            content: "Hello",
            role: LlmMessageRole.User,
            type: LlmMessageType.Message,
          },
          // Function call with name (valid for OpenAI)
          {
            type: LlmMessageType.FunctionCall,
            name: "test_tool",
            arguments: "{}",
            call_id: "call_abc",
            id: "fc_xyz",
          } as any,
          // Function call output with name (invalid for OpenAI)
          {
            type: LlmMessageType.FunctionCallOutput,
            call_id: "call_abc",
            output: '{"result": "ok"}',
            name: "test_tool",
          } as any,
        ],
      };

      const result = openAiAdapter.buildRequest(request) as Record<
        string,
        unknown
      >;
      const input = result.input as Record<string, unknown>[];

      // function_call_output should NOT have name
      const outputItem = input.find(
        (i) => i.type === LlmMessageType.FunctionCallOutput,
      );
      expect(outputItem).toBeDefined();
      expect(outputItem!.call_id).toBe("call_abc");
      expect(outputItem!.output).toBe('{"result": "ok"}');
      expect(outputItem!).not.toHaveProperty("name");

      // function_call should still have name
      const callItem = input.find(
        (i) => i.type === LlmMessageType.FunctionCall,
      );
      expect(callItem).toBeDefined();
      expect((callItem as any).name).toBe("test_tool");
    });

    it("handles response with reasoning items", () => {
      const response = {
        output: [
          { type: "reasoning", id: "reason-1", content: "Thinking..." },
          {
            type: "message",
            content: [{ type: "output_text", text: "Answer" }],
          },
        ],
        usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 },
      };

      const result = openAiAdapter.parseResponse(response);

      expect(result.content).toBe("Answer");
    });
  });

  // Temperature deprecation
  describe("Temperature deprecation", () => {
    beforeEach(() => {
      openAiAdapter.clearRuntimeNoTemperatureModels();
    });

    it("strips temperature for denylisted models in buildRequest", () => {
      const request: OperateRequest = {
        model: "gpt-5.5",
        messages: [],
        temperature: 0,
      };

      const result = openAiAdapter.buildRequest(request) as Record<
        string,
        unknown
      >;

      expect(result.temperature).toBeUndefined();
    });

    it("retries without temperature when OpenAI rejects it with 400", async () => {
      const { BadRequestError } =
        await import("../../../providers/openai/client.js");
      // @ts-expect-error Mock doesn't require constructor args
      const error = new BadRequestError();
      (error as unknown as { status: number }).status = 400;
      error.message =
        "400 Unsupported parameter: 'temperature' is not supported with this model.";

      const successResponse = {
        output: [
          { type: "message", content: [{ type: "output_text", text: "Hi" }] },
        ],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      };
      const mockCreate = vi.fn();
      mockCreate.mockRejectedValueOnce(error as unknown as Error);
      mockCreate.mockResolvedValueOnce(successResponse);
      const mockClient = { responses: { create: mockCreate } };
      const request = {
        model: "gpt-future-no-temp",
        input: [],
        temperature: 0,
      };

      const result = await openAiAdapter.executeRequest(mockClient, request);

      expect(result as unknown).toBe(successResponse);
      expect(mockCreate).toHaveBeenCalledTimes(2);
      const retryRequest = mockCreate.mock.calls[1][0] as {
        temperature?: number;
      };
      expect(retryRequest.temperature).toBeUndefined();
    });

    it("caches the model so subsequent buildRequest strips temperature", async () => {
      const { BadRequestError } =
        await import("../../../providers/openai/client.js");
      // @ts-expect-error Mock doesn't require constructor args
      const error = new BadRequestError();
      (error as unknown as { status: number }).status = 400;
      error.message = "Unsupported parameter: 'temperature' …";

      const mockCreate = vi.fn();
      mockCreate.mockRejectedValueOnce(error as unknown as Error);
      mockCreate.mockResolvedValueOnce({
        output: [
          { type: "message", content: [{ type: "output_text", text: "Hi" }] },
        ],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      });
      const mockClient = { responses: { create: mockCreate } };
      await openAiAdapter.executeRequest(mockClient, {
        model: "gpt-mystery",
        input: [],
        temperature: 0.5,
      });

      const result = openAiAdapter.buildRequest({
        model: "gpt-mystery",
        messages: [],
        temperature: 0.5,
      }) as Record<string, unknown>;

      expect(result.temperature).toBeUndefined();
    });

    it("does not retry on 400 unrelated to temperature", async () => {
      const { BadRequestError } =
        await import("../../../providers/openai/client.js");
      // @ts-expect-error Mock doesn't require constructor args
      const error = new BadRequestError();
      (error as unknown as { status: number }).status = 400;
      error.message = "some other bad-request reason";

      const mockCreate = vi.fn();
      mockCreate.mockRejectedValue(error as unknown as Error);
      const mockClient = { responses: { create: mockCreate } };

      let thrown: unknown;
      try {
        await openAiAdapter.executeRequest(mockClient, {
          model: "gpt-5.4",
          input: [],
          temperature: 0.2,
        });
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBe(error);
      expect(mockCreate).toHaveBeenCalledTimes(1);
    });

    it("does not retry when request has no temperature", async () => {
      const { BadRequestError } =
        await import("../../../providers/openai/client.js");
      // @ts-expect-error Mock doesn't require constructor args
      const error = new BadRequestError();
      (error as unknown as { status: number }).status = 400;
      error.message = "'temperature' is not supported with this model.";

      const mockCreate = vi.fn();
      mockCreate.mockRejectedValue(error as unknown as Error);
      const mockClient = { responses: { create: mockCreate } };

      let thrown: unknown;
      try {
        await openAiAdapter.executeRequest(mockClient, {
          model: "gpt-5.5",
          input: [],
        });
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBe(error);
      expect(mockCreate).toHaveBeenCalledTimes(1);
    });
  });

  // Streamed transport for operate() (issue #603)
  describe("executeStreamedRequest", () => {
    async function* events(list: Record<string, unknown>[]) {
      for (const event of list) yield event;
    }
    const completed = {
      id: "resp_1",
      output: [
        {
          encrypted_content: "enc",
          id: "rs_1",
          summary: [],
          type: "reasoning",
        },
        {
          arguments: '{"city":"NYC"}',
          call_id: "call_1",
          id: "fc_1",
          name: "get_weather",
          type: "function_call",
        },
      ],
      status: "completed",
      usage: { input_tokens: 4, output_tokens: 6, total_tokens: 10 },
    };

    beforeEach(() => {
      openAiAdapter.clearRuntimeNoTemperatureModels();
    });

    it("sends stream: true and returns the settled response", async () => {
      const mockCreate = vi.fn().mockResolvedValue(
        events([
          { delta: "{}", type: "response.function_call_arguments.delta" },
          { response: completed, type: "response.completed" },
        ]),
      );
      const onActivity = vi.fn();
      const controller = new AbortController();

      const result = await openAiAdapter.executeStreamedRequest(
        { responses: { create: mockCreate } },
        { input: [], model: "gpt-5.4" },
        controller.signal,
        { onActivity },
      );

      const [params, options] = mockCreate.mock.calls[0];
      expect(params.stream).toBe(true);
      expect(options).toEqual({ signal: controller.signal });
      expect(onActivity).toHaveBeenCalledTimes(2);
      expect(result).toBe(completed);
      const toolCalls = openAiAdapter.extractToolCalls(result);
      expect(toolCalls).toHaveLength(1);
      expect(toolCalls[0].callId).toBe("call_1");
      // Reasoning items survive for replay on the next tool turn
      expect(openAiAdapter.responseToHistoryItems(result)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: "rs_1", type: "reasoning" }),
        ]),
      );
    });

    it("retries without temperature on the streamed transport", async () => {
      const { BadRequestError } =
        await import("../../../providers/openai/client.js");
      // @ts-expect-error Mock doesn't require constructor args
      const error = new BadRequestError();
      (error as unknown as { status: number }).status = 400;
      error.message =
        "400 Unsupported parameter: 'temperature' is not supported with this model.";
      const mockCreate = vi
        .fn()
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce(
          events([{ response: completed, type: "response.completed" }]),
        );

      const result = await openAiAdapter.executeStreamedRequest(
        { responses: { create: mockCreate } },
        { input: [], model: "gpt-5.4", temperature: 0 },
      );

      expect(result).toBe(completed);
      expect(mockCreate).toHaveBeenCalledTimes(2);
      expect(mockCreate.mock.calls[1][0].temperature).toBeUndefined();
      expect(mockCreate.mock.calls[1][0].stream).toBe(true);
    });
  });
});
