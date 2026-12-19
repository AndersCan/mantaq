import { movesFrom } from "../moves.ts";
import { actorText, localName } from "./compartments.ts";
import type {
  VizActorRef,
  VizJson,
  VizLiveState,
  VizLiveStep,
  VizLiveTimer,
  VizMachine,
  VizOutputRoutes,
  VizStep,
} from "../schema.ts";
import { affordance, html, onButtonPress, svg } from "./dom.ts";
import { contextView } from "./context/context-view.ts";
import { WATCH_NO_STEPS } from "./watch-texts/texts.ts";
import { watchControls } from "./watch-texts/watch-controls.ts";
import { LOCK_SLOT, textWidth } from "./layout.ts";
import { markGroupState } from "./graph.ts";

export interface ExploreContext {
  machine: VizMachine;
  /** The Context tab's fields: the shown part's (the machine's own when unset). `own` false = a part is open, so the live context is not its. */
  context?: { declared: VizMachine["context"]; own: boolean };
  /** Keep the first `length` steps. */
  rewind: (length: number) => void;
  /** Set when a driver runs the actor: the panel shows its outcome and sends steps to it. */
  live?: {
    state: VizLiveState;
    /** Entry i is what moved after `state.steps[i]`, as the driver reported it then. */
    afters?: ReadonlyArray<ReadonlyArray<VizLiveStep>>;
    lasts: ReadonlyArray<VizLiveStep | null>;
    /** Where each output of the shown machine goes; unset: only the output names show. */
    routes?: VizOutputRoutes;
    send: (step: VizStep) => void;
    /** How the followed child's row shows: the current choice while a click on it would change nothing. */
    followedLook: "current" | "button";
    /** The followed child; its row in the Step tab is marked. */
    picked?: { map: string; key: string } | null;
    /** Follow this child: Send in the map goes to it. */
    pick: (child: { map: string; key: string }) => void;
    /** Set in a watch (ADR 0007): how many steps the page keeps. The controls are then Back and Now. */
    newest?: number | undefined;
    /** In a watch: why the followed child is no longer followed. */
    gone?: string | undefined;
  };
}

/** A duration in the largest unit it fills exactly, else in milliseconds. */
export function durationText(ms: number): string {
  const units: Array<[label: string, size: number]> = [
    ["day", 86400000],
    ["h", 3600000],
    ["min", 60000],
    ["s", 1000],
  ];
  for (const [label, size] of units) {
    if (ms >= size && ms % size === 0) {
      const count = ms / size;
      const plural = label === "day" && count !== 1 ? "s" : "";
      return `${count} ${label}${plural}`;
    }
  }
  return `${ms} ms`;
}

export function code(doc: Document, text: string): HTMLElement {
  return html(doc, "code", {}, [text]);
}

export function button(
  doc: Document,
  label: ReadonlyArray<Node | string>,
  context: {
    onClick: () => void;
    disabled?: boolean;
    attrs?: Record<string, string>;
  },
): HTMLButtonElement {
  const element = html(
    doc,
    "button",
    {
      type: "button",
      disabled: context.disabled ? "" : null,
      ...context.attrs,
    },
    label,
  );
  element.addEventListener("click", context.onClick);
  return element;
}

type ChildRef = { map: string; key: string };

export function childWhoText(machine: VizMachine, ref: ChildRef): string {
  return machine.maps.length > 1 ? `${ref.map} ${ref.key}` : ref.key;
}

/** The clock starts at 0 and only `advance` steps move it. */
function elapsed(steps: ReadonlyArray<VizStep>): number {
  return steps.reduce((sum, step) => sum + (step.kind === "advance" ? step.ms : 0), 0);
}

function timersSection(
  doc: Document,
  context: { state: VizLiveState; send: (step: VizStep) => void },
): HTMLElement | null {
  const now = elapsed(context.state.steps);
  if (context.state.timers.length === 0) return null;
  return html(
    doc,
    "ul",
    { "data-group": "timers" },
    context.state.timers.map((timer: VizLiveTimer) => {
      const remaining = Math.max(0, timer.deadline - now);
      const eventName = timer.eventName ?? timer.id;
      return html(doc, "li", { "data-timer": timer.id }, [
        button(doc, [`advance ${durationText(remaining)} → ${eventName}`], {
          onClick: () => context.send({ kind: "advance", ms: remaining }),
          attrs: { "data-advance-timer": timer.id },
        }),
      ]);
    }),
  );
}

