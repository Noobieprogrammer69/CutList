# UI-005 indexed preview integration

Status: TESTING. Implemented in `/tmp/cutlist-preview-ui`, branch `agent/preview-ui`, based on `f45bf6849257e0923e0791bb64c62727605d621a`. Lead owns integration, shared task/status/checkpoint files and durable recovery copies.

## Changed files

- `app/editor/editor-workspace.tsx`: memoizes `createPreviewIndex` by the actual `project.tracks` and `project.assets` references, then queries `previewItemsAt` at the existing clamped display frame. Caption rendering queries `captionAtFrame` in source time. Existing clip/asset references and `clip.id` React keys are reused. Nonvisual clip/source-frame and caption-boundary attributes expose the real displayed item for browser assertions.
- `tests/editor-browser.mjs`: adds an ordinary-control sample project with distinct and repeated portions (`0–10s`, repeated `0–10s`, `18–26s`) and actual caption blocks. Slider click/one-frame keyboard seeking checks clip transitions, source cue starts/ends and adjacent frames, caption gaps/text, paused native video time within 50ms, and native media node identity during in-clip seeking. Source trim, undo, redo, real saved reload and existing end-frame hold repeat those checks. API requests inspect saved graphs only; no graph injection, API mutation or request mocks were added. All earlier acceptance scenarios remain intact.
- `docs/agent-reports/PREVIEW_UI.md`: scoped evidence and handoff.

The native `SyncedMedia` timing, gain, play/pause, metadata/error handling and unmount cleanup are unchanged. No graph/schema, server, renderer, original clipping, source controls, timeline viewport/gesture behavior, models or dependencies changed. The helper preserves the original first-in-array caption match when cue arrays overlap; chronological indexing does not change cue priority. This UI has no second project model or playback state.

## Executed validation

On 2026-11-29 in the UI worktree:

- `npm run recover`: passed against the initial clean base (24 existing task records).
- `npm run typecheck`: passed against the borrowed engine helper.
- `npm run test:timeline`: 19 passed.
- `npm run test:timeline:gestures`: 13 passed.
- `npm run test:timeline:viewport`: 12 passed.
- `npm run test:editor:recovery`: 8 passed.
- `node --check tests/editor-browser.mjs` and `git diff --check`: passed.
- Independent engine helper check: `node tests/editor-playback.mjs` in `/tmp/cutlist-preview-engine`: 14 passed, 180.183ms. Reviewed the helper and its actual test implementation without changing engine-owned files.
- `npm run test:editor:browser`: attempted and exited 1 at preflight: `Cannot reach http://127.0.0.1:3000/editor. Start npm run dev in another terminal.` No browser launched and no browser scenarios, screenshots, native playback or live visual/export parity passed.

Agent Office skill/status/peers were used before editing; the Office was closed. File ownership stayed disjoint from `preview_engine`. `app/editor/playback.ts` is borrowed from the engine worktree and `node_modules` points to the root's existing dependencies; both are untracked compilation aids and must not be included in this agent's commit.

## Review and remaining gate

Lead and `preview_engine` independently reviewed and approved the workspace diff and ordinary-control browser cases. Independent UI-agent review of the final engine helper and tests found cache/reference reuse, hidden/muted track behavior, half-open frame limits, source mapping, immutable replacements/history and original-array caption precedence sound. The engine agent confirmed the helper/tests are final with no changes since that review. Seeded comparisons use the old clip/naive-caption results as independent behavior baselines; large chronological cue getter counts establish that subsequent queries avoid reading the entire cue list. Dense overlap and long-spanning cues may still scan O(n) candidates and are documented/tested accordingly. No critical blocker found.

UI-005 remains TESTING until `npm run test:editor:browser` executes on a normal running instance, followed by the existing screenshot/playback/export checks. The 50ms paused-time browser assertion is a test tolerance, not a measured frame-accurate playback guarantee. No browser/RAM/HD/long-recording throughput improvement is claimed. Native decoding retains its existing 120ms playing drift threshold. No paid service, model download, deployment or remote push occurred.
