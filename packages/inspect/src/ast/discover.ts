import type { VizField, VizJson } from "@mantaq/viz";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { parsePackageName } from "./parse-package-name.ts";
import { fieldsOf, fieldsOfAny, samplesOfAny } from "./payloads.ts";
import type { LoadedSource } from "./program.ts";

/**
 * A `machine(id, { create })` export, read from its type alone (nothing is
 * called to find out): `id` is its literal id and `create({ clock })` builds
 * the actor on the clock inspect hands in.
 *
 * `unwrap`: the result is the actor (`self`) or carries it as `.actor`.
 */
export interface MachineExport {
  name: string;
  /** The literal id of the `machine(id, …)` export. */
  id: string;
  unwrap: "self" | "actor";
  /** Fields of the actor's context type. null = no declared fields, or not an object type. */
  context: VizField[] | null;
  /** Context fields of each returned actor, by the name it is returned under. Parts with no object context type are left out. */
  partContext: Record<string, VizField[]>;
  /** Sample payloads per event id, read from the actor's `send` type, its internal events and the result's `events` refs. */
  samples: Record<string, VizJson[]>;
  /** Payload fields per event id, from the same types as `samples`. */
  fields: Record<string, VizField[]>;
}

const ACTOR_KEYS = ["send", "snapshot", "inject", "settled"];

function hasAll(type: ts.Type, keys: ReadonlyArray<string>): boolean {
  return keys.every((key) => type.getProperty(key) !== undefined);
}

function unwrapOf(
  checker: ts.TypeChecker,
  type: ts.Type,
  node: ts.Node,
): MachineExport["unwrap"] | null {
  if (hasAll(type, ACTOR_KEYS)) return "self";
  // A `create` that always throws returns `never`: still a machine, so its error is shown.
  if (type.getFlags() & ts.TypeFlags.Never) return "actor";
  const actor = type.getProperty("actor");
  if (actor === undefined) return null;
  return hasAll(checker.getTypeOfSymbolAtLocation(actor, node), ACTOR_KEYS) ? "actor" : null;
}

/** Fields of the `context` property of the actor type reached by `unwrap`. */
function contextOf(
  checker: ts.TypeChecker,
  context: { type: ts.Type; unwrap: MachineExport["unwrap"]; node: ts.Node },
): VizField[] | null {
  const { type, unwrap, node } = context;
  const actor = unwrap === "self" ? undefined : type.getProperty("actor");
  const actorType = actor === undefined ? type : checker.getTypeOfSymbolAtLocation(actor, node);
  const property = actorType?.getProperty("context");
  if (property === undefined) return null;
  const fields = fieldsOf(
    checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(property, node)),
    { checker, node, depth: 0 },
  );
  return fields === null || fields.length === 0 ? null : fields;
}

/** A type the result was read from: its node, and how it carries the actor. */
interface ResultAt {
  type: ts.Type;
  unwrap: MachineExport["unwrap"];
  node: ts.Node;
}

/** Context fields of each actor the result carries beside `.actor`, by its name. */
function partContextOf(checker: ts.TypeChecker, at: ResultAt): Record<string, VizField[]> {
  const { type, node } = at;
  const parts = type.getProperties().flatMap((property) => {
    if (property.name === "actor") return [];
    const partType = checker.getTypeOfSymbolAtLocation(property, node);
    const unwrap = unwrapOf(checker, partType, node);
    if (unwrap === null) return [];
    const fields = contextOf(checker, { type: partType, unwrap, node });
    return fields === null ? [] : [[property.name, fields] as const];
  });
  return Object.fromEntries(parts);
}

/** The event shapes a `{ type, payload }` union holds, one per member. */
function membersOf(type: ts.Type): ts.Type[] {
  return type.isUnion() ? type.types : [type];
}

/** Event shapes the factory's result offers through an `events` map of event refs (`create` returns one). */
function refShapes(checker: ts.TypeChecker, context: { type: ts.Type; node: ts.Node }): ts.Type[] {
  const { type, node } = context;
  const events = type.getProperty("events");
  if (events === undefined) return [];
  return checker
    .getPropertiesOfType(checker.getTypeOfSymbolAtLocation(events, node))
    .flatMap((ref) => {
      const create = checker.getTypeOfSymbolAtLocation(ref, node).getProperty("create");
      if (create === undefined) return [];
      const signature = checker
        .getSignaturesOfType(checker.getTypeOfSymbolAtLocation(create, node), ts.SignatureKind.Call)
        .at(-1);
      return signature === undefined ? [] : [signature.getReturnType()];
    });
}

