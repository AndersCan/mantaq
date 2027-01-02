import { Either } from "@mantaq/utils";
import type { StepResult } from "./actor-types.ts";
import { type AnyStateRef, isStateRef } from "./state.ts";

export function parseTarget<S extends AnyStateRef>(
  step: StepResult<S>,
): Either<Error, { state: S; payload?: unknown }> {
  const raw = step.state;
  const [state, own] = raw && "state" in raw ? [raw.state, raw.payload] : [raw, undefined];
  if (!isStateRef(state)) return Either.left(new Error("invalid transition target"));
  return own !== undefined && step.payload !== undefined
    ? Either.left(new Error("payload given twice: in `state.payload` and beside `state`"))
    : Either.right({ state, payload: own !== undefined ? own : step.payload });
}
