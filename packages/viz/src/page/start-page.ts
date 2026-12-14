import { mountVizText, showIssues } from "../viewer/embed.ts";
import { mountWatch } from "../viewer/watch/mount-watch.ts";
import type { SseConnectOptions } from "../viewer/watch/sse-connect.ts";
import { sseConnect } from "../viewer/watch/sse-connect.ts";
import { PAGE_SOURCE } from "../html.ts";

/** The part of a `fetch` response that `startPage` reads. */
export interface PageResponse {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
}

/** The browser's `fetch`, or a fake. */
export type PageFetch = (url: string) => Promise<PageResponse>;

export interface StartPageOptions {
  /** Fetches a `data-viz` document. */
  fetch: PageFetch;
  /** Opens a `data-watch` stream. */
  EventSource: SseConnectOptions["EventSource"];
  /** The clock of the watch status line. */
  now: () => Date;
}

interface IssueAt {
  source: string;
  message: string;
}

interface DocumentAt {
  url: string;
  fetchPage: PageFetch;
}

interface MountAt {
  source: string;
  mount: () => () => void;
}

function stopNothing(): void {
  return;
}

function reportAt(root: HTMLElement, at: IssueAt): () => void {
  showIssues(root, { source: at.source, issues: [{ path: "$", message: at.message }] });
  return stopNothing;
}

function mountGuarded(root: HTMLElement, at: MountAt): () => void {
  try {
    return at.mount();
  } catch (error: unknown) {
    return reportAt(root, {
      source: at.source,
      message: `${String(error)}; check the data-watch URL is served, then reload`,
    });
  }
}

function showDocument(root: HTMLElement, at: DocumentAt): Promise<() => void> {
  const { url, fetchPage } = at;
  return new Promise<PageResponse>((resolve) => {
    resolve(fetchPage(url));
  }).then(
    (response) => {
      if (!response.ok) {
        return reportAt(root, {
          source: url,
          message: `HTTP ${response.status}; check that the data-viz path names a file the server serves, then reload`,
        });
      }
      return new Promise<string>((resolve) => {
        resolve(response.text());
      }).then(
        (text) =>
          mountGuarded(root, {
            source: url,
            mount: () => {
              mountVizText(root, { source: url, text });
              return stopNothing;
            },
          }),
        () =>
          reportAt(root, {
            source: url,
            message:
              "network error; check that the data-viz file is served and reachable, then reload",
          }),
      );
    },
    () =>
      reportAt(root, {
        source: url,
        message: "network error; check that the data-viz file is served and reachable, then reload",
      }),
  );
}

interface ShowStreamOptions {
  url: string;
  options: StartPageOptions;
}

function showStream(root: HTMLElement, at: ShowStreamOptions): () => void {
  const { url, options } = at;
  return mountGuarded(root, {
    source: url,
    mount: () =>
      mountWatch(root, {
        connection: sseConnect(url, { EventSource: options.EventSource }),
        now: options.now,
      }),
  });
}

/**
 * Draws in `root` the source its attribute names, as `pageHtml` writes it; resolves to the stop. A document is fetched
 * once and mounted, and its stop does nothing; a stream stays open until the stop closes it. Errors are shown in
 * `root`, never thrown or rejected.
 */
export function startPage(root: HTMLElement, options: StartPageOptions): Promise<() => void> {
  const documentUrl = root.getAttribute(PAGE_SOURCE.viz);
  if (documentUrl !== null) {
    return showDocument(root, { url: documentUrl, fetchPage: options.fetch });
  }
  const streamUrl = root.getAttribute(PAGE_SOURCE.watch);
  if (streamUrl !== null) {
    return Promise.resolve(showStream(root, { url: streamUrl, options }));
  }
  return Promise.resolve(
    reportAt(root, {
      source: "page",
      message:
        "no data-viz or data-watch on the page; add data-viz with the viz file path or data-watch with the stream URL, then reload",
    }),
  );
}
