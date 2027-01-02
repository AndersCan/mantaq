/**
 * Viz document schema. Bump `VIZ_SCHEMA_VERSION` on any breaking change.
 * Everything not observable at runtime is `null`, never guessed.
 */
export const VIZ_SCHEMA_VERSION = 21;

/**
 * Edge source of an `onAny` registration: any non-final state of the machine,
 * or `region.*` inside a region. Never listed in `states`.
 */
export const ANY_STATE = "*";

/** Region prefix of a state id (`""` at the root). */
export function scopeOf(id: string): string {
  const cut = id.lastIndexOf(".");
  return cut === -1 ? "" : id.slice(0, cut);
}

/** The actor map names of a machine (`VizMachine.maps`). */
export interface ActorMaps {
  maps: ReadonlyArray<string>;
}

/** The actor map a state id sits in: its region scope is the map or lies below it. undefined = in no map. */
export function actorMapOf(id: string, options: ActorMaps): string | undefined {
  const scope = scopeOf(id);
  return options.maps.find((map) => scope === map || scope.startsWith(`${map}.`));
}

/** Why a group name is not allowed, or undefined when it is: a name is not empty and has no `.`. */
export function groupNameProblem(group: string): string | undefined {
  if (group === "") return "empty group name";
  if (group.includes(".")) return `group name ${JSON.stringify(group)} contains "."`;
  return undefined;
}

export function isAnyState(id: string): boolean {
  return id === ANY_STATE || id.endsWith(`.${ANY_STATE}`);
}

/** True when `stateId` is one of the states an `anyId` source stands for. */
export function coveredByAny(anyId: string, stateId: string): boolean {
  return isAnyState(anyId) && !isAnyState(stateId) && scopeOf(anyId) === scopeOf(stateId);
}

export interface VizCoverage {
  hits: number;
}

/** An effect a state runs on entry. Effects never transition; the events they send do. */
export interface VizEffect {
  name: string;
  /** Event ids from the effect's `sends` declaration. null = not declared. */
  sends: string[] | null;
  /** `withTimeout` calls in the effect's options, read from source: the event each sends and its length in ms. Only lengths that are number literals (or a `const` of one). Omitted = none read. */
  timeouts?: { event: string; ms: number }[];
}

export interface VizState {
  /** Path-prefixed id, e.g. `payment` or `region1.childA`. */
  id: string;
  label: string;
  /** Region path this state belongs to, or null for the root machine. */
  region: string | null;
  /** True for the root's start state and each region's. */
  initial: boolean;
  final: boolean;
  /** Effects this state runs on entry, in registration order. */
  effects: VizEffect[];
  /** Visits in the supplied run (history or fuzz corpus replay). null = no run. */
  coverage: VizCoverage | null;
  /** Visits by the supplied test sequences. null = no tests supplied. */
  tested: VizCoverage | null;
  /** Leading JSDoc of the `state(...)` declaration. null = undocumented or AST not run. */
  doc: string | null;
  /** Name from the `@group` tag of the `state(...)` declaration: the viewer can fold the group's states into one node. Viewer-only, the runtime never sees it. Omitted = ungrouped. */
  group?: string;
}

export interface VizEvent {
  id: string;
  internal: boolean;
  /** Leading JSDoc of the `event(...)` declaration. null = undocumented or AST not run. */
  doc: string | null;
  /** Payload fields from the event's payload type. null = no payload, not an object type, or source not analyzed. */
  payload: VizField[] | null;
}

/** How the live page asks for a field. */
export type VizFieldInput = "text" | "number" | "choice" | "json";

/** One top-level field of a context or payload object type, read by the type checker. */
export interface VizField {
  name: string;
  /** `checker.typeToString` of the non-nullable field type. */
  type: string;
  optional: boolean;
  /** JSDoc of the property. null = undocumented. */
  doc: string | null;
  input: VizFieldInput;
  /** Literal values for `choice`; empty otherwise. */
  choices: VizJson[];
  /** Value the form starts with: the property's `@example` when it fits, else the type's first sample. */
  sample: VizJson;
}

/**
 * `stay`: the event was handled but the state did not change. Declared by a
 * registration without `to`, or observed while fuzzing.
 */
export type VizEdgeKind = "initial" | "transition" | "effect" | "stay";

