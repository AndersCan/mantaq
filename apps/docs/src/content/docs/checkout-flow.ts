/**
 * One checkout as one flow: each step is a child machine in `regions`, and the parent moves on when a child emits its output.
 */
import { Actor, event, machine, state } from "@mantaq/core";

/** The step is open: the visitor fills the cart. */
const cartOpen = state("cartOpen")();
/** The cart is checked out. */
const cartDone = state("cartDone")();
/** The card is waiting for a charge. */
const paymentOpen = state("paymentOpen")();
/** The card was charged. */
const paymentPaid = state("paymentPaid")();
/** The card was declined. */
const paymentDeclined = state("paymentDeclined")();
/** The order is being packed. */
const packingOpen = state("packingOpen")();
/** The order is packed. */
const packingDone = state("packingDone")();
/** The parcel is on its way. */
const shippingOpen = state("shippingOpen")();
/** The parcel was handed over. */
const shippingDone = state("shippingDone")().final();

/** The visitor checks out the cart. */
export const checkOut = event("checkOut")();
/** The card was charged. */
export const approve = event("approve")();
/** The card was declined. */
export const decline = event("decline")();
/** The order was packed. */
export const pack = event("pack")();
/** The parcel was handed over. */
export const dispatch = event("dispatch")();

/** Output of the cart step: the cart is checked out. */
const checkedOut = event("checkedOut")();
/** Output of the payment step: the card was charged. */
const paid = event("paid")();
/** Output of the payment step: the card was declined. */
const declined = event("declined")();
/** Output of the packing step: the order is packed. */
const packed = event("packed")();

/** The visitor fills the cart. */
const cart = state("cart")();
/** The visitor pays. */
const payment = state("payment")();
/** The order is packed. */
const packing = state("packing")();
/** The parcel is on its way. */
const shipping = state("shipping")();

export const checkoutFlowMachine = machine("checkout-flow", {
  create: () => {
    const cartStep = Actor({
      inputs: [checkOut],
      outputs: [checkedOut],
      states: [cartOpen, cartDone],
      initial: cartOpen,
      setup: (m) => {
        m.state(cartOpen).on(checkOut, { to: [cartDone], handler: () => ({ state: cartDone }) });
        m.state(cartDone)
          .on(checkOut, { to: [cartDone], handler: () => ({ state: cartDone }) })
          .effect({
            name: "reportCheckedOut",
            fn: ({ emit }) => emit(checkedOut.create()),
          });
      },
    });
    const paymentStep = Actor({
      inputs: [approve, decline],
      outputs: [paid, declined],
      states: [paymentOpen, paymentPaid, paymentDeclined],
      initial: paymentOpen,
      setup: (m) => {
        m.state(paymentOpen)
          .on(approve, { to: [paymentPaid], handler: () => ({ state: paymentPaid }) })
          .on(decline, { to: [paymentDeclined], handler: () => ({ state: paymentDeclined }) });
        m.state(paymentPaid).effect({
          name: "reportPaid",
          fn: ({ emit }) => emit(paid.create()),
        });
        m.state(paymentDeclined)
          .on(approve, { to: [paymentPaid], handler: () => ({ state: paymentPaid }) })
          .on(decline, { to: [paymentDeclined], handler: () => ({ state: paymentDeclined }) })
          .effect({
            name: "reportDeclined",
            fn: ({ emit }) => emit(declined.create()),
          });
      },
    });
    const packingStep = Actor({
      inputs: [pack],
      outputs: [packed],
      states: [packingOpen, packingDone],
      initial: packingOpen,
      setup: (m) => {
        m.state(packingOpen).on(pack, {
          to: [packingDone],
          handler: () => ({ state: packingDone }),
        });
        m.state(packingDone).effect({
          name: "reportPacked",
          fn: ({ emit }) => emit(packed.create()),
        });
      },
    });
    const shippingStep = Actor({
      inputs: [dispatch],
      states: [shippingOpen, shippingDone],
      initial: shippingOpen,
      setup: (m) => {
        m.state(shippingOpen).on(dispatch, {
          to: [shippingDone],
          handler: () => ({ state: shippingDone }),
        });
      },
    });

    const actor = Actor({
      inputs: [checkedOut, paid, declined, packed],
      states: [cart, payment, packing, shipping],
      initial: cart,
      regions: {
        cart: cartStep,
        payment: paymentStep,
        packing: packingStep,
        shipping: shippingStep,
      },
      setup: (m) => {
        m.state(cart).on(checkedOut, { to: [payment], handler: () => ({ state: payment }) });
        m.state(payment)
          .on(paid, { to: [packing], handler: () => ({ state: packing }) })
          .on(declined, { to: [cart], handler: () => ({ state: cart }) });
        m.state(packing).on(packed, { to: [shipping], handler: () => ({ state: shipping }) });
      },
    });
    return {
      actor,
      cart: cartStep,
      payment: paymentStep,
      packing: packingStep,
      shipping: shippingStep,
    };
  },
});
