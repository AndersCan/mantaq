# 0006. Each part carries its own context fields

Status: accepted.

## Context

An opened part of a machine shows its Context tab. The part is a region or an actor that the
machine owns (ADR 0001, 0004). Before this change, the part was built from the root machine, so
the tab listed the root's fields. On a whole-app board, opening `join` listed the app's `page`
instead of join's `error` and `asks`.

The document had no place for a part's context fields. `context` is the machine's own. The
fields of a child actor's context type never reached the `VizMachine` that the viewer reads.

## Decision

Schema 20 adds `VizMachine.partContext: Record<string, VizField[]>`. It works like `partOutputs`
(ADR 0001), but a key is only the name of an actor that a machine's result returns beside `.actor`.
Each value is the field list of that actor's context type, in declared order. An actor with no
context type is left out, and so is a returned value that is not an actor. The machine's own
fields stay in `context`.

`@mantaq/inspect` fills it in `discover.ts` (`partContextOf`), for exported machines, from each
returned actor's context type. `structure.ts` writes `partContext: {}`.

The validator refuses a `partContext` that is not an object. It drops a part whose field list is
`null`. It refuses a schema 19 document. A hand-built machine sets `partContext: {}`.

The viewer's Context tab, with a part open, reads `partContext[part]`. It never shows the root's
fields. Closing the part shows the machine's own `context` again. If the part has no entry, the
tab is left out.

## Rejected options

- Emit each child actor as its own `VizMachine` in `machines`, and look it up by actor id. No new
  field, but the document grows with every child, and the boards would be built differently. It
  also splits one machine across two entries, against ADR 0001.
- Leave the Context tab out for an opened part until the fields are known. It hides information
  that the document can carry, so it is only a stopgap.
- Read the child's context type in the viewer. The viewer has no source code, and the document
  is the only input it reads.

## Consequences

- A reader that wants a part's fields reads `partContext[part]`, the same key it uses for
  `partOutputs`.
- Documents written by inspect for schema 19 are refused. Producers must upgrade together with
  the viewer.
- Region paths nested inside another part are not yet covered. A follow-up can add them the same
  way.