interface LiveMoves {
  state: VizLiveState;
  picked?: { map: string; key: string } | null;
  followedLook: "current" | "button";
  pick: (child: { map: string; key: string }) => void;
}

/** One section per actor map: its walked child, where it is now, and what it handles. */
function childrenSections(
  doc: Document,
  machine: VizMachine,
  live: LiveMoves,
): Array<HTMLElement | null> {
  const { state } = live;
  return machine.maps.map((map) => {
    const followed = live.picked?.map === map ? live.picked.key : null;
    const rows = state.children
      .filter((child) => child.map === map)
      .map((child) => {
        const li = html(
          doc,
          "li",
          {
            class: "explore-child",
            "data-child-map": map,
            "data-child-key": child.key,
            "data-child-state": child.state,
            ...(child.key === followed ? { "data-followed": "" } : {}),
          },
          [
            html(doc, "p", { class: "explore-now explore-child-now" }, [
              code(doc, child.key),
              ": in ",
              html(doc, "strong", {}, [localName(child.state)]),
            ]),
          ],
        );
        onButtonPress(li, { press: () => live.pick({ map, key: child.key }) });
        affordance(li, child.key === followed ? live.followedLook : "button");
        return li;
      });
    if (rows.length === 0) return null;
    return html(doc, "section", { class: "explore-map", "data-map": map }, [
      html(doc, "ul", { class: "explore-children" }, rows),
    ]);
  });
}

/** What a Send press sent: the event, who got it, and its values when there are any. */
export type SentEvent = {
  event: string;
  actor?: VizActorRef;
  payload: VizJson | null;
  edge?: string;
};

export function sentEventLine(doc: Document, sent: SentEvent): Array<Node | string> {
  return [
    "Sent ",
    code(doc, sent.event),
    sent.actor === undefined
      ? ""
      : ` to ${"map" in sent.actor ? sent.actor.key : actorText(sent.actor)}`,
    sent.payload === null ? "" : ` with ${JSON.stringify(sent.payload)}`,
  ];
}

export function outcomeText(
  doc: Document,
  machine: VizMachine,
  step: VizLiveStep,
): Array<Node | string> {
  const region = step.actor === undefined ? undefined : actorText(step.actor);
  const child = step.actor !== undefined && "map" in step.actor ? step.actor : undefined;
  if (step.outcome === "missing") {
    return child === undefined
      ? ["No region ", code(doc, region ?? ""), " in this machine. Nothing ran."]
      : [code(doc, child.key), " is not in ", code(doc, child.map), ". Nothing ran."];
  }
  const names = (id: string) => (region === undefined ? id : localName(id));
  const to = step.actor === undefined ? "" : ` to ${partName(machine, step.actor)}`;
  return [code(doc, step.event), `${to}: `, tailText(step, names)];
}

function tailText(step: VizLiveStep, names: (id: string) => string): string {
  if (step.outcome === "transition") return `${names(step.from)} → ${names(step.to)}`;
  if (step.outcome === "stay") return `stayed in ${names(step.from)}`;
  return `lost, nobody took it in ${names(step.from)}`;
}

/** What a moved part is called in a sentence: the machine, a region path, or a map child. */
function partName(machine: VizMachine, actor: VizActorRef | undefined): string {
  if (actor === undefined) return machine.id;
  return "region" in actor ? actor.region : childWhoText(machine, actor);
}

function errorLine(doc: Document, step: VizLiveStep): HTMLElement | null {
  if (step.error === null) return null;
  return html(doc, "p", { class: "explore-warning", role: "alert", "data-live-error": "" }, [
    `Handler threw: ${step.error}`,
  ]);
}

function outputRows(
  doc: Document,
  context: {
    machine: VizMachine;
    step: VizLiveStep;
    taken: ReadonlySet<string>;
    routes: VizOutputRoutes | undefined;
  },
): HTMLElement[] {
  const { machine, step, taken, routes } = context;
  return step.sent.flatMap((output) => {
    const routed = routes?.[machine.id]?.[output] ?? [];
    const found = routed.filter((route) => !taken.has(route.event));
    if (found.length === 0 && (routed.length > 0 || taken.has(output))) return [];
    return [
      html(doc, "p", { "data-live-sent": "" }, [
        `${partName(machine, step.actor)} sent `,
        code(doc, output),
        " out",
        ...found.flatMap((route, at) => [
          at === 0 ? ": " : ", ",
          code(doc, route.to),
          " takes ",
          code(doc, route.event),
        ]),
      ]),
    ];
  });
}

