---
"@mantaq/inspect": patch
"@mantaq/viz": patch
---

When a machine file fails to load, the live page shows which file failed and the compiler's message with its line, instead of only "HTTP 500". The page also redraws when a non-script file a machine imports (`prices.json`) changes, answers with the error instead of hanging when a project plugin throws while it builds the page, and never lets an older load that ends late replace a newer one.
