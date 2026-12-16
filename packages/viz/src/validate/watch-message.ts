import { validateViz } from "../validate.ts";
import type { VizIssue } from "../validate.ts";
import type {
  VizActorRef,
  VizActorState,
  VizChild,
  VizLiveOutcome,
  VizLiveState,
  VizLiveStep,
  VizMessage,
  VizWatchMessage,
} from "../schema.ts";
import { Either } from "@mantaq/utils";
import type { Field, JsonObject, Reader } from "./validate-read.ts";
import {
  isRecord,
  readEnum,
  readJson,
  readList,
  readNullableString,
  readString,
  readStrings,
  report,
} from "./validate-read.ts";

const KIND: ReadonlyArray<"open" | "step"> = ["open", "step"];
const OUTCOMES: ReadonlyArray<VizLiveOutcome> = ["transition", "stay", "ignored", "missing"];

/** A record and the path it sits at, passed as one options object. */
interface PathRecord {
  record: JsonObject;
  path: string;
}

/**
 * Parse one watched-app message (ADR 0007) from JSON text. Returns every issue, not just the first,
 * with paths as validate.ts writes them. An "open" message delegates `viz` to validateViz. Right values
 * hold only the schema fields; unknown fields are dropped.
 */
export function parseWatchMessage(text: string): Either<VizIssue[], VizWatchMessage> {
  const parsed = Either.from((): { value: unknown } => ({ value: JSON.parse(text) }));
  if (Either.isLeft(parsed)) {
    const reason = parsed[0] instanceof Error ? parsed[0].message : String(parsed[0]);
    return Either.left([{ path: "$", message: `invalid JSON: ${reason}` }]);
  }
  const parsedMessage = parsed[1].value;
  if (!isRecord(parsedMessage)) return Either.left([{ path: "$", message: "expected object" }]);
  const reader: Reader = { issues: [] };
  const kind = readEnum(reader, { record: parsedMessage, key: "kind", path: "$" }, KIND);
  switch (kind) {
    case "open":
      return readOpen(reader, parsedMessage);
    case "step":
      return readStep(reader, parsedMessage);
    default:
      return Either.left(reader.issues);
  }
}

function readOpen(reader: Reader, record: JsonObject): Either<VizIssue[], VizWatchMessage> {
  const viz = record["viz"];
  if (!isRecord(viz)) {
    report(reader, { path: "$.viz", message: "expected object" });
    return Either.left(reader.issues);
  }
  const checked = validateViz(viz);
  if (Either.isLeft(checked)) {
    for (const issue of checked[0]) {
      const restOfPath = issue.path.slice(1);
      report(reader, { path: `$.viz${restOfPath}`, message: issue.message });
    }
    return Either.left(reader.issues);
  }
  const message: VizWatchMessage = { kind: "open", viz: checked[1] };
  return Either.right(message);
}

function readStep(reader: Reader, record: JsonObject): Either<VizIssue[], VizWatchMessage> {
  const machine = readString(reader, { record, key: "machine", path: "$" });
  const last = readLast(reader, record);
  const after = readList(reader, { record, key: "after", path: "$" }, (stepRecord, path) =>
    readLiveStep(reader, { record: stepRecord, path }),
  );
  const state = readActorState(reader, record);
  if (state === undefined || reader.issues.length > 0) return Either.left(reader.issues);
  const message: VizWatchMessage = { kind: "step", machine, last, after, state };
  return Either.right(message);
}

function readLast(reader: Reader, record: JsonObject): VizLiveState["last"] {
  const lastValue = record["last"];
  if (lastValue === null) return null;
  if (isRecord(lastValue)) return readLiveStep(reader, { record: lastValue, path: "$.last" });
  report(reader, { path: "$.last", message: "expected null or object" });
  return null;
}

