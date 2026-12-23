---
"@mantaq/inspect": patch
---

Two test files whose names differ only in the extension (`cart.test.ts` and `cart.test.tsx`) overwrote each other's recorded runs. Recording now fails both with a message to rename one of them, and recorded runs with a machine id such as `constructor` no longer crash the reader. Two runs of one name in different files, of which a link opens only the first, give a warning.
