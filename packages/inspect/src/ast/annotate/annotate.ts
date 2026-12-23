import { actorMapOf, groupNameProblem, scopeOf } from "@mantaq/viz";
import type {
  ActorMaps,
  VizEdge,
  VizEffect,
  VizExplanation,
  VizField,
  VizJson,
  VizMachine,
  VizState,
} from "@mantaq/viz";
import type {
  AnalysisSource,
  FileRead,
  LoadedSource,
  LoadSourceOptions,
  Registration,
} from "../program.ts";
import { payloadFields, payloadSamples } from "../payloads.ts";
import { machineExports } from "../discover.ts";
import type { MachineExport } from "../discover.ts";
import { explainRegistration } from "../handler.ts";
import { loadSource } from "../program.ts";
import { Either } from "@mantaq/utils";

/** One explained registration, keyed the way runtime edges are: state + event. */
export interface HandlerSite {
  /** null = onAny, or a state name that is not a literal (see `unresolved`). */
  state: string | null;
  /** The state name is not a literal: this site is not an onAny and serves no state's arrows by fallback. */
  unresolved?: boolean;
  /** "" when the event is only known by `eventPattern`. */
  event: string;
  /** Regex source matching the events of a template-literal event type; null = exact `event`. */
  eventPattern: string | null;
  /** JSDoc of the event the registration names. null = undocumented. */
  eventDoc: string | null;
  explanation: VizExplanation;
  /** Leading JSDoc of the registration. null = undocumented. */
  doc: string | null;
}

/** The actor whose `setup` holds a site's registration; no entry when that is not known. */
const actorOf = new WeakMap<HandlerSite, NonNullable<Registration["actor"]>>();

/** Handlers and descriptions of one source file. */
interface FileDocs {
  sites: HandlerSite[];
  stateDocs: ReadonlyMap<string, string>;
  stateGroups: ReadonlyMap<string, string>;
  eventDocs: ReadonlyMap<string, string>;
  effectDocs: ReadonlyMap<string, ReadonlyArray<string>>;
  effectTimeouts: ReadonlyMap<string, { event: string; ms: number }[]>;
}

/** Everything annotation reads from one source file. */
export interface SourceDocs extends FileDocs {
  eventPayloads: ReadonlyMap<string, VizField[]>;
  /** Other files of the program that register handlers (a pool from a library), by file. */
  elsewhere: Array<FileDocs & { file: string; depth: number }>;
}

function sitesOf(options: { loaded: LoadedSource; read: FileRead }): HandlerSite[] {
  const { loaded, read } = options;
  return read.registrations.flatMap((registration): HandlerSite[] => {
    if (registration.event === null && registration.eventPattern === null) return [];
    const explanation = Either.from(() =>
      explainRegistration(registration, { checker: loaded.checker, root: loaded.root }),
    );
    const site: HandlerSite = {
      state: registration.state,
      unresolved: registration.unresolved,
      event: registration.event ?? "",
      eventPattern: registration.eventPattern,
      eventDoc: registration.eventDoc,
      doc: registration.doc,
      explanation: Either.getOrElse(explanation, {
        onLeft: (error): VizExplanation => ({
          status: "not_analyzed",
          location: null,
          reason: `analysis failed: ${String(error)}`,
          snippet: null,
        }),
      }),
    };
    if (registration.actor !== null) actorOf.set(site, registration.actor);
    return [site];
  });
}

function fileDocs(loaded: LoadedSource, read: FileRead): FileDocs {
  return {
    sites: sitesOf({ loaded, read }),
    stateDocs: read.stateDocs,
    stateGroups: read.stateGroups,
    eventDocs: read.eventDocs,
    effectDocs: read.effectDocs,
    effectTimeouts: read.effectTimeouts,
  };
}

function docsOf(loaded: LoadedSource): SourceDocs {
  return {
    ...fileDocs(loaded, loaded),
    eventPayloads: payloadFields(loaded),
    elsewhere: loaded.elsewhere.map((other) => ({
      file: other.file,
      depth: other.depth,
      ...fileDocs(loaded, other),
    })),
  };
}

