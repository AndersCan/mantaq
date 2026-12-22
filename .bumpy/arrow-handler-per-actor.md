---
"@mantaq/inspect": patch
---

When two actors of one file both handle an event in a state of the same name, each arrow shows the handler of its own actor; before, both showed the last one in the file. When the source does not tell which actor an arrow belongs to, it is marked as not analyzed with the reason. Handlers of a state whose name holds a dot, and handlers added through a `const` (`const idle = m.state(s); idle.on(...)`), are found.
