// A .mjs file, as `ec.config.mjs` is: Starlight's types for it do not check under this tsconfig.
import { expect, test } from "vite-plus/test";
import { select, selectAll, toText } from "@astrojs/starlight/expressive-code/hast";
import ecConfig from "../ec.config.mjs";
import { ExpressiveCode } from "@astrojs/starlight/expressive-code";

const SOURCE = "npm create vite@latest my-app\n\ncd my-app\nnpm install";
/** An empty line is drawn by a space. */
const DRAWN = "npm create vite@latest my-app\n \ncd my-app\nnpm install";

/** Every text node, as `textContent` or a tag stripper reads it. */
function textContent(node) {
  if (node.type === "text") return node.value;
  let text = "";
  for (const child of node.children) text += textContent(child);
  return text;
}

async function renderedCode(plugins) {
  const block = { code: SOURCE, language: "sh" };
  const { renderedGroupAst } = await new ExpressiveCode({ plugins }).render(block);
  return select("pre", renderedGroupAst);
}

test("the text of a code block keeps its line breaks", async () => {
  expect(textContent(await renderedCode(ecConfig.plugins))).toBe(DRAWN);
  expect(textContent(await renderedCode([]))).toContain("my-appnpm install");
});

test("the llms.txt conversion, which breaks lines at each div, keeps one empty line as one", async () => {
  expect(toText(await renderedCode(ecConfig.plugins))).toBe(DRAWN);
  expect(toText(await renderedCode([]))).toBe(
    "npm create vite@latest my-app\n\n\ncd my-app\nnpm install",
  );
});

test("a line break is not drawn: the page's CSS reset overrides `hidden` alone", async () => {
  const breaks = selectAll("span[hidden]", await renderedCode(ecConfig.plugins));
  // One per line, but none for the last line.
  expect(breaks.map((each) => each.properties.style)).toEqual([
    "display:none!important",
    "display:none!important",
    "display:none!important",
  ]);
});