/** Everything one type-check of a machine file yields. */
export interface ModuleAnalysis extends SourceDocs {
  payloads: Record<string, VizJson[]>;
  machines: MachineExport[];
}

/** Handlers, payload samples and machine exports of a file, from one TypeScript program. */
export function analyzeModule(
  source: AnalysisSource,
  options: LoadSourceOptions = {},
): Either<string, ModuleAnalysis> {
  return Either.chain(loadSource(source, options), {
    onRight: (loaded) =>
      Either.right({
        ...docsOf(loaded),
        payloads: payloadSamples(loaded),
        machines: machineExports(loaded),
      }),
  });
}

/** Region-prefixed ids (`region.state`) match registrations by their last segment. */
function localState(id: string): string {
  return id.slice(id.lastIndexOf(".") + 1);
}

function eventMatches(site: HandlerSite, event: string): boolean {
  return (
    site.event === event ||
    (site.eventPattern !== null && new RegExp(site.eventPattern).test(event))
  );
}

/** The state's name as written and each dotted suffix of it, longest first (a region prefix is dropped last). */
function stateNameCandidates(id: string): string[] {
  const parts = id.split(".");
  const suffixes = parts.map((_, index) => parts.slice(index));
  return suffixes.map((suffix) => suffix.join("."));
}

/** One arrow, and the machine it is drawn in. */
interface Arrow {
  edge: VizEdge;
  machine: VizMachine;
}

/** What `site.state` is called in the machine drawn: the prefix of the actor it can belong to. Undefined when the site cannot serve the arrow. */
function actorPrefix(site: HandlerSite, arrow: Arrow): string | undefined {
  const { from } = arrow.edge;
  const names = stateNameCandidates(from).filter((name) => (site.state ?? name) === name);
  const prefixes = names.map((name) => from.slice(0, from.length - name.length));
  const drawn = new Set(arrow.machine.states.map((state) => state.id));
  const states = actorOf.get(site)?.states ?? [];
  return prefixes.find((prefix) => states.every((name) => drawn.has(`${prefix}${name}`)));
}

/** The sites of the actor that owns the arrow, as far as the source tells: the one with exactly the states drawn beside it, then the one written in this machine. */
function ownersFirst(sites: ReadonlyArray<HandlerSite>, arrow: Arrow): ReadonlyArray<HandlerSite> {
  const { edge, machine } = arrow;
  const region = machine.states.find((state) => state.id === edge.from)?.region;
  const beside = machine.states.filter((state) => state.region === region).length;
  const sameStates = sites.filter((site) => actorOf.get(site)?.states?.length === beside);
  const fitting = sameStates.length === 0 ? sites : sameStates;
  const written = fitting.filter((site) => actorOf.get(site)?.machine === machine.id);
  return written.length === 0 ? fitting : written;
}

/** The registration that serves the arrow (the last one written wins), "ambiguous" when two actors of the file could own it. */
function siteFor(
  sites: ReadonlyArray<HandlerSite>,
  arrow: Arrow,
): HandlerSite | "ambiguous" | undefined {
  const { event } = arrow.edge;
  const matching = sites.filter(
    (site) =>
      site.unresolved !== true &&
      eventMatches(site, event) &&
      actorPrefix(site, arrow) !== undefined,
  );
  const owners = ownersFirst(matching, arrow);
  const named = owners.filter((site) => site.state !== null);
  const serving = named.length === 0 ? owners : named;
  const actors = new Set(serving.map((site) => actorOf.get(site)?.at));
  return actors.size > 1 ? "ambiguous" : serving.at(-1);
}

function eventDocFrom(options: { other: FileDocs; id: string }): string | null {
  const { other, id } = options;
  return (
    other.eventDocs.get(id) ??
    other.sites.find((site) => site.eventDoc !== null && eventMatches(site, id))?.eventDoc ??
    null
  );
}

