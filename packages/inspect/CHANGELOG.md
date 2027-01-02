# Changelog

## 0.57.0

<sub>2026-12-23</sub>

- _(minor)_
  Breaking: `@mantaq/inspect/vite` no longer exports `STYLESHEETS`, which was deprecated in 0.48.4. Import `PAGE_STYLESHEETS` from `@mantaq/viz` instead: the same list, typed as read-only. Where a `string[]` is needed, write `[...PAGE_STYLESHEETS]`.
- _(patch)_
  An arrow keeps the condition of an earlier `if` when its `else` goes on, when the handler runs off its end, and after a `throw`. A returned spread or computed key is marked as not resolved instead of shown as "stays put"; `as const`, `satisfies`, parentheses and nested ternaries around the state are read. A destructured event (`({ payload }) => ...`) shows the payload fields the handler reads.
- _(patch)_
  When two actors of one file both handle an event in a state of the same name, each arrow shows the handler of its own actor; before, both showed the last one in the file. When the source does not tell which actor an arrow belongs to, it is marked as not analyzed with the reason. Handlers of a state whose name holds a dot, and handlers added through a `const` (`const idle = m.state(s); idle.on(...)`), are found.
- _(patch)_
  The machines overview reads more of the app code: a machine used through `export { door as frontDoor }` is no longer listed as not run, listeners written as `fn(event) { ... }` or `{ fn }` give their arrows, `event.type === "a" || event.type === "b"` gives one arrow per output, and a negated check no longer names the output it rules out.
- _(patch)_
  When a machine file fails to load, the live page shows which file failed and the compiler's message with its line, instead of only "HTTP 500". The page also redraws when a non-script file a machine imports (`prices.json`) changes, answers with the error instead of hanging when a project plugin throws while it builds the page, and never lets an older load that ends late replace a newer one.
- _(patch)_
  A viewer mounted on an element that showed another machine before keeps its own drawing when the window's width changes, and Escape on the flow board no longer reaches the machine that was open before it. The live page redraws in one element, so it no longer adds window and document listeners at every save.
- _(patch)_
  The send form and the fuzzer read more payload types. A branded value (`string & { __brand: "UserId" }`) is asked for and sampled as the string or number it is, and a payload that is a union of shapes lists the fields of every shape, not only those of the last.
- _(patch)_
  `recordRuns` no longer mixes up runs. A second test with the same name is recorded as `<name> #2`; before, the file always failed with `CI` set. `test.concurrent` tests are not recorded and warn, because their steps cannot be told apart; before, a failing one could be recorded under another test's name. A payload that holds itself is reported as not JSON instead of dropped without a word.
- _(patch)_
  A message sent to a machine during that machine's own step is judged when the machine gets to it, because `send()` now waits there. The Step tab names the state that took it, or the state it was lost in, and the board draws its line; rows follow the order in which messages are handled.
- _(patch)_
  On a live page that runs effects, an arrow of a map child, region or returned machine is no longer judged from an old state after a timer moved that part or changed its context. The try-out now checks every part and, when one differs, leaves the arrow open.
- _(patch)_
  Two test files whose names differ only in the extension (`cart.test.ts` and `cart.test.tsx`) overwrote each other's recorded runs. Recording now fails both with a message to rename one of them, and recorded runs with a machine id such as `constructor` no longer crash the reader. Two runs of one name in different files, of which a link opens only the first, give a warning.
- _(patch)_
  A state name with a dot (`state("cart.open")`) gives a warning. The diagram reads it as state `open` of a region `cart`, and said nothing about it.
- _(patch)_
  A machine whose `create` always throws, such as a stub, is reported by name with its error. It was left out of the page without a word, or the file was said to export no machine. While it throws, the file's other machines are not shown either, as with any `create` that throws.

## 0.56.1

<sub>2026-12-19</sub>

- _(patch)_ Updated dependency `@mantaq/traversal` v0.5.1

## 0.56.0

<sub>2026-12-16</sub>

- _(minor)_
  Breaking: a machine's `create` always returns `{ actor, ...extras }`; a bare actor is a type error. `machine("x", { create: ({ clock }) => Actor({ ... }) })` becomes `create: ({ clock }) => ({ actor: Actor({ ... }) })`, and `const actor = x.create()` becomes `const { actor } = x.create()`. Inspect reads every factory result as `{ actor, ... }`.
- _(minor)_
  `mantaq-viz <files...> > viz.json` writes the viz document of the machines the files export without Vite: the files load with plain `import()`, and the document is the same text `vite build` with `mantaqViz` writes to `viz.json`. It takes no flags.
- _(patch)_ A `@group` tag on a state in an actor map now warns that the state is not drawn in the group.
- _(patch)_
  [user]: Fix reach checks reporting every state as unreachable when @mantaq/core is installed as a second copy. @mantaq/core must be installed alongside these packages.
- _(patch)_
  [user]: a timer payload JSON would change (a Set, NaN, an undefined field) now fails the replay instead of being written in as different data
- _(patch)_
  A child actor returned by the root factory is now listed in the machine's `regions`, so a child whose state names contain dots is still drawn as a region.
- _(patch)_
  An untagged state in an actor map no longer gets the map `@group` warning when a state outside any map has the same name, since the tag belongs to that state.
- _(patch)_
  New `observe(made, hooks)` reports what a running machine does: each transition and error of its actor, regions, other actors and actor map children, the root's outputs, and children joining and leaving. `where()` gives where it is now. The live driver in `@mantaq/inspect` is built on it, and hears map children through the map's `spawn` and `remove` events where sugar has them.
- _(patch)_
  `@mantaq/viz/page.js` is one browser file, every dependency inside it and no CSS, that any server can send: it draws a viz document (`data-viz`) or watches a running app's server-sent events (`data-watch`). `pageHtml({ source, script, css, title })` writes the page for it, with the script as a URL or inlined, and replaces `livePageHtml`. The page's root now names its document with `data-viz` instead of `data-src`.
- _(patch)_
  `openViz` no longer deletes the folder a `makeTempDir` option returns; it removes only the temporary folder it made itself, on close and on failure.

## 0.55.1

<sub>2026-12-11</sub>

- _(patch)_
  [user]: Arrows whose state is registered in a loop over non-literal state names are no longer given another state's handler; they show as not analyzed with the reason.
- _(patch)_
  A `.mjs`/`.js` machine file passed as `source` is read, and a source file that does not define the machine is reported in `unreadSource`, so the gate fails instead of skipping its source checks.
