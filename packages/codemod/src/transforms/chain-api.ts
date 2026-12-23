import { builderCall, descendants, property } from "../edits.ts";
import type { BuilderCall, Edit, Transform } from "../edits.ts";
import ts from "typescript";

interface Scope {
  file: ts.SourceFile;
  checker: ts.TypeChecker;
}

/** One old call written as one link of the new chain. */
interface Link {
  /** Groups links that share a state (or `any`). */
  key: string;
  /** What the chain starts with: `state(s)` or `any()`. */
  head: string;
  /** `.on(event, {...})` or `.effect({...})`. */
  text: string;
}

/** A statement made of old calls on one receiver, with the links they become. */
interface Member {
  statement: ts.ExpressionStatement;
  receiver: string;
  nodes: ts.CallExpression[];
  links: Link[];
  /** Under a `@ts-expect-error` (or ignore / nocheck): rewritten in place, its own run. */
  directive: boolean;
}

interface OldCall {
  node: ts.CallExpression;
  call: BuilderCall;
}

interface OldChain {
  calls: OldCall[];
  receiver: ts.Expression;
}

interface Group {
  head: string;
  entries: { link: Link; comments: string[] }[];
}

const DIRECTIVE = /@ts-(expect-error|ignore|nocheck)\b/;
/** Receivers that are a name or a property path: repeating their text cannot repeat a call. */
const SIMPLE_RECEIVER = /^[\w$.]+$/;
/** Left before a call the transform cannot migrate, so the output fails to compile at that call. */
const NESTED_NOTE = "/* codemod: unresolved nested builder call */";

function allNodes(file: ts.SourceFile): ts.Node[] {
  return [file, ...descendants(file)];
}

function statementsOf(node: ts.Node): readonly ts.Statement[] | undefined {
  if (ts.isSourceFile(node)) return node.statements;
  if (ts.isBlock(node)) return node.statements;
  if (ts.isCaseClause(node)) return node.statements;
  if (ts.isDefaultClause(node)) return node.statements;
  if (ts.isModuleBlock(node)) return node.statements;
  return undefined;
}

/** Comments inside `text`, each as written. A line comment ends with a newline so the code after it stays code. */
function commentsOf(text: string): string[] {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    ts.LanguageVariant.Standard,
    text,
  );
  const found: string[] = [];
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
    const token = scanner.getTokenText();
    if (kind === ts.SyntaxKind.SingleLineCommentTrivia) found.push(`${token}\n`);
    if (kind === ts.SyntaxKind.MultiLineCommentTrivia) found.push(`${token} `);
  }
  return found;
}

/** Comments on lines of their own before `pos`. */
function leadingComments(pos: number, options: Scope): string[] {
  const text = options.file.text;
  const comments = (ts.getLeadingCommentRanges(text, pos) ?? []).map((range) =>
    text.slice(range.pos, range.end),
  );
  return comments.filter((comment) => comment !== NESTED_NOTE);
}

/** Comments between two links: same-line trailing ones, then the ones on later lines. */
function gapComments(pos: number, options: Scope): string[] {
  const text = options.file.text;
  const trailing = ts.getTrailingCommentRanges(text, pos) ?? [];
  const later = leadingComments(pos, options);
  return [...trailing.map((range) => text.slice(range.pos, range.end)), ...later];
}

/** Comments written inside an old call's arguments, before its last argument (the options or the definition). */
function argumentComments(node: ts.CallExpression, options: Scope): string[] {
  const last = node.arguments[node.arguments.length - 1];
  if (last === undefined) return [];
  return commentsOf(options.file.text.slice(node.expression.end, last.getStart(options.file)));
}

function commentStart(statement: ts.Statement, options: Scope): number {
  const first = ts.getLeadingCommentRanges(options.file.text, statement.pos)?.[0];
  return first?.pos ?? statement.getStart(options.file);
}

function lineIndent(pos: number, options: Scope): string {
  const before = options.file.text.slice(0, pos);
  const line = before.slice(before.lastIndexOf("\n") + 1);
  return /^[ \t]*/.exec(line)?.[0] ?? "";
}

interface Indentation {
  indent: string;
}