/** The held effects still waiting in the current state, each with the arrows that answer it: "A", "A or B", "A, B or C", each with its length when the source gives one. */
function waitingSection(doc: Document, options: LivePartsOptions): HTMLElement[] {
  const { machine, live } = options;
  const { state } = live;
  if (state.waiting.length === 0) return [];
  const current = machine.states.find((each) => each.id === state.state);
  const moves = movesFrom(machine, state.state);
  const rows = [...new Set(state.waiting)].map((name) => {
    const effect = current?.effects.find((each) => each.name === name);
    const timeouts = effect?.timeouts ?? [];
    const events = [...new Set([...(effect?.sends ?? []), ...timeouts.map((each) => each.event)])];
    const answers = events.filter((event) => moves.some((move) => move.edge.event === event));
    const first = [code(doc, name), " waits, not run on this page."];
    const listed = answers.flatMap((event, index) => {
      const ms = timeouts.find((each) => each.event === event)?.ms;
      const separator = index === 0 ? "" : index === answers.length - 1 ? " or " : ", ";
      return [separator, code(doc, event), ms === undefined ? "" : ` (after ${durationText(ms)})`];
    });
    const text = answers.length === 0 ? first : [...first, " Click its answer: ", ...listed, "."];
    return html(doc, "li", { "data-waiting": name }, text);
  });
  return [html(doc, "ul", { "data-group": "waiting" }, rows)];
}

/** "kitchen sent " when a part is known to have sent it; "" is the machine itself. */
function sentBy(machine: VizMachine, step: VizLiveStep): string {
  const sender = step.message?.sender ?? null;
  return sender === null ? "" : `${sender === "" ? machine.id : sender} sent `;
}

interface AfterLineContext {
  machine: VizMachine;
  step: VizLiveStep;
  /** A watch: what caused a move is not known. */
  watched: boolean;
}

function afterLine(doc: Document, context: AfterLineContext): HTMLElement {
  const { machine, step, watched } = context;
  const lost = step.message !== undefined && step.message.dropped !== null;
  const receiver = partName(machine, step.actor);
  const tail = tailText(step, localName);
  const lead = lost ? "! " : "";
  // A watch sees moves, not who caused them: only a driver knows a move had no sender.
  const unsent = step.message === undefined && !watched;
  const alone = unsent ? " on its own" : "";
  const from = sentBy(machine, step);
  const body =
    from !== "" || lost
      ? [from, code(doc, step.event), ` to ${receiver}: ${tail}`]
      : [`${receiver} took `, code(doc, step.event), `${alone}: ${tail}`];
  return html(
    doc,
    "p",
    {
      "data-live-after": "",
      "data-live-dropped": lost ? "" : null,
    },
    [lead, ...body],
  );
}

interface StepItemContext {
  machine: VizMachine;
  index: number;
  total: number;
  step: VizStep;
  own: VizLiveStep | null;
  rows: ReadonlyArray<VizLiveStep>;
  routes: VizOutputRoutes | undefined;
  /** A watch: what caused a move is not known. */
  watched: boolean;
}

function stepItem(doc: Document, context: StepItemContext): HTMLElement {
  const { machine, step, own, rows, routes, watched } = context;
  const newest = context.index === context.total - 1;
  const taken = new Set(rows.filter((entry) => entry.message).map((entry) => entry.event));
  const extras = (entry: VizLiveStep) => [
    errorLine(doc, entry),
    ...outputRows(doc, { machine, step: entry, taken, routes }),
  ];
  const ignored = own?.outcome === "ignored";
  const head = step.kind === "advance" ? null : own;
  return html(
    doc,
    "li",
    {
      "data-step": String(context.index + 1),
      class: newest ? "explore-outcome" : null,
      "data-outcome": newest && own !== null ? own.outcome : null,
    },
    [
      html(doc, "p", { "data-live-outcome": "", "data-live-dropped": ignored ? "" : null }, [
        `${ignored ? "! " : ""}Step ${context.index + 1} of ${context.total}: `,
        ...(head === null
          ? [`time passed ${durationText(step.kind === "advance" ? step.ms : 0)}`]
          : outcomeText(doc, machine, head)),
      ]),
      ...(head === null ? [] : extras(head)),
      ...rows.flatMap((entry) => [
        afterLine(doc, { machine, step: entry, watched }),
        ...extras(entry),
      ]),
    ],
  );
}

