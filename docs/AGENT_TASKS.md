# Agent assignments and dependencies

Maximum active children: three. Functional roles are real work assignments, not nine invented concurrent agents.

| Agent | Roles / task IDs | Worktree / branch | Owned files |
|---|---|---|---|
| Lead /root | 1 architect/PM,4 AI audit,7 commercial roadmap,8 integration QA/security,9 recovery/DevOps; REC-001,AUD-001,INT-001 | checkout + /tmp/cutlist-development, development/editor-foundation | AGENTS.md, shared docs/tasks, navigation/dashboard, main.py integration, package scripts, recovery tooling |
| editor_engine | 3 engine, architecture review; ENG-001 | /tmp/cutlist-engine, agent/editor-engine | app/editor/model.ts,blocks.ts; tests/editor-model.mjs; docs/agent-reports/ENGINE.md |
| media_backend | 5 media,6 backend,9 deployment audit; MED-001 | /tmp/cutlist-media, agent/media-backend | worker/editor_api.py,editor_render.py; worker/tests/test_editor.py; docs/agent-reports/MEDIA.md |
| frontend | 2 UI,7 business audit; UI-001 | /tmp/cutlist-frontend, agent/frontend | app/editor/page.tsx,editor-workspace.tsx,editor.css; tests/editor-browser.mjs; docs/agent-reports/FRONTEND.md |

After implementation, assign independent review across these agents (REV-001), resolving critical findings before first-milestone acceptance. Agents report changed files, actual tests, limitations/dependencies and commit. No concurrent edits to core files. AI pipeline audit belongs to Lead; paid billing and marketplace implementation remain pending.

## Final assignment checkpoint — 2026-11-29

| Task | Actual result | Owner handoff |
|---|---|---|
| REC-001 / AUD-001 | COMPLETED: persistent recovery, audit and fresh baseline | Lead |
| ENG-001 | COMPLETED: 19 model tests, TS/build; independent frontend review | editor_engine final ecaabc62; ENGINE.md |
| MED-001 | COMPLETED: 14 real media/API tests and independent engine approval; integrated cookie/client contract passes | media_backend final 8a58c8f; MEDIA.md |
| INT-001 | TESTING (browser gate pending): preserved clipping, added routes/lifecycle/shared render queue, 107-test suite passes with 8 optional skips | Lead |
| UI-001 / REV-001 | BLOCKED: integrated UI/build/static review complete; ordinary browser acceptance still required | frontend final 2ff9f16; FRONTEND.md; Lead continues from HANDOFF.md |

All three actual child agents have handed off and stopped. No agents are claimed active after their final messages. Lead persists checkpoints and verified commits/bundle. Next session should initialize only the review/implementation agents needed after reading current state. UI findings fixed: recovery draft preservation, save-before-project-read ordering, clamped preview frames, captured media-node pause and exclusive source/timeline audio. No screenshot or browser success is fabricated.

## Resumed session assignments

The previous agents have completed their handoffs. New actual agents work from integration a6b2e52 in separate worktrees:

| Agent | Task / owned files | Worktree / branch |
|---|---|---|
| ui_review_resume | UI-002: workspace, new recovery.ts helper, editor-recovery/browser tests, UI_RESUME report | /tmp/cutlist-ui-review-resume / agent/ui-review-resume |
| data_recovery | MED-002: editor_api.py, new editor_recovery.py, test_editor_recovery.py, DATA_RECOVERY report | /tmp/cutlist-data-recovery / agent/data-recovery |
| Lead | REC-002: checkpoint scripts/tests; shared task/status/handoff docs; isolated recovery panel and integration | root + /tmp/cutlist-development |

Fresh source comparison matches a6b2e52 except generated CHECKPOINT.md. Existing frontend untracked engine copies/node_modules are preserved, not reintegrated. Browser discovery is still empty and loopback binding returns EPERM. UI-001/REV-001 remain blocked; no later-phase feature expansion is underway. Structured active file ownership is in tasks.json agents[].

## Reliability handoff — verified integration