/** A line of a comment without the indentation of the statement it sat under. */
function bodyOf(line: string, options: Indentation): string {
  const { indent } = options;
  return line.startsWith(indent) ? line.slice(indent.length) : line.trimStart();
}

/** A comment moved above a link: its first line trimmed, later lines re-indented. */
function reindent(comment: string, options: Indentation): string[] {
  const { indent } = options;
  const [first, ...rest] = comment.split("\n");
  const moved = rest.map((line) => {
    const body = bodyOf(line, options);
    return `${indent}  ${body}`;
  });
  return [`${indent}  ${first}`, ...moved];
}

interface Removal {
  element: ts.ObjectLiteralElementLike;
  file: ts.SourceFile;
}

/** Options text without `element` (and the comma that joins it to its neighbour). */
function withoutProperty(container: ts.ObjectLiteralExpression, options: Removal): string {
  const { element, file } = options;
  const list = container.properties;
  const index = list.indexOf(element);
  const next = list[index + 1];
  const previous = list[index - 1];
  let start = element.getStart(file);
  let end = element.end;
  if (next !== undefined) {
    end = next.getStart(file);
  } else if (previous !== undefined) {
    start = previous.end;
  }
  const head = file.text.slice(container.getStart(file), start);
  const lone = next === undefined && previous === undefined;
  const rest = file.text.slice(end, container.end);
  // A lone property takes its trailing comma with it: `{ , }` does not parse.
  const tail = lone ? rest.replace(/^(\s*),/, "$1") : rest;
  const comments = commentsOf(file.text.slice(start, end)).join("");
  if (comments === "") return head + tail;
  return previous !== undefined && next === undefined
    ? `${head} ${comments}${tail}`
    : `${head}${comments}${tail}`;
}

function eventSource(element: ts.ObjectLiteralElementLike, options: Scope): string | undefined {
  if (ts.isShorthandPropertyAssignment(element)) return element.name.getText(options.file);
  if (ts.isPropertyAssignment(element)) return element.initializer.getText(options.file);
  return undefined;
}

/** The text of the link an old call becomes, or undefined when it cannot be rewritten. */
function linkText(call: BuilderCall, options: Scope): string | undefined {
  const { file } = options;
  const argument = call.argument;
  if (argument === undefined) return undefined;
  if (call.method === "effect") {
    const definition = argument.getText(file);
    return `.effect(${definition})`;
  }
  if (!ts.isObjectLiteralExpression(argument)) return undefined;
  const event = property(argument, "event");
  const hasSpread = argument.properties.some((element) => ts.isSpreadAssignment(element));
  if (event === undefined || hasSpread) return undefined;
  const source = eventSource(event, options);
  if (source === undefined) return undefined;
  const rest = withoutProperty(argument, { element: event, file });
  return `.on(${source}, ${rest})`;
}

/** `on` and `effect` always have a state; only `onAny` has none, and it is the `any` chain. */
function linkOf(call: BuilderCall, options: Scope): Link | undefined {
  const text = linkText(call, options);
  if (text === undefined) return undefined;
  if (call.state === undefined) return { key: "any", head: "any()", text };
  const name = call.state.getText(options.file);
  return { key: `state:${name}`, head: `state(${name})`, text };
}

/** The old calls of a chain, first call first, and the expression they start from. */
function oldChain(expression: ts.Expression, options: Scope): OldChain {
  const calls: OldCall[] = [];
  let node = expression;
  while (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const call = builderCall(node, options.checker);
    if (call === undefined) break;
    calls.unshift({ node, call });
    node = node.expression.expression;
  }
  return { calls, receiver: node };
}

/** True when a builder call sits inside its arguments: rewriting the outer one would overlap it. */
function nestsBuilderCall(node: ts.CallExpression, options: Scope): boolean {
  return node.arguments.some((argument) => {
    const inside = [argument, ...descendants(argument)];
    return inside.some((child) => builderCall(child, options.checker) !== undefined);
  });
}

/** The note before a call left in place, once: a second run does not add another. */
function nestedNote(start: number, file: ts.SourceFile): Edit[] {
  if (file.text.slice(0, start).endsWith(`${NESTED_NOTE} `)) return [];
  return [{ start, end: start, text: `${NESTED_NOTE} ` }];
}

