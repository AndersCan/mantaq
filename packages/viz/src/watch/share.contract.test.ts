import type { VizActorState, VizLiveStep, VizMessage } from "../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { ERROR_NOT_SHARED, type Share, sharedEntry, sharedState, vizJson } from "./share.ts";

const NULL: VizLiveStep["error"] = JSON.parse("null");
const TAKEN: VizMessage["dropped"] = JSON.parse("null");

const base: VizLiveStep = {
  from: "idle",
  event: "PICK",
  to: "uploading",
  outcome: "transition",
  effects: ["log"],
  sent: ["done"],
  context: { count: 1 },
  error: NULL,
};

const state: VizActorState = {
  state: "uploading.sending",
  regions: { upload: "uploading.sending" },
  children: [{ map: "photos", key: "p1", state: "photos.sending" }],
  context: { count: 2 },
  payload: { photo: "a.jpg" },
};

describe("vizJson", () => {
  test("any value becomes JSON.parse(JSON.stringify(value)): function, symbol and undefined fields dropped, a Date as its ISO text", () => {
    const input = {
      name: "a",
      fn: () => 1,
      sym: Symbol("s"),
      gone: undefined,
      when: new Date(Date.UTC(2026, 0, 2, 3, 4, 5)),
      list: [1, "two", true],
      nested: { ok: false },
    };
    expect(vizJson(input)).toStrictEqual({
      name: "a",
      when: "2026-01-02T03:04:05.000Z",
      list: [1, "two", true],
      nested: { ok: false },
    });
  });

  test("any value: a function, symbol or undefined array item becomes null, as JSON.stringify writes it", () => {
    expect(vizJson([() => 1, Symbol("s"), undefined, 4])).toStrictEqual([NULL, NULL, NULL, 4]);
  });

  test("undefined becomes null", () => {
    expect(vizJson(undefined)).toBe(NULL);
  });

  test("a function becomes null", () => {
    expect(vizJson(() => 1)).toBe(NULL);
  });

  test("a symbol becomes null", () => {
    expect(vizJson(Symbol("s"))).toBe(NULL);
  });

  test("a value JSON.stringify throws on, a cycle, becomes null", () => {
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(vizJson(cyclic)).toBe(NULL);
  });

  test("a value JSON.stringify throws on, a BigInt, becomes null", () => {
    expect(vizJson(BigInt(1))).toBe(NULL);
  });

  test("a plain JSON value comes back unchanged", () => {
    const plain = { a: [1, "x", false, NULL], b: { c: "d" } };
    expect(vizJson(plain)).toStrictEqual(plain);
  });
});

