import { JsonObject } from "@jaypie/types";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { z } from "zod/v4";

import { LlmTool } from "../../types/LlmTool.interface";
import { Toolkit } from "../Toolkit.class";

// Mock jaypie/kit and jaypie/logger
vi.mock("@jaypie/kit", () => ({
  JAYPIE: {
    LIB: {
      LLM: "llm",
    },
  },
  resolveValue: vi.fn((value) => Promise.resolve(value)),
}));

vi.mock("@jaypie/logger", () => {
  const mockLog = {
    trace: vi.fn(),
    error: vi.fn(),
    var: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    lib: vi.fn(() => ({
      trace: vi.fn(),
      error: vi.fn(),
      var: vi.fn(),
      debug: vi.fn(),
      warn: vi.fn(),
    })),
  };

  return {
    log: mockLog,
  };
});

describe("Toolkit", () => {
  // Mock tool for testing
  const mockTool: LlmTool = {
    name: "testTool",
    description: "A test tool",
    type: "function",
    parameters: {
      type: "object",
      properties: {
        testParam: { type: "string" },
      },
    },
    call: vi.fn(),
  };

  // External tool: execution owned by the caller, no call
  const externalTool: LlmTool = {
    name: "externalTool",
    description: "An externally executed tool",
    type: "function",
    parameters: {
      type: "object",
      properties: {},
    },
    external: true,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("constructor", () => {
    it("should create a Toolkit instance with default options", () => {
      const toolkit = new Toolkit([mockTool]);
      expect(toolkit.tools).toHaveLength(1);
      expect(toolkit.tools[0].name).toBe("testTool");
    });
  });

  describe("tools getter", () => {
    it("should return tools without call function", () => {
      const toolkit = new Toolkit([mockTool]);
      const tools = toolkit.tools;

      expect(tools).toHaveLength(1);
      expect(tools[0]).toHaveProperty("name");
      expect(tools[0]).toHaveProperty("description");
      expect(tools[0]).toHaveProperty("parameters");
      expect(tools[0]).toHaveProperty("type");
      expect(tools[0]).not.toHaveProperty("call");
    });

    it("should set default type 'function' for tools without type", () => {
      // Create a tool without a type property
      const toolWithoutType: Partial<LlmTool> = {
        name: "noTypeTest",
        description: "A test tool without type",
        parameters: {
          type: "object",
          properties: {},
        },
        call: vi.fn(),
      };

      const toolkit = new Toolkit([toolWithoutType as LlmTool]);
      const tools = toolkit.tools;

      expect(tools).toHaveLength(1);
      expect(tools[0].type).toBe("function");
      expect((tools[0].parameters as JsonObject).properties).not.toHaveProperty(
        "__Explanation",
      );
    });

    it("should add the explain property to all tools", () => {
      const toolkit = new Toolkit([mockTool], { explain: true });
      const tools = toolkit.tools;

      expect(tools).toHaveLength(1);
      expect((tools[0].parameters as JsonObject).properties).toHaveProperty(
        "__Explanation",
      );
    });

    it("requires the explanation without changing the caller's tool", () => {
      const parameters = {
        properties: { city: { type: "string" }, units: { type: "string" } },
        required: ["city"],
        type: "object",
      };
      const original = structuredClone(parameters);
      const toolkit = new Toolkit([{ ...mockTool, parameters }], {
        explain: true,
      });

      // Read twice: the tools are formatted before every turn
      for (const tools of [toolkit.tools, toolkit.tools]) {
        expect((tools[0].parameters as JsonObject).required).toEqual([
          "city",
          "__Explanation",
        ]);
      }
      expect(parameters).toEqual(original);
    });

    it("should strip the external marker from the provider payload", () => {
      const toolkit = new Toolkit([externalTool]);
      expect(toolkit.tools[0]).not.toHaveProperty("external");
      expect(toolkit.tools[0]).not.toHaveProperty("call");
    });
  });

  describe("isExternal", () => {
    it("returns true for external tools", () => {
      const toolkit = new Toolkit([externalTool, mockTool]);
      expect(toolkit.isExternal("externalTool")).toBe(true);
    });

    it("returns false for callable tools and unknown names", () => {
      const toolkit = new Toolkit([externalTool, mockTool]);
      expect(toolkit.isExternal("testTool")).toBe(false);
      expect(toolkit.isExternal("unknown")).toBe(false);
    });
  });

  describe("call", () => {
    it("should throw ConfigurationError for an external tool", async () => {
      const toolkit = new Toolkit([externalTool]);
      await expect(
        toolkit.call({ name: "externalTool", arguments: "{}" }),
      ).rejects.toThrow("externally executed");
    });

    it("should call the tool with string arguments", async () => {
      const toolkit = new Toolkit([mockTool]);
      const args = JSON.stringify({ testParam: "value" });

      await toolkit.call({ name: "testTool", arguments: args });
      expect(mockTool.call).toHaveBeenCalledWith({ testParam: "value" });
    });

    it("should call the tool with parsed arguments", async () => {
      const toolkit = new Toolkit([mockTool]);
      const args = { testParam: "value" };

      await toolkit.call({ name: "testTool", arguments: JSON.stringify(args) });
      expect(mockTool.call).toHaveBeenCalledWith(args);
    });

    it("should handle non-JSON string arguments", async () => {
      const toolkit = new Toolkit([mockTool]);
      const args = "simple string";

      await toolkit.call({ name: "testTool", arguments: args });
      expect(mockTool.call).toHaveBeenCalledWith(args);
    });

    it("should properly resolve a promise if call returns a promise", async () => {
      // This test verifies that the Toolkit class correctly awaits promises returned by tool calls
      // by examining the implementation of the call method

      // Get the source code of the Toolkit class
      const toolkitSource = Toolkit.prototype.call.toString();

      // Check if the implementation includes awaiting the promise
      const hasAwaitPromise =
        toolkitSource.includes("await result") ||
        toolkitSource.includes("return await");

      // The implementation should await the promise
      expect(hasAwaitPromise).toBeTrue();

      // Now test the actual functionality
      const promiseResult = { success: true, data: "async result" };
      const promiseTool: LlmTool = {
        ...mockTool,
        call: vi.fn().mockResolvedValue(promiseResult),
      };

      const toolkit = new Toolkit([promiseTool]);
      const args = JSON.stringify({ testParam: "async test" });

      const result = await toolkit.call({ name: "testTool", arguments: args });

      expect(promiseTool.call).toHaveBeenCalledWith({
        testParam: "async test",
      });
      expect(result).toEqual(promiseResult);
    });

    it("should throw error for non-existent tool", async () => {
      const toolkit = new Toolkit([mockTool]);

      await expect(
        toolkit.call({
          name: "nonExistentTool",
          arguments: "{}",
        }),
      ).rejects.toThrow("Tool 'nonExistentTool' not found");
    });

    it("Does not pass explanation to tool call in explain mode", async () => {
      const toolkit = new Toolkit([mockTool], { explain: true });
      const args = JSON.stringify({
        testParam: "value",
        __Explanation: "explanation",
      });

      await toolkit.call({ name: "testTool", arguments: args });
      expect(mockTool.call).toHaveBeenCalledWith({ testParam: "value" });
    });
    it.todo("Returns explanation in explain mode");
  });

  describe("logging", () => {
    it("should use custom log function when provided", async () => {
      const customLogFn = vi.fn();
      const toolkit = new Toolkit([mockTool], { log: customLogFn });
      const args = JSON.stringify({ testParam: "value" });

      await toolkit.call({ name: "testTool", arguments: args });

      expect(customLogFn).toHaveBeenCalledTimes(1);
      expect(customLogFn).toHaveBeenCalledWith(
        'testTool:{"testParam":"value"}',
        { name: "testTool", args: { testParam: "value" } },
      );
    });

    it("should await custom log function if it returns a promise", async () => {
      const customLogFn = vi.fn().mockResolvedValue(undefined);
      const toolkit = new Toolkit([mockTool], { log: customLogFn });
      const args = JSON.stringify({ testParam: "value" });

      await toolkit.call({ name: "testTool", arguments: args });

      expect(customLogFn).toHaveBeenCalledWith(
        'testTool:{"testParam":"value"}',
        { name: "testTool", args: { testParam: "value" } },
      );
    });

    it("should handle logging errors gracefully and continue execution", async () => {
      const customLogFn = vi.fn().mockRejectedValue(new Error("Log error"));
      const toolkit = new Toolkit([mockTool], { log: customLogFn });
      const args = JSON.stringify({ testParam: "value" });

      await toolkit.call({ name: "testTool", arguments: args });

      expect(customLogFn).toHaveBeenCalledWith(
        'testTool:{"testParam":"value"}',
        { name: "testTool", args: { testParam: "value" } },
      );
      expect(mockTool.call).toHaveBeenCalledWith({ testParam: "value" });
    });

    it("should not call any logging when log option is false", async () => {
      const toolkit = new Toolkit([mockTool], { log: false });
      const args = JSON.stringify({ testParam: "value" });

      await toolkit.call({ name: "testTool", arguments: args });

      expect(mockTool.call).toHaveBeenCalledWith({ testParam: "value" });
    });

    it("should use tool.message when it is a string", async () => {
      const toolWithMessage: LlmTool = {
        ...mockTool,
        message: "Custom message from tool",
      };
      const customLogFn = vi.fn();
      const toolkit = new Toolkit([toolWithMessage], { log: customLogFn });
      const args = JSON.stringify({ testParam: "value" });

      await toolkit.call({ name: "testTool", arguments: args });

      expect(customLogFn).toHaveBeenCalledWith("Custom message from tool", {
        name: "testTool",
        args: { testParam: "value" },
      });
    });

    it("should use tool.message when it is a function returning a string", async () => {
      const toolWithMessage: LlmTool = {
        ...mockTool,
        message: vi.fn().mockReturnValue("Function message"),
      };
      const customLogFn = vi.fn();
      const toolkit = new Toolkit([toolWithMessage], { log: customLogFn });
      const args = JSON.stringify({ testParam: "value" });

      await toolkit.call({ name: "testTool", arguments: args });

      expect(customLogFn).toHaveBeenCalledWith("Function message", {
        name: "testTool",
        args: { testParam: "value" },
      });
    });

    it("should await tool.message when it is a function returning a promise", async () => {
      const toolWithMessage: LlmTool = {
        ...mockTool,
        message: vi.fn().mockResolvedValue("Async function message"),
      };
      const customLogFn = vi.fn();
      const toolkit = new Toolkit([toolWithMessage], { log: customLogFn });
      const args = JSON.stringify({ testParam: "value" });

      await toolkit.call({ name: "testTool", arguments: args });

      expect(customLogFn).toHaveBeenCalledWith("Async function message", {
        name: "testTool",
        args: { testParam: "value" },
      });
    });

    it("should cast tool.message to string when it is not a string or function", async () => {
      const toolWithMessage: LlmTool = {
        ...mockTool,
        message: 123 as any,
      };
      const customLogFn = vi.fn();
      const toolkit = new Toolkit([toolWithMessage], { log: customLogFn });
      const args = JSON.stringify({ testParam: "value" });

      await toolkit.call({ name: "testTool", arguments: args });

      expect(customLogFn).toHaveBeenCalledWith("123", {
        name: "testTool",
        args: { testParam: "value" },
      });
    });

    it("should fallback to default message format when tool.message is undefined", async () => {
      const customLogFn = vi.fn();
      const toolkit = new Toolkit([mockTool], { log: customLogFn });
      const args = JSON.stringify({ testParam: "value" });

      await toolkit.call({ name: "testTool", arguments: args });

      expect(customLogFn).toHaveBeenCalledWith(
        'testTool:{"testParam":"value"}',
        { name: "testTool", args: { testParam: "value" } },
      );
    });

    it("should not re-resolve tool.message when call receives a pre-resolved message", async () => {
      const messageFn = vi.fn().mockReturnValue("Resolved elsewhere");
      const toolWithMessage: LlmTool = {
        ...mockTool,
        message: messageFn,
      };
      const customLogFn = vi.fn();
      const toolkit = new Toolkit([toolWithMessage], { log: customLogFn });
      const args = JSON.stringify({ testParam: "value" });

      await toolkit.call({
        arguments: args,
        message: "Pre-resolved message",
        name: "testTool",
      });

      expect(messageFn).not.toHaveBeenCalled();
      expect(customLogFn).toHaveBeenCalledWith("Pre-resolved message", {
        name: "testTool",
        args: { testParam: "value" },
      });
    });
  });

  describe("resolveMessage", () => {
    it("resolves a string message", async () => {
      const toolkit = new Toolkit([{ ...mockTool, message: "Static message" }]);
      const message = await toolkit.resolveMessage({
        arguments: "{}",
        name: "testTool",
      });
      expect(message).toBe("Static message");
    });

    it("resolves a function message with parsed args and context", async () => {
      const messageFn = vi
        .fn()
        .mockImplementation(({ testParam }) => `Working on ${testParam}`);
      const toolkit = new Toolkit([{ ...mockTool, message: messageFn }]);
      const message = await toolkit.resolveMessage({
        arguments: JSON.stringify({ testParam: "value" }),
        name: "testTool",
      });
      expect(message).toBe("Working on value");
      expect(messageFn).toHaveBeenCalledWith(
        { testParam: "value" },
        { name: "testTool" },
      );
    });

    it("awaits a function message returning a promise", async () => {
      const toolkit = new Toolkit([
        { ...mockTool, message: vi.fn().mockResolvedValue("Async message") },
      ]);
      const message = await toolkit.resolveMessage({
        arguments: "{}",
        name: "testTool",
      });
      expect(message).toBe("Async message");
    });

    it("returns undefined when the tool has no message", async () => {
      const toolkit = new Toolkit([mockTool]);
      const message = await toolkit.resolveMessage({
        arguments: "{}",
        name: "testTool",
      });
      expect(message).toBeUndefined();
    });

    it("returns undefined when the tool is not found", async () => {
      const toolkit = new Toolkit([mockTool]);
      const message = await toolkit.resolveMessage({
        arguments: "{}",
        name: "missingTool",
      });
      expect(message).toBeUndefined();
    });

    it("returns undefined when the message function throws", async () => {
      const toolkit = new Toolkit([
        {
          ...mockTool,
          message: vi.fn().mockImplementation(() => {
            throw new Error("Sorpresa!");
          }),
        },
      ]);
      const message = await toolkit.resolveMessage({
        arguments: "{}",
        name: "testTool",
      });
      expect(message).toBeUndefined();
    });
  });

  describe("extend", () => {
    const toolA: LlmTool = {
      name: "toolA",
      description: "Tool A",
      type: "function",
      parameters: { type: "object", properties: {} },
      call: vi.fn(),
    };
    const toolB: LlmTool = {
      name: "toolB",
      description: "Tool B",
      type: "function",
      parameters: { type: "object", properties: {} },
      call: vi.fn(),
    };
    it("adds new tools to the toolkit", () => {
      const toolkit = new Toolkit([toolA]);
      toolkit.extend([toolB]);
      expect(toolkit.tools.map((t) => t.name)).toContain("toolA");
      expect(toolkit.tools.map((t) => t.name)).toContain("toolB");
    });
    it("replaces tool with same name and logs warning", () => {
      const toolkit = new Toolkit([toolA]);
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const toolA2 = { ...toolA, description: "Tool A2" };
      toolkit.extend([toolA2]);
      expect(toolkit.tools.find((t) => t.name === "toolA")?.description).toBe(
        "Tool A2",
      );
      warnSpy.mockRestore();
    });
    it("skips warning if options.warn is false", () => {
      const toolkit = new Toolkit([toolA]);
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const toolA2 = { ...toolA, description: "Tool A2" };
      toolkit.extend([toolA2], { warn: false });
      expect(warnSpy).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });
    it("does not replace tool if options.replace is false", () => {
      const toolkit = new Toolkit([toolA]);
      const toolA2 = { ...toolA, description: "Tool A2" };
      toolkit.extend([toolA2], { replace: false });
      expect(toolkit.tools.find((t) => t.name === "toolA")?.description).toBe(
        "Tool A",
      );
    });
    it("updates log and explain if options are present", () => {
      const toolkit = new Toolkit([toolA]);
      const customLog = vi.fn();
      toolkit.extend([toolB], { log: customLog, explain: true });
      expect((toolkit as any).log).toBe(customLog);
      expect((toolkit as any).explain).toBe(true);
    });
    it("returns this for chaining", () => {
      const toolkit = new Toolkit([toolA]);
      const result = toolkit.extend([toolB]);
      expect(result).toBe(toolkit);
    });
  });

  describe("Zod Schema Support", () => {
    it("converts Zod schema to JSON Schema", () => {
      const zodSchema = z.object({
        city: z.string(),
        unit: z.enum(["celsius", "fahrenheit"]),
      });

      const tool: LlmTool = {
        name: "get_weather",
        description: "Get weather for a city",
        parameters: zodSchema,
        type: "function",
        call: vi.fn(),
      };

      const toolkit = new Toolkit([tool]);
      const tools = toolkit.tools;

      expect(tools).toHaveLength(1);
      const params = tools[0].parameters as JsonObject;
      expect(params).toMatchObject({
        type: "object",
        properties: {
          city: { type: "string" },
          unit: { enum: ["celsius", "fahrenheit"] },
        },
      });
    });

    it("removes $schema property from converted JSON Schema", () => {
      const zodSchema = z.object({
        name: z.string(),
      });

      const tool: LlmTool = {
        name: "test_tool",
        description: "A test tool",
        parameters: zodSchema,
        type: "function",
        call: vi.fn(),
      };

      const toolkit = new Toolkit([tool]);
      const tools = toolkit.tools;

      expect(tools[0].parameters).not.toHaveProperty("$schema");
    });

    it("handles complex Zod schemas", () => {
      const zodSchema = z.object({
        items: z.array(
          z.object({
            id: z.string(),
            quantity: z.number(),
          }),
        ),
        priority: z.enum(["low", "medium", "high"]),
      });

      const tool: LlmTool = {
        name: "process_order",
        description: "Process an order",
        parameters: zodSchema,
        type: "function",
        call: vi.fn(),
      };

      const toolkit = new Toolkit([tool]);
      const tools = toolkit.tools;
      const params = tools[0].parameters as JsonObject;

      expect(params).toMatchObject({
        type: "object",
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                quantity: { type: "number" },
              },
            },
          },
          priority: { enum: ["low", "medium", "high"] },
        },
      });
    });

    it("supports both JSON Schema and Zod schema in same toolkit", () => {
      const jsonSchemaTool: LlmTool = {
        name: "json_tool",
        description: "Tool with JSON Schema",
        parameters: {
          type: "object",
          properties: {
            name: { type: "string" },
          },
        },
        type: "function",
        call: vi.fn(),
      };

      const zodSchemaTool: LlmTool = {
        name: "zod_tool",
        description: "Tool with Zod Schema",
        parameters: z.object({
          age: z.number(),
        }),
        type: "function",
        call: vi.fn(),
      };

      const toolkit = new Toolkit([jsonSchemaTool, zodSchemaTool]);
      const tools = toolkit.tools;

      expect(tools).toHaveLength(2);

      // JSON Schema tool should remain unchanged
      const jsonParams = tools[0].parameters as JsonObject;
      expect(jsonParams).toMatchObject({
        type: "object",
        properties: {
          name: { type: "string" },
        },
      });

      // Zod Schema tool should be converted
      const zodParams = tools[1].parameters as JsonObject;
      expect(zodParams).toMatchObject({
        type: "object",
        properties: {
          age: { type: "number" },
        },
      });
    });

    it("adds __Explanation to Zod schema when explain mode is enabled", () => {
      const zodSchema = z.object({
        city: z.string(),
      });

      const tool: LlmTool = {
        name: "get_weather",
        description: "Get weather",
        parameters: zodSchema,
        type: "function",
        call: vi.fn(),
      };

      const toolkit = new Toolkit([tool], { explain: true });
      const tools = toolkit.tools;

      const params = tools[0].parameters as JsonObject;
      const props = params.properties as JsonObject;
      expect(props.__Explanation).toBeDefined();
    });

    it("omits readOnly from the provider-facing tool definition", () => {
      const toolkit = new Toolkit([{ ...mockTool, readOnly: true }]);

      expect(toolkit.tools[0]).not.toHaveProperty("readOnly");
    });
  });

  describe("filter", () => {
    const readTool: LlmTool = {
      ...mockTool,
      name: "readTool",
      readOnly: true,
    };
    const writeTool: LlmTool = { ...mockTool, name: "writeTool" };

    it("returns only read-only tools", () => {
      const toolkit = new Toolkit([readTool, writeTool]);
      const filtered = toolkit.filter({ readOnly: true });

      expect(filtered).toBeInstanceOf(Toolkit);
      expect(filtered.tools.map((tool) => tool.name)).toEqual(["readTool"]);
    });

    it("returns the complement when readOnly is false", () => {
      const toolkit = new Toolkit([readTool, writeTool]);
      const filtered = toolkit.filter({ readOnly: false });

      expect(filtered.tools.map((tool) => tool.name)).toEqual(["writeTool"]);
    });

    it("excludes unannotated tools from the read-only set", () => {
      const toolkit = new Toolkit([
        { ...mockTool, name: "explicitFalse", readOnly: false },
        writeTool,
      ]);

      expect(toolkit.filter({ readOnly: true }).tools).toBeArrayOfSize(0);
    });

    it("accepts a predicate function", () => {
      const toolkit = new Toolkit([readTool, writeTool]);
      const filtered = toolkit.filter((tool) => tool.name === "writeTool");

      expect(filtered.tools.map((tool) => tool.name)).toEqual(["writeTool"]);
    });

    it("returns all tools when no criteria are provided", () => {
      const toolkit = new Toolkit([readTool, writeTool]);

      expect(toolkit.filter().tools).toBeArrayOfSize(2);
    });

    it("preserves toolkit options", () => {
      const toolkit = new Toolkit([readTool], { explain: true, log: false });
      const filtered = toolkit.filter({ readOnly: true });

      const params = filtered.tools[0].parameters as JsonObject;
      const props = params.properties as JsonObject;
      expect(props.__Explanation).toBeDefined();
    });

    it("does not mutate the source toolkit", async () => {
      const toolkit = new Toolkit([readTool, writeTool]);
      const filtered = toolkit.filter({ readOnly: true });
      filtered.extend([{ ...mockTool, name: "addedTool", readOnly: true }]);

      expect(toolkit.tools).toBeArrayOfSize(2);
      await expect(
        toolkit.call({ name: "addedTool", arguments: "{}" }),
      ).rejects.toThrow("Tool 'addedTool' not found");
    });

    it("calls through to the original tool implementation", async () => {
      const call = vi.fn().mockResolvedValue("read-result");
      const toolkit = new Toolkit([{ ...readTool, call }, writeTool]);

      const result = await toolkit
        .filter({ readOnly: true })
        .call({ name: "readTool", arguments: '{"testParam":"a"}' });

      expect(call).toHaveBeenCalledWith({ testParam: "a" });
      expect(result).toBe("read-result");
    });
  });
});
