import { createProgramStore, programFor } from "./programs/program-store.ts";
import type { VizLocation } from "@mantaq/viz";
import { Either } from "@mantaq/utils";
import { dirname, relative, sep } from "node:path";
import ts from "typescript";
import type { ProgramStore } from "./programs/program-store.ts";

export interface AnalysisSource {
  /** Path of the file that registers the handlers (`m.state(s).on` / `m.any().on`): absolute, or relative to the folder the tests run in. */
  file: string;
  /** Locations are reported relative to this directory. */
  root: string;
  /** tsconfig used to type-check the file. Default: nearest one above `file`. */
  tsconfig?: string;
}

/** The `Actor({...})` call a registration is written in, or the function that registers for an actor made elsewhere. */
export interface ActorSource {
  /** Where the call or the function starts in its file: tells two actors of one file apart. */
  at: number;
  /** Names of its `states`; null when one is not a literal. */
  states: ReadonlyArray<string> | null;
  /** Id of the `machine("id", ...)` call around it; null when there is none. */
  machine: string | null;
}

/** One `m.state(s).on(event, { handler })` or `m.any().on(event, { handler })` link. */
export interface Registration {
  kind: "on" | "onAny";
  /** Resolved state name; null for onAny or when the type has no literal name. A loop over states gives one registration per state. */
  state: string | null;
  /** True for `m.state(x)` whose state name is not a literal: it may be any state, unlike onAny. */
  unresolved: boolean;
  event: string | null;
  /** Regex source for an event whose type is a template literal (`${N}.ITEM_ARRIVED`); null otherwise. */
  eventPattern: string | null;
  /** JSDoc of the symbol the `event:` expression names. null = none. */
  eventDoc: string | null;
  /** The event argument: an EventRef, whose type carries the payload type. */
  eventRef: ts.Expression;
  handler: ts.Expression | undefined;
  /** The `.on(...)` link call. */
  call: ts.CallExpression;
  /** The `on` name of that link: where the explanation's location points. */
  at: ts.MemberName;
  /** JSDoc above this link, or above its statement when it is the first link. null = none. */
  doc: string | null;
  /** null when the link is not written inside an `Actor({...})` call (a setup function of its own). */
  actor: ActorSource | null;
}

/** What one source file contributes: its handler registrations and descriptions. */
export interface FileRead {
  registrations: Registration[];
  /** Leading JSDoc by state name, from `const x = state("x")()` declarations, without its `@group` tag. */
  stateDocs: Map<string, string>;
  /** Name of the `@group` tag by state name, from the same declarations. */
  stateGroups: Map<string, string>;
  /** Leading JSDoc by event type, from `const x = event("X")()` declarations. */
  eventDocs: Map<string, string>;
  /** JSDoc above each `.effect(...)` link by state name, in registration order. */
  effectDocs: Map<string, string[]>;
  /** `withTimeout` lengths read by `.effect(...)` links, keyed `state\u0000effect`. */
  effectTimeouts: Map<string, { event: string; ms: number }[]>;
}

export interface LoadedSource extends FileRead {
  checker: ts.TypeChecker;
  sourceFile: ts.SourceFile;
  root: string;
  /** Other files of the program (not declarations) that register handlers, e.g. a pool built in a library. */
  elsewhere: Array<
    FileRead & {
      file: string;
      /** Imports from the root to a file its `create` bodies run; the farthest value for a file it does not call. */
      depth: number;
    }
  >;
}

/** The module specifiers a file imports or re-exports from. */
function moduleSpecifiers(file: ts.SourceFile): string[] {
  return file.statements.flatMap((statement) => {
    const named = ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement);
    const from = named ? statement.moduleSpecifier : undefined;
    return from !== undefined && ts.isStringLiteral(from) ? [from.text] : [];
  });
}

/** Declaring files of a symbol, aliases (imports, re-exports) followed. */
function declaringFiles(checker: ts.TypeChecker, node: ts.Node): string[] {
  const symbol = checker.getSymbolAtLocation(node);
  if (symbol === undefined) return [];
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  return (target.declarations ?? []).map((declaration) => declaration.getSourceFile().fileName);
}

