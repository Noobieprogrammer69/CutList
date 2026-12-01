# Editor engine implementation report

Task: ENG-001. Actual agent: editor_engine, functional role 3 (editor engine) and independent architecture reviewer. Worktree `/tmp/cutlist-engine`, branch `agent/editor-engine`, baseline `d810a96`. No legacy files modified.

## Audit and decisions

The existing `app/types.ts` represents ranked cuts in source seconds. `worker/composition.py` deliberately permits only ordered, nonoverlapping source intervals, and existing render/XML/caption exports share that mapping. Existing jobs persist JSON and use per-cut revisions. Those behaviors remain intact. The new editor graph is independent, versioned, and stores integer frames at 30 fps so source portions can be reused and reordered without changing originals. Source frame numbers map to media seconds using `/30`; this is a project timebase, not an assertion that source files were encoded at 30 fps.

The authoritative project graph includes immutable imported assets, timed source captions, typed tracks, independent source/timeline ranges, clip transforms, text settings, gain, and declarative edit blocks. Visual media tracks are ordered bottom-to-top. The v1 rendering hierarchy places captions above all visual media, then text above captions; arbitrary interleaving of these layer types is deferred. Half-open clip ranges stop at the selected end. A track cannot contain overlapping clips; separate tracks can overlap. Reordering compacts one track from frame zero; ripple deletion shifts only later items on that track. Other tracks remain anchored. Unsupported versions, incompatible blocks, invalid source ranges, fractional frames, unknown block settings, and missing media fail atomically.

History retains at most 80 edit snapshots and commits a completed gesture once. Asset caption arrays are shared across immutable snapshots to avoid copying full transcripts for each timeline edit. Undo/redo increment revision monotonically. Correcting text changes text only. Original assets are never modified by timeline edits. No model or paid API is required.

## Files and API

- `app/editor/model.ts`: types, creation/adaptation, validation, serialization, authoritative commands, active ranges, snapping, undo/redo.
- `app/editor/blocks.ts`: declarative registry and parameter validation for `caption-pop`, `punch-in`, and `audio-fade`. No executable template data.
- `tests/editor-model.mjs`: source reuse/reorder, split source mapping, duplicate, deletion, trim bounds, collisions/atomicity, music compatibility, locks, portable text/canvas state, history, block validation, active range ends and snapping.
- This report.

UI API: `createProject`, `createAsset` (seconds metadata adapter), `createHistory`, `commit`, `undo`, `redo`, `applyCommand`, `findClip`, `activeClips`, `projectDuration`, `snapFrame`, `secondsToFrames`, `framesToSeconds`, `newId`, `serializeProject`, `parseProject`, `validateProject`.

Commands: `add-asset`, `remove-asset`, `add-track`, `insert`, `insert-text`, `move`, `reorder`, `trim`, `split`, `duplicate`, `delete` (optional ripple), `set-transform`, `set-clip`, `set-track`, `apply-block`, `remove-block`, `set-project`. Source insertion appends to a compatible unlocked track by default and can target an explicit frame/track. Collisions reject instead of silently overwriting footage.

## Validation executed

`node tests/editor-model.mjs`: 19 tests passed, zero skipped (Node 26.7.0), including the limits agreed during independent review, rejection of unknown graph properties and external media URLs. The first run exposed a test fixture using a separately generated track ID; corrected that fixture. Strict isolated TypeScript compile passed using the existing TypeScript dependency: `node /home/jover/CutList/node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --target ES2022 --module ESNext --moduleResolution Bundler --lib ES2023,DOM app/editor/model.ts app/editor/blocks.ts`. No dependency installation.

## Dependencies and limits

