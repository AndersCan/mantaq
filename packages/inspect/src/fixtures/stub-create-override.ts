import { machine } from "@mantaq/core";
import { timed } from "./timed.ts";

const base = machine("refund", { create: () => timed.create() });

/** A spread copy whose own `create` always throws: only its `id` still comes from core. */
export const refund = {
  ...base,
  create: (): never => {
    throw new Error("refund is not written yet");
  },
};
