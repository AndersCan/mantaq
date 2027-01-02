import type { Field, JsonObject, Reader, VizIssue } from "./validate/validate-read.ts";
import {
  isRecord,
  readBoolean,
  readCoverage,
  readEnum,
  readFiniteNumber,
  readJson,
  readList,
  readNullableString,
  readNullableStrings,
  readString,
  readStrings,
  report,
} from "./validate/validate-read.ts";
import { readFuzz, readRuns } from "./validate/validate-fuzz.ts";
import { VIZ_SCHEMA_VERSION, isAnyState, scopeOf } from "./schema.ts";
import type {
  VizDocument,
  VizEdge,
  VizEdgeKind,
  VizEdgeOrigin,
  VizEffect,
  VizEvent,
  VizField,
  VizFieldInput,
  VizJson,
  VizMachine,
  VizState,
} from "./schema.ts";
import { checkGroups } from "./validate/validate-groups.ts";
import { Either } from "@mantaq/utils";
import { readExplanation } from "./validate/validate-explanation.ts";

export type { VizIssue } from "./validate/validate-read.ts";

const EDGE_KINDS: ReadonlyArray<VizEdgeKind> = ["initial", "transition", "effect", "stay"];
const FIELD_INPUTS: ReadonlyArray<VizFieldInput> = ["text", "number", "choice", "json"];
const EDGE_ORIGINS: ReadonlyArray<VizEdgeOrigin> = ["declared", "probe", "fuzz"];

/** Where one state record sits in the document. */
interface StateRecord {
  record: JsonObject;
  path: string;
}

function readState(reader: Reader, options: StateRecord): VizState {
  const { record, path } = options;
  const state: VizState = {
    id: readString(reader, { record, key: "id", path }),
    label: readString(reader, { record, key: "label", path }),
    region: readNullableString(reader, { record, key: "region", path }),
    initial: readBoolean(reader, { record, key: "initial", path }),
    final: readBoolean(reader, { record, key: "final", path }),
    effects: readList(reader, { record, key: "effects", path }, (effectRecord, effectPath) =>
      readEffect(reader, { record: effectRecord, path: effectPath }),
    ),
    coverage: readCoverage(reader, { record, key: "coverage", path }),
    tested: readCoverage(reader, { record, key: "tested", path }),
    doc: readNullableString(reader, { record, key: "doc", path }),
  };
  const group = record["group"];
  if (typeof group === "string") state.group = group;
  if (group !== undefined && typeof group !== "string") {
    report(reader, { path: `${path}.group`, message: "expected string" });
  }
  return state;
}

interface EffectRecord {
  record: JsonObject;
  path: string;
}

function readEffect(reader: Reader, options: EffectRecord): VizEffect {
  const { record, path } = options;
  const effect: VizEffect = {
    name: readString(reader, { record, key: "name", path }),
    sends: readNullableStrings(reader, { record, key: "sends", path }),
  };
  if (record["timeouts"] !== undefined) {
    effect.timeouts = readList(reader, { record, key: "timeouts", path }, (entry, at) => ({
      event: readString(reader, { record: entry, key: "event", path: at }),
      ms: readFiniteNumber(reader, { record: entry, key: "ms", path: at }),
    }));
  }
  return effect;
}

function readEvent(reader: Reader, record: JsonObject, path: string): VizEvent {
  return {
    id: readString(reader, { record, key: "id", path }),
    internal: readBoolean(reader, { record, key: "internal", path }),
    doc: readNullableString(reader, { record, key: "doc", path }),
    payload: readFields(reader, { record, key: "payload", path }),
  };
}

function readChoices(reader: Reader, at: Field): VizJson[] {
  const value = readJson(reader, at);
  if (Array.isArray(value)) return value;
  report(reader, { path: `${at.path}.${at.key}`, message: "expected array" });
  return [];
}

