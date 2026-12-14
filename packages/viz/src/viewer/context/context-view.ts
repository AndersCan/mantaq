import type { VizField, VizJson, VizMachine } from "../../schema.ts";
import { WATCH_UNSHARED_CONTEXT } from "../watch-texts/texts.ts";
import { html } from "../dom.ts";

export interface ContextViewOptions {
  /** The fields the shown machine or part declares; null = no object context type. */
  declared: VizMachine["context"];
  /** The live context while a driver runs; unset without one. */
  live?: VizJson;
  /** False when the tab shows a part, whose live values are not shown here. Default true. */
  own?: boolean;
  /** A watched app that does not share the context (ADR 0007; its context is `null`, also a shared literal `null`): the declared fields show, saying so. */
  unshared?: boolean;
}

type Row = { name: string; value: Array<Node | string> };

function isFields(value: VizJson): value is Record<string, VizJson> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rowList(doc: Document, rows: ReadonlyArray<Row>): HTMLElement {
  return html(
    doc,
    "dl",
    {},
    rows.flatMap((row) => [
      html(doc, "dt", {}, [row.name]),
      html(doc, "dd", { "data-context-key": row.name }, row.value),
    ]),
  );
}

interface LiveRowsOptions {
  live: VizJson;
  declared: ReadonlyArray<VizField>;
}

/** The declared fields first, in their order ("not set" when absent), then any other key. */
function liveRows(doc: Document, options: LiveRowsOptions): Row[] {
  const fields = isFields(options.live) ? options.live : {};
  const names = [
    ...new Set([...options.declared.map((field) => field.name), ...Object.keys(fields)]),
  ];
  return names.map((name) => {
    const held = fields[name];
    return {
      name,
      value: held === undefined ? ["not set"] : [html(doc, "code", {}, [JSON.stringify(held)])],
    };
  });
}

function declaredRows(doc: Document, declared: ReadonlyArray<VizField>): Row[] {
  return declared.map((field) => ({
    name: field.name,
    value: [
      html(doc, "code", {}, [field.type]),
      field.optional ? " (optional)" : "",
      field.doc === null ? "" : html(doc, "p", { class: "doc" }, [field.doc]),
    ],
  }));
}

/** The Context tab, read only: the live context while a driver runs, else the context fields the shown machine or part declares; undefined when it would be empty. */
export function contextView(doc: Document, options: ContextViewOptions): HTMLElement | undefined {
  const declared = options.declared ?? [];
  const { live } = options;
  if (live !== undefined) {
    const other = !isFields(live) && live !== null;
    if (other) {
      return html(doc, "section", { class: "explore-context", "data-context": "live" }, [
        html(doc, "code", {}, [JSON.stringify(live)]),
      ]);
    }
    const rows = liveRows(doc, { live, declared });
    if (rows.length === 0) return undefined;
    return html(doc, "section", { class: "explore-context", "data-context": "live" }, [
      rowList(doc, rows),
    ]);
  }
  if (declared.length === 0) return undefined;
  const ownIntro =
    options.unshared === true
      ? WATCH_UNSHARED_CONTEXT
      : "The fields the machine declares. A live run shows their values.";
  const intro =
    options.own === false
      ? "The fields this part declares. Its live values are not shown here."
      : ownIntro;
  return html(doc, "section", { class: "explore-context", "data-context": "declared" }, [
    html(doc, "p", { class: "muted" }, [intro]),
    rowList(doc, declaredRows(doc, declared)),
  ]);
}
