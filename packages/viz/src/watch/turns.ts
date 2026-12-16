import type { VizJson, VizLiveStep, VizWatchMessage } from "../schema.ts";
import { type Made, observe, type ObserveHooks, type ObserveOptions } from "./observe/observe.ts";
import { sharedEntry, sharedState, type ShareOptions } from "./share.ts";

/** A step message of a watch. */
export type StepMessage = Extract<VizWatchMessage, { kind: "step" }>;

/** The machine's id and share, when a turn's message goes out, and where it goes. */
export interface TurnOptions extends ShareOptions {
  /** Runs `run` once the current synchronous turn has ended. */
  defer(run: () => void): void;
  /** Called once as a turn starts; the function it returns takes that turn's message. */
  turnSender(): (message: StepMessage) => void;
}

/** One machine being watched. */
export interface MachineTurns {
  /** Where the machine is now, as a step message that took no step. */
  snapshot(): StepMessage;
  /** Stop watching; the machine runs on. */
  stop(): void;
}

/** A turn in progress: the entries it kept, and the function its message goes to. */
interface Turn {
  entries: VizLiveStep[];
  send?: (message: StepMessage) => void;
}

function nullJson(): VizJson {
  return JSON.parse("null");
}

function nullLast(): StepMessage["last"] {
  return JSON.parse("null");
}

/**
 * Watches one machine and sends one step message per synchronous turn that changes it, deferred to the turn's end.
 * A hook heard while a message is being passed starts no turn; `stop()` ends sending, and `snapshot()` still reads state.
 */
export function machineTurns(made: Made, options: TurnOptions): MachineTurns {
  let currentTurn: Turn | undefined;
  let isWatching = false;
  let isStopped = false;
  let isBusy = false;

  function quietly<T>(read: () => T): T {
    const wasBusy = isBusy;
    isBusy = true;
    try {
      return read();
    } finally {
      isBusy = wasBusy;
    }
  }

  function startedSend(): ((message: StepMessage) => void) | undefined {
    try {
      return options.turnSender();
    } catch {
      return undefined;
    }
  }

  function turnFor(): Turn | undefined {
    const isMuted = isStopped || isBusy;
    if (!isWatching || isMuted) return undefined;
    if (currentTurn === undefined) {
      const started: Turn = { entries: [], send: startedSend() };
      currentTurn = started;
      options.defer(() => endTurn(started));
    }
    return currentTurn;
  }

  function touch(): void {
    turnFor();
  }

  function buildStep(entries: VizLiveStep[]): StepMessage {
    const rootIndex = entries.findIndex((entry) => entry.actor === undefined);
    const lastIndex = rootIndex === -1 ? 0 : rootIndex;
    const lastEntry = entries[lastIndex];
    const last = lastEntry === undefined ? nullLast() : sharedEntry(lastEntry, options);
    const after: VizLiveStep[] = [];
    for (const [index, entry] of entries.entries()) {
      if (index !== lastIndex) after.push(sharedEntry(entry, options));
    }
    return {
      kind: "step",
      machine: options.machine,
      last,
      after,
      state: sharedState(observed.where(), options),
    };
  }

  function endTurn(ended: Turn): void {
    currentTurn = undefined;
    const send = ended.send;
    if (isStopped || send === undefined) return;
    quietly(() => {
      try {
        send(buildStep(ended.entries));
      } catch {
        return;
      }
    });
  }

  const hooks: ObserveHooks = {
    stepTaken: (entry) => {
      const current = turnFor();
      if (current === undefined) return;
      current.entries.push({ ...entry, sent: [...entry.sent] });
    },
    joined: touch,
    left: touch,
    outputSent: (type) => {
      const current = turnFor();
      const latest = current?.entries.at(-1);
      latest?.sent.push(type);
    },
    changed: touch,
  };
  const observeOptions: ObserveOptions = { hooks };
  if (options.share === undefined) observeOptions.context = nullJson;
  const observed = observe(made, observeOptions);
  isWatching = true;

  return {
    snapshot: () =>
      quietly(() => ({
        kind: "step",
        machine: options.machine,
        last: nullLast(),
        after: [],
        state: sharedState(observed.where(), options),
      })),
    stop: () => {
      if (isStopped) return;
      isStopped = true;
      observed.stop();
    },
  };
}
