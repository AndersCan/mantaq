# 0007. A running app is watched through the driver

Status: accepted. Amends ADR 0003 (rejected option "recorded traces") and vision.md (visualizer code is opt-in).

## Context

The viewer walks an actor it builds itself, in the browser, on a `VirtualClock` (ADR 0003). An app that already runs,
such as a pool or a map with one child per pull request, cannot be opened: its actors live in another process, on real
time. Core already reports each transition, error and output per actor (`packages/core/src/actor-internal.ts:15-27`),
and the live driver already turns those reports into `VizLiveState` (`packages/inspect/src/drive/drive.ts:289-520`).
Actor maps announce nothing, so the driver patches `spawn` and `kill` to see children.

## Decision

1. One way to watch an actor. `observe` in `@mantaq/watch` subscribes to core's `on` for each part (root, regions,
   other actors, map children). The live driver and `watch()` are both built on it, and inspect depends on watch.
2. Actor maps announce `spawn` and `remove` through `on`, the way an actor announces its own changes. Nothing patches
   an app's objects.
3. `watch({ viz, machines })` turns what it sees into messages: `open` (the document), then one `step` for each
   synchronous turn of a machine. The transport is the app's. `share` decides which data leaves the process: context,
   payload and error text. By default none does. What always leaves: the document of the watched machines (without
   runs or fuzz results), state, event, effect and output names, and actor map keys.
4. In the page, a driver plays the received messages back through `VizDriver`. A received step is taken like a
   clicked one, so the step list, Back and child rows work unchanged. `VizDriver.watched()` is public: it tells the
   viewer the driver reports a run it does not control, and the viewer then offers nothing to send.
5. Watching is not behavior: it changes nothing an actor does. vision.md now says visualizer code is opt-in.

## Rejected options

- **The page sends events.** A second way to drive the app, and a door into it.
- **Steps from core's `change`.** It fires on top of each step, and a diff of snapshots guesses the event.
  `change` only marks that a turn without a step moved the state.
- **A watch-only viewer.** Two step lists to keep alike, when the driver seam already fits.
- **viz opens the transport.** viz stays a reader; the connection is a parameter.

## Consequences

- ADR 0003 rejected recorded traces. A watch is one: the page replays steps the app took, not an actor. Its steps
  carry no payload, so a watch has no `?step=` link, no fork and no dry run. Back moves the reader, never the app.
- The diagram is the document the app was started with. A state the diagram lacks is reported on the page.
- A page shows the steps since it connected. A half-open connection looks idle; a keepalive comment stops proxies
  from closing a quiet stream.
- Context written by an effect without a step is sent with that machine's next turn. Timers are not sent.
