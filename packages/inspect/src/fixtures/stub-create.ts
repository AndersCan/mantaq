import { machine } from "@mantaq/core";

export { timed } from "./timed.ts";

/** A machine not written yet: its `create` always throws, so TypeScript infers `never`. */
export const refund = machine("refund", {
  create: () => {
    throw new Error("refund is not written yet");
  },
});
