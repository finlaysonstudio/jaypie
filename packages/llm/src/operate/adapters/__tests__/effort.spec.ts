import { afterEach, describe, expect, it, vi } from "vitest";

import { log } from "@jaypie/logger";

import { EFFORT, MODEL } from "../../../constants.js";
import {
  LlmMessageRole,
  LlmMessageType,
} from "../../../types/LlmProvider.interface.js";
import {
  toAnthropicEffort,
  toFireworksEffort,
  toMetaEffort,
  toMistralEffort,
  toGeminiThinkingBudget,
  toGeminiThinkingLevel,
  toOpenAiEffort,
  toOpenRouterEffort,
  toXaiEffort,
} from "../../../util/effort.js";
import { OperateRequest } from "../../types.js";
import { anthropicAdapter } from "../AnthropicAdapter.js";
import { googleAdapter } from "../GoogleAdapter.js";
import { metaAdapter } from "../MetaAdapter.js";
import { openAiAdapter } from "../OpenAiAdapter.js";
import { openRouterAdapter } from "../OpenRouterAdapter.js";
import { xaiAdapter } from "../XaiAdapter.js";

//
//
// Helpers
//

function requestFor(
  model: string,
  extra: Partial<OperateRequest> = {},
): OperateRequest {
  return {
    model,
    messages: [
      {
        content: "Hello",
        role: LlmMessageRole.User,
        type: LlmMessageType.Message,
      },
    ],
    ...extra,
  };
}

//
//
// Run
//

describe("EFFORT constant", () => {
  it("uses provider-neutral values", () => {
    expect(EFFORT).toEqual({
      LOWEST: "lowest",
      LOW: "low",
      MEDIUM: "medium",
      HIGH: "high",
      HIGHEST: "highest",
    });
  });
});

