# MED-004 caption export parity

Implemented and tested on 2026-11-29 by the actual `caption_parity` agent (media/QA role). Worktree `/tmp/cutlist-caption-parity`, branch `agent/caption-parity`, base `27a9fe7788d123cca6a0c85e49b0f53a6163d1cf`. Lead independently reviewed the final renderer, new tests and JavaScript fixture and approved them before this report was committed. Lead owns integration, shared task/status/checkpoint documents and durable recovery copies; native browser acceptance remains a separate open gate.

## Defect and resulting behavior

For original-array cues `[FIRST 30..90, SECOND 0..120]`, export previously emitted both dialogues over frames 30..60. The actual JavaScript `playback.captionAtFrame` and the previous `Array.find` preview select only FIRST. A direct reproduction failed its one-dialogue assertion before implementation.

Export now resolves source captions into disjoint, half-open winner spans using the lowest original-array position. This handles unsorted, tied, nested and overlapping cues without sorting or modifying the stored captions. Reused and trimmed clip instances map the same source-space lookup into their own timeline ranges. Caption and text layer order, hidden-track exclusion through the existing renderer, escaping and original media are preserved.

`CaptionLookup` uses a boundary sweep and lazy priority heap: O(n log n) construction, O(n) retained spans, and O(log n + returned spans) range queries. One lazy lookup per used visible captioned asset is retained in the render job's local dictionary across sections/reused ranges. There is no global private-media cache, graph/schema change or serialized derived edit. Direct `subtitles` calls still work without supplying the optional prepared lookup. Empty and reversed query ranges yield nothing.

Animation uses the original clipped-cue onset, `clip.startFrame + max(cue.startFrame - clip.sourceInFrame, 0)`, and the actual visible span's beginning. A cue resuming after two frames of occlusion starts at 103.333% with 53ms of pop remaining; a later section starts at 105% with 20ms remaining. It does not restart at 100%. Source trim still establishes a fresh clipped onset for each reused instance.

The first real media run exposed an existing ASS rounding issue at frame 75: a section starting at frame 22 gave a relative boundary of 53 frames, rounded to 1.77s, which can retain the previous cue through the intended switch frame. Caption event timestamps now floor integer frame time to the preceding centisecond. At 30fps this timestamp falls strictly after the preceding frame and at/before the intended frame, preserving half-open winner selection. General/text `ass_stamp` behavior remains unchanged. ASS represents caption boundaries less than 10ms early; libass millisecond animation interpolation and browser/font rasterization still have their normal tolerance.

No lease, subprocess, cancellation, render scratch/recovery, media decoder, render cost, authentication or ownership limits changed. No new dependency, model, external service, browser workaround or private footage was used.

## Owned files

- `worker/editor_render.py`: lookup, source-to-project span mapping, original-onset pop and caption frame timestamp conversion.
- `worker/tests/test_editor_caption_parity.py`: 10 new logical/cross-language/real-media tests plus inexpensive synthetic timing evidence.
- `tests/editor-caption-fixture.mjs`: imports the actual worktree playback selector, checks it against naive first-match and returns selection results to Python.
- `docs/agent-reports/CAPTION_PARITY.md`: this report.

## Executed validation

Final new test command:

```sh
/home/jover/CutList/.venv/bin/python -m unittest worker.tests.test_editor_caption_parity -v
```

**10 passed, no skips, 5.494s.** This covers 5,082 source-frame queries across adversarial and seeded randomized caption arrays against both the actual JavaScript selector and naive first-match; every frame of a trimmed/reused, multilayer/hidden-track project across render sections; cue boundaries; source/graph immutability; independent fresh lookup behavior between jobs; one lookup per visible asset across sections; escaping/layer order; empty/reversed ranges; short occlusion and mid-pop section starts.

Actual FFmpeg exports use a synthetic immutable 320x180 black original and compare overlapping output to files containing only the expected original cue, retaining its actual onset. Checks include source trim/reuse, hidden captions, a timeline gap, section boundaries and frames 75/76, source-frame residues at frames 10/11/12, and a three-frame occlusion resuming mid-pop. Sampled caption crops must have mean absolute RGB error below 1/255 channel level and white-pixel mask intersection-over-union above 0.94; these allow H.264 noise from differing earlier frames. Source SHA256 is unchanged. The initial eight-test run failed only the frame-75 pixel assertion; the integer caption timestamp correction and added residue checks resolved it.

Final existing media/API/contract/recovery command after the timestamp correction:

```sh
/home/jover/CutList/.venv/bin/python -m unittest worker.tests.test_editor worker.tests.test_editor_contract worker.tests.test_editor_timeline_contract worker.tests.test_editor_recovery -v
```

**31 passed, no skips, 8.989s.** Includes the real cookie-owned client/API/FFmpeg contract, timeline source ordering/gaps/audio/original immutability, cancellation and inherited FFmpeg render lease after hard parent death. An earlier run before the final timestamp change also passed 31 in 9.502s; final evidence is the 8.989s run.

`git diff --check`, `node --check tests/editor-caption-fixture.mjs` and Python compilation of the renderer/new test module passed. Recovery inventory validation passed at the clean base (24 task records). No full regression, production build or normal browser test was run by this child; lead will run the full integrated regression and checkpoint.

## Actual synthetic timings and limits

One run on this environment, included in the 10-test execution, constructed 50,000 cues and performed 1,000 one-frame range queries for each case:

| Synthetic input | Winner spans | Construction | 1,000 range queries |
|---|---:|---:|---:|
| Reverse-ordered disjoint cues | 50,000 | 62.812ms | 1.069ms |
| Reverse-ordered densely overlapping cues | 50,000 | 98.011ms | 1.718ms |

These are Python CPU timings for synthetic caption lookup work, with no latency assertion. They do not measure browser playback/layout, HD decoding/export throughput, RAM, long-stream media analysis or a measured speedup. Dense visible cue/clip cases remain supported within existing graph/render limits. Native preview decoding, ASS/browser fonts and pop interpolation are not certified pixel-identical by these tests. The browser was unavailable/socket-restricted in the parent session; no browser parity or first-milestone completion is claimed.

Next action: lead integrates this owned-file commit, runs the full regression once, updates shared task/status/handoff/checkpoint evidence and persists the reviewed source/history in the durable recovery bundle. No further implementation issue is known within this task's scope.
