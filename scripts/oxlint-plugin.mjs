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

function importedName(specifier) {
  return specifier.imported?.name ?? specifier.imported?.value;
}

function baseName(filename) {
  return filename.split(/[\\/]/).pop() ?? filename;
}

/**
 * @typedef {object} MemberNameOptions
 * @property {boolean} computed
 */

/**
 * @param {{ type: string, name?: string, value?: unknown }} property
 * @param {MemberNameOptions} options
 */
function memberName(property, options) {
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

function bannedNamesFor(source) {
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
      create(context) {
        return {
          TryStatement(node) {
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
      create(context) {
        return {
          ThrowStatement(node) {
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
      create(context) {
        return {
          MemberExpression(node) {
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
      create(context) {
        const filename = context.filename ?? context.getFilename();
        if (baseName(filename).includes(E2E_SUFFIX)) {
          return {};
        }
        // local name -> banned names, for default/namespace imports of fs and os
        const moduleLocals = new Map();
        return {
          ImportDeclaration(node) {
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
                if (banned.has(importedName(specifier))) {
                  context.report({ node: specifier, messageId: "testIo" });
                }
              } else if (banned.size > 0 && specifier.local) {
                moduleLocals.set(specifier.local.name, banned);
              }
            }
          },
          MemberExpression(node) {
            if (node.object.type !== "Identifier") {
              return;
            }
            const banned = moduleLocals.get(node.object.name);
            const propertyName = memberName(node.property, { computed: node.computed });
            if (banned?.has(propertyName)) {
              context.report({ node, messageId: "testIo" });
            }
          },
          ImportExpression(node) {
            const source = node.source;
            if (source.type === "Literal" && PROCESS_MODULES.has(source.value)) {
              context.report({ node, messageId: "testIo" });
            }
          },
        };
      },
    },
  },
};
