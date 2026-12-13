import { describe, expect, test } from "vite-plus/test";
import { pageHtml } from "./html.ts";
import type { PageParts } from "./html.ts";

interface Frame {
  title: string;
  styles: string[];
  main: string;
  script: string;
}

function frame(options: Frame): string {
  return (
    [
      "<!doctype html>",
      '<html lang="en">',
      "<head>",
      '<meta charset="utf-8" />',
      '<meta name="viewport" content="width=device-width, initial-scale=1" />',
      `<title>${options.title}</title>`,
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

describe("pageHtml defaults and edges", () => {
  test("writes a whole page for a viz source, a URL script and no styles", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { urls: [] },
    };
    expect(pageHtml(parts)).toBe(
      frame({
        title: "mantaq viz",
        styles: [],
        main: '<main id="app" data-viz="/a.json"></main>',
        script: '<script type="module" src="/p.js"></script>',
      }),
    );
  });

  test("writes a plain title and a watch source's plain URL unchanged", () => {
    const parts: PageParts = {
      source: { watch: "/events/main" },
      script: { url: "/p.js" },
      css: { urls: [] },
      title: "Plain title 1",
    };
    expect(pageHtml(parts)).toBe(
      frame({
        title: "Plain title 1",
        styles: [],
        main: '<main id="app" data-watch="/events/main"></main>',
        script: '<script type="module" src="/p.js"></script>',
      }),
    );
  });

  test("writes every style link in the order given", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { urls: ["/one.css", "/two.css", "/three.css"] },
    };
    expect(pageHtml(parts)).toBe(
      frame({
        title: "mantaq viz",
        styles: [
          '<link rel="stylesheet" href="/one.css" />',
          '<link rel="stylesheet" href="/two.css" />',
          '<link rel="stylesheet" href="/three.css" />',
        ],
        main: '<main id="app" data-viz="/a.json"></main>',
        script: '<script type="module" src="/p.js"></script>',
      }),
    );
  });

  test("inlines css with quotes, ampersands and comparison signs unchanged", () => {
    const text = `a[title="x"]::before{content:"&<>"}`;
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { text },
    };
    expect(pageHtml(parts)).toBe(
      frame({
        title: "mantaq viz",
        styles: [`<style>${text}</style>`],
        main: '<main id="app" data-viz="/a.json"></main>',
        script: '<script type="module" src="/p.js"></script>',
      }),
    );
  });

  test("escapes every </style occurrence in inlined css, not only the first", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { text: "</style></style>" },
    };
    expect(pageHtml(parts)).toBe(
      frame({
        title: "mantaq viz",
        styles: ["<style><\\/style><\\/style></style>"],
        main: '<main id="app" data-viz="/a.json"></main>',
        script: '<script type="module" src="/p.js"></script>',
      }),
    );
  });

  test("escapes every </script occurrence in inlined script, not only the first", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { text: "x</script></script>y" },
      css: { urls: [] },
    };
    expect(pageHtml(parts)).toBe(
      frame({
        title: "mantaq viz",
        styles: [],
        main: '<main id="app" data-viz="/a.json"></main>',
        script: '<script type="module">x<\\/script><\\/script>y</script>',
      }),
    );
  });

  test("leaves a partial closing tag of another name unchanged in inlined script", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { text: "</scr" },
      css: { urls: [] },
    };
    expect(pageHtml(parts)).toBe(
      frame({
        title: "mantaq viz",
        styles: [],
        main: '<main id="app" data-viz="/a.json"></main>',
        script: '<script type="module"></scr</script>',
      }),
    );
  });

  test("escapes the ampersand in a watch source URL once", () => {
    const parts: PageParts = {
      source: { watch: "/x?a=1&b=2" },
      script: { url: "/p.js" },
      css: { urls: [] },
    };
    expect(pageHtml(parts)).toBe(
      frame({
        title: "mantaq viz",
        styles: [],
        main: '<main id="app" data-watch="/x?a=1&amp;b=2"></main>',
        script: '<script type="module" src="/p.js"></script>',
      }),
    );
  });

  test("escapes a stylesheet URL's double quote", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { url: "/p.js" },
      css: { urls: [`/q"x.css`] },
    };
    expect(pageHtml(parts)).toBe(
      frame({
        title: "mantaq viz",
        styles: ['<link rel="stylesheet" href="/q&quot;x.css" />'],
        main: '<main id="app" data-viz="/a.json"></main>',
        script: '<script type="module" src="/p.js"></script>',
      }),
    );
  });

  test("escapes a greater-than sign in the title and an ampersand in the viz URL once", () => {
    const parts: PageParts = {
      source: { viz: "/a?b=1&c=2" },
      script: { url: "/p.js" },
      css: { urls: [] },
      title: "x>y",
    };
    expect(pageHtml(parts)).toBe(
      frame({
        title: "x&gt;y",
        styles: [],
        main: '<main id="app" data-viz="/a?b=1&amp;c=2"></main>',
        script: '<script type="module" src="/p.js"></script>',
      }),
    );
  });

  test("escapes an upper-case closing script tag in inlined script", () => {
    const parts: PageParts = {
      source: { viz: "/a.json" },
      script: { text: "</SCRIPT>" },
      css: { urls: [] },
    };
    expect(pageHtml(parts)).toBe(
      frame({
        title: "mantaq viz",
        styles: [],
        main: '<main id="app" data-viz="/a.json"></main>',
        script: '<script type="module"><\\/SCRIPT></script>',
      }),
    );
  });
});
