# ENG-003 — horizontal timeline viewport engine

Owner: actual `viewport_engine` agent. Worktree `/tmp/cutlist-viewport-engine`, branch `agent/viewport-engine`, base `db037b2`. Scope is phase-two timeline presentation planning. The persisted graph, commands, source media, playback and export contracts are unchanged.

## Changed files and contract

- `app/editor/viewport.ts`: sticky-label-aware geometry, cached per-array sorted track index, binary-search half-open interval query, bounded explicit pins, adaptive visible ruler, zoom-anchor preservation and frame reveal.
- `tests/editor-viewport.mjs`: 12 executed behavior tests.
- `scripts/benchmark_editor_viewport.mjs`: reproducible synthetic planning/count benchmark using a fully validated 15-hour, 10,000-clip, 16-track graph.
- This report. No shared task/status/package files are owned by this agent.

`timelineViewport` takes scrollLeft, clientWidth, pixelsPerSecond, contentFrames and optional overscanPixels. Sticky labels consume150px; exposed time starts at scrollLeft, not scrollLeft+150. Exact window floor/ceil and bounded200px default overscan use fixed30fps. Inputs clamp to supported8–120px/s zoom and16-hour graph bounds; hidden/unmeasured geometry gives a safe empty interval. Drawable contentFrames can include the existing insertion tail.

`getTrackClipIndex` caches on the immutable clip-array reference. It sorts a copy once and retains real clip objects. Prefix maximum end frames and two binary searches retain long clips crossing the left edge. `visibleTrackClips` returns time-sorted real references and at most eight explicitly pinned IDs in addition to all intersections. Removed/missing IDs cannot resurrect clips. Dense visible footage is never silently omitted.

`rulerTicks` plans only visible plus overscan time, uses roughly80px friendly spacing, correctly labels hours/minutes/seconds and caps output at256. Its left coordinate belongs to the time lane; the DOM already lays out the separate label. `zoomScrollLeft` preserves center or explicit anchor time within available bounds. `revealFrameScrollLeft` moves only enough to expose the requested bounded frame.

## Actual tests

- `node tests/editor-viewport.mjs`:12 passed, no skips. Exact half-open edges; long crossing intervals; unsorted arrays and identity/nonmutation; pin bounds/dedup/removal/missing IDs/empty track; sticky/fractional geometry; resize and invalid geometry; far-end16h at both zoom extremes; bounded correct ruler labels; temporal zoom anchors; frame reveal; dense interval stress versus naive intersection.
- `npm run test:timeline`:19 passed.
- `npm run test:timeline:gestures`:13 passed.
- `npm run typecheck`:passed after final source changes.
- Initial two viewport assertions used exact equality for floating-point pixel math; changed these to tight numeric tolerances and corrected the explicit end-anchor expectation. Final12-test run passed.
- Dense10,000-one-frame-interval helper stress case exceeds the graph's1,000-per-track limit; it tests mathematical culling behavior, not a supported project. The benchmark graph separately satisfies all real project limits.

## Actual benchmark output

Executed `node scripts/benchmark_editor_viewport.mjs` on Nodev26.7.0. The validated synthetic graph has15h,10,000clips,16tracks. Viewport clientWidth1590px, sticky labels150px, zoom42px/s, scroll12h, default200px overscan. Each plan generates the same clip-wrapper geometry; old ruler includes its old formatted labels.

| Planning workload | Clip wrappers | Ruler labels | Median milliseconds | p95 milliseconds |
|---|---:|---:|---:|---:|
| Previous all-clips/every5s ruler approximation | 10,000 | 10,803 | 1.9297 | 3.0313 |
| Cached indexed visible query/ruler | 16 | 22 | 0.0208 | 0.0418 |

First index build6.2672ms in this run. Measurements use10 warmups and100 samples and naturally vary under local CPU load. Counts estimate clip-wrapper/ruler-label elements, not every child DOM node. This is pure Node graph planning: no React reconciliation, browser layout/paint, recording decode, HD processing, upload or RAM measurement. No browser/stream speedup multiplier is claimed. Indices rebuild on new immutable array references; dense genuinely visible intervals can still contain many clips.

## Independent review

- Read Lead's updated `tests/editor-timeline-fixture.mjs` without modifying it. Its query[120,150) returns only the exact reused clip reference, verifies serialized graph unchanged and preserves all three validated source portions. The existing real cookie-owned API/save/reopen/FFmpeg test consumes the full graph, so viewport output cannot become export input accidentally. Approved. Lead reported its actual1-test pass in1.523s; this agent did not rerun that expensive Python test.
- Independently read UI workspace/CSS/browser-runner diff in `/tmp/cutlist-viewport-ui`, including final commit `217207768ef81b3522208b954aeee86dfee30e24`. Cached indices/maps, RAF-batched scrolling, ResizeObserver/listener cleanup, sticky coordinates, stable clip keys and selection/focus/active-gesture pinning are coherent. Scroll/zoom/reveal don't mutate project state. Final changes also clear pending zoom positions on cancellation/project loads and preserve normal Space activation for focused buttons/links. No critical defect found in reviewed source. Browser cases use ordinary interface commands rather than injected graphs; they are authored, not executed here.
- UI agent independently reviewed this helper and found no critical blocker. Lead reviewed helper/tests/benchmark and requested fairer benchmark geometry/labels plus honest dense-test wording; both requests were applied.

## Remaining limitations and dependencies

UI-004 remains dependent on actual ordinary-browser interaction checks. This agent cannot establish native drag focus retention, appearance, real DOM performance, live media preview or visual export parity. Existing unavailable-browser/socket restrictions remain the overall milestone gate. No model/API/dependency download, media processing rewrite, schema migration, cloud service, real billing or remote push was performed.
