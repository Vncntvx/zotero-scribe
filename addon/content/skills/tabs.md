---
name: tabs
description: Inspect Zotero tabs and open or close verified PDF Reader tabs with stable identities.
---

# Zotero Tabs

Use `listOpenTabs` to inspect stable tab IDs, selected state, item IDs, and unloaded state. Do not
infer a Reader target from a library or note tab.

Use `openPdf` for a PDF attachment. Use `closeReaderTab` for a verified Reader tab, defaulting to the
selected tab only when it is a Reader. Closing is a write because it changes UI state; the tool
verifies the effect and records an Undo that reopens the same item.

Arbitrary tab creation, layout changes, and direct private-tab manipulation are unavailable.
