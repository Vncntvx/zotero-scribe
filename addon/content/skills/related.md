---
name: related
description: Read and update bidirectional Zotero Related item links with typed, approval-aware and undoable tools.
---

# Item Relations

Use registered typed tools for both reads and writes. Never infer that Related Items are empty from
the frozen prompt, prior conversation, or a missing field: a list/check request must perform a fresh
`getResearchContext` read with `related:true` for the frozen current item. The returned
`relatedItems` array is authoritative; an empty array proves that the item has no Related Items.

## List related items

```json
{
  "action": "tool",
  "tool_call": {
    "name": "getResearchContext",
    "input": {
      "itemIds": [101],
      "limit": 1,
      "abstract": false,
      "notes": false,
      "annotations": false,
      "tags": false,
      "collections": false,
      "related": true,
      "attachments": false
    }
  }
}
```

Report only the returned Related Items. If `relatedItems` is empty, say so directly and finish.
Do not substitute `searchRelatedLiterature`, recommend similar papers, or create a relation unless
the user explicitly requested those separate operations.

## Add related pairs

First call `getAnchoredSelection` once to confirm the frozen selected item IDs, then pass explicit
pairs to `addRelatedItems`. Never pass parallel ID arrays whose pairing is ambiguous.

```json
{
  "action": "tool",
  "tool_call": {
    "name": "addRelatedItems",
    "input": { "entries": [{ "itemId": 101, "relatedItemId": 202 }] }
  }
}
```

## Remove related pairs

Confirm frozen selected item IDs with `getAnchoredSelection` before `removeRelatedItems` too.

```json
{
  "action": "tool",
  "tool_call": {
    "name": "removeRelatedItems",
    "input": { "entries": [{ "itemId": 101, "relatedItemId": 202 }] }
  }
}
```

Both tools always maintain both directions and save both Zotero Items. Existing or missing
relations are returned under `skipped`; invalid IDs are returned under `failed`. Do not call
Do not call raw item mutation methods or construct a separate Undo path.
