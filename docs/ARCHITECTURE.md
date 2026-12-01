# Architecture and audit

Baseline HEAD: d810a96 (Updated README). Next.js 16.4.6 + React/TypeScript, bundled Noto Sans, native media playback; FastAPI/Uvicorn Python worker; SQLite ownership/session/job persistence; disk media; FFmpeg/FFprobe. No new framework or microservices are necessary for the first editor.

Existing pipeline: resumable 8 MB uploads -> FFprobe -> chaptered audio/transcript analysis -> relative energy/caption/replay evidence -> optional local speech, sound, semantic/visual models -> grounded shortlist -> source-range edits -> serial FFmpeg renders, subtitle/XML/batch exports. Model subprocesses are serialized and bounded; rendering has a separate executor. Read DEVELOPMENT.md for configuration and TESTING.md for evidence.

Legacy Clip/Result use source seconds. composition.py deliberately permits ordered, nonoverlapping retained intervals, maximum 16. Keep this behavior for shortlist cuts. Creative editing requires reusing/reordering source and independent tracks: introduce an additive v1 project graph and independent persistent editor records. Never mutate legacy saved jobs to satisfy the editor.

Editor contract: schemaVersion1, integer frame times at fixed 30 fps, assets with immutable source metadata/timed captions, typed tracks, clip instances with independent timeline start/source in/duration, normalized canvas-center transforms, volume/text and versioned declarative blocks. Renderer and preview consume this same graph. Server validates ownership and resolves assets from its own manifest, never client paths/remote URLs. Optimistic revision saves prevent stale overwrite.

Module boundaries: app/editor/model.ts pure commands/history/validation; blocks.ts registry; editor-workspace.tsx interaction/playback; worker/editor_api.py durable owned projects/assets/jobs; editor_render.py validated FFmpeg adapter. New editor records/media do not expire with analysis jobs. Initial implementation remains one host/one worker; SQLite is not a distributed queue. Cloud migration later requires tenant accounts, durable object storage and shared queue coordination.

Architecture decisions: preserve native browser playback; no FFmpeg WASM for long recordings; render original source; CPU-bounded processing; no extra state library until needed; versioned JSON supports portable projects; no template executable code. Preview/export approximations and supported limits must be documented in EDITOR_ENGINE.md and KNOWN_ISSUES.md.

## Recovery and mutation coordination

`app/editor/recovery.ts` provides a synchronous operation lease and validate-before-replace reload helper. Workspace saves and media/project mutations share that lease; an already-owned operation uses an internal preflight save without releasing its outer lease. Commands during imports remain editable and asset responses merge into that authoritative graph. No separate export state was added.

`worker/editor_recovery.py` owns additive SQLite import-intent records and bounded owned-file inventory. Asset+graph registration clears intent in one transaction. Startup derived cleanup requires a recorded interrupted export, safe canonical paths, a generated-file whitelist and an exclusive advisory versioned render lease. `editor_render.py` holds the lease and passes its descriptor to FFmpeg children, including after parent death. Unknown storage is preserved; originals never expire. This retains the existing single Uvicorn worker and Linux/POSIX assumption.

Development checkpoint source ownership is declarative in tasks.json agents[]. The checkpoint command validates tasks, writes hashed atomic snapshots only for active allowlisted assignments, and records actual Git/worktrees. The local bundle is the verified-history backup; pending source copies are unverified and must be reviewed before integration.

## Timeline gesture adapter

`app/editor/timeline.ts` is a pure adapter between drag/trim intent and existing authoritative model commands. Workspace ghosts and commits consume the same validated proposal; no new graph schema, mutable media state or renderer path is introduced. Dragover keeps internal payload references because browsers protect DataTransfer reads until drop, and release-time parsing validates untrusted external MIME data. Proposals are reused only at the same graph references/integer candidate/options. Unified cancellation clears listeners and RAF before an artistic command, project/asset change or unmount. Actual browser semantics remain an acceptance gate, separate from executed model/API/media checks.

## Timeline presentation window

`app/editor/viewport.ts` owns safe measured geometry, immutable-array WeakMap indices, half-open horizontal clip queries, bounded pins, visible adaptive ruler, zoom anchoring and playhead reveal. `editor-workspace.tsx` memoizes this presentation and coalesces ResizeObserver/passive scroll measurements via RAF. Full authoritative graph drives active preview, commands, persistence and export; query results must never replace it. Stable selected/focused/gesture nodes remain pinned. No database schema, media mutation, new dependency or renderer contract is introduced. Horizontal culling avoids all-duration offscreen DOM candidates; dense visible edits/16tracks still render fully. Actual ordinary-browser behavior/performance remains an acceptance gate.

## Indexed preview read adapter

`app/editor/playback.ts` derives cached read indices from immutable project/track/asset/caption array references. It reuses viewport.ts track indices for project-frame point queries and maps asset IDs once. Source captions have a lazily built chronological index that preserves original-array first-match priority for unsorted or overlapping cues. These are derived reads, never another persisted graph. The workspace index depends on actual track/asset references; changing metadata, editing, undo/redo or reopening obtains the appropriate data.

Preview items retain real authoritative clip/track/asset objects and existing React clip keys. Hidden tracks are excluded; muted tracks retain their flags. Project time maps to source time through sourceInFrame + projectFrame - clip.startFrame. Caption start is inclusive/end exclusive. Native media seeking, pause/play, gain/fades, rendering and server validation are unchanged. Supported graphs do not overlap within one track; caption overlap can still widen the index candidate range to linear time. No model/API/dependency/service was added. Current acceptance/test results are in IMPLEMENTATION_STATUS.md; actual browser playback remains a separate gate.

Caption export now shares preview first-original-cue semantics through `editor_render.CaptionLookup`: a source-frame sweep/priority heap produces disjoint winner spans, queried via bisect. A lazy dictionary belongs only to one render job and reuses lookups across sections/source reuse. Original caption objects and graph data stay immutable. `subtitles` accepts an optional prepared dictionary while direct calls still work. Span visibility and original clipped-cue onset are separate, retaining pop age after occlusion. Caption-only ASS boundaries floor integer30fps frames to centiseconds; existing text timestamps/process/lease/ownership limits remain unchanged. RealJS/FFmpeg tests verify selection and pixels; native browser/font parity remains open.
