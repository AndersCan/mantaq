---
"@mantaq/inspect": minor
---

Breaking: `@mantaq/inspect/vite` no longer exports `STYLESHEETS`, which was deprecated in 0.48.4. Import `PAGE_STYLESHEETS` from `@mantaq/viz` instead: the same list, read-only. Where a `string[]` is needed, write `[...PAGE_STYLESHEETS]`.