UI-002, MED-002 and REC-002 are COMPLETED against their unit/API/review acceptance criteria. Both actual resumed agents have handed off and stopped; tasks.json marks them inactive. UI tip bc858cb (earlier dade473,90090ba) and media tip 28d0857 are integrated as ccb7417,70017ce,704919b,4ff4973. Lead owns the recovery panel/CSS, checkpoint tooling, package scripts and final integration documents. Media ownership also included editor_render.py for the inherited render lease.

Independent review: Lead reviewed the UI operation gate/save call sites and media API/recovery/lease diffs; ui_review_resume independently reviewed the Lead checkpoint helper and recovery panel and ran all8 checkpoint tests. The review found a save/media revision race and stale recovery-panel project render; both were corrected before acceptance. Reports: UI_RESUME.md, DATA_RECOVERY.md and QA_RESUME.md.

UI-001/REV-001 remain BLOCKED; INT-001 stays TESTING. No ordinary-browser milestone or visual parity pass is inferred. Reinitialize only necessary agents after the HANDOFF gate can be exercised.

## Current core gesture assignments

Two actual children resumed from verified0f1adbc: timeline_gestures owns ENG-002 in /tmp/cutlist-timeline-gestures (agent/timeline-gestures), new timeline.ts planner/test/report only; timeline_ui owns UI-003 in /tmp/cutlist-timeline-ui (agent/timeline-ui), workspace/CSS/browser-runner/report only. UI borrows the engine helper for compilation without committing it. Lead owns shared contracts/integration/status and MED-003 real API/export contract tests. No concurrent ownership. Browser connection and local sockets remain unavailable; UI-003 and the full first milestone require eventual ordinary-browser acceptance.

## Gesture increment handoff

ENG-002 is COMPLETED: timeline_gestures tip8d1b2e6 integrated0d51d51;13 planner tests,19 model tests and TypeScript pass; Lead and UI agent independently approved. MED-003 is COMPLETED: Lead real JS-planner/cookie-API/FFmpeg contract passed and engine agent independently reviewed it; commit e9738b9 includes that test.

UI-003 is TESTING: timeline_ui tip5e65324 integratedfc18b59; source review by timeline_gestures and Lead approved after resolving canceled canvas drops, zero-motion trim snapping, duplicate planning, narrow handles and stale block hits during scrolling. UI agent also reviewed final engine helper. See TIMELINE_UI.md, TIMELINE_GESTURES.md and QA_TIMELINE.md for actual evidence/limitations.

Both current children have handed off and stopped. Structured assignments are inactive; borrowed node_modules/timeline.ts in UI worktree are not unfinished independent work. Lead owns final integration/tests/docs. Ordinary-browser acceptance remains the next gate for UI-003/UI-001/REV-001; do not accept these based on source review or API tests alone.

## Current phase-two viewport assignments

New actual children from db037b2: viewport_engine owns ENG-003 in /tmp/cutlist-viewport-engine (agent/viewport-engine): new viewport.ts, viewport tests, synthetic benchmark script/report. viewport_ui owns UI-004 in /tmp/cutlist-viewport-ui (agent/viewport-ui): workspace/CSS/browser cases/report. UI borrows helper only for compilation. Lead owns shared docs/integration/package scripts and QA-002 extension to the real API/export contract. No simultaneous core-file ownership.

This addresses KI-005 timeline rendering of offscreen clips and all-duration ruler ticks, without bypassing browser acceptance or starting later phases. Previous children are finished/inactive. New tasks remain unaccepted until actual checks/review; browser interaction stays separate.


Viewport integration checkpoint: engine74fdb221 integratedc3a63f3 and UI2172077 integrated4606c3b. Both actual agents handed off/inactive; independent reviews approved. Root viewport12/model19/TypeScript pass; fullPython regression and productionbuild are running. ENG-003 COMPLETED; QA-002 TESTING; UI-004 TESTING pending ordinary browser. Root main/d810a96 stays unchanged; no remote push.

## Viewport handoff — reviewed integration

Both actual children handed off and are inactive in tasks.json. viewport_engine74fdb221 integratedc3a63f3; viewport_ui2172077 integrated4606c3b. Engine independently reviewed UI final source and Lead's real full-graph export fixture. UI independently reviewed helper final source. Lead reviewed all owned diffs, requested fair benchmark geometry/labels and keyboard/pending-zoom fixes, then ran integrated checks. No unresolved critical source finding.

