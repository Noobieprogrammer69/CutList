# UI-004 — horizontally virtualized timeline workspace

Owner: actual `viewport_ui` agent, `/tmp/cutlist-viewport-ui`, branch `agent/viewport-ui`, base `db037b2`. Phase 2. Implementation and independent source review are complete; status remains **TESTING** until ordinary-browser acceptance. No native interaction, screenshot, browser throughput or long-recording performance pass is claimed.

## Changed files and behavior

- `app/editor/editor-workspace.tsx`: renders indexed clips intersecting the exposed horizontal time range plus a small pixel overscan, and only the corresponding adaptive ruler ticks. Original full-duration lane geometry and sticky150px labels remain intact. Full authoritative project data continues driving editing, playback and export; scrolling never changes history or serializes the project/transcript.
- Index references, clip counts, duration, selected-track lookup, filtered transcript and active preview items are memoized against actual graph/frame dependencies. Passive scroll events and ResizeObserver measurements are coalesced through one RAF with complete cleanup. Layout measurement applies pending center-preserving zoom scroll after lane width changes.
- Stable clip keys and separate selected, focused and active-gesture IDs retain the real DOM node while it is offscreen. Focus pins clear when focus leaves the clip/window/project; native drag/trim pins clear on completion, cancellation or project changes. Normal trim, drop ghost, grab-offset and autoscroll calculations retain their existing lane coordinate system.
- Functional Show playhead control and transport/seek navigation reveal distant project frames. Zoom preserves the time at the usable viewport center when content bounds permit; scrolling remains independent of playback. Native Space activation on buttons/links is respected; the existing timeline shortcut still works outside those controls. Pending zoom requests clear on cancellation/project opening.
- `app/editor/editor.css`: disables scroll anchoring that could jump when old clip nodes are culled, and makes timeline toolbar controls reachable on narrower widths.
- `tests/editor-browser.mjs`: adds a separate long project built exclusively through New project, Load sample, insert and31 duplicate UI commands. Authored checks cover offscreen culling, bounded ruler, selection/focus/native-source pinning, cleanup after blur/cancel, Show playhead keyboard activation, distant start/end navigation, centered zoom and unchanged saved graph during viewport navigation. Existing real sample/export/ownership workflow is preserved. Tests never write or inject a fake project and never mock routes.

## Actual validation

- `npm run typecheck`: passed against the final borrowed sibling helper.
- `npm run test:timeline`:19 model/history/block tests passed.
- `npm run test:timeline:gestures`:13 planner/parser/trim/autoscroll tests passed.
- `npm run test:editor:recovery`:8 existing recovery/operation-gate tests passed.
- `node /tmp/cutlist-viewport-engine/tests/editor-viewport.mjs`:12 viewport/index/ruler/pin/reveal/zoom/bounds tests passed, including randomized naive-intersection comparison and dense intervals.
- `node --check tests/editor-browser.mjs` and `git diff --check`: passed.
- Browser scenarios are **authored, not executed**. The parent verified this environment still has no browser connection and socket creation is prohibited. Lead owns integrated build, wider regression, performance evidence and final checkpoint.

## Independent review and dependencies

Depends on ENG-003 sibling `app/editor/viewport.ts` and the existing graph/planner. This agent independently read the final helper: sticky-label coordinates are applied once; immutable index caching, half-open crossings, bounded/deduplicated pins, safe geometry normalization, ruler count/hour labels and reveal/zoom clamps match the UI contract. No critical helper defect was found. The sibling `viewport_engine` agent independently reviewed the UI diff and reported no critical defect. Lead review identified focused-button Space handling and pending-zoom cleanup; both were corrected before handoff.

Only the four owned files above belong in this agent's commit. Borrowed `app/editor/viewport.ts` and the existing-dependency `node_modules` symlink remain untracked and must not be committed by this agent. No package, backend, graph schema, renderer, model, original clipper, paid service or model/dependency download changed.

Remaining acceptance: run the actual local app and `npm run test:editor:browser`, inspect real native drag/focus/trim behavior and screenshot/export parity. Horizontal culling does not impose a fake constant DOM cap on dense visible edits; all intersecting edits remain represented. Tracks are not vertically virtualized (existing graph limit16). Long-stream decode/transcription, proxies, waveforms and filmstrips are separate future work; this increment does not claim to speed those up.
