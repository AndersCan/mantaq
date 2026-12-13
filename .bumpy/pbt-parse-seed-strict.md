---
"@mantaq/pbt": patch
---

parseSeed rejects seeds outside the safe integer range and non-decimal or padded numeric strings; they now return an invalid-seed error.
