import type { VizField, VizJson } from "@mantaq/viz";
import ts from "typescript";
import type { LoadedSource } from "./program.ts";

/** Most samples one type yields; unions and object variants stop here. */
const MAX_SAMPLES = 8;
/** Deepest nesting followed; deeper values become null. */
const MAX_DEPTH = 5;

export interface Walk {
  checker: ts.TypeChecker;
  node: ts.Node;
  depth: number;
}

function unique(values: ReadonlyArray<VizJson>): VizJson[] {
  const seen = new Set<string>();
  return values
    .filter((value) => {
      const key = JSON.stringify(value);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_SAMPLES);
}

const PRIMITIVE =
  ts.TypeFlags.StringLike |
  ts.TypeFlags.NumberLike |
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.BigIntLike;

/** The primitive a branded type (`string & { __brand: "UserId" }`) stands for; any other type as it is. */
function unbranded(type: ts.Type): ts.Type {
  if (!type.isIntersection()) return type;
  return type.types.find((member) => (member.getFlags() & PRIMITIVE) !== 0) ?? type;
}

function primitiveSamples(type: ts.Type, checker: ts.TypeChecker): VizJson[] | null {
  if (type.isStringLiteral()) return [type.value];
  if (type.isNumberLiteral()) return [type.value];
  const flags = type.getFlags();
  if (flags & ts.TypeFlags.BooleanLiteral) return [checker.typeToString(type) === "true"];
  if (flags & ts.TypeFlags.StringLike) return ["sample"];
  if (flags & ts.TypeFlags.NumberLike) return [1];
  if (flags & ts.TypeFlags.BigIntLike) return [1];
  if (flags & ts.TypeFlags.Null) return [null];
  if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return [null];
  return null;
}

/**
 * One value per property from its first sample, plus one variant per further
 * sample of each property: a union of literals in one field shows up as
 * separate payloads without multiplying across fields.
 */
function objectSamples(type: ts.Type, walk: Walk): VizJson[] {
  const fields = walk.checker
    .getPropertiesOfType(type)
    .flatMap((symbol): Array<{ name: string; samples: VizJson[] }> => {
      const fieldType = walk.checker.getTypeOfSymbolAtLocation(symbol, walk.node);
      if (walk.checker.getSignaturesOfType(fieldType, ts.SignatureKind.Call).length > 0) return [];
      const optional = (symbol.getFlags() & ts.SymbolFlags.Optional) !== 0;
      const samples = samplesOf(walk.checker.getNonNullableType(fieldType), {
        ...walk,
        depth: walk.depth + 1,
      });
      return optional && samples.length === 0 ? [] : [{ name: symbol.getName(), samples }];
    });
  const base = Object.fromEntries(fields.map((field) => [field.name, field.samples[0] ?? null]));
  const variants = fields.flatMap((field) =>
    field.samples.slice(1).map((sample) => ({ ...base, [field.name]: sample })),
  );
  return unique([base, ...variants]);
}

/** JSON samples a value of `type` could take. Empty when the type has no JSON form (void, functions). */
export function samplesOf(given: ts.Type, walk: Walk): VizJson[] {
  const type = unbranded(given);
  if (walk.depth > MAX_DEPTH) return [null];
  const flags = type.getFlags();
  if (flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined | ts.TypeFlags.Never)) return [];
  // `boolean` is the union `true | false`, so it yields both.
  if (type.isUnion()) return samplesOfAny(type.types, walk);
  const { checker } = walk;
  const primitive = primitiveSamples(type, checker);
  if (primitive !== null) return primitive;
  if (checker.isArrayType(type) || checker.isTupleType(type)) {
    const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    const first =
      element === undefined ? undefined : samplesOf(element, { ...walk, depth: walk.depth + 1 })[0];
    return [first === undefined ? [] : [first]];
  }
  if (checker.getSignaturesOfType(type, ts.SignatureKind.Call).length > 0) return [];
  return flags & ts.TypeFlags.Object || type.isIntersection() ? objectSamples(type, walk) : [null];
}

/** Samples of every shape a payload can take. */
export function samplesOfAny(types: ReadonlyArray<ts.Type>, walk: Walk): VizJson[] {
  return unique(types.flatMap((type) => samplesOf(type, walk)));
}

function literalValue(type: ts.Type, checker: ts.TypeChecker): VizJson | undefined {
  if (type.isStringLiteral()) return type.value;
  if (type.isNumberLiteral()) return type.value;
  if (type.getFlags() & ts.TypeFlags.BooleanLiteral) return checker.typeToString(type) === "true";
  return undefined;
}

/** The members of a union, each without its brand, or the one type. */
function membersOf(type: ts.Type): ts.Type[] {
  return (type.isUnion() ? type.types : [type]).map(unbranded);
}

/** Literal members of a union (or the one literal), or null when any member is not a literal. */
function literalChoices(type: ts.Type, checker: ts.TypeChecker): VizJson[] | null {
  const values = membersOf(type).map((member) => literalValue(member, checker));
  const literals = values.filter((value) => value !== undefined);
  return literals.length === values.length && literals.length > 0 ? literals : null;
}

function inputOf(type: ts.Type, checker: ts.TypeChecker): Pick<VizField, "input" | "choices"> {
  const choices = literalChoices(type, checker);
  if (choices !== null) return { input: "choice", choices };
  const every = (kind: ts.TypeFlags) =>
    membersOf(type).every((member) => (member.getFlags() & kind) !== 0);
  if (every(ts.TypeFlags.StringLike)) return { input: "text", choices: [] };
  if (every(ts.TypeFlags.NumberLike)) return { input: "number", choices: [] };
  return { input: "json", choices: [] };
}

