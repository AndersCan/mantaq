import { describe, expect, test } from "vite-plus/test";
import { PAGE_ROOT_ID, PAGE_SOURCE, PAGE_STYLESHEETS, pageHtml } from "./html.ts";
import type { PageParts } from "./html.ts";

const HEAD = [
  "<!doctype html>",
  '<html lang="en">',
  "<head>",
  '<meta charset="utf-8" />',
  '<meta name="viewport" content="width=device-width, initial-scale=1" />',
];

interface PageOptions {
  styles: string[];
  main: string;
  script: string;
}

interface MainOptions {
  url: string;
}

/** The whole page the contract writes, with a final newline; `styles` are the style parts in order. */
function page(title: string, options: PageOptions): string {
  return (
    [
      ...HEAD,
      `<title>${title}</title>`,
      ...options.styles,
      "</head>",
      '<body class="viz">',
      options.main,
      options.script,
      "</body>",
      "</html>",
    ].join("\n") + "\n"
  );
}

/** The page's root element, with the source attribute named by `attr`. */
function main(attr: string, options: MainOptions): string {
  return `<main id="${PAGE_ROOT_ID}" ${attr}="${options.url}"></main>`;
}

const EXTERNAL_JS = '<script type="module" src="/p.js"></script>';

describe("pageHtml", () => {
  test("joins the parts in order with newlines, with one final newline", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/page.js" },
      css: { urls: PAGE_STYLESHEETS },
      title: "T",
    };
    expect(pageHtml(parts)).toBe(
      page("T", {
        styles: [
          '<link rel="stylesheet" href="@mantaq/viz/viewer.css" />',
          '<link rel="stylesheet" href="@mantaq/viz/page.css" />',
        ],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: '<script type="module" src="/page.js"></script>',
      }),
    );
  });

  test("defaults the title to mantaq viz when the title is undefined, and writes no style part for an empty url list", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { urls: [] },
    };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: [],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: EXTERNAL_JS,
      }),
    );
  });

  test("keeps an empty title empty", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { urls: [] },
      title: "",
    };
    expect(pageHtml(parts)).toBe(
      page("", {
        styles: [],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: EXTERNAL_JS,
      }),
    );
  });

  test("escapes the title's ampersand, angle brackets and double quote, and leaves single quotes", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { urls: [] },
      title: `A & B <i>"x"</i> 'q'`,
    };
    expect(pageHtml(parts)).toBe(
      page("A &amp; B &lt;i&gt;&quot;x&quot;&lt;/i&gt; 'q'", {
        styles: [],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: EXTERNAL_JS,
      }),
    );
  });

  test("escapes ampersands before the other entities, so an entity in the title is not escaped twice", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { urls: [] },
      title: "&lt;<&",
    };
    expect(pageHtml(parts)).toBe(
      page("&amp;lt;&lt;&amp;", {
        styles: [],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: EXTERNAL_JS,
      }),
    );
  });

  test("writes a watch source as data-watch and escapes its URL", () => {
    const parts: PageParts = {
      source: { watch: `/ev?a=1&b="2"<` },
      script: { url: "/p.js" },
      css: { urls: [] },
    };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: [],
        main: main(PAGE_SOURCE.watch, { url: "/ev?a=1&amp;b=&quot;2&quot;&lt;" }),
        script: EXTERNAL_JS,
      }),
    );
  });

  test("escapes the viz URL, and leaves its single quote", () => {
    const parts: PageParts = {
      source: { viz: `/a'b&c<d>e"f` },
      script: { url: "/p.js" },
      css: { urls: [] },
    };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: [],
        main: main(PAGE_SOURCE.viz, { url: "/a'b&amp;c&lt;d&gt;e&quot;f" }),
        script: EXTERNAL_JS,
      }),
    );
  });

  test("escapes each stylesheet URL and writes the links in order", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { urls: ["/x.css?a=1&b=2", "/y<z>.css"] },
    };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: [
          '<link rel="stylesheet" href="/x.css?a=1&amp;b=2" />',
          '<link rel="stylesheet" href="/y&lt;z&gt;.css" />',
        ],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: EXTERNAL_JS,
      }),
    );
  });

  test("escapes the script URL", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: `/p.js?v="1"&x=<2>` },
      css: { urls: [] },
    };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: [],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: '<script type="module" src="/p.js?v=&quot;1&quot;&amp;x=&lt;2&gt;"></script>',
      }),
    );
  });

  test("inlines css text in one style element", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { text: "body{color:red}" },
    };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: ["<style>body{color:red}</style>"],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: EXTERNAL_JS,
      }),
    );
  });

  test("writes an empty inline css text as an empty style element", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { text: "" },
    };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: ["<style></style>"],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: EXTERNAL_JS,
      }),
    );
  });

  test("escapes </style in any letter case in inlined css, and keeps its letters as written", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { text: "a</style>b</STYLE c</StYlE d" },
    };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: ["<style>a<\\/style>b<\\/STYLE c<\\/StYlE d</style>"],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: EXTERNAL_JS,
      }),
    );
  });

  test("leaves </script and other text unchanged in inlined css", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { text: "a</script>b < c & d" },
    };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: ["<style>a</script>b < c & d</style>"],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: EXTERNAL_JS,
      }),
    );
  });

  test("inlines script text as a module script", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { text: "const a = 1;" },
      css: { urls: [] },
    };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: [],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: '<script type="module">const a = 1;</script>',
      }),
    );
  });

  test("writes an empty inline script text as an empty module script", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { text: "" },
      css: { urls: [] },
    };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: [],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: '<script type="module"></script>',
      }),
    );
  });

  test("escapes </script in any letter case in inlined script text, and keeps its letters as written", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { text: "a</script>b</SCRIPT c</ScRiPt d" },
      css: { urls: [] },
    };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: [],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: '<script type="module">a<\\/script>b<\\/SCRIPT c<\\/ScRiPt d</script>',
      }),
    );
  });

  test("leaves </style, quotes, ampersands and comparison signs unchanged in inlined script text", () => {
    const text = `if (a < b && "x" > 'y') s = "</style>";`;
    const parts: PageParts = { source: { viz: "/a.json" }, script: { text }, css: { urls: [] } };
    expect(pageHtml(parts)).toBe(
      page("mantaq viz", {
        styles: [],
        main: main(PAGE_SOURCE.viz, { url: "/a.json" }),
        script: `<script type="module">${text}</script>`,
      }),
    );
  });
});
