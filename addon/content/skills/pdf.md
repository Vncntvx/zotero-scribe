---
name: pdf
description: Read frozen PDF structure, search text, extract bounded pages, and analyze exact visual pages with citations.
---

# PDF Evidence

Resolve the target from the frozen environment or `getAnchoredSelection`. A PDF attachment ID is not
its parent bibliographic item ID. Never retarget a run from the current live selection.

Use `getPdfEvidence` for page count, outline, printed labels, and the current visible page. Use
`searchPdfText` for bounded keyword snippets. Use `extractPdfPages` for at most two known 1-based
physical pages and follow `nextOffset` when a page is truncated. Use `analyzePdfPage` for a figure,
table, equation, or visual layout on one exact page.

Every sourced claim must preserve the exact returned `citationMarker`. When `page` is null or
`pageEvidenceAvailable` is false, the text may still support a claim but must not be assigned a page
number. A `success:false` result means scoped evidence was unavailable, not that the paper contains
no relevant material.

For selected text, keep the captured string exact, including a partial final word. Do not expand it
with surrounding text unless the user asks. For an exact requested count, locate the author's
explicit list before supplementing it with nearby prose.
