import { JsonObject } from "@jaypie/types";

//
//
// Constants
//

const SCHEMA_KEYWORDS = ["items", "not"] as const;
const SCHEMA_LIST_KEYWORDS = [
  "allOf",
  "anyOf",
  "items",
  "oneOf",
  "prefixItems",
] as const;
const SCHEMA_MAP_KEYWORDS = ["$defs", "definitions", "properties"] as const;

//
//
// Helpers
//

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describesObject({ properties, type }: JsonObject): boolean {
  return (
    type === "object" ||
    (Array.isArray(type) && type.includes("object")) ||
    isObject(properties)
  );
}

/** Every schema directly inside `schema`; values such as `enum` are skipped */
function childSchemas(schema: JsonObject): JsonObject[] {
  return [
    ...SCHEMA_KEYWORDS.map((keyword) => schema[keyword]),
    ...SCHEMA_LIST_KEYWORDS.flatMap((keyword) => {
      const list = schema[keyword];
      return Array.isArray(list) ? list : [];
    }),
    ...SCHEMA_MAP_KEYWORDS.flatMap((keyword) => {
      const map = schema[keyword];
      return isObject(map) ? Object.values(map) : [];
    }),
  ].filter(isObject);
}

//
//
// Main
//

/**
 * Whether every object in a JSON Schema already has the shape OpenAI's strict
 * mode demands: all properties `required` and `additionalProperties: false`.
 * Such a schema has nothing optional for strict mode to make required.
 */
export function isStrictSchema(schema?: JsonObject): boolean {
  if (!isObject(schema)) return false;
  if (describesObject(schema)) {
    if (schema.additionalProperties !== false) return false;
    const required = Array.isArray(schema.required) ? schema.required : [];
    const properties = isObject(schema.properties) ? schema.properties : {};
    if (!Object.keys(properties).every((key) => required.includes(key))) {
      return false;
    }
  }
  return childSchemas(schema).every(isStrictSchema);
}