ENG-003 and QA-002 COMPLETED; UI-004 TESTING pending the normal browser gate. Lead owns package commands, fixture extension, final integration/test evidence, shared docs and bundle. UI/engine report actual changed files/tests/dependencies in VIEWPORT_UI.md and VIEWPORT_ENGINE.md. Borrowed helper/node_modules in UI worktree are untracked compilation aids, not additional unfinished implementation. Full integrated123Python tests115passed/8optional skips; viewport12/model19/TypeScript/build passed. See QA_VIEWPORT.md for evidence and limitations.

## Active phase-two preview lookup increment

Recovery source matches verifiedf45bf68 (only generated checkpoint differs); fresh viewport12 and recover validation pass. Browser selection still reports unavailable and socket creation EPERM. UI-004/UI-003/full first milestone stay unaccepted; no later-phase work begins.

Current ENG-004: actual preview_engine owns new playback.ts/read tests/CPU benchmark/report in /tmp/cutlist-preview-engine, branch agent/preview-engine fromf45bf68. Actual preview_ui owns workspace/browser cases/report in /tmp/cutlist-preview-ui, branch agent/preview-ui; borrows helper only for compilation. Lead owns QA-003 real API/FFmpeg fixture verification plus shared docs/tasks/integration. Dependencies/file ownership are recorded in tasks.json.

Reason: existing activeClips scans all clip instances and caption .find scans source cues every playback frame even after timeline DOM culling. Introduce presentation read indices, preserve exact first-cue/half-open/source-time/hidden-layer behavior, keep original graph/renderer/sync unchanged. No benchmark or acceptance result for new work yet. Exact next steps: finish helper/tests, integrate UI, independently review, run relevant actual media/TypeScript/build checks, checkpoint/commit/bundle. Ordinary browser remains required for UI acceptance.

## Preview read integration verified; export overlap correction active

ENG-004 and QA-003 COMPLETED; UI-005 TESTING. Engine75168cba integrated7b7b08a; UI d54b4c12 integrated27a9fe7. Both actual children handed off/inactive after independent cross-reviews; Lead approved helper/tests/benchmark/UI. Root14preview unit tests,31real editor/API/media/recovery tests (9.449s), TypeScript/build and syntax passed on final source. Normal browser remains unavailable; UI-005/UI-004/UI-003/fullmilestone unaccepted.

Root combined CPU benchmark: valid15h/10000clips/16tracks/45000cues with10000caption blocks,10warmups/100samples; oldmedian1.6795ms/p953.5994ms, indexedmedian0.0213ms/p950.0347ms; index1.415ms, lazyfirstquery3.9211ms. Selections/references/sourceframes are equal. These are CPU lookups, not browser/media/HD/RAM measurements. Logs/JSON persist in ignored test-evidence.

Current MED-004, phase2: actual caption_parity agent in /tmp/cutlist-caption-parity, branch agent/caption-parity from27a9fe7, owns worker/editor_render.py plus new caption-parity Python/JS tests/report only. Lead confirmed existing export emits2 simultaneous overlapping cue events while old/new preview select first original-array cue. Resolve export to that same half-open priority with preserved pop animation phase and bounded per-job preparation, then independently review/test realFFmpeg pixels/source timing. No later-phase expansion. Lead owns shareddocs/tasks/checkpoints/integration. Exact nextsteps: finish/render-review/test MED-004, integrate, run relevant final regressions/build, checkpoint/commit/bundle; ordinary browser is still required.

Lead MED-004 browser follow-up: tests/editor-browser.mjs now imports an actual overlapping SRT through Caption file, reads persisted cue order, checks actual source/caption boundaries and reopens. Syntax passed; ordinary-browser scenario authored/unexecuted. Root owns this browser-test extension after preview_ui handoff; active media agent owns only renderer/new tests/report, no collision.

## Final preview/caption handoff

All three actual children handed off/inactive. ENG-004/QA-003 completed from preview work; MED-004 completed after caption_parity5393e037 integrated9cc8e24. Media owns only renderer,new10test module,actualJSfixture,CAPTION_PARITY report. Lead independently reviewed sweep/cache/animation/guard/timestamp math and all10tests, then ran full133test regression (125pass8optional skips37.786s). Final source matches committed media bytes. No conflicts with prior UI ownership: Lead added only the overlapping-SRT ordinary-browser test after preview_ui handed off.

