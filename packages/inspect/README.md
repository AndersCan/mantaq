# @mantaq/inspect

Turns your Mantaq machine into a picture you can walk: add the Vite plugin, no other config.

It finds every exported `machine("<id>", { create })` from the file's types. It reads handler explanations and sample payloads from the source, fuzzes each machine on a virtual clock it hands to `create`, and shows them in a live page on your Vite dev server. The viewer is [`@mantaq/viz`](../viz/README.md).

## Install

```sh
npm install -D @mantaq/inspect vite
```

`vite` is a peer dependency; `vitest` (for `@mantaq/inspect/record`) and `astro` are optional peers.

## Ways in

**Gate in tests**: see the docs page "Design gate in vitest" for `expectNoDesignErrors`, `expectReached` and `expectAllStatesReached`.

**Vite plugin**: a live page on your dev server that redraws, keeping your walk, when you save.

```ts
// vite.config.ts
import { defineConfig } from "vite";
import { mantaqViz } from "@mantaq/inspect/vite";

export default defineConfig({
  plugins: [mantaqViz({ machines: "src/**/*.machine.ts" })],
});
```

Start the dev server (`npx vite`, or your `npm run dev` script) and open `http://localhost:5173/__mantaq/`. `?machine=<id>` selects one machine; the id is the string in `machine("<id>", …)`.

The live page runs the real actor, built by `create({ clock })` on a virtual clock the page owns. A machine whose actor runs on another clock shows the diagram and Details, with no Send.

Effects do not run on the live page: the driver holds them and the Step tab names each one that waits and the arrows that answer it. The initial state's effects are the exception (core runs them while the actor is built). `createDriver(target, { effectMode: "real" })` from `@mantaq/inspect/drive` runs them.

`vite build` with the plugin also writes the page as a static site: `index.html` and `viz.json` under `base` (set `base: "/"` to put them at the output root), and the page's script in Vite's assets folder. Machines load through your Vite config, and the fuzz runs at build time.

Options: `base` (default `/__mantaq/`), `fuzz` (`false`, or `{ seed, iterations, timeLimitMs }`).

- `timeLimitMs`: wall-time budget per machine. Fuzzing stops at the first of: every state and edge covered, `iterations` (no cap if only `timeLimitMs` is set), or the time limit. Runs stay seeded (same seed, same sequence); only how many ran depends on machine speed.
- Dev default: `{ timeLimitMs: 2000 }`. A small machine stops at full coverage in milliseconds, so a save redraws fast; one fuzz cannot cover costs at most 2 s.
- `vite build` default: 2000 iterations, no time limit, so `viz.json` is reproducible.
- A state or edge fuzz never reached is a warning in the `[mantaq-viz]` log, with the iterations run and why it stopped. Raise `timeLimitMs` / `iterations`, or add a named run.

