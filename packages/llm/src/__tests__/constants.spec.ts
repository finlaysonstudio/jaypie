import { describe, expect, it } from "vitest";

import { determineModelProvider } from "../util/determineModelProvider.js";

// Subject
import {
  COST,
  DEFAULT,
  FORMAT_WITH_TOOLS_UNSUPPORTED,
  MODEL,
  PAGE_COST,
  PROVIDER,
} from "../constants.js";

describe("Constants", () => {
  it("Exports constants we expect", () => {
    expect(DEFAULT).toBeObject();
    expect(DEFAULT.PROVIDER).toBeObject();
    expect(PROVIDER).toBeObject();
    expect(PROVIDER.OPENAI).toBeObject();
    expect(PROVIDER.ANTHROPIC).toBeObject();
    expect(PROVIDER.OPENAI.MODEL).toBeObject();
    expect(PROVIDER.ANTHROPIC.MODEL).toBeObject();
    expect(DEFAULT.PROVIDER).toBe(PROVIDER.OPENAI);
  });

  describe("Anthropic Constants", () => {
    it("Has model constants", () => {
      expect(PROVIDER.ANTHROPIC.MODEL.DEFAULT).toBeDefined();
      expect(PROVIDER.ANTHROPIC.MODEL.DEFAULT).toBeString();
      expect(PROVIDER.ANTHROPIC.MODEL.LARGE).toBeDefined();
      expect(PROVIDER.ANTHROPIC.MODEL.SMALL).toBeDefined();
      expect(PROVIDER.ANTHROPIC.MODEL.TINY).toBeDefined();
    });

    it("Has prompt constants", () => {
      expect(PROVIDER.ANTHROPIC.PROMPT.AI).toBe("\n\nAssistant:");
      expect(PROVIDER.ANTHROPIC.PROMPT.HUMAN).toBe("\n\nHuman:");
    });

    it("Has role constants", () => {
      expect(PROVIDER.ANTHROPIC.ROLE.ASSISTANT).toBe("assistant");
      expect(PROVIDER.ANTHROPIC.ROLE.SYSTEM).toBe("system");
      expect(PROVIDER.ANTHROPIC.ROLE.USER).toBe("user");
    });

    it("Has max token constants", () => {
      expect(PROVIDER.ANTHROPIC.MAX_TOKENS.DEFAULT).toBe(16384);
    });

    it("Has tool constants", () => {
      expect(PROVIDER.ANTHROPIC.TOOLS.SCHEMA_VERSION).toBe("v2");
    });
  });

  describe("Google Constants", () => {
    it("Has model constants", () => {
      expect(PROVIDER.GOOGLE.MODEL.DEFAULT).toBeString();
      expect(PROVIDER.GOOGLE.MODEL.LARGE).toBeDefined();
      expect(PROVIDER.GOOGLE.MODEL.SMALL).toBeDefined();
      expect(PROVIDER.GOOGLE.MODEL.TINY).toBeDefined();
    });

    it("Is named google", () => {
      expect(PROVIDER.GOOGLE.NAME).toBe("google");
    });

    it("Keeps PROVIDER.GEMINI as a deprecated alias of PROVIDER.GOOGLE", () => {
      expect(PROVIDER.GEMINI).toBe(PROVIDER.GOOGLE);
    });
  });

  describe("MODEL Constants", () => {
    it("Exposes a Mistral subtree", () => {
      expect(MODEL.MISTRAL).toBeObject();
      expect(MODEL.MISTRAL.LARGE).toBe("mistral-large-4-0");
      expect(MODEL.MISTRAL.MEDIUM).toBe("mistral-medium-3-5");
      expect(MODEL.MISTRAL.OCR).toBe("mistral-ocr-4-1");
      expect(MODEL.MISTRAL.SMALL).toBe("mistral-small-2603");
    });

    it("Prices every cataloged Mistral chat model and the retired Large 3", () => {
      expect(COST[MODEL.MISTRAL.LARGE]).toBeObject();
      expect(COST[MODEL.MISTRAL.MEDIUM]).toBeObject();
      expect(COST[MODEL.MISTRAL.SMALL]).toBeObject();
      expect(COST["mistral-large-2512"]).toBeObject();
    });

    it("Marks the cataloged Mistral models that cannot combine format with tools", () => {
      expect(FORMAT_WITH_TOOLS_UNSUPPORTED).toContain(MODEL.MISTRAL.LARGE);
      expect(FORMAT_WITH_TOOLS_UNSUPPORTED).toContain(MODEL.MISTRAL.MEDIUM);
      expect(FORMAT_WITH_TOOLS_UNSUPPORTED).not.toContain(MODEL.MISTRAL.SMALL);
    });

    it("Marks the models that cannot combine format with tools", () => {
      expect(FORMAT_WITH_TOOLS_UNSUPPORTED).toEqual(
        expect.arrayContaining([
          "mistral-large-4",
          "mistral-large-4-0",
          "mistral-medium-3-5",
        ]),
      );
    });

    it("Catalogs Muse Ember and prices it alongside 1.0", () => {
      expect(MODEL.MUSE_EMBER).toBe("muse-ember-1.1");
      expect(COST[MODEL.MUSE_EMBER]).toEqual({
        cachedInputRead: 0.002,
        input: 0.07,
        output: 0.35,
      });
      expect(COST["muse-ember-1.0"]).toBeObject();
    });

    it("Catalogs Muse Glimmer as an unpriced OpenRouter route", () => {
      expect(MODEL.OPENROUTER.MUSE_GLIMMER).toBe("meta/muse-glimmer-1.5");
      expect(COST[MODEL.OPENROUTER.MUSE_GLIMMER]).toBeUndefined();
    });

    it("Catalogs both Muse Spark tiers", () => {
      expect(MODEL.MUSE_SPARK).toBe("muse-spark-1.3");
      expect(MODEL.MUSE_SPARK_CONTRIBUTOR).toBe("muse-spark-1.3-contributor");
    });

    it("Prices the earlier Muse Spark releases without cataloging them", () => {
      const catalog = Object.values(MODEL).flatMap((value) =>
        typeof value === "string" ? [value] : Object.values(value),
      );
      for (const historic of [
        "muse-spark-1.1",
        "muse-spark-1.2",
        "muse-spark-1.2-contributor",
      ]) {
        expect(catalog).not.toContain(historic);
        expect(COST[historic]).toBeObject();
      }
    });

    it("Catalogs Muse Wonder and prices it", () => {
      expect(MODEL.MUSE_WONDER).toBe("muse-wonder-1.0");
      expect(COST[MODEL.MUSE_WONDER]).toBeObject();
    });

    it("Catalogs the Gemini 4 line and Helium", () => {
      expect(MODEL.GEMINI_CARBON).toBe("gemini-4-carbon");
      expect(MODEL.GEMINI_HELIUM).toBe("gemini-helium");
      expect(MODEL.GEMINI_HYDROGEN).toBe("gemini-4-hydrogen");
      expect(MODEL.GEMINI_NEON).toBe("gemini-4-neon");
      for (const model of [
        MODEL.GEMINI_CARBON,
        MODEL.GEMINI_HELIUM,
        MODEL.GEMINI_HYDROGEN,
        MODEL.GEMINI_NEON,
      ]) {
        expect(determineModelProvider(model).provider).toBe(
          PROVIDER.GOOGLE.NAME,
        );
      }
    });

    it("Keeps the retired Gemini Argon priced", () => {
      expect(COST[MODEL.GEMINI_ARGON]).toBeObject();
    });

    it("Exposes an OpenRouter subtree of provider-prefixed routes", () => {
      expect(MODEL.OPENROUTER).toBeObject();
      expect(MODEL.OPENROUTER.GLM).toBe("z-ai/glm-5.3-flash");
      expect(MODEL.OPENROUTER.LUNA).toBe("openai/gpt-6-luna");
      expect(MODEL.OPENROUTER.SONNET).toBe("anthropic/claude-sonnet-5.6");
    });

    it("Exposes Amazon's Ergo and Nova models as first-class ids", () => {
      expect(MODEL.ERGO).toBe("global.amazon.ergo-1.0");
      expect(MODEL.NOVA_PRO).toBe("amazon.nova-pro-v1:0");
      expect(MODEL.NOVA_LITE).toBe("us.amazon.nova-2-lite-v1:0");
    });

    it("Catalogs Ergo and Nova as the only Bedrock-served models", () => {
      for (const model of [MODEL.ERGO, MODEL.NOVA_LITE, MODEL.NOVA_PRO]) {
        expect(determineModelProvider(model).provider).toBe(
          PROVIDER.BEDROCK.NAME,
        );
      }
    });

    it("Resolves every Ergo profile to Bedrock", () => {
      for (const model of [
        "amazon.ergo-1.0",
        "global.amazon.ergo-1.0",
        "us.amazon.ergo-1.0",
      ]) {
        expect(determineModelProvider(model).provider).toBe(
          PROVIDER.BEDROCK.NAME,
        );
      }
    });

    it("Resolves every catalog id to a provider", () => {
      const unresolved = Object.values(MODEL)
        .flatMap((value) =>
          typeof value === "string" ? [value] : Object.values(value),
        )
        .filter((model) => !determineModelProvider(model).provider);
      expect(unresolved).toBeEmpty();
    });
  });

  describe("Provider DEFAULT (replaces the deprecated tier map)", () => {
    it("Exposes a single default model per provider, drawn from MODEL.*", () => {
      expect(PROVIDER.ANTHROPIC.DEFAULT).toBe(MODEL.SONNET);
      expect(PROVIDER.GOOGLE.DEFAULT).toBe(MODEL.GEMINI_FLASH);
      expect(PROVIDER.META.DEFAULT).toBe(MODEL.MUSE_SPARK);
      expect(PROVIDER.MISTRAL.DEFAULT).toBe(MODEL.MISTRAL.LARGE);
      expect(PROVIDER.OPENAI.DEFAULT).toBe(MODEL.SOL);
      expect(PROVIDER.OPENROUTER.DEFAULT).toBe(MODEL.OPENROUTER.SONNET);
      expect(PROVIDER.XAI.DEFAULT).toBe(MODEL.GROK);
      expect(PROVIDER.BEDROCK.DEFAULT).toBeString();
    });

    it("Never defaults Meta to the contributor tier", () => {
      // Contributor prompts and completions may train Meta models: opt-in only
      expect(PROVIDER.META.DEFAULT).not.toBe(MODEL.MUSE_SPARK_CONTRIBUTOR);
      expect(PROVIDER.META.DEFAULT).not.toMatch(/contributor/);
    });

    it("Names the Meta key and its documented fallback", () => {
      expect(PROVIDER.META.API_KEY).toBe("META_API_KEY");
      expect(PROVIDER.META.API_KEY_FALLBACK).toBe("MODEL_API_KEY");
    });

    it("Points the library base default at OpenAI's default", () => {
      expect(DEFAULT.PROVIDER.DEFAULT).toBe(PROVIDER.OPENAI.DEFAULT);
    });
  });

  describe("COST", () => {
    // MODEL.OPENROUTER.* routes are another vendor's model resold per backend,
    // so they are deliberately absent from COST. Amazon's own Nova models are
    // first-class and priced.
    const proxyRoutes: string[] = [...Object.values(MODEL.OPENROUTER)];
    // Models billed by a unit LlmModelCost cannot express. Mistral's OCR
    // models and the LlamaParse tiers price per page, not per million
    // tokens, so they carry no COST entry and live in PAGE_COST instead.
    const perPageModels: string[] = [
      MODEL.MISTRAL.OCR,
      ...Object.values(MODEL.LLAMAPARSE),
    ];
    const catalogIds = Object.values(MODEL).flatMap((value) =>
      typeof value === "string" ? [value] : Object.values(value),
    );
    // A `-latest` id is a provider alias, not a model. It has no stable price:
    // the provider can repoint it at any time, and an entry under the alias
    // would keep returning the old rate with nothing to signal the move.
    // Resolve it to the id the API echoes on the response and price that.
    const aliasModels = catalogIds.filter((model) => model.endsWith("-latest"));
    const firstClassModels = catalogIds.filter(
      (model) =>
        !proxyRoutes.includes(model) &&
        !perPageModels.includes(model) &&
        !aliasModels.includes(model),
    );

    it("Prices every first-class model in MODEL.*", () => {
      const unpriced = firstClassModels.filter((model) => !COST[model]);
      expect(unpriced).toBeEmpty();
    });

    it("Prices every per-page model in PAGE_COST and nowhere else", () => {
      for (const model of perPageModels) {
        expect(PAGE_COST[model]).toBeGreaterThan(0);
        expect(COST[model]).toBeUndefined();
      }
    });

    it("Omits provider aliases, which have no stable price", () => {
      for (const alias of aliasModels) {
        expect(COST[alias]).toBeUndefined();
      }
    });

    it("Prices both Ergo cross-Region profiles", () => {
      expect(COST["global.amazon.ergo-1.0"]).toEqual({
        cachedInputRead: 0.03,
        cachedInputWrite: 1.25,
        input: 1.0,
        output: 3.0,
      });
      expect(COST["us.amazon.ergo-1.0"]).toEqual({
        cachedInputRead: 0.033,
        cachedInputWrite: 1.375,
        input: 1.1,
        output: 3.3,
      });
    });

    it("Prices the Bedrock default, an Amazon-native model", () => {
      expect(PROVIDER.BEDROCK.DEFAULT).toBe(MODEL.NOVA_PRO);
      expect(COST[PROVIDER.BEDROCK.DEFAULT]).toBeObject();
    });

    it("Omits proxy routes that price per backend", () => {
      for (const route of proxyRoutes) {
        expect(COST[route]).toBeUndefined();
      }
    });

    it("Omits models billed per page rather than per token", () => {
      for (const model of perPageModels) {
        expect(COST[model]).toBeUndefined();
      }
    });

    it("Retains prices for historic models absent from MODEL.*", () => {
      for (const historic of [
        "accounts/fireworks/models/kimi-k2p7-code",
        "claude-opus-4-6",
      ]) {
        expect(firstClassModels).not.toContain(historic);
        expect(COST[historic]).toBeObject();
      }
    });

    it("Prices every Muse Spark id with a cache-read discount", () => {
      const museSpark = Object.keys(COST).filter((id) =>
        id.startsWith("muse-spark-"),
      );
      expect(museSpark).toHaveLength(5);
      for (const id of museSpark) {
        expect(COST[id].cachedInputRead).toBeNumber();
        expect(COST[id].cachedInputWrite).toBeUndefined();
        expect(COST[id].reasoning).toBeUndefined();
      }
    });

    it("Quotes positive dollars per million with output at or above input, or free", () => {
      // Collect by model id so a failure names the entry rather than a number
      const violations: string[] = [];
      for (const [model, cost] of Object.entries(COST)) {
        if (!(cost.input > 0)) violations.push(`${model}: input not positive`);
        // Output is never cheaper than input, with one exception: a System
        // One model generates no text and TypeSafe bills its answers at $0.
        if (!(cost.output >= cost.input || cost.output === 0)) {
          violations.push(`${model}: output below input`);
        }
        if (cost.cachedInputRead !== undefined) {
          // A cache read is always cheaper than reprocessing the input
          if (!(
            cost.cachedInputRead > 0 && cost.cachedInputRead < cost.input
          )) {
            violations.push(`${model}: cache read outside (0, input)`);
          }
        }
        const write = cost.cachedInputWrite;
        if (typeof write === "number") {
          // Either free (Bedrock publishes a literal $0) or a premium on input
          if (!(write === 0 || write >= cost.input)) {
            violations.push(`${model}: cache write below input`);
          }
        } else if (write) {
          // A write is a premium over input, and a longer TTL costs more
          if (!(write["5m"] > cost.input)) {
            violations.push(`${model}: 5m write not above input`);
          }
          if (!(write["1h"] > write["5m"])) {
            violations.push(`${model}: 1h write not above 5m write`);
          }
        }
      }
      expect(violations).toBeEmpty();
    });
  });
});
