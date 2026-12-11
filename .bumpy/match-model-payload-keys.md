---
"@mantaq/test": patch
---

`assertMatchesModel` rejects a `payloads` key that is not a model input, like it already does for `events`, instead of ignoring it.
