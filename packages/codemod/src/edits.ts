import ts from "typescript";

/** Replace `[start, end)` of a file with `text`. Offsets refer to the unedited file. */
export interface Edit {
  start: number;
  end: number;
  text: string;
}

export interface Transform {
  name: string;
  /** Edits for one file. Must be idempotent: an already-migrated file yields none. */
  edits(file: ts.SourceFile, checker: ts.TypeChecker): Edit[];
}

/** Apply non-overlapping edits back to front so earlier offsets stay valid. */
export function applyEdits(text: string, edits: readonly Edit[]): string {
  const ordered = [...edits].sort((left, right) => right.start - left.start);
  const usesCrlf = /^[^\n]*\r\n/.test(text);
  let result = text;
  for (const edit of ordered) {
    const inserted = usesCrlf ? edit.text.replace(/\r?\n/g, "\r\n") : edit.text;
    result = result.slice(0, edit.start) + inserted + result.slice(edit.end);
  }
  return result;
}

/** Every node in the file, depth first. */
export function* descendants(node: ts.Node): Generator<ts.Node> {
  const children: ts.Node[] = [];
  ts.forEachChild(node, (child) => {
    children.push(child);
  });
  for (const child of children) {
    yield child;
    yield* descendants(child);
  }
}

export function property(
  literal: ts.ObjectLiteralExpression,
  name: string,
): ts.ObjectLiteralElementLike | undefined {
  return literal.properties.find(
    (element) =>
      element.name !== undefined && ts.isIdentifier(element.name) && element.name.text === name,
  );
}

/** True when a `x.method(...)` call's receiver is an `ActorBuilder`, aliases included. */
function receiverIsBuilder(node: ts.PropertyAccessExpression, checker: ts.TypeChecker): boolean {
  /**
   * In an old chain `m.on(…).on(…)` the earlier call's type is an error once core has no `on`,
   * so the later link asks the builder that the chain starts from.
   */
  const earlier = node.expression;
  if (ts.isCallExpression(earlier) && ts.isPropertyAccessExpression(earlier.expression)) {
    const method = earlier.expression.name.text;
    const returnsBuilder = method === "on" || method === "onAny" || method === "effect";
    if (returnsBuilder) {
      return receiverIsBuilder(earlier.expression, checker);
    }
  }
  const receiver = checker.getTypeAtLocation(earlier);
  const names = [receiver.getSymbol(), receiver.aliasSymbol].map((symbol) => symbol?.getName());
  return names.includes("ActorBuilder");
}

/** Options object of a builder `m.on(state, {...})` / `m.onAny({...})` call. */
export function builderOptions(
  node: ts.Node,
  checker: ts.TypeChecker,
): ts.ObjectLiteralExpression | undefined {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) {
    return undefined;
  }
  const method = node.expression.name.text;
  const argument = method === "on" ? node.arguments[1] : node.arguments[0];
  if (method !== "on" && method !== "onAny") return undefined;
  if (argument === undefined || !ts.isObjectLiteralExpression(argument)) return undefined;
  return receiverIsBuilder(node.expression, checker) ? argument : undefined;
}

/** A call of the old builder API: `m.on(state, opts)`, `m.onAny(opts)` or `m.effect(state, def)`. */
export interface BuilderCall {
  method: "on" | "onAny" | "effect";
  /** The state argument; absent for `onAny`. */
  state: ts.Expression | undefined;
  /** Options of `on` / `onAny`, definition of `effect`. */
  argument: ts.Expression | undefined;
}

export function builderCall(node: ts.Node, checker: ts.TypeChecker): BuilderCall | undefined {
  if (!ts.isCallExpression(node)) return undefined;
  if (!ts.isPropertyAccessExpression(node.expression)) return undefined;
  const method = node.expression.name.text;
  const isBuilderMethod = method === "on" || method === "onAny" || method === "effect";
  if (!isBuilderMethod || !receiverIsBuilder(node.expression, checker)) return undefined;
  if (method === "onAny") return { method, state: undefined, argument: node.arguments[0] };
  return { method, state: node.arguments[0], argument: node.arguments[1] };
}