interface MachineSource {
  file: string;
}

function severalActors({ from, event }: VizEdge, options: MachineSource): string {
  return `handlers for (${localState(from)}, ${event}) found in more than one actor of ${options.file}`;
}

/**
 * The one other file that registers (state, event), or why there is not exactly one.
 * Several files: the one nearest the machine file by imports wins, so a copied
 * draft is read instead of the original another file still imports.
 */
function elsewhereSite(
  arrow: Arrow,
  context: { docs: SourceDocs; file: string },
): { supplier: FileDocs; site: HandlerSite } | string {
  const { edge } = arrow;
  const found = context.docs.elsewhere.flatMap((other) => {
    const site = siteFor(other.sites, arrow);
    return site ? [{ file: other.file, depth: other.depth, site, supplier: other }] : [];
  });
  const nearest = Math.min(...found.map((entry) => entry.depth));
  const closest = found.filter((entry) => entry.depth === nearest);
  const [first, second] = closest;
  if (first && second === undefined) {
    const { site, supplier } = first;
    return site === "ambiguous" ? severalActors(edge, first) : { site, supplier };
  }
  const state = localState(edge.from);
  return first
    ? `handlers for (${state}, ${edge.event}) found in more than one file: ${closest.map((entry) => entry.file).join(", ")}`
    : `no m.state(${state}).on(${edge.event}) or m.any().on(${edge.event}) found in ${context.file}`;
}

/** Why an arrow is not analyzed when a loop over non-literal state names registers its event. */
function unresolvedReason(edge: VizEdge, sites: ReadonlyArray<HandlerSite>): string | undefined {
  const unresolved = sites.some(
    (site) => site.unresolved === true && eventMatches(site, edge.event),
  );
  if (!unresolved) {
    return undefined;
  }
  return `m.state(${localState(edge.from)}).on(${edge.event}) is registered in a loop over state names that are not literal types; give each state a literal name (a \`const\` initialized to a string literal, not a \`string\`-typed value) so the arrow gets its own handler`;
}

function explain(
  arrow: Arrow,
  context: { docs: SourceDocs; file: string },
): { explanation: VizExplanation | null; doc: string | null; supplier: FileDocs | null } {
  const { edge } = arrow;
  if (edge.kind === "initial") return { explanation: null, doc: null, supplier: null };
  if (edge.kind === "effect") {
    const docs = context.docs.effectDocs.get(localState(edge.from));
    return {
      explanation: null,
      doc: docs === undefined ? null : docs.join("\n\n"),
      supplier: null,
    };
  }
  const own = siteFor(context.docs.sites, arrow);
  if (own !== undefined && own !== "ambiguous") {
    return { explanation: own.explanation, doc: own.doc, supplier: null };
  }
  const other = own === "ambiguous" ? severalActors(edge, context) : elsewhereSite(arrow, context);
  if (typeof other === "string") {
    const reason = unresolvedReason(edge, context.docs.sites) ?? other;
    return {
      explanation: { status: "not_analyzed", location: null, reason, snippet: null },
      doc: null,
      supplier: null,
    };
  }
  return { explanation: other.site.explanation, doc: other.site.doc, supplier: other.supplier };
}

/**
 * One handler can serve several states (a pool's resize loop): keep, per edge,
 * the branches that reach a state the machine declares for that from + event.
 */
function declaredBranches(options: { edge: VizEdge; edges: ReadonlyArray<VizEdge> }): VizEdge {
  const { edge, edges } = options;
  const { explanation } = edge;
  if (explanation === null || explanation.status !== "analyzed") return edge;
  const declared = new Set(
    edges
      .filter((other) => other.from === edge.from && other.event === edge.event)
      .map((other) => (other.to === null ? null : localState(other.to))),
  );
  const branches = explanation.branches.filter(
    (branch) => branch.target.kind !== "state" || declared.has(branch.target.state),
  );
  return { ...edge, explanation: { ...explanation, branches } };
}