/** Event shapes the actors' `internal` event refs create, which effects emit and no `send` accepts. */
function internalShapes(
  checker: ts.TypeChecker,
  context: { type: ts.Type; unwrap: MachineExport["unwrap"]; node: ts.Node },
): ts.Type[] {
  const { node } = context;
  return actorTypes(checker, context).flatMap((actorType) => {
    const options = actorType.getProperty("options");
    const internal =
      options === undefined
        ? undefined
        : checker.getTypeOfSymbolAtLocation(options, node).getProperty("internal");
    if (internal === undefined) return [];
    const list = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(internal, node));
    const element = checker.getIndexTypeOfType(list, ts.IndexKind.Number);
    if (element === undefined) return [];
    return membersOf(element).flatMap((ref) => {
      const create = ref.getProperty("create");
      if (create === undefined) return [];
      const signature = checker
        .getSignaturesOfType(checker.getTypeOfSymbolAtLocation(create, node), ts.SignatureKind.Call)
        .at(-1);
      return signature === undefined ? [] : [signature.getReturnType()];
    });
  });
}

/** Actor types reached by `unwrap`, then every other actor the result carries next to it (a pool's inbox). */
function actorTypes(
  checker: ts.TypeChecker,
  context: { type: ts.Type; unwrap: MachineExport["unwrap"]; node: ts.Node },
): ts.Type[] {
  const { type, unwrap, node } = context;
  const actor = unwrap === "self" ? undefined : type.getProperty("actor");
  const main = actor === undefined ? type : checker.getTypeOfSymbolAtLocation(actor, node);
  const others = checker
    .getPropertiesOfType(type)
    .filter((property) => property.getName() !== "actor")
    .map((property) => checker.getTypeOfSymbolAtLocation(property, node));
  return [main, ...others];
}

/** Payload types per event id, from the unions the actors' `send` accepts, their internal events and the refs in the result's `events` map. Each shape needs a literal `type` and a `payload`. An event whose payload is a union has one type per member. */
function payloadTypes(
  checker: ts.TypeChecker,
  context: { type: ts.Type; unwrap: MachineExport["unwrap"]; node: ts.Node },
): Map<string, Set<ts.Type>> {
  const { type, node } = context;
  const sendShapes = actorTypes(checker, context).flatMap((actorType) => {
    const send = actorType.getProperty("send");
    const parameter =
      send === undefined
        ? undefined
        : checker.getSignaturesOfType(
            checker.getTypeOfSymbolAtLocation(send, node),
            ts.SignatureKind.Call,
          )[0]?.parameters[0];
    return parameter === undefined
      ? []
      : membersOf(checker.getTypeOfSymbolAtLocation(parameter, node));
  });
  const found = new Map<string, Set<ts.Type>>();
  for (const shape of [
    ...sendShapes,
    ...refShapes(checker, { type, node }),
    ...internalShapes(checker, context),
  ]) {
    const typeProperty = shape.getProperty("type");
    const payloadProperty = shape.getProperty("payload");
    if (typeProperty === undefined || payloadProperty === undefined) continue;
    const id = checker.getTypeOfSymbolAtLocation(typeProperty, node);
    if (!id.isStringLiteral()) continue;
    const payload = checker.getNonNullableType(
      checker.getTypeOfSymbolAtLocation(payloadProperty, node),
    );
    found.set(id.value, new Set([...(found.get(id.value) ?? []), ...membersOf(payload)]));
  }
  return found;
}

/**
 * Samples per event from the types the machine is built from. This covers
 * machines built by a helper, whose handlers are not registered in the
 * inspected file.
 */
function samplesFromTypes(
  checker: ts.TypeChecker,
  context: { type: ts.Type; unwrap: MachineExport["unwrap"]; node: ts.Node },
): Record<string, VizJson[]> {
  const entries = [...payloadTypes(checker, context)].flatMap(
    ([id, payloads]): Array<[string, VizJson[]]> => {
      const samples = samplesOfAny([...payloads], { checker, node: context.node, depth: 0 });
      return samples.length === 0 ? [] : [[id, samples]];
    },
  );
  return Object.fromEntries(entries);
}

/** The send form's fields per event, from the same payload types as the samples. */
function fieldsFromTypes(
  checker: ts.TypeChecker,
  context: { type: ts.Type; unwrap: MachineExport["unwrap"]; node: ts.Node },
): Record<string, VizField[]> {
  const entries = [...payloadTypes(checker, context)].flatMap(
    ([id, payloads]): Array<[string, VizField[]]> => {
      const fields = fieldsOfAny([...payloads], { checker, node: context.node, depth: 0 });
      return fields === null || fields.length === 0 ? [] : [[id, fields]];
    },
  );
  return Object.fromEntries(entries);
}