function parseJson(text: string): VizJson | undefined {
  try {
    return JSON.parse(text) as VizJson;
  } catch {
    return undefined;
  }
}

/** The first line of the property's first `@example` tag, when it fits the input kind. */
function exampleOf(
  symbol: ts.Symbol,
  checker: ts.TypeChecker,
  field: Pick<VizField, "input" | "choices">,
): VizJson | undefined {
  const tag = symbol.getJsDocTags(checker).find((found) => found.name === "example");
  const text = ts
    .displayPartsToString(tag?.text)
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line !== "");
  if (text === undefined) return undefined;
  const parsed = parseJson(text);
  if (field.input === "number") {
    const value = Number(text);
    return Number.isFinite(value) ? value : undefined;
  }
  if (field.input === "choice") {
    return field.choices.find((choice) => choice === parsed || String(choice) === text);
  }
  if (field.input === "text") return typeof parsed === "string" ? parsed : text;
  return parsed;
}

/**
 * Top-level fields of an object type, in declaration order, with their doc
 * comment and how a form should ask for them. A union has the fields of all its
 * members. Null when the type is not a plain object type. Function-typed
 * properties are skipped.
 */
export function fieldsOf(given: ts.Type, walk: Walk): VizField[] | null {
  const { checker } = walk;
  const type = unbranded(given);
  if (type.isUnion()) return fieldsOfAny(type.types, walk);
  const plain =
    (type.getFlags() & ts.TypeFlags.Object || type.isIntersection()) &&
    !checker.isArrayType(type) &&
    !checker.isTupleType(type) &&
    checker.getSignaturesOfType(type, ts.SignatureKind.Call).length === 0;
  if (!plain) return null;
  return checker.getPropertiesOfType(type).flatMap((symbol): VizField[] => {
    const fieldType = checker.getTypeOfSymbolAtLocation(symbol, walk.node);
    if (checker.getSignaturesOfType(fieldType, ts.SignatureKind.Call).length > 0) return [];
    const plainType = checker.getNonNullableType(fieldType);
    const doc = ts.displayPartsToString(symbol.getDocumentationComment(checker));
    const input = inputOf(plainType, checker);
    return [
      {
        name: symbol.getName(),
        type: checker.typeToString(plainType),
        optional: (symbol.getFlags() & ts.SymbolFlags.Optional) !== 0,
        doc: doc === "" ? null : doc,
        ...input,
        sample:
          exampleOf(symbol, checker, input) ??
          samplesOf(plainType, { ...walk, depth: walk.depth + 1 })[0] ??
          null,
      },
    ];
  });
}

/** One field for a name several shapes have: the choices of all of them, or JSON when they ask for different kinds of value. */
function oneField(fields: ReadonlyArray<VizField>): VizField {
  const [first] = fields;
  const alike = fields.every((field) => field.input === first.input);
  return {
    ...first,
    type: [...new Set(fields.map((field) => field.type))].join(" | "),
    optional: fields.some((field) => field.optional),
    doc: fields.find((field) => field.doc !== null)?.doc ?? null,
    input: alike ? first.input : "json",
    choices: alike ? unique(fields.flatMap((field) => field.choices)) : [],
  };
}

/** The fields of every shape a payload can take, optional unless every shape has them. Null when a shape is not a plain object type. */
export function fieldsOfAny(types: ReadonlyArray<ts.Type>, walk: Walk): VizField[] | null {
  const shapes = types.map((type) => fieldsOf(type, walk));
  const known = shapes.filter((fields) => fields !== null);
  if (known.length < shapes.length) return null;
  const names = new Set(known.flat().map((field) => field.name));
  return [...names].map((name) => {
    const same = known.flat().filter((field) => field.name === name);
    return same.length === known.length ? oneField(same) : { ...oneField(same), optional: true };
  });
}

/** Payload fields per event, read from the same payload types as the samples. */
export function payloadFields(loaded: LoadedSource): Map<string, VizField[]> {
  return new Map(
    loaded.registrations.flatMap((registration): Array<[string, VizField[]]> => {
      if (registration.event === null) return [];
      const type = payloadType(loaded.checker, registration.eventRef);
      if (type === null) return [];
      const fields = fieldsOf(type, {
        checker: loaded.checker,
        node: registration.eventRef,
        depth: 0,
      });
      return fields === null ? [] : [[registration.event, fields]];
    }),
  );
}

/** Payload type of an EventRef: the parameter of its one-argument `create` overload. */
function payloadType(checker: ts.TypeChecker, eventRef: ts.Expression): ts.Type | null {
  const create = checker.getTypeAtLocation(eventRef).getProperty("create");
  if (create === undefined) return null;
  const signatures = checker.getSignaturesOfType(
    checker.getTypeOfSymbolAtLocation(create, eventRef),
    ts.SignatureKind.Call,
  );
  const parameter = signatures.find((signature) => signature.parameters.length === 1)
    ?.parameters[0];
  return parameter === undefined ? null : checker.getTypeOfSymbolAtLocation(parameter, eventRef);
}

/**
 * Sample payloads per event, read from the payload types of the events the
 * file's handlers register (`event("x")<{ ... }>()`). Events without a payload
 * are left out, as the fuzzer expects.
 */
export function payloadSamples(loaded: LoadedSource): Record<string, VizJson[]> {
  const entries = loaded.registrations.flatMap((registration): Array<[string, VizJson[]]> => {
    if (registration.event === null) return [];
    const type = payloadType(loaded.checker, registration.eventRef);
    if (type === null) return [];
    const samples = samplesOf(type, {
      checker: loaded.checker,
      node: registration.eventRef,
      depth: 0,
    });
    return samples.length === 0 ? [] : [[registration.event, samples]];
  });
  return Object.fromEntries(entries.sort(([left], [right]) => left.localeCompare(right)));
}
