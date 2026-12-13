---
"@mantaq/viz": minor
"@mantaq/inspect": patch
---

`@mantaq/viz/page.js` is one browser file, every dependency inside it and no CSS, that any server can send: it draws a viz document (`data-viz`) or watches a running app's server-sent events (`data-watch`). `pageHtml({ source, script, css, title })` writes the page for it, with the script as a URL or inlined, and replaces `livePageHtml`. The page's root now names its document with `data-viz` instead of `data-src`.