function readField(reader: Reader, record: JsonObject, path: string): VizField {
  return {
    name: readString(reader, { record, key: "name", path }),
    type: readString(reader, { record, key: "type", path }),
    optional: readBoolean(reader, { record, key: "optional", path }),
    doc: readNullableString(reader, { record, key: "doc", path }),
    input: readEnum(reader, { record, key: "input", path }, FIELD_INPUTS) ?? "json",
    choices: readChoices(reader, { record, key: "choices", path }),
    sample: readJson(reader, { record, key: "sample", path }),
  };
}

function readFields(reader: Reader, at: Field): VizField[] | null {
  return at.record[at.key] === null
    ? null
    : readList(reader, at, (item, path) => readField(reader, item, path));
}

function readEdge(reader: Reader, record: JsonObject, path: string): VizEdge {
  return {
    id: readString(reader, { record, key: "id", path }),
    from: readString(reader, { record, key: "from", path }),
    event: readString(reader, { record, key: "event", path }),
    to: readNullableString(reader, { record, key: "to", path }),
    kind: readEnum(reader, { record, key: "kind", path }, EDGE_KINDS) ?? "transition",
    origin: readEnum(reader, { record, key: "origin", path }, EDGE_ORIGINS) ?? "probe",
    emits: readStrings(reader, { record, key: "emits", path }),
    contexts: readStrings(reader, { record, key: "contexts", path }),
    explanation: readExplanation(reader, { record, path }),
    doc: readNullableString(reader, { record, key: "doc", path }),
    coverage: readCoverage(reader, { record, key: "coverage", path }),
    tested: readCoverage(reader, { record, key: "tested", path }),
  };
}

/** Edge endpoints must name declared states; a dangling reference is a broken document. */
function checkReferences(reader: Reader, machine: VizMachine, path: string): void {
  const stateIds = new Set(machine.states.map((state) => state.id));
  const known = (id: string) => stateIds.has(id) || id === "__initial__" || isAnyState(id);
  machine.maps.forEach((name, index) => {
    if (!machine.regions.includes(name)) {
      report(reader, {
        path: `${path}.maps[${index}]`,
        message: `${JSON.stringify(name)} is not in regions`,
      });
    }
  });
  machine.actors.forEach((name, index) => {
    const path_ = `${path}.actors[${index}]`;
    if (!machine.regions.includes(name)) {
      report(reader, { path: path_, message: `${JSON.stringify(name)} is not in regions` });
    }
    if (machine.maps.includes(name)) {
      report(reader, { path: path_, message: `${JSON.stringify(name)} is also in maps` });
    }
  });
  machine.edges.forEach((edge, index) => {
    if (!known(edge.from)) {
      report(reader, {
        path: `${path}.edges[${index}].from`,
        message: `unknown state ${edge.from}`,
      });
    }
    const anyStay = edge.kind === "stay" && edge.to === edge.from && isAnyState(edge.from);
    if (edge.to !== null && !stateIds.has(edge.to) && !anyStay) {
      report(reader, { path: `${path}.edges[${index}].to`, message: `unknown state ${edge.to}` });
    }
  });
  machine.fuzz?.messages.forEach((message, index) => {
    const path_ = `${path}.fuzz.messages[${index}]`;
    if (!stateIds.has(message.from)) {
      report(reader, { path: `${path_}.from`, message: `unknown state ${message.from}` });
    }
    if (!machine.edges.some((edge) => edge.from === message.to && edge.event === message.event)) {
      report(reader, {
        path: `${path_}.to`,
        message: `no arrow from ${message.to} takes ${message.event}`,
      });
    }
    for (const [key, id] of [
      ["from", message.from],
      ["to", message.to],
    ] as const) {
      const scope = scopeOf(id);
      if (scope !== "" && !machine.actors.includes(scope) && !machine.maps.includes(scope)) {
        report(reader, {
          path: `${path_}.${key}`,
          message: `${JSON.stringify(scope)} is not in actors or maps`,
        });
      }
    }
    if (scopeOf(message.from) === scopeOf(message.to)) {
      report(reader, { path: path_, message: "from and to are in the same machine" });
    }
  });
  if (machine.initial !== null && !stateIds.has(machine.initial)) {
    report(reader, { path: `${path}.initial`, message: `unknown state ${machine.initial}` });
  }
}

