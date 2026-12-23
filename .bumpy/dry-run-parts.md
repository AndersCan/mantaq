---
"@mantaq/inspect": patch
---

On a live page that runs effects, an arrow of a map child, region or returned machine is no longer judged from an old state after a timer moved that part or changed its context. The try-out now checks every part and, when one differs, leaves the arrow open.
