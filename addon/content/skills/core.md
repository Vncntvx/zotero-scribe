---
name: core
description: Zotero item identity, efficient multi-step execution, result-set reuse, and completion semantics for typed tools.
---

# Zotero Core Model

## Item identity

- Regular items contain bibliographic metadata.
- Attachments, notes, and annotations may be children of a regular item.
- Numeric item IDs are local identities; item keys are library-scoped strings.
- A list position is never an item ID. Use IDs returned by the environment or a registered tool.
- PDF attachment IDs and their parent regular-item IDs are different targets.

`getResearchContext` can resolve requested metadata, attachments, notes, annotations, collections,
tags, and Related Items. Request only the needed fields. For a PDF attachment, bibliographic fields
may be projected from its parent and identify that source explicitly.

## Efficient execution

Use one tool result completely before reading again. Independent reads may use one bounded parallel
action; writes and artifact tools run alone. A large search should pass its `resultSetId` to
`getResultSetPage` or an allowed write tool instead of copying every ID into the model context.

Do not split an atomic write into model-authored preview, confirmation, and mutation turns. The
registered write tool performs the exact preview and approval. When a multi-step plan is present,
complete every required action before synthesis.

## Honest outcomes

Differentiate an empty verified result from an unavailable provider, truncated result, invalid
target, and permission failure. Report per-item failures for partial batches. A readable explanation
of a missing capability is a valid final answer; repeated speculative calls are not progress.
