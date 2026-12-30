---
"@mantaq/inspect": patch
---

[user]: Two source test files that record to the same run file now stop with an error naming both, also when they record through a shared helper, instead of one overwriting the other's runs. A compiled copy beside its source is compared only within one vitest run; a copy from an earlier run is not a clash.