Frontend must commit completed pointer gestures once, render with the same 30 fps graph, and report operation errors. Backend must independently verify asset ownership and graph validation; browser URLs are never authority to read files. Media worker must support or explicitly reject each registered block. Registry parameter agreement: caption color/size/x/y `#FFFFFF/40/.5/.86`, punch scale `1.15`, fade seconds `.3`. Whole-cue caption animation scales 100% to 106% in the first 120 ms; this is not word-level alignment. Text defaults white, 40 project pixels. Transform x/y are normalized canvas centers; scale multiplies contain-fit dimensions. Block effects on split/duplicated pieces restart per resulting clip. Music assets must already have authorized audio.

Agreed v1 limits: 16 hours of source/project time, 128 assets, 16 tracks, 1,000 clips per track and 10,000 overall, IDs up to 100 characters, nonblank project names up to 200 characters, track names up to 100 characters and nonblank text layers up to 2,000 characters. Gain is 0–1 so browser native playback and rendered audio agree; amplification requires a future Web Audio implementation. Audio assets omit width/height. Hidden tracks remain included in total project duration; their media does not render or play. Saved block parameters may omit registry defaults, while unknown settings are rejected.

Portable graphs accept protected `/api/` media references from this Cutlist server; they cannot introduce third-party media fetches, JavaScript URLs, disk paths or silently ignored speed/rotation properties. Backend ownership validation remains essential: a same-origin URL is not proof of authorization.

Not implemented in this task: arbitrary transitions, rotations, crop masks, speed changes, nested compositions, group operations, keyframes, variable project fps, cloud collaboration, billing or AI Director. No browser interaction or export parity claim follows from these unit tests. Media and frontend need independent integration verification before the milestone is complete.

## Measured graph workload

On 2026-11-29, Node 26.7.0 processed 20 transform commands on a synthetic graph containing 50,000 timed caption cues and 1,000 clip instances. Median command wall time was 12.45 ms; the slowest command was 27.29 ms. End-of-run JavaScript heap use was 39.09 MiB. Assets were shared across history snapshots. This measures the pure project graph only, not browser rendering, video decoding, transcription, export, process peak RAM, or real long-stream performance. It does not establish a 15-hour media benchmark.

## Independent media/API review (REV-001)

Read-only review in `/tmp/cutlist-media` identified and reported a caption-upload nested SQLite write transaction, audio metadata with invalid zero dimensions, mismatched volume/short-fade semantics, inconsistent hidden-track duration, layer ordering, missing evidence checks on caption/audio blocks, malformed graph error paths, unsupported property acceptance, and unbounded aggregate scaled layers. Owners implemented corrections; reviewed the resulting code. Media and frontend agreed the explicit v1 media → captions → text hierarchy. Browser/native playback gain is limited to 1. Shared contract limits were aligned in this engine.

Independent in-process ASGI checks after correction returned HTTP 422 for both an asset ID supplied as an array and a 400-level nested track payload. These checks used an isolated temporary SQLite store and explicit test-owner middleware; they do not establish real-cookie middleware behavior. Initial direct validator probes confirmed no-caption/no-audio blocks and cross-kind ID collisions were accepted before fixes; current code rejects them. No third-party requests or model calls were used.

Final read-only review **approves media commit `8a58c8f` for integration into the local first editor**. Reviewed quarter-turn/SAR display-dimension normalization against FFmpeg autorotation; atomic caption/asset graph transactions; owned source and protected URL handling; shared export executor injection without closing the borrowed pool; cancellation of owned futures/processes; 250 ms watchdog with terminate/kill; aggregate scaled-pixel limits; preserved hidden-track duration; and matching fade/gain/font/layer semantics. No critical finding remains open in those modules. This is an integration approval, not a production security certification.

Media owner reports 14 passing real FFmpeg/API tests in 4.556 seconds at `8a58c8f`; inspected their fixtures and assertions for frame count/color/audio, captions, cancellation, rotated/anamorphic sources, optimistic saves and ownership. These are owner-executed tests, distinct from this reviewer's independent ASGI malformed-input probes and 19 engine tests. Root performs integrated regression and build checks. Browser workflow remains unverified where local socket binding and browser connection are unavailable. Do not mark the full milestone complete from this report alone.
