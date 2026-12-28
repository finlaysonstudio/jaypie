import { afterEach, describe, expect, it, vi } from "vitest";

// Subject
import Llm from "../Llm.js";
import { DEFAULT, PROVIDER } from "../constants.js";
import {
  LlmAbortError,
  LlmIncompleteError,
  LlmTimeoutError,
} from "../errors/LlmError.js";
import {
  LlmMessageRole,
  LlmResponseErrorReason,
  LlmResponseStatus,
} from "../types/LlmProvider.interface.js";

// Track mock calls for testing
let openAiOperateMock = vi.fn();
let anthropicOperateMock = vi.fn();
let geminiOperateMock = vi.fn();

// Mock OpenAiProvider
vi.mock("../providers/openai/index.js", () => ({
  OpenAiProvider: vi.fn().mockImplementation(
    class {
      send = vi.fn().mockResolvedValue("Mocked OpenAI response");
      operate = openAiOperateMock;
    } as any,
  ),
}));

vi.mock("../providers/anthropic/AnthropicProvider.class.js", () => ({
  AnthropicProvider: vi.fn().mockImplementation(
    class {
      send = vi.fn().mockResolvedValue("Mocked Anthropic response");
      operate = anthropicOperateMock;
    } as any,
  ),
}));

vi.mock("../providers/google/GoogleProvider.class.js", () => ({
  GoogleProvider: vi.fn().mockImplementation(
    class {
      send = vi.fn().mockResolvedValue("Mocked Gemini response");
      operate = geminiOperateMock;
    } as any,
  ),
}));

vi.mock("@jaypie/logger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@jaypie/logger")>();
  return {
    ...actual,
    default: {
      debug: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      trace: vi.fn(),
      warn: vi.fn(),
    },
  };
});

afterEach(() => {
  vi.clearAllMocks();
  // Reset mocks to default success behavior
  openAiOperateMock.mockResolvedValue({
    content: "Mocked OpenAI operate response",
    provider: "openai",
  });
  anthropicOperateMock.mockResolvedValue({
    content: "Mocked Anthropic operate response",
    provider: "anthropic",
  });
  geminiOperateMock.mockResolvedValue({
    content: "Mocked Gemini operate response",
    provider: "google",
  });
});

