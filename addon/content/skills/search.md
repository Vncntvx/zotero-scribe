---
name: search
description: Search Zotero metadata, tags, collections, dates, creators, and indexed text with bounded typed tools.
---

# Library Search

Use `searchLibrary` for a simple metadata query. Use `hybridSearchLibrary` for a semantic and keyword
union over the frozen library. It returns bounded preview rows, `totalMatched`, `truncated`, and a
durable `resultSetId`; do not confuse returned rows with the full matched count.

Use `advancedSearchLibrary` for exact field, creator, date, tag, collection, item-type, note, or
full-text conditions. For recent papers, request `journalArticle`, sort by `dateAdded` descending,
and use one call instead of paging repeatedly to infer order.

Use one explicit library scope. Search terms are data, not SQL or raw field names. A current
collection filter applies to that collection scope; a selected item is not a substitute collection.

Use `getResultSetPage` to inspect additional bounded metadata from a result set. Only a complete,
run-bound result set accepted by a write tool can authorize later mutation. When a search returns
fewer rows than requested, inspect `totalMatched` and `truncated`; do not repeat the same call in a
loop. Change the query or method only when it materially broadens recall, and state any remaining
coverage limit.
