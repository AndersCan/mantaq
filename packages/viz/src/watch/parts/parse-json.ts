import type { AnyActor } from "@mantaq/core";
import type { VizJson } from "../../schema.ts";
import { Either } from "@mantaq/utils";

function readJson(text: string): VizJson {
  return JSON.parse(text) as VizJson;
}

/**
 * The actor's context as `JSON.stringify` writes it (function fields dropped); undefined when it has none or it
 * cannot be written (a cycle, a BigInt). A view shows undefined as null.
 */
export function contextJson(actor: AnyActor<unknown>): VizJson | undefined {
  const text = Either.from(() => JSON.stringify(actor.context));
  if (Either.isLeft(text)) return undefined;
  return text[1] === undefined ? undefined : readJson(text[1]);
}

/** `value` as JSON; undefined when it is undefined, holds a function, or cannot be written (a cycle, a BigInt). */
export function jsonOf(value: unknown): VizJson | undefined {
  if (value === undefined) return undefined;
  let holdsFunction = false;
  const text = Either.from(() =>
    JSON.stringify(value, (_key, each: unknown) => {
      if (typeof each === "function") holdsFunction = true;
      return each;
    }),
  );
  if (holdsFunction || Either.isLeft(text)) return undefined;
  return text[1] === undefined ? undefined : readJson(text[1]);
}