function runList(
  doc: Document,
  machine: VizMachine,
  live: NonNullable<ExploreContext["live"]>,
): HTMLElement {
  const { state, routes, lasts } = live;
  const total = state.steps.length;
  const watchEmpty = live.newest === 0 ? WATCH_NO_STEPS : undefined;
  const empty =
    live.newest === undefined
      ? "No steps yet. Click an arrow on the board to send its event. Its ? opens Details, where you can change what it sends."
      : watchEmpty;
  const items = state.steps.map((step, index) => {
    const own = lasts[index] ?? null;
    const after = index === total - 1 ? state.after : (live.afters?.[index] ?? []);
    // An advance's own entry is the first move its timer caused: it reads as a row.
    const rows = step.kind === "advance" && own !== null ? [own, ...after] : after;
    const watched = live.newest !== undefined;
    return stepItem(doc, { machine, index, total, step, own, rows, routes, watched });
  });
  // A driver that threw reports an entry that no step of the walk owns.
  return html(doc, "div", { class: "explore-live" }, [
    total > 0 || empty === undefined
      ? html(doc, "ol", { class: "explore-run" }, items)
      : html(doc, "p", { class: "muted", "data-live-empty": "" }, [empty]),
    state.last !== null && state.last !== lasts[total - 1] ? errorLine(doc, state.last) : null,
  ]);
}

export interface ExploreParts {
  /** Where the walk is and what can happen next; undefined without a driver. */
  step: HTMLElement | undefined;
  /** The live context, read only; without a driver, the declared context fields. Undefined when there is neither. */
  context: HTMLElement | undefined;
}

interface LivePartsOptions {
  machine: VizMachine;
  live: NonNullable<ExploreContext["live"]>;
  final: boolean;
}

/** Live Step tab, below the root's state: regions, held effects, outcome, time. */
function liveParts(doc: Document, options: LivePartsOptions): Array<HTMLElement | null> {
  const { machine, live, final } = options;
  const { state } = live;
  const moves: LiveMoves = {
    state,
    picked: live.picked,
    pick: live.pick,
    followedLook: live.followedLook,
  };
  return [
    runList(doc, machine, live),
    live.gone === undefined
      ? null
      : html(doc, "p", { class: "muted", "data-followed-gone": "" }, [live.gone]),
    ...childrenSections(doc, machine, moves),
    ...(final ? [] : waitingSection(doc, { machine, live, final })),
    final ? null : timersSection(doc, { state, send: live.send }),
  ];
}

/** The walk, split for the panel's tabs. */
export function explorePanel(doc: Document, context: ExploreContext): ExploreParts {
  const { machine, live } = context;
  const shown = context.context ?? { declared: machine.context, own: true };
  if (live === undefined) {
    return {
      step: undefined,
      context: contextView(doc, { declared: shown.declared, own: shown.own }),
    };
  }
  const current = live.state.state;
  const final = machine.states.find((state) => state.id === current)?.final === true;
  const length = live.state.steps.length;
  const step = html(
    doc,
    "section",
    {
      class: "explore",
      "data-current": current,
      "data-live-note": "",
      "data-effect-mode": live.state.effectMode,
      "data-done": final ? "" : null,
    },
    [
      ...liveParts(doc, { machine, live, final }),
      ...(live.newest === undefined
        ? [
            html(doc, "div", { class: "explore-controls" }, [
              button(doc, ["Back"], {
                onClick: () => context.rewind(length - 1),
                disabled: length === 0,
                attrs: { "data-explore-action": "back" },
              }),
              button(doc, ["Reset"], {
                onClick: () => context.rewind(0),
                disabled: length === 0,
                attrs: { "data-explore-action": "reset" },
              }),
            ]),
          ]
        : watchControls(doc, {
            stepsShown: length,
            stepsKept: live.newest,
            rewind: context.rewind,
          })),
    ],
  );
  const unshared = live.newest !== undefined && live.state.context === null;
  const liveContext = shown.own && !unshared ? live.state.context : undefined;
  return {
    step,
    context: contextView(doc, { ...shown, live: liveContext, unshared }),
  };
}

