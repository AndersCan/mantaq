export interface ExportReading {
  names: Set<string>;
  /** First line of each export statement whose names cannot be read for sure. */
  unreadable: string[];
}

const EXPORT_KEYWORD = /\bexport\b/g;
const SPECIFIER_LIST = /^\s*(?:type\s+)?\{([^}]*)\}/;
const NAMESPACE = /^\s*\*\s+as\s+([\w$]+)/;
const DECLARATION =
  /^\s*(?:(?:declare|abstract|async)\s+)*(?:const\s+enum|function\b\s*\*?|class|interface|enum|type)\s+([\w$]+)/;
/** A variable statement up to its semicolon. A comma in it may start a second name, so it is unreadable. */
const VARIABLE = /^\s*(?:declare\s+)?(?:const|let|var)\s+([\w$]+)[^;]*/;
const COMMENT_OR_STRING =
  /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;

/** Same length as the input, so a position in the result is a position in the input. */
function blankCommentsAndStrings(text: string): string {
  return text.replace(COMMENT_OR_STRING, (literal) => literal.replace(/[^\n]/g, " "));
}

/** The name importers see: the one after `as`. */
function publicName(specifier: string): string {
  const parts = specifier
    .trim()
    .replace(/^type\s+/, "")
    .split(/\s+as\s+/);
  return parts[parts.length - 1].trim();
}

/** The names of one export statement, given the text after `export`; undefined when unreadable. */
function statementNames(tail: string): string[] | undefined {
  const braced = SPECIFIER_LIST.exec(tail);
  if (braced !== null) {
    const names = braced[1].split(",").map(publicName);
    return names.filter(Boolean);
  }
  const variable = VARIABLE.exec(tail);
  if (variable !== null && !/^\s*const\s+enum\b/.test(tail)) {
    return variable[0].includes(",") ? undefined : [variable[1]];
  }
  const named = NAMESPACE.exec(tail) ?? DECLARATION.exec(tail);
  return named === null ? undefined : [named[1]];
}

/** What a barrel file exposes publicly, and the export statements it cannot name, such as `export *`. */
export function readExports(indexText: string): ExportReading {
  const code = blankCommentsAndStrings(indexText);
  const names = new Set<string>();
  const unreadable: string[] = [];
  for (const { index } of code.matchAll(EXPORT_KEYWORD)) {
    const found = statementNames(code.slice(index + "export".length));
    if (found === undefined) unreadable.push(indexText.slice(index).split("\n")[0].trim());
    for (const name of found ?? []) names.add(name);
  }
  return { names, unreadable };
}

export function exportedNames(indexText: string): Set<string> {
  return readExports(indexText).names;
}
