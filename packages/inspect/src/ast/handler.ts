import type { VizBranch, VizBranchTarget, VizExplanation } from "@mantaq/viz";
import { literalProperty, locationOf } from "./program.ts";
import type { Registration } from "./program.ts";
import { classify, collectReads, isContextGet, literalValue } from "./reads.ts";
import type { HandlerScope } from "./reads.ts";
import ts from "typescript";

type HandlerFunction = ts.ArrowFunction | ts.FunctionExpression;

interface Walk {
  checker: ts.TypeChecker;
  branches: VizBranch[];
  /** Return statements reached by the walker; compared against all returns in the body. */
  returnsSeen: number;
  conditions: ts.Expression[];
}

const SNIPPET_LINES = 4;

function text(node: ts.Node): string {
  return node.getText().replace(/\s+/g, " ");
}

function snippet(node: ts.Node): string {
  return node.getText().split("\n").slice(0, SNIPPET_LINES).join("\n");
}

/** The link from its `on` name on, at most SNIPPET_LINES lines: the snippet of a link with no plain handler. */
function linkSnippet(registration: Registration): string {
  const source = registration.call.getSourceFile().text;
  const link = source.slice(registration.at.getStart(), registration.call.end);
  const lines = link.split("\n");
  const kept = lines.slice(0, SNIPPET_LINES);
  return kept.join("\n");
}

function negate(condition: string): string {
  return `!(${condition})`;
}

function stateTarget(checker: ts.TypeChecker, expr: ts.Expression): VizBranchTarget {
  const name = literalProperty(checker, expr, "name");
  return name === null ? unresolved(expr) : { kind: "state", state: name };
}

/** `expr` without the wrappers that change its type or grouping, never its value. */
function unwrap(expr: ts.Expression): ts.Expression {
  const wrapped =
    ts.isParenthesizedExpression(expr) ||
    ts.isAsExpression(expr) ||
    ts.isSatisfiesExpression(expr) ||
    ts.isNonNullExpression(expr);
  return wrapped ? unwrap(expr.expression) : expr;
}

function unresolved(expr: ts.Expression): VizBranchTarget {
  return { kind: "unresolved", text: text(expr) };
}

/** What a returned literal says of `state`: its value, "none" when it has no such key, "unknown" when a spread or a key that is no plain name may set it. */
function stateProperty(literal: ts.ObjectLiteralExpression): ts.Expression | "none" | "unknown" {
  let found: ts.Expression | "none" | "unknown" = "none";
  for (const element of literal.properties) {
    const { name } = element;
    if (name === undefined || !ts.isIdentifier(name)) found = "unknown";
    else if (name.text !== "state") continue;
    else if (ts.isPropertyAssignment(element)) found = element.initializer;
    else found = ts.isShorthandPropertyAssignment(element) ? name : "unknown";
  }
  return found;
}

interface Path {
  walk: Walk;
  conditions: string[];
}

interface ForkOptions extends Path {
  /** Reads what an arm that is no ternary holds. */
  read: (arm: ts.Expression, path: Path) => void;
}

/** Forks on nested ternaries: one read per arm, under the arm's own conditions. */
function forkedBranches(expr: ts.Expression, options: ForkOptions): void {
  const { walk, conditions, read } = options;
  const arm = unwrap(expr);
  if (!ts.isConditionalExpression(arm)) {
    read(arm, { walk, conditions });
    return;
  }
  walk.conditions.push(arm.condition);
  const condition = text(arm.condition);
  forkedBranches(arm.whenTrue, { ...options, conditions: [...conditions, condition] });
  forkedBranches(arm.whenFalse, { ...options, conditions: [...conditions, negate(condition)] });
}

function stateBranch(expr: ts.Expression, path: Path): void {
  const { walk, conditions } = path;
  walk.branches.push({ conditions, target: stateTarget(walk.checker, expr) });
}

function returnedBranch(expr: ts.Expression, path: Path): void {
  const { walk, conditions } = path;
  const state = ts.isObjectLiteralExpression(expr) ? stateProperty(expr) : "unknown";
  if (state === "unknown") walk.branches.push({ conditions, target: unresolved(expr) });
  else if (state === "none") walk.branches.push({ conditions, target: { kind: "stay" } });
  else forkedBranches(state, { ...path, read: stateBranch });
}