describe("effort mapping util", () => {
  it("OpenAI spans minimal..xhigh on the current line", () => {
    const model = "gpt-5.5";
    expect(toOpenAiEffort(EFFORT.LOWEST, { model })).toEqual({
      papered: false,
      value: "minimal",
    });
    expect(toOpenAiEffort(EFFORT.LOW, { model }).value).toBe("low");
    expect(toOpenAiEffort(EFFORT.MEDIUM, { model }).value).toBe("medium");
    expect(toOpenAiEffort(EFFORT.HIGH, { model }).value).toBe("high");
    expect(toOpenAiEffort(EFFORT.HIGHEST, { model })).toEqual({
      papered: false,
      value: "xhigh",
    });
  });

  it("OpenAI keeps xhigh back to gpt-5.2 but clamps older", () => {
    expect(toOpenAiEffort(EFFORT.HIGHEST, { model: "gpt-5.2" })).toEqual({
      papered: false,
      value: "xhigh",
    });
    expect(toOpenAiEffort(EFFORT.HIGHEST, { model: "gpt-5.1" })).toEqual({
      papered: true,
      value: "high",
    });
    expect(toOpenAiEffort(EFFORT.HIGHEST, { model: "gpt-5" })).toEqual({
      papered: true,
      value: "high",
    });
  });

  it("OpenAI clamps minimal below gpt-5.4 and on o-series", () => {
    expect(toOpenAiEffort(EFFORT.LOWEST, { model: "gpt-5.4" }).value).toBe(
      "minimal",
    );
    expect(toOpenAiEffort(EFFORT.LOWEST, { model: "gpt-5.2" })).toEqual({
      papered: true,
      value: "low",
    });
    expect(toOpenAiEffort(EFFORT.LOWEST, { model: "o3" })).toEqual({
      papered: true,
      value: "low",
    });
  });

  it("OpenAI reaches max and drops minimal on gpt-6", () => {
    const model = MODEL.ASTRA;
    expect(toOpenAiEffort(EFFORT.HIGHEST, { model })).toEqual({
      papered: false,
      value: "max",
    });
    expect(toOpenAiEffort(EFFORT.HIGH, { model }).value).toBe("high");
    expect(toOpenAiEffort(EFFORT.MEDIUM, { model }).value).toBe("medium");
    expect(toOpenAiEffort(EFFORT.LOW, { model }).value).toBe("low");
    expect(toOpenAiEffort(EFFORT.LOWEST, { model })).toEqual({
      papered: true,
      value: "low",
    });
  });

  it("xAI collapses lowest onto low and reaches xhigh from grok-4.6", () => {
    expect(toXaiEffort(EFFORT.LOWEST, { model: "grok-4.7" })).toEqual({
      known: true,
      papered: true,
      value: "low",
    });
    expect(toXaiEffort(EFFORT.MEDIUM, { model: "grok-4.7" }).value).toBe(
      "medium",
    );
    expect(toXaiEffort(EFFORT.HIGHEST, { model: "grok-4.7" })).toEqual({
      papered: false,
      value: "xhigh",
    });
    expect(toXaiEffort(EFFORT.HIGHEST, { model: "grok-4.6" }).value).toBe(
      "xhigh",
    );
  });

  it("xAI papers highest onto high before grok-4.6", () => {
    expect(toXaiEffort(EFFORT.HIGHEST, { model: "grok-4.5" })).toEqual({
      papered: true,
      value: "high",
    });
    expect(
      toXaiEffort(EFFORT.HIGHEST, { model: "grok-4-1-fast-reasoning" }).value,
    ).toBe("high");
  });

  it("Meta reaches max on Muse Ember", () => {
    expect(toMetaEffort(EFFORT.HIGHEST, { model: MODEL.MUSE_EMBER })).toEqual({
      papered: false,
      value: "max",
    });
  });

  it("Meta reaches max on Muse Wonder", () => {
    expect(toMetaEffort(EFFORT.HIGHEST, { model: MODEL.MUSE_WONDER })).toEqual({
      papered: false,
      value: "max",
    });
  });

  it("Meta walks minimal..xhigh and reaches max on muse-spark-1.3 alone among Spark ids", () => {
    const standard = { model: MODEL.MUSE_SPARK };
    expect(toMetaEffort(EFFORT.LOWEST, standard)).toEqual({
      papered: false,
      value: "minimal",
    });
    expect(toMetaEffort(EFFORT.LOW, standard).value).toBe("low");
    expect(toMetaEffort(EFFORT.MEDIUM, standard).value).toBe("medium");
    expect(toMetaEffort(EFFORT.HIGH, standard).value).toBe("high");
    expect(toMetaEffort(EFFORT.HIGHEST, standard)).toEqual({
      papered: false,
      value: "max",
    });
    // Contributor tier and older releases top out at xhigh
    for (const model of [
      MODEL.MUSE_SPARK_CONTRIBUTOR,
      "muse-spark-1.2",
      "muse-spark-1.1",
    ]) {
      expect(toMetaEffort(EFFORT.HIGHEST, { model })).toEqual({
        papered: true,
        value: "xhigh",
      });
      expect(toMetaEffort(EFFORT.LOWEST, { model }).value).toBe("minimal");
    }
  });

  it("Meta never emits none", () => {
    for (const effort of Object.values(EFFORT)) {
      expect(toMetaEffort(effort, { model: MODEL.MUSE_SPARK }).value).not.toBe(
        "none",
      );
    }
  });

  it("Anthropic collapses lowest to low and reaches max", () => {
    expect(toAnthropicEffort(EFFORT.LOWEST)).toEqual({
      known: true,
      papered: true,
      value: "low",
    });
    expect(toAnthropicEffort(EFFORT.MEDIUM).value).toBe("medium");
    expect(toAnthropicEffort(EFFORT.HIGH).value).toBe("high");
    expect(toAnthropicEffort(EFFORT.HIGHEST)).toEqual({
      papered: false,
      value: "max",
    });
  });

  it("Gemini 3 thinkingLevel spans MINIMAL..HIGH", () => {
    expect(toGeminiThinkingLevel(EFFORT.LOWEST).value).toBe("MINIMAL");
    expect(toGeminiThinkingLevel(EFFORT.MEDIUM).value).toBe("MEDIUM");
    expect(toGeminiThinkingLevel(EFFORT.HIGHEST)).toEqual({
      papered: true,
      value: "HIGH",
    });
  });

  it("Gemini thinkingLevel reaches XHIGH where the model has it", () => {
    expect(toGeminiThinkingLevel(EFFORT.HIGHEST, { xhigh: true })).toEqual({
      papered: false,
      value: "XHIGH",
    });
    expect(toGeminiThinkingLevel(EFFORT.HIGH, { xhigh: true }).value).toBe(
      "HIGH",
    );
  });

  it("Gemini 4 thinkingLevel collapses lowest onto LOW", () => {
    expect(toGeminiThinkingLevel(EFFORT.LOWEST, { minimal: false })).toEqual({
      known: true,
      papered: true,
      value: "LOW",
    });
    expect(toGeminiThinkingLevel(EFFORT.LOW, { minimal: false }).value).toBe(
      "LOW",
    );
    expect(
      toGeminiThinkingLevel(EFFORT.HIGHEST, { minimal: false }).value,
    ).toBe("HIGH");
  });

  it("Gemini 2.5 thinkingBudget stays within the shared 24,576 cap", () => {
    expect(toGeminiThinkingBudget(EFFORT.LOWEST).value).toBe(512);
    expect(toGeminiThinkingBudget(EFFORT.HIGHEST).value).toBe(24576);
    for (const effort of Object.values(EFFORT)) {
      const { papered, value } = toGeminiThinkingBudget(effort);
      expect(papered).toBe(false);
      expect(value).toBeLessThanOrEqual(24576);
      expect(value).toBeGreaterThanOrEqual(512);
    }
  });

  it("Fireworks collapses ends onto low..high", () => {
    expect(toFireworksEffort(EFFORT.LOWEST)).toEqual({
      known: true,
      papered: true,
      value: "low",
    });
    expect(toFireworksEffort(EFFORT.LOW)).toEqual({
      papered: false,
      value: "low",
    });
    expect(toFireworksEffort(EFFORT.MEDIUM)).toEqual({
      papered: false,
      value: "medium",
    });
    expect(toFireworksEffort(EFFORT.HIGH)).toEqual({
      papered: false,
      value: "high",
    });
    expect(toFireworksEffort(EFFORT.HIGHEST)).toEqual({
      known: true,
      papered: true,
      value: "high",
    });
  });

  it("Mistral collapses to a none/high binary", () => {
    // Every reasoning-capable Mistral model accepts only `none` and `high`,
    // so only the floor and the exact `high` rung land unpapered
    expect(toMistralEffort(EFFORT.LOWEST)).toEqual({
      known: true,
      papered: true,
      value: "none",
    });
    expect(toMistralEffort(EFFORT.LOW)).toEqual({
      known: true,
      papered: true,
      value: "high",
    });
    expect(toMistralEffort(EFFORT.MEDIUM)).toEqual({
      known: true,
      papered: true,
      value: "high",
    });
    expect(toMistralEffort(EFFORT.HIGH)).toEqual({
      papered: false,
      value: "high",
    });
    expect(toMistralEffort(EFFORT.HIGHEST)).toEqual({
      known: true,
      papered: true,
      value: "high",
    });
  });

  it("OpenRouter spans minimal..max without papering", () => {
    expect(toOpenRouterEffort(EFFORT.LOWEST)).toEqual({
      papered: false,
      value: "minimal",
    });
    expect(toOpenRouterEffort(EFFORT.HIGHEST).value).toBe("max");
  });
});

