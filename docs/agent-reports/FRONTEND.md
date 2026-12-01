# Frontend agent report

Task: EDITOR-UI (UI/UX role 2; business-readiness audit role 7). Branch `agent/frontend`, worktree `/tmp/cutlist-frontend`.

## Audit

The existing Next.js application has a complete clipping workflow, readable bundled Noto Sans typography and working light/dark tokens. Its per-result editor supports source-ordered removals, caption correction and crop controls, but has no independent multitrack project graph. Preserve those interfaces at `/`; introduce `/editor` separately. The current private cookie workspace and single-host worker are a local deployment foundation, not a subscription-ready account service. Accounts, entitlement enforcement, billing and a template marketplace remain later phases. No inactive premium controls or fabricated AI results were added. Read the lead’s persisted AGENTS.md recovery protocol during this task.

## Implementation checkpoint

Implemented in owned new files `app/editor/page.tsx`, `app/editor/editor-workspace.tsx`, `app/editor/editor.css`, `tests/editor-browser.mjs`:

- Three-panel editor with collapsible libraries/properties, CSS panel resizing, light/dark themes, fitted canvas, timeline zoom, scrubbing and playback.
- Native source previews, resumable bounded uploads using the existing uploader, sample/caption import, selectable source ranges, transcript passage drag, transcript search and 50-cue pagination.
- Source-range drag to timeline with automatic compatible tracks; clip drag/reorder, frame-aware positioning/snapping, duplicate/split/trim/ripple delete, track lock/hide/mute, and click alternatives.
- Registry-based caption/zoom/audio blocks; native video/music playback follows source offsets from the same graph as export. Captions and text use the renderer's documented layer order, clip-edge animation origin and shortened audio fades.
- Canvas move/resize with one command per pointer gesture; text editing and keyboard nudges; undo/redo.
- Server saves with optimistic revisions, browser recovery drafts preserving base revision, lightweight summary project list/reopen, JSON download and real export job polling/cancellation/download. In-flight media import preserves edits made while uploading; browser drafts still checkpoint while autosave pauses for a server mutation.

Validation executed: strict TypeScript (`tsc --noEmit`) passed after implementation and review fixes; browser runner syntax (`node --check tests/editor-browser.mjs`) passed. `node tests/editor-browser.mjs` was attempted and exited with the useful preflight error “Cannot reach http://127.0.0.1:3000/editor”; no browser steps ran. The model and registry were copied into this worktree only for compilation; they belong to the engine agent and are not part of the frontend commit.

The ordinary-browser acceptance runner is authored, **not executed**: this environment denies local socket binding and provides no browser connection. It must run against `npm run dev` or `npm start` outside that restriction. Screenshots and browser-interaction success are not claimed.

## Dependencies and limitations

Requires integrated engine `model.ts`/`blocks.ts` and `/api/editor` APIs, including `?summary=true`. Local editing works without model downloads. This is the first editor milestone rather than completion of every phase. Advanced transitions, keyframes, waveform/filmstrip caches, full pointer trimming, group/multi-selection, AI Director, recipes, cloud accounts and subscription billing are pending. Browser runner requires actual browser execution to validate HTML drag/drop and screenshots. Native playback can drift temporarily while a new source seek/buffering completes; the player resynchronizes at 120 ms drift while playing. Browser font rasterization and ASS caption rendering can vary; export timing is frame based. Full normal-browser visual/playback verification remains required.


## Independent QA follow-up

Read-only review of the integrated editor and latest strict model found three blocking edge cases, now fixed in this worktree:

1. Selecting the current project while dirty fetched an old graph before saving. Selection now saves first, fetches second, serializes switches with request tokens and blocks editing during a switch.
2. Editing while a crash-recovery banner was pending overwrote the old browser draft. Recovery is now an explicit decision: editor controls are inert and the command/autosave guards preserve the draft until recover or keep-saved is chosen. Downloads remain available.
3. Shortening a project left the playhead past its end, and the canvas selected a clamped clip while seeking with the unclamped frame. The transport now clamps when duration shrinks, and canvas/media/caption lookup all share the last included display frame at the endpoint.

The lead separately owns the source-player/timeline audio exclusivity fix. This follow-up also captures the mounted media node for unmount pause cleanup. Model command review confirmed correct source-time splitting, unique duplicated block IDs, locked-track checks and same-track overlap rejection. Reorder intentionally compacts that track from frame zero; it is not a gap-preserving move.

Validation after these fixes: strict TypeScript and browser-runner syntax passed. The ordinary browser runner now includes save-before-reopen and crash-recovery cases; these are authored, not executed. UI-001 remains TESTING / browser verification pending, not COMPLETED.