/** Removes the note before a call the transform now migrates: its output compiles there. */
function droppedNote(start: number, file: ts.SourceFile): Edit[] {
  if (!file.text.slice(0, start).endsWith(`${NESTED_NOTE} `)) return [];
  return [{ start: start - NESTED_NOTE.length - 1, end: start, text: "" }];
}

/** True for an old-API statement the guard skips because a builder call nests in its arguments. */
function skipsNestedStatement(statement: ts.Statement, options: Scope): boolean {
  if (!ts.isExpressionStatement(statement)) return false;
  const { calls, receiver } = oldChain(statement.expression, options);
  if (calls.length === 0 || !SIMPLE_RECEIVER.test(receiver.getText(options.file))) return false;
  return calls.some((entry) => nestsBuilderCall(entry.node, options));
}

function memberOf(statement: ts.Statement, options: Scope): Member | undefined {
  if (!ts.isExpressionStatement(statement)) return undefined;
  const { calls, receiver } = oldChain(statement.expression, options);
  const receiverText = receiver.getText(options.file);
  if (calls.length === 0 || !SIMPLE_RECEIVER.test(receiverText)) return undefined;
  if (calls.some((entry) => nestsBuilderCall(entry.node, options))) return undefined;
  const links: Link[] = [];
  for (const entry of calls) {
    const link = linkOf(entry.call, options);
    if (link === undefined) return undefined;
    links.push(link);
  }
  const directive = leadingComments(statement.pos, options).some((text) => DIRECTIVE.test(text));
  if (directive && calls.length > 1) return undefined;
  const nodes = calls.map((entry) => entry.node);
  return { statement, receiver: receiverText, nodes, links, directive };
}

/** A run becomes one statement per state (or `any`), in first-appearance order. */
function emitRun(run: readonly Member[], options: Scope): Edit {
  const { file } = options;
  const first = run[0];
  const last = run[run.length - 1];
  const indent = lineIndent(first.statement.getStart(file), options);
  const semi = file.text.charAt(last.statement.end - 1) === ";" ? ";" : "";
  const groups = new Map<string, Group>();
  for (const [memberIndex, member] of run.entries()) {
    for (let index = 0; index < member.links.length; index++) {
      const link = member.links[index];
      const previous = member.nodes[index - 1];
      let comments: string[];
      if (previous !== undefined) comments = gapComments(previous.end, options);
      else if (memberIndex === 0) comments = leadingComments(member.statement.pos, options);
      else comments = gapComments(member.statement.pos, options);
      const inside = argumentComments(member.nodes[index], options);
      const group = groups.get(link.key) ?? { head: link.head, entries: [] };
      group.entries.push({ link, comments: [...comments, ...inside] });
      groups.set(link.key, group);
    }
  }
  const lines: string[] = [];
  for (const group of groups.values()) {
    lines.push(`${indent}${first.receiver}.${group.head}`);
    for (const entry of group.entries) {
      for (const comment of entry.comments) lines.push(...reindent(comment, { indent }));
      lines.push(`${indent}  ${entry.link.text}`);
    }
    lines[lines.length - 1] += semi;
  }
  return {
    start: commentStart(first.statement, options),
    end: last.statement.end,
    text: lines.join("\n").trimStart(),
  };
}

/** A `@ts-expect-error` statement: its one call on the same line, so the directive still covers it. */
function emitDirective(member: Member, options: Scope): Edit {
  const { file } = options;
  const link = member.links[0];
  const semi = file.text.charAt(member.statement.end - 1) === ";" ? ";" : "";
  return {
    start: member.statement.getStart(file),
    end: member.statement.end,
    text: `${member.receiver}.${link.head}${link.text}${semi}`,
  };
}

function runEdits(statements: readonly ts.Statement[], options: Scope): Edit[] {
  const runs: Member[][] = [];
  const directives: Member[] = [];
  const notes: Edit[] = [];
  let open = false;
  for (const statement of statements) {
    const member = memberOf(statement, options);
    if (member?.directive === true) {
      directives.push(member);
      open = false;
    } else if (member === undefined) {
      open = false;
      if (skipsNestedStatement(statement, options)) {
        notes.push(...nestedNote(statement.getStart(options.file), options.file));
      }
    } else {
      const current = runs[runs.length - 1];
      if (!open || current[0].receiver !== member.receiver) {
        runs.push([]);
        open = true;
      }
      runs[runs.length - 1].push(member);
    }
  }
  return [
    // emitRun starts at the statement's first leading comment, which covers a note above it.
    ...runs.map((run) => emitRun(run, options)),
    ...directives.flatMap((member) => [
      emitDirective(member, options),
      ...droppedNote(member.statement.getStart(options.file), options.file),
    ]),
    ...notes,
  ];
}