describe("OpenAiAdapter effort", () => {
  it("sets reasoning.effort for reasoning models", () => {
    const result = openAiAdapter.buildRequest(
      requestFor("gpt-5.5", { effort: EFFORT.HIGH }),
    ) as Record<string, unknown>;
    expect(result.reasoning).toEqual({ summary: "auto", effort: "high" });
  });

  it("maps highest to xhigh and preserves the summary", () => {
    const result = openAiAdapter.buildRequest(
      requestFor("gpt-5.5", { effort: EFFORT.HIGHEST }),
    ) as Record<string, unknown>;
    expect(result.reasoning).toEqual({ summary: "auto", effort: "xhigh" });
  });

  it("maps lowest to minimal", () => {
    const result = openAiAdapter.buildRequest(
      requestFor("gpt-5.5", { effort: EFFORT.LOWEST }),
    ) as Record<string, unknown>;
    expect((result.reasoning as Record<string, unknown>).effort).toBe(
      "minimal",
    );
  });

  it("clamps xhigh to high on models predating gpt-5.2", () => {
    const result = openAiAdapter.buildRequest(
      requestFor("gpt-5.1", { effort: EFFORT.HIGHEST }),
    ) as Record<string, unknown>;
    expect((result.reasoning as Record<string, unknown>).effort).toBe("high");
  });

  it("omits reasoning.effort for non-reasoning models", () => {
    const result = openAiAdapter.buildRequest(
      requestFor("gpt-4o", { effort: EFFORT.HIGH }),
    ) as Record<string, unknown>;
    expect(result.reasoning).toBeUndefined();
  });

  it("does not set reasoning when effort is absent", () => {
    const result = openAiAdapter.buildRequest(requestFor("gpt-4o")) as Record<
      string,
      unknown
    >;
    expect(result.reasoning).toBeUndefined();
  });

  it("first-class effort wins over providerOptions", () => {
    const result = openAiAdapter.buildRequest(
      requestFor("gpt-5.5", {
        effort: EFFORT.LOW,
        providerOptions: { reasoning: { effort: "high" } },
      }),
    ) as Record<string, unknown>;
    expect((result.reasoning as Record<string, unknown>).effort).toBe("low");
  });
});

