---
name: tags
description: Inspect and change item tags through atomic, previewed, undoable typed tools.
---

# Tags

Read existing tags with `getResearchContext`. Use `addTags` when the same tags apply to several
frozen items, and `addTagsBatch` when each item receives different tags.

Use `suggestTagsForItems` to create a validated local suggestion draft from titles, abstracts, and
existing metadata. Apply that exact draft with `applyTagSuggestionDraft`; do not reconstruct item-tag
pairs from rendered prose.

Use `removeTags` for explicit removals and `clearTags` only when the user asked to clear all tags on
the exact targets. When a goal both adds and removes tags, use `replaceTagsBatch` so one atomic
preview shows the complete final tag set. `preserveTagPrefixes` may protect literal prefixes such as
`#` during cleanup.

Preserve spelling and case unless normalization was requested. Report skipped or failed items. Tag
changes are reversible; library-wide SQL deletion and permanent tag erasure are unavailable.
