---
"@mantaq/viz": minor
---

`@mantaq/viz/watch` adds `sseConnect(url, { EventSource })`, a connection over server-sent events, and `mountWatch` takes a clock (`now`). A status line at the top of the watch says when the page waits for the app, lost it, reconnected, could not read a message, or sees a state its diagram lacks. A watch's Step tab offers Back and Now instead of Back and Reset, and its texts say what the page shows rather than what a click sends.
