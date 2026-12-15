import { Either } from "@mantaq/utils";
import type { VizDocument, VizMachine, VizWatchMessage } from "../schema.ts";
import type { VizIssue } from "../validate.ts";
import type { Made } from "./observe/observe.ts";
import { isActor } from "./parts/actors.ts";
import type { Share } from "./share.ts";
import { machineTurns, type MachineTurns, type StepMessage } from "./turns.ts";

/** What to watch, against which document, and what of it may leave the process. */
export interface WatchOptions<M extends Record<string, Made>> {
  /** The document the page draws, sent first on every connection, without its runs and fuzz results. */
  viz: VizDocument;
  /** The machines to watch, each what its factory returned, under the `id` of its `VizMachine` in `viz`. */
  machines: M;
  /** Decides what of each context, payload and error text is sent; without it none is. */
  share?: Share;
  /** For tests: runs a turn's message once the turn has ended. Default `queueMicrotask`. */
  defer?: (run: () => void) => void;
}

/** Running machines being watched. */
export interface Watch {
  /** Sends `send` the open message, where each machine is, then every step until the returned function runs. */
  connect(send: (message: VizWatchMessage) => void): () => void;
  /** Stops watching every machine and drops every connection; the machines run on. */
  dispose(): void;
}

/** A connection's `send`, and whether it still gets messages. */
interface Connection {
  send: (message: VizWatchMessage) => void;
  state: "live" | "dropped";
}

function nothing(): void {}

function isLive(connection: Connection): boolean {
  return connection.state === "live";
}

function deepFreeze(value: unknown): void {
  if (typeof value !== "object" || value === null) return;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
}

function watchIssues(viz: VizDocument, machines: Record<string, Made>): VizIssue[] {
  const issues: VizIssue[] = [];
  for (const [machineId, made] of Object.entries(machines)) {
    if (!viz.machines.some((machine) => machine.id === machineId)) {
      issues.push({
        path: `$.machines.${machineId}`,
        message: `no machine ${machineId} in the document`,
      });
    } else if (!isActor(made.actor)) {
      issues.push({ path: `$.machines.${machineId}.actor`, message: "expected an actor" });
    }
  }
  return issues;
}

function openDocument(viz: VizDocument, machines: Record<string, Made>): VizDocument {
  const kept: VizMachine[] = [];
  for (const machine of viz.machines) {
    if (Object.hasOwn(machines, machine.id)) kept.push({ ...machine, runs: [], fuzz: null });
  }
  return { ...viz, machines: kept };
}

function sendTo(connection: Connection, message: VizWatchMessage): void {
  try {
    connection.send(message);
  } catch {
    connection.state = "dropped";
  }
}

function deliver(recipients: Connection[], message: VizWatchMessage): void {
  deepFreeze(message);
  for (const connection of recipients) {
    if (isLive(connection)) sendTo(connection, message);
  }
}

/**
 * Watches the machines and gives each connection the open message, each machine's current state, then every turn's
 * step message, to each connection present when it is sent. Returns Left with every issue, and watches nothing, when a key names no machine or a non-actor.
 * Sent messages are deep-frozen; a send that throws drops only its connection.
 */
export function watch<M extends Record<string, Made>>(
  options: WatchOptions<M>,
): Either<VizIssue[], Watch> {
  const issues = watchIssues(options.viz, options.machines);
  if (issues.length > 0) return Either.left(issues);
  const defer = options.defer ?? queueMicrotask;
  const openMessage: VizWatchMessage = {
    kind: "open",
    viz: structuredClone(openDocument(options.viz, options.machines)),
  };
  let connections: Connection[] = [];
  let isDisposed = false;

  function turnSender(): (message: StepMessage) => void {
    return (message) => deliver(connections.filter(isLive), message);
  }

  const watchedMachines: MachineTurns[] = [];
  for (const [machineId, made] of Object.entries(options.machines)) {
    watchedMachines.push(
      machineTurns(made, { machine: machineId, share: options.share, defer, turnSender }),
    );
  }

  function connect(send: (message: VizWatchMessage) => void): () => void {
    if (isDisposed) return nothing;
    const connection: Connection = { send, state: "live" };
    connections = connections.filter(isLive);
    connections.push(connection);
    deliver([connection], openMessage);
    for (const machine of watchedMachines) {
      if (isLive(connection)) deliver([connection], machine.snapshot());
    }
    return () => {
      connection.state = "dropped";
    };
  }

  function dispose(): void {
    if (isDisposed) return;
    isDisposed = true;
    for (const machine of watchedMachines) machine.stop();
    for (const connection of connections) connection.state = "dropped";
    connections = [];
  }

  return Either.right({ connect, dispose });
}

/** One message as a server-sent event: a single `data:` line holding its JSON, then a blank line. */
export function sseText(message: VizWatchMessage): string {
  return `data: ${JSON.stringify(message)}\n\n`;
}
