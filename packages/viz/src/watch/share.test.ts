import type { VizActorState, VizLiveStep } from "../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { ERROR_NOT_SHARED, type Share, sharedEntry, sharedState, vizJson } from "./share.ts";

const entry: VizLiveStep = {
  from: "idle",
  event: "PICK",
  to: "uploading",
  outcome: "transition",
  effects: ["log"],
  sent: ["done"],
  context: { count: 1 },
  error: null,
};

const actorState: VizActorState = {
  state: "uploading.sending",
  regions: { upload: "uploading.sending" },
  children: [{ map: "photos", key: "p1", state: "photos.sending" }],
  context: { count: 2 },
  payload: { photo: "a.jpg" },
};

describe("vizJson edges", () => {
  test("a Date becomes its ISO text and a nested undefined field is dropped", () => {
    expect(vizJson({ when: new Date(0), gone: undefined })).toStrictEqual({
      when: "1970-01-01T00:00:00.000Z",
    });
  });

  test("a toJSON that returns undefined becomes null rather than throwing", () => {
    expect(vizJson({ toJSON: () => undefined })).toBe(JSON.parse("null"));
  });
});

describe("sharedEntry edges", () => {
  test("an error with no share and no text stays null and does not become ERROR_NOT_SHARED", () => {
    expect(sharedEntry(entry, { machine: "upload" }).error).toBe(JSON.parse("null"));
  });

  test("a share that answers a string for the context does not change the error text", () => {
    const share: Share = () => "ctx";
    const result = sharedEntry({ ...entry, error: "boom" }, { machine: "upload", share });
    expect({ context: result.context, error: result.error }).toStrictEqual({
      context: "ctx",
      error: "ctx",
    });
  });

  test("a string answer for the error is returned as is", () => {
    const share: Share = (_value, at) => (at.field === "error" ? "redacted" : null);
    const result = sharedEntry({ ...entry, error: "boom" }, { machine: "upload", share });
    expect(result.error).toBe("redacted");
  });

  test("an error with share that throws becomes ERROR_NOT_SHARED", () => {
    const share: Share = (_value, at) => {
      if (at.field === "error") throw new Error("share failed");
      return null;
    };
    const result = sharedEntry({ ...entry, error: "boom" }, { machine: "upload", share });
    expect(result.error).toBe(ERROR_NOT_SHARED);
  });
});

describe("sharedState edges", () => {
  test("with a share that throws on both fields, context and payload are null and the rest is kept", () => {
    const share: Share = () => {
      throw new Error("share failed");
    };
    expect(sharedState(actorState, { machine: "upload", share })).toStrictEqual({
      state: "uploading.sending",
      regions: { upload: "uploading.sending" },
      children: [{ map: "photos", key: "p1", state: "photos.sending" }],
      context: JSON.parse("null"),
      payload: JSON.parse("null"),
    });
  });

  test("an empty machine comes back with empty regions and children", () => {
    const bare: VizActorState = {
      state: "idle",
      regions: {},
      children: [],
      context: null,
      payload: null,
    };
    expect(sharedState(bare, { machine: "upload" })).toStrictEqual({
      state: "idle",
      regions: {},
      children: [],
      context: JSON.parse("null"),
      payload: JSON.parse("null"),
    });
  });
});
