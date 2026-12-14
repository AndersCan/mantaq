/** Custom HMR event `@mantaq/inspect/vite` sends after a machine file changes. */
export const UPDATE_EVENT = "mantaq:viz-update";

/** The id of the element a page draws into. */
export const PAGE_ROOT_ID = "app";

/** The attribute of the page's root that holds the source's URL, by the source's kind. */
export const PAGE_SOURCE = { viz: "data-viz", watch: "data-watch" } as const;

/** The stylesheets a page needs, in order, as subpaths of this package; the app reads or serves each. */
export const PAGE_STYLESHEETS = ["@mantaq/viz/viewer.css", "@mantaq/viz/page.css"] as const;

/** Where a page gets what it draws: a viz document's URL, or the URL of a watched app's server-sent events. */
export type PageSource = { viz: string } | { watch: string };

/** The page's script: a URL the browser loads, or the script's text, inlined. */
export type PageScript = { url: string } | { text: string };

/** The page's stylesheets (PAGE_STYLESHEETS): URLs the browser loads, or their text, inlined. */
export type PageCss = { urls: ReadonlyArray<string> } | { text: string };

export interface PageParts {
  source: PageSource;
  script: PageScript;
  /** Neither `page.js` nor the Vite entry carries CSS: the page links or inlines the PAGE_STYLESHEETS files. */
  css: PageCss;
  /** Default `"mantaq viz"`. */
  title?: string;
}

const DEFAULT_TITLE = "mantaq viz";

/**
 * Builds the page HTML, escaping the title, the source and stylesheet and script URLs, and any end tag that would
 * close inlined CSS or script. A caller inlining script must keep `<!--` and `<script` out of it: the HTML parser
 * reads those as escaped script states.
 */
export function pageHtml(parts: PageParts): string {
  const title = escapeHtml(parts.title ?? DEFAULT_TITLE);
  const source = sourceAttribute(parts.source);
  const main = `<main id="${PAGE_ROOT_ID}" ${source.attribute}="${source.url}"></main>`;
  return (
    [
      "<!doctype html>",
      '<html lang="en">',
      "<head>",
      '<meta charset="utf-8" />',
      '<meta name="viewport" content="width=device-width, initial-scale=1" />',
      `<title>${title}</title>`,
      ...stylePart(parts.css),
      "</head>",
      '<body class="viz">',
      main,
      scriptPart(parts.script),
      "</body>",
      "</html>",
    ].join("\n") + "\n"
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface EscapeEndTagOptions {
  text: string;
  tag: "style" | "script";
}

function escapeEndTag(options: EscapeEndTagOptions): string {
  const pattern = new RegExp(`</${options.tag}`, "gi");
  return options.text.replace(pattern, (match: string) => {
    const letters = match.slice(2);
    return `<\\/${letters}`;
  });
}

function hasOwnViz(source: PageSource): source is { viz: string } {
  return Object.hasOwn(source, "viz");
}

function sourceAttribute(source: PageSource): { attribute: string; url: string } {
  if (hasOwnViz(source)) {
    return { attribute: PAGE_SOURCE.viz, url: escapeHtml(source.viz) };
  }
  return { attribute: PAGE_SOURCE.watch, url: escapeHtml(source.watch) };
}

function hasOwnUrls(css: PageCss): css is { urls: ReadonlyArray<string> } {
  return Object.hasOwn(css, "urls");
}

function stylePart(css: PageCss): string[] {
  if (hasOwnUrls(css)) {
    return css.urls.map((url: string) => `<link rel="stylesheet" href="${escapeHtml(url)}" />`);
  }
  const text = escapeEndTag({ text: css.text, tag: "style" });
  return [`<style>${text}</style>`];
}

function hasOwnUrl(script: PageScript): script is { url: string } {
  return Object.hasOwn(script, "url");
}

function scriptPart(script: PageScript): string {
  if (hasOwnUrl(script)) {
    return `<script type="module" src="${escapeHtml(script.url)}"></script>`;
  }
  const text = escapeEndTag({ text: script.text, tag: "script" });
  return `<script type="module">${text}</script>`;
}