UI-005 remains TESTING; earlier UI/REV/INT browser gates remain open. Current next owner is Lead for actual browser acceptance or justified explicit phase-two work; do not reinitialize finished agents or re-merge stale worktrees. Full assignment branches/files and task acceptance are in tasks.json; actual Git state is generated in CHECKPOINT.md.

## RTK verification — December 1, 2026

User-requested RTK-001 is active; editor work is not being expanded. Root is now clean committedmain/cc3097a before this documentation change (user commit preserved). Prior /tmp worktrees disappeared; independent integration was recreated from current localroot at /tmp/cutlist-development, branch development/rtk-verification. Actual read-only native agents rtk_editor_audit and rtk_media_audit finished with no file changes; both used functions.exec → tools.exec_command and observed automatic condensed output. GlobalRTK counters stayed1command/13saved; history.db write-open fails EROFS30, so no new savings are credited. Lead owns AGENTS/permanent instructions and report/checkpoints. Global hook/config files are read-only inspected, not changed; no duplicate hook installation. Original editor UI/browser gate remains unchanged.

RTK-001 COMPLETED: both real native read-only auditors handed off/inactive with no owned/modified source files, shared current main checkout intentionally. rtk_editor_audit also independently reviewed additive AGENTS/report changes and byte-for-byte original instruction preservation; approved. Lead owns9documentation/backlog/checkpoint files and local Git/bundle. No app/media/model tests needed for documentation-only work. Existing editor acceptance is unchanged.


## Active development — resumed session

- editor_next: ENG-005 model/tests complete and integrated 66b293b; inactive after handoff.
- editor_ui: ENG-005 workspace and browser-test integration in separate worktree; active.
- specialists: DEV-002 nine configurations reviewed/integrated eeebde3; now QA-004 discovery browser investigation, separate worktree; active.
- Lead: shared instructions, integration, checkpoints, real local browser testing, independent review. Ownership is disjoint.

ENG-005: editor_ui handed off 888b384 and is inactive; clipboard_review independently reviewing integrated changes with no owned files. Discovery investigation remains assigned to specialists.

clipboard_review now owns MED-005 isolated API reproduction/fix/tests; no shared docs.

MED-005: clipboard_review delivered aa34cbe in /tmp/cutlist-caption-integrity; lead reviewed and integrated cb355eb. Agent inactive.

Specialists handed off discovery fix c2d8858; lead reviewed/integrated e42b18f. Independent caption API review passed. Agent inactive.

Specialists reassigned MED-006: isolate and fix same-frame caption preview/export size mismatch in renderer and new focused tests; own no workspace UI or shared docs.

MED-006 specialist worktree /tmp/cutlist-caption-size, branch development/caption-size-investigation; owns worker/editor_render.py and worker/tests/test_editor_caption_size.py. Fresh matching-frame reproduction confirms preview 40 project-pixel CSS and export ASS fontsize40 nevertheless render differently; investigating metrics/wrapping.

editor_ui handed off; full normal-browser editor acceptance passed and log saved. Lead verified isolated production build. Specialist continues MED-006.

Specialists completed MED-006 as 768298f, lead integrated 8ab7e2e; independent UI review approved. Agent inactive. editor_ui continues UI-006 recovery test.

MED-007 specialist in /tmp/cutlist-text-wrap, development/text-wrap-parity; investigates off-center/scaled text via real browser/export, owns renderer and new test_editor_text_wrap.py only.

UI-006 editor_ui handed off92db0df, independent review approved; lead integrated e0606cf and added npm test command. Agent and root browser runs passed; inactive. MED-007 specialist continues.

UI-007 editor_ui owns new tests/editor-resumable-upload-browser.mjs in /tmp/cutlist-resumable-upload-browser. clipboard_review read-only investigates intermittent editor browser autoscroll assertion.

Current: clipboard_review owns QA-005 timeline test in /tmp/cutlist-drag-preview-test; editor_ui independently reviewed it without edits. specialists investigates MED-008 parity in an isolated worktree; lead owns shared checkpoints and integration.

UI-008 editor_ui assigned an isolated proactive scaled-title export warning; exact guard parity and independent review required.

