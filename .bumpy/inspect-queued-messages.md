---
"@mantaq/inspect": patch
---

A message sent to a machine during that machine's own step is judged when the machine gets to it, because `send()` now waits there. The Step tab names the state that took it, or the state it was lost in, and the board draws its line; rows follow the order in which messages are handled.
