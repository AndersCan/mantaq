import type { CoverageReport } from "./types.ts";
import type { ActorGraph, History, TransitionRecord } from "@mantaq/traversal";
import { INITIAL_NODE_ID, isAnyNode } from "@mantaq/traversal";

export function computeCoverage(graph: ActorGraph, tracked: { history: History }): CoverageReport {
  const visitedStates = tracked.history.visitedStates();
  const firedTransitions = tracked.history.firedTransitions();
  const effects = tracked.history.effects();

  const firedRecords = tracked.history.transitions();
  const rootStateIds = topLevelStateIds(graph);
  function isFired(edge: GraphEdgeRef): boolean {
    return isAnyNode(edge.source)
      ? isAnyEdgeFired(edge, { records: firedRecords, rootStateIds })
      : firedTransitions.has(`${edge.source}:${edge.label}`);
  }

  const graphNodes = graph.nodes.filter(
    (node) => node.id !== INITIAL_NODE_ID && !isAnyNode(node.id),
  );
  const graphEdges = graph.edges.filter(
    (edge) =>
      edge.source !== INITIAL_NODE_ID &&
      edge.target !== INITIAL_NODE_ID &&
      !edge.isUndetermined &&
      !edge.isInternal,
  );

  const statesTotal = graphNodes.length;
  const statesVisited = graphNodes.filter((node) => visitedStates.has(node.id)).length;
  const statesUncovered = graphNodes
    .filter((node) => !visitedStates.has(node.id))
    .map((node) => node.id);

  const transitionsTotal = graphEdges.length;
  const transitionsVisited = graphEdges.filter(isFired).length;
  const transitionsUncovered = graphEdges
    .filter((edge) => !isFired(edge))
    .map((edge) => ({ from: edge.source, event: edge.label }));

  const effectEdges = graph.edges.filter(
    (edge) => edge.isInternal && edge.source === edge.target && edge.label.startsWith("effect:"),
  );
  const effectStatesFromGraph = new Set(effectEdges.map((edge) => edge.source));
  const effectsRan = new Set(effects.map((effect) => effect.stateName));
  const effectsUnexecuted = [...effectStatesFromGraph].filter(
    (stateName) => !effectsRan.has(stateName),
  );

  return {
    states: { total: statesTotal, visited: statesVisited, uncovered: statesUncovered },
    transitions: {
      total: transitionsTotal,
      visited: transitionsVisited,
      uncovered: transitionsUncovered,
    },
    effects: {
      total: effectStatesFromGraph.size,
      ran: effectsRan.size,
      unexecuted: effectsUnexecuted,
    },
    percent: {
      states: statesTotal === 0 ? 0 : (statesVisited / statesTotal) * 100,
      transitions: transitionsTotal === 0 ? 0 : (transitionsVisited / transitionsTotal) * 100,
      effects:
        effectStatesFromGraph.size === 0 ? 0 : (effectsRan.size / effectStatesFromGraph.size) * 100,
    },
  };
}

interface GraphEdgeRef {
  source: string;
  target: string;
  label: string;
}

/** Ids of the states declared at the root scope: their id is their bare name, so a dot is part of the name. */
export function topLevelStateIds(graph: ActorGraph): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const node of graph.nodes) {
    if (!node.isAny && node.label === node.id) {
      ids.add(node.id);
    }
  }
  return ids;
}

export interface IsAnyEdgeFiredOptions {
  records: TransitionRecord[];
  rootStateIds: ReadonlySet<string>;
}

/**
 * True when a recorded transition covers the any-edge: same event, same scope, and it went to the edge's target.
 * An edge without `to` stays put, so its target is the any node and a record counts when it did not move.
 */
export function isAnyEdgeFired(edge: GraphEdgeRef, options: IsAnyEdgeFiredOptions): boolean {
  const isStay = isAnyNode(edge.target);
  return options.records.some(
    (record) =>
      record.event === edge.label &&
      (isStay ? record.to === record.from : record.to === edge.target) &&
      isInAnyScope(record.from, { anyNodeId: edge.source, rootStateIds: options.rootStateIds }),
  );
}

interface IsInAnyScopeOptions {
  anyNodeId: string;
  rootStateIds: ReadonlySet<string>;
}

/**
 * True when a transition fired from `from` counts for the any-state node `anyNodeId` (a state of the same scope).
 * A dot separates a region from its states, but a top-level state may also carry a dot in its name. A dotted
 * name is a top-level state only when the graph declares it at the root, so region states such as `r1.idle`
 * never count for the root any-state.
 */
function isInAnyScope(from: string, options: IsInAnyScopeOptions): boolean {
  const prefix = options.anyNodeId.slice(0, -1);
  if (!from.startsWith(prefix)) {
    return false;
  }
  const rest = from.slice(prefix.length);
  if (!rest.includes(".")) {
    return true;
  }
  return prefix === "" && options.rootStateIds.has(from);
}
