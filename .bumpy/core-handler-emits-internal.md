---
"@mantaq/core": patch
---

A transition handler may emit its machine's internal events, not only its outputs. The internal event is handled after the step, in the same send, so `change` fires once with the end state.
