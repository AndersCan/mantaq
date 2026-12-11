---
"@mantaq/test": minor
---

Breaking: `wasStateVisited` takes only `{ stateName }`, like `assertStateVisited`; the bare-string form is gone. Replace `wasStateVisited("payment")` with `wasStateVisited({ stateName: "payment" })`.
