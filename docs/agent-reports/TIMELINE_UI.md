# UI-003 — timeline gesture implementation

Owner: actual `timeline_ui` agent, `/tmp/cutlist-timeline-ui`, branch `agent/timeline-ui`, base `0f1adbc`. Phase 2. This is an implemented, source-reviewed increment; acceptance remains **TESTING** until ordinary browser execution is available. No browser pass, screenshot, visual-parity result or production-readiness claim is made.

## Owned changes

- `app/editor/editor-workspace.tsx`: local protected-mode drag payload cache, strict release-time payload validation, compatible/locked/collision drop feedback scoped to the actual lane, exact-duration proposal ghosts, grab offsets, current-target block hit testing, edge autoscroll and pure-plan commit. Preserves source-range append and existing properties/click alternatives.
- Pointer trim handles preview without changing history and commit at most one command on release. Start trimming maps timeline movement to the corresponding immutable source range; planner clamps source/neighbor bounds and a one-frame minimum. Arrow keys change one frame, Shift+arrows one second; Shift bypasses drag snapping. Press/release and returning to the origin do not snap-edit the clip.
- Escape, pointer cancellation, lost capture, blur, unmount, project opening/recovery, asset/track changes, undo/redo and new commands clear provisional edits and listeners/RAF. The same lifecycle now cancels existing canvas drags correctly. Timeline, empty-timeline and canvas drops share the cancellation/stale-graph guard. Normal drag end resets the session guard; arbitrary dragenter events cannot revive a cancelled gesture.
- Exact integer-frame/options/graph-reference deduplication avoids repeating the full planner on an unchanged drag/trim position. Autoscroll recomputes geometry only when scrolling changes; transcript filtering is memoized while gesture UI rerenders. These are implementation choices, not measured long-stream/browser performance claims.
- `app/editor/editor.css`: readable active/invalid feedback, duration-sized ghost, trim focus/hover states and non-overlapping handles on narrow clips. A clip is an accessible labelled group with separate trim buttons; prior classes/selectors remain.
- `tests/editor-browser.mjs`: retains the real import/sample/reorder/blocks/music/canvas/recovery/export workflow, and adds pointer start/end trim, one-step undo/redo, zero-motion/Escape/pointercancel, keyboard trim, track locks, incompatible track feedback, ghost/placement parity, invalid source-bound payload, cancelled canvas drop and autoscroll/cancellation scenarios. Browser fixtures drive UI events and read the actual owned API; they never inject a fake project or mock a response.

## Executed validation

- Strict `npm run typecheck`: passed.
- `npm run test:timeline`: 19 model/history/registry tests passed.
- `node /tmp/cutlist-timeline-gestures/tests/editor-timeline.mjs`: 13 sibling planner/parser/bounds/undo/autoscroll tests passed. The exact final helper was borrowed into this tree for compilation and was independently read/reviewed. It is **not** part of this agent's commit.
- `npm run test:editor:recovery`: 8 existing operation-gate/recovery tests passed.
- `node --check tests/editor-browser.mjs`: passed; authored scenarios have **not** executed in a browser.
- `git diff --check`: passed.

## Independent review and dependencies

Depends on ENG-002 `app/editor/timeline.ts` (final engine commit `8d1b2e6`), existing engine/model/registry and recovery panel. No graph/render schema, original clipping interface, backend or dependency changes. `node_modules` symlink and borrowed `timeline.ts` remain untracked and must not be committed by this agent.

The `timeline_gestures` agent independently reviewed the UI source. Its actionable findings were fixed: cancelled canvas-drop bypass, repeated trim proposals, zero-motion snapping, narrow handle overlap and stale block hit targets during scrolling. Lead also reviewed cancellation flags, duplicate planner work and native keyboard propagation. This agent independently reviewed the final helper/parser/tests and found no remaining critical issue: strict own-data payloads, exact command validation, consistent ghost metadata, deterministic insertion IDs, source/neighbor clamps, source-track lock and no-op history are covered by executed tests.

Remaining gate: run `npm run test:editor:browser` against a normal running local instance, inspect actual interactions/screenshots/export, and fix any browser-specific defects before completing UI-003/UI-001/REV-001. Native decoder/font tolerances and 7–15-hour consumer-device performance remain separately unmeasured. External protected-mode drag data cannot be preview-validated before release; the UI says release to validate, then rejects invalid payloads. No paid service/model/download/deployment or remote push occurred.
