import { describe, expect, it } from "vitest";
import { z } from "zod/v4";

import { JsonObject } from "@jaypie/types";

import { toGeminiSchema } from "../toGeminiSchema.js";

/** Convert one Zod type nested as a property, the way a caller's tool has it */
function convert(type: z.ZodType): JsonObject {
  const schema = toGeminiSchema(
    z.toJSONSchema(z.object({ value: type })) as JsonObject,
  );
  return (schema.properties as JsonObject).value as JsonObject;
}

describe("toGeminiSchema", () => {
  describe("Base Cases", () => {
    it("Works", () => {
      expect(toGeminiSchema({})).toEqual({});
    });

    it("Leaves a schema Gemini already follows unchanged", () => {
      const schema = {
        $defs: {
          Tag: { properties: { id: { type: "string" } }, type: "object" },
        },
        additionalProperties: false,
        properties: {
          list: { items: { type: "string" }, maxItems: 3, type: "array" },
          note: { type: ["string", "null"] },
          size: { maximum: 9, minimum: 1, type: "integer" },
          tag: { $ref: "#/$defs/Tag" },
        },
        required: ["size"],
        type: "object",
      };
      expect(toGeminiSchema(schema)).toEqual(schema);
    });

    it("Does not mutate the input", () => {
      const schema = z.toJSONSchema(
        z.object({ a: z.literal("a"), b: z.record(z.enum(["x"]), z.number()) }),
      ) as JsonObject;
      const before = structuredClone(schema);
      toGeminiSchema(schema);
      expect(schema).toEqual(before);
    });
  });

  describe("Literals", () => {
    it("Turns a string or number const into an enum", () => {
      expect(convert(z.literal("page"))).toEqual({
        enum: ["page"],
        type: "string",
      });
      expect(convert(z.literal(7))).toEqual({ enum: [7], type: "number" });
    });

    it("Describes a boolean literal, which Gemini does not follow as an enum", () => {
      expect(convert(z.literal(false).describe("Archived"))).toEqual({
        description: "Archived\n\nMust be false",
        type: "boolean",
      });
    });

    it("Turns a null const into the null type", () => {
      expect(toGeminiSchema({ const: null })).toEqual({ type: "null" });
    });

    it("Splits an enum of mixed types", () => {
      expect(toGeminiSchema({ enum: ["a", 1, null] })).toEqual({
        anyOf: [
          { enum: ["a"], type: "string" },
          { enum: [1], type: "number" },
          { type: "null" },
        ],
      });
    });

    it("Converts the discriminator of a union", () => {
      const schema = convert(
        z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("a") }),
          z.object({ kind: z.literal("b") }),
        ]),
      );
      expect(schema.oneOf).toMatchObject([
        { properties: { kind: { enum: ["a"] } } },
        { properties: { kind: { enum: ["b"] } } },
      ]);
    });
  });

  describe("Bounds", () => {
    it("Makes integer bounds inclusive", () => {
      expect(convert(z.number().int().positive().lt(10))).toEqual({
        maximum: 9,
        minimum: 1,
        type: "integer",
      });
    });

    it("Describes an exclusive bound on a number", () => {
      expect(convert(z.number().positive())).toEqual({
        description: "Must be greater than 0",
        minimum: 0,
        type: "number",
      });
    });

    it("Keeps the tighter of two bounds", () => {
      expect(
        toGeminiSchema({ exclusiveMinimum: 3, minimum: 10, type: "integer" }),
      ).toEqual({ minimum: 10, type: "integer" });
    });

    it("Describes multipleOf", () => {
      expect(
        toGeminiSchema({ multipleOf: 5, type: "integer" }).description,
      ).toBe("Must be a multiple of 5");
    });
  });

  describe("Containers", () => {
    it("Names the keys of an enum record", () => {
      expect(convert(z.record(z.enum(["a", "b"]), z.number()))).toEqual({
        additionalProperties: false,
        properties: { a: { type: "number" }, b: { type: "number" } },
        required: ["a", "b"],
        type: "object",
      });
    });

    it("Defines a required key that properties leaves out", () => {
      expect(
        toGeminiSchema({ properties: {}, required: ["a"], type: "object" }),
      ).toEqual({ properties: { a: {} }, required: ["a"], type: "object" });
    });

    it("Closes a tuple unless it has a rest", () => {
      expect(convert(z.tuple([z.string(), z.number()]))).toMatchObject({
        maxItems: 2,
        minItems: 2,
      });
      expect(convert(z.tuple([z.string()], z.number()))).not.toHaveProperty(
        "maxItems",
      );
    });

    it("Merges an intersection of objects", () => {
      expect(
        convert(
          z.intersection(
            z.object({ a: z.string() }),
            z.object({ b: z.literal("b") }),
          ),
        ),
      ).toEqual({
        additionalProperties: false,
        properties: {
          a: { type: "string" },
          b: { enum: ["b"], type: "string" },
        },
        required: ["a", "b"],
        type: "object",
      });
    });

    it("Folds a lone allOf branch into its parent", () => {
      expect(
        toGeminiSchema({ allOf: [{ $ref: "#/$defs/A" }], description: "An A" }),
      ).toEqual({ $ref: "#/$defs/A", description: "An A" });
    });

    it("Leaves an allOf it cannot merge", () => {
      const schema = { allOf: [{ $ref: "#/$defs/A" }, { $ref: "#/$defs/B" }] };
      expect(toGeminiSchema(schema)).toEqual(schema);
    });
  });

  describe("Property names", () => {
    it("Does not read a property named like a keyword as one", () => {
      const schema = {
        properties: {
          allOf: { type: "string" },
          const: { type: "string" },
          propertyNames: { type: "string" },
        },
        type: "object",
      };
      expect(toGeminiSchema(schema)).toEqual(schema);
    });
  });
});