QA-005 completed: timeline auto-scroll ghost test now requires alignment across 80px additional scroll; focused isolated Chromium passed and independent UI review approved. Integrated 16c828e/053131c.

MED-008 completed: real preview/export text substitution fixed by safe ASS encoding, integrated c398a44. Root and independent reviewer each passed 5 actual-render tests; agent passed caption parity10 and editor media/API14. Literal punctuation and attack-shaped text checked; no universal glyph/Unicode/wrap parity claimed. UI-008 remains in progress.

MED-009 assigned to clipboard_review: persist adversarial actual-render punctuation/injection regression in an isolated worktree; independent reviewer already probed representative cases.

MED-010 assigned to specialists for a separate real-media investigation of the next common preview/export mismatch.

UI-008 completed: selected-title advisory mirrors render guard, with persistent polite live region; independent review approved. Lead and agent cross-language checks, TypeScript and isolated browser test passed; no actual screen-reader test claimed. Integrated 6eb0a01/1ba342e.

UI-009 assigned editor_ui: project-wide actionable title warning independent of current selection, in an isolated worktree; MED-010 source-frame fix investigation continues separately.

UI-009 completed: project-level actionable title warning identifies visible affected titles from any selection. Integrated b77f365; independent review and agent/lead TypeScript and isolated Chromium tests passed; no screen-reader test claimed.

MED-010 unverified WIP eab3f0b is preserved in verified recovery bundle on development/preview-export-investigation; do not integrate before delayed-audio test and independent review. Agent continues in /tmp/cutlist-preview-export-investigation.

MED-010 completed scoped fix: frame selection around source in-points and leading audio-stream delay corrected. Integrated 4bccc14/637b205; independent review, root 5 focused real-media, 14 media/API, 10 caption timing tests all passed. Synthetic VFR and delayed-audio fixtures documented. No guarantee for discontinuous/negative PTS, all codecs or long GOP decode costs.

QA-007: editor_ui and clipboard_review independently examine concrete remaining first-editor acceptance blockers after MED-010, with no source ownership; lead owns integration and checkpoints.

QA-007 completed: UI-010 tests real MP4 upload through first milestone; MED-011 investigates suspected video/text/caption stacking divergence, currently source-level only. Agents use separate worktrees. MED-010 pushed to development/editor-reliability at ab9f019.

UI-010 completed: full actual Chromium editor workflow passed with bundled MP4 upload and matching SRT (plus exact bytes, preview, edit, reopen, export and later sample-button cases); independently reviewed and integrated e47480f. Browser log and generated sample export saved as ignored recovery evidence. No universal visual parity claim.

QA-008 assigned editor_ui for targeted first-milestone preview/export evidence assessment; MED-011 separately builds overlap regression.

MED-011 completed: suspected stacking issue refuted; three actual Chromium/export comparisons with distinct upper footage passed in both agent and lead isolated runs, independently reviewed; regression integrated 57e0826. Caption-over-video, caption ordering and title-over-caption only; no universal pixel parity claim. QA-008 boundary comparison in progress.

QA-008 WIP 8035a36 is in verified bundle under agent/milestone-frame-parity; test not yet passing and must not be integrated as verified. Actual cut-boundary/media measurements and final rerun pending.

QA-008 completed: agent and independent reviewer real browser/export test passed synthetic frames29/30, source reorder, zoom witness, title/caption box edges <=2px at320x180, observed max RGB25/255 under fixture tolerance32, and audible inserted music RMS .0182. Integrated 82a6aea; evidence is scoped, not whole-frame/sample-accurate or universal.

Strict milestone review found narrow evidence gaps: UI-011 verifies close/fresh-page project reopening; MED-012 compares actual caption animation onset. QA-008 passed scoped cut-boundary browser/export tests; no universal parity claim.

UI-011 source-reviewed test b6821a9 is in verified bundle; full browser run is in progress and has not yet passed.

UI-011 completed: full isolated Chromium workflow passed closing original editor page and reopening saved project in a fresh page in the same browser context, graph equality/visible clips/playback/export. Independently reviewed, integrated 2d0b7fc; this is not a browser or worker restart test.

MED-012 WIP 4515f4a preserved in verified bundle on development/caption-onset-investigation; automated test has not yet passed. Chromium paused-seek may return stale frames; use sequential decoded export as oracle.

