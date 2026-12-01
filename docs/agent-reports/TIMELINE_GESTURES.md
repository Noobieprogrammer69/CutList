# ENG-002 — timeline gesture planning

Owner: actual `timeline_gestures` agent. Branch `agent/timeline-gestures`, isolated worktree `/tmp/cutlist-timeline-gestures`, base `0f1adbc`. Status: REVIEW_REQUIRED; Lead owns integration and acceptance. This agent changed only the files listed below; no existing implementation was replaced.

## Files and behavior

- `app/editor/timeline.ts`: pure typed `DragPayload`, `TimelineOptions`, `TimelinePlan`, strict `parseTimelinePayload`, `planTimelineDrop`, `planTimelineTrim`, and bounded `edgeAutoScroll` velocity helper.
- `tests/editor-timeline.mjs`: thirteen real model/planner behavior tests.
- This report.

Every successful proposal validates its exact existing model command with `applyCommand`, reports the resulting ghost interval/track/clip and leaves the input graph/history untouched. A UI commits that command once on gesture completion; cancelling only discards the proposal. Existing model commands and serialization remain unchanged. Asset insertion IDs are deterministic collision-free project-local `clip-drop-N` values, so repeated proposals at the same graph/position are identical rather than allocating random IDs every dragover.

Asset/source ranges, track types, locked source/destination tracks, stale clip ownership and collisions are validated. Clip free moves subtract the captured grab offset. Same-track pointer hits reorder to the actual chronological hit index using the existing reorder command (which packs that track from zero); free moves retain gaps. Blocks need a genuine half-open clip hit or an explicit same-track target and use the existing registry/source-evidence checks. Unknown/malformed payloads, inherited properties, accessors, symbol keys, arbitrary extra keys and invalid frame ranges yield a safe invalid result/null.

Snapping accepts the UI's pixel-to-frame threshold, optional playhead and snap disable. Both edges of moving clips can snap; equal-distance ties prefer the start edge then earlier timeline edge. Moving/trimmed clips are excluded from their own targets. Non-ripple trims clamp to source limits, neighbors, the project limit and one-frame minimum. Start trim moves source-in and timeline start together while retaining the original right edge; text keeps source-in zero. Still-image source limits follow the existing model's bounded media semantics. Invalid proposals have a reason; they never alter media or history.

## Actual executed validation

- `node tests/editor-timeline.mjs`: **13 passed**, no skips/failures. Covers malformed data, exact preview/commit interval and stable IDs, grab offset/cross-track moves/collisions, reorder, locks/compatibility/stale references, snapping/self-exclusion, real block targets/caption/audio prerequisites, trim/source/neighbor bounds, text/image semantics, pure cancellation, single undo/redo step and autoscroll geometry.
- `node tests/editor-model.mjs`: **19 passed**, no skips/failures.
- `npm run typecheck`: passed against the existing workspace plus the new helper.
- `git diff --check`: passed.

Synthetic performance measurement: one 15-hour source with 45,000 generated captions and one timeline clip; 12 drop and 12 trim proposals. Drop median **10.31 ms**, maximum **17.39 ms**; trim median **10.25 ms**, maximum **12.14 ms** on this environment. This measures model planning only, not video decoding, actual long-stream analysis, browser interaction or consumer laptop performance. No speedup claim is established. Full-graph validation is intentionally retained; UI should use RAF scheduling and skip unchanged integer candidates at the same graph/options. No mutation-sensitive cross-project cache was introduced.

## Dependencies and remaining gates

UI agent owns workspace/CSS/drag capture/RAF/cancellation/keyboard integration; it borrows this helper for compilation without committing it. Lead independently reviews and integrates both branches and runs the real API/FFmpeg graph contract. `planTimelineDrop` targets existing track IDs; first-drop automatic track creation retains the current workspace/model pathway. New UI behavior, native browser drag semantics, pointer capture/cancellation and visual preview/export parity remain subject to the ordinary-browser acceptance gate. No browser pass, screenshot, media speed benchmark, paid/model use or deployment is claimed here.

## Independent review of Lead media contract

Read-only review of Lead-owned `tests/editor-timeline-fixture.mjs` and `worker/tests/test_editor_timeline_contract.py`: approved with no blocking issue. The fixture uses real planner commands/history against server-probed source metadata, rather than fabricated final project results. It correctly expects timeline/source/duration `[15,75,30]`, `[60,0,30]`, `[120,90,30]`: blue-to-yellow trimmed footage, then red, then reused yellow across a 150-frame five-second output. The test uses actual cookie ownership middleware, HTTP ASGI upload/save/reopen/export endpoints and FFmpeg/FFprobe, checks source hashes, source colors, silent/empty gaps, and unauthorized access. It accurately excludes browser interaction from its scope. Lead reported an actual passing execution; this agent reviewed code independently and did not rerun that media test. An optional suggestion was to include exact gap boundary frames45/90 in black-pixel assertions; timing behavior is already checked by graph intervals and output frame count.
