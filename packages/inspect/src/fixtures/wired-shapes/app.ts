import { depot, mail, orders, stock } from "./machines.ts";
import { postOffice } from "./renamed.ts";
import { VirtualClock } from "@mantaq/core";

const clock = VirtualClock();
const ordersActor = orders.create({ clock }).actor;
const stockActor = stock.create({ clock }).actor;
const depotActor = depot.create({ clock }).actor;
const mailActor = postOffice.create({ clock }).actor;

ordersActor.on("output", {
  fn() {
    mailActor.send(mail.create()); // method
  },
});

const fn = (): void => {
  mailActor.send(mail.create()); // shorthand
};
ordersActor.on("output", { fn });

ordersActor.on("output", {
  fn: (event) => {
    if (event.type === "paid" || event.type === "shipped") mailActor.send(mail.create()); // either
    if (event.type === "paid" || clock.now() > 0) mailActor.send(mail.create()); // either or late
    if (clock.now() > 0 && event.type === "refused") mailActor.send(mail.create()); // both
    if (!(event.type === "paid")) mailActor.send(mail.create()); // negated
  },
});

stockActor.on("output", {
  fn: (event) => {
    if (!(event.type === "counted")) mailActor.send(mail.create());
  },
});

depotActor.on("output", {
  fn: (event) => {
    if (event.type === "full") return;
    mailActor.send(mail.create());
  },
});