- _(patch)_ `inspect()` warns when the factory returns an actor under a region's name, since that actor is not drawn.
- _(patch)_ An effect in a state whose name contains a dot keeps its `withTimeout` length.
- _(patch)_
  A lost run found after a timer in another machine plays that timer's event, and a timer payload with a Date (or any value JSON rewrites) falls back to the fuzzer's steps instead of turning into a string.
- _(patch)_ `openViz` resolves to a Left naming the folder when `tempRoot` does not exist, instead of rejecting.
- _(patch)_
  A `@group` tag that is not drawn (a dotted name, a state name in several regions, a group split across regions) gives a warning naming the state, the group and the rule.

## 0.55.0

<sub>2026-12-09</sub>

- _(minor)_
  [user]: An opened part's Context tab lists that part's own fields, not the root machine's. Breaking: the viz document is schema 20 and needs `partContext` on every machine; inspect and viz must be upgraded together.

## 0.54.0

<sub>2026-12-07</sub>

- _(minor)_
  [user]: The live page opens on a flow board of the document's machines, numbered in the order the app hands output along; a machine opens from its box and Flow goes back to the board.
- _(patch)_
  [user]: A machine whose handlers are registered in a loop over states draws each arrow with the handler of its own state, not the last loop's

## 0.53.1

<sub>2026-12-02</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.10.1

## 0.53.0

<sub>2026-12-02</sub>

- _(minor)_
  Breaking: the machine builder has one form, grouped by state. `m.on(state, { event, to, handler })` is `m.state(state).on(event, { to, handler })`; `m.onAny({ event, … })` is `m.any().on(event, …)`; `m.effect(state, def)` is `m.state(state).effect(def)`. Each state's links sit on one chain, and each link keeps its own JSDoc above it. The old forms are removed, with no alias. Migrate a repo with `node <mantaq checkout>/packages/codemod/src/cli.ts <tsconfig>… --dry-run`, then without `--dry-run`, then format and typecheck.

  Breaking for sugar parts: `definePart`, `use` and `withParts` receive the new builder.

  Breaking for inspect: it reads only the chain form, so upgrade core, sugar and inspect together.

## 0.52.0

<sub>2026-12-02</sub>

- _(minor)_
  An effect in the viz document carries `timeouts`: the event and length of each `withTimeout` it arms, read from the machine's source when the length is a number literal or a `const` of one.

## 0.51.1

<sub>2026-12-02</sub>

- _(patch)_
  The board run of a lost message the fuzzer found after a timer now plays the timer's event, and the `!` row sits under the timer's step.

## 0.51.0

<sub>2026-12-02</sub>

- _(minor)_
  `recordRuns` fails a test whose walk its board page plays to another state than the test ended in, and does not record the run. The page never runs an effect body, so a walk that reads what an effect body wrote (a variable an effect fills) ended elsewhere there while the test passed. The message names both states. Breaking: such a walk now fails its test until the state it reads lives in context or a state payload, written by a handler.

## 0.50.0

<sub>2026-12-02</sub>

- _(minor)_
  `expectNoDesignErrors` fails when `source` cannot be read and names the path and the folder a relative path is read from; before, it passed without checking names. `source.file` may be relative to the folder the tests run in. `inspect()` returns `unreadSource`.

## 0.49.1

<sub>2026-12-02</sub>

- _(patch)_
  A recorded walk's page copy keeps the events only a running timer or effect sends, so a recorded timeout plays on the live page as in its test. Someone who feeds `VizMachine.runs` steps to their own `createDriver(..., { effectMode: "real" })` may now see a timer's event in the list.

## 0.49.0

<sub>2026-12-01</sub>

- _(minor)_
  States can belong to a group that the viewer can fold. Tag a state declaration with `@group <name>` in its JSDoc, for example `/** The card is charged. @group payment */`. Inspect puts the name in the new optional `VizState.group` and cuts the tag from `doc`. Inspect leaves the group off, without a warning, for a state in an actor map, a state name used in more than one region scope, a name that contains `.`, and a group that reaches more than one region scope. `validateViz` rejects an empty group name, a name that contains `.`, a group whose states are in more than one region scope, and a group in an actor map. Each issue names the path of the state.

  Breaking: viz document schema 18 → 19. The validator refuses an 18 document with `schemaVersion: expected 19, got 18`. Rebuild with the matching @mantaq/inspect.

- _(minor)_
  The viewer no longer writes the walk to the address bar. `linkOptions` reads the link (`?machine=`, `?run=`, `?step=`, `?payload=`, `?value=`, `?focus=`) and opens what it names, but a step, a payload change, a move along the path and the machine picker leave the address as it is. A reload opens the page as its link says, so a plain link opens the walk at its start. The browser's Back and Forward no longer move along the path: the path's crumbs and Escape do. The live page of the Vite plugin keeps the walk in memory, so a redraw after a save still replays it on the new code.
- _(patch)_
  The Vite plugin type-checks each machine file once per build or save. The targets module, the previews module and the document share one TypeScript program per file, and the programs share the files they parsed. A save rebuilds only the files it changed, and the dev server inspects the files in parallel. The output does not change.
- _(patch)_
  A click on an arrow that leaves the state the walk is in, and that no guard blocks, sends its event. The `?` on an arrow opens Details, which hold the arrow's send form: one box per payload field with the values a click sends (the values last sent, else the examples) and a Send button. A change stays for every later send of that event, and the dry run that locks an arrow uses the same values. The Context tab shows the live context, read only, and the declared context fields without a driver.

  Links keep changed values as `?payload=<event>=<json>`. An old `?value=<field>=<json>` link still opens: its value goes to every event with a field of that name.

  Breaking: `ViewerOptions.onNavigate` reports `payloads` instead of `values`. `ViewerOptions.payloads` is new, and `ViewerOptions.values` now only reads old links.

  The inspect harness `send(event, payload)` types the payload into that event's send form. A key must be a field of that event, and the value stays set for later sends of the same event only.

- _(patch)_
  `onNavigate` now says why it was called (`by`: `"path"` for a move along the path, `"walk"` for a step or a payload change).

  The Step panel is no longer pinned to the bottom of the window, so it does not cover the canvas when the viewer is only partly on screen.

  "Full screen" stays on one line when the path and the line about the walk outside the group show beside it.

## 0.48.4

<sub>2026-11-20</sub>

