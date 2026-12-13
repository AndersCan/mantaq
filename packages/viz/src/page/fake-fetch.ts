import type { PageFetch, PageResponse } from "./start-page.ts";

/** What the fake answers for one URL. */
export type FakeAnswer =
  | { text: string }
  | { status: number }
  | { fails: "network" }
  | { fails: "body" };

/** A fake `fetch` and the URLs it was asked for. */
export interface FakeFetch {
  fetch: PageFetch;
  /** Every URL asked, oldest first. */
  asked(): string[];
}

/** The rejection a browser `fetch` gives, as a fake must give it too. */
function unsafeFailure(message: string): Promise<never> {
  return Promise.reject(new TypeError(message));
}

function response(answer: FakeAnswer | undefined): PageResponse {
  if (answer === undefined) return response({ status: 404 });
  if ("text" in answer) return { ok: true, status: 200, text: () => Promise.resolve(answer.text) };
  if ("status" in answer) {
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      text: () => Promise.resolve(""),
    };
  }
  return { ok: true, status: 200, text: () => unsafeFailure("body unreadable") };
}

/**
 * A `fetch` that answers from `answers` by URL: `{ text }` -> 200 with that text; `{ status }` -> that status, `ok`
 * when 2xx, empty text; `{ fails: "network" }` -> rejects with a TypeError; `{ fails: "body" }` -> 200 whose `text()`
 * rejects; a URL not in `answers` -> 404.
 */
export function fakeFetch(answers: Readonly<Record<string, FakeAnswer>>): FakeFetch {
  const asked: string[] = [];
  return {
    fetch: (url) => {
      asked.push(url);
      const answer = Object.hasOwn(answers, url) ? answers[url] : undefined;
      const networkDown = answer !== undefined && "fails" in answer && answer.fails === "network";
      return networkDown ? unsafeFailure("Failed to fetch") : Promise.resolve(response(answer));
    },
    asked: () => [...asked],
  };
}
