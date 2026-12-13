import { describe, expect, test } from "vite-plus/test";
import { fakeFetch } from "./fake-fetch.ts";

async function read(promise: Promise<{ ok: boolean; status: number; text(): Promise<string> }>) {
  const answer = await promise;
  return { ok: answer.ok, status: answer.status, text: await answer.text() };
}

describe("fakeFetch", () => {
  test("answers text with 200, a status as given, and 404 for a URL it does not know", async () => {
    const fake = fakeFetch({ "/viz.json": { text: "{}" }, "/gone": { status: 500 } });
    expect([
      await read(fake.fetch("/viz.json")),
      await read(fake.fetch("/gone")),
      await read(fake.fetch("/other")),
    ]).toEqual([
      { ok: true, status: 200, text: "{}" },
      { ok: false, status: 500, text: "" },
      { ok: false, status: 404, text: "" },
    ]);
  });

  test("counts a 2xx status as ok", async () => {
    const fake = fakeFetch({ "/empty": { status: 204 } });
    expect(await read(fake.fetch("/empty"))).toEqual({ ok: true, status: 204, text: "" });
  });

  test("rejects on a network failure, and on reading a body that fails", async () => {
    const fake = fakeFetch({ "/down": { fails: "network" }, "/cut": { fails: "body" } });
    await expect(fake.fetch("/down")).rejects.toThrow("Failed to fetch");
    const cut = await fake.fetch("/cut");
    expect({ ok: cut.ok, status: cut.status }).toEqual({ ok: true, status: 200 });
    await expect(cut.text()).rejects.toThrow("body unreadable");
  });

  test("records every URL asked, oldest first", async () => {
    const fake = fakeFetch({});
    await fake.fetch("/a");
    await fake.fetch("/b");
    expect(fake.asked()).toEqual(["/a", "/b"]);
  });
});