- _(patch)_
  A machine copied as a draft (`a.design-a.ts`) is explained from the draft's handlers even when another file still imports the original, instead of `found in more than one file`.
- _(patch)_
  [user]: `inspectModule`'s `tsconfig`, `inspectFile`'s `mode`, `fuzz`'s `repeat` and the `STYLESHEETS` export are deprecated; mantaq itself never sets them, and a later release removes them.

## 0.48.3

<sub>2026-11-19</sub>

- _(patch)_ Updated dependency `@mantaq/viz` v0.41.2

## 0.48.2

<sub>2026-11-19</sub>

- _(patch)_ Updated dependency `@mantaq/viz` v0.41.1

## 0.48.1

<sub>2026-11-19</sub>

- _(patch)_ check-site opens a machine's box before it sends an event, so a board of three or more machines passes

## 0.48.0

<sub>2026-11-18</sub>

- _(minor)_
  A lost message the design check finds prints `on the board: ?machine=<id>&run=<name>`, and every board of the machine has that run: it plays to the step where the message is lost.

  Breaking: none

- _(minor)_
  A failed test that builds its actor through `recordRuns` prints `on the board: ?machine=<id>&step=…`: the board address that replays its walk up to where it failed. Nothing is written.

  Breaking: none

- _(patch)_
  An event that three or more sibling states leave by the same arrows is drawn once, from a node naming those states; clicks, Send, Details and highlights work on it. Every transition is still drawn: a member arrow is no longer its own `g[data-edge-id]` element, the shared arrow carries its ids in `data-members`. The test harness finds shared arrows by member id.

  Breaking: none

## 0.47.0

<sub>2026-11-18</sub>

- _(minor)_ The live record names the part whose change or send caused a message as its sender.
- _(minor)_ `<Machine run="name">` opens the diagram on a recorded run.

## 0.46.0

<sub>2026-11-18</sub>

- _(minor)_
  inspect reads handlers registered in another source file of the program (a pool built with createPool), with that file's descriptions; sugar documents its pool states and two handlers
- _(patch)_
  [user]: An arrow reads a negated name as written: `if (!hasFood) return` shows `hasFood`, `if (noFood) return` shows `!noFood`.

## 0.45.0

<sub>2026-11-17</sub>

- _(minor)_
  recordRuns now also records the steps a test makes on the other machines a factory returns, as actor.region steps, and replay drops the ones a wire already delivers. Breaking: a test whose factory returns other machines must refresh its committed **runs** file once, without CI set.
- _(patch)_
  Machines a factory returns next to the root now get sample payloads for the events their effects emit, so the Context tab shows their fields.

## 0.44.0

<sub>2026-11-17</sub>

- _(minor)_
  Breaking: inspect reads only `machine("<id>", { create })` exports. It no longer guesses from a function's parameters, its name or its export shape.

  - A plain function that returns an actor (`createCheckoutActor`) and a bare actor export are not machines. Wrap them: `export const checkout = machine("checkout", { create: ({ clock }) => Actor({ clock, … }) })`.
  - The machine id is the string you pass to `machine(...)`. The export name no longer matters, and `machineId` is removed.
  - `InspectTarget` is `{ machine, source?, payloads?, tests?, fuzz?, expectations? }`. The `{ id, create }` form is removed.
  - `recordRuns(machine)` takes a machine, not a function. Before: `const make = recordRuns(createTimedActor); make(clock)`. After: `const make = recordRuns(timed); make.create({ clock })`.
  - Expectations name their machine and may have any export name. Before: `export const checkoutExpectations: Expectations<typeof createCheckoutActor> = { payment: { neverSee: [...] } }`. After: `export const limits: Expectations<typeof checkout> = { machine: "checkout", states: { payment: { neverSee: [...] } } }`.
  - The live page no longer patches a real clock. Every machine gets the page's virtual clock through `create({ clock })`. A machine whose actor runs on another clock is drawn, not fuzzed and not live, with a warning.

- _(patch)_
  Breaking: an actor has a clock only when you give it one, and a timer without a clock does not compile.

  - `Actor({ … })` with no `clock` has no time: `actor.clock` is `undefined` and its effects' `input` has no `clock`. `input.clock.setTimeout(…)` in such an actor fails with `Property 'clock' does not exist`, and `withTimeout(…)` with `Property 'clock' is missing`. Before: `create: () => Actor({ …, setup: (m) => m.effect(s, { name: "wait", fn: (input) => withTimeout(3000, { input, event }) }) })` ran on a real clock. After: `create: ({ clock }) => Actor({ clock, … })`.
  - `RealClock` is no longer exported. Real time comes from `machine(id, { create })`, whose `create` gets a real clock unless a test or tool passes one. Before: `Actor({ clock: RealClock() })`. After: `machine("id", { create: ({ clock }) => Actor({ clock, … }) })`.
  - `AnyActor.clock` is optional, so an actor without a clock is accepted wherever any actor is.
  - sugar: `createPool` has no `clock` option. The pool's inbox and workers have no clock. Before: `createPool({ name, workers, run, clock })`. After: `createPool({ name, workers, run })`.
  - sugar: `withTimeout` called without a clock throws `withTimeout(<ms>): this actor has no clock. Pass the clock create() gets to Actor({ clock }).` and the machine goes to its error state. With types this cannot happen; it can with a cast or from JavaScript.
  - A `clock` typed `Clock | undefined` is read as a clock unless `exactOptionalPropertyTypes` is on. Pass a `Clock`.
  - sugar parts (`definePart`, `withParts`) are typed as if the actor has a clock. A part with a timer on an actor without one fails when the timer starts, not at compile time.

## 0.43.0

<sub>2026-11-17</sub>

- _(minor)_
  Fuzzing records each message one machine sends another, with the state it was sent from and the arrow that took it, in `machine.fuzz.messages`. Viz documents are schema 18.

  Breaking: viz document schema 17 → 18, a new required `machines[].fuzz.messages`; the validator refuses a 17 document with `schemaVersion: expected 18, got 17`. Rebuild with the matching @mantaq/inspect.
  Breaking: the board's dotted lines will follow the recorded messages once the viewer reads them; lines for same-named but unwired events then disappear, and lines for renamed wires and `onAny` handlers appear.

- _(minor)_
  The board, fuzzing, `recordRuns` and the design checks read `machine(id, { create })` exports. Each one is built on a virtual clock of its own, so a machine with no timers needs no clock. `InspectTarget` accepts `{ machine }`. A machine that builds its actor on another clock is drawn, not fuzzed, with one warning. Plain factories keep working until the next release.
