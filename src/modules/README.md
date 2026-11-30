# Feature modules

Template-style feature modules. `actions.ts` registers the built-in AI outline,
filled-notes, annotation and literature-canvas actions for each main window.
These actions are always enabled: no entitlement check, no encrypted module and
no preference switch.

Business components live outside this directory: `src/chat`, `src/llm`,
`src/zotero`, `src/agent`, `src/core`, and `src/features`. Keep this directory
limited to self-contained feature registrations that are wired from `hooks.ts`
or `features/ChatFeature.ts`.
