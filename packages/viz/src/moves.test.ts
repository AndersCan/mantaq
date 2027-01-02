import { describe, expect, test } from "vite-plus/test";
import { decodeLiveSteps, encodeLiveStep } from "./moves.ts";
import type { VizStep } from "./schema.ts";

describe("live step text", () => {
  const regionStep: VizStep = {
    kind: "event",
    event: "photoPicked",
    payload: { fileName: "a.jpg" },
    actor: { region: "upload" },
  };

  test("a region step round-trips", () => {
    const text = encodeLiveStep(regionStep);
    expect(text).toBe('upload>photoPicked={"fileName":"a.jpg"}');
    expect(decodeLiveSteps([text])).toEqual([regionStep]);
  });

  test("a region step without a payload round-trips", () => {
    const step: VizStep = {
      kind: "event",
      event: "connectionLost",
      payload: null,
      actor: { region: "a.b" },
    };
    expect(encodeLiveStep(step)).toBe("a.b>connectionLost");
    expect(decodeLiveSteps(["a.b>connectionLost"])).toEqual([step]);
  });

  test("a map child step round-trips with its key encoded", () => {
    const step: VizStep = {
      kind: "event",
      event: "retryPressed",
      payload: null,
      actor: { map: "photos", key: "p 1]" },
    };
    expect(encodeLiveStep(step)).toBe("photos[p%201%5D]>retryPressed");
    expect(decodeLiveSteps(["photos[p%201%5D]>retryPressed"])).toEqual([step]);
  });

  test("a map step with a payload and an empty key", () => {
    const step: VizStep = {
      kind: "event",
      event: "go",
      payload: { a: 1 },
      actor: { map: "m", key: "" },
    };
    expect(encodeLiveStep(step)).toBe('m[]>go={"a":1}');
    expect(decodeLiveSteps(['m[]>go={"a":1}'])).toEqual([step]);
  });

  test("a bad key encoding ends the list", () => {
    expect(decodeLiveSteps(["photos[%E0%A4%A]>go", "go"])).toEqual([]);
  });

  test("root steps and advances are unchanged", () => {
    expect(decodeLiveSteps(["go", "@800"])).toEqual([
      { kind: "event", event: "go", payload: null },
      { kind: "advance", ms: 800 },
    ]);
  });

  test("a payload containing > is not read as a region", () => {
    expect(decodeLiveSteps(['go={"a":">"}'])).toEqual([
      { kind: "event", event: "go", payload: { a: ">" } },
    ]);
  });

  test("a prefix without an event, or an empty region, ends the list", () => {
    expect(decodeLiveSteps(["upload>", "go"])).toEqual([]);
    expect(decodeLiveSteps([">go", "go"])).toEqual([]);
  });

  test.each(["a=b", "a>b", "@noon", "100%3D", "50%", "a@b", "ü/ä b"])(
    "a step of the event %s round-trips, alone, in a region and with a payload",
    (event) => {
      const alone: VizStep = { kind: "event", event, payload: null };
      const steps: VizStep[] = [
        alone,
        { ...alone, payload: { a: "=>" } },
        { ...alone, actor: { region: "upload" } },
      ];
      expect(decodeLiveSteps(steps.map(encodeLiveStep))).toEqual(steps);
    },
  );

  test.each(["a=b", "a>b", "a[b]", "@x", "=", "x%3Dy", "a b", "ü/ä"])(
    "a region named %s round-trips, with and without a payload",
    (region) => {
      const alone: VizStep = { kind: "event", event: "go", payload: null, actor: { region } };
      const steps: VizStep[] = [alone, { ...alone, payload: { a: "=>" } }];
      expect(decodeLiveSteps(steps.map(encodeLiveStep))).toEqual(steps);
    },
  );

  test.each(["a=b", "a>b", "a[b]", "@x", "="])(
    "a map named %s round-trips with its key, with and without a payload",
    (map) => {
      const alone: VizStep = {
        kind: "event",
        event: "go",
        payload: null,
        actor: { map, key: "k 1" },
      };
      const steps: VizStep[] = [alone, { ...alone, payload: { a: "=>" } }];
      expect(decodeLiveSteps(steps.map(encodeLiveStep))).toEqual(steps);
    },
  );

  test("a region with a mark is percent-encoded in its step text", () => {
    const step: VizStep = { kind: "event", event: "go", payload: null, actor: { region: "a=b" } };
    expect(encodeLiveStep(step)).toBe("=a%3Db>go");
    expect(decodeLiveSteps(["=a%3Db>go"])).toEqual([step]);
  });

  test("a map with a mark is percent-encoded in its step text, its key too", () => {
    const step: VizStep = {
      kind: "event",
      event: "go",
      payload: null,
      actor: { map: "a=b", key: "k 1" },
    };
    expect(encodeLiveStep(step)).toBe("=a%3Db[k%201]>go");
  });

  test("a region named like an encoded event id is still a region", () => {
    const step: VizStep = { kind: "event", event: "a=b", payload: null, actor: { region: "x=y" } };
    expect(decodeLiveSteps([encodeLiveStep(step)])).toEqual([step]);
  });

  test("a region without a mark is written as it is", () => {
    const step: VizStep = { kind: "event", event: "go", payload: null, actor: { region: "a%3Db" } };
    expect(encodeLiveStep(step)).toBe("a%3Db>go");
    expect(decodeLiveSteps(["a%3Db>go"])).toEqual([step]);
  });

  test("the text of an event id with none of the marks is the id itself", () => {
    const ids = ["go", "50%", "a%20b", "a%3Db", "x%25", "a@b", "jobs.DONE"];
    expect(ids.map((event) => encodeLiveStep({ kind: "event", event, payload: null }))).toEqual(
      ids,
    );
    expect(decodeLiveSteps(ids).map((step) => step.kind === "event" && step.event)).toEqual(ids);
  });

  test.each(["=", "==1", "=%E0%A4%A", "upload>=", ">=a", "=a=nope", "=[k]>go"])(
    "%s is no step and ends the list",
    (text) => {
      expect(decodeLiveSteps([text, "go"])).toEqual([]);
    },
  );
});