/** True when `type` is the `Actor` of `@mantaq/core`. */
function isCoreActor(type: ts.Type): boolean {
  const symbol = type.getSymbol();
  if (symbol?.name !== "Actor") return false;
  return (symbol.declarations ?? []).some((declaration) =>
    /[\\/]core[\\/]/.test(declaration.getSourceFile().fileName),
  );
}

/** The call returns a core actor, or an object (a machine's `create` result) whose `actor` is one. */
function makesActor(checker: ts.TypeChecker, call: ts.CallExpression): boolean {
  const result = checker.getTypeAtLocation(call);
  if (isCoreActor(result)) return true;
  const made = result.getProperty("actor");
  return made !== undefined && isCoreActor(checker.getTypeOfSymbolAtLocation(made, call));
}

/**
 * Files the root's `create` bodies run: where each called function is declared,
 * and where the object a method such as `syncMachine.create()` is called on is
 * declared. Calls outside a `create` (a title, a name) do not count.
 */
function calledFiles(checker: ts.TypeChecker, root: ts.SourceFile): Set<string> {
  const files = new Set<string>();
  const visit = (node: ts.Node, inCreate: boolean): void => {
    if (inCreate && ts.isCallExpression(node)) {
      const declaration = checker.getResolvedSignature(node)?.declaration;
      // Only a helper that returns an actor, or a machine's `{ actor }`, ranks its file; a label does not.
      const actor = makesActor(checker, node);
      if (declaration !== undefined && actor) files.add(declaration.getSourceFile().fileName);
      const callee = node.expression;
      const receivers =
        actor && ts.isPropertyAccessExpression(callee)
          ? declaringFiles(checker, callee.expression)
          : [];
      for (const file of receivers) files.add(file);
    }
    const creating =
      ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === "create";
    ts.forEachChild(node, (child) => visit(child, inCreate || creating));
  };
  visit(root, false);
  return files;
}

/** Import distance from `root` to every file it reaches (the root is 0, a direct import 1). */
function importDepths(
  program: ts.Program,
  context: { root: ts.SourceFile; options: ts.CompilerOptions },
): Map<string, number> {
  const depths = new Map([[context.root.fileName, 0]]);
  let frontier = [context.root];
  for (let depth = 1; frontier.length > 0; depth += 1) {
    const next: ts.SourceFile[] = [];
    for (const file of frontier) {
      for (const specifier of moduleSpecifiers(file)) {
        const resolved = ts.resolveModuleName(
          specifier,
          file.fileName,
          context.options,
          ts.sys,
        ).resolvedModule;
        const target = resolved && program.getSourceFile(resolved.resolvedFileName);
        if (!target || depths.has(target.fileName)) continue;
        depths.set(target.fileName, depth);
        next.push(target);
      }
    }
    frontier = next;
  }
  return depths;
}

/**
 * Prose of the JSDoc block found in the trivia starting at `pos`, or null when
 * there is none. Block tags (`@param`, ...) and everything after them are cut;
 * `{@link x}` reads as `x`.
 */
function docAt(sourceFile: ts.SourceFile, pos: number): string | null {
  const ranges = ts.getLeadingCommentRanges(sourceFile.text, pos) ?? [];
  const block = ranges.filter((range) => sourceFile.text.startsWith("/**", range.pos)).at(-1);
  if (block === undefined) return null;
  const lines = sourceFile.text
    .slice(block.pos + 3, block.end - 2)
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\* ?/, "").trim());
  const tag = lines.findIndex((line) => line.startsWith("@"));
  const text = (tag === -1 ? lines : lines.slice(0, tag))
    .join("\n")
    .replace(/\{@link(?:code|plain)?\s+([^}|\s]+)[^}]*\}/g, "$1")
    .trim();
  return text === "" ? null : text;
}

