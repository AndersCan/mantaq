# @mantaq/watch

Shows a running Mantaq app on a web page: where each watched machine is now, and every step it takes. The page only reads; it cannot send the app anything.

Watching is opt-in and changes nothing an actor does. `watch()` listens to your actors through core's `on` hooks and actor maps' `spawn` and `remove` events, and gives each connected page a stream of JSON messages. Your server carries them; you pick what app data leaves the process.

## Install

```sh
npm install @mantaq/watch @mantaq/viz
npm install -D @mantaq/inspect
npx mantaq-viz src/pr-tracker.ts > viz.json
```

`@mantaq/viz` draws the page. `mantaq-viz` (from `@mantaq/inspect`) writes the diagram of the machines a file exports. Write `viz.json` again when a machine changes: the page reports a state its diagram does not have.

## Serve a page

A plain Node server for a pull request tracker: a machine with one child actor per open pull request in an actor map. The page is at `/` and the stream at `/watch`.

<!-- docs-check: skip -->

```ts
// server.ts
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { PAGE_STYLESHEETS, pageHtml, parseViz } from "@mantaq/viz";
import { type Share, sseText, vizJson, watch } from "@mantaq/watch";
import { prTracker } from "./pr-tracker.ts";

const read = (file: string) => readFileSync(fileURLToPath(import.meta.resolve(file)), "utf8");
const [issues, viz] = parseViz(read("./viz.json"));
if (viz === undefined) throw new Error(`viz.json: ${issues[0]?.message}`);
const made = prTracker.create(); // the app sends to made.actor as before
// The tracker's counts leave the process; error text, which can quote the code host's replies, does not.
const share: Share = (value, at) => (at.field === "context" ? vizJson(value) : null);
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

## What leaves the process

Always: the diagram of the watched machines (without runs and fuzz results), state, event, effect and output names, and actor map keys.

Only through `share(value, at)`: a context, a state's payload, an error's text. `at` is `{ machine, actor?, field: "context" | "payload" | "error" }`. Return the JSON to send, or `null` to send nothing. `vizJson(value)` turns any value into JSON, so `share: (value) => vizJson(value)` shares everything. Without `share`, nothing is shared: the page shows states and steps, and an error reads "The app does not share error text.".

Never: event payloads.

## API

- `watch({ viz, machines, share? })`: `Either<VizIssue[], Watch>`. `machines` maps a machine id in `viz` to what its `create()` returned; regions, actor maps and other actors returned beside `actor` are watched too. A key that names no machine in `viz` is refused, and nothing is watched.
- `Watch.connect(send)`: sends `send` every message until the returned function runs. A `send` that throws drops only its connection.
- `Watch.dispose()`: stops watching; the machines run on.
- `sseText(message)`: one message as server-sent event text (`data:` lines).
- `observe(made, hooks)`: the lower layer `watch` and `@mantaq/inspect` share. It reports each part's steps as they happen.

## Limits

- Anyone who can open the stream sees what you share: put the routes behind your own auth.
- Context an effect writes without a step is sent with that machine's next step.
- Timers are not sent.
- A half-open connection looks idle.
