import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT, MODEL, PROVIDER } from "../../constants";
import { determineModelProvider } from "../determineModelProvider";

describe("determineModelProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("Base Cases", () => {
    it("Function exists", () => {
      expect(determineModelProvider).toBeDefined();
      expect(typeof determineModelProvider).toBe("function");
    });

    it("Returns an object with model and provider properties", () => {
      const result = determineModelProvider("gpt-5");
      expect(result).toHaveProperty("model");
      expect(result).toHaveProperty("provider");
      expect(typeof result.model).toBe("string");
      expect(typeof result.provider).toBe("string");
    });
  });

  describe("Error Conditions", () => {
    it("Returns default provider and model when input is undefined", () => {
      const result = determineModelProvider(undefined);
      expect(result).toEqual({
        model: DEFAULT.PROVIDER.DEFAULT,
        provider: DEFAULT.PROVIDER.NAME,
      });
    });

    it("Returns default provider and model when input is empty string", () => {
      const result = determineModelProvider("");
      expect(result).toEqual({
        model: DEFAULT.PROVIDER.DEFAULT,
        provider: DEFAULT.PROVIDER.NAME,
      });
    });

    it("Returns model without provider for unrecognized model", () => {
      const result = determineModelProvider("unknown-model");
      expect(result).toEqual({
        model: "unknown-model",
      });
    });
  });

  describe("Security", () => {
    it("Handles malicious input safely", () => {
      // Note: This input contains "/" so it's detected as OpenRouter
      const maliciousInput = "<script>alert('xss')</script>";
      const result = determineModelProvider(maliciousInput);
      expect(result).toEqual({
        model: maliciousInput,
        provider: PROVIDER.OPENROUTER.NAME,
      });
    });

    it("Handles malicious input without slash", () => {
      const maliciousInput = "DROP TABLE users; --";
      const result = determineModelProvider(maliciousInput);
      expect(result).toEqual({
        model: maliciousInput,
      });
    });
  });

  describe("Observability", () => {
    it("Does not modify the input string", () => {
      const input = "gpt-5";
      const originalInput = input;
      determineModelProvider(input);
      expect(input).toBe(originalInput);
    });
  });

  describe("Happy Paths", () => {
    it("Identifies OpenAI DEFAULT model", () => {
      const result = determineModelProvider(PROVIDER.OPENAI.MODEL.DEFAULT);
      expect(result).toEqual({
        model: PROVIDER.OPENAI.MODEL.DEFAULT,
        provider: PROVIDER.OPENAI.NAME,
      });
    });

    it("Identifies OpenAI SMALL model", () => {
      const result = determineModelProvider(PROVIDER.OPENAI.MODEL.SMALL);
      expect(result).toEqual({
        model: PROVIDER.OPENAI.MODEL.SMALL,
        provider: PROVIDER.OPENAI.NAME,
      });
    });

    it("Identifies Anthropic LARGE model", () => {
      const result = determineModelProvider(PROVIDER.ANTHROPIC.MODEL.LARGE);
      expect(result).toEqual({
        model: PROVIDER.ANTHROPIC.MODEL.LARGE,
        provider: PROVIDER.ANTHROPIC.NAME,
      });
    });

    it("Identifies Anthropic DEFAULT model", () => {
      const result = determineModelProvider(PROVIDER.ANTHROPIC.MODEL.DEFAULT);
      expect(result).toEqual({
        model: PROVIDER.ANTHROPIC.MODEL.DEFAULT,
        provider: PROVIDER.ANTHROPIC.NAME,
      });
    });

    it("Identifies Anthropic TINY model", () => {
      const result = determineModelProvider(PROVIDER.ANTHROPIC.MODEL.TINY);
      expect(result).toEqual({
        model: PROVIDER.ANTHROPIC.MODEL.TINY,
        provider: PROVIDER.ANTHROPIC.NAME,
      });
    });
  });

  describe("Features", () => {
    it("Correctly identifies all OpenAI models", () => {
      const openAIModels = Object.values(PROVIDER.OPENAI.MODEL);
      openAIModels.forEach((model) => {
        const result = determineModelProvider(model);
        expect(result.provider).toBe(PROVIDER.OPENAI.NAME);
        expect(result.model).toBe(model);
      });
    });

    it("Correctly identifies all Anthropic models", () => {
      const anthropicModels = Object.values(PROVIDER.ANTHROPIC.MODEL);
      anthropicModels.forEach((model) => {
        const result = determineModelProvider(model);
        expect(result.provider).toBe(PROVIDER.ANTHROPIC.NAME);
        expect(result.model).toBe(model);
      });
    });
  });

  describe("Specific Scenarios", () => {
    it("Returns default model when provider name 'anthropic' is passed", () => {
      const result = determineModelProvider(PROVIDER.ANTHROPIC.NAME);
      expect(result).toEqual({
        model: PROVIDER.ANTHROPIC.DEFAULT,
        provider: PROVIDER.ANTHROPIC.NAME,
      });
    });

    it("Returns default model when provider name 'openai' is passed", () => {
      const result = determineModelProvider(PROVIDER.OPENAI.NAME);
      expect(result).toEqual({
        model: PROVIDER.OPENAI.DEFAULT,
        provider: PROVIDER.OPENAI.NAME,
      });
    });

    it("Handles OpenAI O1 model", () => {
      const result = determineModelProvider("o1");
      expect(result).toEqual({
        model: "o1",
        provider: PROVIDER.OPENAI.NAME,
      });
    });

    it("Handles OpenAI O3 model", () => {
      const result = determineModelProvider("o3");
      expect(result).toEqual({
        model: "o3",
        provider: PROVIDER.OPENAI.NAME,
      });
    });

    it("Handles Anthropic TINY model", () => {
      const result = determineModelProvider(PROVIDER.ANTHROPIC.MODEL.TINY);
      expect(result).toEqual({
        model: PROVIDER.ANTHROPIC.MODEL.TINY,
        provider: PROVIDER.ANTHROPIC.NAME,
      });
    });

    describe("MODEL_MATCH_WORDS", () => {
      it("Identifies Anthropic provider when input contains 'claude'", () => {
        const result = determineModelProvider("claude-custom-model");
        expect(result).toEqual({
          model: "claude-custom-model",
          provider: PROVIDER.ANTHROPIC.NAME,
        });
      });

      it("Identifies Anthropic provider when input contains 'anthropic'", () => {
        const result = determineModelProvider("anthropic-test-model");
        expect(result).toEqual({
          model: "anthropic-test-model",
          provider: PROVIDER.ANTHROPIC.NAME,
        });
      });

      it("Identifies Anthropic provider when input contains 'haiku'", () => {
        const result = determineModelProvider("custom-haiku-v2");
        expect(result).toEqual({
          model: "custom-haiku-v2",
          provider: PROVIDER.ANTHROPIC.NAME,
        });
      });

      it("Identifies Anthropic provider when input contains 'opus'", () => {
        const result = determineModelProvider("opus-custom");
        expect(result).toEqual({
          model: "opus-custom",
          provider: PROVIDER.ANTHROPIC.NAME,
        });
      });

      it("Identifies Anthropic provider when input contains 'sonnet'", () => {
        const result = determineModelProvider("sonnet-v3-custom");
        expect(result).toEqual({
          model: "sonnet-v3-custom",
          provider: PROVIDER.ANTHROPIC.NAME,
        });
      });

      it("Identifies Anthropic provider when input contains 'fable'", () => {
        const result = determineModelProvider("fable-custom");
        expect(result).toEqual({
          model: "fable-custom",
          provider: PROVIDER.ANTHROPIC.NAME,
        });
      });

      it("Identifies Anthropic provider when input contains 'mythos'", () => {
        const result = determineModelProvider("mythos-custom");
        expect(result).toEqual({
          model: "mythos-custom",
          provider: PROVIDER.ANTHROPIC.NAME,
        });
      });

      it("Identifies OpenAI provider when input contains 'openai'", () => {
        const result = determineModelProvider("openai-custom");
        expect(result).toEqual({
          model: "openai-custom",
          provider: PROVIDER.OPENAI.NAME,
        });
      });

      it("Identifies OpenAI provider when input contains 'gpt'", () => {
        const result = determineModelProvider("gpt-6-turbo");
        expect(result).toEqual({
          model: "gpt-6-turbo",
          provider: PROVIDER.OPENAI.NAME,
        });
      });

      it("Identifies OpenAI provider when input matches o# pattern", () => {
        const result = determineModelProvider("o2");
        expect(result).toEqual({
          model: "o2",
          provider: PROVIDER.OPENAI.NAME,
        });
      });

      it("Identifies OpenAI provider when input matches o# pattern with suffix", () => {
        const result = determineModelProvider("o5-mini");
        expect(result).toEqual({
          model: "o5-mini",
          provider: PROVIDER.OPENAI.NAME,
        });
      });

      it("Identifies OpenAI provider when input contains 'sol'", () => {
        const result = determineModelProvider("sol-custom");
        expect(result).toEqual({
          model: "sol-custom",
          provider: PROVIDER.OPENAI.NAME,
        });
      });

      it("Identifies OpenAI provider when input contains 'terra'", () => {
        const result = determineModelProvider("terra-custom");
        expect(result).toEqual({
          model: "terra-custom",
          provider: PROVIDER.OPENAI.NAME,
        });
      });

      it("Identifies OpenAI provider when input contains 'luna'", () => {
        const result = determineModelProvider("luna-custom");
        expect(result).toEqual({
          model: "luna-custom",
          provider: PROVIDER.OPENAI.NAME,
        });
      });

      it("Match words are case insensitive", () => {
        const result = determineModelProvider("CLAUDE-CUSTOM");
        expect(result).toEqual({
          model: "CLAUDE-CUSTOM",
          provider: PROVIDER.ANTHROPIC.NAME,
        });
      });

      it("Exact model match takes precedence over match words", () => {
        const result = determineModelProvider("gpt-5");
        expect(result).toEqual({
          model: "gpt-5",
          provider: PROVIDER.OPENAI.NAME,
        });
      });
    });

    describe("xAI Detection", () => {
      it("Returns default model when provider name 'xai' is passed", () => {
        const result = determineModelProvider(PROVIDER.XAI.NAME);
        expect(result).toEqual({
          model: PROVIDER.XAI.DEFAULT,
          provider: PROVIDER.XAI.NAME,
        });
      });

      it("Identifies xAI DEFAULT model exactly", () => {
        const result = determineModelProvider(PROVIDER.XAI.MODEL.DEFAULT);
        expect(result).toEqual({
          model: PROVIDER.XAI.MODEL.DEFAULT,
          provider: PROVIDER.XAI.NAME,
        });
      });

      it("Identifies xAI SMALL model exactly", () => {
        const result = determineModelProvider(PROVIDER.XAI.MODEL.SMALL);
        expect(result).toEqual({
          model: PROVIDER.XAI.MODEL.SMALL,
          provider: PROVIDER.XAI.NAME,
        });
      });

      it("Identifies xAI TINY model exactly", () => {
        const result = determineModelProvider(PROVIDER.XAI.MODEL.TINY);
        expect(result).toEqual({
          model: PROVIDER.XAI.MODEL.TINY,
          provider: PROVIDER.XAI.NAME,
        });
      });

      it("Identifies xAI provider when input contains 'grok'", () => {
        const result = determineModelProvider("grok-custom-model");
        expect(result).toEqual({
          model: "grok-custom-model",
          provider: PROVIDER.XAI.NAME,
        });
      });

      it("Identifies xAI provider when input contains 'xai'", () => {
        const result = determineModelProvider("xai-custom");
        expect(result).toEqual({
          model: "xai-custom",
          provider: PROVIDER.XAI.NAME,
        });
      });

      it("Match words are case insensitive for xAI", () => {
        const result = determineModelProvider("GROK-3");
        expect(result).toEqual({
          model: "GROK-3",
          provider: PROVIDER.XAI.NAME,
        });
      });

      it("Correctly identifies all xAI models", () => {
        const xaiModels = Object.values(PROVIDER.XAI.MODEL);
        xaiModels.forEach((model) => {
          const result = determineModelProvider(model);
          expect(result.provider).toBe(PROVIDER.XAI.NAME);
          expect(result.model).toBe(model);
        });
      });
    });

    describe("Bedrock Detection", () => {
      it("Returns default model when provider name 'bedrock' is passed", () => {
        const result = determineModelProvider(PROVIDER.BEDROCK.NAME);
        expect(result).toEqual({
          model: PROVIDER.BEDROCK.DEFAULT,
          provider: PROVIDER.BEDROCK.NAME,
        });
      });

      it("Handles bedrock: prefix and strips it", () => {
        const result = determineModelProvider("bedrock:amazon.nova-pro-v1:0");
        expect(result).toEqual({
          model: "amazon.nova-pro-v1:0",
          provider: PROVIDER.BEDROCK.NAME,
        });
      });

      it("bedrock: prefix takes precedence over other match words", () => {
        const result = determineModelProvider(
          "bedrock:anthropic.claude-3-5-sonnet-20241022-v2:0",
        );
        expect(result).toEqual({
          model: "anthropic.claude-3-5-sonnet-20241022-v2:0",
          provider: PROVIDER.BEDROCK.NAME,
        });
      });

      it("Identifies Amazon Nova model", () => {
        const result = determineModelProvider("amazon.nova-pro-v1:0");
        expect(result).toEqual({
          model: "amazon.nova-pro-v1:0",
          provider: PROVIDER.BEDROCK.NAME,
        });
      });

      it("Identifies Amazon Nova micro model", () => {
        const result = determineModelProvider("amazon.nova-micro-v1:0");
        expect(result).toEqual({
          model: "amazon.nova-micro-v1:0",
          provider: PROVIDER.BEDROCK.NAME,
        });
      });

      it("Identifies Amazon Titan model", () => {
        const result = determineModelProvider("amazon.titan-text-express-v1");
        expect(result).toEqual({
          model: "amazon.titan-text-express-v1",
          provider: PROVIDER.BEDROCK.NAME,
        });
      });

      it("Identifies Anthropic Claude on Bedrock (dot-prefixed)", () => {
        const result = determineModelProvider(
          "anthropic.claude-3-5-sonnet-20241022-v2:0",
        );
        expect(result).toEqual({
          model: "anthropic.claude-3-5-sonnet-20241022-v2:0",
          provider: PROVIDER.BEDROCK.NAME,
        });
      });

      it("Identifies Meta Llama model on Bedrock", () => {
        const result = determineModelProvider("meta.llama3-8b-instruct-v1:0");
        expect(result).toEqual({
          model: "meta.llama3-8b-instruct-v1:0",
          provider: PROVIDER.BEDROCK.NAME,
        });
      });

      it("Identifies Cohere Command model on Bedrock", () => {
        const result = determineModelProvider("cohere.command-r-plus-v1:0");
        expect(result).toEqual({
          model: "cohere.command-r-plus-v1:0",
          provider: PROVIDER.BEDROCK.NAME,
        });
      });

      it("Plain 'anthropic-test-model' still routes to Anthropic direct (no dot)", () => {
        const result = determineModelProvider("anthropic-test-model");
        expect(result).toEqual({
          model: "anthropic-test-model",
          provider: PROVIDER.ANTHROPIC.NAME,
        });
      });

      it("Correctly identifies all Bedrock default models", () => {
        const bedrockModels = Object.values(PROVIDER.BEDROCK.MODEL);
        bedrockModels.forEach((model) => {
          const result = determineModelProvider(model);
          expect(result.provider).toBe(PROVIDER.BEDROCK.NAME);
          expect(result.model).toBe(model);
        });
      });
    });

    describe("Meta Detection", () => {
      it("Returns default model when provider name 'meta' is passed", () => {
        const result = determineModelProvider(PROVIDER.META.NAME);
        expect(result).toEqual({
          model: PROVIDER.META.DEFAULT,
          provider: PROVIDER.META.NAME,
        });
      });

      it("Handles meta: prefix and strips it", () => {
        const result = determineModelProvider("meta:some-future-id");
        expect(result).toEqual({
          model: "some-future-id",
          provider: PROVIDER.META.NAME,
        });
      });

      it("Identifies every cataloged Meta id", () => {
        for (const model of [
          MODEL.MUSE_EMBER,
          MODEL.MUSE_SPARK,
          MODEL.MUSE_SPARK_CONTRIBUTOR,
          MODEL.MUSE_WONDER,
        ]) {
          const result = determineModelProvider(model);
          expect(result).toEqual({ model, provider: PROVIDER.META.NAME });
        }
      });

      it("Identifies priced-only Muse Spark releases", () => {
        for (const model of [
          "muse-spark-1.1",
          "muse-spark-1.2",
          "muse-spark-1.2-contributor",
        ]) {
          expect(determineModelProvider(model).provider).toBe(
            PROVIDER.META.NAME,
          );
        }
      });

      it("Identifies the wider Muse family on 'muse'", () => {
        for (const model of ["muse-image-1.0", "muse-voice-transcribe-1.0"]) {
          expect(determineModelProvider(model).provider).toBe(
            PROVIDER.META.NAME,
          );
        }
      });

      it("Leaves 'meta.llama-*' on Bedrock", () => {
        const result = determineModelProvider("meta.llama3-8b-instruct-v1:0");
        expect(result.provider).toBe(PROVIDER.BEDROCK.NAME);
      });

      it("Leaves 'meta-llama/*' on OpenRouter", () => {
        const result = determineModelProvider("meta-llama/llama-4-maverick");
        expect(result.provider).toBe(PROVIDER.OPENROUTER.NAME);
      });

      it("Routes the cataloged Muse Glimmer to OpenRouter", () => {
        const model = MODEL.OPENROUTER.MUSE_GLIMMER;
        expect(determineModelProvider(model)).toEqual({
          model,
          provider: PROVIDER.OPENROUTER.NAME,
        });
      });

      it("Leaves the Fireworks-hosted Muse Glimmer on Fireworks", () => {
        const result = determineModelProvider(
          "accounts/fireworks/models/muse-glimmer-30b",
        );
        expect(result.provider).toBe(PROVIDER.FIREWORKS.NAME);
      });

      it("Does not treat a bare 'meta' substring as a match word", () => {
        expect(PROVIDER.META.MODEL_MATCH_WORDS).not.toContain("meta");
        expect(determineModelProvider("metamorphic").provider).toBeUndefined();
      });
    });

    describe("Fireworks Detection", () => {
      it("Returns default model when provider name 'fireworks' is passed", () => {
        const result = determineModelProvider(PROVIDER.FIREWORKS.NAME);
        expect(result).toEqual({
          model: PROVIDER.FIREWORKS.DEFAULT,
          provider: PROVIDER.FIREWORKS.NAME,
        });
      });

      it("Identifies Fireworks ids containing 'fireworks' despite the slash", () => {
        const result = determineModelProvider(
          "accounts/fireworks/models/glm-5p2",
        );
        expect(result).toEqual({
          model: "accounts/fireworks/models/glm-5p2",
          provider: PROVIDER.FIREWORKS.NAME,
        });
      });

      it("Handles fireworks: prefix and strips it", () => {
        const result = determineModelProvider("fireworks:some/model");
        expect(result).toEqual({
          model: "some/model",
          provider: PROVIDER.FIREWORKS.NAME,
        });
      });

      it("Correctly identifies all Fireworks models", () => {
        const fireworksModels = Object.values(MODEL.FIREWORKS);
        fireworksModels.forEach((model) => {
          const result = determineModelProvider(model);
          expect(result.provider).toBe(PROVIDER.FIREWORKS.NAME);
          expect(result.model).toBe(model);
        });
      });
    });

    describe("Mistral Detection", () => {
      it("Returns default model when provider name 'mistral' is passed", () => {
        const result = determineModelProvider(PROVIDER.MISTRAL.NAME);
        expect(result).toEqual({
          model: PROVIDER.MISTRAL.DEFAULT,
          provider: PROVIDER.MISTRAL.NAME,
        });
      });

      it("Handles mistral: prefix and strips it", () => {
        const result = determineModelProvider("mistral:mistral-large-2512");
        expect(result).toEqual({
          model: "mistral-large-2512",
          provider: PROVIDER.MISTRAL.NAME,
        });
      });

      it("Correctly identifies every catalogued Mistral model", () => {
        const mistralModels = [
          MODEL.MISTRAL.LARGE,
          MODEL.MISTRAL.OCR,
          MODEL.MISTRAL.SMALL,
        ];
        mistralModels.forEach((model) => {
          const result = determineModelProvider(model);
          expect(result.provider).toBe(PROVIDER.MISTRAL.NAME);
          expect(result.model).toBe(model);
        });
      });

      it("Identifies family names that do not contain 'mistral'", () => {
        // "ministral" is m-i-n-i-s-t-r-a-l; codestral/devstral/pixtral/voxtral
        // share only the "-tral" suffix, so each needs its own match word
        for (const model of [
          "codestral-2508",
          "devstral-2512",
          "magistral-small-latest",
          "ministral-14b-2512",
          "pixtral-large-latest",
          "voxtral-small-2507",
        ]) {
          expect(determineModelProvider(model).provider).toBe(
            PROVIDER.MISTRAL.NAME,
          );
        }
      });

      it("Leaves Bedrock-hosted Mistral ids on Bedrock", () => {
        // PROVIDER.BEDROCK.MODEL_MATCH_WORDS carries "mistral.mistral", and
        // the Bedrock loop runs first, so these must not be captured
        for (const model of [
          "mistral.mistral-large-2407-v1:0",
          "mistral.mistral-7b-instruct-v0:2",
        ]) {
          expect(determineModelProvider(model).provider).toBe(
            PROVIDER.BEDROCK.NAME,
          );
        }
      });

      it("Leaves slash-prefixed Mistral routes on OpenRouter", () => {
        // The "/" rule runs before the Mistral match words
        for (const model of [
          "mistralai/mistral-large",
          "mistralai/codestral-2508",
        ]) {
          expect(determineModelProvider(model).provider).toBe(
            PROVIDER.OPENROUTER.NAME,
          );
        }
      });
    });

    describe("OpenRouter Detection", () => {
      it("Identifies OpenRouter when model contains /", () => {
        const result = determineModelProvider("openai/gpt-4");
        expect(result).toEqual({
          model: "openai/gpt-4",
          provider: PROVIDER.OPENROUTER.NAME,
        });
      });

      it("Identifies OpenRouter when model contains / with anthropic prefix", () => {
        const result = determineModelProvider("anthropic/claude-3-opus");
        expect(result).toEqual({
          model: "anthropic/claude-3-opus",
          provider: PROVIDER.OPENROUTER.NAME,
        });
      });

      it("Identifies OpenRouter when model contains / with custom org", () => {
        const result = determineModelProvider("mistralai/mistral-large");
        expect(result).toEqual({
          model: "mistralai/mistral-large",
          provider: PROVIDER.OPENROUTER.NAME,
        });
      });

      it("Handles openrouter: prefix and strips it", () => {
        const result = determineModelProvider(
          "openrouter:mistralai/mistral-large",
        );
        expect(result).toEqual({
          model: "mistralai/mistral-large",
          provider: PROVIDER.OPENROUTER.NAME,
        });
      });

      it("Handles openrouter: prefix with simple model name", () => {
        const result = determineModelProvider("openrouter:gpt-4");
        expect(result).toEqual({
          model: "gpt-4",
          provider: PROVIDER.OPENROUTER.NAME,
        });
      });

      it("openrouter: prefix takes precedence over other match words", () => {
        const result = determineModelProvider("openrouter:claude-opus-4-1");
        expect(result).toEqual({
          model: "claude-opus-4-1",
          provider: PROVIDER.OPENROUTER.NAME,
        });
      });

      it("Handles openrouter: prefix with empty model", () => {
        const result = determineModelProvider("openrouter:");
        expect(result).toEqual({
          model: "",
          provider: PROVIDER.OPENROUTER.NAME,
        });
      });
    });
  });

  describe("LlamaCloud", () => {
    it("Resolves the provider name to the default tier", () => {
      expect(determineModelProvider(PROVIDER.LLAMACLOUD.NAME)).toEqual({
        model: PROVIDER.LLAMACLOUD.DEFAULT,
        provider: PROVIDER.LLAMACLOUD.NAME,
      });
    });

    it("Resolves every LlamaParse tier id", () => {
      for (const tier of Object.values(MODEL.LLAMAPARSE)) {
        expect(determineModelProvider(tier)).toEqual({
          model: tier,
          provider: PROVIDER.LLAMACLOUD.NAME,
        });
      }
    });

    it("Resolves ids named for the vendor", () => {
      for (const id of ["llamacloud-parse", "llamaindex-parse"]) {
        expect(determineModelProvider(id)).toEqual({
          model: id,
          provider: PROVIDER.LLAMACLOUD.NAME,
        });
      }
    });

    it("Leaves Bedrock and OpenRouter llama ids alone", () => {
      expect(
        determineModelProvider("meta.llama3-70b-instruct-v1:0").provider,
      ).toBe(PROVIDER.BEDROCK.NAME);
      expect(
        determineModelProvider("meta-llama/llama-4-maverick").provider,
      ).toBe(PROVIDER.OPENROUTER.NAME);
    });
  });

  describe("TypeSafe", () => {
    it("Resolves the provider name to the default model", () => {
      expect(determineModelProvider(PROVIDER.TYPESAFE.NAME)).toEqual({
        model: PROVIDER.TYPESAFE.DEFAULT,
        provider: PROVIDER.TYPESAFE.NAME,
      });
    });

    it("Resolves the versioned catalog id", () => {
      expect(determineModelProvider(MODEL.JEV)).toEqual({
        model: MODEL.JEV,
        provider: PROVIDER.TYPESAFE.NAME,
      });
    });

    it("Resolves the aliases TypeSafe repoints", () => {
      for (const alias of ["jev-latest", "jev-preview"]) {
        expect(determineModelProvider(alias)).toEqual({
          model: alias,
          provider: PROVIDER.TYPESAFE.NAME,
        });
      }
    });

    it("Resolves an id named for the vendor", () => {
      expect(determineModelProvider("typesafe-system-one")).toEqual({
        model: "typesafe-system-one",
        provider: PROVIDER.TYPESAFE.NAME,
      });
    });
  });
});
