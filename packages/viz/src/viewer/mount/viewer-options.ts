import type { EnteredGroup } from "../graph.ts";
import type { VizDriver, VizLiveState, VizOutputRoutes } from "../../schema.ts";

/** Why the viewer tells the host where it is. */
export type NavigatedBy = "path" | "walk";

export interface ViewerOptions {
  /** Machine to show; defaults to the first. */
  machine?: string;
  /** Live steps (from `?step=`) replayed through `driver`; ignored without one. */
  steps?: ReadonlyArray<string>;
  /**
   * Runs the machine for real: steps go to the driver and the cursor follows its state.
   * The driver runs one machine.
   */
  driver?: VizDriver;
  /** Name of a run in the shown machine's `runs` to open on (from `?run=`). Wins over `steps`. Replays only with a `driver`. */
  run?: string;
  /** Payload fields changed in the send forms, as `event=<json object>` (from `?payload=`); they win over `values`. */
  payloads?: ReadonlyArray<string>;
  /** Old links: a field value by name, as `name=<json>` (from `?value=`), for every event with a field of that name. */
  values?: ReadonlyArray<string>;
  /** Where to open from the root, one value per step (from `?focus=`): a machine's name on a board, else a group node's id (`@payment`) to enter that group. Values that do not resolve are dropped. */
  focus?: ReadonlyArray<string>;
  /** Called after every walk, payload change or move along the focus path, e.g. to replay the walk after a redraw. */
  onNavigate?: (where: {
    /** "path": the reader moved along the path; "walk": a step or a payload change. */
    by: NavigatedBy;
    machine: string;
    steps: string[];
    payloads: string[];
    focus: string[];
  }) => void;
  /** Live: where each machine's outputs go, so a step can name the machine it told. Unset: output names only. */
  routes?: VizOutputRoutes;
  /** Live only (ignored without `driver`): a first "Screen" tab, open by default, holding what this returns for the cursor's state, or, while a state is selected, for that state as a throwaway copy reaches it. */
  screen?: (state: VizLiveState) => Node;
  /** Open with only the diagram and a "Show controls" button, e.g. a docs page that explains one idea. Default false. */
  diagramOnly?: boolean;
  /** Called when the reader enters a group, before the viewer draws it: the group node's id (`node`) and the group's name. The viewer shows the group itself. */
  onEnterGroup?: (entered: EnteredGroup) => void;
  /** Opened from a flow board: the path starts `Flow › <order> <machine>` and `Flow` calls `back`. `order` is undefined for a machine no handoff reaches. */
  flow?: FlowTrail;
}

/** How a machine opened from a flow board names its place there. */
export interface FlowTrail {
  /** The machine's number on the board, from 1; undefined when it has none. */
  order: number | undefined;
  /** Goes back to the flow board. The caller focuses the machine's box there (`focusMachine`), since the viewer's own DOM is removed. */
  back: () => void;
}
