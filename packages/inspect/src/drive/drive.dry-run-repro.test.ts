import { Actor, VirtualClock, event, state } from "@mantaq/core";
import { createActorMap, withTimeout } from "@mantaq/sugar";
import { describe, expect, test } from "vite-plus/test";
import { createDriver } from "./drive.ts";
import type { FuzzTarget } from "../fuzz/run.ts";

describe("dryRun copy", () => {
  test("a real-mode driver's copy holds effect bodies: a dry run runs none", () => {
    const charged: string[] = [];
    const go = event("go")();
    const idle = state("idle")();
    const charging = state("charging")();
    const target: FuzzTarget = {
      id: "charge",
      create: () => {
        const clock = VirtualClock();
        const actor = Actor({
          inputs: [go],
          states: [idle, charging],
          initial: idle,
          clock,
          setup: (m) => {
            m.state(idle).on(go, { to: [charging], handler: () => ({ state: charging }) });
            m.state(charging)
              .on(go, { to: [], handler: () => ({}) })
              .effect({
                name: "charge",
                sends: [],
                fn: () => {
                  charged.push("card");
                },
              });
          },
        });
        return { actor, clock };
      },
    };
    const driver = createDriver(target, { effectMode: "real" });
    driver.step({ kind: "event", event: "go", payload: null });
    expect(charged).toEqual(["card"]);
    driver.dryRun?.([{ kind: "event", event: "go", payload: null }]);
    expect(charged).toEqual(["card"]);
  });
});

