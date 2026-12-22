---
"@mantaq/inspect": patch
---

An arrow keeps the condition of an earlier `if` when its `else` goes on, when the handler runs off its end, and after a `throw`. A returned spread or computed key is marked as not resolved instead of shown as "stays put"; quoted keys, `as const`, `satisfies`, parentheses and nested ternaries around the state are read. A destructured event (`({ payload }) => ...`) shows the payload fields the handler reads.
