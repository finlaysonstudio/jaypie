import { JsonObject } from "@jaypie/types";
import { describe, expect, it } from "vitest";
import { z } from "zod/v4";

import { isStrictSchema } from "../isStrictSchema.js";

const closed = (
  properties: JsonObject,
  required = Object.keys(properties),
): JsonObject => ({
  additionalProperties: false,
  properties,
  required,
  type: "object",
});

const OPTIONAL = closed({ city: { type: "string" } }, []);
const STRICT = closed({ city: { type: "string" } });

describe("isStrictSchema", () => {
  it("accepts a closed object with every property required", () => {
    expect(isStrictSchema(STRICT)).toBe(true);
    expect(isStrictSchema(closed({}))).toBe(true);
  });

  it("rejects a missing schema", () => {
    expect(isStrictSchema()).toBe(false);
  });

  it("rejects an optional property", () => {
    expect(isStrictSchema(OPTIONAL)).toBe(false);
  });

  it("rejects a missing required list", () => {
    const { required: _required, ...schema } = STRICT;
    expect(isStrictSchema(schema)).toBe(false);
  });

  it("rejects an open object", () => {
    const { additionalProperties: _closed, ...schema } = STRICT;
    expect(isStrictSchema(schema)).toBe(false);
    expect(
      isStrictSchema({ ...STRICT, additionalProperties: { type: "string" } }),
    ).toBe(false);
  });

  it.each([
    ["$defs", (node: JsonObject) => ({ ...STRICT, $defs: { node } })],
    ["anyOf", (node: JsonObject) => closed({ a: { anyOf: [node] } })],
    ["items", (node: JsonObject) => closed({ a: { items: node } })],
    ["properties", (node: JsonObject) => closed({ a: node })],
  ])("checks objects nested in %s", (_keyword, nest) => {
    expect(isStrictSchema(nest(STRICT))).toBe(true);
    expect(isStrictSchema(nest(OPTIONAL))).toBe(false);
  });

  it("reads a nullable object as an object", () => {
    expect(isStrictSchema(closed({ a: { type: ["object", "null"] } }))).toBe(
      false,
    );
  });

  it("does not read enum or default values as schemas", () => {
    expect(
      isStrictSchema(
        closed({ a: { default: { type: "object" }, enum: ["object"] } }),
      ),
    ).toBe(true);
  });

  it("follows Zod optionality", () => {
    const toSchema = (schema: z.ZodType) =>
      z.toJSONSchema(schema) as JsonObject;
    expect(isStrictSchema(toSchema(z.object({ a: z.string() })))).toBe(true);
    expect(
      isStrictSchema(toSchema(z.object({ a: z.string().optional() }))),
    ).toBe(false);
  });
});
