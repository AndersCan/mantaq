/**
 * Machines whose later builds differ from the first, so a replay of a test's
 * walk cannot repeat it: `unsteadyEnd` ends elsewhere on every later build,
 * `unsteadyBuild` throws on it.
 */
import { Actor, event, machine, state } from "@mantaq/core";
import type { Clock } from "@mantaq/core";

const idle = state("idle")();
const first = state("first")();
const second = state("second")();
const goEvent = event("go")();

let endBuilds = 0;
let throwBuilds = 0;

interface WalkerOptions {
  clock: Clock;
  target: () => typeof first | typeof second;
}

function walker(options: WalkerOptions) {
  const { clock, target } = options;
  return Actor({
    inputs: [goEvent],
    states: [idle, first, second],
    initial: idle,
    clock,
    setup: (m) => {
      m.state(idle).on(goEvent, { to: [first, second], handler: () => ({ state: target() }) });
    },
  });
}

export const unsteadyEnd = machine("unsteadyEnd", {
  create: ({ clock }) => {
    endBuilds += 1;
    const build = endBuilds;
    return { actor: walker({ clock, target: () => (build === 1 ? first : second) }) };
  },
});

export const unsteadyBuild = machine("unsteadyBuild", {
  create: ({ clock }) => {
    throwBuilds += 1;
    // A factory that fails after the first build, as one reading a file that is gone would.
    if (throwBuilds > 1) JSON.parse("{");
    return { actor: walker({ clock, target: () => first }) };
  },
});
