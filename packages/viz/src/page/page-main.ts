/**
 * The script of `@mantaq/viz/page.js`, a browser file with every dependency bundled and no CSS. It starts the page
 * `pageHtml` (html.ts) writes, with the browser's own `fetch`, `EventSource` and clock.
 */
import { PAGE_ROOT_ID } from "../html.ts";
import { startPage } from "./start-page.ts";

function main(): void {
  const root = document.getElementById(PAGE_ROOT_ID);
  if (root !== null) {
    void startPage(root, { fetch: (url) => fetch(url), EventSource, now: () => new Date() });
  }
}

main();
