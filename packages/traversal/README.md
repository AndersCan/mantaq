# @mantaq/traversal

Graph extraction, traversal algorithms, and runtime coverage tracking for
[@mantaq/core](https://www.npmjs.com/package/@mantaq/core) actors.

Use it to:

- **Inspect** a state machine statically. Turn an actor into a
  `nodes`/`edges` graph of its states and transitions.
- **Reason** about that graph. Which states are reachable, what paths exist
  between two states, and whether any declared transition can never fire.
- **Verify** coverage at runtime. Wrap an actor so every visited state,
  fired transition, and executed effect is recorded as it runs.

All three pieces work on the same `ActorGraph` shape, so you can build the
graph once and walk it however your check needs.

## Install

```sh
npm install @mantaq/traversal
```

> Depends on `@mantaq/core` and `@mantaq/utils`; npm installs them with it.

## Building the graph

`buildGraph` walks an actor (and any nested regions) and returns an
`ActorGraph`:

```ts
import { Actor, state, event } from "@mantaq/core";
import { buildGraph } from "@mantaq/traversal";

const idle = state("idle")();
const running = state("running")();
const start = event("START")();

const actor = Actor({
  inputs: [start],
  states: [idle, running],
  initial: idle,
  setup: (m) => {
    m.state(idle).on(start, { to: [running], handler: () => ({ state: running }) });
  },
});

const graph = buildGraph(actor);
// graph.nodes: GraphNode[]   — one per declared state (+ an `__initial__` node)
// graph.edges: GraphEdge[]   — one per handler and target state (+ one from `__initial__`)
```

Each `GraphNode` carries `id`, `label`, `isActive`, `isFinal`, and
`isInitial`. Each `GraphEdge` carries `source`, `target`, `label` (the event
that triggers it), `isActive`, `isInternal`, and `isUndetermined`.

Targets come from each handler's `to` list. A handler without `to` gives an edge
from the state to itself with `isStay`. An edge is **undetermined** when the
actor carries no `to` lists at all, such as a hand-made one. `buildGraph` also
calls each handler with a sample context, but only to label its edges with the
contexts that reach them. The graph shows what can happen, not what did.

### Sampling contexts

Handlers may branch on context. Pass one or more named sample contexts to see
how the graph differs per context shape:

```ts
import { buildGraph } from "@mantaq/traversal";
import type { AnyActor } from "@mantaq/core";

declare const actor: AnyActor;

const graph = buildGraph(actor, {
  sampleContexts: {
    guest: { loggedIn: false },
    member: { loggedIn: true },
  },
});
```

Each context name is recorded on the relevant edges (`edge.contexts`), so you
can tell which branches belong to which context. With a single context, use
`sampleContext` instead.

### Constants

- `INITIAL_NODE_ID`. The synthetic id of the graph's entry node (the edge
  from it points to the actor's initial state).

## Walking the graph

The algorithms module operates on an `ActorGraph` and is pure. No actor
needed:

```ts
import {
  reachable,
  allPaths,
  findCycles,
  unreachableNodes,
  trappedNodes,
  shortestPath,
} from "@mantaq/traversal";
```

| Function                                | Returns                 | Use                                                   |
| --------------------------------------- | ----------------------- | ----------------------------------------------------- |
| `reachable(graph, { fromId, toId })`    | `boolean`               | Is `toId` reachable from `fromId`?                    |
| `allPaths(graph, { fromId, toId })`     | `string[][]`            | Every distinct path of node ids between two states.   |
| `findCycles(graph)`                     | `string[][]`            | Every cycle in the graph, as node-id loops.           |
| `unreachableNodes(graph, { fromId })`   | `string[]`              | Nodes no walk from `fromId` can ever reach.           |
| `trappedNodes(graph)`                   | `string[]`              | Nodes no walk from them can ever reach a final state. |
| `shortestPath(graph, { fromId, toId })` | `string[] \| undefined` | The fewest-edge path, or `undefined` if unreachable.  |
| `sendableEdges(graph)`                  | `GraphEdge[]`           | The edges an outside sender can take.                 |
| `coveringWalks(graph)`                  | `CoveringWalks`         | Event walks that take every sendable edge once.       |

A common check is "every declared state is reachable from the initial state":

```ts
import { INITIAL_NODE_ID, unreachableNodes } from "@mantaq/traversal";
import type { ActorGraph } from "@mantaq/traversal";

declare const graph: ActorGraph;

const dead = unreachableNodes(graph, { fromId: INITIAL_NODE_ID });
if (dead.length > 0) {
  throw new Error(`Unreachable states: ${dead.join(", ")}`);
}
```

## Tracking coverage at runtime

`instrument` wraps an actor so it records everything it does into a `History`.
The wrapped actor has the same surface as the original (`send`, `on`,
`snapshot`, `context`, `regions`, `inject`, `dispose`, `recover`, `settled`)
plus a `history` property.

The history starts with what happened before the call: the visit of the initial state and its effects, then the same for the state the actor is in now, if that is another one. Transitions between the two are not known. When an initial effect threw or rejected before the call, the effects are left out.

```ts
import { instrument } from "@mantaq/traversal";
import type { AnyActor } from "@mantaq/core";

declare const actor: AnyActor;

const wrapped = instrument(actor);
wrapped.send({ type: "START" });

const history = wrapped.history;
history.visitedStates(); // Set<string>  — every state the actor entered
history.firedTransitions(); // Set<string>  — "from:event" for each fired transition
history.effects(); // EffectRecord[] — effects executed per state
history.transitions(); // TransitionRecord[] — full from/event/to log
history.sends(); // { event: string }[] — every event sent in
history.entries(); // HistoryEntry[] — the raw, ordered record
```

`History` records state visits, transitions, effects, and sends.
An event that a handler ran on counts as a fired transition,
also when the actor stayed. A state in a region is named `region.state`. A step
that throws, the move to `__error` it causes, and `recover()` are not recorded. Call
`history.reset()` to reuse a wrapper across independent runs.

Combine static and runtime views to assert coverage. E.g. that every
reachable state in the graph was actually visited by a scenario:

```ts
import { buildGraph, INITIAL_NODE_ID, instrument } from "@mantaq/traversal";
import type { AnyActor } from "@mantaq/core";

declare const actor: AnyActor;
declare function runScenario(actor: { send(event: { type: string }): void }): void;

const graph = buildGraph(actor);
const wrapped = instrument(actor);
runScenario(wrapped); // exercise the actor

const visited = wrapped.history.visitedStates();
const missed = graph.nodes
  .map((node) => node.id)
  .filter((id) => id !== INITIAL_NODE_ID && !visited.has(id));
```

## Types

```ts
import type {
  ActorGraph,
  GraphNode,
  GraphEdge,
  StateVisit,
  TransitionRecord,
  EffectRecord,
  HistoryEntry,
} from "@mantaq/traversal";
```

`ActorGraph` is `{ nodes: GraphNode[]; edges: GraphEdge[] }`. See the package
source for the full field shapes.
