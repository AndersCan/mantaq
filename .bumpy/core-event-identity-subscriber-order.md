---
"@mantaq/core": patch
---

Events passed to handlers, effects and transition hooks now pass `is()` when they carry a payload. When a change subscriber sends an event, the subscribers after it now get only the newest snapshot: before, they got the newest first and then the older one. A function subscribed twice stays subscribed when one of the two subscriptions ends. State or event names such as `constructor` or `toString` no longer collide with built-in object properties.