describe("sharedEntry", () => {
  test("result keys come in order: from, event, to, outcome, actor (only when the entry has one), effects, context, error, sent", () => {
    expect(Object.keys(sharedEntry(base, { machine: "upload" }))).toStrictEqual([
      "from",
      "event",
      "to",
      "outcome",
      "effects",
      "context",
      "error",
      "sent",
    ]);
    expect(
      Object.keys(sharedEntry({ ...base, actor: { region: "upload" } }, { machine: "upload" })),
    ).toStrictEqual([
      "from",
      "event",
      "to",
      "outcome",
      "actor",
      "effects",
      "context",
      "error",
      "sent",
    ]);
  });

  test("from, event, to, outcome and actor are the entry's", () => {
    const entry: VizLiveStep = { ...base, actor: { map: "photos", key: "p1" } };
    expect(sharedEntry(entry, { machine: "upload" })).toStrictEqual({
      from: "idle",
      event: "PICK",
      to: "uploading",
      outcome: "transition",
      actor: { map: "photos", key: "p1" },
      effects: ["log"],
      context: NULL,
      error: NULL,
      sent: ["done"],
    });
  });

  test("with no share, context is null", () => {
    expect(sharedEntry(base, { machine: "upload" })).toStrictEqual({
      from: "idle",
      event: "PICK",
      to: "uploading",
      outcome: "transition",
      effects: ["log"],
      context: NULL,
      error: NULL,
      sent: ["done"],
    });
  });

  test("effects and sent are new arrays holding the entry's items", () => {
    const result = sharedEntry(base, { machine: "upload" });
    expect({ effects: result.effects, sent: result.sent }).toStrictEqual({
      effects: ["log"],
      sent: ["done"],
    });
    expect(result.effects).not.toBe(base.effects);
    expect(result.sent).not.toBe(base.sent);
  });

  test("a message is dropped, so no event payload is sent", () => {
    const entry: VizLiveStep = {
      ...base,
      message: { sender: "", dropped: TAKEN, payload: { secret: 1 } },
    };
    expect(sharedEntry(entry, { machine: "upload" })).toStrictEqual({
      from: "idle",
      event: "PICK",
      to: "uploading",
      outcome: "transition",
      effects: ["log"],
      context: NULL,
      error: NULL,
      sent: ["done"],
    });
  });

  test("context is the answer to share(entry.context, { machine, field: 'context' })", () => {
    const calls: { value: unknown; at: unknown }[] = [];
    const share: Share = (value, at) => {
      calls.push({ value, at });
      return { shared: true };
    };
    expect(sharedEntry(base, { machine: "upload", share }).context).toStrictEqual({ shared: true });
    expect(calls).toStrictEqual([
      { value: { count: 1 }, at: { machine: "upload", field: "context" } },
    ]);
  });

  test("a throw from share counts as null for the context", () => {
    const broken: Share = () => JSON.parse("{");
    expect(sharedEntry(base, { machine: "upload", share: broken })).toStrictEqual({
      from: "idle",
      event: "PICK",
      to: "uploading",
      outcome: "transition",
      effects: ["log"],
      context: NULL,
      error: NULL,
      sent: ["done"],
    });
  });

  test("a throw from share for the context does not skip asking for the error: the error is still the answer", () => {
    const errored: VizLiveStep = { ...base, error: "boom" };
    const share: Share = (_value, at) => {
      if (at.field === "context") return JSON.parse("{");
      return "shared error";
    };
    expect(sharedEntry(errored, { machine: "upload", share })).toStrictEqual({
      from: "idle",
      event: "PICK",
      to: "uploading",
      outcome: "transition",
      effects: ["log"],
      context: NULL,
      error: "shared error",
      sent: ["done"],
    });
  });

  test("error null becomes null, and share is not asked for it", () => {
    const calls: { value: unknown; at: unknown }[] = [];
    const share: Share = (value, at) => {
      calls.push({ value, at });
      return { shared: true };
    };
    expect(sharedEntry(base, { machine: "upload", share })).toStrictEqual({
      from: "idle",
      event: "PICK",
      to: "uploading",
      outcome: "transition",
      effects: ["log"],
      context: { shared: true },
      error: NULL,
      sent: ["done"],
    });
    expect(calls).toStrictEqual([
      { value: { count: 1 }, at: { machine: "upload", field: "context" } },
    ]);
  });

  test("error text with no share becomes ERROR_NOT_SHARED", () => {
    const entry: VizLiveStep = { ...base, error: "boom: disk full" };
    expect(sharedEntry(entry, { machine: "upload" })).toStrictEqual({
      from: "idle",
      event: "PICK",
      to: "uploading",
      outcome: "transition",
      effects: ["log"],
      context: NULL,
      error: ERROR_NOT_SHARED,
      sent: ["done"],
    });
  });

  test("error text with share is the string answer to share(text, { machine, actor, field: 'error' })", () => {
    const calls: { value: unknown; at: unknown }[] = [];
    const share: Share = (value, at) => {
      calls.push({ value, at });
      return at.field === "error" ? "redacted" : { shared: true };
    };
    const entry: VizLiveStep = { ...base, actor: { region: "upload" }, error: "boom" };
    expect(sharedEntry(entry, { machine: "upload", share })).toStrictEqual({
      from: "idle",
      event: "PICK",
      to: "uploading",
      outcome: "transition",
      actor: { region: "upload" },
      effects: ["log"],
      context: { shared: true },
      error: "redacted",
      sent: ["done"],
    });
    expect(calls).toStrictEqual([
      {
        value: { count: 1 },
        at: { machine: "upload", field: "context" },
      },
      { value: "boom", at: { machine: "upload", actor: { region: "upload" }, field: "error" } },
    ]);
  });

  test("error text with share and no actor: the error's at has no actor, for the machine itself", () => {
    const calls: { value: unknown; at: unknown }[] = [];
    const share: Share = (value, at) => {
      calls.push({ value, at });
      return at.field === "error" ? "redacted" : { shared: true };
    };
    const entry: VizLiveStep = { ...base, error: "boom" };
    expect(sharedEntry(entry, { machine: "upload", share }).error).toBe("redacted");
    expect(calls).toStrictEqual([
      { value: { count: 1 }, at: { machine: "upload", field: "context" } },
      { value: "boom", at: { machine: "upload", field: "error" } },
    ]);
  });

  test("share is asked for the context first, then for the error", () => {
    const calls: { value: unknown; at: unknown }[] = [];
    const share: Share = (value, at) => {
      calls.push({ value, at });
      return at.field === "error" ? "redacted" : { shared: true };
    };
    sharedEntry({ ...base, error: "boom" }, { machine: "upload", share });
    expect(calls.map((call) => call.at)).toStrictEqual([
      { machine: "upload", field: "context" },
      { machine: "upload", field: "error" },
    ]);
  });

  test("a non-string answer for the error becomes ERROR_NOT_SHARED", () => {
    const share: Share = (_value, at) => (at.field === "error" ? 42 : { shared: true });
    const entry: VizLiveStep = { ...base, error: "boom" };
    expect(sharedEntry(entry, { machine: "upload", share })).toStrictEqual({
      from: "idle",
      event: "PICK",
      to: "uploading",
      outcome: "transition",
      effects: ["log"],
      context: { shared: true },
      error: ERROR_NOT_SHARED,
      sent: ["done"],
    });
  });

  test("a throw from share for the error becomes ERROR_NOT_SHARED", () => {
    const share: Share = (_value, at) => {
      if (at.field === "context") return { shared: true };
      return JSON.parse("{");
    };
    const entry: VizLiveStep = { ...base, error: "boom" };
    expect(sharedEntry(entry, { machine: "upload", share }).error).toBe(ERROR_NOT_SHARED);
  });

  test("the entry is not changed", () => {
    const entry: VizLiveStep = { ...base, actor: { map: "photos", key: "p1" }, error: "boom" };
    const snapshot: VizLiveStep = JSON.parse(JSON.stringify(entry));
    const share: Share = (_value, at) => (at.field === "error" ? "redacted" : { shared: true });
    sharedEntry(entry, { machine: "upload", share });
    expect(entry).toStrictEqual(snapshot);
  });
});