- _(patch)_ Fuzzing keeps going until it has seen each message between machines taken once.

## 0.42.2

<sub>2026-11-17</sub>

- _(patch)_ A machine that sets no timers runs live on a docs page without being given a clock.

## 0.42.1

<sub>2026-11-17</sub>

- _(patch)_
  [user]: The live board draws a dotted line for each message one machine sends another, from the sender's state to the arrow that takes it.

## 0.42.0

<sub>2026-11-17</sub>

- _(minor)_ inspect() returns lostMessages: messages one machine sends another that handles them in no state
- _(minor)_
  expectNoDesignErrors fails on a message one machine sends another that handles it in none of its states. Breaking: a suite whose machines send such a message now fails; handle the event or stop sending it.

## 0.41.3

<sub>2026-11-17</sub>

- _(patch)_ The Screen frame fits inside the Screen tab, so a state far down a tall graph shows its whole screen in a laptop window.

## 0.41.2

<sub>2026-11-17</sub>

- _(patch)_ Updated dependency `@mantaq/viz` v0.34.0

## 0.41.1

<sub>2026-11-16</sub>

- _(patch)_ [user]: mantaq-check-site sends by clicking each next arrow.

## 0.41.0

<sub>2026-11-16</sub>

- _(minor)_
  [user]: Machine files that export an instance, or run on a clock the page cannot advance, show the diagram and Details with no Send.
- _(minor)_
  [user]: `mantaq-check-site` presses the next arrows' Send; a live machine with no next arrow reports "is live but offers no event to send".
- _(minor)_ [user]: `<Machine>` and the dev page no longer print a 'Viz:' title.
- _(patch)_ [user]: the Context tab asks for the fields of a pool's events, so the resize arrow can send its count.
- _(patch)_
  [user]: Worker rows in the Step tab now pick the worker to follow instead of sending; use the arrow's Send in Details. The row Send buttons (`[data-actor] [data-send]`), the "started", "removed" and "sent" lines (`[data-live-started]`, `[data-live-removed]`, `[data-live-sent-event]`, `.explore-now`) and the Context box placeholder are gone; Context boxes show the value Send will use.
- _(patch)_
  [user]: Select any arrow in the visualizer and Details either shows Send or says in one line why it can't be sent: the walk is in another state, another part sends the event, or the guard would take the walk somewhere else.
  [user]: An arrow whose guard would land in a different state than the one drawn is now locked and says where it goes. A machine whose example values always take one branch now shows locks on the other branches; change the value in Context to try them.

## 0.40.0

<sub>2026-11-16</sub>

- _(minor)_
  [user]: The Controls tab, finding marks on states, coverage dimming, Full screen, the help link, hover highlights and the left-arrow key are gone; the Details tab keeps the selected arrow's Send button and its rows, and design findings stay in the gate and `mantaq-check` output.
  [user]: `<Machine>` no longer prints a design-findings line above the diagram; `failOnFindings` still fails the build.
- _(minor)_
  [user]: The Path tab (step list, Runs, Copy path), the context table, region lines, 'waiting for' and 'Nothing changed' are gone; Back and Reset undo steps, the Context tab holds the values events are sent with. `panelFooter` and `onNavigate`'s `run` are removed; `?run=` links still open a recorded run.
- _(minor)_
  [user]: On the live page, selecting a state with the Screen tab open shows that state's screen, reached on a throwaway copy; the machine stays where it is and a line says so. Drivers may implement dryWalk(steps).
- _(patch)_
  [user]: The Step tab lists every child of an actor map with its own Send buttons; clicking a chip marks that child's row and clears the diagram selection. Chips no longer slide across the diagram: they show on their new state at once.

## 0.39.0

<sub>2026-11-16</sub>

- _(minor)_
  [user]: `outlineOf`, `outlineChanges`, `isUnchanged` and the viewer's `changes` option are removed; the viewer no longer outlines what changed.
  [user]: The dev page no longer takes notes (right-click, `.notes.md`) or compares two designs (`?compare=`); existing `.notes.md` files are left as they are and no longer read.
- _(minor)_
  [user]: A click on a state or an arrow only selects it and shows its details; it no longer sends an event, walks to a state with Screen open, or opens a blocked note. Send from the Step tab, which no longer hides its lists in an Events and time fold.
- _(minor)_
  [user]: Every child of an actor map shows as a chip with its key on the state it is in; click a chip to follow that child. The count line under the diagram is gone.

## 0.38.1

<sub>2026-11-15</sub>

- _(patch)_
  The system view names who sent each message to whom on the Path and Step tab (`orders → w1: free → working`), and marks a message its receiver had no handler for: the arrow gets a `!` after its name, the Path row starts with `!` and says `dropped`, and Details says why.

  Breaking: none. Path row text for steps that move other parts now starts those moves with the sender.

- _(patch)_
  The Path tab has a Copy path button. A payload form now fills from what parts sent each other in the walk, so sending `ITEMS_FINISHED` by hand reports a real worker (`w1`), not `sample`. When a step changes nothing, the Step tab says so. Open receiver lands on the state the receiver is in now. The live driver records each message's payload.
- _(patch)_
  On the live viz, clicking an event sends it at once. The Context tab sets the values events are sent with, kept in `?value=`. The payload form is gone. Breaking: none
- _(patch)_
  A machine with an actor map is drawn as one diagram: its own states and one child's, with no system board. A line under the diagram counts each map's children by state; click a count to show a child. Child pills are gone, and the harness's `children()` returns children sorted by key. Breaking: the pool and actor-map DOM loses `g.child-marker`, `g.child-dot` and `[data-open-part-tab]` for maps, and the Step tab shows one child row per map, so scripts that scraped them break.

## 0.38.0

<sub>2026-11-14</sub>

- _(minor)_
  A step the live driver reports now says who sent each message between parts, and marks one its receiver had no handler for as dropped (`message: { sender, dropped }` on `after` entries).
- _(patch)_
  Remove the unused `@mantaq/viz/live` page entry and `mountLive`; the Vite plugin page comes from `@mantaq/inspect`.

  Breaking: the `@mantaq/viz/live` subpath export is removed — affects code importing `@mantaq/viz/live` directly (none known). Import `mountViewer` or `mountVizText` from `@mantaq/viz/viewer` instead.

