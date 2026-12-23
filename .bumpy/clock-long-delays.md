---
"@mantaq/core": patch
---

On the real clock, a timeout or interval longer than 24.8 days now waits its full time; it fired at once, because platform timers cannot hold a longer delay. `VirtualClock.advance()` called inside a timer callback no longer moves time backwards. A `VirtualClock` no longer keeps disposed actors in memory.