/** True when a call is a statement of a statement list (a run handles it) or a link of a longer chain. */
function isChainPart(node: ts.CallExpression): boolean {
  const parent = node.parent;
  if (ts.isExpressionStatement(parent)) return statementsOf(parent.parent) !== undefined;
  return ts.isPropertyAccessExpression(parent) && parent.expression === node;
}

interface ExpressionChain {
  node: ts.CallExpression;
  chain: OldChain;
  scope: Scope;
}

/**
 * A chain of several links in expression position: one chain per state, joined by commas in parentheses,
 * because a state builder cannot switch to another state.
 */
function expressionChainEdit(input: ExpressionChain): Edit | undefined {
  const { node, chain, scope } = input;
  const { file } = scope;
  const { calls, receiver } = chain;
  if (calls.some((entry) => nestsBuilderCall(entry.node, scope))) return undefined;
  const receiverText = receiver.getText(file);
  const indent = lineIndent(node.getStart(file), scope);
  const groups = new Map<string, Group>();
  for (const [index, entry] of calls.entries()) {
    const link = linkOf(entry.call, scope);
    if (link === undefined) return undefined;
    const gap = index === 0 ? [] : gapComments(calls[index - 1].node.end, scope);
    const comments = [...gap, ...argumentComments(entry.node, scope)];
    const group = groups.get(link.key) ?? { head: link.head, entries: [] };
    group.entries.push({ link, comments });
    groups.set(link.key, group);
  }
  const parts = [...groups.values()].map((group) => {
    const lines = [`${receiverText}.${group.head}`];
    for (const entry of group.entries) {
      for (const comment of entry.comments) lines.push(...reindent(comment, { indent }));
      lines.push(`${indent}  ${entry.link.text}`);
    }
    return lines.join("\n");
  });
  const joined = parts.join(`,\n${indent}`);
  return {
    start: node.getStart(file),
    end: node.end,
    text: parts.length === 1 ? parts[0] : `(${joined})`,
  };
}

/** A single old call in expression position (`(m) => m.on(…)`, `return m.on(…)`), rewritten in place. */
function expressionEdits(options: Scope): Edit[] {
  const { file } = options;
  const edits: Edit[] = [];
  for (const node of allNodes(file)) {
    if (!ts.isCallExpression(node) || isChainPart(node)) continue;
    const chain = oldChain(node, options);
    const receiverText = chain.receiver.getText(file);
    if (chain.calls.length === 0 || !SIMPLE_RECEIVER.test(receiverText)) continue;
    if (chain.calls.some((entry) => nestsBuilderCall(entry.node, options))) {
      edits.push(...nestedNote(node.getStart(file), file));
      continue;
    }
    if (chain.calls.length > 1) {
      const edit = expressionChainEdit({ node, chain, scope: options });
      if (edit !== undefined) edits.push(edit, ...droppedNote(node.getStart(file), file));
      continue;
    }
    const [only] = chain.calls;
    const link = linkOf(only.call, options);
    if (link === undefined) continue;
    edits.push({
      start: only.node.getStart(file),
      end: only.node.end,
      text: `${receiverText}.${link.head}${link.text}`,
    });
    edits.push(...droppedNote(node.getStart(file), file));
  }
  return edits;
}

/** Rewrites the old builder API (`m.on(s, {event})`, `m.onAny`, `m.effect`) to the grouped chain. */
export const chainApi: Transform = {
  name: "chain-api",
  edits(file, checker) {
    const options: Scope = { file, checker };
    const edits: Edit[] = [];
    for (const node of allNodes(file)) {
      const statements = statementsOf(node);
      if (statements !== undefined) edits.push(...runEdits(statements, options));
    }
    edits.push(...expressionEdits(options));
    return edits;
  },
};