**Astro**: publish a site where each page is prose plus the diagram. Add the integration, list the machine files, and put `<Machine>` on a page (add `runEffects` to run that diagram's effects).

```js
// astro.config.mjs
import { defineConfig } from "astro/config";
import { mantaqViz } from "@mantaq/inspect/astro";

export default defineConfig({
  integrations: [mantaqViz({ machines: ["src/machines/checkout.ts"] })],
});
```

```astro
---
import Machine from "@mantaq/inspect/astro/Machine.astro";
---
<Machine src="src/machines/checkout.ts" />
```

`astro build` writes, per `<Machine>`, the diagram with the live panel. `?machine=<id>&step=` walks work as on the Vite page. `?machine=<id>&run=<name>` opens a recorded run by name; use it for links in docs and issues. Repeat `machine=` (`?machine=a&machine=b&run=<name>`) to open the run of that name in each named machine's viewer on the page, for example both people's sides of one story; viewers holding none of them are left alone.

- **Two lists.** A file is named twice: in `machines` (paths, not globs; relative to the Astro root or absolute) and in the page's `src`. The browser script is built before pages render, so it cannot learn the list from the pages.
- **What fails the build.** An empty `machines`, a missing file, a file that cannot load, two files exporting the same machine id, a `src` that is not in `machines`, a `run` that names no recorded run, and a file with no exported `machine(...)`. Design findings do not fail the build by default and the page does not show them; the design gate in your tests reports them. Pass `failOnFindings: true` and `astro build` fails on any design finding, a machine that could not be fuzzed, an expectation that is not checked, or a recorded run that does not replay, listing each with the events that lead there; `astro dev` is unchanged.
- **Options.** `fuzz`: `false` for structure only, or `{ seed, iterations, timeLimitMs }` (see the Vite options). Default: seeded, up to 2000 iterations (stops early at full coverage), no time limit, so builds are reproducible.
- **Running effects.** By default the live panel holds each effect and names the arrows that answer it. `runEffects` runs that diagram's effects in the reader's browser; timers still wait for the time buttons. Use it for machines whose effects only use the clock.
- Needs `astro` `^7` (optional peer). The live panel builds each machine with `create({ clock })`, as the Vite page does; a machine whose actor runs on another clock shows the diagram and Details, with no Send.

**Overview of all machines.** `<Machines pages={...} />` draws every machine given to `mantaqViz` as a box. An arrow goes from A to B labelled `e` when `e` is in A's declared `outputs` and B handles `e` as an input. It is also drawn when app code that listens to A (`onOutput(a, ...)`, `a.on("output" | "change", ...)`) can send an event to B, labelled `trigger → event` and listed under the diagram with the line that sends. Calls are followed two levels deep. Test files are skipped. A machine is drawn dashed, and listed under the diagram, when no app code uses its `machine(...)` export as a value. App code is the files of the machine's tsconfig except test files.

```astro
---
import Machines from "@mantaq/inspect/astro/Machines.astro";
---
<Machines pages={{ "": ["src/machines/cart.ts"], checkout: ["src/machines/checkout.ts"] }} />
```

`pages` maps a page path under the site base (`""` is the home page) to the machine files shown on it, as given to `machines`. Clicking a box opens that page with `?machine=<id>` selected. The build fails when a listed file is not in `machines` or a machine's file is on no page. It is plain SVG; no script runs.

**Library**: one call per machine.

```ts
import { inspect, vizDocument } from "@mantaq/inspect";
import { serializeViz } from "@mantaq/viz";
import { Actor, event, machine as defineMachine, state } from "@mantaq/core";

const browsing = state("browsing")();
const addItem = event("addItem")<{ sku: string }>();

const cart = defineMachine("cart", {
  create: ({ clock }) => ({
    actor: Actor({
      clock,
      inputs: [addItem],
      states: [browsing],
      initial: browsing,
      setup: (m) => {
        m.state(browsing).on(addItem, { handler: () => ({}) });
      },
    }),
  }),
});

const { machine, warnings } = inspect({
  machine: cart, // inspect builds a fresh actor on its own virtual clock every call
  source: { file: "/abs/src/cart.ts", root: "/abs" }, // optional: explanations + payloads from types
  tests: [
    { name: "add an item", steps: [{ kind: "event", event: "addItem", payload: { sku: "A1" } }] },
  ], // optional: named runs for "example tests" coverage
});
const json = serializeViz(vizDocument([machine]));
```

`inspectFile(file)` / `inspectModule(file, { load })` do the discovery the Vite plugin does, and read recorded runs from `__runs__/*.json` next to the machine file (`{ [machineId]: { name, end, steps }[] }`). A run is replayed on a fresh actor; internal events the replay already produces are dropped (a page that holds effects keeps the ones only a running effect sends, a timer's event for example), and a run that replays to a different state than `end` is dropped with a warning. The building blocks (`toVizMachine`, `annotateMachine`, `fuzz`, `fuzzedMachine`, `withTestCoverage`, `guidance`) stay exported for custom pipelines.

`machineBrief(machine)` turns the `machine` that `inspect(...)` returns into a Markdown brief of its states, the events each takes and under which condition, entry effects and ignored events, for whoever builds the feature.

## Write viz.json without Vite

```sh
npx mantaq-viz src/pr-tracker.ts > viz.json
```

`mantaq-viz <files...>` writes one viz document of every machine the files export: the same text `vite build` with `mantaqViz` writes to `viz.json`. The files load with plain `import()`. Only the document goes to standard output; what the machine files print goes to standard error. Exit codes: 0 written, 1 a file is missing, fails to load or exports no machine (nothing is written), 2 usage (no file, or any flag). Draw the document with `pageHtml` and `@mantaq/viz/page.js`, or watch the running machines with [`watch()`](../viz/README.md#watch-a-running-app).

## Screen preview

Next to a machine file, add `<machine file>.preview.ts` (`door.ts` -> `door.preview.ts`). Its default export draws the app's own screen for a state; the live page then opens on a **Screen** tab showing it in a phone-width frame. Dev server only. `state` is `{ name, payload, context }` as the walk produced them; the frame takes no input.

```ts
// door.preview.ts
import { html, render } from "lit-html";

export default function preview(element: HTMLElement, state: { name: string }) {
  render(html`<p>The door is ${state.name}</p>`, element);
}
```

The function can use any framework; mantaq imports nothing from your app but this file. A throw leaves the frame blank, with the error in the frame's devtools console.

## Check the built site

```sh
npm i -D playwright && npx playwright install chromium
astro build && mantaq-check-site dist --base /docs
```

`mantaq-check-site <dir> [--base <path>] [--overview <path>] [--links <file> ... --site <url>]` serves the built Astro site, opens every page that holds a machine in headless Chromium and prints one line per problem, naming the page and the machine:

- a machine draws no diagram;
- a live machine handles none of the events it offers;
- an overview box (`<Machines>`) links to a page that was not built, or to a page that shows no viewer for that machine (the overview is what makes "this page shows its machine" checkable);
- with `--overview <path>` (the page's path under `--base`, like `flows/`), that page is not built or shows no `<Machines>` overview;
- a page throws or logs an error in the browser.
- with `--links <file>` (repeatable) and `--site <url>` (the address the site is published at), a markdown link `[text](url)` in the file that points under `--site` and carries `run=` opens no walk: its page is not built, no viewer there holds the machine, or the viewer says "No run named ...". One line per link: `<file>:<line>: walk link "<text>": <reason>`.

`--base` is the Astro `base` (default `/`). Exit codes: 0 ok, 1 problems found, 2 could not run (usage, no `playwright`, no Chromium). `playwright` is an optional peer dependency; set `CHROMIUM_PATH` to use a Chromium you already have.

## What it needs from your file

Three rules. The compiler enforces the second and third.

1. **Export each machine as `machine("<id>", { create })`** from `@mantaq/core`. The id is its name on the page and in `?machine=`. Nothing is called to find it: inspect reads the types. A plain function that returns an actor, a bare actor and an id that is not a string literal are not machines, so they are not drawn.
2. **Every option of `create` except `clock` has a default.** Tools build the machine with `create({ clock })` alone, so a port without a default is a compile error. See [Machines in an application](https://anderscan.github.io/mantaq/guides/machines-in-an-app/).
3. **A machine with timers passes the `clock` it gets to `Actor`.** The page warns when an actor runs on another clock, because it could not move that clock's time.

Optional: **expectations.** Export `{ machine: "<id>", states: { … } }` (type `Expectations<typeof checkout>`) with `neverSee` and `mustSee` contexts per state, under any export name. Fuzzing reports a never-see that was reached, and a must-see that no run reached. See [Design gate](https://anderscan.github.io/mantaq/guides/design-gate/).

## How each tool works

**Structure** (`toViz`, Phase 1): states come from the actor's `states`, edges from each registration's `to` (`actor.options.targets`): one edge per declared target, a `stay` edge when `to` is absent. `m.any().on` registrations draw from one `*` source per machine or region, never once per state. Coverage of a `*` edge counts every covered state; a state's own handler for the same event is not told apart. Nothing runs to find them. `@mantaq/traversal` still calls each handler with payload `{}` and each sample context, but only to label edges with the contexts that reach them and what they emit.

**Fuzzer** (`fuzz`, Phase 3): a fresh actor and `VirtualClock` per run, so it is synchronous and deterministic. Mutations: insert, delete, swap, payload leaf tweak, time advance, and **loop**. Loop repeats, 2–13 times or a compared literal's count, a step that changed the actor's context, together with the cycle that leads back to the state it ended in (`submit, rejected` when the rejection returns to the form), so counter guards like `if (attempts > 10)` become reachable. A step that changes nothing is never looped. A run is kept when it reaches a new feature (`state:x`, `edge:a>e>b`, `stay:a>e`, `error:a>e`), then shrunk to 1-minimal. Internal events are injected only when the current state handles them, as a live effect would (core rejects the rest). Payloads come from the per-machine samples and are mutated leaf by leaf, keeping each leaf's JSON type and never dropping keys. So a handler that throws is a real finding, not a type violation the compiler would reject.

**Payloads** (`analyzeModule`): the TypeScript checker reads each handled event's payload type (`event("x")<{ ... }>()`) and builds samples: `"sample"` for strings, `1` for numbers, every member of a literal union (varied one field at a time), one element per array. The fuzzer mutates from there. Samples you pass replace them per event.

**AST** (`annotateMachine`, Phase 4): one `ts.Program` per source file with the project tsconfig. It finds `m.state(s).on(event, { handler })` / `m.any().on(event, { handler })` and resolves names from the literal types of `state.name` / `event.type`. It walks inline handlers: if/else, early returns, ternaries, and a ternary inside `state:`. For a state with its own `on`, the AST explains that handler; at runtime `m.any().on` also runs after it and moves only if the state's handler stayed.

**Guidance** (`guidance`, Phase 5): literal seeding plus a branch-distance guide built from AST comparisons on payload and context. It helps when handlers compare payload fields against literals far from the samples, or count in context toward a threshold. See [`docs/atlas/phase5-comparison.md`](https://github.com/AndersCan/mantaq/blob/main/docs/atlas/phase5-comparison.md).

## Record runs from your tests

In a vitest file, wrap the machine once and your tests become runs:

```ts
import { recordRuns } from "@mantaq/inspect/record";
import { Actor, machine, state } from "@mantaq/core";

const waiting = state("waiting")();

const inviteLink = machine("inviteLink", {
  create: ({ clock }) => ({
    actor: Actor({ clock, inputs: [], states: [waiting], initial: waiting, setup: () => {} }),
  }),
});

const make = recordRuns(inviteLink);
```

Every passing test that builds an actor with `make.create(…)` writes its events and clock moves to `__runs__/<test file>.json` next to the test, keyed by machine id. `inspectModule` and the Vite plugin read those files, so each test counts as an example run. Run the whole test file to refresh it. With `CI` set, a run that differs from the committed file fails the test, like a stale snapshot. `make.create` may be called in the test or in `beforeEach`; a retried test is recorded once. Runs with a payload that does not survive JSON (functions, `bigint`, `Map`, class instances) are skipped with a warning. A run that its board page, which never runs effect bodies, plays to another state than the test ended in fails the test and is not recorded; the message names that state. Two test files whose names differ only in the extension (`cart.test.ts` and `cart.test.tsx`) cannot both record: they share one `__runs__` file, so recording fails and asks you to rename one. A compiled `.js` beside its `.ts` or `.jsx` is fine while both record the same runs in one vitest run; runs from separate vitest runs are not compared. Give the tests of one machine names of their own across files: a link opens the first run of a name, and `inspect` warns about the other. `vitest` is an optional peer dependency.

## What it cannot show

- **Guards** are not evaluated. A declared edge says "the handler may return this", not "some input reaches it". Fuzz coverage and the AST's branch conditions are the evidence; neither is proof.
- **A state name with a dot** (`state("cart.open")`) is drawn as state `open` in a region `cart`, because a state id is `<region>.<state>`. `inspect` warns and names the state; rename it.
- **`m.any().on` routing on live actor state** (`actor.state.name`) cannot be drawn exactly: the `*` edges say "from any state, may go to X", not which state leads where. Register per-state `m.state(s).on` handlers instead, as checkout's `back` does. `routingWarnings(machine)` from `@mantaq/viz` lists these handlers (the viewer and `inspect` warnings show them); it needs AST explanations.
- **Payload types** come from the source. Without `source`, the fuzzer knows only the shapes you sample. Loose types (`string`, `unknown`) give loose samples. Context and payload fields (`machine.context`, `events[].payload`) are read from the types and their JSDoc; `inspect(target)` leaves `context` null because the target names no export.
- **Effects** are known by name and declared `sends` only. An effect without `sends` shows `sends not declared`, and its events fall under "other internal events". `inspect` warns when a declared send has no handler in the effect's state. Example fixtures stub effects, and the fuzzer stands in for them by injecting internal events. It can therefore produce event orders a real effect never would, but only in states that handle the event.
- **Regions**: the fuzzer sends their events and records their moves. A message a region sends to a machine returned next to the actor is not recorded as the region's. It counts as sent by the part whose handler sent the region its event, or else by the one that last moved in the same step. When there is neither, the board draws no line for it, and `expectNoDesignErrors` does not report it when it is lost; the live page's Step tab shows it, without a sender.
- **AST limits**: handlers passed by reference, returns inside `switch` / loops / `try`, and computed `event`s are `not_analyzed`, with a reason and snippet. Comparisons against actor state or computed values carry no guidance.
- **History** cannot distinguish an ignored event from a self-loop. The fuzzer can (`stay` vs `transition`), but probe-only coverage cannot.
- **Fuzzing is not proof.** An edge that is absent was not reached; it is not shown to be impossible.

## Contributing (repo only)

These sections apply to the [mantaq repo](https://github.com/AndersCan/mantaq), not to the npm package.

### Fixtures

`src/fixtures/{checkout,auth,saga}.ts` copy the handlers of `packages/examples/*.test.ts` verbatim, with effects stubbed. The examples live in test files and cannot be imported, so the copies can drift from them. `credit.ts` (conditional handlers, far literals), `retry.ts` (context counter, `attempts > 10`) and `switchy.ts` (unsupported control flow) exist for the AST, loop and guidance tests.
