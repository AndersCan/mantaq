/** A door that opens and closes; has a sibling preview file. */
import { Actor, event, machine, state } from "@mantaq/core";

/** Shut. */
const closed = state("closed")();
/** Ajar. */
const open = state("open")();
/** Someone pushed it. */
const toggle = event("toggle")();

// Exported under another name than its id: the preview is keyed by the id.
export const frontDoor = machine("door", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        inputs: [toggle],
        states: [closed, open],
        initial: closed,
        clock,
        setup: (m) => {
          m.state(closed).on(toggle, { to: [open], handler: () => ({ state: open }) });
          m.state(open).on(toggle, { to: [closed], handler: () => ({ state: closed }) });
        },
      }),
    };
  },
});
