import { expect, test } from "vite-plus/test";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./viewer.css", import.meta.url), "utf8");
const bare = css.replace(/\/\*[^]*?\*\//g, "");
const blocks = bare.split("}").map((block) => block.trim());

function ruleIndex(selector: string): number {
  return blocks.findIndex((block) => block.startsWith(`${selector} {`));
}

/** Class, attribute and type selectors in a compound selector: a rough count of its specificity. */
function weight(selector: string): number {
  const classes = (selector.match(/\.[\w-]+/g) ?? []).length;
  const attributes = (selector.match(/\[[^\]]+\]/g) ?? []).length;
  const types = (selector.match(/(^|\s)[a-z]+/g) ?? []).length;
  return classes + attributes + types;
}

test("the back arrow dash rule comes after the dotted message rule and is at least as specific", () => {
  const dotted = ruleIndex(".viz .message path");
  const back = blocks.findIndex(
    (block) => block.includes('[data-back="true"]') && block.includes("path"),
  );
  expect(dotted).toBeGreaterThanOrEqual(0);
  expect(back).toBeGreaterThan(dotted);
  expect(blocks[back]).toMatch(/stroke-dasharray:\s*4 3/);
  const backSelector = blocks[back].split("{")[0].trim();
  expect(weight(backSelector)).toBeGreaterThanOrEqual(weight(".viz .message path"));
});