/** `partOutputs`: an object of string lists, one per region path or map name. */
function readPartOutputs(
  reader: Reader,
  at: { record: JsonObject; path: string },
): Record<string, string[]> {
  const value = at.record["partOutputs"];
  const path = `${at.path}.partOutputs`;
  if (!isRecord(value)) {
    report(reader, { path, message: "expected object" });
    return {};
  }
  return Object.fromEntries(
    Object.keys(value).map((key) => [key, readStrings(reader, { record: value, key, path })]),
  );
}

/** `partContext`: an object of field lists, one per part; a list is a declared context type's fields. */
interface PartContextAt {
  record: JsonObject;
  path: string;
}

function readPartContext(reader: Reader, at: PartContextAt): Record<string, VizField[]> {
  const parts = at.record["partContext"];
  const path = `${at.path}.partContext`;
  if (!isRecord(parts)) {
    report(reader, { path, message: "expected object" });
    return {};
  }
  return Object.fromEntries(
    Object.keys(parts).flatMap((key) => {
      const fields = readFields(reader, { record: parts, key, path });
      return fields === null ? [] : [[key, fields]];
    }),
  );
}

function readMachine(reader: Reader, record: JsonObject, path: string): VizMachine {
  const machine: VizMachine = {
    id: readString(reader, { record, key: "id", path }),
    initial: readNullableString(reader, { record, key: "initial", path }),
    regions: readStrings(reader, { record, key: "regions", path }),
    maps: readStrings(reader, { record, key: "maps", path }),
    actors: readStrings(reader, { record, key: "actors", path }),
    states: readList(reader, { record, key: "states", path }, (item, at) =>
      readState(reader, { record: item, path: at }),
    ),
    outputs: readStrings(reader, { record, key: "outputs", path }),
    partOutputs: readPartOutputs(reader, { record, path }),
    partContext: readPartContext(reader, { record, path }),
    context: readFields(reader, { record, key: "context", path }),
    events: readList(reader, { record, key: "events", path }, (item, at) =>
      readEvent(reader, item, at),
    ),
    edges: readList(reader, { record, key: "edges", path }, (item, at) =>
      readEdge(reader, item, at),
    ),
    fuzz: readFuzz(reader, { record, path }),
    runs: readRuns(reader, { record, path }),
  };
  checkReferences(reader, machine, path);
  checkGroups(reader, { machine, path });
  return machine;
}

/**
 * Read an untrusted value (parsed JSON) as an viz document. Returns every
 * issue found, not just the first, so a broken file can be fixed in one pass.
 */
export function validateViz(value: unknown): Either<VizIssue[], VizDocument> {
  const reader: Reader = { issues: [] };
  if (!isRecord(value)) return Either.left([{ path: "$", message: "expected object" }]);
  if (value["schemaVersion"] !== VIZ_SCHEMA_VERSION) {
    return Either.left([
      {
        path: "$.schemaVersion",
        message: `expected ${VIZ_SCHEMA_VERSION}, got ${JSON.stringify(value["schemaVersion"])}`,
      },
    ]);
  }
  const machines = readList(reader, { record: value, key: "machines", path: "$" }, (item, at) =>
    readMachine(reader, item, at),
  );
  if (reader.issues.length > 0) return Either.left(reader.issues);
  const document: VizDocument = { schemaVersion: VIZ_SCHEMA_VERSION, machines };
  return Either.right(document);
}

/** Parse JSON text and validate it. JSON syntax errors become an issue at `$`. */
export function parseViz(text: string): Either<VizIssue[], VizDocument> {
  const parsed = Either.from((): unknown => JSON.parse(text));
  if (Either.isLeft(parsed)) {
    const reason = parsed[0] instanceof Error ? parsed[0].message : String(parsed[0]);
    return Either.left([{ path: "$", message: `invalid JSON: ${reason}` }]);
  }
  return validateViz(parsed[1]);
}
