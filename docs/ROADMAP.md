# Roadmap

Last checked: 23 December 2026. Sizes: S is small, M is medium.

## Status

**Growing**, but only in reading and reviewing machines. Core is nearly done.

The main promise, that a diagram can be read without the code, is not met yet. In a click-through trial on 20 December, two of four boards were fully understood. That score was a self-assessment, not checked against the code.

## Vision

A person stays in charge of logic that agents write as small, typed, predictable machines. A stranger reads their diagrams correctly. A pull request shows what changed in the behaviour. Core stays tiny and gets finished.

Already done: mantaq state in any UI and any site. `@mantaq/lit` and the Astro component in `@mantaq/inspect` are published and get fixes only.

The principles behind this are in [vision.md](../vision.md).

## Now

1. **The first machine you copy shows up as a diagram** (S). The README example is a bare actor, which the tools do not draw. The install page also has a command block that runs two lines together ([#1181](https://github.com/AndersCan/mantaq/issues/1181)), and the skill install should run clean or be explained.
   - Done when: CI finds the README machine in `viz.json`, the install block copies as separate lines, and the skill install runs clean or the page explains its output.
2. **ekrooh and justus run the current mantaq** (M). These two apps use mantaq. We publish mantaq, [ekrooh](https://github.com/AndersCan/ekrooh) upgrades, then [justus](https://github.com/AndersCan/justus) takes both at once. This comes before new features. If no new release goes out, both move to 0.12.0.
   - Done when: both install the version `npm view @mantaq/core version` prints, with CI green.
3. **A stranger reads any diagram correctly** (M). Labels visibly belong to their arrows. An arrow that does nothing says why without opening its `?`. Boards open whole. No other viewer work comes first.
   - Done when: two fresh readers in a row, without the code, say where each arrow goes and when on team inbox, checkout, retry and one justus machine, matching the code. The viewer source stays within today's 13,798 lines (`.ts` and `.css` in `packages/viz/src/viewer`), counted at review.

## Next

4. **A pull request shows what changed in the behaviour** (M). One command compares two `viz.json` files and prints, for the pull request, the states and arrows added, removed or changed. Text only, no viewer code. It follows item 3.
   - What exists: `mantaq-viz` writes `viz.json`, and the agent skill reports which recorded walks a change broke. Nothing compares two versions today. The viewer once marked such changes; [#653](https://github.com/AndersCan/mantaq/pull/653) removed that.
   - Done when: an unchanged machine prints nothing, and on five merged justus changes the text lists exactly the states and arrows the code changed.
5. **One real justus feature is designed as two diagrams** (S). The feature is "New album, same people": mantaq draws two designs, the maintainer picks one, then justus builds it. This is how we test designing with mantaq on real work. The open [justus #1533](https://github.com/AndersCan/justus/pull/1533) may be one of the two.
   - Done when: the maintainer has picked one, and the shipped justus machine is that design.

## Later

6. **Core and sugar are finished, fixes only** (S). Core 1.0 is the finish line.
   - Done when: justus and ekrooh share one core version, core has gone three months without a breaking change (16 March 2027 at the earliest), and 1.0 is on npm.

## Not doing

- Searching for breaking event orders across phones: dropped.
- Diagram editor or AI chat: each would be a second way to define machines.
- Hosted service, bot or playground: too much upkeep.
- React, Vue or Svelte packages: nobody has asked.
- History states and declarative guards: refused, see [vision.md](../vision.md).
- Replaying failures from live phones: no real case yet.