/**
 * `declared`: from the builder's `to` list, so the type checker vouches for it.
 * `probe`: an actor without declarations, found by synthetic traversal.
 * `fuzz`: observed only while fuzzing.
 */
export type VizEdgeOrigin = "declared" | "probe" | "fuzz";

export interface VizLocation {
  /** POSIX path relative to the analysis root. */
  file: string;
  /** 1-based. */
  line: number;
  /** 1-based. */
  column: number;
}

/** Where a handler return path goes. `stay` = no `state` in the result. */
export type VizBranchTarget =
  | { kind: "state"; state: string }
  | { kind: "stay" }
  | { kind: "unresolved"; text: string };

export interface VizBranch {
  /** Source text of each condition on the path, outermost first; `!(...)` = else side. */
  conditions: string[];
  target: VizBranchTarget;
}

/** `payload.amount > 50000` style comparison against a literal, for search guidance. */
export interface VizComparison {
  source: "payload" | "context";
  /** Dotted path below payload / context, e.g. `result.reservationId`. */
  path: string;
  operator: "<" | "<=" | ">" | ">=" | "===" | "!==" | "==" | "!=";
  literal: number | string | boolean;
}

/**
 * Static reading of the handler behind an edge (TypeScript compiler API).
 * Annotates runtime edges; never creates them.
 */
export type VizExplanation =
  | {
      status: "analyzed";
      location: VizLocation;
      registration: "on" | "onAny";
      branches: VizBranch[];
      payloadReads: string[];
      contextReads: string[];
      contextWrites: string[];
      /** Reads `<actor>.state`: target depends on live state, which probing cannot see. */
      readsActorState: boolean;
      comparisons: VizComparison[];
      literals: Array<number | string>;
    }
  | {
      status: "not_analyzed";
      location: VizLocation | null;
      reason: string;
      /** First lines of the source, when there is any. */
      snippet: string | null;
    };

export interface VizEdge {
  id: string;
  from: string;
  /** Event id; empty string for the initial edge. */
  event: string;
  /** null = handler target depends on payload or context (undetermined). */
  to: string | null;
  kind: VizEdgeKind;
  origin: VizEdgeOrigin;
  emits: string[];
  /** Sample-context names under which this edge was observed. */
  contexts: string[];
  /** null = no handler behind this edge (initial, effect) or analysis not run. */
  explanation: VizExplanation | null;
  /** Leading JSDoc of the `.on` link (`m.state(s).on` / `m.any().on`). null = undocumented, no handler, or AST not run. */
  doc: string | null;
  /** Times taken in the supplied run (history or fuzz corpus replay). null = no run. */
  coverage: VizCoverage | null;
  /** Times taken by the supplied test sequences. null = no tests supplied. */
  tested: VizCoverage | null;
}

/** A named example run: the steps a test took from a fresh actor. */
export interface VizRun {
  name: string;
  steps: VizStep[];
}

export interface VizMachine {
  id: string;
  initial: string | null;
  /** Region paths, sorted. Empty for flat machines. */
  regions: string[];
  /** Actor map names, sorted. Each one is also in `regions`; its states are those of one child. Empty = none. */
  maps: string[];
  /** Names of other machines the factory returned next to the actor. Each one is also in `regions`, with its states; never in `maps`. Empty = none. */
  actors: string[];
  states: VizState[];
  events: VizEvent[];
  /** Declared output event ids, sorted. Empty = none declared. */
  outputs: string[];
  /** Declared output event ids of each region (by path) and actor map child (by map name), each sorted. Parts that declare none are left out; the root's are in `outputs`. */
  partOutputs: Record<string, string[]>;
  /** Fields of the actor's context type. null = not an object type, or source not analyzed. */
  context: VizField[] | null;
  /** Fields of the context type of each returned actor, by its name (the result's key beside `.actor`). Actors with no context type are left out; the machine's own is `context`. */
  partContext: Record<string, VizField[]>;
  edges: VizEdge[];
  /** null = not fuzzed. */
  fuzz: VizFuzz | null;
  /** Named example runs, replayable on the live page. Empty = none supplied. */
  runs: VizRun[];
}

export type VizJson = null | boolean | number | string | VizJson[] | { [key: string]: VizJson };

/** Which actor a step goes to, or which actor moved. Omitted = the machine itself. */
export type VizActorRef = { region: string } | { map: string; key: string };

