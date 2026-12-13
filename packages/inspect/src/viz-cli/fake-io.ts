import { posix } from "node:path";
import type { VizCommandIo } from "./viz-command.ts";

export interface FakeIoOptions {
  /** The working folder relative arguments resolve against. */
  cwd: string;
  /** Imports a machine file; a test passes a real `import()` of a fixture, or one that fails. */
  load: VizCommandIo["load"];
  /** Says whether a file exists; a test passes a real check, or a list's `includes`. */
  exists: VizCommandIo["exists"];
}

/** An io a test reads back. */
export interface FakeIo {
  io: VizCommandIo;
  /** Every `write`, oldest first. */
  written(): string[];
  /** Every `log` line, oldest first. */
  logged(): string[];
  /** Every `exit` code, oldest first. */
  exits(): number[];
  /** Every file `load` was asked for, oldest first. */
  loaded(): string[];
  /** Every file `exists` was asked about, oldest first. */
  checked(): string[];
}

/** An io that records what the command writes, logs and exits with; it resolves with `posix.resolve(cwd, file)`. */
export function fakeIo(options: FakeIoOptions): FakeIo {
  const written: string[] = [];
  const logged: string[] = [];
  const exits: number[] = [];
  const loaded: string[] = [];
  const checked: string[] = [];
  return {
    io: {
      exists: (file) => {
        checked.push(file);
        return options.exists(file);
      },
      load: (file) => {
        loaded.push(file);
        return options.load(file);
      },
      resolve: (file) => posix.resolve(options.cwd, file),
      write: (text) => {
        written.push(text);
      },
      log: (line) => {
        logged.push(line);
      },
      exit: (code) => {
        exits.push(code);
      },
    },
    written: () => [...written],
    logged: () => [...logged],
    exits: () => [...exits],
    loaded: () => [...loaded],
    checked: () => [...checked],
  };
}
