import type { StepResult } from "./actor-types.ts";
import { type AnyStateRef } from "./state.ts";

/** A payload in both `state.payload` and the top-level `payload` is an `error`, naming both. */
export function parseTarget<S extends AnyStateRef>(
  step: StepResult<S>,
): { state: S; payload?: unknown; error?: Error } | undefined {
  const raw = step.state;
  if (!raw) return undefined;
  if ("state" in raw) {
    // { state, payload } envelope form; a top-level payload beside it is the payload.
    const twice = raw.payload !== undefined && step.payload !== undefined;
    const error = twice
      ? new Error("payload given in state.payload and in the top-level payload")
      : undefined;
    return {
      state: raw.state,
      payload: raw.payload !== undefined ? raw.payload : step.payload,
      error,
    };
  }
  return { state: raw, payload: step.payload };
}
