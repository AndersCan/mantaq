import { Actor, event, state } from "./index.ts";
import type { InitialState, StateRef } from "./index.ts";
import { describe, expect, test } from "vite-plus/test";

const go = event("go")();
const idle = state("idle")();
const other = state("other")();
const loaded = state("loaded")<{ user: string }>();
const cached = state("cached")<{ user: string }>();
const failed = state("failed")<{ reason: string }>();
const maybe = state("maybe")<{ user: string } | undefined>();
const empty = state("empty")<void>();
const states = [idle, other, loaded, cached, failed, maybe, empty] as const;

function isLate(): boolean {
  return Date.now() > 0;
}

describe("a target state's payload is typed", () => {
  test("each target gets its own payload, in every form a handler can return", () => {
    const actor = Actor({
      inputs: [go],
      states,
      initial: idle,
      setup: (m) => {
        m.state(idle)
          .on(go, { to: [loaded], handler: () => ({ state: loaded, payload: { user: "a" } }) })
          .on(go, { to: [loaded], handler: () => loaded.create({ user: "a" }) })
          .on(go, { to: [loaded], handler: () => ({ state: loaded.create({ user: "a" }) }) })
          .on(go, {
            to: [idle, loaded],
            handler: () => (isLate() ? { state: idle } : { state: loaded, payload: { user: "a" } }),
          })
          .on(go, {
            to: [idle, loaded],
            handler: () => ({ state: isLate() ? idle : loaded.create({ user: "a" }) }),
          })
          .on(go, {
            to: [loaded, failed],
            handler: () =>
              isLate() ? loaded.create({ user: "a" }) : failed.create({ reason: "late" }),
          })
          .on(go, {
            to: [loaded, cached, failed],
            handler: () => ({ state: isLate() ? loaded : cached, payload: { user: "a" } }),
          })
          .on(go, {
            to: [loaded],
            handler: () => {
              if (isLate()) return;
              return { state: loaded, payload: { user: "a" } };
            },
          })
          .on(go, { to: [idle, other], handler: () => ({ state: isLate() ? idle : other }) })
          .on(go, { to: [maybe, empty], handler: () => ({ state: isLate() ? maybe : empty }) })
          .on(go, { handler: () => ({}) })
          .on(go, { handler: () => ({ emit: [] }) })
          .on(go, { to: [loaded], handler: () => ({ emit: [] }) })
          .on(go, { to: [idle, loaded], handler: () => ({ state: isLate() ? idle : undefined }) })
          .on(go, { to: [loaded], handler: () => {} });
        m.state(loaded).on(go, {
          to: [cached],
          handler: (_event, { state: current }) => cached.create(current.payload),
        });
        m.any().on(go, { to: [loaded], handler: () => loaded.create({ user: "any" }) });
      },
    });
    actor.send(go.create());
    expect(actor.snapshot().payload).toEqual({ user: "any" });
  });

  test("a wrong or a missing payload does not compile", () => {
    const actor = Actor({
      inputs: [go],
      states,
      initial: idle,
      setup: (m) => {
        // @ts-expect-error loaded needs its payload
        m.state(idle).on(go, { to: [loaded], handler: () => ({ state: loaded }) });
        m.state(idle).on(go, {
          to: [loaded],
          // @ts-expect-error the payload has another key
          handler: () => ({ state: loaded, payload: { usr: 1 } }),
        });
        m.state(idle).on(go, {
          to: [loaded],
          // @ts-expect-error the payload has another value type
          handler: () => ({ state: loaded, payload: { user: 1 } }),
        });
        m.state(idle).on(go, {
          to: [loaded],
          // @ts-expect-error the nested form is checked too
          handler: () => ({ state: { state: loaded, payload: "text" } }),
        });
        m.state(idle).on(go, {
          to: [loaded, failed],
          // @ts-expect-error this is the payload of failed
          handler: () => ({ state: loaded, payload: { reason: "late" } }),
        });
        m.state(idle).on(go, {
          to: [idle, loaded],
          // @ts-expect-error loaded needs its payload, also when idle does not
          handler: () => ({ state: isLate() ? idle : loaded }),
        });
        m.state(idle).on(go, {
          to: [idle, loaded],
          // @ts-expect-error one of the two branches has no payload for loaded
          handler: () => (isLate() ? { state: idle } : { state: loaded }),
        });
        m.state(idle).on(go, {
          to: [empty],
          // @ts-expect-error a state declared with void takes no payload
          handler: () => ({ state: empty, payload: { user: "a" } }),
        });
        // @ts-expect-error m.any() handlers are checked too
        m.any().on(go, { to: [loaded], handler: () => ({ state: loaded }) });
      },
    });
    expect(actor.state.name).toBe("idle");
  });

  test("a payload without a state does not compile, and naming the current state keeps it", () => {
    const actor = Actor({
      inputs: [go],
      states: [loaded],
      initial: loaded.create({ user: "a" }),
      setup: (m) => {
        m.state(loaded)
          // @ts-expect-error without a state the actor stays and the payload is lost
          .on(go, { to: [loaded], handler: () => ({ payload: { user: "lost" } }) })
          .on(go, {
            to: [loaded],
            // @ts-expect-error a state that may be undefined loses the payload too
            handler: () => ({ state: isLate() ? loaded : undefined, payload: { user: "lost" } }),
          })
          .on(go, { to: [loaded], handler: () => ({ state: loaded, payload: { user: "b" } }) });
      },
    });
    actor.send(go.create());
    expect(actor.snapshot().payload).toEqual({ user: "b" });
  });

  test("a helper that is generic in the payload compiles", () => {
    function build<P extends object>(target: StateRef<"target", P>, payload: P) {
      return Actor({
        inputs: [go],
        states: [idle, target],
        initial: idle,
        setup: (m) => {
          m.state(idle).on(go, { to: [target], handler: () => target.create(payload) });
        },
      });
    }
    const actor = build(state("target")<{ user: string }>(), { user: "a" });
    actor.send(go.create());
    expect(actor.snapshot().payload).toEqual({ user: "a" });
  });

  test("recover takes only a state that needs no payload", () => {
    const actor = Actor({ inputs: [go], states, initial: idle, setup: () => {} });
    actor.recover({ state: idle, context: {} });
    actor.recover({ state: maybe, context: {} });
    // @ts-expect-error recover sets no payload, and loaded needs one
    actor.recover({ state: loaded, context: {} });
    expect(actor.state.name).toBe("idle");
  });

  test("initial needs a payload only for a state that needs one", () => {
    const bare: InitialState<typeof idle | typeof maybe | typeof empty>[] = [idle, maybe, empty];
    const full: InitialState<typeof loaded> = { state: loaded, payload: { user: "a" } };
    // @ts-expect-error loaded needs its payload
    const missing: InitialState<typeof loaded> = loaded;
    expect([bare.length, full.payload.user, missing]).toEqual([3, "a", loaded]);
  });
});
