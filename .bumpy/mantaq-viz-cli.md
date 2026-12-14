---
"@mantaq/inspect": minor
---

`mantaq-viz <files...> > viz.json` writes the viz document of the machines the files export without Vite: the files load with plain `import()`, and the document is the same text `vite build` with `mantaqViz` writes to `viz.json`. It takes no flags.
