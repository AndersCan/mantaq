---
"@mantaq/inspect": patch
---

`recordRuns` no longer mixes up runs. A second test with the same name is recorded as `<name> #2`; before, the file always failed with `CI` set. `test.concurrent` tests are not recorded and warn, because their steps cannot be told apart; before, a failing one could be recorded under another test's name. A payload that holds itself is reported as not JSON instead of dropped without a word.