function docOf(node: ts.Node): string | null {
  return docAt(node.getSourceFile(), node.getFullStart());
}

/** `x.on(...)` or `x.effect(...)`: a link of a builder chain. */
function linkMethod(node: ts.Node): "on" | "effect" | undefined {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) {
    return undefined;
  }
  const { text } = node.expression.name;
  return text === "on" || text === "effect" ? text : undefined;
}

/** The initializer of the `const` an identifier names; undefined for anything else. */
function constValue(checker: ts.TypeChecker, node: ts.Expression): ts.Expression | undefined {
  if (!ts.isIdentifier(node)) return undefined;
  const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
  if (declaration === undefined || !ts.isVariableDeclaration(declaration)) return undefined;
  const isConst = (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0;
  return isConst ? declaration.initializer : undefined;
}

/** The first expression under a chain of links that is not itself a link; a chain kept in a `const` is followed. */
function chainRoot(checker: ts.TypeChecker, call: ts.CallExpression): ts.Expression {
  let node: ts.Expression = call;
  while (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    if (linkMethod(node) === undefined) break;
    const under: ts.Expression = node.expression.expression;
    node = constValue(checker, under) ?? under;
  }
  return node;
}

/** `m.state(s)` is an "on" chain for state s; `m.any()` is an "onAny" chain; anything else is not a registration. */
function rootOf(
  checker: ts.TypeChecker,
  call: ts.CallExpression,
):
  | { kind: "on" | "onAny"; state: string | undefined; stateArg: ts.Expression | undefined }
  | undefined {
  const root = chainRoot(checker, call);
  if (!ts.isCallExpression(root) || !ts.isPropertyAccessExpression(root.expression)) {
    return undefined;
  }
  const [stateArg] = root.arguments;
  const builder = root.expression.name.text;
  if (builder === "state" && stateArg !== undefined) {
    return {
      kind: "on",
      state: literalProperty(checker, stateArg, "name") ?? undefined,
      stateArg,
    };
  }
  return builder === "any" ? { kind: "onAny", state: undefined, stateArg: undefined } : undefined;
}

/**
 * Doc of one link. The first link of a chain owns the comment above the statement;
 * later links own the comment just before their `.on` or `.effect`.
 */
function callDoc(call: ts.CallExpression): ReturnType<typeof docAt> {
  if (!ts.isPropertyAccessExpression(call.expression)) return null;
  const previous = call.expression.expression;
  const before = docAt(call.getSourceFile(), previous.end);
  if (before !== null || linkMethod(previous) !== undefined) return before;
  let top: ts.Node = call;
  while (ts.isPropertyAccessExpression(top.parent) || ts.isCallExpression(top.parent)) {
    top = top.parent;
  }
  return docOf(ts.isExpressionStatement(top.parent) ? top.parent : call);
}

function collectEffectDoc(
  checker: ts.TypeChecker,
  call: ts.CallExpression,
  effectDocs: Map<string, string[]>,
): void {
  if (linkMethod(call) !== "effect") return;
  const root = rootOf(checker, call);
  if (root?.kind !== "on" || root.state === undefined) return;
  const doc = callDoc(call);
  if (doc === null) return;
  effectDocs.set(root.state, [...(effectDocs.get(root.state) ?? []), doc]);
}

type ArmedTimeout = { event: string; ms: number };

/** Whether the callee is sugar's `withTimeout`, through a re-export; a local function of the same name is not. */
function isSugarCallee(checker: ts.TypeChecker, callee: ts.Expression): boolean {
  const direct = checker.getSymbolAtLocation(callee);
  const isAlias = direct !== undefined && (direct.flags & ts.SymbolFlags.Alias) !== 0;
  const symbol = isAlias ? checker.getAliasedSymbol(direct) : direct;
  if (symbol?.name !== "withTimeout") return false;
  return (symbol.declarations ?? []).some((declaration) => {
    const fileName = declaration.getSourceFile().fileName.replace(/\\/g, "/");
    return fileName.includes("/sugar/");
  });
}

/** The event a `withTimeout` options object names: the string literal its `event` function returns. */
function eventNameOf(checker: ts.TypeChecker, eventArg: ts.Expression): string | undefined {
  const returned = checker.getTypeAtLocation(eventArg).getCallSignatures()[0]?.getReturnType();
  const typeProperty = returned?.getProperty("type");
  if (typeProperty === undefined) {
    return undefined;
  }
  const eventType = checker.getTypeOfSymbolAtLocation(typeProperty, eventArg);
  return eventType.isStringLiteral() ? eventType.value : undefined;
}

/** The event and length of one `withTimeout(ms, { event })` call; undefined unless both are read. */
function timeoutOf(checker: ts.TypeChecker, call: ts.CallExpression): ArmedTimeout | undefined {
  const [durationArg, options] = call.arguments;
  if (durationArg === undefined || options === undefined) {
    return undefined;
  }
  if (!ts.isObjectLiteralExpression(options) || !isSugarCallee(checker, call.expression)) {
    return undefined;
  }
  const duration = checker.getTypeAtLocation(durationArg);
  if (!duration.isNumberLiteral()) {
    return undefined;
  }
  const length = duration.value;
  const eventArg = property(options, "event");
  const isLength = Number.isFinite(length) && length >= 0;
  if (!isLength || eventArg === undefined) {
    return undefined;
  }
  const event = eventNameOf(checker, eventArg);
  return event === undefined ? undefined : { event, ms: length };
}

/** One entry per event, in first-seen order; an event armed with two different lengths is left out. */
function sameLengthEvents(calls: ReadonlyArray<ArmedTimeout>): ArmedTimeout[] {
  const events = [...new Set(calls.map((call) => call.event))];
  return events.flatMap((event) => {
    const armed = calls.filter((call) => call.event === event);
    const [first] = armed;
    return first !== undefined && armed.every((call) => call.ms === first.ms) ? [first] : [];
  });
}

/** The string literal type of an expression; undefined when it is widened or not a string. */
function stringLiteralAt(checker: ts.TypeChecker, expr: ts.Expression): string | undefined {
  const type = checker.getTypeAtLocation(expr);
  return type.isStringLiteral() ? type.value : undefined;
}

/** Records the `withTimeout` lengths one `.effect({...})` link arms; every such call is recorded, even with none. */
interface EffectCall {
  checker: ts.TypeChecker;
  call: ts.CallExpression;
  armed: Map<string, ArmedTimeout[][]>;
}

function collectEffectTimeouts(options: EffectCall): void {
  const { checker, call, armed } = options;
  if (linkMethod(call) !== "effect") {
    return;
  }
  const root = rootOf(checker, call);
  const [effectOptions] = call.arguments;
  if (root?.kind !== "on" || root.state === undefined) {
    return;
  }
  if (effectOptions === undefined || !ts.isObjectLiteralExpression(effectOptions)) {
    return;
  }
  const state = root.state;
  const nameArg = property(effectOptions, "name");
  const effect = nameArg === undefined ? undefined : stringLiteralAt(checker, nameArg);
  if (effect === undefined) {
    return;
  }
  const calls: ArmedTimeout[] = [];
  function visit(node: ts.Node): void {
    const timeout = ts.isCallExpression(node) ? timeoutOf(checker, node) : undefined;
    if (timeout !== undefined) {
      calls.push(timeout);
    }
    ts.forEachChild(node, visit);
  }
  visit(effectOptions);
  const key = `${state}\u0000${effect}`;
  armed.set(key, [...(armed.get(key) ?? []), sameLengthEvents(calls)]);
}

/**
 * The lengths of each effect key that every effect with that key in the file agrees on. Two
 * machines can share a state and effect name; one that arms no timer then leaves the key out.
 */
function agreedTimeouts(armed: ReadonlyMap<string, ArmedTimeout[][]>): Map<string, ArmedTimeout[]> {
  const agreed = new Map<string, ArmedTimeout[]>();
  for (const [key, readings] of armed) {
    const [first] = readings;
    const sameAsFirst = readings.every(
      (reading) => JSON.stringify(reading) === JSON.stringify(first),
    );
    const isArmed = first !== undefined && first.length > 0;
    if (isArmed && sameAsFirst) {
      agreed.set(key, first);
    }
  }
  return agreed;
}

/** Compiler options of the tsconfig at `configPath`; strict defaults when there is none. */
export function tsconfigOptions(configPath: string | undefined): ts.CompilerOptions {
  if (configPath === undefined) {
    return { strict: true, allowImportingTsExtensions: true, noEmit: true };
  }
  const read = ts.readConfigFile(configPath, (path) => ts.sys.readFile(path));
  return ts.parseJsonConfigFileContent(read.config, ts.sys, dirname(configPath)).options;
}

function compilerOptions(source: AnalysisSource): ts.CompilerOptions {
  const configPath =
    source.tsconfig ?? ts.findConfigFile(dirname(source.file), (path) => ts.sys.fileExists(path));
  const options = tsconfigOptions(configPath);
  return /\.[cm]?js$/.test(source.file) ? { ...options, allowJs: true } : options;
}

/** Literal string type of `expr.<property>` (e.g. a StateRef's `name`), or null. */
export function literalProperty(
  checker: ts.TypeChecker,
  expr: ts.Expression,
  property: string,
): string | null {
  const values = literalValues({ checker, expr, name: property });
  return values?.length === 1 ? values[0] : null;
}

function property(literal: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  for (const element of literal.properties) {
    if (!element.name || !ts.isIdentifier(element.name) || element.name.text !== name) continue;
    if (ts.isPropertyAssignment(element)) return element.initializer;
    if (ts.isShorthandPropertyAssignment(element)) return element.name;
    if (ts.isMethodDeclaration(element)) return undefined;
  }
  return undefined;
}

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `^<text>.+<text>$` for an event typed as a template literal; null for any other type. */
function templatePattern(checker: ts.TypeChecker, eventRef: ts.Expression): string | null {
  const symbol = checker.getTypeAtLocation(eventRef).getProperty("type");
  if (symbol === undefined) return null;
  const type = checker.getTypeOfSymbolAtLocation(symbol, eventRef);
  if ((type.flags & ts.TypeFlags.TemplateLiteral) === 0) return null;
  const { texts } = type as ts.TemplateLiteralType;
  return `^${texts.map(escapeRegex).join(".+")}$`;
}

function eventDocOf(checker: ts.TypeChecker, eventRef: ts.Expression): string | null {
  const text = ts.displayPartsToString(
    checker.getSymbolAtLocation(eventRef)?.getDocumentationComment(checker),
  );
  return text === "" ? null : text;
}

interface LiteralValuesOptions {
  checker: ts.TypeChecker;
  expr: ts.Expression;
  name: string;
}

/** Every literal string the `expr.name` can be: one for a literal, one per member of a union; undefined if a member is not a literal. */
function literalValues(options: LiteralValuesOptions): string[] | undefined {
  const { checker, expr, name } = options;
  const symbol = checker.getTypeAtLocation(expr).getProperty(name);
  if (symbol === undefined) return undefined;
  const type = checker.getTypeOfSymbolAtLocation(symbol, expr);
  const members = type.isUnion() ? type.types : [type];
  const values: string[] = [];
  for (const member of members) {
    if (!member.isStringLiteral()) return undefined;
    values.push(member.value);
  }
  return values;
}

/** The names of the `states` list of an actor's options; null when one is not a literal. */
function stateNamesOf(checker: ts.TypeChecker, options: ts.Expression): string[] | null {
  const states = ts.isObjectLiteralExpression(options) ? property(options, "states") : undefined;
  if (states === undefined) return null;
  const list = checker.getTypeAtLocation(states);
  const element = checker.getIndexTypeOfType(list, ts.IndexKind.Number);
  const members = element?.isUnion() ? element.types : [element];
  const names: string[] = [];
  for (const member of members) {
    const symbol = member?.getProperty("name");
    const name = symbol && checker.getTypeOfSymbolAtLocation(symbol, states);
    if (name === undefined || !name.isStringLiteral()) return null;
    names.push(name.value);
  }
  return names;
}

/** The nearest `Actor({...})` call around a link and the `machine("id", ...)` around that, else the outermost function around the link. */
function actorAround(checker: ts.TypeChecker, link: ts.Node): ActorSource | null {
  let found: Omit<ActorSource, "machine"> | undefined;
  let helper: ActorSource | null = null;
  for (let node = link.parent; !ts.isSourceFile(node); node = node.parent) {
    if (ts.isFunctionLike(node)) helper = { at: node.getStart(), states: null, machine: null };
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) continue;
    const [first] = node.arguments;
    if (first === undefined) continue;
    if (found === undefined && isCoreActor(checker.getTypeAtLocation(node))) {
      found = { at: node.getStart(), states: stateNamesOf(checker, first) };
    } else if (found !== undefined && node.expression.text === "machine") {
      return { ...found, machine: ts.isStringLiteralLike(first) ? first.text : null };
    }
  }
  return found === undefined ? helper : { ...found, machine: null };
}

