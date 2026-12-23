---
"@mantaq/viz": patch
"@mantaq/inspect": patch
---

A viewer mounted on an element that showed another machine before keeps its own drawing when the window's width changes, and Escape on the flow board no longer reaches the machine that was open before it. The live page redraws in one element, so it no longer adds window and document listeners at every save.