MED-012 completed: agent and independent reviewer passed normal/trim/section caption-onset browser vs sequential export test; bounds <=8px at1280, sampled centered ASCII cue. Integrated 1cccec7/5ff7919. npm run test:editor:caption-onset requires optional OpenCV (cv2) in .venv; no universal rendering guarantee.

QA-009 phase gate: lead running full Python regression; editor_ui and clipboard_review independently assess first milestone against actual tests/limitations. UI-001/INT-001/REV-001 remain unchanged until evidence is reviewed.

QA-009, UI-001, INT-001 and REV-001 COMPLETED for the scoped first local-editor milestone; 153 Python tests (145 pass/8 optional skip), focused editor suites, TypeScript, build and two independent reviews passed. Phase3 BLOCK-002 now active in a narrow block increment; broad phase2/SaaS not complete.

Phase3 shared contract: grayscale v1, no parameters, free visual block on video tracks (video/image), clip duration; applies to media only, captions/audio unchanged. editor_ui owns frontend registry/model/preview and tests; specialists owns Python validation/render and media tests, separate worktrees. Both raise compatible distinct block cap 3→4. Independent preview/export comparison required before exposure acceptance.

BLOCK-004 backend grayscale agent commit 8db72ce preserved in bundle, 4 focused/29 existing tests passed; review and integrated browser/preview parity pending. Do not expose partially integrated feature.

Grayscale frontend/backend reviewed and integrated f7e239d/d61eab2. Root targeted model3, actual media4 and TypeScript passed; each agent reviewed the other side. Browser/export QA e2cb134 is running separately; BLOCK-003/004 remain TESTING until it passes.

BLOCK-003/BLOCK-004/QA-010 completed: Black & white block applies to video/image media only with declarative v1 empty parameters, undo/redo and serialization. Frontend and backend independently reviewed; root unit3/media4/TypeScript passed, agent and independent reviewer browser/export regression passed (synthetic blue preview RGB18/18/18 vs export17/17/17; yellow caption preserved). Separate RGBA rendering tests pass; single browser fixture is not universal parity. Integrated d61eab2/f7e239d/6e345f5. BLOCK-002 remains active for later block categories.

Grayscale milestone pushed non-force to GitHub development/editor-reliability at f04a7d4; verified bundle includes it. BLOCK-005 visual clip fade is in contract investigation by UI/media agents (no implementation yet); QA-011 separately investigates a concrete reliability issue.

BLOCK-005 contract agreed: visual-fade v1 uses an editable 1–300 frame duration (default 9) and midpoint-sampled symmetric visual alpha, bounded by half the clip duration; captions and audio are unaffected. UI agent owns frontend in /tmp/cutlist-visual-fade-design (agent/visual-fade-design); media agent owns fade-specific renderer sections in /tmp/cutlist-visual-fade (development/visual-fade-investigation). Prototype section continuity passed, production integration and independent parity tests pending.

QA-011 completed: clipboard_review reproduced real Chromium/export geometry disagreement with a synthetic EXIF-orientation-6 JPEG, also with grayscale. MED-013 assigned to the same agent for orientation/probe-specific repair and tests in a separate worktree, coordinated with the media agent editing separate renderer sections. No fix verified yet.

BLOCK-005 partial implementation integrated at fe9a42c and verified bundle refreshed; each agent independently reviewed the other's work without a blocking finding. Lead independently passed frontend4, grayscale3, model23, renderer3 and TypeScript checks. specialists owns a new browser/export parity test; editor_ui owns a separate browser settings test. Both remain pending.

BLOCK-005 COMPLETED: lead and media agent independently passed actual Chromium/export comparisons of 12 sampled fade frames, including section boundaries, with encoded PTS verified; controls browser and independent code reviews also passed. Scope is synthetic and long/high-resolution performance remains unmeasured. BLOCK-006 assigned to specialists for read-only cross-dissolve contract/feasibility investigation in /tmp/cutlist-cross-dissolve, branch development/cross-dissolve-investigation, base 9ffeef9. MED-013 browser test passed once; strengthened persistence assertion rerun pending.

