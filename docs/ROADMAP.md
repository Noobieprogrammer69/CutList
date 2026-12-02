# Dependency-aware roadmap

Status and owners live in [tasks.json](tasks.json), the [assignment register](AGENT_TASKS.md) and [implementation status](IMPLEMENTATION_STATUS.md). Resume from [HANDOFF.md](HANDOFF.md), not from a new rewrite.

| Phase | Deliverable and acceptance gate | Dependencies |
|---|---|---|
| 0 | Repository inventory, actual baseline, agent ownership, persistent recovery protocol, compatible contracts | None |
| 1 | Accessible application navigation, recent creative projects, original editor shell, light/dark, preserved clipper | Phase 0 |
| 2 | Authoritative frame-based graph, DnD portions/reorder/trim/split/duplicate/ripple, canvas, undo/redo, durable save/reopen, original-source render | Contracts; independent media/API/model reviews |
| 3 | Registry + exported caption/motion/audio blocks first; transitions/effects/layouts next | Working preview/export parity |
| 4 | Suggested clips and timed transcript passages enter editor; configurable hybrid modes and confidence, visual evidence improvements | Stable graph and existing clipping baseline |
| 5 | Structured provider-independent operations, proposed edit review, Magic Edit intensity/variants, AI Director | Validated commands and evidence |
| 6 | Declarative recipes, visual Template Studio, brand kits, controlled sharing and batch application | Stable blocks and persistence |
| 7 | Real authentication/ownership migration, cloud storage adapter, quotas/credits/metering, configurable plans, sandbox billing/admin | Core stable; provider eligibility verified before selection |
| 8 | Batch/multiple exports, client workspaces, repurposing, timestamp comments/collaboration | Secure accounts and queue limits |
| 9 | Community publishing/discovery/licensing/moderation, payments and payouts | Stable subscriptions; legal/operational security gates |
| 10 | Security/performance/browser/recovery/migration/billing audits; observability and production deployment preparation | Each shipped feature tested |

Do not execute every phase simultaneously. Current target is the first working editor milestone. Broader public pages, advanced effects and SaaS controls are not substituted with inert UI. Nested compositions, WebCodecs, GPU acceleration and distributed services require measured need. Preserve existing project formats; add the editor graph alongside analysis jobs.

## Current phase-two checkpoint

The frame graph and media backend are implemented and reviewed. Reliability follow-ups REC-002/UI-002/MED-002 now cover current-agent checkpointing, save/import exclusion, draft-safe conflict reload, interrupted-import recovery and conservative inherited-lease render cleanup. Full regression/build checks pass; normal-browser acceptance is still required before accepting the first milestone. INT-001 remains TESTING; UI-001/REV-001 are BLOCKED by this environment. The next phase remains BLOCK-002/AI-002 only after that gate passes.

Phase-two gesture follow-up: ENG-002 planner and MED-003 real source/export contract are completed. UI-003 drop feedback/trim/cancellation/autoscroll is implemented and independently reviewed, status TESTING until ordinary-browser verification. This strengthens the existing core editor; phase3 expansion still follows the first milestone gate.

Phase-two performance follow-up: ENG-003 indexed viewport/ruler and QA-002 full-graph media contract are COMPLETED. UI-004 uses horizontal culling, focus/gesture pins, centered zoom and Show playhead; source/build/helper/API checks pass, ordinary-browser acceptance remains TESTING. Synthetic planning is measured, actual browser/HD/RAM performance is not. This does not accept the first milestone or unblock later phases.

Phase-two preview follow-up in progress: ENG-004 caches active clip/asset/source-caption reads that previously scanned full arrays per frame; UI-005 integrates those reads; QA-003 verifies source/caption/gap boundaries through actual owned API/FFmpeg fixtures. This extends core preview reliability/performance without changing the graph, rendering or native synchronization. Ordinary-browser acceptance still gates the first milestone and later phases.

Preview integration checkpoint: ENG-004/QA-003 now COMPLETED after14helper/31actualmedia checks and independent review; UI-005 TESTING. MED-004 is an active phase-two correctness fix for reproduced simultaneous overlapping export captions versus first-match preview. Resolve and media-test before accepting the increment. Browser gate remains unchanged.

Final preview/caption checkpoint: MED-004 resolved and source/media/review accepted. Full133-test regression passes125/8optional skips; indexed preview14tests and frontend TS/build pass. UI-005 and prior normal-browser gates remain unaccepted; later phases are still pending.

December1 developer-tool verification RTK-001 completed separately from editor phases: effective main/native-agent output compression verified, statistics blocked by read-only history DB, permanent instructions added without changing installed hooks. Editor phase2 browser acceptance remains UI-005 TESTING; no later product phase was started.


Phase 2 continues: ENG-005 adds undoable timeline copy/paste; UI integration and genuine browser acceptance remain in progress. DEV-002 records reusable native specialist configuration.

## Latest phase-two position

The earlier environment-only browser blocker has been resolved: the isolated editor and discovery browser suites passed, including ENG-005 clipboard editing, and UI-003/004/005 plus QA-004 are completed within their recorded scopes. The first editor milestone remains open because preview/export fidelity is not fully established: the known scaled-title wrapping mismatch has a conservative export guard, and additional punctuation and font/layout cases are under investigation (MED-008). UI-006/007 independently verified import recovery and resumable uploads. QA-005 strengthened auto-scroll ghost coverage. Actual long-recording throughput and the full production SaaS architecture remain unverified or future work. Later phases continue to depend on the editor acceptance gate.

The scoped first local-editor milestone was accepted after UI-011/MED-012, two independent reviews, full regression, TypeScript and production build. This does not complete all requested phase-two features or establish universal export parity. Begin phase-three block work in narrow increments with real preview/export parity and tests; continue tracking phase-two limitations.

Phase 3 has added and verified black-and-white and frame-configurable visual clip fade blocks. Fade browser/export coverage samples layered footage and section boundaries, not every codec or long recording. Further transitions remain incomplete; a cross-dissolve contract investigation begins after this block, alongside a separate image-orientation parity fix.

AI-003 (Phase 4 incremental): completed video analysis can now import its full original into an owned editor project (aaa3f14). Suggested clip ranges and captions are not yet transferred; AI-002 remains in progress.

## December 2 resumed implementation

The normal-editor buffering regression is fixed and verified as QA-012. AI-004 adds an owner-checked, explicit opt-in snapshot of a completed discovery result bound transactionally to the editor media asset; it remains internal groundwork and does not complete AI-002. QA-013 adds normal-browser theme persistence/cross-tab verification. Focused, full Python, TypeScript, build, and normal editor browser checks passed on the combined candidate. Next unblocked work is the user-reviewed discovery-result/clip transfer path under AI-002 and the separately gated BLOCK-006 transition feasibility task. Continue to preserve the media-only import default and do not expose snapshot data until the UI explains and applies only reviewed results.
