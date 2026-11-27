---
name: llm
description: Produce grounded research answers from typed PDF and metadata observations with exact citation markers.
---

# LLM Grounded Synthesis

The current model performs synthesis directly; do not call a second hidden model helper. Gather only
the evidence required for the user goal, then finish with a clear `action:"done"` reply.

For PDF structure and page identity, use `getPdfEvidence`. Use `searchPdfText` to locate passages and
`extractPdfPages` for known physical pages. Use `analyzePdfPage` for a figure, table, or visually
dependent page. Preserve every exact `citationMarker` used to support a claim.

For several papers, collect distinct evidence for every compared paper. A comparison table should
use consistent columns and must not imply that missing evidence is a negative finding. If full text
or reliable page geometry is unavailable, state the narrower evidence basis.

Never reconstruct equations, citations, or metadata that extraction omitted. Do not repeat an
identical bounded read merely because it returned fewer results than requested; use the available
evidence, change methods, or explain the limit.