MED-013 COMPLETED: independent lead and agent full-editor EXIF 5/6 regression passed including stale dimensions and saved asset row/project/source immutability; worker tests cover all eight synthetic orientations. UI agent independently assesses cross-dissolve design in /tmp/cutlist-cross-dissolve-ui on agent/cross-dissolve-ui-assessment; specialist assesses rendering and limitations. Both are read-only until a safe contract is agreed.

BLOCK-006 moved to hidden foundation: editor_ui owns model-only contract/tests in its isolated worktree; specialists owns server validation and mandatory unsupported-export guard in its own. Contract coordination required before edits; do not expose controls or accept a silent render. Phase-three milestone full Python suite 164/8 optional skips and production build passed.

Verified fade/image milestone pushed to development/editor-reliability at e91903e and bundled; BLOCK-006 remains active in two isolated worktrees.

BLOCK-006 QA reviewer identified a silent-hard-cut risk for persisted/imported/recovered transition graphs before preview exists. Foundation remains isolated; export-only guard is insufficient. UI and media agents must resolve the full admission/preview/removal safety gate before integration; clipboard_review independently examines graph integrity and resource bounds in /tmp/cutlist-cross-dissolve-review.

Guarded foundation and Project JSON unloaded-state fix passed independent review and focused model6/server7/browser tests, and were integrated into the local clone through 961cbdd and safely copied to root. Nonempty transitions still cannot be saved, previewed or exported; no feature is claimed. editor_ui builds preview in /tmp/cutlist-dissolve-preview; specialists builds internal renderer in /tmp/cutlist-dissolve-renderer. Both remain separate until parity is proven.

Correction: experimental renderer was accidentally cherry-picked to shared integration during harness setup and briefly pushed as 6688bf6; public export remained gated. Lead pushed non-force revert 24bc7ba and verified its tree equals the reviewed foundation a52fcd1. Preserve original WIP branch, use only dedicated agent worktrees, and push reviewed commit hashes rather than moving HEAD.

MED-014 completed: lead/agent passed and QA reviewed standalone 90-frame millisecond-PTS regression b186711, integrated as 7bd6cff; separate Chromium H.264 sample confirms tested source-PTS behavior. No renderer change. UI and media agents continue isolated transition work; public gates remain in place.

BLOCK-006: editor_ui owns readiness preview and test harness (912b3df/7e06711); clipboard_review owns a new isolated seam-drag adapter in /tmp/cutlist-dissolve-seam-drag, branch agent/dissolve-seam-drag, with no shared editor-core ownership. specialists independently reviewed readiness and is inactive. Lead owns integration/checkpoints; public feature gates stay closed.

specialists assigned AI-002 in a new isolated worktree based on verified fd86448; inspect source ownership, durable media and safe handoff, and implement/test a small backend increment if safe. No transition-renderer/UI ownership. clipboard_review continues seam drag; editor_ui investigates synchronization and a failing stall-resume case.

AI-002 specialist worktree /tmp/cutlist-discovery-editor, branch development/discovery-editor-foundation; owns a new transfer primitive and tests, with editor/worker shared interfaces only after review. Source expiry and cleanup race are explicit design constraints. BLOCK-006 WIP c99889e/e423f9b remain unmounted and gated.

clipboard_review handed off isolated drag 7f2a66f and starts a separate ordinary-playback buffering browser regression in a new worktree; owns only new test files, not editor core. editor_ui owns coordinator/preview work; specialists owns discovery-transfer API work.

AI-002 durable media backend increment d18242c integrated/pushed; specialists owns next unexposed caption/range contract in /tmp/cutlist-discovery-editor-ranges, branch development/discovery-editor-ranges. editor_ui owns standalone clock /tmp/cutlist-media-clock; clipboard_review owns actual-byte QA.

AI-003 source-only handoff UI completed and pushed aaa3f14 after independent source review and browser acceptance; lead owns integration. QA continues review of editor playback. AI-002 remains assigned to specialists for snapshot/range groundwork.

## Recovery assignments — 2026-12-02

