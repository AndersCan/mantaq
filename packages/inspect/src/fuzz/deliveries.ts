import type { AnyActor } from "@mantaq/core";

/** A message on its way to an actor. */
interface Message {
  event: string;
}

export interface DeliveryHooks<M extends Message> {
  /** The receiver has a handler for the message and runs it next. */
  taken: (message: M) => void;
  /** The receiver, in the state it is in now, does nothing with the message. */
  dropped: (message: M) => void;
}

export interface Deliveries<M extends Message> {
  /** Send `message` with `run`, the actor's own `send`. */
  send: (message: M, run: () => void) => void;
  /** Drop what is still waiting: a disposed or failed actor never looks at it. */
  flush: () => void;
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

/**
 * Tells `looked` the event type each time the actor looks for a handler, and whether it has one.
 * Core reads the row of the state, then the row of `Any`, for every event it handles.
 */
function onLookup(actor: AnyActor<unknown>, looked: (event: string, found: boolean) => void): void {
  const options: unknown = actor.options;
  if (!isObject(options)) return;
  const transitions: unknown = Reflect.get(options, "transitions");
  if (!isObject(transitions)) return;
  const rows = new Map<string, object>();
  let inState = false;

  function rowOf(state: string, found: unknown): object {
    const known = rows.get(state);
    if (known !== undefined) return known;
    const row = new Proxy(isObject(found) ? found : {}, {
      get(target, event) {
        const handler: unknown = Object.hasOwn(target, event)
          ? Reflect.get(target, event)
          : undefined;
        if (typeof event !== "string") return handler;
        if (state === "Any") looked(event, inState || handler !== undefined);
        else inState = handler !== undefined;
        return handler;
      },
    });
    rows.set(state, row);
    return row;
  }

  const seen = new Proxy(transitions, {
    get: (target, state) => {
      const found: unknown = Reflect.get(target, state);
      return typeof state === "string" ? rowOf(state, found) : found;
    },
  });
  Reflect.set(options, "transitions", seen);
}

/**
 * Follows the messages sent to an actor until it handles them. A message sent during the actor's
 * own step waits in its queue, so what `send()` leaves behind says nothing yet: a message is judged
 * when the actor looks for its handler.
 */
export function watchDeliveries<M extends Message>(
  actor: AnyActor<unknown>,
  hooks: DeliveryHooks<M>,
): Deliveries<M> {
  const waiting: M[] = [];

  function flush(): void {
    for (const message of waiting.splice(0)) hooks.dropped(message);
  }

  onLookup(actor, (event, found) => {
    const index = waiting.findIndex((each) => each.event === event);
    const [message] = index === -1 ? [] : waiting.splice(index, 1);
    if (message === undefined) return;
    if (found) hooks.taken(message);
    else hooks.dropped(message);
  });

  return {
    send(message, run) {
      waiting.push(message);
      run();
      // A final state is never left, so nothing that waits is looked at again.
      if (actor.state.isFinal) flush();
    },
    flush,
  };
}
