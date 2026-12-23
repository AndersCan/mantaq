import type { CoverageReport } from "./types.ts";
import type { ActorGraph, GraphEdge, History, TransitionRecord } from "@mantaq/traversal";
import { INITIAL_NODE_ID, isAnyNode } from "@mantaq/traversal";

export function computeCoverage(graph: ActorGraph, tracked: { history: History }): CoverageReport {
  const visitedStates = tracked.history.visitedStates();
  const effects = tracked.history.effects();
  const run = { graph, records: tracked.history.transitions() };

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
  const transitionsVisited = graphEdges.filter((edge) => isEdgeFired(edge, run)).length;
  const transitionsUncovered = graphEdges
    .filter((edge) => !isEdgeFired(edge, run))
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

/** Whether the recorded run took this edge. */
export function isEdgeFired(
  edge: GraphEdge,
  run: { graph: ActorGraph; records: TransitionRecord[] },
): boolean {
  if (isAnyNode(edge.source)) return isAnyEdgeFired(edge, run);
  return isFired(run.records, { from: edge.source, event: edge.label });
}

export function isFired(
  records: TransitionRecord[],
  expected: { from: string; event: string },
): boolean {
  return records.some((record) => record.from === expected.from && record.event === expected.event);
}

/**
 * True when a recorded transition covers the any-edge: same event, same scope, and it went to the edge's target.
 * An edge without `to` stays put, so its target is the any node and a record counts when it did not move.
 * A state's own handler decides first, so a move that handler declares is not the any-edge's.
 */
function isAnyEdgeFired(
  edge: GraphEdge,
  run: { graph: ActorGraph; records: TransitionRecord[] },
): boolean {
  const { graph, records } = run;
  const isStay = isAnyNode(edge.target);
  const states = statesInScope(graph, { anyNodeId: edge.source });
  return records.some((record) => {
    if (record.event !== edge.label || !states.has(record.from)) return false;
    if (isStay) return record.to === record.from;
    const isOwnMove = graph.edges.some(
      (own) =>
        own.source === record.from &&
        own.label === record.event &&
        own.target === record.to &&
        own.isDeclared === true &&
        own.isStay !== true,
    );
    return record.to === edge.target && !isOwnMove;
  });
}

/** The states an any-state node stands for: those of its own scope. A label is the bare state name, dots included. */
function statesInScope(graph: ActorGraph, options: { anyNodeId: string }): Set<string> {
  const prefix = options.anyNodeId.slice(0, -1);
  const states = graph.nodes.filter((node) => !node.isAny && node.id === prefix + node.label);
  return new Set(states.map((node) => node.id));
}
