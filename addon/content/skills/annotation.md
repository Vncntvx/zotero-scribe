---
name: annotation
description: Find, create, update, and remove PDF annotations through typed, page-aware, undoable tools.
---

# PDF Annotations

Use `findAnnotations` to resolve existing annotations by frozen PDF, printed page label, physical
page, color, text, tag, and order. Never choose one candidate when the result remains ambiguous.

Use `addAnnotation` for exactly one highlight and `addAnnotationsBatch` for multiple highlights or
multiple PDFs. Batch once rather than calling the single-write tool in a loop. Text must be copied
from a verified PDF observation without paraphrasing; ligatures, whitespace, and punctuation matter.

For exact coordinates, preserve the zero-based `pageIndex` and `rects` returned by the source. When
coordinates are unavailable, a 1-based physical `page` may constrain text matching. Never attach a
page number to evidence whose `pageEvidenceAvailable` is false.

For topic-based highlighting, first use `searchPdfText` or `extractPdfPages` to obtain a bounded,
verbatim candidate pool. Select from that observed pool and submit all entries in one
`addAnnotationsBatch` action. Keep each selected passage bound to its original PDF and page.

Use `updateAnnotation` only after resolving one concrete annotation ID. Use `removeAnnotation` for
reversible removal. Report unmatched text and per-entry failures; do not turn a partial batch into a
blanket success claim.