/** A fuzz-found stay that the handler's own analyzed `stay` branch already explains. */
function explainedStay(edge: VizEdge): boolean {
  const { explanation } = edge;
  return (
    edge.origin === "fuzz" &&
    edge.kind === "stay" &&
    explanation !== null &&
    explanation.status === "analyzed" &&
    explanation.branches.some((branch) => branch.target.kind === "stay")
  );
}

/**
 * Fill `explanation` on handler-driven edges. Never adds edges; the only one
 * it drops is a fuzz stay that the handler's own `stay` branch explains. A source that cannot be
 * analyzed marks every handler edge `not_analyzed` with the reason.
 */
export function annotateMachine(machine: VizMachine, source: AnalysisSource): VizMachine {
  const analysis = Either.chain(loadSource(source), {
    onRight: (loaded) => Either.right(docsOf(loaded)),
  });
  return annotateWith(machine, { analysis, source });
}

/** The files a machine's state notes come from: its own first, then those that lent it handlers. */
interface StateNotes extends ActorMaps {
  own: FileDocs;
  lent: ReadonlyArray<FileDocs>;
  /** Receives a message for each `@group` tag that is not drawn, and why. */
  warn?: (message: string) => void;
}

/** What a declaration's JSDoc says about a state, by the state's name. */
interface StateNote {
  notes: StateNotes;
  kind: "stateDocs" | "stateGroups";
}

function noteOf(name: string, options: StateNote): string | undefined {
  const { notes, kind } = options;
  const supplier = [notes.own, ...notes.lent].find((docs) => docs[kind].has(name));
  return supplier?.[kind].get(name);
}

/** A key (a state name, a group name) and the region scope of one state that has it. */
interface ScopedKey {
  key: string;
  scope: string;
}

function inSeveralScopes(keys: ReadonlyArray<ScopedKey>): Set<string> {
  const homes = new Map<string, string>();
  const several = new Set<string>();
  for (const { key, scope } of keys) {
    const home = homes.get(key) ?? scope;
    homes.set(key, home);
    if (home !== scope) several.add(key);
  }
  return several;
}

/** A state that a `@group` tag reaches by the state's name. */
interface TaggedState {
  id: string;
  group: string;
  scope: string;
}

/**
 * The group of each state, by id. A tag is found by the state's name, so a name in several
 * scopes (a root `idle` and `upload.idle`) gets no group, and nor does a state in an actor map.
 * A name the validator rejects, or a group that still reaches several scopes, is left off.
 */
function groupsOf(states: ReadonlyArray<VizState>, notes: StateNotes): Map<string, string> {
  const outsideNames = new Set<string>();
  for (const state of states) {
    if (actorMapOf(state.id, notes) === undefined) outsideNames.add(localState(state.id));
  }
  for (const state of states) {
    const name = localState(state.id);
    const group = noteOf(name, { notes, kind: "stateGroups" });
    const inMap = actorMapOf(state.id, notes) !== undefined;
    const sameNameOutside = outsideNames.has(name);
    const warnsMapTag = group !== undefined && inMap && !sameNameOutside;
    if (warnsMapTag) {
      notes.warn?.(
        `state ${state.id}: @group ${JSON.stringify(group)} not drawn: the states of an actor map cannot be in a group`,
      );
    }
  }
  const taggable = states.filter((state) => actorMapOf(state.id, notes) === undefined);
  const named = taggable.map((state) => ({ key: localState(state.id), scope: scopeOf(state.id) }));
  const shared = inSeveralScopes(named);
  const tagged = taggable.flatMap((state): TaggedState[] => {
    const name = localState(state.id);
    const group = noteOf(name, { notes, kind: "stateGroups" });
    if (group === undefined) return [];
    const problem = shared.has(name)
      ? `the name ${name} is used in several regions`
      : groupNameProblem(group);
    if (problem !== undefined) {
      notes.warn?.(`state ${state.id}: @group ${JSON.stringify(group)} not drawn: ${problem}`);
      return [];
    }
    return [{ id: state.id, group, scope: scopeOf(state.id) }];
  });
  const split = inSeveralScopes(tagged.map(({ group, scope }) => ({ key: group, scope })));
  for (const { id, group } of tagged) {
    if (split.has(group)) {
      notes.warn?.(
        `state ${id}: @group ${JSON.stringify(group)} not drawn: the group has states in several regions`,
      );
    }
  }
  const kept = tagged.filter(({ group }) => !split.has(group));
  return new Map(kept.map(({ id, group }) => [id, group]));
}

