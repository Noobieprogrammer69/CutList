# ENG-004 preview query index

Owner: actual child `preview_engine`, engine/QA roles. Worktree `/tmp/cutlist-preview-engine`, branch `agent/preview-engine`, base `f45bf6849257e0923e0791bb64c62727605d621a`. Lead owns shared contracts/docs/package commands and integration; no shared model, viewport, schema, renderer or UI source was edited here.

Implemented new `app/editor/playback.ts`, `tests/editor-playback.mjs`, `scripts/benchmark_editor_playback.mjs` and this report. The existing root node_modules directory is borrowed through an untracked symlink, not committed. No new dependency/model download, private media transfer, remote push or permission bypass occurred.

## Behavior and cost

`createPreviewIndex(project)` caches by immutable project reference and reuses track-array/asset-array caches across revision-only project replacements. It uses the existing viewport `getTrackClipIndex` and half-open `visibleTrackClips` query at `[frame, frame+1)`. `previewItemsAt` returns authoritative track/clip/asset references in existing track order. Hidden layers are excluded; muted, locked, audio, text and missing-media adapter behavior is retained. Noninteger/nonfinite/negative frames and frames at or beyond the duration/16-hour exclusive limit have no results. Valid model tracks do not overlap; their point queries cost O(tracks × log(clips per track) + active clips). Graph validation remains at existing boundaries, never inside this presentation helper.

`captionAtFrame` accepts source time, never converts a project frame implicitly, and caches immutable source-caption arrays lazily. Start-sorted entries plus prefix maximum ends locate a candidate range; choosing its smallest original array position exactly retains existing Array.find precedence, even with unsorted, overlapping and tied cues. Original cue objects and half-open timing remain intact. Chronological non-overlap queries cost O(log n + 1) after O(n log n) construction. Dense overlaps or a long cue spanning shorter cues can widen the candidate range to O(n). This limit is intentional and documented; no matching cue is silently omitted.

All caches require immutable graph/array/contained-object replacement, matching the existing model. They never alter, prune, sort in place or create a second persisted graph. Existing model `activeClips`, media synchronization, caption animation, preview/export adapters and upload/protection behavior remain untouched.

## Actual validation

Executed in this worktree:

- `node tests/editor-playback.mjs`: 14 passed, zero skips/failures (175.597 ms final direct run). Seeded randomized valid unsorted graphs compare every integer frame to existing `activeClips`; randomized unsorted/tied/overlapping captions compare with naive Array.find. Tests also cover reference identities, immutable caches and replacement, hide/mute/audio/text/image/missing assets, history move/undo/redo, replacement asset/cue metadata, source reuse versus project time, all half-open/invalid/16-hour boundaries, dense overlaps and spanning cues. A 50,000-cue test checks actual property-read counts after warmup rather than relying on timing thresholds.
- `node tests/editor-viewport.mjs`: existing 12 passed at recovery before implementation.
- `npm run typecheck`: passed after final helper/test source.
- `node scripts/benchmark_editor_playback.mjs`: passed validation/equivalence checks and produced the measurements below.
- `git diff --check`: passed. New files also reviewed before staging.

The initial history test incorrectly asserted undo restores the same project identity; actual `undo` copies timeline objects and preserves asset objects. The test was corrected to assert those existing model semantics. No production fix was needed. UI agent independently reviewed the final helper/tests and executed all 14 tests (180.183 ms), approving identity/cache/overlap correctness. Lead reviewed helper/tests and ran two real API/FFmpeg contracts against the exact helper version; Lead reported both passed in 2.752 s. Those media runs occurred at root, not in this worktree.

## Synthetic combined-query benchmark

Node v26.7.0; validated exact 15-hour/1,620,000-frame project, 10,000 clips across 16 nonoverlapping video tracks, one 15-hour source with 45,000 chronological 1-second caption cues separated by 0.2-second gaps. Every clip has a valid caption-pop block. Source reuse differs by track. Ten warmups and 100 frame queries per path cover project frames 1,036,800–1,550,115. Every sampled query has 16 active layers. Additional start/last/end queries are verified outside timings. Both implementations resolve active layers, assets, block selection, source time, captions and equal result objects; strict track/clip/asset/cue reference equivalence is asserted before timing. The full graph remains unchanged.

| Measurement | Actual run |
|---|---:|
| First preview index construction | 2.6939 ms |
| First combined query including lazy caption-index construction | 2.8043 ms |
| Old combined query median / p95 | 1.7119 / 3.5667 ms |
| Indexed combined query median / p95 | 0.0238 / 0.0369 ms |
| Old clip predicates over 100 samples | 1,000,000 |
| Indexed clip candidates over 100 samples | 1,600 |
| Old caption predicates over 1,600 caption queries | 37,501,680 |
| Indexed caption candidates over 1,600 queries | 1,408 |

Candidate counts exclude binary-search probes, block/asset work and allocation; all remain included in query timings. Caption gaps contribute zero indexed candidates. Counts are computed outside timed operations. This is a synthetic CPU query comparison, not a browser/DOM/layout/paint, native seek/decode, media processing, RAM or laptop throughput benchmark. Sixteen simultaneous native video layers still impose decoder/playback work; the lookup helper does not reduce it. Cold cache rebuilding after immutable edits remains a cost. Dense caption intervals retain the O(n) worst case. No real 7–15-hour footage was loaded or analyzed.

## Independent integration review and remaining gates

Read-only review of Lead's root `tests/editor-timeline-fixture.mjs` and `tests/editor-fixture.mjs` found no critical issue. They verify three authoritative source portions, gaps/reuse, original references, source caption frame30 moved to project frame90, all video/text/audio layers at the final active frame, exclusive project end and graph preservation before actual save/export. Lead owns executing those API/FFmpeg tests.

Read-only review of UI workspace/browser changes found no critical issue. Memoization depends on immutable tracks/assets; source-frame mapping, caption animation and native SyncedMedia remain unchanged. The authored ordinary-UI fixture exercises actual controls, source reuse, exact caption boundaries, source trim/undo/redo/reopen and native-node retention. It does not establish browser execution. UI agent owns its final source/report; Lead independently reviews and integrates it.

Normal-browser acceptance remains unavailable in this environment, per the recovered no-browser/socket-EPERM evidence. No bypass or new browser attempt was made. Browser media seeks, native interaction, screenshots, live visual parity and actual browser/HD/RAM performance remain open gates; this helper's completion does not complete the first editor milestone. Lead persists final shared task states/checkpoint/source/bundle and final integration hashes outside this owned-file report.
