# @mantaq/viz

Draws a Mantaq machine in the browser and lets you walk it. Input is a viz document: versioned, deterministic JSON. `@mantaq/inspect` makes one from your machine; this package only reads it, and runs nothing.

- `@mantaq/viz`: the document. Types, `parseViz` / `validateViz` (untrusted JSON → `Either<VizIssue[], VizDocument>`, every issue with its path), `serializeViz`, and the walk (`movesFrom`, …). No DOM.
- `@mantaq/viz/viewer`: `mountViewer(root, document)` / `mountVizText(root, { source, text })` to embed it in a page, plus `@mantaq/viz/viewer.css`.

Most apps never import this package directly: add the [`@mantaq/inspect`](https://www.npmjs.com/package/@mantaq/inspect) Vite plugin and open `/__mantaq/` on your dev server (`npx vite` or `npm run dev`).

## Embed the viewer

```sh
npm install @mantaq/viz
```

```ts
import { mountVizText } from "@mantaq/viz/viewer";
import "@mantaq/viz/viewer.css";

const root = document.getElementById("viz");
if (root) {
  const text = await (await fetch("/viz.json")).text(); // a document from @mantaq/inspect
  mountVizText(root, { source: "/viz.json", text });
}
```

`mountVizText` validates the JSON and lists every issue in place of the diagram when it is not a current viz document. `mountViewer(root, document)` takes an already-parsed document.

The viewer shows one machine: the `machine` option picks it (default, and for an unknown id: the first in the document).

## A page from any server

`@mantaq/viz/page.js` is one browser script with every dependency inside it and no CSS. `pageHtml` writes the page it runs in, so a server needs no bundler:

```ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PAGE_STYLESHEETS, pageHtml } from "@mantaq/viz";

const read = (file: string) => readFileSync(fileURLToPath(import.meta.resolve(file)), "utf8");
const css = { text: PAGE_STYLESHEETS.map(read).join("\n") };
const page = pageHtml({ source: { viz: "/viz.json" }, script: { url: "/page.js" }, css });
// Send `page` at `/`, read("@mantaq/viz/page.js") at `/page.js`, and the document at `/viz.json`.
```

- `source`: `{ viz: url }` fetches a document (from `mantaq-viz` in `@mantaq/inspect`) and draws it. `{ watch: url }` opens a server-sent events stream from [`watch()`](#watch-a-running-app) and shows the running app.
- `script`: `{ url }` links `page.js`; `{ text }` inlines it.
- `css`: `{ urls }` links the URLs where you serve the `PAGE_STYLESHEETS` files; `{ text }` inlines them.
- `title`: default `"mantaq viz"`.

A failed fetch shows its error in place of the diagram; a lost stream shows a status line above it. In a bundled app, `mountWatch(root, { connection: sseConnect(url, { EventSource }), now: () => new Date() })` from `@mantaq/viz/watch` does the same as a `watch` page.

## Watch a running app

Shows a running Mantaq app on a web page: where each watched machine is now, and every step it takes. The page only reads; it cannot send the app anything.

Watching is opt-in and changes nothing an actor does. `watch()` listens to your actors through core's `on` hooks and actor maps' `spawn` and `remove` events, and gives each connected page a stream of JSON messages. Your server carries them; you pick what app data leaves the process.

### Install

```sh
npm install @mantaq/viz
npm install -D @mantaq/inspect
npx mantaq-viz src/pr-tracker.ts > viz.json
```

This package draws the page. `mantaq-viz` (from `@mantaq/inspect`) writes the diagram of the machines a file exports. Write `viz.json` again when a machine changes: the page reports a state its diagram does not have.

### Serve a page

A plain Node server for a pull request tracker: a machine with one child actor per open pull request in an actor map. The page is at `/` and the stream at `/watch`.

<!-- docs-check: skip -->

```ts
// server.ts
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import {
  PAGE_STYLESHEETS,
  type Share,
  pageHtml,
  parseViz,
  sseText,
  vizJson,
  watch,
} from "@mantaq/viz";
import { prTracker } from "./pr-tracker.ts";

const read = (file: string) => readFileSync(fileURLToPath(import.meta.resolve(file)), "utf8");
const [issues, viz] = parseViz(read("./viz.json"));
if (viz === undefined) throw new Error(`viz.json: ${issues[0]?.message}`);
const made = prTracker.create(); // the app sends to made.actor as before
// The tracker's counts leave the process; error text, which can quote the code host's replies, does not.
const share: Share = (value, origin) => (origin.field === "context" ? vizJson(value) : null);
const [refused, watched] = watch({ viz, machines: { prTracker: made }, share });
if (watched === undefined) throw new Error(refused[0]?.message);
const css = { text: PAGE_STYLESHEETS.map(read).join("\n") };
const page = pageHtml({ source: { watch: "/watch" }, script: { url: "/page.js" }, css });
const script = read("@mantaq/viz/page.js");

createServer((request, response) => {
  if (request.url === "/")
    return void response.writeHead(200, { "content-type": "text/html" }).end(page);
  if (request.url === "/page.js")
    return void response.writeHead(200, { "content-type": "text/javascript" }).end(script);
  if (request.url !== "/watch") return void response.writeHead(404).end();
  response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  const ping = setInterval(() => response.write(": ping\n\n"), 15_000); // keeps proxies from closing it
  const stop = watched.connect((message) => response.write(sseText(message)));
  request.on("close", () => (clearInterval(ping), stop()));
}).listen(8080);
```

- `/` sends the page `pageHtml` writes: `@mantaq/viz/page.js` as its script and the `PAGE_STYLESHEETS` files inlined.
- `/watch` is a server-sent events stream. `connect` sends the `open` message (the diagram), then where each machine is, then each step. Stop the connection when the request closes. The `: ping` comment line keeps proxies from closing a quiet stream.
- The page shows the steps since it connected. One machine opens in the viewer; several open on the board.

The full example, with a test that runs it end to end, is [`packages/examples/pr-tracker`](https://github.com/AndersCan/mantaq/tree/main/packages/examples/pr-tracker).

### What leaves the process

Always: the diagram of the watched machines (without runs and fuzz results), state, event, effect and output names, and actor map keys.

Only through `share(value, origin)`: a context, a state's payload, an error's text. `origin` is `{ machine, actor?, field: "context" | "payload" | "error" }`. Return the JSON to send, or `null` to send nothing. `vizJson(value)` turns any value into JSON, so `share: (value) => vizJson(value)` shares everything. Without `share`, nothing is shared: the page shows states and steps, and an error reads "The app does not share error text.".

Never: event payloads.

### API

- `watch({ viz, machines, share? })`: `Either<VizIssue[], Watch>`. `machines` maps a machine id in `viz` to what its `create()` returned; regions, actor maps and other actors returned beside `actor` are watched too. A key that names no machine in `viz` is refused, and nothing is watched.
- `Watch.connect(send)`: sends `send` every message until the returned function runs. A `send` that throws drops only its connection.
- `Watch.dispose()`: stops watching; the machines run on.
- `sseText(message)`: one message as server-sent event text (`data:` lines).
- `observe(made, hooks)`: the lower layer `watch` and `@mantaq/inspect` share. It reports each part's steps as they happen.

### Limits

- Anyone who can open the stream sees what you share: put the routes behind your own auth.
- Context an effect writes without a step is sent with that machine's next step.
- Timers are not sent.
- A half-open connection looks idle.

## Walking the graph

What each mark means and how to walk it: [How the visualizer works](https://anderscan.github.io/mantaq/guides/visualizer/). Without a `driver` the viewer draws the diagram and Details; nothing can be sent.

**Live** (`mountViewer(root, doc, { driver })`, or the `@mantaq/inspect` Vite page): steps run the real actor through `createDriver` from `@mantaq/inspect/drive`. Effects are held, except the initial state's, which core runs while the actor is built. `VizLiveState` carries what the panel shows: `effectMode`, `waiting`, `payload`, `context`, `timers` and `after` (results an effect sends back later, offered through the driver's optional `listen(onChange)`).

## Schema

`VizDocument { schemaVersion, machines: VizMachine[] }`, where `schemaVersion` is `VIZ_SCHEMA_VERSION` from `src/schema.ts`; keys sorted, two-space indent. Types in `src/schema.ts`.

| field                 | meaning                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `machine.states[]`    | `id` (region-prefixed `region.state`), `region`, `initial`, `final`, `effects` (`[{ name, sends }]` run on entry, registration order; `sends`: declared event ids, `null` = not declared), `coverage` (`null` = no run, else `{ hits }`), `doc` (leading JSDoc of the `state(...)` declaration, `null` = undocumented or AST not run)                                                       |
| `states[].group`      | name from the `@group` tag of the `state(...)` declaration; omitted = ungrouped. Viewer-only. Not empty, no `.`, all states of a group in one region scope, never in an actor map                                                                                                                                                                                                           |
| `edge.from`           | a state id, `__initial__`, or `*` (`region.*` in a region): an `m.any().on` registration, meaning any non-final state. `*` is never in `states`; a `stay` from `*` has `to: "*"`                                                                                                                                                                                                            |
| `machine.context`     | fields of the context type (same shape as `events[].payload`); `null` = not an object type or not analyzed                                                                                                                                                                                                                                                                                  |
| `machine.outputs`     | declared output event ids, sorted; empty = none                                                                                                                                                                                                                                                                                                                                             |
| `machine.partOutputs` | declared output event ids of each region (by path) and actor map child (by map name), each sorted; parts with none are left out                                                                                                                                                                                                                                                             |
| `machine.events[]`    | `id`, `internal`, `payload` (fields of the payload type: `name`, `type`, `optional`, `doc`, `input`, `choices`, `sample`; `null` = none or not analyzed), `doc` (leading JSDoc of the `event(...)` declaration, `null` = none)                                                                                                                                                              |
| `edge.kind`           | `initial` · `transition` · `effect` (state runs effects on entry) · `stay` (handled, no state change: a registration without `to`, or observed while fuzzing)                                                                                                                                                                                                                               |
| `edge.to`             | `null` = **undetermined**: only for actors that carry no `to` declarations                                                                                                                                                                                                                                                                                                                  |
| `edge.origin`         | `declared` (builder `to`, vouched for by the type checker) · `probe` (synthetic traversal, undeclared actors) · `fuzz` (observed only while fuzzing)                                                                                                                                                                                                                                        |
| `edge.explanation`    | `null` (no handler: initial/effect, or AST not run) · `{ status: "analyzed", location, registration, branches, payloadReads, contextReads, contextWrites, readsActorState, comparisons, literals }` · `{ status: "not_analyzed", location, reason, snippet }`                                                                                                                               |
| `edge.doc`            | leading JSDoc of the `m.state(s).on` / `m.any().on` call behind the edge, or of the `.effect` calls of the state for an `effect` edge (joined in order); `null` = undocumented, no handler, or AST not run                                                                                                                                                                                  |
| `machine.runs[]`      | named example runs, replayable on the live page: `{ name, steps }`, each step an event (`{ kind: "event", event, payload }`) or a clock advance (`{ kind: "advance", ms }`). Empty = none supplied                                                                                                                                                                                          |
| `machine.fuzz`        | `null` or `{ seed, iterations, corpus: [{ steps, discovered }], errors: [{ from, event, message, steps }], failedExpectations, expectations: [{ kind, state, match, held }], messages: [{ from, event, to }] }`; `messages` are what one machine sent another, taken while fuzzing, and the board draws one labelled arrow each; every sequence is shrunk and replayable from a fresh actor |

Bump `VIZ_SCHEMA_VERSION` on any breaking change. The validator accepts only the current version.
