import { InternalQueue } from "./queue.ts";
import { fc, runProperty } from "@mantaq/pbt";
import { expect, test, describe } from "vite-plus/test";

type Op =
  | { t: "push"; count: number }
  /**
   * One run that handles at most `stop` + 1 events. Its first handled event adds `inside` events
   * and starts a second run, which must do nothing.
   */
  | { t: "process"; stop: number; inside: number };

/** What the queue must do: hand out in order, let a run see what it adds, drop the rest when it stops. */
function referenceRun(ops: Op[]): { seen: string[]; lengths: number[] } {
  let waiting: string[] = [];
  const seen: string[] = [];
  const lengths: number[] = [];
  let counter = 0;
  function add(count: number): void {
    for (let index = 0; index < count; index++) waiting.push(`e${counter++}`);
  }
  for (const op of ops) {
    if (op.t === "push") add(op.count);
    else {
      if (waiting.length > 0) add(op.inside);
      seen.push(...waiting.slice(0, op.stop + 1));
      waiting = [];
    }
    lengths.push(waiting.length);
  }
  return { seen, lengths };
}

const anyOp: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ t: fc.constant("push"), count: fc.integer({ min: 1, max: 3 }) }),
  fc.record({
    t: fc.constant("process"),
    stop: fc.oneof(fc.nat({ max: 5 }), fc.constant(Infinity)),
    inside: fc.nat({ max: 3 }),
  }),
);

describe("InternalQueue property tests", () => {
  test("push/process sequences keep FIFO order with exact length and stop semantics, also from inside a run", () => {
    runProperty(fc.array(anyOp, { minLength: 1, maxLength: 20 }), (ops) => {
      const queue = InternalQueue();
      const seen: string[] = [];
      const lengths: number[] = [];
      let counter = 0;
      function add(count: number): void {
        queue.push(...Array.from({ length: count }, () => ({ type: `e${counter++}` })));
      }
      for (const op of ops) {
        if (op.t === "push") add(op.count);
        else {
          let handled = 0;
          queue.processCancellable((event) => {
            seen.push(event.type);
            handled++;
            if (handled === 1) {
              add(op.inside);
              queue.processCancellable((nested) => seen.push(`nested ${nested.type}`) > 0);
            }
            return handled <= op.stop;
          });
        }
        lengths.push(queue.length);
      }
      expect({ seen, lengths }).toEqual(referenceRun(ops));
      return true;
    });
  });
});
