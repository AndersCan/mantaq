import {
  approve,
  checkOut,
  checkoutFlowMachine,
  decline,
  dispatch,
  pack,
} from "./checkout-flow.ts";
import { expect, test } from "vite-plus/test";

function start() {
  const { actor, cart, payment, packing, shipping } = checkoutFlowMachine.create();
  return { actor, cart, payment, packing, shipping };
}

test("the parent walks cart, payment, packing and shipping on the child outputs", () => {
  const { actor, cart, payment, packing, shipping } = start();
  const steps = [actor.snapshot().path[0]];
  cart.send(checkOut.create());
  steps.push(actor.snapshot().path[0]);
  payment.send(approve.create());
  steps.push(actor.snapshot().path[0]);
  packing.send(pack.create());
  steps.push(actor.snapshot().path[0]);
  shipping.send(dispatch.create());
  steps.push(actor.snapshot().path[0]);
  expect(steps).toEqual(["cart", "payment", "packing", "shipping", "shipping"]);
});

test("a child output emitted outside its step is dropped and the parent stays in cart", () => {
  const { actor, payment } = start();
  payment.send(approve.create());
  expect(actor.snapshot().path[0]).toBe("cart");
});

test("a declined card sends the parent back to cart", () => {
  const { actor, cart, payment } = start();
  cart.send(checkOut.create());
  payment.send(decline.create());
  expect(actor.snapshot().path[0]).toBe("cart");
});

test("after a decline the visitor checks out again and the parent reaches packing", () => {
  const { actor, cart, payment, packing } = start();
  const steps = [];
  cart.send(checkOut.create());
  payment.send(decline.create());
  steps.push(actor.snapshot().path[0]);
  cart.send(checkOut.create());
  steps.push(actor.snapshot().path[0]);
  payment.send(approve.create());
  steps.push(actor.snapshot().path[0]);
  packing.send(pack.create());
  steps.push(actor.snapshot().path[0]);
  expect(steps).toEqual(["cart", "payment", "packing", "shipping"]);
});
