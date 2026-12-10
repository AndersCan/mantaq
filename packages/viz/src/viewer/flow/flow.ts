import { partName, partOf, partsOf } from "../parts.ts";
import type { VizMachine, VizOutputRoutes } from "../../schema.ts";

/** One machine hands over to another: `from` sends `event` to `to`. */
export interface Handoff {
  from: string;
  to: string;
  event: string;
}

/** The machines of one board, in document order, and the handoffs between them. */
export interface Flow {
  machines: string[];
  handoffs: Handoff[];
}

export interface FlowOrder {
  /** Machines with at least one handoff, in hand-over order; a machine's number is its index + 1. */
  numbered: string[];
  /** Machines with no handoff at all, in document order; drawn after the numbered ones. */
  apart: string[];
  /** Handoffs that move forward in the order. */
  forward: Handoff[];
  /** Handoffs back to a machine earlier in the order (a retry, a decline). */
  back: Handoff[];
}

/** The handoffs between the parts of a board, from the messages replayed on it. */
export function flowOfBoard(machine: VizMachine): Flow {
  const machines = partsOf(machine).map((part) => partName(machine, part));
  const candidates = (machine.fuzz?.messages ?? []).map((message) => ({
    from: partName(machine, partOf(machine, message.from)),
    to: partName(machine, partOf(machine, message.to)),
    event: message.event,
  }));
  return { machines, handoffs: handoffsAmong({ machines, candidates }) };
}

/**
 * One handoff per distinct (from, to, event) route between machines in `machines`; routes to a
 * machine not listed are dropped. Machines in document order; a repeated id keeps its first.
 */
export function flowOfDocument(machines: ReadonlyArray<VizMachine>, routes: VizOutputRoutes): Flow {
  const names: string[] = [];
  for (const machine of machines) if (!names.includes(machine.id)) names.push(machine.id);
  const candidates: Handoff[] = [];
  for (const from of names) {
    for (const list of Object.values(routes[from] ?? {})) {
      for (const route of list) candidates.push({ from, to: route.to, event: route.event });
    }
  }
  return { machines: names, handoffs: handoffsAmong({ machines: names, candidates }) };
}

interface AmongOptions {
  machines: string[];
  candidates: Handoff[];
}

/** The candidates between `machines`, without self-handoffs or repeats, in the order given. */
function handoffsAmong(options: AmongOptions): Handoff[] {
  const known = new Set(options.machines);
  const seen = new Set<string>();
  const handoffs: Handoff[] = [];
  for (const handoff of options.candidates) {
    const ends = known.has(handoff.from) && known.has(handoff.to);
    if (!ends || handoff.from === handoff.to) continue;
    const key = `${handoff.from}\u0000${handoff.to}\u0000${handoff.event}`;
    if (seen.has(key)) continue;
    seen.add(key);
    handoffs.push(handoff);
  }
  return handoffs;
}

/**
 * The hand-over order: a depth-first walk from the machines nothing hands to (then from
 * any left), so a handoff to a machine still on the walk is a `back`; the rest is
 * topological, ties broken by document order. Pure: the handoffs' own order is ignored.
 */
export function flowOrder(flow: Flow): FlowOrder {
  const handoffs = sortedHandoffs(flow);
  const touched = new Set(handoffs.flatMap((handoff) => [handoff.from, handoff.to]));
  const withHandoffs = flow.machines.filter((name) => touched.has(name));
  const { forward, back } = walkHandoffs({ machines: withHandoffs, handoffs });
  const numbered = handOverOrder({ machines: withHandoffs, forward });
  return {
    numbered,
    apart: flow.machines.filter((name) => !withHandoffs.includes(name)),
    forward,
    back,
  };
}

/** The handoffs between known machines, in document order of their ends, then by event. */
function sortedHandoffs(flow: Flow): Handoff[] {
  const position = new Map(flow.machines.map((name, index) => [name, index]));
  const known: Handoff[] = [];
  for (const handoff of flow.handoffs) {
    if (position.has(handoff.from) && position.has(handoff.to)) known.push(handoff);
  }
  return known.sort(
    (a, b) =>
      (position.get(a.from) ?? 0) - (position.get(b.from) ?? 0) ||
      (position.get(a.to) ?? 0) - (position.get(b.to) ?? 0) ||
      (a.event < b.event ? -1 : a.event > b.event ? 1 : 0),
  );
}

function walkHandoffs(order: Flow): { forward: Handoff[]; back: Handoff[] } {
  const { machines, handoffs } = order;
  const outgoing = new Map<string, Handoff[]>();
  for (const handoff of handoffs) {
    outgoing.set(handoff.from, [...(outgoing.get(handoff.from) ?? []), handoff]);
  }
  const hasIncoming = new Set(handoffs.map((handoff) => handoff.to));
  const visited = new Set<string>();
  const onWalk = new Set<string>();
  const forward: Handoff[] = [];
  const back: Handoff[] = [];
  function walk(name: string): void {
    visited.add(name);
    onWalk.add(name);
    for (const handoff of outgoing.get(name) ?? []) {
      if (onWalk.has(handoff.to)) {
        back.push(handoff);
        continue;
      }
      forward.push(handoff);
      if (!visited.has(handoff.to)) walk(handoff.to);
    }
    onWalk.delete(name);
  }
  for (const name of machines) {
    if (!hasIncoming.has(name)) walk(name);
  }
  for (const name of machines) {
    if (!visited.has(name)) walk(name);
  }
  return { forward, back };
}

interface HandOver {
  machines: string[];
  forward: Handoff[];
}

function handOverOrder(order: HandOver): string[] {
  const { machines, forward } = order;
  const waiting = new Map(machines.map((name) => [name, 0]));
  for (const handoff of forward) waiting.set(handoff.to, (waiting.get(handoff.to) ?? 0) + 1);
  const numbered: string[] = [];
  let next = machines.find((name) => waiting.get(name) === 0);
  while (next !== undefined) {
    numbered.push(next);
    waiting.delete(next);
    for (const handoff of forward) {
      if (handoff.from === next) waiting.set(handoff.to, (waiting.get(handoff.to) ?? 0) - 1);
    }
    next = machines.find((name) => waiting.get(name) === 0);
  }
  return numbered;
}

/** Each machine's number on the board, from 1: the machines with a handoff, in hand-over order. A machine not in the map has no number. */
export function flowOrderOf(
  machines: ReadonlyArray<VizMachine>,
  routes: VizOutputRoutes,
): Map<string, number> {
  const { numbered } = flowOrder(flowOfDocument(machines, routes));
  return new Map(numbered.map((name, index) => [name, index + 1]));
}
