import type { WatchFailure } from "../watch/watch-screen.ts";

/** What an empty step list says in a watch (ADR 0007) before the app took a step. */
export const WATCH_NO_STEPS =
  "No steps since this page connected. Each step the app takes appears here.";

/** Why a click on a drawn arrow sends nothing in a watch: the reader takes no steps from the page. */
export const WATCH_NO_SEND = "A watch takes no steps from this page.";

/** Under the flow board in a watch: its routes are not shown here, so the order of the machines is unknown. */
export const WATCH_NO_ORDER =
  "This page does not show which machine hands its output to which, so the order of these machines is unknown.";

/** What Details say in a watch while nothing is selected: a click on an arrow sends nothing there. */
export const WATCH_DETAILS_HINT = "Click a state, or an arrow's ?, to see it here.";

/**
 * Above the declared context fields of a watched machine whose app does not share its context. A context of
 * `null` means not shared: an app that shares a literal `null` reads the same.
 */
export const WATCH_UNSHARED_CONTEXT =
  "The app does not share this machine's context; these are the fields it declares.";

/** After where the walk is, outside an entered group, in a watch: going back shows it; nothing walks on. */
export const WATCH_GO_BACK = " Go back to see it.";

/** The status line when a machine could not be drawn: the app's id and the error's message, as they are. */
export function drawFailedText(failure: WatchFailure): string {
  return `This page could not draw ${failure.machine}: ${failure.message}.`;
}