describe("a name or key with half of a surrogate pair", () => {
  test("is written with U+FFFD in its place, and the link opens", () => {
    for (const [actor, head] of [
      [{ map: "m", key: "a\uD800" }, "m[a%EF%BF%BD]"],
      [{ map: "m=\uDC00", key: "k" }, "=m%3D%EF%BF%BD[k]"],
    ] as const) {
      const text = encodeLiveStep({ kind: "event", event: "go", payload: null, actor });
      expect(text).toBe(`${head}>go`);
      expect(decodeLiveSteps([text])).toHaveLength(1);
    }
    expect(encodeLiveStep({ kind: "event", event: "=\uD800", payload: null })).toBe(
      "=%3D%EF%BF%BD",
    );
  });

  test("a region or event id with a lone surrogate and no other mark is written with U+FFFD", () => {
    const region = {
      kind: "event",
      event: "go",
      payload: null,
      actor: { region: "a\uD800" },
    } as const;
    const text = encodeLiveStep(region);
    expect(text).toBe("=a%EF%BF%BD>go");
    expect(decodeLiveSteps([text])).toEqual([{ ...region, actor: { region: "a\uFFFD" } }]);
    const event = { kind: "event", event: "go\uDC00", payload: null } as const;
    expect(encodeLiveStep(event)).toBe("=go%EF%BF%BD");
    expect(decodeLiveSteps([encodeLiveStep(event)])).toEqual([{ ...event, event: "go\uFFFD" }]);
  });

  test("a whole pair is kept", () => {
    const step = {
      kind: "event",
      event: "go",
      payload: null,
      actor: { map: "m", key: "😀" },
    } as const;
    expect(decodeLiveSteps([encodeLiveStep(step)])).toEqual([step]);
  });
});
