import { machine } from "@mantaq/core";

const base = machine("refund", {
  create: () => {
    throw new Error("refund is not written yet");
  },
});

/** The same machine, re-exported through a spread: its type is no longer the `Machine` type. */
export const refund = { ...base };
