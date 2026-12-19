const TRY_CATCH_MESSAGE =
  "try/catch is banned in library code — handle failures explicitly with Either/Result instead. try/finally for resource cleanup is fine.";

const THROW_MESSAGE =
  "throw is banned in library code — errors flow as values (Either/Result), not exceptions. Assertion APIs (packages/testkit/src) are exempt. Programmer-error validation sites are exempted per-file in vite.config.ts.";

const NO_CONSOLE_MESSAGE =
  "console.log/warn/error/info/debug is banned in library src — failures must throw (programmer error) or take the machine to the error state. Errors flow as values, never as log lines.";

const NO_TEST_IO_MESSAGE =
  "unit tests do no file or process I/O — pass a fake through the code's options, or name the file *.e2e.test.ts if it truly needs the disk.";

const PROCESS_MODULES = new Set(["node:child_process", "child_process"]);
const FS_MODULES = new Set(["node:fs", "fs", "node:fs/promises", "fs/promises"]);
const FS_IO_NAMES = new Set([
  "mkdtemp",
  "mkdtempSync",
  "mkdir",
  "mkdirSync",
  "writeFile",
  "writeFileSync",
  "appendFile",
  "appendFileSync",
  "copyFile",
  "copyFileSync",
  "rename",
  "renameSync",
  "rm",
  "rmSync",
  "createWriteStream",
]);
const OS_MODULES = new Set(["node:os", "os"]);
const OS_IO_NAMES = new Set(["tmpdir", "homedir"]);

const E2E_SUFFIX = ".e2e.test.";

interface ReportEntry {
  node: unknown;
  messageId: string;
}

interface RuleContext {
  readonly filename?: string;
  getFilename(): string;
  report(entry: ReportEntry): void;
}

interface NodeLike {
  type: string;
}

interface NameNode {
  type: string;
  name?: string;
  value?: string;
}

interface MemberNode {
  type: string;
  object: NameNode;
  property: NameNode;
  computed: boolean;
}

interface ImportSpecifierNode {
  type: string;
  importKind?: string;
  imported?: { name?: string; value?: string };
  local?: { name: string };
}

interface ImportNode {
  type: string;
  importKind?: string;
  source: { value: string };
  specifiers: ImportSpecifierNode[];
}

interface ImportExpressionNode {
  type: string;
  source: {
    type: string;
    value?: string;
    expressions?: unknown[];
    quasis?: { value: { cooked?: string } }[];
  };
}

interface TryNode {
  type: string;
  handler?: unknown;
}

interface MemberNameOptions {
  computed: boolean;
}

function importedName(specifier: ImportSpecifierNode) {
  return specifier.imported?.name ?? specifier.imported?.value;
}

function baseName(filename: string) {
  return filename.split(/[\\/]/).pop() ?? filename;
}

function memberName(property: NameNode, options: MemberNameOptions): string | undefined {
  const isPlainName = !options.computed && property.type === "Identifier";
  if (isPlainName) {
    return property.name;
  }
  const isStringKey =
    options.computed && property.type === "Literal" && typeof property.value === "string";
  if (isStringKey) {
    return property.value;
  }
  return undefined;
}

function bannedNamesFor(source: string): Set<string> {
  if (FS_MODULES.has(source)) {
    return FS_IO_NAMES;
  }
  if (OS_MODULES.has(source)) {
    return OS_IO_NAMES;
  }
  return new Set();
}

export default {
  rules: {
    "no-try-catch": {
      meta: {
        type: "problem",
        docs: {
          description: "Ban try/catch in library code — prefer Either/Result.",
        },
        messages: {
          tryCatch: TRY_CATCH_MESSAGE,
        },
      },
      create(context: RuleContext) {
        return {
          TryStatement(node: TryNode) {
            if (node.handler) {
              context.report({ node, messageId: "tryCatch" });
            }
          },
        };
      },
    },
    "no-throw": {
      meta: {
        type: "problem",
        docs: {
          description: "Ban throw in library code — prefer Either/Result.",
        },
        messages: {
          throwStatement: THROW_MESSAGE,
        },
      },
      create(context: RuleContext) {
        return {
          ThrowStatement(node: NodeLike) {
            context.report({ node, messageId: "throwStatement" });
          },
        };
      },
    },
    "no-console": {
      meta: {
        type: "problem",
        docs: {
          description: "Ban console.* in library src — failures throw or hit the error state.",
        },
        messages: {
          consoleMethod: NO_CONSOLE_MESSAGE,
        },
      },
      create(context: RuleContext) {
        return {
          MemberExpression(node: MemberNode) {
            if (
              node.object.type === "Identifier" &&
              node.object.name === "console" &&
              node.property.type === "Identifier"
            ) {
              context.report({ node, messageId: "consoleMethod" });
            }
          },
        };
      },
    },
    "no-test-io": {
      meta: {
        type: "problem",
        docs: {
          description:
            "Ban real file and process I/O imports in unit tests — *.e2e.test.* files are exempt.",
        },
        messages: {
          testIo: NO_TEST_IO_MESSAGE,
        },
      },
      create(context: RuleContext) {
        const filename = context.filename ?? context.getFilename();
        if (baseName(filename).includes(E2E_SUFFIX)) {
          return {};
        }
        // local name -> banned names, for default/namespace imports of fs and os
        const moduleLocals = new Map<string, Set<string>>();
        return {
          ImportDeclaration(node: ImportNode) {
            if (node.importKind === "type") {
              return;
            }
            const source = node.source.value;
            if (PROCESS_MODULES.has(source)) {
              context.report({ node, messageId: "testIo" });
              return;
            }
            const banned = bannedNamesFor(source);
            for (const specifier of node.specifiers) {
              if (specifier.importKind === "type") {
                continue;
              }
              if (specifier.type === "ImportSpecifier") {
                if (banned.has(importedName(specifier) ?? "")) {
                  context.report({ node: specifier, messageId: "testIo" });
                }
              } else if (banned.size > 0 && specifier.local) {
                moduleLocals.set(specifier.local.name, banned);
              }
            }
          },
          MemberExpression(node: MemberNode) {
            if (node.object.type !== "Identifier") {
              return;
            }
            const banned = moduleLocals.get(node.object.name ?? "");
            const propertyName = memberName(node.property, { computed: node.computed });
            if (banned?.has(propertyName ?? "")) {
              context.report({ node, messageId: "testIo" });
            }
          },
          ImportExpression(node: ImportExpressionNode) {
            const source = node.source;
            const isStaticTemplate =
              source.type === "TemplateLiteral" && source.expressions?.length === 0;
            const moduleName =
              (isStaticTemplate ? source.quasis?.[0]?.value.cooked : source.value) ?? "";
            const isIoModule =
              PROCESS_MODULES.has(moduleName) ||
              FS_MODULES.has(moduleName) ||
              OS_MODULES.has(moduleName);
            const isStaticSpecifier = source.type === "Literal" || isStaticTemplate;
            if (isStaticSpecifier && isIoModule) {
              context.report({ node, messageId: "testIo" });
            }
          },
        };
      },
    },
  },
};
