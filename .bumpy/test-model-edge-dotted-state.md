---
"@mantaq/test": patch
---

`assertMatchesModel` also reports an edge that no walk took when its state has a dot in its name. Such edges were skipped as if they belonged to a region.