describe("dryRun drift", () => {
  const loaded = event("loaded")();
  const counted = event("counted")();
  const go = event("go")();
  const loading = state("loading")();
  const ready = state("ready")();
  const done = state("done")();
  const macrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  // First-state effects run for real even in held mode; an async one lands on the live actor
  // after it was built, and the copy is disposed before its own result arrives.
  const asyncFirst = (reply: "state" | "context"): FuzzTarget => ({
    id: `first-${reply}`,
    create: () => {
      const clock = VirtualClock();
      const actor = Actor({
        inputs: [go],
        internal: [loaded, counted],
        states: [loading, ready, done],
        initial: loading,
        clock,
        context: { n: 0 },
        setup: (m) => {
          m.state(loading)
            .effect({
              name: "load",
              sends: [loaded, counted],
              fn: async ({ emit }) => {
                await Promise.resolve();
                emit(reply === "state" ? loaded.create() : counted.create());
              },
            })
            .on(loaded, { to: [ready], handler: () => ({ state: ready }) })
            .on(counted, {
              to: [],
              handler: (_e, { context }) => {
                context.set({ n: context.get().n + 1 });
                return {};
              },
            })
            .on(go, { to: [done], handler: () => ({ state: done }) });
          m.state(ready).on(go, { to: [done], handler: () => ({ state: done }) });
        },
      });
      return { actor, clock };
    },
  });
  const goStep = { kind: "event", event: "go", payload: null } as const;

  test("a copy that did not reach the live state gives null", async () => {
    const driver = createDriver(asyncFirst("state"));
    await macrotask();
    expect(driver.step({ kind: "advance", ms: 0 }).state).toBe("ready");
    expect(driver.dryRun?.([goStep])).toEqual([null]);
  });

  test("a copy that did not reach the live context gives null", async () => {
    const driver = createDriver(asyncFirst("context"));
    await macrotask();
    expect(driver.step({ kind: "advance", ms: 0 }).context).toEqual({ n: 1 });
    expect(driver.dryRun?.([goStep])).toEqual([null]);
  });

  const expired = event("expired")();
  const added = event("added")();
  const start = event("start")();
  const wait = state("wait")();
  const busy = state("busy")();
  const finished = state("finished")();
  const idle = state("idle")();
  const counter = state("counter")<{ n: number }>();
  const addStep = { kind: "event", event: "added", payload: null } as const;
  const childGo = {
    kind: "event",
    event: "go",
    payload: null,
    actor: { map: "jobs", key: "j1" },
  } as const;
  const childStart = { ...childGo, event: "start" };
  // A map child, once started, waits on a one-second timer; it moves the child on or bumps its context.
  const jobsTarget = (timer: "moves" | "context"): FuzzTarget => ({
    id: `jobs-${timer}`,
    create: () => {
      const clock = VirtualClock();
      const jobs = createActorMap(() =>
        Actor({
          clock,
          inputs: [start, go],
          internal: [expired],
          states: [idle, wait, finished, busy],
          initial: idle,
          context: { n: 0 },
          setup: (m) => {
            m.state(idle).on(start, { to: [wait], handler: () => ({ state: wait }) });
            m.state(wait)
              .effect({
                name: "deadline",
                sends: [expired],
                fn: (input) => withTimeout(1000, { input, event: () => expired.create() }),
              })
              .on(expired, {
                to: timer === "moves" ? [finished] : [],
                handler:
                  timer === "moves"
                    ? () => ({ state: finished })
                    : (_e, { context }) => {
                        context.set({ n: context.get().n + 1 });
                        return {};
                      },
              })
              .on(go, { to: [busy], handler: () => ({ state: busy }) });
            m.state(finished).on(go, { to: [busy], handler: () => ({ state: busy }) });
          },
        }),
      );
      const root = Actor({
        clock,
        inputs: [added],
        states: [idle],
        initial: idle,
        setup: (m) => {
          m.state(idle).on(added, {
            handler: () => {
              jobs.ensure("j1");
              return {};
            },
          });
        },
      });
      return { actor: root, clock, made: { actor: root, jobs } };
    },
  });

  test("a map child a timer moved gives null", () => {
    const driver = createDriver(jobsTarget("moves"), { effectMode: "real" });
    driver.step(addStep);
    driver.step(childStart);
    driver.step({ kind: "advance", ms: 1000 });
    expect(driver.dryRun?.([childGo])).toEqual([null]);
  });

  test("a map child whose context a timer changed, with the same state name, gives null", () => {
    const driver = createDriver(jobsTarget("context"), { effectMode: "real" });
    driver.step(addStep);
    driver.step(childStart);
    driver.step({ kind: "advance", ms: 1000 });
    expect(driver.dryRun?.([childGo])).toEqual([null]);
  });

  test("with effects held, a random id in a map child's context does not hide the outcome", () => {
    const target: FuzzTarget = {
      id: "random-child",
      create: () => {
        const time = VirtualClock();
        const jobs = createActorMap(() =>
          Actor({
            clock: time,
            inputs: [go],
            states: [wait, busy],
            initial: wait,
            context: { id: crypto.randomUUID() },
            setup: (m) => {
              m.state(wait).on(go, { to: [busy], handler: () => ({ state: busy }) });
            },
          }),
        );
        const root = Actor({
          clock: time,
          inputs: [added],
          states: [idle],
          initial: idle,
          setup: (m) => {
            m.state(idle).on(added, {
              handler: () => {
                jobs.ensure("j1");
                return {};
              },
            });
          },
        });
        return { actor: root, clock: time, made: { actor: root, jobs } };
      },
    };
    const driver = createDriver(target);
    driver.step(addStep);
    expect(driver.dryRun?.([childGo])).toMatchObject([{ from: "jobs.wait", to: "jobs.busy" }]);
  });

  test("no timer fired: the dry run gives the live step's from, to and outcome", () => {
    for (const effectMode of ["held", "real"] as const) {
      const driver = createDriver(jobsTarget("moves"), { effectMode });
      driver.step(addStep);
      driver.step(childStart);
      const [dry] = driver.dryRun?.([childGo]) ?? [];
      const live = driver.step(childGo).last;
      expect(dry).toBeDefined();
      expect({ from: dry?.from, to: dry?.to, outcome: dry?.outcome }).toEqual({
        from: live?.from,
        to: live?.to,
        outcome: live?.outcome,
      });
    }
  });

  test("a region whose context a timer changed, with the same state name, gives null", () => {
    const target: FuzzTarget = {
      id: "region-context",
      create: () => {
        const clock = VirtualClock();
        const retries = Actor({
          clock,
          inputs: [start],
          internal: [expired],
          states: [idle, wait],
          initial: idle,
          context: { n: 0 },
          setup: (m) => {
            m.state(idle).on(start, { to: [wait], handler: () => ({ state: wait }) });
            m.state(wait)
              .effect({
                name: "deadline",
                sends: [expired],
                fn: (input) => withTimeout(1000, { input, event: () => expired.create() }),
              })
              .on(expired, {
                handler: (_event, { context }) => {
                  context.set({ n: context.get().n + 1 });
                  return {};
                },
              });
          },
        });
        const actor = Actor({
          clock,
          inputs: [go],
          states: [idle, busy],
          initial: idle,
          regions: { retries },
          setup: (m) => {
            m.state(idle).on(go, { to: [busy], handler: () => ({ state: busy }) });
          },
        });
        return { actor, clock };
      },
    };
    const driver = createDriver(target, { effectMode: "real" });
    driver.step({ kind: "event", event: "start", payload: null, actor: { region: "retries" } });
    expect(driver.dryRun?.([goStep])).toMatchObject([{ to: "busy" }]);
    driver.step({ kind: "advance", ms: 1000 });
    expect(driver.dryRun?.([goStep])).toEqual([null]);
  });

  test("a root state payload a timer changed, with the same state name, gives null", () => {
    const root = createDriver(
      {
        id: "root-payload",
        create: () => {
          const clock = VirtualClock();
          const actor = Actor({
            clock,
            inputs: [start, go],
            internal: [expired],
            states: [idle, counter, busy],
            initial: idle,
            setup: (m) => {
              m.state(idle).on(start, {
                to: [counter],
                handler: () => ({ state: counter.create({ n: 0 }) }),
              });
              m.state(counter)
                .effect({
                  name: "deadline",
                  sends: [expired],
                  fn: (input) => withTimeout(1000, { input, event: () => expired.create() }),
                })
                .on(expired, {
                  to: [counter],
                  handler: () => ({ state: counter.create({ n: 1 }) }),
                })
                .on(go, { to: [busy], handler: () => ({ state: busy }) });
            },
          });
          return { actor, clock };
        },
      },
      { effectMode: "real" },
    );
    root.step({ kind: "event", event: "start", payload: null });
    root.step({ kind: "advance", ms: 1000 });
    expect(root.dryRun?.([{ kind: "event", event: "go", payload: null }])).toEqual([null]);
  });
});

