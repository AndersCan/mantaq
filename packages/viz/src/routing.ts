import { isAnyState } from "./schema.ts";
import type { VizMachine } from "./schema.ts";

export interface RoutingWarning {
  machine: string;
  event: string;
  message: string;
}

/**
 * `m.any().on` handlers that pick their target from the current state. Drawn from
 * `*`, they claim every declared target from every state; per-state `m.state(s).on`
 * registrations would draw the exact source/target pairs.
 */
export function routingWarnings(machine: VizMachine): RoutingWarning[] {
  const events = new Set(
    machine.edges
      .filter(
        (edge) =>
          isAnyState(edge.from) &&
          edge.explanation?.status === "analyzed" &&
          edge.explanation.readsActorState,
      )
      .map((edge) => edge.event),
  );
  const sorted = [...events].sort();
  return sorted.map((event) => ({
    machine: machine.id,
    event,
    message: `m.any().on(${event}) reads actor state to pick its target, so the diagram cannot tell which state leads where. Register it per state with m.state(s).on instead.`,
  }));
}
