/** A checkout whose wires rename an event, end in an "any state" handler, and leave one same-named event unwired. */
import { Actor, machine, event, state } from "@mantaq/core";
import type { AnyActor } from "@mantaq/core";
import { onOutput, withTimeout } from "@mantaq/sugar";

/** The shopper is looking at the cart. */
const browsing = state("browsing")();
/** The shopper clicked pay and the payment is running. */
const waitingForPayment = state("waitingForPayment")();
/** The payment went through. */
const paid = state("paid")().final();
/** The payment took too long and the checkout stopped. */
const gaveUp = state("gaveUp")().final();

/** The shopper clicked the pay button. */
const payClicked = event("PAY_CLICKED")();
/** The payment machine confirmed the charge. */
const paymentConfirmed = event("PAYMENT_CONFIRMED")();
/** The payment deadline passed with no confirmation. */
const waitedTooLong = event("WAITED_TOO_LONG")();
/** Checkout announces that payment started. */
const paymentStarted = event("PAYMENT_STARTED")();
/** Checkout announces that it stopped waiting. Nothing sends it on to payment. */
const paymentTimedOut = event("PAYMENT_TIMED_OUT")();
/** Checkout announces that the order is closed. */
const orderClosed = event("ORDER_CLOSED")();

/** Payment is told to start charging. */
const start = event("START")();
/** Payment charged the card. */
const cardCharged = event("CARD_CHARGED")();

/** Payment is idle. */
const ready = state("ready")();
/** Payment is charging the card. */
const charging = state("charging")();

export const renamedCheckout = machine("renamedCheckout", {
  create: ({
    clock,
  }): {
    actor: AnyActor<unknown>;
    payment: AnyActor<unknown>;
  } => {
    const payment = Actor({
      inputs: [start, cardCharged, paymentTimedOut, orderClosed],
      outputs: [paymentConfirmed],
      states: [ready, charging],
      initial: ready,
      clock,
      setup: (m) => {
        m.state(ready)
          /** Checkout asked for the charge, so payment starts charging the card. */
          .on(start, { to: [charging], handler: () => ({ state: charging }) });
        m.state(charging)
          /** The card was charged, so payment confirms and is idle again. */
          .on(cardCharged, {
            to: [ready],
            handler: () => ({ state: ready, emit: [paymentConfirmed.create()] }),
          })
          /** Payment timed out, so it drops the charge. */
          .on(paymentTimedOut, { to: [ready], handler: () => ({ state: ready }) });
        m.any()
          /** The order closed, so payment stays where it is. */
          .on(orderClosed, { handler: () => ({}) });
      },
    });
    const checkout = Actor({
      inputs: [payClicked, paymentConfirmed],
      internal: [waitedTooLong],
      outputs: [paymentStarted, paymentTimedOut, orderClosed],
      states: [browsing, waitingForPayment, paid, gaveUp],
      initial: browsing,
      clock,
      setup: (m) => {
        m.state(browsing)
          /** The shopper clicked pay, so checkout waits and announces the start. */
          .on(payClicked, {
            to: [waitingForPayment],
            handler: () => ({ state: waitingForPayment, emit: [paymentStarted.create()] }),
          });
        m.state(waitingForPayment)
          /** Waiting for payment starts a 30 second deadline. */
          .effect({
            name: "paymentDeadline",
            sends: [waitedTooLong],
            fn: (input) => withTimeout(30_000, { input, event: () => waitedTooLong.create() }),
          })
          /** Payment confirmed the charge, so the order is paid and closed. */
          .on(paymentConfirmed, {
            to: [paid],
            handler: () => ({ state: paid, emit: [orderClosed.create()] }),
          })
          /** The deadline passed, so checkout gives up and announces it. */
          .on(waitedTooLong, {
            to: [gaveUp],
            handler: () => ({ state: gaveUp, emit: [paymentTimedOut.create()] }),
          });
      },
    });
    onOutput(checkout, (out) => {
      if (paymentStarted.is(out)) payment.send(start.create());
      if (orderClosed.is(out)) payment.send(orderClosed.create());
    });
    onOutput(payment, (out) => {
      if (paymentConfirmed.is(out)) checkout.send(paymentConfirmed.create());
    });
    return { actor: checkout, payment };
  },
});