describe("papered effort logging", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs at debug when the papering depends on the model", () => {
    const debug = vi.spyOn(log, "debug").mockImplementation(() => {});
    openAiAdapter.buildRequest(
      requestFor("gpt-5.1", { effort: EFFORT.HIGHEST }),
    );
    expect(debug).toHaveBeenCalledTimes(1);
    expect(debug.mock.calls[0][0]).toContain("highest");
    expect(debug.mock.calls[0][0]).toContain("high");
  });

  it("stays quiet when the papering is known from the provider scale", () => {
    const debug = vi.spyOn(log, "debug").mockImplementation(() => {});
    const trace = vi.spyOn(log, "trace").mockImplementation(() => {});
    xaiAdapter.buildRequest(
      requestFor("grok-4-1-fast-reasoning", { effort: EFFORT.LOWEST }),
    );
    expect(debug).not.toHaveBeenCalled();
    expect(trace).not.toHaveBeenCalled();
  });

  it("stays quiet when a level maps to a distinct tier", () => {
    const debug = vi.spyOn(log, "debug").mockImplementation(() => {});
    const trace = vi.spyOn(log, "trace").mockImplementation(() => {});
    openAiAdapter.buildRequest(
      requestFor("gpt-5.5", { effort: EFFORT.HIGHEST }),
    );
    expect(debug).not.toHaveBeenCalled();
    expect(trace).not.toHaveBeenCalled();
  });
});

