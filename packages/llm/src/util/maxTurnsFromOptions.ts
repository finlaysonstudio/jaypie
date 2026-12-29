import { LlmOperateOptions } from "../types/LlmProvider.interface.js";
import { getLogger } from "./logger.js";

// Turn policy constants
export const MAX_TURNS_ABSOLUTE_LIMIT = 72;
export const MAX_TURNS_DEFAULT_LIMIT = 24;

/** The caller's cap when it is a positive number, else the built-in cap */
function resolveLimit(maxTurnsLimit?: number): number {
  return typeof maxTurnsLimit === "number" && maxTurnsLimit > 0
    ? maxTurnsLimit
    : MAX_TURNS_ABSOLUTE_LIMIT;
}

/**
 * Determines the maximum number of turns based on the provided options.
 * Warns when a requested number of turns is reduced to the cap.
 *
 * @param options - The LLM operate options
 * @returns The maximum number of turns
 */
export function maxTurnsFromOptions(options: LlmOperateOptions): number {
  const { turns } = options;
  const limit = resolveLimit(options.maxTurnsLimit);

  // Unset, true, or negative: default limit
  if (
    turns === undefined ||
    turns === true ||
    (typeof turns === "number" && turns < 0)
  ) {
    return Math.min(MAX_TURNS_DEFAULT_LIMIT, limit);
  }

  if (typeof turns === "number" && turns > 0) {
    if (turns > limit) {
      getLogger().warn(
        `Requested ${turns} turns reduced to the limit of ${limit}; set maxTurnsLimit to raise it`,
      );
    }
    return Math.min(turns, limit);
  }

  // All other values (0, false, null, etc.): single turn (disabled)
  return 1;
}
