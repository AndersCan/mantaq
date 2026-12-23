import { mantaqViz } from "./vite.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "vite";
import type { Plugin, ViteDevServer } from "vite";
import { afterAll, describe, expect, test } from "vite-plus/test";

const ESC = String.fromCharCode(27);

function machineText(name: string, idle: string, first = ""): string {
  const imports = idle.includes("prices") ? `import prices from "./prices.json";\n` : "";
  return `import { Actor, event, machine, state } from "@mantaq/core";
${imports}const idleState = state(${idle})();
const busy = state("busy")().final();
const go = event("go")();
export const ${name} = machine("${name}", {
  create: ({ clock }) => {
    ${first}
    return { actor: Actor({
      inputs: [go],
      internal: [],
      states: [idleState, busy],
      initial: idleState,
      clock,
      context: {},
      setup: (m) => {
        m.state(idleState).on(go, { to: [busy], handler: () => ({ state: busy }) });
      },
    }) };
  },
});
`;
}

interface Served {
  dev: ViteDevServer;
  address: string;
  root: string;
}

const served: Served[] = [];

async function serve(files: Record<string, string>, plugins: Plugin[] = []): Promise<Served> {
  const root = mkdtempSync(join(import.meta.dirname, "..", "..", ".vite-error-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  const dev = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    server: { port: 0, host: "127.0.0.1", watch: { ignored: ["**/*"] } },
    plugins: [
      mantaqViz({
        machines: Object.keys(files).filter((name) => name.endsWith(".ts")),
        fuzz: false,
      }),
      ...plugins,
    ],
  });
  await dev.listen();
  const listening = dev.httpServer?.address();
  const port = typeof listening === "object" && listening !== null ? listening.port : 0;
  const result = { dev, address: `http://127.0.0.1:${port}`, root };
  served.push(result);
  return result;
}

function viz(address: string): Promise<Response> {
  return fetch(`${address}/__mantaq/viz.json`, { signal: AbortSignal.timeout(20_000) });
}

afterAll(async () => {
  for (const { dev, root } of served) {
    await dev.close();
    rmSync(root, { recursive: true, force: true });
  }
});

describe("mantaqViz failure bodies", () => {
  test("a machine file that throws on load is named in a plain-text 500", async () => {
    const { address } = await serve({
      "door.machine.ts": `throw new Error("boom");\n`,
    });
    const response = await viz(address);
    const body = await response.text();
    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(body.startsWith("door.machine.ts: ")).toBe(true);
    expect(body).toContain("boom");
    expect(body.includes(ESC)).toBe(false);
  });

  test("a machine whose create() throws is named with its id and the cause", async () => {
    const { address } = await serve({
      "boom.machine.ts": machineText("boom", '"idle"', 'if (clock) throw new Error("no db");'),
    });
    const response = await viz(address);
    expect(response.status).toBe(500);
    expect(await response.text()).toContain('boom.machine.ts: machine "boom": no db');
  });
});

describe("mantaqViz watched non-script imports", () => {
  test("a change to a JSON file the machine imports shows in the next viz.json", async () => {
    const { dev, address, root } = await serve({
      "prices.json": `{ "label": "alpha" }\n`,
      "shop.machine.ts": machineText("shop", "prices.label"),
    });
    const before = await (await viz(address)).text();
    expect(before).toContain('"alpha"');
    writeFileSync(join(root, "prices.json"), `{ "label": "beta" }\n`);
    dev.watcher.emit("all", "change", join(root, "prices.json"));
    const after = await (await viz(address)).text();
    expect(after).toContain('"beta"');
    expect(after).not.toContain('"alpha"');
  });

  test("a machine whose JSON import was broken loads again once the JSON is mended", async () => {
    const { dev, address, root } = await serve({
      "prices.json": `{ "label": \n`,
      "shop.machine.ts": machineText("shop", "prices.label"),
    });
    expect((await viz(address)).status).toBe(500);
    writeFileSync(join(root, "prices.json"), `{ "label": "alpha" }\n`);
    dev.watcher.emit("all", "change", join(root, "prices.json"));
    expect((await viz(address)).status).toBe(200);
  });
});

describe("mantaqViz page when a project plugin throws", () => {
  test.each(["", "preview"])("/__mantaq/%s answers 500 instead of hanging", async (path) => {
    const broken: Plugin = {
      name: "broken-html",
      transformIndexHtml: () => Promise.reject(new Error("plugin boom")),
    };
    const { address } = await serve({ "door.machine.ts": machineText("door", '"idle"') }, [broken]);
    const response = await fetch(`${address}/__mantaq/${path}`, {
      signal: AbortSignal.timeout(20_000),
    });
    expect(response.status).toBe(500);
  });
});
