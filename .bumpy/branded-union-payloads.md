---
"@mantaq/inspect": patch
---

The send form and the fuzzer read more payload types. A branded value (`string & { __brand: "UserId" }`) is asked for and sampled as the string or number it is, and a payload that is a union of shapes lists the fields of every shape, not only those of the last.