describe("Llm Class", () => {
  it("Works", () => {
    expect(Llm).toBeFunction();
    expect(Llm).toBeClass();
    const llm = new Llm();
    expect(llm).toBeDefined();
    expect(llm).toBeInstanceOf(Llm);
  });

  it("Sets provider with default value", () => {
    const llm = new Llm();
    expect(llm["_provider"]).toBe(DEFAULT.PROVIDER.NAME);
  });

  it("Sets custom provider when provided", () => {
    const customProvider = PROVIDER.OPENAI.NAME;
    const llm = new Llm(customProvider);
    expect(llm["_provider"]).toBe(customProvider);
  });

  it("Sets custom provider when provided with Anthropic", () => {
    const customProvider = PROVIDER.ANTHROPIC.NAME;
    const llm = new Llm(customProvider);
    expect(llm["_provider"]).toBe(customProvider);
  });

  it("Sets google provider when provided", () => {
    const llm = new Llm(PROVIDER.GOOGLE.NAME);
    expect(llm["_provider"]).toBe(PROVIDER.GOOGLE.NAME);
  });

  it("Accepts legacy gemini provider name as google", () => {
    const llm = new Llm("gemini");
    expect(llm["_provider"]).toBe(PROVIDER.GOOGLE.NAME);
  });

  it("Determines provider from model when model is provided", () => {
    const llm = new Llm(undefined, { model: "gpt-4" });
    expect(llm["_provider"]).toBe(PROVIDER.OPENAI.NAME);
  });

  it("Determines provider from Anthropic model", () => {
    const llm = new Llm(undefined, { model: "claude-3-opus" });
    expect(llm["_provider"]).toBe(PROVIDER.ANTHROPIC.NAME);
  });

  it("Prefers determined provider over original when model is provided", () => {
    const llm = new Llm(PROVIDER.ANTHROPIC.NAME, { model: "gpt-4" });
    expect(llm["_provider"]).toBe(PROVIDER.OPENAI.NAME);
  });

  it("Falls back to original provider when model provider cannot be determined", () => {
    const llm = new Llm(PROVIDER.OPENAI.NAME, { model: "unknown-model" });
    expect(llm["_provider"]).toBe(PROVIDER.OPENAI.NAME);
  });

  it("Preserves model when model name is passed as first argument (#213)", () => {
    const llm = new Llm("gemini-3-flash-preview");
    expect(llm["_provider"]).toBe(PROVIDER.GOOGLE.NAME);
    expect(llm["_options"].model).toBe("gemini-3-flash-preview");
  });

  it("Preserves non-default OpenAI model passed as first argument (#213)", () => {
    const llm = new Llm("gpt-5-mini");
    expect(llm["_provider"]).toBe(PROVIDER.OPENAI.NAME);
    expect(llm["_options"].model).toBe("gpt-5-mini");
  });

  it("Throws ConfigurationError for unsupported provider", () => {
    expect(() => {
      new Llm("unsupported-provider" as any);
    }).toThrowError("Unable to determine provider from: unsupported-provider");
  });

  describe("send", () => {
    it("has a send method", () => {
      const llm = new Llm();
      expect(llm.send).toBeFunction();
    });

    it("returns a response when using OpenAI provider", async () => {
      const llm = new Llm(PROVIDER.OPENAI.NAME);
      const message = "Hello, world!";
      const response = await llm.send(message);
      expect(response).toBeDefined();
      expect(typeof response).toBe("string");
    });

    it("returns a response when using Anthropic provider", async () => {
      const llm = new Llm(PROVIDER.ANTHROPIC.NAME);
      const message = "Hello, world!";
      const response = await llm.send(message);
      expect(response).toBeDefined();
      expect(typeof response).toBe("string");
    });
  });

  describe("static send", () => {
    it("has a static send method", () => {
      expect(Llm.send).toBeFunction();
    });

    it("uses default provider when no llm option provided", async () => {
      const message = "Hello, world!";
      const response = await Llm.send(message);
      expect(response).toBeDefined();
      expect(typeof response).toBe("string");
    });

    it("uses specified provider when llm option provided", async () => {
      const message = "Hello, world!";
      const response = await Llm.send(message, { llm: PROVIDER.OPENAI.NAME });
      expect(response).toBeDefined();
      expect(typeof response).toBe("string");
    });

    it("passes message options correctly", async () => {
      const message = "Hello, world!";
      const options = { temperature: 0.7, llm: PROVIDER.OPENAI.NAME };
      const response = await Llm.send(message, options);
      expect(response).toBeDefined();
      expect(typeof response).toBe("string");
    });
  });

  describe("static operate", () => {
    it("has a static operate method", () => {
      expect(Llm.operate).toBeFunction();
    });

    it("determines provider from model when no llm option provided", async () => {
      const input = "test input";
      const options = { model: "gpt-4" };

      const result = await Llm.operate(input, options);
      expect(result.content).toBe("Mocked OpenAI operate response");
    });

    it("uses explicitly provided llm over determined provider", async () => {
      const input = "test input";
      const options = { model: "gpt-4", llm: PROVIDER.ANTHROPIC.NAME };

      const result = await Llm.operate(input, options);
      expect(result.content).toBe("Mocked Anthropic operate response");
    });

    it("falls back to default when model provider cannot be determined", async () => {
      const input = "test input";
      const options = { model: "unknown-model" };

      const result = await Llm.operate(input, options);
      expect(result.content).toBe("Mocked OpenAI operate response");
    });
  });

  describe("fallback", () => {
    describe("no fallback configured", () => {
      it("behaves as before when no fallback is configured", async () => {
        const llm = new Llm(PROVIDER.OPENAI.NAME);
        const result = await llm.operate("test");

        expect(result.content).toBe("Mocked OpenAI operate response");
        expect(result.fallbackUsed).toBe(false);
        expect(result.fallbackAttempts).toBe(1);
        expect(result.provider).toBe("openai");
      });

      it("throws error when primary fails and no fallback configured", async () => {
        openAiOperateMock.mockRejectedValue(new Error("Primary failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME);
        await expect(llm.operate("test")).rejects.toThrow("Primary failed");
      });
    });

    describe("single fallback", () => {
      it("returns primary response when primary succeeds", async () => {
        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });

        const result = await llm.operate("test");

        expect(result.content).toBe("Mocked OpenAI operate response");
        expect(result.fallbackUsed).toBe(false);
        expect(result.fallbackAttempts).toBe(1);
        expect(result.provider).toBe("openai");
        expect(anthropicOperateMock).not.toHaveBeenCalled();
      });

      it("returns fallback response when primary fails", async () => {
        openAiOperateMock.mockRejectedValue(new Error("Primary failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });

        const result = await llm.operate("test");

        expect(result.content).toBe("Mocked Anthropic operate response");
        expect(result.fallbackUsed).toBe(true);
        expect(result.fallbackAttempts).toBe(2);
        expect(result.provider).toBe("anthropic");
      });

      it("gives the fallback messages the primary already drained", async () => {
        const queue = [{ content: "Wait", role: LlmMessageRole.User }];
        openAiOperateMock.mockImplementation(async (_input, { messages }) => {
          await messages({ turn: 1 });
          throw new Error("Primary failed");
        });
        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });

        await llm.operate("test", { messages: () => queue.splice(0) });

        const [, options] = anthropicOperateMock.mock.calls.at(-1)!;
        expect(await options.messages({ turn: 1 })).toEqual([
          { content: "Wait", role: LlmMessageRole.User },
        ]);
        expect(await options.messages({ turn: 2 })).toEqual([]);
      });

      it("uses fallback model when specified", async () => {
        openAiOperateMock.mockRejectedValue(new Error("Primary failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [
            { provider: PROVIDER.ANTHROPIC.NAME, model: "claude-3-opus" },
          ],
        });

        const result = await llm.operate("test");

        expect(result.fallbackUsed).toBe(true);
        expect(result.provider).toBe("anthropic");
      });
    });

    describe("incomplete response", () => {
      const cutOff = (content: string, provider: string) => ({
        content,
        error: {
          detail: "Model stopped before finishing: max_output_tokens",
          reason: "incomplete",
          status: 502,
          title: "Incomplete Response",
        },
        provider,
        status: "incomplete",
        stopReason: "max_tokens",
      });

      it("fails over when the primary returns an incomplete response", async () => {
        openAiOperateMock.mockResolvedValue(
          cutOff("Truncated partial", "openai"),
        );

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });

        const result = await llm.operate("test");

        expect(result.content).toBe("Mocked Anthropic operate response");
        expect(result.fallbackUsed).toBe(true);
        expect(result.fallbackAttempts).toBe(2);
        expect(result.provider).toBe("anthropic");
      });

      it("returns a lone model's incomplete response", async () => {
        openAiOperateMock.mockResolvedValue(cutOff("Partial", "openai"));

        const llm = new Llm(PROVIDER.OPENAI.NAME);
        const result = await llm.operate("test");

        expect(result.content).toBe("Partial");
        expect(result.status).toBe(LlmResponseStatus.Incomplete);
        expect(result.fallbackAttempts).toBe(1);
        expect(openAiOperateMock).toHaveBeenCalledTimes(1);
      });

      it("returns the last incomplete when the whole chain cuts off, without lingering", async () => {
        openAiOperateMock.mockResolvedValue(cutOff("Partial A", "openai"));
        anthropicOperateMock.mockResolvedValue(
          cutOff("Partial B", "anthropic"),
        );

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });
        const result = await llm.operate("test");

        expect(result.content).toBe("Partial B");
        expect(result.status).toBe(LlmResponseStatus.Incomplete);
        expect(result.fallbackAttempts).toBe(2);
        expect(result.fallbackUsed).toBe(true);
        expect(openAiOperateMock).toHaveBeenCalledTimes(1);
      });

      it("returns the primary's incomplete when the fallback throws", async () => {
        openAiOperateMock.mockResolvedValue(cutOff("Partial", "openai"));
        anthropicOperateMock.mockRejectedValue(new Error("Anthropic failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });
        const result = await llm.operate("test");

        expect(result.content).toBe("Partial");
        expect(result.fallbackAttempts).toBe(2);
        expect(result.fallbackUsed).toBe(false);
        expect(result.provider).toBe("openai");
      });

      it("does not fail over on a loop policy stop", async () => {
        openAiOperateMock.mockResolvedValue({
          content: "",
          error: {
            detail: "Model requested function call but exceeded 1 turns",
            reason: "max_turns",
            status: 429,
            title: "Too Many Requests",
          },
          provider: "openai",
          status: "incomplete",
        });

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });
        const result = await llm.operate("test");

        expect(result.error?.reason).toBe(LlmResponseErrorReason.MaxTurns);
        expect(result.fallbackAttempts).toBe(1);
        expect(anthropicOperateMock).not.toHaveBeenCalled();
      });

      describe("empty response (issue #608)", () => {
        const empty = (provider: string) => ({
          content: undefined,
          error: {
            detail: "Model returned no content: STOP",
            reason: "incomplete",
            status: 502,
            title: "Incomplete Response",
          },
          provider,
          status: "incomplete",
          stopReason: "other",
        });

        it("fails over when the primary returns no content", async () => {
          openAiOperateMock.mockResolvedValue(empty("openai"));

          const llm = new Llm(PROVIDER.OPENAI.NAME, {
            fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
          });
          const result = await llm.operate("test");

          expect(result.content).toBe("Mocked Anthropic operate response");
          expect(result.fallbackUsed).toBe(true);
          expect(result.provider).toBe("anthropic");
        });

        it("throws when a lone model returns no content", async () => {
          openAiOperateMock.mockResolvedValue(empty("openai"));

          const llm = new Llm(PROVIDER.OPENAI.NAME);
          const error = await llm.operate("test").catch((thrown) => thrown);

          expect(error).toBeInstanceOf(LlmIncompleteError);
          expect(error.status).toBe(502);
          expect(error.message).toBe("Model returned no content: STOP");
          expect(error.response.stopReason).toBe("other");
        });

        it("throws when the whole chain returns no content", async () => {
          openAiOperateMock.mockResolvedValue(empty("openai"));
          anthropicOperateMock.mockResolvedValue(empty("anthropic"));

          const llm = new Llm(PROVIDER.OPENAI.NAME, {
            fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
          });

          await expect(llm.operate("test")).rejects.toBeInstanceOf(
            LlmIncompleteError,
          );
          expect(openAiOperateMock).toHaveBeenCalledTimes(1);
          expect(anthropicOperateMock).toHaveBeenCalledTimes(1);
        });

        it("returns an earlier partial over a later empty response", async () => {
          openAiOperateMock.mockResolvedValue(cutOff("Partial", "openai"));
          anthropicOperateMock.mockResolvedValue(empty("anthropic"));

          const llm = new Llm(PROVIDER.OPENAI.NAME, {
            fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
          });

          const result = await llm.operate("test");

          expect(result.content).toBe("Partial");
          expect(result.provider).toBe("openai");
          expect(result.status).toBe(LlmResponseStatus.Incomplete);
        });
      });

      describe("incomplete: throw", () => {
        it("throws LlmIncompleteError carrying the response", async () => {
          openAiOperateMock.mockResolvedValue(cutOff("Partial", "openai"));

          const llm = new Llm(PROVIDER.OPENAI.NAME);
          const error = await llm
            .operate("test", { incomplete: "throw" })
            .catch((thrown) => thrown);

          expect(error).toBeInstanceOf(LlmIncompleteError);
          expect(error.status).toBe(502);
          expect(error.provider).toBe("openai");
          expect(error.response.content).toBe("Partial");
          expect(error.response.stopReason).toBe("max_tokens");
          expect(openAiOperateMock).toHaveBeenCalledTimes(1);
        });

        it("returns the fallback's answer after failing over", async () => {
          openAiOperateMock.mockResolvedValue(cutOff("Partial", "openai"));

          const llm = new Llm(PROVIDER.OPENAI.NAME, {
            fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
          });
          const result = await llm.operate("test", { incomplete: "throw" });

          expect(result.content).toBe("Mocked Anthropic operate response");
          expect(result.fallbackUsed).toBe(true);
        });

        it("throws once the whole chain cuts off", async () => {
          openAiOperateMock.mockResolvedValue(cutOff("Partial A", "openai"));
          anthropicOperateMock.mockResolvedValue(
            cutOff("Partial B", "anthropic"),
          );

          const llm = new Llm(PROVIDER.OPENAI.NAME, {
            fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
          });

          await expect(
            llm.operate("test", { incomplete: "throw" }),
          ).rejects.toBeInstanceOf(LlmIncompleteError);
          expect(openAiOperateMock).toHaveBeenCalledTimes(1);
          expect(anthropicOperateMock).toHaveBeenCalledTimes(1);
        });
      });
    });

    describe("chain of fallbacks", () => {
      it("tries each provider in order until success", async () => {
        openAiOperateMock.mockRejectedValue(new Error("OpenAI failed"));
        anthropicOperateMock.mockRejectedValue(new Error("Anthropic failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [
            { provider: PROVIDER.ANTHROPIC.NAME },
            { provider: PROVIDER.GOOGLE.NAME },
          ],
        });

        const result = await llm.operate("test");

        expect(result.content).toBe("Mocked Gemini operate response");
        expect(result.fallbackUsed).toBe(true);
        expect(result.fallbackAttempts).toBe(3);
        expect(result.provider).toBe("google");
      });

      it("throws last error when all providers fail", async () => {
        openAiOperateMock.mockRejectedValue(new Error("OpenAI failed"));
        anthropicOperateMock.mockRejectedValue(new Error("Anthropic failed"));
        geminiOperateMock.mockRejectedValue(new Error("Gemini failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [
            { provider: PROVIDER.ANTHROPIC.NAME },
            { provider: PROVIDER.GOOGLE.NAME },
          ],
        });

        // The chain is spent, so the primary lingers and its error is final
        await expect(llm.operate("test")).rejects.toThrow("OpenAI failed");
        expect(openAiOperateMock).toHaveBeenCalledTimes(2);
        expect(anthropicOperateMock).toHaveBeenCalledTimes(1);
        expect(geminiOperateMock).toHaveBeenCalledTimes(1);
      });

      it("lingers on the primary once the chain is spent", async () => {
        openAiOperateMock
          .mockRejectedValueOnce(new Error("OpenAI failed"))
          .mockResolvedValueOnce({
            content: "Lingered",
            history: [],
            output: [],
            reasoning: [],
            responses: [],
            status: "completed",
            usage: [],
          });
        anthropicOperateMock.mockRejectedValue(new Error("Anthropic failed"));
        geminiOperateMock.mockRejectedValue(new Error("Gemini failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [
            { provider: PROVIDER.ANTHROPIC.NAME },
            { provider: PROVIDER.GOOGLE.NAME },
          ],
        });

        const result = await llm.operate("test");

        expect(result.content).toBe("Lingered");
        expect(result.fallbackAttempts).toBe(4);
        expect(result.provider).toBe(PROVIDER.OPENAI.NAME);
      });

      it("never falls over on a caller abort", async () => {
        openAiOperateMock.mockRejectedValue(new LlmAbortError());

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });

        await expect(llm.operate("test")).rejects.toBeInstanceOf(LlmAbortError);
        expect(openAiOperateMock).toHaveBeenCalledTimes(1);
        expect(anthropicOperateMock).not.toHaveBeenCalled();
      });

      it("falls over on an attempt timeout", async () => {
        openAiOperateMock.mockRejectedValueOnce(new LlmTimeoutError());

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });
        const result = await llm.operate("test");

        expect(result.fallbackUsed).toBe(true);
        expect(anthropicOperateMock).toHaveBeenCalledTimes(1);
      });
    });

    describe("attempt timeout", () => {
      it("carries the call timeout to every chain attempt and the linger pass", async () => {
        openAiOperateMock.mockRejectedValue(new Error("OpenAI failed"));
        anthropicOperateMock.mockRejectedValue(new Error("Anthropic failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });

        await expect(llm.operate("test", { timeout: 60_000 })).rejects.toThrow(
          "OpenAI failed",
        );

        expect(openAiOperateMock.mock.calls[0][1].timeout).toBe(60_000);
        expect(anthropicOperateMock.mock.calls[0][1].timeout).toBe(60_000);
        expect(openAiOperateMock.mock.calls[1][1].timeout).toBe(60_000);
      });

      it("lets a chain entry replace the call timeout", async () => {
        openAiOperateMock.mockRejectedValueOnce(new Error("OpenAI failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME, timeout: 120_000 }],
        });
        await llm.operate("test", { timeout: 60_000 });

        expect(openAiOperateMock.mock.calls[0][1].timeout).toBe(60_000);
        expect(anthropicOperateMock.mock.calls[0][1].timeout).toBe(120_000);
      });
    });

    describe("effort", () => {
      it("carries an effort map to every attempt for the loop to resolve", async () => {
        openAiOperateMock.mockRejectedValueOnce(new Error("OpenAI failed"));
        const effort = { anthropic: "high", default: "low" } as const;

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });
        await llm.operate("test", { effort });

        expect(openAiOperateMock.mock.calls[0][1].effort).toEqual(effort);
        expect(anthropicOperateMock.mock.calls[0][1].effort).toEqual(effort);
      });

      it("lets a chain entry replace the call effort", async () => {
        openAiOperateMock.mockRejectedValueOnce(new Error("OpenAI failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ effort: "lowest", provider: PROVIDER.ANTHROPIC.NAME }],
        });
        await llm.operate("test", { effort: { default: "high" } });

        expect(openAiOperateMock.mock.calls[0][1].effort).toEqual({
          default: "high",
        });
        expect(anthropicOperateMock.mock.calls[0][1].effort).toBe("lowest");
      });
    });

    describe("modelOptions", () => {
      it("carries modelOptions to every attempt for the loop to resolve", async () => {
        openAiOperateMock.mockRejectedValue(new Error("OpenAI failed"));
        anthropicOperateMock.mockRejectedValue(new Error("Anthropic failed"));
        const modelOptions = {
          anthropic: { thinking: { type: "enabled" } },
          openai: { reasoning: { summary: "detailed" } },
        };

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });
        await expect(llm.operate("test", { modelOptions })).rejects.toThrow();

        expect(openAiOperateMock.mock.calls[0][1].modelOptions).toEqual(
          modelOptions,
        );
        expect(anthropicOperateMock.mock.calls[0][1].modelOptions).toEqual(
          modelOptions,
        );
        // The linger pass on the primary
        expect(openAiOperateMock.mock.calls[1][1].modelOptions).toEqual(
          modelOptions,
        );
      });
    });

    describe("rate limit waits", () => {
      // Working down a chain, every attempt fails fast on any error; only the
      // linger pass on the primary keeps the retry policy
      it("fails fast on every chain attempt and lingers on the primary", async () => {
        openAiOperateMock.mockRejectedValue(new Error("OpenAI failed"));
        anthropicOperateMock.mockRejectedValue(new Error("Anthropic failed"));
        geminiOperateMock.mockRejectedValue(new Error("Gemini failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [
            { provider: PROVIDER.ANTHROPIC.NAME },
            { provider: PROVIDER.GOOGLE.NAME },
          ],
        });

        await expect(llm.operate("test")).rejects.toThrow("OpenAI failed");

        const failFast = {
          failFast: true,
          retry: { rateLimit: false, transient: false },
        };
        expect(openAiOperateMock.mock.calls[0][1]).toMatchObject(failFast);
        expect(anthropicOperateMock.mock.calls[0][1]).toMatchObject(failFast);
        expect(geminiOperateMock.mock.calls[0][1]).toMatchObject(failFast);
        // The linger pass keeps the full policy
        expect(openAiOperateMock.mock.calls[1][1].retry).toBeUndefined();
        expect(openAiOperateMock.mock.calls[1][1].failFast).toBeUndefined();
      });

      it("leaves the wait in place when no fallback is configured", async () => {
        const llm = new Llm(PROVIDER.OPENAI.NAME);

        await llm.operate("test");

        expect(openAiOperateMock.mock.calls[0][1].retry).toBeUndefined();
        expect(openAiOperateMock.mock.calls[0][1].failFast).toBeUndefined();
      });

      it("applies an explicit retry option to the linger pass only", async () => {
        openAiOperateMock.mockRejectedValue(new Error("OpenAI failed"));
        anthropicOperateMock.mockRejectedValue(new Error("Anthropic failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });

        const retry = { rateLimit: { maxRetries: 1 } };
        await expect(llm.operate("test", { retry })).rejects.toThrow(
          "OpenAI failed",
        );

        expect(openAiOperateMock.mock.calls[0][1]).toMatchObject({
          retry: { rateLimit: false, transient: false },
        });
        expect(openAiOperateMock.mock.calls[1][1].retry).toEqual(retry);
      });
    });

    describe("per-call override", () => {
      it("overrides instance config with per-call fallback", async () => {
        openAiOperateMock.mockRejectedValue(new Error("Primary failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });

        const result = await llm.operate("test", {
          fallback: [{ provider: PROVIDER.GOOGLE.NAME }],
        });

        expect(result.provider).toBe("google");
        expect(anthropicOperateMock).not.toHaveBeenCalled();
      });

      it("disables fallback when per-call fallback is false", async () => {
        openAiOperateMock.mockRejectedValue(new Error("Primary failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });

        await expect(llm.operate("test", { fallback: false })).rejects.toThrow(
          "Primary failed",
        );
        expect(anthropicOperateMock).not.toHaveBeenCalled();
      });
    });

    describe("providerOptions scoping", () => {
      const reasoning = {
        reasoning: { effort: "medium", summary: "detailed" },
      };

      it("does not forward the primary's providerOptions to a fallback", async () => {
        openAiOperateMock.mockRejectedValue(new Error("terminated"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.GOOGLE.NAME }],
        });
        const result = await llm.operate("test", {
          providerOptions: reasoning,
        });

        expect(result.provider).toBe("google");
        expect(openAiOperateMock.mock.calls[0][1].providerOptions).toEqual(
          reasoning,
        );
        expect(
          geminiOperateMock.mock.calls[0][1].providerOptions,
        ).toBeUndefined();
      });

      it("sends a fallback entry its own providerOptions", async () => {
        openAiOperateMock.mockRejectedValue(new Error("terminated"));
        const thinking = { thinkingConfig: { thinkingBudget: 1024 } };

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [
            { provider: PROVIDER.GOOGLE.NAME, providerOptions: thinking },
          ],
        });
        await llm.operate("test", { providerOptions: reasoning });

        expect(geminiOperateMock.mock.calls[0][1].providerOptions).toEqual(
          thinking,
        );
      });

      it("restores the primary's providerOptions on the linger pass", async () => {
        openAiOperateMock.mockRejectedValue(new Error("terminated"));
        geminiOperateMock.mockRejectedValue(new Error("Gemini failed"));

        const llm = new Llm(PROVIDER.OPENAI.NAME, {
          fallback: [{ provider: PROVIDER.GOOGLE.NAME }],
        });
        await expect(
          llm.operate("test", { providerOptions: reasoning }),
        ).rejects.toThrow();

        expect(openAiOperateMock).toHaveBeenCalledTimes(2);
        expect(openAiOperateMock.mock.calls[1][1].providerOptions).toEqual(
          reasoning,
        );
      });
    });

    describe("static method fallback", () => {
      it("works with Llm.operate()", async () => {
        openAiOperateMock.mockRejectedValue(new Error("Primary failed"));

        const result = await Llm.operate("test", {
          model: "gpt-4",
          fallback: [{ provider: PROVIDER.ANTHROPIC.NAME }],
        });

        expect(result.content).toBe("Mocked Anthropic operate response");
        expect(result.fallbackUsed).toBe(true);
      });

      it("disables fallback with fallback: false", async () => {
        openAiOperateMock.mockRejectedValue(new Error("Primary failed"));

        await expect(
          Llm.operate("test", {
            model: "gpt-4",
            fallback: false,
          }),
        ).rejects.toThrow("Primary failed");
      });
    });
  });

  describe("model array (fallback chain sugar)", () => {
    it("sets provider from the first model in the array", () => {
      const llm = new Llm(undefined, {
        model: ["gpt-4", "claude-3-opus"],
      });
      expect(llm["_provider"]).toBe(PROVIDER.OPENAI.NAME);
      expect(llm["_options"].model).toBe("gpt-4");
    });

    it("derives a fallback chain from later models with auto-detected providers", () => {
      const llm = new Llm(undefined, {
        model: ["gpt-4", "claude-3-opus", "gemini-2.0-flash"],
      });
      expect(llm["_fallbackConfig"]).toEqual([
        { model: "claude-3-opus", provider: PROVIDER.ANTHROPIC.NAME },
        { model: "gemini-2.0-flash", provider: PROVIDER.GOOGLE.NAME },
      ]);
    });

    it("uses the primary model when it succeeds", async () => {
      const llm = new Llm(undefined, {
        model: ["gpt-4", "claude-3-opus"],
      });
      const result = await llm.operate("test");
      expect(result.content).toBe("Mocked OpenAI operate response");
      expect(result.fallbackUsed).toBe(false);
      expect(anthropicOperateMock).not.toHaveBeenCalled();
    });

    it("falls through the array in order when earlier models fail", async () => {
      openAiOperateMock.mockRejectedValue(new Error("OpenAI failed"));
      anthropicOperateMock.mockRejectedValue(new Error("Anthropic failed"));

      const llm = new Llm(undefined, {
        model: ["gpt-4", "claude-3-opus", "gemini-2.0-flash"],
      });
      const result = await llm.operate("test");
      expect(result.content).toBe("Mocked Gemini operate response");
      expect(result.fallbackUsed).toBe(true);
      expect(result.fallbackAttempts).toBe(3);
      expect(result.provider).toBe("google");
    });

    it("appends explicit fallback after the array-derived chain", async () => {
      openAiOperateMock.mockRejectedValue(new Error("OpenAI failed"));
      anthropicOperateMock.mockRejectedValue(new Error("Anthropic failed"));

      const llm = new Llm(undefined, {
        model: ["gpt-4", "claude-3-opus"],
        fallback: [{ provider: PROVIDER.GOOGLE.NAME }],
      });
      const result = await llm.operate("test");
      expect(result.provider).toBe("google");
      expect(result.fallbackAttempts).toBe(3);
    });

    it("throws ConfigurationError for an empty array", () => {
      expect(() => {
        new Llm(undefined, { model: [] });
      }).toThrowError("model array must contain at least one model name");
    });

    it("works through the static operate method", async () => {
      openAiOperateMock.mockRejectedValue(new Error("Primary failed"));

      const result = await Llm.operate("test", {
        model: ["gpt-4", "claude-3-opus"],
      });
      expect(result.content).toBe("Mocked Anthropic operate response");
      expect(result.fallbackUsed).toBe(true);
    });

    it("supports a per-call model array on operate", async () => {
      openAiOperateMock.mockRejectedValue(new Error("Primary failed"));

      const llm = new Llm(PROVIDER.OPENAI.NAME);
      const result = await llm.operate("test", {
        model: ["gpt-4", "claude-3-opus"],
      });
      expect(result.content).toBe("Mocked Anthropic operate response");
      expect(result.fallbackUsed).toBe(true);
    });
  });

  describe("Exchange Settlement", () => {
    const mockEnvelope = () => ({
      request: { input: "test" },
      resolution: {},
      response: { historyDelta: [], status: "completed", usage: [] },
      timing: { duration: 1, startedAt: "2026-01-01T00:00:00.000Z" },
    });

    it("fires onExchange once with fallback resolution stamped", async () => {
      openAiOperateMock.mockResolvedValue({
        content: "ok",
        exchange: mockEnvelope(),
        model: "gpt-4",
        provider: "openai",
      });
      const onExchange = vi.fn();
      const llm = new Llm(PROVIDER.OPENAI.NAME);
      await llm.operate("test", { onExchange });
      expect(onExchange).toHaveBeenCalledOnce();
      const envelope = onExchange.mock.calls[0][0];
      expect(envelope.resolution.fallbackAttempts).toBe(1);
      expect(envelope.resolution.fallbackUsed).toBe(false);
      expect(envelope.resolution.provider).toBe("openai");
      expect(envelope.resolution.model).toBe("gpt-4");
    });

    it("fires onExchange once on the fallback path", async () => {
      openAiOperateMock.mockRejectedValue(new Error("Primary failed"));
      anthropicOperateMock.mockResolvedValue({
        content: "ok",
        exchange: mockEnvelope(),
        model: "claude-3-opus",
        provider: "anthropic",
      });
      const onExchange = vi.fn();
      const llm = new Llm(PROVIDER.OPENAI.NAME, {
        fallback: [{ provider: "anthropic", model: "claude-3-opus" }],
      });
      await llm.operate("test", { onExchange });
      expect(onExchange).toHaveBeenCalledOnce();
      const envelope = onExchange.mock.calls[0][0];
      expect(envelope.resolution.fallbackAttempts).toBe(2);
      expect(envelope.resolution.fallbackUsed).toBe(true);
      expect(envelope.resolution.provider).toBe("anthropic");
    });

    it("fires onExchange on total failure before throwing", async () => {
      const failure = new Error("Primary failed") as Error & {
        exchange?: unknown;
      };
      failure.exchange = mockEnvelope();
      openAiOperateMock.mockRejectedValue(failure);
      const onExchange = vi.fn();
      const llm = new Llm(PROVIDER.OPENAI.NAME);
      await expect(llm.operate("test", { onExchange })).rejects.toThrow(
        "Primary failed",
      );
      expect(onExchange).toHaveBeenCalledOnce();
      const envelope = onExchange.mock.calls[0][0];
      expect(envelope.resolution.fallbackAttempts).toBe(1);
      expect(envelope.resolution.fallbackUsed).toBe(false);
    });

    it("does not fire onExchange when the response has no envelope", async () => {
      openAiOperateMock.mockResolvedValue({ content: "ok" });
      const onExchange = vi.fn();
      const llm = new Llm(PROVIDER.OPENAI.NAME);
      await llm.operate("test", { onExchange });
      expect(onExchange).not.toHaveBeenCalled();
    });
  });
});
