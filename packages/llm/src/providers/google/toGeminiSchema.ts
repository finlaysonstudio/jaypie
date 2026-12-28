import { JsonArray, JsonObject, JsonReturn } from "@jaypie/types";

//
//
// Constants
//

// Keywords whose value is one schema
const SCHEMA_KEYWORDS = new Set([
  "additionalProperties",
  "contains",
  "items",
  "not",
  "propertyNames",
]);

// Keywords whose value is a list of schemas
const SCHEMA_LIST_KEYWORDS = new Set([
  "allOf",
  "anyOf",
  "oneOf",
  "prefixItems",
]);

// Keywords whose value maps caller-chosen names to schemas
const SCHEMA_MAP_KEYWORDS = new Set([
  "$defs",
  "definitions",
  "patternProperties",
  "properties",
]);

// The only keywords an `allOf` branch may carry and still merge
const MERGEABLE_KEYWORDS = new Set([
  "additionalProperties",
  "properties",
  "required",
  "type",
]);

//
//
// Helpers
//

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function has(object: JsonObject, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function jsonType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

/** Append constraints Gemini reads only as prose to the description. */
function withNotes(schema: JsonObject, notes: string[]): JsonObject {
  if (notes.length === 0) return schema;
  const existing =
    typeof schema.description === "string" ? [schema.description] : [];
  return { ...schema, description: [...existing, ...notes].join("\n\n") };
}

/** `const` becomes a one-value `enum`; an `enum` of mixed types splits. */
function convertValues(schema: JsonObject, notes: string[]): JsonObject {
  const { const: constant, enum: listed, ...rest } = schema;
  const values =
    constant !== undefined
      ? [constant]
      : Array.isArray(listed)
        ? listed
        : undefined;
  if (!values || values.length === 0) return schema;

  const types = [...new Set(values.map(jsonType))];
  if (types.some((type) => type === "array" || type === "object")) {
    notes.push(`Must be one of: ${JSON.stringify(values)}`);
    return schema;
  }
  if (types.length > 1) {
    if (rest.anyOf) return schema;
    const { type: _type, ...untyped } = rest;
    return {
      ...untyped,
      anyOf: types.map((type) =>
        convertValues(
          { enum: values.filter((value) => jsonType(value) === type) },
          [],
        ),
      ),
    };
  }

  const [type] = types;
  if (type === "null") return { ...rest, type };
  if (type === "boolean") {
    const distinct = new Set(values);
    if (distinct.size === 1) notes.push(`Must be ${values[0]}`);
    return { ...rest, type };
  }
  return {
    ...rest,
    enum: values as JsonArray,
    type: type === "number" && rest.type === "integer" ? "integer" : type,
  };
}

/** Gemini enforces inclusive bounds only. */
function convertBounds(schema: JsonObject, notes: string[]): JsonObject {
  const result = { ...schema };
  const integer = schema.type === "integer";
  const { exclusiveMaximum, exclusiveMinimum, multipleOf } = schema;
  if (typeof exclusiveMinimum === "number") {
    const bound = integer ? Math.floor(exclusiveMinimum) + 1 : exclusiveMinimum;
    result.minimum =
      typeof schema.minimum === "number"
        ? Math.max(schema.minimum, bound)
        : bound;
    delete result.exclusiveMinimum;
    if (!integer) notes.push(`Must be greater than ${exclusiveMinimum}`);
  }
  if (typeof exclusiveMaximum === "number") {
    const bound = integer ? Math.ceil(exclusiveMaximum) - 1 : exclusiveMaximum;
    result.maximum =
      typeof schema.maximum === "number"
        ? Math.min(schema.maximum, bound)
        : bound;
    delete result.exclusiveMaximum;
    if (!integer) notes.push(`Must be less than ${exclusiveMaximum}`);
  }
  if (typeof multipleOf === "number") {
    notes.push(`Must be a multiple of ${multipleOf}`);
  }
  return result;
}

/** A tuple stops at its last item unless `items` describes the rest. */
function convertTuple(schema: JsonObject): JsonObject {
  const { items, prefixItems } = schema;
  if (!Array.isArray(prefixItems) || isObject(items)) return schema;
  return {
    ...schema,
    maxItems: schema.maxItems ?? prefixItems.length,
    minItems: schema.minItems ?? prefixItems.length,
  };
}

/**
 * Name every known key. Gemini ignores `propertyNames`, and rejects a
 * `required` key that `properties` does not define.
 */
function convertKeys(schema: JsonObject, notes: string[]): JsonObject {
  const { propertyNames, ...rest } = schema;
  const names = isObject(propertyNames) ? propertyNames : {};
  const enumerated = Array.isArray(names.enum) ? names.enum : undefined;
  const required = Array.isArray(schema.required) ? schema.required : [];
  const properties = isObject(schema.properties) ? schema.properties : {};
  const missing = [...(enumerated ?? []), ...required].filter(
    (key): key is string => typeof key === "string" && !has(properties, key),
  );
  if (typeof names.pattern === "string") {
    notes.push(`Every key must match the pattern ${names.pattern}`);
  }
  if (missing.length === 0 && !enumerated) return schema;

  const value = isObject(schema.additionalProperties)
    ? schema.additionalProperties
    : {};
  return {
    ...(enumerated ? rest : schema),
    ...(enumerated ? { additionalProperties: false } : {}),
    properties: {
      ...properties,
      ...Object.fromEntries(missing.map((key) => [key, value])),
    },
  };
}

/**
 * Gemini ignores `allOf`. Object branches merge into one; a lone branch folds
 * into its parent. Anything else is left as it is.
 */
function mergeAllOf(schema: JsonObject): JsonObject {
  const { allOf, ...parent } = schema;
  if (!Array.isArray(allOf) || !allOf.every(isObject)) return schema;
  const branches = allOf as JsonObject[];

  if (branches.length === 1) {
    const [branch] = branches;
    return Object.keys(branch).some((key) => has(parent, key))
      ? schema
      : { ...branch, ...parent };
  }

  const properties: JsonObject = {};
  const required = new Set<JsonReturn>();
  let closed = false;
  const own = Object.fromEntries(
    Object.entries(parent).filter(([key]) => MERGEABLE_KEYWORDS.has(key)),
  ) as JsonObject;
  for (const branch of [own, ...branches]) {
    if (
      Object.keys(branch).some((key) => !MERGEABLE_KEYWORDS.has(key)) ||
      (branch.type !== undefined && branch.type !== "object") ||
      isObject(branch.additionalProperties)
    ) {
      return schema;
    }
    if (branch.additionalProperties === false) closed = true;
    for (const [key, value] of Object.entries(
      isObject(branch.properties) ? branch.properties : {},
    )) {
      if (
        has(properties, key) &&
        JSON.stringify(properties[key]) !== JSON.stringify(value)
      ) {
        return schema;
      }
      properties[key] = value;
    }
    if (Array.isArray(branch.required)) {
      branch.required.forEach((key) => required.add(key as JsonReturn));
    }
  }
  return {
    ...parent,
    ...(closed ? { additionalProperties: false } : {}),
    properties,
    ...(required.size > 0 ? { required: [...required] as JsonArray } : {}),
    type: "object",
  };
}

//
//
// Main
//

/**
 * Rewrite a JSON Schema into the equivalent Gemini follows.
 *
 * `parametersJsonSchema` and `responseJsonSchema` accept most JSON Schema but
 * silently ignore part of it: `const`, `allOf`, exclusive bounds,
 * `multipleOf`, single-value boolean enums, and `propertyNames` (measured live
 * 2026-12-28). Each has a form Gemini does follow. Where none exists the
 * constraint is stated in `description`. The input is never mutated.
 */
export function toGeminiSchema(schema: JsonObject): JsonObject {
  const nested: JsonObject = {};
  for (const [key, value] of Object.entries(schema)) {
    if (SCHEMA_KEYWORDS.has(key) && isObject(value)) {
      nested[key] = toGeminiSchema(value);
    } else if (SCHEMA_LIST_KEYWORDS.has(key) && Array.isArray(value)) {
      nested[key] = value.map((entry) =>
        isObject(entry) ? toGeminiSchema(entry) : entry,
      ) as JsonArray;
    } else if (SCHEMA_MAP_KEYWORDS.has(key) && isObject(value)) {
      nested[key] = Object.fromEntries(
        Object.entries(value).map(([name, entry]) => [
          name,
          isObject(entry) ? toGeminiSchema(entry) : entry,
        ]),
      ) as JsonObject;
    } else {
      nested[key] = value;
    }
  }

  const notes: string[] = [];
  let result = mergeAllOf(nested);
  result = convertValues(result, notes);
  result = convertBounds(result, notes);
  result = convertTuple(result);
  result = convertKeys(result, notes);
  return withNotes(result, notes);
}
