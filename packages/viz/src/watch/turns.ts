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
  turnStarted(): (message: StepMessage) => void;
}

/** One machine being watched. */
export interface MachineTurns {
  /** Where the machine is now, as a step message that took no step. */
  now(): StepMessage;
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
 * A hook heard while a message is being passed starts no turn; `stop()` ends sending, and `now()` still reads state.
 */
export function machineTurns(made: Made, options: TurnOptions): MachineTurns {
  let turn: Turn | undefined;
  let watching = false;
  let stopped = false;
  let busy = false;

  function quietly<T>(read: () => T): T {
    const wasBusy = busy;
    busy = true;
    try {
      return read();
    } finally {
      busy = wasBusy;
    }
  }

  function startedSend(): ((message: StepMessage) => void) | undefined {
    try {
      return options.turnStarted();
    } catch {
      return undefined;
    }
  }

  function turnFor(): Turn | undefined {
    const muted = stopped || busy;
    if (!watching || muted) return undefined;
    if (turn === undefined) {
      const started: Turn = { entries: [], send: startedSend() };
      turn = started;
      options.defer(() => endTurn(started));
    }
    return turn;
  }

  function touch(): void {
    turnFor();
  }

  function buildStep(entries: VizLiveStep[]): StepMessage {
    const rootIndex = entries.findIndex((entry) => entry.actor === undefined);
    const lastIndex = rootIndex === -1 ? 0 : rootIndex;
    const first = entries[lastIndex];
    const last = first === undefined ? nullLast() : sharedEntry(first, options);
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
    turn = undefined;
    const send = ended.send;
    if (stopped || send === undefined) return;
    quietly(() => {
      try {
        send(buildStep(ended.entries));
      } catch {
        return;
      }
    });
  }

  const hooks: ObserveHooks = {
    entry: (entry) => {
      const current = turnFor();
      if (current === undefined) return;
      current.entries.push({ ...entry, sent: [...entry.sent] });
    },
    joined: touch,
    left: touch,
    sent: (type) => {
      const current = turnFor();
      const kept = current?.entries.at(-1);
      kept?.sent.push(type);
    },
    changed: touch,
  };
  const observeOptions: ObserveOptions = { hooks };
  if (options.share === undefined) observeOptions.context = nullJson;
  const observed = observe(made, observeOptions);
  watching = true;

  return {
    now: () =>
      quietly(() => ({
        kind: "step",
        machine: options.machine,
        last: nullLast(),
        after: [],
        state: sharedState(observed.where(), options),
      })),
    stop: () => {
      if (stopped) return;
      stopped = true;
      observed.stop();
    },
  };
}