/** The `withTimeout` lengths of one effect, from the own file or the first lent file that has them. */
interface EffectKey {
  state: string;
  effect: string;
}

function timeoutsOf(notes: StateNotes, options: EffectKey): VizEffect["timeouts"] {
  for (const name of stateNameCandidates(options.state)) {
    const key = `${name}\u0000${options.effect}`;
    const supplier = [notes.own, ...notes.lent].find((docs) => docs.effectTimeouts.has(key));
    if (supplier !== undefined) return supplier.effectTimeouts.get(key);
  }
  return undefined;
}

function annotateStates(states: ReadonlyArray<VizState>, notes: StateNotes): VizState[] {
  const groups = groupsOf(states, notes);
  return states.map((state) => {
    const doc = noteOf(localState(state.id), { notes, kind: "stateDocs" }) ?? null;
    const effects = state.effects.map((effect) => {
      const timeouts = timeoutsOf(notes, { state: state.id, effect: effect.name });
      return timeouts === undefined ? effect : { ...effect, timeouts };
    });
    const annotated: VizState = { ...state, doc, effects };
    delete annotated.group;
    const group = groups.get(state.id);
    if (group !== undefined) annotated.group = group;
    return annotated;
  });
}

/** What `annotateWith` reads besides the machine. */
interface AnnotateContext {
  analysis: Either<string, SourceDocs>;
  source: AnalysisSource;
  /** Receives a message for each `@group` tag that is not drawn, and why. */
  warn?: (message: string) => void;
}

/** `annotateMachine` with the analysis already done (one program for many machines). */
export function annotateWith(machine: VizMachine, context: AnnotateContext): VizMachine {
  const { analysis, source, warn } = context;
  const file = source.file.slice(source.root.length).replace(/^[\\/]/, "");
  const suppliers = new Set<FileDocs>();
  const edges = machine.edges.map((edge) => {
    if (Either.isLeft(analysis)) {
      const handlerDriven = edge.kind === "transition" || edge.kind === "stay";
      const explanation: VizExplanation | null = handlerDriven
        ? { status: "not_analyzed", location: null, reason: analysis[0], snippet: null }
        : null;
      return { ...edge, explanation, doc: null };
    }
    const { supplier, ...explained } = explain({ edge, machine }, { docs: analysis[1], file });
    if (supplier !== null) suppliers.add(supplier);
    return declaredBranches({ edge: { ...edge, ...explained }, edges: machine.edges });
  });
  if (Either.isLeft(analysis)) return { ...machine, edges };
  const drawn = edges.filter((edge) => !explainedStay(edge));
  const { eventDocs, eventPayloads } = analysis[1];
  const lent = [...suppliers];
  return {
    ...machine,
    states: annotateStates(machine.states, {
      own: analysis[1],
      lent,
      maps: machine.maps,
      warn,
    }),
    events: machine.events.map((event) => ({
      ...event,
      doc:
        eventDocs.get(event.id) ??
        lent.map((other) => eventDocFrom({ other, id: event.id })).find((doc) => doc !== null) ??
        null,
      payload: eventPayloads.get(event.id) ?? null,
    })),
    edges: drawn.map((edge) => {
      if (edge.kind !== "effect" || edge.doc !== null) return edge;
      const name = localState(edge.from);
      const docs = lent.find((other) => other.effectDocs.has(name))?.effectDocs.get(name);
      return { ...edge, doc: docs === undefined ? null : docs.join("\n\n") };
    }),
  };
}
