import { expect, test } from "vite-plus/test";
import { startCheckout } from "./checkout-flow";

test("a checkout moves from cart to payment, packing and shipping", () => {
  const { cart, payment, packing, shipping } = startCheckout();
  const seen: string[] = [];
  cart.on("change", { fn: (snap) => seen.push(`cart:${snap.path[0]}`) });
  payment.on("change", { fn: (snap) => seen.push(`payment:${snap.path[0]}`) });
  packing.on("change", { fn: (snap) => seen.push(`packing:${snap.path[0]}`) });
  shipping.on("change", { fn: (snap) => seen.push(`shipping:${snap.path[0]}`) });
  cart.send({ type: "checkOut" });
  payment.send({ type: "cardAccepted" });
  expect(seen).toEqual([
    "cart:shopping",
    "payment:waitingForCart",
    "packing:packing",
    "shipping:waitingForParcel",
    "payment:awaitingCard",
    "cart:waitingForPayment",
    "shipping:shipped",
    "packing:packed",
    "payment:charged",
  ]);
});

test("a refused card sends the buyer back to a cart they can change", () => {
  const { cart, payment } = startCheckout();
  const seen: string[] = [];
  cart.on("change", { fn: (snap) => seen.push(snap.path[0] ?? "") });
  cart.send({ type: "checkOut" });
  payment.send({ type: "cardRefused" });
  expect(seen).toEqual(["shopping", "waitingForPayment", "shopping"]);
});