/** Split a returned expression into branches: ternaries fork, object literals end a path. */
function branchesOf(expr: ts.Expression | undefined, at: Path): void {
  if (expr === undefined) {
    at.walk.branches.push({ conditions: at.conditions, target: { kind: "stay" } });
    return;
  }
  forkedBranches(expr, { ...at, read: returnedBranch });
}

/** Conditions that all hold, as one: each that binds weaker than `&&` in parentheses. */
function all(conditions: ReadonlyArray<string>): string {
  const isLoose = (condition: string) => / (\|\||\?\?|\?|=>) /.test(condition);
  return conditions.map((each) => (isLoose(each) ? `(${each})` : each)).join(" && ");
}

interface Arms {
  condition: string;
  /** What else holds when the `if` side goes on, and when the `else` side does. */
  whenTrue: ReadonlyArray<string>;
  whenFalse: ReadonlyArray<string>;
}

/** What holds after an `if` whose arms both go on; nothing when neither can leave. */
function afterBoth({ condition, whenTrue, whenFalse }: Arms): string[] {
  const otherwise = negate(condition);
  if (whenTrue.length === 0 && whenFalse.length === 0) return [];
  // `a && b || !(a)` says the same as `!(a) || b`.
  if (whenFalse.length === 0) return [`${otherwise} || ${all(whenTrue)}`];
  if (whenTrue.length === 0) return [`${all([condition])} || ${all(whenFalse)}`];
  return [`${all([condition, ...whenTrue])} || ${all([otherwise, ...whenFalse])}`];
}

/** What holds after a run of statements: undefined when no path gets past them, else the conditions of the paths that do. */
type After = string[] | undefined;

function walkStatements(statements: ReadonlyArray<ts.Statement>, at: Path): After {
  let conditions: After = at.conditions;
  for (const statement of statements) {
    conditions = walkStatement(statement, { walk: at.walk, conditions });
    if (conditions === undefined) return undefined;
  }
  return conditions;
}

function walkStatement(statement: ts.Statement, at: Path): After {
  const { walk, conditions } = at;
  if (ts.isReturnStatement(statement)) {
    walk.returnsSeen += 1;
    branchesOf(statement.expression, at);
    return undefined;
  }
  if (ts.isThrowStatement(statement)) return undefined;
  if (ts.isBlock(statement)) return walkStatements(statement.statements, at);
  if (!ts.isIfStatement(statement)) return conditions;
  walk.conditions.push(statement.expression);
  const condition = text(statement.expression);
  const whenTrue = [...conditions, condition];
  const whenFalse = [...conditions, negate(condition)];
  const afterThen = walkStatement(statement.thenStatement, { walk, conditions: whenTrue });
  const { elseStatement } = statement;
  const afterElse =
    elseStatement === undefined
      ? whenFalse
      : walkStatement(elseStatement, { walk, conditions: whenFalse });
  if (afterThen === undefined) return afterElse;
  if (afterElse === undefined) return afterThen;
  const added = afterBoth({
    condition,
    whenTrue: afterThen.slice(whenTrue.length),
    whenFalse: afterElse.slice(whenFalse.length),
  });
  return [...conditions, ...added];
}

function countReturns(body: ts.Node): number {
  let count = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) && node !== body) return;
    if (ts.isReturnStatement(node)) count += 1;
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(body, visit);
  return count;
}

function bindingName(node: ts.BindingName | undefined): string | null {
  return node !== undefined && ts.isIdentifier(node) ? node.text : null;
}

function contextBinding(parameter: ts.ParameterDeclaration | undefined): string | null {
  if (parameter === undefined || !ts.isObjectBindingPattern(parameter.name)) return null;
  for (const element of parameter.name.elements) {
    const key = element.propertyName ?? element.name;
    if (ts.isIdentifier(key) && key.text === "context") return bindingName(element.name);
  }
  return null;
}