/** One registration per state name a loop over states can give; one with a null state when a name is not a literal. */
function toRegistrations(checker: ts.TypeChecker, call: ts.CallExpression): Registration[] {
  if (linkMethod(call) !== "on") return [];
  const root = rootOf(checker, call);
  const [eventRef, options] = call.arguments;
  if (root === undefined || eventRef === undefined || options === undefined) return [];
  if (!ts.isPropertyAccessExpression(call.expression)) return [];
  const { name: at } = call.expression;
  const base = {
    kind: root.kind,
    event: literalProperty(checker, eventRef, "type"),
    eventPattern: templatePattern(checker, eventRef),
    eventDoc: eventDocOf(checker, eventRef),
    eventRef,
    handler: ts.isObjectLiteralExpression(options) ? property(options, "handler") : undefined,
    call,
    at,
    doc: callDoc(call),
    actor: actorAround(checker, call),
  };
  const names =
    root.stateArg === undefined
      ? undefined
      : literalValues({ checker, expr: root.stateArg, name: "name" });
  if (names === undefined) return [{ ...base, state: null, unresolved: root.kind === "on" }];
  return names.map((state) => ({ ...base, state, unresolved: false }));
}

export function locationOf(node: ts.Node, root: string): VizLocation {
  const sourceFile = node.getSourceFile();
  const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  return {
    file: relative(root, sourceFile.fileName).split(sep).join("/"),
    line: position.line + 1,
    column: position.character + 1,
  };
}