function readLiveStep(reader: Reader, options: PathRecord): VizLiveStep {
  const { record, path } = options;
  function at(key: string): Field {
    return { record, key, path };
  }
  const from = readString(reader, at("from"));
  const event = readString(reader, at("event"));
  const toState = readString(reader, at("to"));
  const outcome = readEnum(reader, at("outcome"), OUTCOMES) ?? "missing";
  const actor = readActor(reader, at("actor"));
  const effects = readStrings(reader, at("effects"));
  const sent = readStrings(reader, at("sent"));
  const context = readJson(reader, at("context"));
  const error = readNullableString(reader, at("error"));
  const step: VizLiveStep = {
    from,
    event,
    to: toState,
    outcome,
    effects,
    sent,
    context,
    error,
  };
  if (actor !== undefined) step.actor = actor;
  const message = readMessage(reader, at("message"));
  if (message !== undefined) step.message = message;
  return step;
}

function readActor(reader: Reader, at: Field): VizActorRef | undefined {
  const actorValue = at.record[at.key];
  if (actorValue === undefined) return undefined;
  if (isRecord(actorValue)) {
    const region = actorValue["region"];
    if (typeof region === "string") return { region };
    const map = actorValue["map"];
    const key = actorValue["key"];
    if (typeof map === "string" && typeof key === "string") return { map, key };
  }
  report(reader, { path: `${at.path}.${at.key}`, message: "expected {region} or {map, key}" });
  return undefined;
}

function readMessage(reader: Reader, at: Field): VizMessage | undefined {
  const messageValue = at.record[at.key];
  if (messageValue === undefined) return undefined;
  const messagePath = `${at.path}.${at.key}`;
  if (!isRecord(messageValue)) {
    report(reader, { path: messagePath, message: "expected object" });
    return undefined;
  }
  const sender = readNullableString(reader, {
    record: messageValue,
    key: "sender",
    path: messagePath,
  });
  const dropped = readDropped(reader, { record: messageValue, key: "dropped", path: messagePath });
  const message: VizMessage = { sender, dropped };
  if (messageValue["payload"] !== undefined) {
    message.payload = readJson(reader, { record: messageValue, key: "payload", path: messagePath });
  }
  return message;
}

function readDropped(reader: Reader, at: Field): VizMessage["dropped"] {
  const droppedValue = at.record[at.key];
  if (droppedValue === null || droppedValue === "noHandler") return droppedValue;
  report(reader, { path: `${at.path}.${at.key}`, message: "expected noHandler or null" });
  return null;
}

function readActorState(reader: Reader, record: JsonObject): VizActorState | undefined {
  const stateValue = record["state"];
  if (!isRecord(stateValue)) {
    report(reader, { path: "$.state", message: "expected object" });
    return undefined;
  }
  const stateRecord: JsonObject = stateValue;
  function at(key: string): Field {
    return { record: stateRecord, key, path: "$.state" };
  }
  const state = readString(reader, at("state"));
  const regions = readRegions(reader, at("regions"));
  if (regions === undefined) return undefined;
  const children = readList(reader, at("children"), (childRecord, path) =>
    readChild(reader, { record: childRecord, path }),
  );
  const context = readJson(reader, at("context"));
  const payload = readJson(reader, at("payload"));
  return { state, regions, children, context, payload };
}

function readRegions(reader: Reader, at: Field): Record<string, string> | undefined {
  const regionsValue = at.record[at.key];
  const regionsPath = `${at.path}.${at.key}`;
  if (!isRecord(regionsValue)) {
    report(reader, { path: regionsPath, message: "expected object" });
    return undefined;
  }
  const entries: Array<[string, string]> = [];
  for (const key of Object.keys(regionsValue)) {
    entries.push([key, readString(reader, { record: regionsValue, key, path: regionsPath })]);
  }
  return Object.fromEntries(entries);
}

function readChild(reader: Reader, options: PathRecord): VizChild {
  const { record, path } = options;
  function at(key: string): Field {
    return { record, key, path };
  }
  return {
    map: readString(reader, at("map")),
    key: readString(reader, at("key")),
    state: readString(reader, at("state")),
  };
}