/** Record locals bound to the payload (`const { a } = event.payload`) or to `context.get()`. */
function collectAliases(body: ts.Node, scope: HandlerScope): void {
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      if (ts.isIdentifier(node.name) && isContextGet(node.initializer, scope)) {
        scope.contextAliases.add(node.name.text);
      }
      const source = classify(node.initializer, scope);
      if (source?.source === "payload") bindPayload(node.name, { scope, path: source.path });
      if (ts.isIdentifier(node.initializer) && node.initializer.text === scope.eventName) {
        bindEvent(node.name, scope);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
}

/** Record the payload names of a destructured event: `({ payload })`, `({ payload: { amount } })`. */
function bindEvent(name: ts.BindingName | undefined, scope: HandlerScope): void {
  if (name === undefined || !ts.isObjectBindingPattern(name)) return;
  for (const element of name.elements) {
    const key = element.propertyName ?? element.name;
    const isPayload = ts.isIdentifier(key) && key.text === "payload";
    if (isPayload && element.dotDotDotToken === undefined) {
      bindPayload(element.name, { scope, path: "" });
    }
  }
}

function bindPayload(name: ts.BindingName, at: { scope: HandlerScope; path: string }): void {
  if (ts.isIdentifier(name)) {
    at.scope.payloadAliases.set(name.text, at.path);
    return;
  }
  if (!ts.isObjectBindingPattern(name)) return;
  for (const element of name.elements) {
    const key = element.propertyName ?? element.name;
    // A rest element holds fields of the same object, not a field of its own name.
    if (element.dotDotDotToken !== undefined) bindPayload(element.name, at);
    if (!ts.isIdentifier(key) || element.dotDotDotToken !== undefined) continue;
    bindPayload(element.name, {
      scope: at.scope,
      path: [at.path, key.text].filter(Boolean).join("."),
    });
  }
}

function conditionLiterals(conditions: ReadonlyArray<ts.Expression>): Array<number | string> {
  const literals = new Set<number | string>();
  const visit = (node: ts.Node): void => {
    if (ts.isExpression(node)) {
      const value = literalValue(node);
      if (typeof value === "number" || typeof value === "string") literals.add(value);
    }
    ts.forEachChild(node, visit);
  };
  for (const condition of conditions) visit(condition);
  return [...literals].sort((left, right) => String(left).localeCompare(String(right)));
}

function analyzeFunction(
  fn: HandlerFunction,
  at: { registration: Registration; checker: ts.TypeChecker; root: string },
): VizExplanation {
  const scope: HandlerScope = {
    eventName: bindingName(fn.parameters[0]?.name),
    contextName: contextBinding(fn.parameters[1]),
    payloadAliases: new Map(),
    contextAliases: new Set(),
  };
  const location = locationOf(at.registration.at, at.root);
  const walk: Walk = { checker: at.checker, branches: [], returnsSeen: 0, conditions: [] };
  bindEvent(fn.parameters[0]?.name, scope);
  collectAliases(fn.body, scope);
  if (ts.isBlock(fn.body)) {
    const after = walkStatements(fn.body.statements, { walk, conditions: [] });
    if (walk.returnsSeen !== countReturns(fn.body)) {
      const reason = "unsupported control flow (switch, loop or try around a return)";
      return { status: "not_analyzed", location, reason, snippet: snippet(fn) };
    }
    if (after !== undefined) walk.branches.push({ conditions: after, target: { kind: "stay" } });
  } else {
    branchesOf(fn.body, { walk, conditions: [] });
  }
  const reads = collectReads(fn.body, scope);
  const sorted = (values: Set<string>) => [...values].sort();
  return {
    status: "analyzed",
    location,
    registration: at.registration.kind,
    branches: walk.branches,
    payloadReads: sorted(reads.payloadReads),
    contextReads: sorted(reads.contextReads),
    contextWrites: sorted(reads.contextWrites),
    readsActorState: reads.readsActorState,
    comparisons: reads.comparisons,
    literals: conditionLiterals(walk.conditions),
  };
}

/** Explain one registration's handler. Anything not understood is `not_analyzed`, never guessed. */
export function explainRegistration(
  registration: Registration,
  context: { checker: ts.TypeChecker; root: string },
): VizExplanation {
  const handler = registration.handler;
  const location = locationOf(registration.at, context.root);
  if (handler === undefined) {
    return {
      status: "not_analyzed",
      location,
      reason: "handler is not a plain property",
      snippet: linkSnippet(registration),
    };
  }
  if (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) {
    return analyzeFunction(handler, { registration, ...context });
  }
  return {
    status: "not_analyzed",
    location,
    reason: `handler \`${text(handler)}\` is a reference, not an inline function`,
    snippet: snippet(handler),
  };
}