## 0.37.0

<sub>2026-11-14</sub>

- _(minor)_
  A factory that returns another machine next to its actor, such as a pool's inbox, now draws it as a part with arrows to and from the machine and the pool's workers. The viewer and fuzzing drive it too. Viz documents are schema 17.

  Breaking: viz document schema 16 → 17 (new required machines[].actors). Affects tools that read viz JSON from an older @mantaq/inspect; the validator refuses with "schemaVersion: expected 17, got 16": rebuild with the matching inspect.
  Breaking: a factory that returns another actor next to actor now draws it as a part. Affects factories that return a second actor (none in mantaq, justus, sandbox).

- _(patch)_
  The system view puts a small part inside the bigger part it talks to, lists parts with no arrow to another part in a row under the board, and runs the board top to bottom on a phone.

  Breaking: none

## 0.36.0

<sub>2026-11-13</sub>

- _(minor)_
  The live driver can try a step on a throwaway copy of the actor (`VizDriver.dryRun`) without changing the walk. Breaking: none.
- _(minor)_
  A file named `<machine file>.preview.ts` next to a machine draws the app's own screen for each state in a Screen tab on the live page, in a phone-width frame served by the dev server. Breaking: none; a file named `*.preview.ts` next to a machine is a preview, not a machine.
- _(patch)_
  On a live diagram, an arrow whose guard the current context does not meet is drawn blocked, with a lock and the reason, and sends nothing until the context allows it. Breaking: none.

## 0.35.0

<sub>2026-11-12</sub>