/** One input to a machine: an event (`send` for inputs, `inject` for internal) or a clock advance. */
export type VizStep =
  | { kind: "event"; event: string; payload: VizJson; actor?: VizActorRef }
  | { kind: "advance"; ms: number };

/**
 * What one step did: the actor moved, handled it without moving, or had no handler.
 * `missing`: the step's actor does not exist (no such region, or a child that was removed).
 */
export type VizLiveOutcome = "transition" | "stay" | "ignored" | "missing";

/** Why a part did not take a message: it has no handler for it in its state. */
export type VizDropReason = "noHandler";

/** A message one part sent another during a step. The receiver is the step entry's `actor` (omitted = the machine), the event its `event`. */
export interface VizMessage {
  /** "" = the machine itself; else the region path, map name or returned machine's name, as the diagram names parts. null = no part is known to have sent it (app code, a timer, or a part sending itself). */
  sender: string | null;
  /** null = taken. */
  dropped: VizDropReason | null;
  /** What the message carried, as JSON; omitted when it had none or it is not serializable. */
  payload?: VizJson;
}

export interface VizLiveStep {
  from: string;
  event: string;
  to: string;
  outcome: VizLiveOutcome;
  /** The region or map child that moved; omitted for the machine itself. `from` and `to` are then full ids ("upload.sendingPhoto"), "" when the outcome is `missing`. */
  actor?: VizActorRef;
  /** Names of the effects the step ran. */
  effects: string[];
  /** Output event ids the machine sent out during this step, in order. [] when none. */
  sent: string[];
  context: VizJson;
  /** Message of a handler that threw; null when none did. */
  error: string | null;
  /** Set when a part's `send` delivered this event during a step and it was not the step itself. A dropped one has outcome `ignored`. */
  message?: VizMessage;
}

/** Where the app takes one output: the machine it sends to, the event, and the line that does it. */
export interface VizOutputRoute {
  to: string;
  event: string;
  at: string;
}

/** Per machine id, per output id: its routes. A missing output id: nothing known. */
export type VizOutputRoutes = Record<string, Record<string, VizOutputRoute[]>>;

export interface VizLiveTimer {
  id: string;
  ms: number;
  deadline: number;
  eventName: string | null;
}

/** One child of an actor map, where it is now. */
export interface VizChild {
  map: string;
  key: string;
  /** Full state id, e.g. "photos.sendingPhoto". */
  state: string;
}

/** One live child of an actor map, as a driver reports it. */
export interface VizLiveChild extends VizChild {
  /** `steps.length` when the driver first saw this child. */
  since: number;
}

/** An actor map child that is gone: killed, replaced by a new child under its key, or reaped when it finished. */
export interface VizRemovedChild extends VizLiveChild {
  /** `steps.length` when the driver first saw it gone: the step that removed it is `steps[until - 1]`. */
  until: number;
}

/** Where a running actor is now: what anyone watching it can see. */
export interface VizActorState {
  state: string;
  /** Region path -> its current full state id ("upload" -> "upload.sendingPhoto"); {} without regions. Actor maps are not listed here; see `children`. */
  regions: Record<string, string>;
  /** Live actor map children: maps sorted by name, then in the map's key order. [] without maps. */
  children: VizChild[];
  context: VizJson;
  /** The current state's payload; null when it has none or is not serializable. */
  payload: VizJson;
}

/** Where a running actor is after the steps in `steps`, with what only the driver running it knows. */
export interface VizLiveState extends VizActorState {
  children: VizLiveChild[];
  /** Children that are gone, in the order they went; `state` is where each was when it went. Omitted: the driver does not report removals. */
  removed?: VizRemovedChild[];
  steps: VizStep[];
  last: VizLiveStep | null;
  /** Transitions an effect caused after the step's own one, sync or later, in order. */
  after: VizLiveStep[];
  timers: VizLiveTimer[];
  /** "held": effect bodies do not run; the Step tab names each waiting effect and the arrows that answer it. "real": they run. */
  effectMode: "held" | "real";
  /** Held effects of the active state still waiting for an answer (their state not left), in the order they started. [] in real mode. */
  waiting: string[];
}

/**
 * A running actor behind the viewer. JSON in, JSON out, so viz needs no core:
 * `@mantaq/inspect` implements it on the step function the fuzzer uses.
 */