Root main f5966f4 is clean. Durable bundle refs restored into isolated native-agent clones after prior /tmp worktrees were removed. Lead alone owns /tmp/cutlist-development and integration. Active workers: playback_integration, BLOCK-006 ordinary buffering coordinator in /tmp/cutlist-active-media-integration at cd59c51; discovery_snapshot, AI-002 snapshot/sample path in /tmp/cutlist-snapshot-real-sample at f0647ab. Independent_review handed off from /tmp/cutlist-independent-review; four focused playback Node files and 24 snapshot/range Python tests passed, no real-byte browser test. Agent Office status was saved; peer listing is unavailable via plugin in this remote sandbox although localhost:4747 returned HTTP 200. Do not report live peer visibility. RTK was not re-audited. Next gate is the corrected real-sample ASGI test and final six-case normal-editor delayed-byte test; integrate only after lead and independent review.

## December 2 recovered work assignments

| Agent | Task | Worktree / branch | State | Ownership / result |
|---|---|---|---|---|
| playback_integration | QA-012 | `/tmp/cutlist-active-media-integration`, `agent/active-media-integration` | COMPLETED / handed off | Playback coordinator, frame store, readiness, and buffering regression files. Exact recovery source tip `3b03471`; integrated scoped commit `fdda734`. |
| discovery_snapshot | AI-004 | `/tmp/cutlist-discovery-snapshot-current`, `development/discovery-snapshot-current` | COMPLETED / handed off | Snapshot/range modules, discovery import server hooks/tests, contract doc. Exact branch `d8fd728`; integrated as `c2e24f2`. |
| editor_theme | QA-013 | `/tmp/cutlist-ui-001-rev-001`, `agent/ui-001-rev-001` | COMPLETED / handed off | `tests/editor-theme-browser.mjs`; exact branch `4c16d9a`; integrated as `7ee7d1d`. |
| independent_review | AI-004 and QA-012 | `/tmp/cutlist-independent-review`, read-only bundle clone | COMPLETED | Independently reran snapshot 46/46 and playback real-byte/scheduling evidence; no edits. |
| lead | Integration and recovery | `/tmp/cutlist-development`, `development/editor-reliability` | IN_PROGRESS | Owns shared task/docs/checkpoint edits, integration review, comprehensive suite, recovery bundle, and exact-hash remote push. |


## Current recovery assignments — 2026-12-02 resumed session

| Agent | Task | Worktree / branch | State | Ownership / result |
|---|---|---|---|---|
| ai002_clip_transfer | AI-002 | `/tmp/cutlist-ai-002-clip-transfer`, `agent/ai-002-clip-transfer` | IN_PROGRESS | Discovery source-import UI, owner-bound snapshot read in `worker/discovery_editor.py`, editor graph caption command/model tests; no shared integration edits. |
| block006_feasibility | BLOCK-006 | `/tmp/cutlist-block006-feasibility`, `agent/block006-cross-dissolve-feasibility` | IN_PROGRESS | Isolated cross-dissolve feasibility report and new focused tests only; no editor/render core edits and no feature enablement. |
| ai002_security_review | QA-014 | `/tmp/cutlist-ai002-security-review`, `review/ai002-security` | COMPLETED (scoped reviews) | AI-002 base security report integrated; BLOCK-006 handoff independently reviewed and 8 focused tests passed. Route-specific AI-002 review/tests remain with AI-002/QA-015. |
| lead | QA-015 + integration | `/tmp/cutlist-development`, `development/editor-reliability` | PENDING / IN_PROGRESS | Owns integration browser acceptance, shared status/checkpoint docs, review, bundle and exact-hash push. |

A fresh `git fetch origin development/editor-reliability` succeeded after initial DNS failure and verified the current remote at `0f39da0`. Local commits `747ef6b` and `24d3941` are ahead and await a reviewed exact-hash push. Agent Office accepted the lead status but `office_peers` reported that the office is not open in this remote environment, so no live peer list is claimed.


| Agent | Task | Worktree / branch | State | Ownership / result |
|---|---|---|---|---|
| ai002_graph_review | QA-016 | isolated base worktree pending confirmation | IN_PROGRESS | Read-only editor graph/caption/undo contract review for AI-002; report file only. Must not inspect active AI-002 worktree. |

Remote sync: fetched `origin/development/editor-reliability` and verified it equals the pushed exact commit `7c499808e0e7b2b1461543d532509180ff6fadee`. BLOCK-006 feasibility and QA-014 scoped reviews are complete. AI-002 implementation remains active.
