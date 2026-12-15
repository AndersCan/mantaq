import type {
  VizActorState,
  VizDriver,
  VizLiveState,
  VizLiveStep,
  VizStep,
  VizWatchMessage,
} from "../../schema.ts";
import { liveChildren, type LiveChildren, shiftAfterDrop } from "./live-children.ts";

/** The most steps a page keeps of one machine; the oldest is dropped when one more comes. */
export const WATCH_KEPT_STEPS = 500;

/** A message about one machine of a watched app. */
export type WatchStepMessage = Extract<VizWatchMessage, { kind: "step" }>;

/** A driver over what a watched app sent about one machine (ADR 0007): it replays, and sends nothing to the app. */
export interface WatchedDriver extends VizDriver {
  /** Takes the machine's next message. */
  take(message: WatchStepMessage): void;
  watched(): ReadonlyArray<VizStep>;
  listen(onChange: (state: VizLiveState) => void): void;
  /** Moves the cursor to the newest position, as when the reader left this machine; calls no listener. */
  toNewest(): void;
}

/** One position of the machine: the state after the p-th kept step, with what the message that made it carried. */
interface Position {
  actorState: VizActorState;
  last: VizLiveState["last"];
  after: VizLiveStep[];
  children: LiveChildren;
}

type KeptStep = Extract<VizStep, { kind: "event" }>;

/**
 * The watched driver of one machine, from its first message since the page connected. Position 0 is the base,
 * position p the state after the p-th kept step; the oldest kept step is dropped past `WATCH_KEPT_STEPS`.
 * Returned states and `watched()` are snapshots, and a caller must know that `take` moves the cursor to the
 * newest position only when it was already there.
 */
export function watchedDriver(first: WatchStepMessage): WatchedDriver {
  const kept: KeptStep[] = [];
  const positions: Position[] = [
    {
      actorState: first.state,
      last: null,
      after: [],
      children: liveChildren(
        { children: [], removed: [] },
        { sentChildren: first.state.children, at: 0 },
      ),
    },
  ];
  let cursor = 0;
  let onChange: ((state: VizLiveState) => void) | undefined;

  function viewAt(index: number): VizLiveState {
    const position = positions[index];
    return {
      state: position.actorState.state,
      regions: position.actorState.regions,
      context: position.actorState.context,
      payload: position.actorState.payload,
      children: position.children.children,
      removed: position.children.removed,
      steps: kept.slice(0, index),
      last: position.last,
      after: position.after,
      timers: [],
      effectMode: "real",
      waiting: [],
    };
  }

  function appendStep(message: WatchStepMessage, last: VizLiveStep): void {
    const step: KeptStep = { kind: "event", event: last.event, payload: null };
    if (last.actor !== undefined) {
      step.actor = last.actor;
    }
    kept.push(step);
    const newest = positions[positions.length - 1];
    positions.push({
      actorState: message.state,
      last,
      after: [...message.after],
      children: liveChildren(newest.children, {
        sentChildren: message.state.children,
        at: positions.length,
      }),
    });
  }

  function replaceNewest(message: WatchStepMessage): void {
    const newestIndex = positions.length - 1;
    const newest = positions[newestIndex];
    positions[newestIndex] = {
      actorState: message.state,
      last: newest.last,
      after: [...newest.after, ...message.after],
      children: liveChildren(newest.children, {
        sentChildren: message.state.children,
        at: newestIndex,
      }),
    };
  }

  function dropOldest(): void {
    kept.shift();
    positions.shift();
    const base = positions[0];
    positions[0] = { actorState: base.actorState, last: null, after: [], children: base.children };
    for (const [index, position] of positions.entries()) {
      positions[index] = {
        ...position,
        children: shiftAfterDrop(position.children, { count: 1 }),
      };
    }
    cursor = Math.max(0, cursor - 1);
  }

  return {
    reset(): VizLiveState {
      cursor = 0;
      return viewAt(cursor);
    },
    step(): VizLiveState {
      cursor = Math.min(cursor + 1, positions.length - 1);
      return viewAt(cursor);
    },
    take(message: WatchStepMessage): void {
      const wasAtNewest = cursor === positions.length - 1;
      if (message.last === null) {
        replaceNewest(message);
      } else {
        appendStep(message, message.last);
        if (kept.length > WATCH_KEPT_STEPS) {
          dropOldest();
        }
      }
      if (wasAtNewest) {
        cursor = positions.length - 1;
        if (onChange !== undefined) {
          onChange(viewAt(cursor));
        }
      }
    },
    watched(): ReadonlyArray<VizStep> {
      return kept.slice();
    },
    listen(listener: (state: VizLiveState) => void): void {
      onChange = listener;
    },
    toNewest(): void {
      cursor = positions.length - 1;
    },
  };
}
