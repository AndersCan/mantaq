<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/docs/src/assets/logo-dark.svg">
  <img alt="Mantaq" src="apps/docs/src/assets/logo-light.svg" height="80">
</picture>

[![CI](https://github.com/AndersCan/mantaq/actions/workflows/ci.yml/badge.svg)](https://github.com/AndersCan/mantaq/actions/workflows/ci.yml)
[![Docs](https://img.shields.io/badge/docs-github%20pages-blue)](https://anderscan.github.io/mantaq/)
[![npm version](https://img.shields.io/npm/v/@mantaq/core?logo=npm&logoColor=white)](https://www.npmjs.com/package/@mantaq/core)
[![npm downloads](https://img.shields.io/npm/dm/@mantaq/core?logo=npm&logoColor=white)](https://www.npmjs.com/package/@mantaq/core)
[![npm provenance](https://img.shields.io/badge/SLSA%20provenance-verified-brightgreen?logo=github)](https://www.npmjs.com/package/@mantaq/core)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node >=22.18](https://img.shields.io/badge/node-%3E%3D22.18-blue?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![skills.sh](https://skills.sh/b/AndersCan/mantaq)](https://skills.sh/AndersCan/mantaq)

A TypeScript state machine library built around actors, events, and hierarchical states.

**Docs**: [anderscan.github.io/mantaq](https://anderscan.github.io/mantaq/)

**Roadmap**: [docs/ROADMAP.md](docs/ROADMAP.md)

[![The checkout machine in the mantaq viewer](docs/assets/checkout-diagram.png)](https://anderscan.github.io/mantaq/)

A built-in fuzzer sends random event sequences to every machine and reports states nothing reaches, handlers that throw, and events an effect sends that no state handles.

**[Start with your coding agent ->](https://anderscan.github.io/mantaq/getting-started/with-an-agent/)**

</div>

## Packages

- **core**. State machine runtime with actor model, event system, state hierarchy, effects, and virtual clock for testing.
- **sugar**. Convenience helpers: batch state/event creation, matching, effect utilities, dynamic children.
- **traversal**. Graph build, coverage instrumentation, and history for testing state machines.
- **test**. Test harness and coverage assertions for actor behavior.
- **inspect**. Vite plugin and Astro integration: draws every exported machine, fuzzes it, live page at `/__mantaq/`.
- **viz**. Browser viewer for the viz document `inspect` produces. Walk the graph step by step.
- **lit**. `watch(actor, select)` binds an actor into a lit-html template.
- **pbt**. Seeded property-based testing helpers (generators, `runProperty`).
- **utils**. Shared internal utilities.
- **examples**. Real working examples (checkout, auth, saga, event sourcing, undo/redo, and more).

## Getting Started

```bash
npm install @mantaq/core @mantaq/sugar
```

The first machine needs only `@mantaq/core`; `@mantaq/sugar` adds timers and promise effects (`withTimeout`, `withPromise`).

From the repo (development):

```bash
vp install
vp run ready
```

## Usage

The docs tell one story: a multi-step checkout form. Same machine here.

```ts
import { Actor, state, event } from "@mantaq/core";

const basicInfo = state("basicInfo")();
const payment = state("payment")();
const success = state("success")().final();

const submitBasicInfo = event("submitBasicInfo")();
const submitPayment = event("submitPayment")();

const checkout = Actor({
  inputs: [submitBasicInfo, submitPayment],
  states: [basicInfo, payment, success],
  initial: basicInfo,
  setup: (m) => {
    m.state(basicInfo).on(submitBasicInfo, {
      to: [payment],
      handler: () => ({ state: payment }),
    });
    m.state(payment).on(submitPayment, { to: [success], handler: () => ({ state: success }) });
  },
});

checkout.send(submitBasicInfo.create());
checkout.state.name; // "payment"
```

See it drawn: add `@mantaq/inspect` to your Vite config ([how](packages/core/README.md#see-your-machine)).

## Docs

The documentation site (`apps/docs`) builds **one running example** from start to
finish: the checkout form. Each page expands the machine from the previous
page. Entity IDs are fixed: the same states and events everywhere.

- Canonical example: `packages/examples/checkout.test.ts`
- `vp run docs:check`. Verifies docs use only canonical IDs, imports match real
  package exports, the canonical example typechecks, and every `ts` block in
  `README.md` and `packages/*/README.md` typechecks (opt out a partial snippet
  with `<!-- docs-check: skip -->` on the line before its fence; keep it rare).
- `docs/canonical-example.mdx`. Entity-ID registry the docs check reads.

## Skills

Agent skills for **end users** building with `@mantaq/core`. Writing, testing, and reviewing actor-model code. These are **not** for developing the library itself.

```bash
npx skills add AndersCan/mantaq -y
```

The `mantaq` skill covers philosophy, building blocks, and transition rules, with sibling files for patterns, testing, sugar helpers, and review conventions. See [Start with your coding agent](https://anderscan.github.io/mantaq/getting-started/with-an-agent/).

## Development

```bash
vp run dev        # start dev server
vp run -r test    # run all tests
vp run -r build   # build all packages
```

## Releasing

Versioning is manual; publishing runs in CI via npm trusted publishing (OIDC)
with SLSA provenance (`.github/workflows/release.yml`).

1. Accumulate bump files in `.bumpy/` as changes land.
2. When ready: `bumpy version`. Bumps versions, writes changelogs,
   consumes bump files.
3. Commit the version changes, push, open a PR, merge to `main`.
   A version PR consumes every pending bump file, so the CI
   `bumpy ci check` step fails with "No bump files found in this PR".
   Expected. Add an empty bump to satisfy it:
   `vp exec bumpy add --empty --name "version-packages-v0-3-0"` (use the
   new version number).
4. The publish job builds every package and publishes the versioned ones.
   Publishing uses npm trusted publishing (OIDC). No token secrets.

## Project Structure

```
mantaq/
├── packages/
│   ├── core/        # State machine runtime
│   ├── sugar/       # Convenience helpers
│   ├── traversal/   # Graph + coverage testing tools
│   ├── testkit/     # Test harness (@mantaq/test)
│   ├── inspect/     # Vite/Astro diagram + fuzzer
│   ├── viz/         # Diagram viewer
│   ├── lit/         # lit-html binding
│   ├── pbt/         # Seeded property-based testing helpers
│   ├── utils/       # Shared utilities
│   └── examples/    # Usage examples
├── apps/
│   └── docs/        # Documentation site
└── vite.config.ts   # Monorepo config
```