export interface VizDriver {
  reset(): VizLiveState;
  step(step: VizStep): VizLiveState;
  /**
   * Outcome of each step from the current position, on a throwaway copy with effect bodies held;
   * the live actor is untouched. Entry i is null when the copy diverges from the live actor in the
   * state of the machine, a region, a returned machine or a map child, or in the machine's context, or
   * when the step throws in the driver itself. With `effectMode` "real", the payload and context of
   * every one of them are compared too.
   */
  dryRun?(steps: ReadonlyArray<VizStep>): Array<VizLiveStep | null>;
  /**
   * The state of a fresh actor (entry 0) and after each of `steps`, run on a throwaway copy with
   * effect bodies held; the live actor, its steps and its listener are untouched. Stops after a
   * step that throws.
   */
  dryWalk?(steps: ReadonlyArray<VizStep>): VizLiveState[];
  /** Called with the new state whenever the actor changes outside step()/reset() (an async effect result). */
  listen?(onChange: (state: VizLiveState) => void): void;
  /**
   * Set when the driver reports a run it does not control (a watch, ADR 0007): the steps the
   * actor took so far. The viewer sends nothing to such a driver; `step` only replays these.
   */
  watched?(): ReadonlyArray<VizStep>;
}

/**
 * What a watched app sends (ADR 0007). `open` comes first on every connection and carries the
 * document; then one `step` per synchronous turn of a machine. `last: null`: the machine's state
 * changed in a turn with no step (a child joined or left, an effect wrote context).
 */
export type VizWatchMessage =
  | { kind: "open"; viz: VizDocument }
  | {
      kind: "step";
      /** A `VizMachine.id` of the open's document. */
      machine: string;
      last: VizLiveState["last"];
      after: VizLiveStep[];
      state: VizActorState;
    };

export interface VizFuzzSequence {
  /** Shrunk replayable sequence, starting from a fresh actor. */
  steps: VizStep[];
  /** Coverage features this sequence was kept for, e.g. `edge:a>go>b`; also `never:<state>:<i>` and `must:<state>:<i>` when the machine file has expectations. */
  discovered: string[];
}

/** A handler that threw: the actor entered its error state. */
export interface VizFuzzError {
  from: string;
  event: string;
  message: string;
  steps: VizStep[];
}

/** An expectation from the machine file that fuzzing broke. */
export interface VizFailedExpectation {
  kind: "neverSee" | "mustSee";
  /** Top-level state id the expectation is written on. */
  state: string;
  /** The context as written, printed: {"address":""}. */
  match: string;
  /** neverSee: shrunk steps from a fresh actor that reach it ([] = the initial context). mustSee: null. */
  steps: VizStep[] | null;
}

/** A rule the machine file writes for a state, and whether fuzzing kept it. */
export interface VizExpectation {
  kind: "neverSee" | "mustSee";
  /** Top-level state id the rule is written on. */
  state: string;
  /** The context as written, printed: {"role":"member"}. */
  match: string;
  /** neverSee: no fuzz run reached it. mustSee: some fuzz run reached it. */
  held: boolean;
}

/** A message one machine sent another while fuzzing, and the arrow that took it. The board draws it as a dotted line. */
export interface VizFuzzMessage {
  /** State the sender was in when its wire sent it: a root state id, or a returned machine's prefixed id ("stock.holding"). */
  from: string;
  /** Event the receiver got; a wire may send another event than the output it heard. */
  event: string;
  /** Source of the receiver's arrow that took it: a state id ("payment.ready"), or "payment.*" / "*" when an `onAny` handler took it. */
  to: string;
}

export interface VizFuzz {
  seed: number;
  iterations: number;
  corpus: VizFuzzSequence[];
  errors: VizFuzzError[];
  /** [] = none written, or all held. Order: machine state order, neverSee before mustSee, then as written. */
  failedExpectations: VizFailedExpectation[];
  /** Every rule the machine file writes, checked by this run. Same order as failedExpectations: machine state order, neverSee before mustSee, then as written. [] = none written. */
  expectations: VizExpectation[];
  /** Messages between the machine and the machines its factory returns next to it or in its maps, taken in the replayed corpus. One a region sends is noted under the part that caused it or last moved in the step, or left out when there is none. Sorted by from, event, to; no duplicates. [] = none seen. */
  messages: VizFuzzMessage[];
}

export interface VizDocument {
  schemaVersion: typeof VIZ_SCHEMA_VERSION;
  machines: VizMachine[];
}
