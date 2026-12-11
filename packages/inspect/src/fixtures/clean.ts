import { Actor, event, machine, state } from "@mantaq/core";

/** The actor waits for a request. */
const waitingForRequest = state("waitingForRequest")();
/** The actor handles a request. */
const handlingRequest = state("handlingRequest")();
/** A request arrived. */
const requestArrived = event("requestArrived")();
/** The request was handled. */
const requestHandled = event("requestHandled")();

export const clean = machine("clean", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        clock,
        inputs: [requestArrived, requestHandled],
        states: [waitingForRequest, handlingRequest],
        initial: waitingForRequest,
        setup: (m) => {
          m.state(waitingForRequest)
            /** The request is handled now. */
            .on(requestArrived, {
              to: [handlingRequest],
              handler: () => ({ state: handlingRequest }),
            });
          m.state(handlingRequest)
            /** The actor waits for the next request. */
            .on(requestHandled, {
              to: [waitingForRequest],
              handler: () => ({ state: waitingForRequest }),
            });
        },
      }),
    };
  },
});
