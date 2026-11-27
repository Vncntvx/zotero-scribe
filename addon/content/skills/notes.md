---
name: notes
description: Read, create, append, replace, or patch Zotero notes with typed tools that preserve structure and Undo.
---

# Notes

Use `readNoteSegment` for large notes: start at offset 0 and continue with `nextOffset` and
`expectedRevision` set to the returned revision until `hasMore` is false. Segments are plain text,
not complete-note cache entries or permission to overwrite a note. A revision change requires restarting.

Use `readNote` before changing an existing note. Its `markdown` preserves headings, lists, quotes,
links, and code blocks; its plain `content` is for inspection only.

Use `createNote` for one note and `createNotesBatch` for several independently targeted notes. A
child note needs the intended parent item; a standalone note needs its explicit collection or
library scope. Do not save an answer as a note unless the user asked.

For reviews and comparison matrices, source-check every proposed sentence before the write. Keep
each paper's evidence separate. If only abstracts were read, distinguish an explicit negative finding
from an unreported detail; use “the available abstract does not report…” for the latter. Do not infer
“no intervention”, “no validation”, or “no real-world evidence” from an abstract's silence.

Use `appendToNote` only for a true append. Use `updateNote` for a complete replacement or a unique
heading-section replacement supported by the tool. Use `editNote` for exact text replacement, line
deletion, or heading-section deletion when rich content outside the edit must survive.

A complete Markdown table in `editNote.replacements[].new` becomes a native HTML table only when
`old` matches one entire ordinary paragraph. Do not combine surrounding prose with that table or
target a partial paragraph, a citation, or an image. Other replacements remain plain text.

Never duplicate a Zotero note title as a new leading heading. If the note contains citations,
images, embedded controls, or other rich HTML, prefer `editNote` for localized changes. Use
`trashItems` for reversible note removal.