- _(minor)_
  Fuzzing takes sample payloads from the types of the events a machine accepts (the actor's `send` type and the `events` a factory returns), so a machine built by a helper such as `createPool` gets typed payloads and no false findings. `MachineExport` gains `samples`.

## 0.34.0

<sub>2026-11-12</sub>

- _(minor)_
  `ViewerOptions.diagramOnly` opens the viewer with only the diagram and a "Show controls" button. `<Machine diagramOnly />` (and `mountDriven({ diagramOnly: true })`) pass it on. The docs' getting-started steps, the home page, States (side by side) and the app-without-mantaq guide open this way, and step 1 no longer asks readers to ignore the tabs.
- _(minor)_ The viewer's "Coverage from" picker moves from the header into the Controls tab.
- _(minor)_
  A guarded arrow says when it reaches its state: step 6's `pay` arrow reads `email !== "" && items !== 0` under its name, and the green loop that fuzzing saw for the same guard is no longer drawn.
- _(minor)_
  Diagram only draws just the diagram: no finding marks or "?" hints on states, and `<Machine diagramOnly />` renders no design-findings banner. "Show controls" brings them back.
- _(patch)_
  In the live viewer, clicking an arrow for an event with data opens its form, and nothing is sent until Send. The Always ask toggle is gone. Breaking: none
- _(patch)_
  In the live viewer, a step names each effect it did not run and the events it would send ("Not run here: fetchList (it would send listFetched or fetchFailed)"). Breaking: none

## 0.33.0

<sub>2026-11-11</sub>

- _(minor)_ Add `machineBrief`: a machine as a Markdown brief of its states, events, conditions and effects.
- _(minor)_
  Record which parts of a machine talk. `VizMachine.partOutputs` (schema 16) holds the declared outputs of each region and actor map child, and `systemOf` joins them to the parts that handle them. A step that moves other parts says so: the Path reads `team.ITEM_ARRIVED {item a}, then w1: free → working`, and the panel says `Then w1 took team.ITEMS_ASSIGNED` instead of "came back".

  Breaking: documents with `schemaVersion` 15 are refused; regenerate them. Hand-built `VizMachine` values need `partOutputs: {}`.

- _(minor)_
  `mantaq-check-site --overview <path>` fails when the page at that path is not built or shows no `<Machines>` overview. Breaking: none

## 0.32.0

<sub>2026-11-10</sub>

- _(minor)_
  The live diagram has a Controls tab with Full screen, Always ask and Diagram only. Diagram only shows just the diagram and a Show controls button.
- _(minor)_
  Breaking: `toViz`/`toVizMachine` no longer take `history` or `sampleContexts` (coverage comes from `fuzzedMachine` and `withTestCoverage`); removed `analyzeSource` (use `analyzeModule`). The viz "supplied run" coverage mode stays, but nothing in this repo produces it.
- _(patch)_
  inspect: a listener that starts with `if (e.type !== X) return;` now counts as hearing only X, and sends after it are labelled with X

## 0.31.0

<sub>2026-11-10</sub>

- _(minor)_
  `<Machine runEffects />` runs that diagram's effects in the reader's browser, so its timers move when the time buttons are pressed. Off by default.

  Breaking: none

- _(minor)_
  Notes on the live viz open by right-clicking a state or arrow; no notes box on the page. Breaking: none (the notes endpoint no longer takes journeys, which nothing sends since the journey box was removed)
- _(minor)_
  The live driver lists children that are gone as `VizLiveState.removed`, each with the step that removed it.

  Breaking: none

- _(minor)_
  Fuzz runs and test replays record actor-map children: child states and edges get coverage, and child handler errors become findings.

  Breaking: none. Machines with actor maps now get coverage on child states and may get new findings on them, so a `failOnFindings` build can newly fail on a real bug.

- _(minor)_
  Fuzzing sends events to actor-map children that an earlier step started, by key, so child states are reached and their findings replay.

  Breaking: none.

- _(minor)_
  Viewer text, lines and controls are black and white; colour appears only on graph highlights.

  Breaking: `--accent` no longer colours controls (they use `--fg`). Themed embeds should also map the new `--select`, `--grid` and `--shadow` variables.

- _(patch)_
  The live page no longer scrolls when an edge is clicked, drops the "save as journey" box, and shows real buttons with a single filled Send.

  Breaking: none

- _(patch)_
  Clicking an edge on the live viz fires it with a value the page already knows (what you sent before, else the first fuzz value, else the type's example). An "Always ask" toggle in the header opens the form first.

  Breaking: none

- _(patch)_
  The payload form on the live viz starts at the values a click would send. "Values from" is a row of buttons (Last sent, Fuzz 1, Fuzz 2, Example, Context), a choice field of up to four options is a button row, and "Edit as JSON" is gone.

  Breaking: none

- _(patch)_
  The live viz drops its explaining text. A held effect shows as one line ("In submitting, waiting for chargeCard") and its answers are the arrows out of the state. The event lists and the time controls sit in one closed "Events and time" fold under the step line, which stays as you left it across steps and Back. The design-findings banner no longer tells you to click a `!`.

  Breaking: none

- _(patch)_
  The live viz draws each actor-map child as a marker with its key on its state; an arrow in the child graph goes to the picked child, else the one that started first. Breaking: none (map-child states draw taller, with a marker row)
- _(patch)_
  On the live viz, clicking an event that started a child sends the next free key, so repeated adds start new children; a field's @example comes before fuzz values.

  Breaking: none

## 0.30.0

<sub>2026-11-08</sub>

- _(minor)_
  Fuzzing records each event it sent without a payload whose fields the machine then read: `Trace.missingPayloads`, `FuzzResult.missingPayloads` and `Inspected.missingPayloads` (type `MissingPayload`). The vague "no source" warning is replaced by one exact line per such event, and no longer appears for events the machine reads nothing from.

  Breaking: none

- _(minor)_
  `expectReached`, `expectAllStatesReached` and `expectNoDesignErrors` stop when fuzzing sent an event without a payload and the machine read a field of it. The error names each event and the fields read, and says to pass `source` or `payloads`. Before, such a check passed on an event the app cannot send, blamed the handler for a payload the types forbid, or told you to raise `fuzz.iterations`.

  Breaking: expectReached, expectAllStatesReached and expectNoDesignErrors now fail when fuzzing sent an event without a payload and the machine read one — affects tests without source or payloads for such events: add them.

## 0.29.0

<sub>2026-11-08</sub>

- _(minor)_
  The machines overview names, on each app-code connection, the receiver's states that have no handler for the event it sends.

## 0.28.0

<sub>2026-11-08</sub>

- _(minor)_ Hosted `<Machine>` diagrams collect notes and journeys in the tab and copy them for your coding agent.

## 0.27.0

<sub>2026-11-08</sub>

- _(minor)_
  A live step lists the outputs the machine sent out, as "Sent out: …", and names where the app takes each one when the page passes `routes` to the viewer. Breaking: `VizLiveStep.sent` is now required, so a hand-written `VizDriver` must fill it (`[]` when nothing was sent).
- _(minor)_
  Astro `<Machine>` pages tell the viewer where the app takes each output, so a live step reads "Sent out: openAlbum → router takes NAVIGATED (file:line)".

## 0.26.1

<sub>2026-11-08</sub>

- _(patch)_ Updated dependency `@mantaq/viz` v0.20.1

## 0.26.0

<sub>2026-11-08</sub>

- _(minor)_
  The machines overview draws a dashed arrow to no machine for declared outputs no app code listens to. Listener checks against an event constant (`e.type === x.type`) now name the trigger.

## 0.25.0

<sub>2026-11-08</sub>

- _(minor)_
  `recordRuns` replays a test that passes options besides `clock` the way the page does, with only `{ clock }`, and fails the test when it ends elsewhere, naming the options. Breaking: such a test used to pass while its run was left off the page; build its actor with only the clock, or give the factory defaults that act like those options.

## 0.24.0

<sub>2026-11-08</sub>

- _(minor)_ The machines overview draws a machine dashed, and lists it under the diagram, when no app code uses its factory.

## 0.23.0

<sub>2026-11-08</sub>

- _(minor)_
  A walk link may name several machines (`?machine=a&machine=b&run=<name>`): each viewer on the page opens that run, and `mantaq-check-site --links` checks every machine named.

## 0.22.0

<sub>2026-11-08</sub>

- _(minor)_
  The machines overview also draws connections made in app code (a listener on one machine's output or change that sends to another), labelled `trigger → event` and listed under the diagram with the line that sends.

## 0.21.0

<sub>2026-11-08</sub>

- _(minor)_
  `mantaq-check-site` takes `--links <file>` (repeatable) and `--site <url>`: every markdown link in the file to a run under the site address is opened in Chromium, and the check fails when the page is not built, no viewer there holds the machine, or the viewer says "No run named ...".
- _(minor)_
  `mantaqViz({ failOnFindings: true })` fails `astro build` when a recorded run does not replay on the page. The drop warning now says how to fix it: build the test's actor with only a clock, or give the factory defaults that act like the test's options. Breaking: sites using `failOnFindings` with such a run now fail to build; fix the run as the message says.

## 0.20.0

<sub>2026-11-08</sub>

- _(minor)_
  The live viewer shows an actor map's children: one row per child with its state, its own Send list, and the child's graph drawn once in a box labelled "one per key". The browser harness gains `children()` and `sendTo({ map, key }, …)`.

## 0.19.0

<sub>2026-11-08</sub>

- _(minor)_
  A handler (`m.on`, `m.onAny`) or a state's effects with no `/** */` comment are now naming notes that name the event, state, file and line.

  Breaking: `expectNoDesignErrors` with `source`, and `mantaqViz({ failOnFindings: true })`, now fail on a handler or a state's effects with no `/** */` comment. This affects machines with such handlers: add the comment.

- _(minor)_
  Actor maps reach the inspector. `ActorMap.get(key)` returns the live child. Return the map next to the actor (`return { actor, photos }`) and the inspector draws one child's states as a compartment named after the map, the live driver lists the children (`VizLiveState.children`) and steps can go to one (`actor: { map, key }`, `photos[p1]>uploadConfirmed` in links).

  Breaking: document format v15 (`VizMachine.maps`) — affects anyone serving a prebuilt viz.json; rebuild it.

  Breaking: VizLiveState.children is required — affects custom VizDriver implementations.

## 0.18.1

<sub>2026-11-08</sub>

- _(patch)_
  Breaking: region dead ends and unreachable region states are now design findings. The live viewer shows each region's state, groups the Send buttons per region and sends them to that region, and draws a start arrow for each region.

## 0.18.0

<sub>2026-11-08</sub>

- _(minor)_
  The live driver holds effects: they do not run, and `VizLiveState.waiting` names the ones waiting for an answer. `createDriver(target, { effectMode: "real" })` runs them.

  Breaking: createDriver holds effects by default — affects code calling @mantaq/inspect/drive directly (none found in mantaq apps or justus); pass { effectMode: "real" } to keep running them.

  Breaking: VizLiveState has required effectMode and waiting — affects custom VizDriver implementations (none known).

- _(minor)_ A payload field's `@example` JSDoc tag is the value the viz form starts with.
- _(minor)_
  Design findings say what is wrong in the machine's own names: a headline, a proof (for an unreachable state, the arrows into it and the states the machine can reach) and a fix. A declared input or internal event that no state handles is now a finding. Naming notes (vague or undocumented names) are flagged as notes.

  Breaking: `VizFinding.state` is nullable, and `title`, `proof`, `fix`, `event`, `note` and `noReplay` are new required fields — affects code reading `@mantaq/viz` findings. A declared input or internal event that no state handles is now a design finding — affects `expectNoDesignErrors` and `failOnFindings` on such machines.

- _(minor)_
  A step can name the region it goes to (`actor: { region }`), in the live driver, the fuzzer, saved journeys and shared links (`upload>photoPicked`). Each region's start state is marked `initial`, and `VizLiveState.regions` lists where every region is.

  Breaking: document format v14 — affects anyone serving a prebuilt viz.json; rebuild it.

  Breaking: VizLiveState has a required regions and VizLiveOutcome gains "missing" — affects custom VizDriver implementations and exhaustive switches on the outcome (none known).

- _(minor)_
  The Astro `<Machine>` banner names the design findings: how many, in which machine, their headlines, and where to look (the `!` marks on the diagram, or the top of the Details tab for an event no state handles). Naming notes no longer count as findings.

## 0.17.0

<sub>2026-11-08</sub>

- _(minor)_
  The live driver reports the current state's payload as `VizLiveState.payload`. Breaking: a custom `VizDriver` must return `payload`.

## 0.16.0

<sub>2026-11-07</sub>

- _(minor)_
  The live dev page can save a walk as a named journey in the machine's notes file, for your coding agent to turn into a test. Breaking: none.
- _(minor)_
  The live viz page has a Save journey box that saves the current walk as a named journey. Breaking: none.
- _(minor)_
  Breaking: viz documents are version 13. `VizFuzz.expectations` lists every rule the machine file writes (`neverSee` and `mustSee`) with `held`, whether fuzzing kept it; `failedExpectations` still lists the ones that broke. Stored viz.json files must be exported again; documents from mantaq docs and the Vite plugin regenerate at build.

## 0.15.0

<sub>2026-11-07</sub>

- _(minor)_
  `mantaqViz({ failOnFindings: true })` makes `astro build` fail on any design finding, a machine that could not be fuzzed, or an expectation that is not checked, listing each with the events that lead there. `astro dev` is unchanged. `expectNoDesignErrors` now prints the `after:` path for every finding that has one. Breaking: none.

## 0.14.0

<sub>2026-11-07</sub>

- _(minor)_
  The live dev page outlines the states and arrows your last edits added and lists what they removed, until you press Mark as seen. Breaking: none.

## 0.13.0

<sub>2026-11-07</sub>

- _(minor)_
  Add `mantaq-check-site <dir> [--base]`: serves a built Astro site and checks in Chromium that every machine draws, every live machine handles an event, and every overview box opens a built page showing its machine. `playwright` is an optional peer.

## 0.12.1

<sub>2026-11-07</sub>

- _(patch)_
  Live panel: next events are grouped like the static walk (Send an input, Effect reports back, Other internal events), with the effect each report comes from and its handler's doc, and the state's effects with their unhandled reports. Answer for a running effect by picking what it reports. Breaking: the live "Send an event" heading and `data-group="live"` list are gone; `[data-send]` and `[data-send-item]` are unchanged.

## 0.12.0

<sub>2026-11-07</sub>

- _(minor)_
  Notes can target an arrow (`on: edge <from> <event>`, still mantaq notes v1), and the dev server refuses notes on states or arrows the machine does not have. Breaking: none.
- _(minor)_ Click an arrow on the live page to leave a note on it for your coding agent. Breaking: none.
- _(minor)_
  Design findings: a state or event whose name is only generic status words (ok, loading, done, ...) or that has no doc comment is reported when the machine file is read. Breaking: pages and `expectNoDesignErrors` with `source` can report new findings; `VizFindingKind` gains `vagueName` and `undocumented`.

## 0.11.1

<sub>2026-11-07</sub>

- _(patch)_
  After an event, the live panel says what ran: what happened, the condition that decided it, the context fields that changed and the effects started. Results an effect sends back later show up on their own. Breaking: `VizLiveState` gains `after`; a hand-written `VizDriver` must fill it (it may also add `listen`). No known drivers outside `@mantaq/inspect`.

## 0.11.0

<sub>2026-11-07</sub>

- _(minor)_
  The dev server reads and appends notes next to machine files (`<file>.notes.md`, mantaq notes v1) at `/__mantaq/notes`, for this computer and the live page only. Breaking: none.
- _(minor)_
  Breaking: viz documents are version 12. `VizEvent.payloadType` is replaced by `payload` (the fields of the event's payload type, read from the types and their JSDoc), and `VizMachine.context` lists the fields of the actor's context type. Stored viz.json files must be exported again; documents from mantaq docs and the Vite plugin regenerate at build.
- _(minor)_ Click a state on the live page to leave a note for your coding agent. Breaking: none.

## 0.10.1

<sub>2026-11-07</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.7.0

## 0.10.0

<sub>2026-11-07</sub>

- _(minor)_ The live page shows two machines side by side with `?machine=<a>&compare=<b>`, each with its own walk.

## 0.9.0

<sub>2026-11-07</sub>

- _(minor)_ Breaking: `expectNoDesignErrors` fails on dead ends: a non-final state where no event is handled and no effect runs.
- _(minor)_
  Write `<machine>Expectations` next to a machine: `neverSee` and `mustSee` contexts per state, checked on every fuzz run. `expectNoDesignErrors` reports a hit with the events that reach it.
- _(minor)_
  Fuzz budget as time: `fuzz: { timeLimitMs }` stops at full coverage, the iteration cap, or the time limit, still seeded. `iterations` is now a cap: fuzzing stops early once every state and edge is covered, and `fuzz.iterations` in viz.json reports how many ran. The Vite dev default is `{ timeLimitMs: 2000 }` (was 500 iterations); `vite build` now defaults to 2000 iterations like `inspect` and Astro. Warns which states and edges fuzz never reached, with the iterations run and why it stopped, and when `inspect` without `source` sends events without payloads. A user timer callback that throws under `clock.advance` is now a fuzz error (event `advance`) with its replay path, instead of aborting `inspect`.
- _(patch)_
  Breaking: viz documents are version 11 (`fuzz.failedExpectations`); export stored `viz.json` files again. Findings gain the kinds never-see and must-see.
- _(patch)_
  READMEs rewritten against the current API (`Actor({...})`, `m.on(state, { event, to, handler })`, `VirtualClock()`, `setTimeout(ms, { cb, signal })`, `on("change", { fn })`); every README `ts` snippet now typechecks in `docs:check`. Core README gains "See your machine" (`@mantaq/inspect` Vite plugin) and the agent-skill install line. Packages declare `homepage`, `repository`, `bugs` and `keywords`.

## 0.8.0

<sub>2026-11-07</sub>

- _(minor)_ `<Machine>` shows a one-line findings summary; the findings are marked on the states.

## 0.7.0

<sub>2026-11-07</sub>

- _(minor)_
  The machine document records each machine's declared `outputs` (format version 10). Documents from older versions are refused; regenerate them.
- _(minor)_ `<Machines pages>` draws every machine and the events that link them.
- _(patch)_ `machineFindings` lists each design finding with its kind, state and the event path that reaches it.

## 0.6.1

<sub>2026-11-07</sub>

- _(patch)_
  Fuzzer: the loop operator repeats the whole cycle that changed context (`submit, rejected`), not only its last step, so counters bumped by a round trip are reached. Kept sequences are shrunk until no step can go.
- _(patch)_
  `?machine=<id>&run=<name>` opens a recorded run by name, and clicking a run puts that link in the address bar. An unknown name shows a notice instead of silently opening the start.

## 0.6.0

<sub>2026-11-06</sub>

- _(minor)_ Publish machine pages from Astro: `mantaqViz` from `@mantaq/inspect/astro` and `<Machine src>`.
- _(patch)_ Document the Astro integration in the README.

## 0.5.2

<sub>2026-11-06</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.6.0

## 0.5.1

<sub>2026-11-05</sub>

- _(patch)_ The live page redraws when a `__runs__/*.json` file changes, so re-recorded test runs show up without a save.

## 0.5.0

<sub>2026-11-05</sub>

- _(minor)_
  `vite build` with `mantaqViz` writes the live page as a static site (`index.html`, `viz.json` and a script under `base`).
- _(minor)_
  `tests` takes named runs (`{ name, steps }[]`) instead of bare step lists, and they show up as `machine.runs`. `inspectModule` reads recorded runs from `__runs__/*.json` next to the machine file, drops internal events a replay already produces, and drops runs that replay to a different end state with a warning. Breaking: wrap each step list in `{ name, steps }`.
- _(minor)_
  Add `recordRuns(factory)` (`@mantaq/inspect/record`) for vitest. Wrap a machine factory in a test file and each passing test is recorded to `__runs__/<test file>.json` next to it, where `inspectModule` picks it up as a named run. With `CI` set, a stale file fails the test. `vitest` is an optional peer dependency.
- _(patch)_
  The viz document (schema v9) carries named `runs` per machine, and the live page lists them in a Runs section. Clicking a run replays its steps on the actor and updates the shareable `?step=` link. Pages without a live driver show no Runs section.

## 0.4.0

<sub>2026-11-05</sub>

- _(minor)_
  Add `expectNoDesignErrors` for tests: it fails on handlers that throw under fuzzing, effects that send an event their state does not handle, and declared states no path leads to. `designErrors` and `unreachableStates` are exported for custom checks.
- _(minor)_
  Add `expectReached` and `expectAllStatesReached` for tests: they fail when fuzzing or your example `tests` never visited the listed states or took the listed transitions. `missedReach` and `reachedStates` are exported for custom checks.
- _(minor)_
  `fuzz()` accepts `initial` sequences that seed its corpus, and `inspect()` passes your example `tests` as that starting corpus.
- _(minor)_
  Remove the `mantaq-inspect` CLI, its `--json` and static HTML export, the `htmlPage` export and the `./live-embedded` export. For the viz document, call `inspect` and `toVizMachine` from the API. Use the Vite plugin (`@mantaq/inspect/vite`) for the visualizer and `expectNoDesignErrors` in tests to gate on design errors.
- _(patch)_ State nodes show their effects as chips, and effects no longer draw self-loop edges.
- _(patch)_ Document `expectNoDesignErrors`, `expectReached` and `expectAllStatesReached` in a vitest suite.
- _(patch)_
  The viewer drops its always-on legend and fuzz note and links to the visualizer docs page instead. The `STRUCTURE_BANNER` and `FUZZ_NOTE` exports from `@mantaq/viz/viewer` are removed.

## 0.3.0

<sub>2026-11-04</sub>

- _(minor)_
  `mantaq-inspect --live` writes a standalone HTML page that drives the real machines offline: the machine files and the driver are bundled in with Vite.

## 0.2.3

<sub>2026-11-03</sub>

- _(patch)_
  The JSDoc above `m.effect(...)` becomes the doc of the state's effect edge, and the walkthrough shows it under "Entering <state> runs".

## 0.2.2

<sub>2026-11-03</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.5.3

## 0.2.1

<sub>2026-11-03</sub>

- _(patch)_ README: separate the static walk (nothing runs) from the live page (steps run the real actor).

## 0.2.0

<sub>2026-11-02</sub>

- _(minor)_
  States, events and edges carry a `doc` field (schema v8): `@mantaq/inspect` reads the
  leading JSDoc of `state(...)` / `event(...)` declarations and of `m.on` / `m.onAny`
  calls, and the viewer panel shows it for the current state and each next step.
- _(minor)_
  `mantaq inspect --check` exits 1 when the analysis reports design errors or warnings, including fuzz handler errors, so it can gate CI.
- _(minor)_
  `mantaq inspect --config FILE --mode MODE` loads the files with your project's Vite config, so env, aliases and plugins resolve as they do in your app. A file that fails to load now makes the CLI exit 1.
- _(minor)_
  The Vite plugin page now runs your machines for real: send inputs, advance the virtual clock and step back, with the walk kept in the URL and replayed on the new code when you save.
- _(patch)_ README: export factories so `mantaq-inspect` can fuzz them; links the new "Machines in an application" guide.

## 0.1.0

<sub>2026-11-01</sub>

- _(minor)_
  First public release. `@mantaq/viz` draws and walks a machine from a versioned
  JSON document; `@mantaq/inspect` turns a machine into that document and ships the
  `mantaq-inspect` CLI and a Vite plugin (`@mantaq/inspect/vite`).