/** Name literal of `state("x")()` / `state("x")().final()` / `event("X")()`, with which builder it came from. */
function declaredName(init: ts.Expression): { builder: string; name: string } | null {
  let call = init;
  while (
    ts.isCallExpression(call) &&
    ts.isPropertyAccessExpression(call.expression) &&
    call.expression.name.text === "final"
  )
    call = call.expression.expression;
  if (!ts.isCallExpression(call) || !ts.isCallExpression(call.expression)) return null;
  const builder = call.expression.expression;
  const [name] = call.expression.arguments;
  if (!ts.isIdentifier(builder) || name === undefined || !ts.isStringLiteralLike(name)) return null;
  return { builder: builder.text, name: name.text };
}

/** What one variable statement's JSDoc says about the states and events it declares. */
interface DeclarationDocs {
  stateDocs: Map<string, string>;
  stateGroups: Map<string, string>;
  eventDocs: Map<string, string>;
}

/** First word of the statement's `@group` tag, without a closing full stop; undefined without a tag or a name. */
function groupOf(statement: ts.VariableStatement): string | undefined {
  const tag = ts.getJSDocTags(statement).find((each) => each.tagName.text === "group");
  const [word = ""] = (ts.getTextOfJSDocComment(tag?.comment) ?? "").trim().split(/\s+/);
  const name = word.replace(/[.,;:]+$/, "");
  return name === "" ? undefined : name;
}

