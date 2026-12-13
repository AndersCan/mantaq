import type { VizDocument, VizWatchMessage } from "../../schema.ts";
import type { FlowBoardOptions } from "../flow/board-mount.ts";
import { mountFlowBoard } from "../flow/board-mount.ts";
import { flowOrderOf } from "../flow/flow.ts";
import type { ViewerOptions } from "../mount/viewer-options.ts";
import { mountViewer } from "../viewer.ts";
import type { WatchedDriver, WatchStepMessage } from "../watched/watched-driver.ts";
import { watchedDriver } from "../watched/watched-driver.ts";

/** A machine, or the board, that the page could not draw. */
export interface WatchFailure {
  /** The machine's id; for the board, the ids of the open's machines joined with ", ". */
  machine: string;
  /** The error's `message` when it is an `Error`, else `String(error)`. */
  message: string;
}

export interface WatchScreenOptions {
  /** Called after each viewer or board mount into the root, also one that threw. */
  mounted: () => void;
  /** Called when a mount throws, before `mounted`. */
  failed: (failure: WatchFailure) => void;
}

interface AttemptOptions {
  machine: string;
  render: () => void;
}

interface BoardOptions {
  viewed: VizDocument;
  focusMachine: string | undefined;
}

interface MachineOptions {
  viewed: VizDocument;
  machine: string;
}

/** The mutable state one watched screen keeps between messages. */
interface ScreenState {
  root: HTMLElement;
  failed: (failure: WatchFailure) => void;
  mounted: () => void;
  drivers: Map<string, WatchedDriver>;
  stale: Set<string>;
  doc: VizDocument | undefined;
  order: Map<string, number>;
  viewing: string | undefined;
}

/**
 * Shows a watched app (ADR 0007) in `root`. Returns the function that takes its messages in arrival order.
 * An open replaces the document and drops every driver; a step is ignored unless its machine is in that
 * document, and a machine's viewer is mounted again only when its first step or a failed mount calls for it.
 * A throwing mount is reported through `failed` and does not stop later messages.
 */
export function watchScreen(
  root: HTMLElement,
  options: WatchScreenOptions,
): (message: VizWatchMessage) => void {
  const state: ScreenState = {
    root,
    failed: options.failed,
    mounted: options.mounted,
    drivers: new Map<string, WatchedDriver>(),
    stale: new Set<string>(),
    doc: undefined,
    order: new Map<string, number>(),
    viewing: undefined,
  };
  return (message) => {
    if (message.kind === "open") {
      open(state, message.viz);
      return;
    }
    step(state, message);
  };
}

function attempt(state: ScreenState, attemptOptions: AttemptOptions): boolean {
  let ok = true;
  try {
    attemptOptions.render();
  } catch (error: unknown) {
    ok = false;
    state.failed({
      machine: attemptOptions.machine,
      message: error instanceof Error ? error.message : String(error),
    });
  }
  state.mounted();
  return ok;
}

function mountBoard(state: ScreenState, board: BoardOptions): void {
  const boardOptions: FlowBoardOptions = {
    viz: board.viewed,
    noRoutes: true,
    open: (machine) => {
      showMachine(state, { viewed: board.viewed, machine });
    },
  };
  if (board.focusMachine !== undefined) {
    boardOptions.focusMachine = board.focusMachine;
  }
  attempt(state, {
    machine: idsOf(board.viewed),
    render: () => {
      mountFlowBoard(state.root, boardOptions);
    },
  });
}

function back(state: ScreenState, left: MachineOptions): void {
  const driver = state.drivers.get(left.machine);
  if (driver !== undefined) {
    driver.listen(() => undefined);
    driver.toNewest();
  }
  state.viewing = undefined;
  mountBoard(state, { viewed: left.viewed, focusMachine: left.machine });
}

function showMachine(state: ScreenState, shown: MachineOptions): void {
  const { viewed, machine } = shown;
  state.viewing = machine;
  const viewerOptions: ViewerOptions = {};
  if (viewed.machines.length > 1) {
    viewerOptions.machine = machine;
    viewerOptions.flow = {
      order: state.order.get(machine),
      back: () => {
        back(state, { viewed, machine });
      },
    };
  }
  const driver = state.drivers.get(machine);
  if (driver !== undefined) {
    viewerOptions.driver = driver;
  }
  const ok = attempt(state, {
    machine,
    render: () => {
      mountViewer(state.root, viewed, viewerOptions);
    },
  });
  if (ok) {
    state.stale.delete(machine);
  } else {
    state.stale.add(machine);
  }
}

function open(state: ScreenState, viewed: VizDocument): void {
  const previous = state.viewing;
  state.doc = viewed;
  state.drivers.clear();
  state.stale.clear();
  state.order = flowOrderOf(viewed.machines, {});
  const [only] = viewed.machines;
  if (viewed.machines.length > 1) {
    const kept = viewed.machines.find((machine) => machine.id === previous);
    if (kept !== undefined) {
      showMachine(state, { viewed, machine: kept.id });
    } else {
      state.viewing = undefined;
      mountBoard(state, { viewed, focusMachine: undefined });
    }
  } else if (only !== undefined) {
    showMachine(state, { viewed, machine: only.id });
  } else {
    state.viewing = undefined;
    attempt(state, {
      machine: "",
      render: () => {
        mountViewer(state.root, viewed, {});
      },
    });
  }
}

function step(state: ScreenState, message: WatchStepMessage): void {
  const current = state.doc;
  if (current === undefined) {
    return;
  }
  const machine = message.machine;
  if (!current.machines.some((candidate) => candidate.id === machine)) {
    return;
  }
  const driver = state.drivers.get(machine);
  if (driver === undefined) {
    state.drivers.set(machine, watchedDriver(message));
    if (state.viewing === machine) {
      showMachine(state, { viewed: current, machine });
    }
    return;
  }
  driver.take(message);
  if (state.viewing === machine && state.stale.has(machine)) {
    showMachine(state, { viewed: current, machine });
  }
}

function idsOf(viewed: VizDocument): string {
  const ids = viewed.machines.map((machine) => machine.id);
  return ids.join(", ");
}
