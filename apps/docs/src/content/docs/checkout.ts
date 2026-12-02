/**
 * Shared checkout example for the Mantaq docs.
 *
 * This module is the single source of truth for the running checkout machine
 * used across the narrative docs (apps/docs). It mirrors the canonical example
 * in `packages/examples/checkout.test.ts` (which `scripts/docs-check.mjs` Gate C
 * typechecks and Gate A uses as the ID registry). Import the pieces you need
 * instead of re-declaring the machine inline, so the example stays in one place.
 *
 * Story: a multi-step checkout form.
 *
 *   basicInfo -> shippingAddress -> payment -> submitting -> success (final)
 *                                      ^ (back) v                  v (back)
 *                                                               error
 */
import { Actor, machine, state, event } from "@mantaq/core";
import type { Clock } from "@mantaq/core";
import { withTimeout, withPromise } from "@mantaq/sugar";

export type BasicInfo = {
  /** @example ana@example.com */
  email: string;
  /** @example Ana Lima */
  name: string;
};

export type ShippingAddress = {
  /** @example 1 Main Street */
  street: string;
  /** @example Lisbon */
  city: string;
  /** @example 1000-001 */
  zip: string;
};

export type PaymentInfo = {
  /** @example 4242 4242 4242 4242 */
  cardNumber: string;
};

export type CheckoutContext = {
  basicInfo?: BasicInfo;
  shippingAddress?: ShippingAddress;
  paymentInfo?: PaymentInfo;
  orderId?: string;
};

/** The visitor enters their name and email. */
export const basicInfo = state("basicInfo")();
/** The visitor enters where to ship the order. */
export const shippingAddress = state("shippingAddress")();
/** The visitor enters their card details. */
export const payment = state("payment")();
/** The card is being charged; the visitor waits. */
export const submitting = state("submitting")();
/** The order went through. */
export const success = state("success")().final();
/** The payment failed and the visitor sees why. */
export const error = state("error")();

/** The visitor sent their name and email. */
export const submitBasicInfo = event("submitBasicInfo")<BasicInfo>();
/** The visitor sent their shipping address. */
export const submitShipping = event("submitShipping")<ShippingAddress>();
/** The visitor sent their card details. */
export const submitPayment = event("submitPayment")<PaymentInfo>();
/** The visitor went back a step. */
export const back = event("back")();
/** The card was charged. */
export const paymentOk = event("paymentOk")<{
  /** @example ord_4242 */
  orderId: string;
}>();
/** The card was declined. */
export const paymentFail = event("paymentFail")<{
  /** @example Card declined */
  reason: string;
}>();
/** The card charge took too long. */
export const paymentTimeout = event("paymentTimeout")();

export function chargeCard(cardNumber: string): Promise<string> {
  // your payment provider. resolves with an order id.
  return Promise.resolve(`ord_${cardNumber.slice(-4)}`);
}

export const checkoutMachine = machine("checkout", {
  create: ({
    clock,
    chargeCard: chargeCardImpl = chargeCard,
  }: {
    clock: Clock;
    chargeCard?: typeof chargeCard;
  }) => {
    const initialContext: CheckoutContext = {};
    const actor = Actor({
      inputs: [submitBasicInfo, submitShipping, submitPayment, back],
      internal: [paymentOk, paymentFail, paymentTimeout],
      states: [basicInfo, shippingAddress, payment, submitting, success, error],
      initial: basicInfo,
      clock,
      context: initialContext,
      setup: (m) => {
        m.state(submitting)
          /** Charges the card; the answer comes back as paymentOk, paymentFail or paymentTimeout. */
          .effect({
            name: "chargeCard",
            sends: [paymentOk, paymentFail, paymentTimeout],
            fn: (input) => {
              const snapshot = input.context.get();
              if (!snapshot.paymentInfo) {
                return;
              }
              withTimeout(800, { input: input, event: () => paymentTimeout.create() });
              return withPromise({
                promise: chargeCardImpl(snapshot.paymentInfo.cardNumber),
                signal: input.signal,
                emit: input.emit,
                events: {
                  success: (orderId) => paymentOk.create({ orderId }),
                  error: (reason) => paymentFail.create({ reason: String(reason) }),
                },
              });
            },
          })
          /** The order id is saved, and the order is done. */
          .on(paymentOk, {
            to: [success],
            handler: (received, { context }) => {
              const current = context.get();
              current.orderId = received.payload.orderId;
              context.set(current);
              return { state: success };
            },
          })
          /** The card was declined, so the visitor sees why. */
          .on(paymentFail, { to: [error], handler: () => ({ state: error }) })
          /** The charge took too long, so the visitor sees an error. */
          .on(paymentTimeout, {
            to: [error],
            handler: () => ({ state: error }),
          });
        m.state(payment)
          /** The visitor went back from payment, so the card details are cleared. */
          .on(back, {
            to: [shippingAddress],
            handler: (_event, { context }) => {
              const current = context.get();
              current.paymentInfo = undefined;
              context.set(current);
              return { state: shippingAddress };
            },
          })
          /** The card details are saved, and the charge starts. */
          .on(submitPayment, {
            to: [submitting],
            handler: (received, { context }) => {
              const current = context.get();
              current.paymentInfo = received.payload;
              context.set(current);
              return { state: submitting };
            },
          });
        m.state(shippingAddress)
          /** The visitor went back from shipping, so the address is cleared. */
          .on(back, {
            to: [basicInfo],
            handler: (_event, { context }) => {
              const current = context.get();
              current.shippingAddress = undefined;
              context.set(current);
              return { state: basicInfo };
            },
          })
          /** The address is saved, and the card form opens. */
          .on(submitShipping, {
            to: [payment],
            handler: (event, { context }) => {
              const current = context.get();
              current.shippingAddress = event.payload;
              context.set(current);
              return { state: payment };
            },
          });
        m.state(error)
          /** The visitor went back from the error to try another card. */
          .on(back, { to: [payment], handler: () => ({ state: payment }) });
        m.state(basicInfo)
          /** The name and email are saved, and the shipping form opens. */
          .on(submitBasicInfo, {
            to: [shippingAddress],
            handler: (event, { context }) => {
              const current = context.get();
              current.basicInfo = event.payload;
              context.set(current);
              return { state: shippingAddress };
            },
          });
      },
    });
    return { actor };
  },
});

export const checkout = checkoutMachine.create().actor;