/** The doc without its `@group name` text; undefined when nothing else is left. */
function withoutGroup(doc: string | null): string | undefined {
  const prose = doc?.replace(/(?:^|\s+)@group(?![\w-])[^\S\n]*[^\s@]*/g, "").trim();
  return prose === "" ? undefined : prose;
}

function collectDeclarationDocs(statement: ts.VariableStatement, docs: DeclarationDocs): void {
  const doc = docOf(statement);
  const stateDoc = withoutGroup(doc);
  const group = groupOf(statement);
  for (const declaration of statement.declarationList.declarations) {
    const declared = declaration.initializer && declaredName(declaration.initializer);
    if (!declared) continue;
    const { builder, name } = declared;
    if (builder === "state" && stateDoc !== undefined) docs.stateDocs.set(name, stateDoc);
    if (builder === "state" && group !== undefined) docs.stateGroups.set(name, group);
    if (builder === "event" && doc !== null) docs.eventDocs.set(name, doc);
  }
}

function readFile(checker: ts.TypeChecker, sourceFile: ts.SourceFile): FileRead {
  const registrations: Registration[] = [];
  const stateDocs = new Map<string, string>();
  const stateGroups = new Map<string, string>();
  const eventDocs = new Map<string, string>();
  const effectDocs = new Map<string, string[]>();
  const armed = new Map<string, ArmedTimeout[][]>();
  const declarationDocs = { stateDocs, stateGroups, eventDocs };
  function visit(node: ts.Node): void {
    if (ts.isVariableStatement(node)) collectDeclarationDocs(node, declarationDocs);
    ts.forEachChild(node, visit);
    // After the children, so a chain's links are read in source order: a later link of the same event wins.
    if (!ts.isCallExpression(node)) return;
    registrations.push(...toRegistrations(checker, node));
    collectEffectDoc(checker, node, effectDocs);
    collectEffectTimeouts({ checker, call: node, armed });
  }
  visit(sourceFile);
  const effectTimeouts = agreedTimeouts(armed);
  return { registrations, stateDocs, stateGroups, eventDocs, effectDocs, effectTimeouts };
}

