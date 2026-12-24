import { JsonObject } from "@jaypie/types";

import { Toolkit } from "../tools/Toolkit.class.js";
import { LlmOperateOptions } from "../types/LlmProvider.interface.js";
import { ProviderAdapter } from "./adapters/ProviderAdapter.interface.js";
import { ProviderToolDefinition } from "./types.js";

//
//
// Types
//

/** The loop state tools are offered from, carried by both loops */
export interface ToolOfferState {
  /** Turns already taken; the tools are for the one after */
  currentTurn: number;
  formattedFormat?: JsonObject;
  /** Names of every tool offered so far (exchange envelope) */
  offeredTools?: string[];
  toolkit?: Toolkit;
}

//
//
// Main
//

/**
 * Format the tools the next turn offers the model and record their names on
 * the state. Runs before every request, so tools added to the toolkit while
 * the loop runs are offered, and `activeTools` is asked again each turn.
 */
export function offerTools(
  state: ToolOfferState,
  {
    activeTools,
    adapter,
  }: {
    activeTools?: LlmOperateOptions["activeTools"];
    adapter: ProviderAdapter;
  },
): ProviderToolDefinition[] | undefined {
  const { formattedFormat, toolkit } = state;
  if (!toolkit) {
    if (!formattedFormat) {
      return undefined;
    }
    // An adapter may add a tool of its own to carry structured output
    const formatted = adapter.formatTools(new Toolkit([]), formattedFormat);
    return formatted.length > 0 ? formatted : undefined;
  }

  const active = activeTools
    ? toolkit.filter(activeTools({ turn: state.currentTurn + 1 }))
    : toolkit;
  const formatted = adapter.formatTools(active, formattedFormat);
  state.offeredTools = [
    ...new Set([
      ...(state.offeredTools ?? []),
      ...formatted.map(({ name }) => name),
    ]),
  ];
  return formatted;
}
