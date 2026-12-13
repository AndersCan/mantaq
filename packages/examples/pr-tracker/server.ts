import { createServer, type Server } from "node:http";
import { pageHtml } from "@mantaq/viz";
import { type Share, sseText, vizJson, type Watch } from "@mantaq/watch";

/** The tracker's counts leave the process; error text, which can quote what the code host replied, does not. */
export const share: Share = (value, at) => (at.field === "context" ? vizJson(value) : null);

export interface TrackerServerOptions {
  watched: Watch;
  /** The text of the `PAGE_STYLESHEETS` files, inlined in the page. */
  css: string;
  /** The text of `@mantaq/viz/page.js`, the viewer's script. */
  pageJs: string;
}

/** A plain Node server: the page at `/`, its script at `/page.js`, and the watch stream at `/watch`. */
export function trackerServer(options: TrackerServerOptions): Server {
  const page = pageHtml({
    source: { watch: "/watch" },
    script: { url: "/page.js" },
    css: { text: options.css },
  });
  return createServer((request, response) => {
    switch (request.url) {
      case "/":
        response.writeHead(200, { "content-type": "text/html" }).end(page);
        return;
      case "/page.js":
        response.writeHead(200, { "content-type": "text/javascript" }).end(options.pageJs);
        return;
      case "/watch": {
        response.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
        });
        // A comment line now and then keeps proxies from closing a quiet stream.
        const ping = setInterval(() => response.write(": ping\n\n"), 15_000);
        const stop = options.watched.connect((message) => response.write(sseText(message)));
        request.on("close", () => {
          clearInterval(ping);
          stop();
        });
        return;
      }
      default:
        response.writeHead(404).end();
    }
  });
}