export interface LoadSourceOptions {
  /** Programs shared by one build or dev server. Default: a program for this call only. */
  programs?: ProgramStore | undefined;
}

/**
 * Type-check one file and collect its handler registrations, plus those of the
 * program's other source files. Any compiler failure becomes a Left reason; it
 * never throws.
 */
export function loadSource(
  source: AnalysisSource,
  options: LoadSourceOptions = {},
): Either<string, LoadedSource> {
  const store = options.programs ?? createProgramStore();
  const loaded = Either.from(() => {
    const compiler = compilerOptions(source);
    const program = programFor(store, { file: source.file, compilerOptions: compiler });
    const sourceFile = program.getSourceFile(source.file);
    if (sourceFile === undefined) return `source not found: ${source.file}`;
    const checker = program.getTypeChecker();
    const depths = importDepths(program, { root: sourceFile, options: compiler });
    const called = calledFiles(checker, sourceFile);
    const elsewhere = program
      .getSourceFiles()
      .filter(
        (other) =>
          other !== sourceFile &&
          !other.isDeclarationFile &&
          !other.fileName.includes("/node_modules/"),
      )
      .map((other) => ({
        file: relative(source.root, other.fileName).split(sep).join("/"),
        depth:
          (called.has(other.fileName) ? depths.get(other.fileName) : undefined) ??
          Number.MAX_SAFE_INTEGER,
        ...readFile(checker, other),
      }))
      .filter((other) => other.registrations.length > 0);
    return { checker, sourceFile, root: source.root, elsewhere, ...readFile(checker, sourceFile) };
  });
  if (Either.isLeft(loaded)) return Either.left(`compiler failed: ${String(loaded[0])}`);
  const value = loaded[1];
  return typeof value === "string" ? Either.left(value) : Either.right(value);
}
