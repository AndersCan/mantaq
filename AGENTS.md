# Caveman Mode

Terse. Drop articles, filler, pleasantries, hedging. Fragments ok. Short synonyms (big not extensive). Technical terms exact. Code blocks unchanged. Error messages quoted exact.

Pattern: `[thing] [action] [reason]. [next step].`

Bad: "Sure! I'd be happy to help. The issue is likely caused by..."
Good: "Bug in auth middleware. Token expiry check uses `<` not `<=`. Fix:"

## Starting Work

Branch from `origin/main`, never local `main` (goes stale: deleted files, old APIs, dead branches).

```
git fetch origin
git checkout -b <branch> origin/main
```

Before touching anything:

- `git rev-parse main origin/main` differs → local main stale. Fix: `git reset --hard origin/main` or branch from `origin/main`.
- `git log main..origin/main --oneline` has output → local main behind.
- Merged PRs reach you only via `origin/main`. Fetch first.

Rules:

1. Branch off `origin/main`.
2. No edits on a base older than `origin/main`.
3. `origin/main` advances mid-task → rebase, or redo work on new base.
4. Stale local main: `git branch -m main main-stale`.

<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Running Scripts

Run TypeScript and JavaScript files with `vpx <file>`, for example `vpx ./scripts/seed.ts --dry-run`. It handles enums, decorators, JSX, and tsconfig `paths`, so do not add `tsx` or `ts-node` to run scripts. `vpx --watch <file>` reruns the file when a file it uses changes, in place of `tsx watch`. `vp node <file>` runs plain Node.js.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use
`vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->

<!--SKILLS START-->

# Test Taxonomy

Split by filename. The split is **what survives a refactor**, not what it tests:

| Suffix               | Purpose                                                                                                                                                                                 | Stryker? | Refactor story                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------ |
| `*.test.ts`          | features, happy paths                                                                                                                                                                   | no       | stable, hand-edited            |
| `*.error.test.ts`    | failure paths: `Left`, warnings, budget, abort, unregistered                                                                                                                            | no       | stable, hand-edited            |
| `*.property.test.ts` | PBT invariants vs reference model                                                                                                                                                       | **yes**  | regenerable, broad not precise |
| `*.mutation.test.ts` | directed tests for stubborn surviving mutants                                                                                                                                           | **yes**  | throw away, recreate           |
| `*.e2e.test.ts`      | tests that write real files, spawn processes, build sites or start a browser, always in their own temp dir. Every other test does no file or process I/O and gets fakes through options | no       | stable, hand-edited            |

Property tests = quantitative engine. fast-check uses pinned seed (`MANTAQ_SEED` env overrides; default in `@mantaq/pbt`), so runs replay identically. Shared generators + `runProperty` live in `@mantaq/pbt` (`anyName`, `anyDuration`, `anyActorSnapshot`, ...).

## Refactor workflow

1. Refactor impl. `vp test` = feature + error + property (fast qualitative gate).
2. `stryker run` = property + mutation tests only (config `testFiles`).
3. Score below break → delete `*.mutation.test.ts`, re-run, tighten generators or add one directed test per surviving mutant.
4. Never edit feature/error tests to kill mutants.

## Thresholds

Stryker break: core 89.5 (root `stryker.config.json`, virtual-clock excluded), sugar 90 (`packages/sugar/stryker.config.json`). Low 92, high 95 both.

<!--TEST TAXONOMY END-->

<!--VISION ENFORCEMENT START-->

# North Star Enforcement

`vision.md`: _"If it typechecks, it runs correct"_, _"If it runs, it runs deterministic"_, _"Forcing the compiler quiet = wrong path."_

Machine checks, not taste. Harness is the oracle. Four gates:

1. **No type escapes in `packages/core/src`**: `as any`, `as unknown as`, `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck` fail `vp run guard`. `typescript/no-explicit-any` = error repo-wide. No `throw` in library src (`mantaq/no-throw`: core/sugar/traversal/test). Errors = values (Either).
2. **Export budget**: `packages/core/src/index.ts` capped (`scripts/vision-guard.mjs`). No public `Internal*` except allowlist (`InternalEvent` = public event contract).
3. **Impl size ceiling**: `packages/core/src` capped per file and total. Growth fails → "reduce complexity" has gradient.
4. **Determinism**: no `Date.now`, `Math.random`, `performance.now` in core runtime. Only `real-clock.ts` reads wall clock. Same inputs → same trace.

Type-level tests: `packages/core/src/typecheck.test.ts` (`expectTypeOf` + `@ts-expect-error`). Wrong usage fails `vp check`. Runtime tests and type oracle = same file.

## Review Checklist

- [ ] `vp check`: format, lint, types, incl. type-level assertions.
- [ ] `vp run guard`: north star gates (part of `vp run ready`).
- [ ] Never silence compiler. Needs `as any` / `as unknown as` / `@ts-*` → design wrong. Refactor.
- [ ] `@mantaq/core` stays small. New exports and impl lines cost budget; measure first.
- [ ] `vp run mutation:core` + `vp run mutation:sugar`: score ≥ break (89.5 core, 90 sugar).

<!--VISION ENFORCEMENT END-->

## Versioning

Never a `major` bump file: a breaking change is `minor` (0.5 → 0.6). `vp run bump:check` fails on `major`. Packages stay on 0.x, except `@mantaq/sugar` and `@mantaq/test`: they reached 2.x by mistake and stay on 2.x (breaking = 2.0 → 2.1), never back to 0.x.

A PR that changes a published package (a non-`private` one) adds a bump file, or CI's `bumpy ci check` fails with "No bump files found in this PR". `vp run ready` does not catch it. A PR that changes one but releases nothing adds an empty one: `vp exec bumpy add --empty --name <name>`. A PR that touches no file under a published package's directory adds none: docs outside a package (`apps/docs`, a root doc), AGENTS.md, CI, or a private package. `bumpy ci check` passes it ("No managed packages have changed — no bump files needed.", exit 0). The exception is a `catalog:` version bumped in `pnpm-workspace.yaml`. It adds a bump file only when a published package uses that catalog entry: bumpy treats the changed entry as a change to each such package (for example `@mantaq/pbt` with `fast-check`), or CI fails with "No bump files found in this PR". A catalog entry used only by private packages adds none: `bumpy ci check` passes it (for example `@astrojs/sitemap`, used only by the private `apps/docs`). A published package's `README.md` is under its directory, so a docs-only PR that edits it adds a bump file (an empty one if no release is wanted), or CI fails. A PR whose only change to a published package is a direct `devDependencies` entry in its `package.json` (a literal version or a range such as `^26.3.0`) adds none only if the build does not bundle that dependency: bumpy ignores such entries, so `bumpy ci check` passes it. A bundled devDependency (imported by the source and inlined into `dist`) changes the published code, so it adds a bump file. A `devDependencies` entry written as `catalog:` is not covered by that: the catalog exception above applies. Adding one while the catalog version stays the same adds no bump file (`bumpy ci check` exits 0). Changing that version in `pnpm-workspace.yaml` does add one, when a published package uses the entry.

## Known surprises

- If astro detects an agent (for example, `CLAUDECODE` is set), `astro dev` in `apps/docs` starts in the background and prints its pid. Stop it with `pnpm exec astro dev stop` in `apps/docs`. To keep it in the foreground, run `env -u CLAUDECODE pnpm exec astro dev`.
- happy-dom's `getComputedStyle` does not expand the `overflow` shorthand: after `style.overflow = "auto"`, `overflowX` and `overflowY` are empty. Set `overflowX` and `overflowY` in a happy-dom test.
- `mountViewer` adds a `resize` listener to the window and has no unmount. A test that mounts many viewers in one happy-dom window runs the worker out of memory. Mount each one in its own `Window` and close it with `await window.happyDOM.close()`, as `packages/inspect/src/affordance/sweep.ts` does.
- A property test that mounts the viewer for each case passes `endOnFailure: true` in its `fc.assert` options, as `packages/viz/src/viewer/mount/diagram-marks.property.test.ts` does. Without it, fast-check shrinks a failure and runs the worker out of memory. In a package that depends on `@mantaq/pbt`, `runProperty` sets it for you.

## Docs and viz UI blocks

New docs/viz UI blocks go on `apps/docs/src/pages/design.astro` first; mark `Approved` only when the maintainer says so on the PR.

When a click on a viewer element does nothing visible, the element must look plain: no pointer cursor, no tab stop, no `role=button`. A click does something visible when an arrow sends its event and the walk moves, when a control opens another machine or page, or when a panel that exists opens. The open tab keeps its tab stop, like any tab. The other current choices (the current crumb, a selected state whose Details show, the `?` of the arrow that Details show, and the followed child) are plain with `aria-current`: no pointer, no hover, no tab stop. Set the look with `affordance` / `onButtonPress` in `packages/viz/src/viewer/dom.ts`. The current choice uses `affordance(element, "current")`. The affordance tests check this on a fresh viewer. `packages/inspect/src/affordance/corpus.test.ts` clicks every element that looks clickable in the example and fixture viewers, at each walk prefix, focus and layout. `scripts/docs-live-check.mjs` clicks every one in the built docs viewers. After a click that changes the view, the corpus sweep clicks the same element again, and clicks each element that the click showed.

### Docs page format

Every page under `apps/docs` has `author: ai` (default) or `author: human` in its frontmatter.

- **`ai` pages** are What (one or two sentences), Why (a short paragraph on the problem it solves), How (diagram or code first, then short captions). Checklist before you finish:
  - What, Why and How present, in that order.
  - How starts with a diagram or code.
  - Every item the diagram shows is named in the text.
  - Every documented command was run.
  - No filler words.
- **`human` pages**: mechanical changes only (renames, code refactors, broken links, formatting). Never rewrite their text.

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`AndersCan/mantaq`) via `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` + `docs/adr/`. See `docs/agents/domain.md`.
