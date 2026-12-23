import { Actor, event, machine, state } from "@mantaq/core";
import type { AnyActor, Clock } from "@mantaq/core";

const asked = event("ASKED")();
const checkStock = event("CHECK_STOCK")();
const stockFound = event("STOCK_FOUND")();

const browsing = state("browsing")();
const checkingStock = state("checkingStock")();
const offered = state("offered")();
const closed = state("closed")().final();
const ready = state("ready")();

/** The state the desk asks from, and the state in which it can take the answer. */
interface Desk {
  asksIn: typeof checkingStock | typeof closed;
  hearsIn: typeof browsing | typeof checkingStock;
}

/**
 * A desk whose handler asks the stock, which answers at once: the answer is sent while the desk is
 * still in its own step, and handled after it.
 */
function deskAndStock(id: string, desk: Desk) {
  return machine(id, {
    create: ({ clock }: { clock: Clock }) => {
      const stock: AnyActor<unknown> = Actor({
        inputs: [checkStock],
        states: [ready],
        initial: ready,
        clock,
        setup: (m) => {
          m.state(ready).on(checkStock, {
            handler: () => {
              actor.send(stockFound.create());
              return {};
            },
          });
        },
      });
      const actor: AnyActor<unknown> = Actor({
        inputs: [asked, stockFound],
        states: [browsing, checkingStock, offered, closed],
        initial: browsing,
        clock,
        setup: (m) => {
          m.state(browsing).on(asked, {
            to: [desk.asksIn],
            handler: () => {
              stock.send(checkStock.create());
              return { state: desk.asksIn };
            },
          });
          m.state(desk.hearsIn).on(stockFound, {
            to: [offered],
            handler: () => ({ state: offered }),
          });
        },
      });
      return { actor, stock };
    },
  });
}

/** The desk takes the answer in the state it moved to. */
export const answered = deskAndStock("answered", { asksIn: checkingStock, hearsIn: checkingStock });

/** The desk could take the answer when it was sent, but has moved on by the time it gets to it. */
export const answeredLate = deskAndStock("answeredLate", {
  asksIn: checkingStock,
  hearsIn: browsing,
});

/** The desk ends in a final state, where it takes nothing. */
export const answeredClosed = deskAndStock("answeredClosed", { asksIn: closed, hearsIn: browsing });