describe("XaiAdapter effort", () => {
  it("sets reasoning.effort for reasoning grok models, clamped to high", () => {
    const result = xaiAdapter.buildRequest(
      requestFor("grok-4-1-fast-reasoning", { effort: EFFORT.HIGHEST }),
    ) as Record<string, unknown>;
    expect((result.reasoning as Record<string, unknown>).effort).toBe("high");
  });

  it("omits effort for non-reasoning grok models", () => {
    const result = xaiAdapter.buildRequest(
      requestFor("grok-4-1-fast-non-reasoning", { effort: EFFORT.HIGH }),
    ) as Record<string, unknown>;
    expect(result.reasoning).toBeUndefined();
  });

  it("sets reasoning.effort xhigh on grok-4.7 at highest", () => {
    const result = xaiAdapter.buildRequest(
      requestFor("grok-4.7", { effort: EFFORT.HIGHEST }),
    ) as Record<string, unknown>;
    expect((result.reasoning as Record<string, unknown>).effort).toBe("xhigh");
  });

  it("omits effort for bare grok-4 before 4.3", () => {
    const result = xaiAdapter.buildRequest(
      requestFor("grok-4", { effort: EFFORT.HIGH }),
    ) as Record<string, unknown>;
    expect(result.reasoning).toBeUndefined();
  });

  it("omits effort for bare grok-latest (conservative default)", () => {
    const result = xaiAdapter.buildRequest(
      requestFor("grok-latest", { effort: EFFORT.HIGH }),
    ) as Record<string, unknown>;
    expect(result.reasoning).toBeUndefined();
  });
});

describe("MetaAdapter effort", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sets reasoning.effort alongside the summary on Muse Spark", () => {
    const result = metaAdapter.buildRequest(
      requestFor(MODEL.MUSE_SPARK, { effort: EFFORT.HIGHEST }),
    ) as Record<string, unknown>;
    expect(result.reasoning).toEqual({ effort: "max", summary: "auto" });
  });

  it("sets reasoning.effort on Muse Ember", () => {
    const result = metaAdapter.buildRequest(
      requestFor(MODEL.MUSE_EMBER, { effort: EFFORT.HIGHEST }),
    ) as Record<string, unknown>;
    expect(result.reasoning).toEqual({ effort: "max", summary: "auto" });
  });

  it("sets reasoning.effort on Muse Wonder", () => {
    const result = metaAdapter.buildRequest(
      requestFor(MODEL.MUSE_WONDER, { effort: EFFORT.HIGHEST }),
    ) as Record<string, unknown>;
    expect(result.reasoning).toEqual({ effort: "max", summary: "auto" });
  });

  it("logs at debug when highest clamps to xhigh on the contributor id", () => {
    const debug = vi.spyOn(log, "debug").mockImplementation(() => {});
    const result = metaAdapter.buildRequest(
      requestFor(MODEL.MUSE_SPARK_CONTRIBUTOR, { effort: EFFORT.HIGHEST }),
    ) as Record<string, unknown>;
    expect((result.reasoning as Record<string, unknown>).effort).toBe("xhigh");
    expect(debug).toHaveBeenCalledTimes(1);
    expect(debug.mock.calls[0][0]).toContain("highest");
    expect(debug.mock.calls[0][0]).toContain("xhigh");
  });

  it("stays quiet when the level maps to a distinct rung", () => {
    const debug = vi.spyOn(log, "debug").mockImplementation(() => {});
    metaAdapter.buildRequest(
      requestFor(MODEL.MUSE_SPARK_CONTRIBUTOR, { effort: EFFORT.HIGH }),
    );
    expect(debug).not.toHaveBeenCalled();
  });
});

describe("AnthropicAdapter effort", () => {
  it("sets output_config.effort for 4.5+ models", () => {
    const result = anthropicAdapter.buildRequest(
      requestFor("claude-opus-4-8", { effort: EFFORT.HIGHEST }),
    ) as Record<string, any>;
    expect(result.output_config).toEqual({ effort: "max" });
  });

  it("merges effort alongside a structured-output format config", () => {
    const result = anthropicAdapter.buildRequest(
      requestFor("claude-sonnet-4-6", {
        effort: EFFORT.HIGH,
        format: { type: "object", properties: { a: { type: "string" } } },
      }),
    ) as Record<string, any>;
    expect(result.output_config.effort).toBe("high");
    expect(result.output_config.format).toBeDefined();
  });

  it("omits effort for legacy models (e.g. claude-3-5-sonnet)", () => {
    const result = anthropicAdapter.buildRequest(
      requestFor("claude-3-5-sonnet", { effort: EFFORT.HIGH }),
    ) as Record<string, any>;
    expect(result.output_config).toBeUndefined();
  });
});

