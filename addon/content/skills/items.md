---
name: items
description: Read Zotero item metadata and relationships, update validated fields, format short titles, and trash items safely.
---

# Items

Use `getResearchContext` for item metadata and relationships. Request only the fields needed for the
answer. Preserve parent/attachment identity and never substitute a positional index for an item ID.

Use `setItemFields` when the same validated fields apply to explicit or result-set targets. Use
`setItemFieldsBatch` when each frozen item has its own values or when applying an abstract
translation draft. Do not overwrite a non-empty field unless the user requested that replacement.

Use `translateItemAbstracts` to create a local translation draft, then pass only its `draftId` to
`setItemFieldsBatch`. Items without usable abstracts are skipped and must be reported.

Use `formatItemShortTitles` for the deterministic creator-surname plus year format. Use `trashItems`
for reversible removal. Permanent deletion and arbitrary item-type mutation are unavailable.

Creator order, creator role, title, year, DOI, and attachment metadata are distinct fields. When
metadata is missing or malformed, report the affected items instead of fabricating replacements.