describe("dryRun region drift", () => {
  const dropped = event("dropped")();
  const go = event("go")();
  const online = state("online")();
  const offline = state("offline")();
  const idle = state("idle")();
  const done = state("done")();
  const macrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const target: FuzzTarget = {
    id: "region-first",
    create: () => {
      const clock = VirtualClock();
      const network = Actor({
        clock,
        inputs: [],
        internal: [dropped],
        states: [online, offline],
        initial: online,
        setup: (m) => {
          m.state(online)
            .effect({
              name: "watch",
              sends: [dropped],
              fn: async ({ emit }) => {
                await Promise.resolve();
                emit(dropped.create());
              },
            })
            .on(dropped, { to: [offline], handler: () => ({ state: offline }) });
        },
      });
      const actor = Actor({
        clock,
        inputs: [go],
        states: [idle, done],
        initial: idle,
        regions: { network },
        setup: (m) => {
          m.state(idle).on(go, { to: [done], handler: () => ({ state: done }) });
        },
      });
      return { actor, clock };
    },
  };

  test("a copy whose region did not reach the live region gives null", async () => {
    const driver = createDriver(target);
    await macrotask();
    expect(driver.step({ kind: "advance", ms: 0 }).regions).toEqual({
      network: "network.offline",
    });
    expect(driver.dryRun?.([{ kind: "event", event: "go", payload: null }])).toEqual([null]);
  });
});