describe("GoogleAdapter effort", () => {
  it("sets thinkingLevel for Gemini 3.x", () => {
    const result = googleAdapter.buildRequest(
      requestFor("gemini-3.1-pro-preview", { effort: EFFORT.HIGHEST }),
    );
    expect(result.config?.thinkingConfig).toEqual({ thinkingLevel: "HIGH" });
  });

  it("sends LOW at lowest to models that reject MINIMAL", () => {
    for (const model of [
      "gemini-3.1-pro-preview",
      "gemini-3.8-flash",
      "gemini-4-argon",
    ]) {
      const result = googleAdapter.buildRequest(
        requestFor(model, { effort: EFFORT.LOWEST }),
      );
      expect(result.config?.thinkingConfig).toEqual({ thinkingLevel: "LOW" });
    }
  });

  it("sends MINIMAL at lowest to Gemini 3.x models that accept it", () => {
    for (const model of ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"]) {
      const result = googleAdapter.buildRequest(
        requestFor(model, { effort: EFFORT.LOWEST }),
      );
      expect(result.config?.thinkingConfig).toEqual({
        thinkingLevel: "MINIMAL",
      });
    }
  });

  it("sets thinkingLevel for Gemini Helium, which carries no 4 in its id", () => {
    const result = googleAdapter.buildRequest(
      requestFor("gemini-helium", { effort: EFFORT.MEDIUM }),
    );
    expect(result.config?.thinkingConfig).toEqual({ thinkingLevel: "MEDIUM" });
    // Helium accepts MINIMAL, which the gemini-4 ids reject
    const lowest = googleAdapter.buildRequest(
      requestFor("gemini-helium", { effort: EFFORT.LOWEST }),
    );
    expect(lowest.config?.thinkingConfig).toEqual({
      thinkingLevel: "MINIMAL",
    });
  });

  it("sets thinkingLevel XHIGH at highest on Neon, Hydrogen, and Helium", () => {
    for (const model of [
      "gemini-4-neon",
      "gemini-4-hydrogen",
      "gemini-helium",
    ]) {
      const result = googleAdapter.buildRequest(
        requestFor(model, { effort: EFFORT.HIGHEST }),
      );
      expect(result.config?.thinkingConfig).toEqual({ thinkingLevel: "XHIGH" });
    }
  });

  it("keeps thinkingLevel HIGH at highest on Gemini 4 Carbon", () => {
    const result = googleAdapter.buildRequest(
      requestFor("gemini-4-carbon", { effort: EFFORT.HIGHEST }),
    );
    expect(result.config?.thinkingConfig).toEqual({ thinkingLevel: "HIGH" });
  });

  it("sets thinkingBudget for Gemini 2.5", () => {
    const result = googleAdapter.buildRequest(
      requestFor("gemini-2.5-flash", { effort: EFFORT.MEDIUM }),
    );
    expect(result.config?.thinkingConfig).toEqual({ thinkingBudget: 8192 });
  });

  it("omits thinking config for models without thinking control", () => {
    const result = googleAdapter.buildRequest(
      requestFor("gemini-2.0-flash", { effort: EFFORT.HIGH }),
    );
    expect(result.config?.thinkingConfig).toBeUndefined();
  });
});

describe("OpenRouterAdapter effort", () => {
  it("sets reasoning.effort translating the neutral scale", () => {
    const result = openRouterAdapter.buildRequest(
      requestFor("anthropic/claude-sonnet-4-6", { effort: EFFORT.HIGHEST }),
    ) as Record<string, any>;
    expect(result.reasoning).toEqual({ effort: "max" });
  });

  it("omits reasoning when effort is absent", () => {
    const result = openRouterAdapter.buildRequest(
      requestFor("anthropic/claude-sonnet-4-6"),
    ) as Record<string, any>;
    expect(result.reasoning).toBeUndefined();
  });
});