export interface MarkExploreOptions {
  machine: VizMachine;
  currents?: string[];
  /** Edge id → why its guard blocks it; these are not next steps and reach nothing. */
  blocked?: ReadonlyMap<string, string>;
  /** The real edge a drawn arrow acts as now; a blocked one locks the arrow. Unset: each arrow is its own edge. */
  actingOf?: (arrow: string) => string | undefined;
}

/** Mark the walk on the drawn graph: current state and possible next steps. */
export function markExplore(root: HTMLElement, options: MarkExploreOptions): void {
  const { machine } = options;
  const blocked = options.blocked ?? new Map<string, string>();
  const currents = options.currents ?? [];
  const moves = currents.flatMap((current) => movesFrom(machine, current));
  const open = moves.filter((move) => !blocked.has(move.edge.id));
  const next = new Set(open.filter((move) => move.targets.length > 0).map((move) => move.edge.id));
  for (const element of root.querySelectorAll<SVGGElement>(".graph g[data-edge-id]")) {
    const id = element.dataset["edgeId"] ?? "";
    const members = listOf(element.dataset["members"]) ?? [id];
    const here = options.actingOf?.(id);
    element.classList.toggle(
      "next",
      members.some((member) => next.has(member)),
    );
    markBlocked(element, blocked.get(here ?? id));
  }
  markCurrent(root, { machine, currents });
}

/** A JSON list written to a `data-` attribute; ids may hold spaces. */
export function listOf(value: string | undefined): string[] | undefined {
  return value === undefined ? undefined : (JSON.parse(value) as string[]);
}

interface MarkCurrentOptions {
  machine: VizMachine;
  currents: ReadonlyArray<string>;
}

/** A node is current when it is a current state, or a shared or group node standing for one; a group node also names its current state in `data-current-state` and on its row. */
function markCurrent(root: HTMLElement, options: MarkCurrentOptions): void {
  const { machine, currents } = options;
  for (const element of root.querySelectorAll<SVGGElement>(".graph g[data-node-id]")) {
    const id = element.dataset["nodeId"] ?? "";
    const states = listOf(element.dataset["states"]) ?? [];
    element.classList.toggle(
      "current",
      [id, ...states].some((state) => currents.includes(state)),
    );
    if (element.classList.contains("any-node")) continue;
    const inside = states.find((state) => currents.includes(state));
    if (inside === undefined) delete element.dataset["currentState"];
    else element.dataset["currentState"] = inside;
    const ended = machine.states.some((state) => state.id === inside && state.final);
    markGroupState(element, { state: inside, walk: ended ? "ended" : "going" });
  }
}

const LOCK_WIDTH = 8;
const LOCK_HEIGHT = 10;

/** A blocked arrow: grey lock left of the label's first line, and the reason as its accessible description. */
function markBlocked(element: SVGGElement, reason: string | undefined): void {
  element.classList.toggle("blocked", reason !== undefined);
  element.querySelector(":scope > .blocked-lock")?.remove();
  if (reason === undefined) {
    element.removeAttribute("aria-description");
    return;
  }
  element.setAttribute("aria-description", reason);
  const doc = element.ownerDocument;
  const text = element.querySelector("text");
  const first = text?.querySelector("tspan");
  if (text === null || text === undefined || first === null || first === undefined) return;
  const left = Number(text.getAttribute("x")) - textWidth(first.textContent ?? "") / 2 - LOCK_SLOT;
  const top = Number(first.getAttribute("y") ?? text.getAttribute("y")) - LOCK_HEIGHT + 2;
  element.append(
    svg(doc, "g", { class: "blocked-lock", "aria-hidden": "true" }, [
      svg(doc, "rect", { x: left, y: top + 4, width: LOCK_WIDTH, height: LOCK_HEIGHT - 4 }),
      svg(doc, "path", {
        d: `M${left + 1.5} ${top + 4} V${top + 2.5} a2.5 2.5 0 0 1 5 0 V${top + 4}`,
      }),
    ]),
  );
}