describe("sharedState", () => {
  test("result keys come in order: state, regions, children, context, payload", () => {
    expect(Object.keys(sharedState(state, { machine: "upload" }))).toStrictEqual([
      "state",
      "regions",
      "children",
      "context",
      "payload",
    ]);
  });

  test("with no share, context and payload are null; state, regions and children are the given ones", () => {
    expect(sharedState(state, { machine: "upload" })).toStrictEqual({
      state: "uploading.sending",
      regions: { upload: "uploading.sending" },
      children: [{ map: "photos", key: "p1", state: "photos.sending" }],
      context: NULL,
      payload: NULL,
    });
  });

  test("regions is a new record with the same entries", () => {
    const result = sharedState(state, { machine: "upload" });
    expect(result.regions).toStrictEqual({ upload: "uploading.sending" });
    expect(result.regions).not.toBe(state.regions);
  });

  test("children are new { map, key, state } objects, in order, with no other field", () => {
    const withSince = { map: "photos", key: "p1", state: "photos.sending", since: 3 };
    const input: VizActorState = {
      ...state,
      children: [withSince, { map: "photos", key: "p2", state: "photos.idle" }],
    };
    const result = sharedState(input, { machine: "upload" });
    expect(result.children).toStrictEqual([
      { map: "photos", key: "p1", state: "photos.sending" },
      { map: "photos", key: "p2", state: "photos.idle" },
    ]);
    expect(result.children[0]).not.toBe(withSince);
  });

  test("context and payload are the answers to share, asked for the context first, then the payload", () => {
    const calls: { value: unknown; at: unknown }[] = [];
    const share: Share = (value, at) => {
      calls.push({ value, at });
      return { shared: true };
    };
    expect(sharedState(state, { machine: "upload", share })).toStrictEqual({
      state: "uploading.sending",
      regions: { upload: "uploading.sending" },
      children: [{ map: "photos", key: "p1", state: "photos.sending" }],
      context: { shared: true },
      payload: { shared: true },
    });
    expect(calls).toStrictEqual([
      { value: { count: 2 }, at: { machine: "upload", field: "context" } },
      { value: { photo: "a.jpg" }, at: { machine: "upload", field: "payload" } },
    ]);
  });

  test("a throw from share for the payload counts as null for the payload; the context is still the answer", () => {
    const share: Share = (_value, at) => {
      if (at.field === "payload") return JSON.parse("{");
      return { shared: true };
    };
    expect(sharedState(state, { machine: "upload", share })).toStrictEqual({
      state: "uploading.sending",
      regions: { upload: "uploading.sending" },
      children: [{ map: "photos", key: "p1", state: "photos.sending" }],
      context: { shared: true },
      payload: NULL,
    });
  });

  test("a throw from share for the context counts as null for the context; a null answer for the payload is null", () => {
    const share: Share = (_value, at) => {
      if (at.field === "context") return JSON.parse("{");
      return NULL;
    };
    expect(sharedState(state, { machine: "upload", share })).toStrictEqual({
      state: "uploading.sending",
      regions: { upload: "uploading.sending" },
      children: [{ map: "photos", key: "p1", state: "photos.sending" }],
      context: NULL,
      payload: NULL,
    });
  });

  test("a throw from share for the context does not skip asking for the payload: the payload is still the answer", () => {
    const share: Share = (_value, at) => {
      if (at.field === "context") return JSON.parse("{");
      return { shared: true };
    };
    expect(sharedState(state, { machine: "upload", share })).toStrictEqual({
      state: "uploading.sending",
      regions: { upload: "uploading.sending" },
      children: [{ map: "photos", key: "p1", state: "photos.sending" }],
      context: NULL,
      payload: { shared: true },
    });
  });

  test("the state is not changed", () => {
    const input: VizActorState = {
      ...state,
      children: [{ map: "photos", key: "p1", state: "photos.sending" }],
    };
    const snapshot: VizActorState = JSON.parse(JSON.stringify(input));
    sharedState(input, { machine: "upload", share: () => ({ shared: true }) });
    expect(input).toStrictEqual(snapshot);
  });
});
