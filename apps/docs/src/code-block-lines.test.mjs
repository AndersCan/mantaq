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

/**
 * @typedef {object} RenderedCodeOptions
 * @property {string} [code] The block's text; `SOURCE` when left out.
 * @property {string} [meta] What follows the language on the fence, such as `ins={2}`.
 */

/** @param {RenderedCodeOptions} options */
async function renderedCode(plugins, options = {}) {
  const block = { code: options.code ?? SOURCE, language: "sh", meta: options.meta ?? "" };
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

/**
 * @typedef {object} WithMarkOptions
 * @property {ReturnType<typeof select>} pre The rendered `pre` element.
 * @property {string} mark The `+` or `-` the llms.txt conversion puts in.
 */

/**
 * As the llms.txt conversion does: puts the mark in the first span that is not an indent.
 * @param {WithMarkOptions} options
 */
function withMark(options) {
  const { pre, mark } = options;
  const target = select("span:not(.indent)", select(".ec-line.ins, .ec-line.del", pre));
  const [first] = target.children;
  first.value = `${mark}${first.value}`;
  return toText(pre);
}

test.each([
  { name: "added", code: "a\n\nb", meta: "ins={2}", mark: "+", shown: "a\n+ \nb" },
  { name: "removed", code: "a\n\nb", meta: "del={2}", mark: "-", shown: "a\n- \nb" },
])("an empty line keeps its mark in llms.txt: $name", async ({ code, meta, mark, shown }) => {
  const pre = await renderedCode(ecConfig.plugins, { code, meta });
  expect(withMark({ pre, mark })).toBe(shown);
});