const CORE_PACKAGE = "@mantaq/core";

/** The package.json text in `dir`, or undefined when there is none. */
function unsafeReadManifest(dir: string): string | undefined {
  return existsSync(join(dir, "package.json"))
    ? readFileSync(join(dir, "package.json"), "utf8")
    : undefined;
}

type ReadManifest = (dir: string) => string | undefined;

interface DiscoverOptions {
  /** Reads the package.json text in a folder. The real one reads the disk. */
  readManifest?: ReadManifest;
}

/** The `name` of the package a folder belongs to: the nearest package.json at or above it. */
function packageNameIn(dir: string, readManifest: ReadManifest): string | undefined {
  const text = readManifest(dir);
  if (text !== undefined) return parsePackageName(text);
  const parent = dirname(dir);
  return parent === dir ? undefined : packageNameIn(parent, readManifest);
}

type PackageOf = (fileName: string) => string | undefined;

/**
 * True when the `create` of the type is declared by core's `Machine` interface. Decided by the
 * declaration, not the name: a spread copy of a `machine(...)` keeps it, a user class named `Machine` does not.
 */
function declaredByCore(type: ts.Type, packageOf: PackageOf): boolean {
  const create = type.getProperty("create");
  return (create?.declarations ?? []).some((declaration) => {
    const owner = declaration.parent;
    return (
      ts.isInterfaceDeclaration(owner) &&
      owner.name.text === "Machine" &&
      packageOf(owner.getSourceFile().fileName) === CORE_PACKAGE
    );
  });
}

interface MachineValueContext {
  type: ts.Type;
  name: string;
  node: ts.Node;
  packageOf: PackageOf;
}

/** A `machine(id, { create })` value, read from the literal `id` and the actor `create` returns. */
function machineValue(
  checker: ts.TypeChecker,
  context: MachineValueContext,
): MachineExport | undefined {
  const { type, name, node, packageOf } = context;
  const idProperty = type.getProperty("id");
  const create = type.getProperty("create");
  if (idProperty === undefined || create === undefined) return undefined;
  const id = checker.getTypeOfSymbolAtLocation(idProperty, node);
  const signature = checker
    .getSignaturesOfType(checker.getTypeOfSymbolAtLocation(create, node), ts.SignatureKind.Call)
    .at(-1);
  if (signature === undefined || !id.isStringLiteral()) return undefined;
  const returned = signature.getReturnType();
  // A `create` typed `never` is a machine only when core declares its `create`, not a plain helper object.
  if (returned.getFlags() & ts.TypeFlags.Never && !declaredByCore(type, packageOf)) {
    return undefined;
  }
  const unwrap = unwrapOf(checker, returned, node);
  if (unwrap === null) return undefined;
  const at = { type: returned, unwrap, node };
  return {
    name,
    id: id.value,
    unwrap,
    context: contextOf(checker, at),
    partContext: partContextOf(checker, at),
    samples: samplesFromTypes(checker, at),
    fields: fieldsFromTypes(checker, at),
  };
}

interface MachineExportOptions {
  symbol: ts.Symbol;
  node: ts.Node;
  packageOf: PackageOf;
}

function machineExport(
  checker: ts.TypeChecker,
  options: MachineExportOptions,
): MachineExport | undefined {
  const { symbol, node, packageOf } = options;
  const target =
    symbol.getFlags() & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  const type = checker.getTypeOfSymbolAtLocation(target, node);
  return machineValue(checker, { type, name: symbol.getName(), node, packageOf });
}

/** The `machine(...)` exports of the file, in source order. Nothing else counts: no factory, no bare actor. */
export function machineExports(
  loaded: LoadedSource,
  options: DiscoverOptions = {},
): MachineExport[] {
  const { checker, sourceFile } = loaded;
  const module = checker.getSymbolAtLocation(sourceFile);
  if (module === undefined) return [];
  const readManifest = options.readManifest ?? unsafeReadManifest;
  const packageOf: PackageOf = (fileName) => packageNameIn(dirname(fileName), readManifest);
  const symbols = [...checker.getExportsOfModule(module)];
  symbols.sort((left, right) => startOf(left) - startOf(right));
  const found: MachineExport[] = [];
  for (const symbol of symbols) {
    const machine = machineExport(checker, { symbol, node: sourceFile, packageOf });
    if (machine !== undefined) found.push(machine);
  }
  return found;
}

/** Where the symbol is declared in its file, for the source order of the exports. */
function startOf(symbol: ts.Symbol): number {
  return symbol.declarations?.[0]?.getStart() ?? 0;
}
