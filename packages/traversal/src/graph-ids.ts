import type { Snapshot } from "@mantaq/core";
import type { GraphNode } from "./types.ts";

export const INITIAL_NODE_ID = "__initial__";

/** Source of `onAny` edges: any non-final state of the machine (`region.*` inside a region). */
export const ANY_NODE_NAME = "*";

export function isAnyNode(id: string): boolean {
  return id === ANY_NODE_NAME || id.endsWith(`.${ANY_NODE_NAME}`);
}

export function collectActiveStates(
  snapshot: Snapshot,
  options: { prefix: string; activeSet: Set<string> },
): void {
  if (!snapshot.path) return;
  const currentName = snapshot.path[snapshot.path.length - 1];
  if (!currentName) return;

  const fullId = nodeId({ prefix: options.prefix, name: currentName });
  options.activeSet.add(fullId);

  if (snapshot.regions && !snapshot.done && !snapshot.error) {
    for (const [regionName, regionSnapshot] of Object.entries(snapshot.regions)) {
      const regionPrefix = nodeId({ prefix: options.prefix, name: regionName });
      collectActiveStates(regionSnapshot, { prefix: regionPrefix, activeSet: options.activeSet });
    }
  }
}

export function nodeId(identity: { prefix: string; name: string }): string {
  return identity.prefix ? `${identity.prefix}.${identity.name}` : identity.name;
}

/**
 * The region a node is in: "" at the root, "r." inside region r. A state name
 * can hold dots too, so the label (the bare state name) is cut off the id. A
 * hand-built id that does not end with its label is cut after its last dot.
 */
export function scopeOf(node: Pick<GraphNode, "id" | "label">): string {
  if (isAnyNode(node.id)) return node.id.slice(0, node.id.length - ANY_NODE_NAME.length);
  if (node.label !== "" && node.id.endsWith(node.label)) {
    return node.id.slice(0, node.id.length - node.label.length);
  }
  return node.id.slice(0, node.id.lastIndexOf(".") + 1);
}

export function collectActorsFromSnapshot(snapshot: Snapshot): Set<string> {
  const activeSet = new Set<string>();
  collectActiveStates(snapshot, { prefix: "", activeSet });
  return activeSet;
}
