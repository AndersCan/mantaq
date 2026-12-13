#!/usr/bin/env node
/**
 * `mantaq-viz <files...> > viz.json`: the document `vite build` writes, without Vite; files load with plain `import()`.
 * Only the document reaches standard output; prints go to standard error. Exit 0 written, 1 failed, 2 usage. Left
 * open: a failed run leaves `viz.json` empty.
 */
import { accessSync, constants, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { vizCommand } from "./viz-command.ts";

/** True when `file` is a file this process may read. */
function readableFile(file: string): boolean {
  try {
    accessSync(file, constants.R_OK);
  } catch {
    return false;
  }
  return statSync(file).isFile();
}

async function main(): Promise<void> {
  const stdout = process.stdout.write.bind(process.stdout);
  // Until the document is written, anything printed to standard output goes to standard error.
  process.stdout.write = process.stderr.write.bind(process.stderr);
  let code: 0 | 1 | 2 = 1;
  let flushed = Promise.resolve();
  await vizCommand(process.argv.slice(2), {
    exists: (file) => readableFile(file),
    load: (file) => import(pathToFileURL(file).href),
    resolve: (file) => resolve(file),
    write: (text) => {
      flushed = new Promise((done) => {
        stdout(text, () => {
          done();
        });
      });
    },
    log: (line) => {
      console.error(line);
    },
    exit: (exitCode) => {
      code = exitCode;
    },
  });
  await flushed;
  process.exit(code);
}

await main();
