/**
 * One checkout split across four machines. `startCheckout` sends each output to the next machine, so a page with all four draws one flow: 1 cart → 2 payment → 3 packing → 4 shipping, with `declined` back to the cart.
 */
import { Actor, event, machine, state } from "@mantaq/core";

const shopping = state("shopping")();
const waitingForPayment = state("waitingForPayment")();
const waitingForCart = state("waitingForCart")();
const awaitingCard = state("awaitingCard")();
const charged = state("charged")().final();
const packing = state("packing")();
const packed = state("packed")().final();
const waitingForParcel = state("waitingForParcel")();
const shipped = state("shipped")().final();

const checkOut = event("checkOut")();
export const checkedOut = event("checkedOut")();
const cardAccepted = event("cardAccepted")();
const cardRefused = event("cardRefused")();
const paid = event("paid")();
const declined = event("declined")();
const packedParcel = event("packed")();

export const cartMachine = machine("cart", {
  create: () =>
    Actor({
      inputs: [checkOut, declined],
      outputs: [checkedOut],
      states: [shopping, waitingForPayment],
      initial: shopping,
      setup: (m) => {
        m.state(shopping).on(checkOut, {
          to: [waitingForPayment],
          handler: () => ({ state: waitingForPayment, emit: [checkedOut.create()] }),
        });
        m.state(waitingForPayment).on(declined, {
          to: [shopping],
          handler: () => ({ state: shopping }),
        });
      },
    }),
});

export const paymentMachine = machine("payment", {
  create: () =>
    Actor({
      inputs: [checkedOut, cardAccepted, cardRefused],
      outputs: [paid, declined],
      states: [waitingForCart, awaitingCard, charged],
      initial: waitingForCart,
      setup: (m) => {
        m.state(waitingForCart).on(checkedOut, {
          to: [awaitingCard],
          handler: () => ({ state: awaitingCard }),
        });
        m.state(awaitingCard)
          .on(cardAccepted, {
            to: [charged],
            handler: () => ({ state: charged, emit: [paid.create()] }),
          })
          .on(cardRefused, {
            to: [waitingForCart],
            handler: () => ({ state: waitingForCart, emit: [declined.create()] }),
          });
      },
    }),
});

export const packingMachine = machine("packing", {
  create: () =>
    Actor({
      inputs: [paid],
      outputs: [packedParcel],
      states: [packing, packed],
      initial: packing,
      setup: (m) => {
        m.state(packing).on(paid, {
          to: [packed],
          handler: () => ({ state: packed, emit: [packedParcel.create()] }),
        });
      },
    }),
});

export const shippingMachine = machine("shipping", {
  create: () =>
    Actor({
      inputs: [packedParcel],
      states: [waitingForParcel, shipped],
      initial: waitingForParcel,
      setup: (m) => {
        m.state(waitingForParcel).on(packedParcel, {
          to: [shipped],
          handler: () => ({ state: shipped }),
        });
      },
    }),
});

/** Sends each machine's output to the next machine and returns the four actors. */
export function startCheckout() {
  const cart = cartMachine.create();
  const payment = paymentMachine.create();
  const packingActor = packingMachine.create();
  const shippingActor = shippingMachine.create();
  cart.on("output", {
    fn: (e) => {
      if (e.type === "checkedOut") payment.send(checkedOut.create());
    },
  });
  payment.on("output", {
    fn: (e) => {
      switch (e.type) {
        case "paid":
          packingActor.send(paid.create());
          break;
        case "declined":
          cart.send(declined.create());
          break;
        default:
          break;
      }
    },
  });
  packingActor.on("output", {
    fn: (e) => {
      if (e.type === "packed") shippingActor.send(packedParcel.create());
    },
  });
  return { cart, payment, packing: packingActor, shipping: shippingActor };
}
