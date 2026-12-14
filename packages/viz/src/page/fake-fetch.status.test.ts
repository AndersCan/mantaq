import { describe, expect, test } from "vite-plus/test";
import { fakeFetch } from "./fake-fetch.ts";

describe("fakeFetch status boundaries", () => {
  test("a status of 200 is ok, and a status of 300 is not", async () => {
    const fake = fakeFetch({ "/first": { status: 200 }, "/redirect": { status: 300 } });
    const first = await fake.fetch("/first");
    const redirect = await fake.fetch("/redirect");
    expect([first.ok, redirect.ok]).toEqual([true, false]);
  });
});
