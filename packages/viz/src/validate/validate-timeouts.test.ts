import { describe, expect, test } from "vite-plus/test";
import { checkoutOf } from "./group-document.ts";
import { Either } from "@mantaq/utils";
import { validateViz } from "../validate.ts";
import { VIZ_SCHEMA_VERSION } from "../schema.ts";

function documentWithEffect(effect: Record<string, unknown>): unknown {
  const machine = checkoutOf([{ id: "submitting" }]);
  return {
    schemaVersion: VIZ_SCHEMA_VERSION,
    machines: [{ ...machine, states: [{ ...machine.states[0], effects: [effect] }] }],
  };
}

describe("validateViz reads effect timeouts", () => {
  test("a timeout's event and length read back, and an effect without them reads back without", () => {
    const timed = documentWithEffect({
      name: "chargeCard",
      sends: [],
      timeouts: [
        { event: "paymentTimeout", ms: 800 },
        { event: "instant", ms: 0 },
      ],
    });
    const parsed = Either.getRight(validateViz(timed));
    const plain = Either.getRight(validateViz(documentWithEffect({ name: "x", sends: [] })));
    expect({
      timed: parsed?.machines[0]?.states[0]?.effects,
      plain: plain?.machines[0]?.states[0]?.effects,
    }).toEqual({
      timed: [
        {
          name: "chargeCard",
          sends: [],
          timeouts: [
            { event: "paymentTimeout", ms: 800 },
            { event: "instant", ms: 0 },
          ],
        },
      ],
      plain: [{ name: "x", sends: [] }],
    });
  });

  test("a timeout without a finite length is reported at its path", () => {
    const broken = documentWithEffect({
      name: "chargeCard",
      sends: [],
      timeouts: [{ event: "paymentTimeout" }, { event: "late", ms: Infinity }],
    });
    expect(Either.getLeft(validateViz(broken))?.map((issue) => issue.path)).toEqual([
      "$.machines[0].states[0].effects[0].timeouts[0].ms",
      "$.machines[0].states[0].effects[0].timeouts[1].ms",
    ]);
  });

  test("timeouts that are not a list, or an entry whose event is not a string, are reported at their path", () => {
    const notList = documentWithEffect({ name: "chargeCard", sends: [], timeouts: "soon" });
    const badEvent = documentWithEffect({
      name: "chargeCard",
      sends: [],
      timeouts: [{ event: 3, ms: 800 }],
    });
    expect({
      notList: Either.getLeft(validateViz(notList))?.map((issue) => issue.path),
      badEvent: Either.getLeft(validateViz(badEvent))?.map((issue) => issue.path),
    }).toEqual({
      notList: ["$.machines[0].states[0].effects[0].timeouts"],
      badEvent: ["$.machines[0].states[0].effects[0].timeouts[0].event"],
    });
  });
});
