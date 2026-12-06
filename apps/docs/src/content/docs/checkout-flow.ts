/**
 * One checkout, split across four machines, for the Mantaq docs. `startCheckout` sends each output to the next machine, so the docs draw one flow: 1 cart → 2 payment → 3 packing → 4 shipping, with a `declined` arrow back to the cart.
 */
import { Actor, event, machine, state } from "@mantaq/core";

/** The buyer fills the cart. */
const shopping = state("shopping")();
/** The cart waits for the card to be charged. */
const waitingForPayment = state("waitingForPayment")();
/** The payment waits for the cart. */
const waitingForCart = state("waitingForCart")();
/** The card is waiting to be charged. */
const awaitingCard = state("awaitingCard")();
/** The card was charged. */
const charged = state("charged")().final();
/** The shop is packing the parcel. */
const packing = state("packing")();
/** The parcel is packed. */
const packed = state("packed")().final();
/** The parcel is waiting for the packer. */
const waitingForParcel = state("waitingForParcel")();
/** The parcel is on its way. */
const shipped = state("shipped")().final();

/** The buyer checks out. */
const checkOut = event("checkOut")();
/** The cart is ready to pay. */
const checkedOut = event("checkedOut")();
/** The card provider took the money. */
const cardAccepted = event("cardAccepted")();
/** The card provider refused the card. */
const cardRefused = event("cardRefused")();
/** The payment went through. */
const paid = event("paid")();
/** The payment was refused, so the buyer goes back to the cart. */
const declined = event("declined")();
/** The parcel is packed and ready for the courier. */
const packedParcel = event("packed")();

export const cartMachine = machine("cart", {
  create: () =>
    Actor({
      inputs: [checkOut, declined],
      outputs: [checkedOut],
      states: [shopping, waitingForPayment],
      initial: shopping,
      setup: (m) => {
        m.state(shopping)
          /** The buyer checks out, so the cart hands over to payment. */
          .on(checkOut, {
            to: [waitingForPayment],
            handler: () => ({ state: waitingForPayment, emit: [checkedOut.create()] }),
          });
        m.state(waitingForPayment)
          /** The payment was declined, so the buyer can change the cart. */
          .on(declined, {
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
        m.state(waitingForCart)
          /** The cart is ready, so the card is asked for. */
          .on(checkedOut, {
            to: [awaitingCard],
            handler: () => ({ state: awaitingCard }),
          });
        m.state(awaitingCard)
          /** The card provider took the money. */
          .on(cardAccepted, {
            to: [charged],
            handler: () => ({ state: charged, emit: [paid.create()] }),
          })
          /** The card provider refused the card, so the cart gets it back. */
          .on(cardRefused, {
            to: [],
            handler: () => ({ emit: [declined.create()] }),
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
        m.state(packing)
          /** The payment went through, so the shop packs the parcel. */
          .on(paid, {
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
        m.state(waitingForParcel)
          /** The courier takes the packed parcel. */
          .on(packedParcel, {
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
      if (e.type === "paid") packingActor.send(paid.create());
    },
  });
  payment.on("output", {
    fn: (e) => {
      if (e.type === "declined") cart.send(declined.create());
    },
  });
  packingActor.on("output", {
    fn: (e) => {
      if (e.type === "packed") shippingActor.send(packedParcel.create());
    },
  });
  return { cart, payment, packing: packingActor, shipping: shippingActor };
}
