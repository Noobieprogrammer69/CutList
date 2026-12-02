# Development handoff — resume here

## Current state

Read AGENTS.md, PRODUCT_VISION.md, FEATURE_BACKLOG.md, ROADMAP.md, CHECKPOINT.md, IMPLEMENTATION_STATUS.md, AGENT_TASKS.md and KNOWN_ISSUES.md. Run `npm run recover`; inspect actual Git/worktrees/source and the bundle. Preserve user/unfinished changes. Do not repeat the completed audit, rebuild completed features or merge older agent tips over newer integrated source.

Phase2 current task **UI-005 TESTING**, pending ordinary-browser acceptance. ENG-004 indexed preview/source-caption reads, QA-003 real full-graph source/export contract and MED-004 overlapping-caption export parity are COMPLETED against their scoped criteria. Earlier viewport/gesture/recovery/model/media work remains intact. Original Find clips stays `/`; editor `/editor`, projects `/dashboard`.

Implemented/source-reviewed: immutable cached active-layer/asset/source-caption reads; first original-array half-open cue priority for unsorted/tied/overlapping captions; preserved source offsets and graph refs. Export now uses the same winners, per-job lazy sweep/heap/bisect lookup reuse, original clipped-cue onset for animation resume, and caption-only integer-frame floor timestamps. Reproduced two-dialogue overlap and one-frame-late ASS boundary defects are resolved. Original media/caption arrays are immutable; schema/native synchronization/text timestamps/ownership/process limits/FFmpeg inherited lease unchanged.

## Actual verification

- Full root `npm test`: **133 tests,125 passed/8 optional model skips in37.786s** on exact committed media source. Includes10new actualJS/ASS/realFFmpeg tests. Initial7/8 new run caught frame75 nearest-centisecond rounding; floor correction and residue tests resolved it. New final10passed5.494s in agent; existing31passed8.989s after correction.
- Root14new preview tests, freshviewport12, strict TypeScript, productionbuild and runner syntax passed. Preview-only31media subset passed9.449s before caption correction; full final suite supersedes that evidence. Agent model19/planner13/viewport12/recovery8 passed. Frontend source unchanged after its build; renderer-only correction did not require another build.
- Actual server-probed JS fixtures -> real cookie API/save/reopen -> FFmpeg preserve source gaps/reuse/identity, shifted sample caption timing and150frame exports. Caption tests compare actualJS/naive winners every frame, then actual render pixels against independent single-original-cue references at frame10/11/12/75/76, trim/reuse/hidden/gaps/section changes and midpop resume. Mean cropRGBerror<1/255 and white-maskIoU>.94 allow H.264 noise; originalSHA256 unchanged.
- Pure CPU benchmarks: valid15h/10000clips/16tracks/45000cues/10000captionblocks; Node oldcombinedmedian1.6795ms/p953.5994ms versus indexed0.0213ms/0.0347ms, index1.415ms/lazyfirstquery3.9211ms.10warmups/100samples, equivalent results/source refs. RootPython50k disjoint/dense builds75.474/114.820ms,1000queries1.268/1.741ms. None measures browser/layout/decoder/HD/RAM/export throughput.16active layers still need16decoders; dense JS caption overlaps can remain linear.

Raw logs/JSON persist under ignored `data/development-recovery/test-evidence/preview-*` and `caption-final-python.log`. No new model/dependency download or paid service.

UI-005/UI-004/UI-003 stay **TESTING**, UI-001/REV-001 **BLOCKED**, INT-001 **TESTING**. Browser discovery has no connections, local socket creation returns EPERM, actual browser runner exits1 at localhost preflight. All ordinary-browser scenarios are authored/unexecuted; no native drag/focus/playback/screenshot/live visual parity or complete first milestone is accepted. Caption event representation is<10ms early within correct30fps frames; libass animation interpolation and browser/font differences remain. Later blocks/AI/recipes/accounts/billing/marketplace pending.

## Actual agents and reviewed commits

All children handed off/inactive; no unfinished independent feature work known.

- preview_engine: `/tmp/cutlist-preview-engine`, agent/preview-engine,75168cba→integration7b7b08a. Owns playback.ts,14tests,CPU benchmark/report. Independently approved Lead fixtures and finalUI.
- preview_ui: `/tmp/cutlist-preview-ui`, agent/preview-ui,d54b4c12→27a9fe7. Owns workspace/browser/report. Independently reviewed helper/tests and ran14. Borrowed helper/node_modules are untracked compilation aids.
- caption_parity: `/tmp/cutlist-caption-parity`, agent/caption-parity,5393e037→9cc8e24. Owns renderer,new10test module,actualJSfixture,CAPTION_PARITY.md. Lead independently reviewed sweep/cache/onset/range guard/floor math and alltests, approved, integrated and ran full suite. Clean handed-off worktree.
- Lead: package commands, both server-probed contract fixture extensions, final normal-UI overlapping-SRT import/reopen test (authored only), shared tasks/docs/checkpoints, QA_PREVIEW.md/QA_CAPTION.md, tests/recovery/bundle. No conflicting core-file edits. Prior agent branches/worktrees are preserved/inventoried, not re-merged.

## Exact next steps

1. Run recovery/source comparison and read actual checkpoint. No renderer/helper reimplementation or expensive model analysis is needed. If new user changes exist, preserve/review them first.
2. Where local servers are permitted, start `npm run dev`; open http://127.0.0.1:3000/editor and /dashboard using supported single-worker Linux mode. Connect an available browser. In another terminal run `npm run test:editor:browser` and original `npm run test:browser`.
3. Actual first milestone must pass sample/upload, two-portion drag, reorder/reuse, animated captions/zoom/music, canvas transforms, undo/redo, save/reopen and MP4 export. Inspect test-results/editor-light.png, editor-dark.png and editor-acceptance.mp4; verify native stop/source bounds, themes, focus and console errors/live parity. Manually exercise genuine interrupted-import recovery/download/discard.
4. Authored follow-ups cover gesture trim/drop/cancel/autoscroll, same-turn imports/conflict/offline reload/exclusive playback, long timeline culling/ruler/zoom/reveal/focus retention, and actual native paused seeking/caption boundaries after trim/undo/reopen. New overlapping-SRT import uses the normal file input and persisted source order; verify it in a real browser. No fake graph/API writes/mocks substitute for UI acceptance.
5. Fix observed defects as small owned tasks, run relevant checks, checkpoint/commit/bundle. Only complete UI/INT/REV when actual criteria pass. If browser environment unchanged, keep gate open and continue only justified explicit phase-two work. Do not bypass it for billing/marketplace. After accepted milestone, BLOCK-002 and AI-002 are next expansions.

## Git and durable recovery

Root `/home/jover/CutList` is now main at `cc3097ad3ff5fe6bdc560c64b85f9485d353b7e2` (user commit before December1 audit); .git remains read-only. New RTK documentation changes remain as source here. Preserve the user commit and never stage sandbox mounts such as .aws. Prior /tmp worktrees disappeared; an independent integration clone was recreated from current root at `/tmp/cutlist-development`, branch `development/rtk-verification`. Earlier editor agent IDs/tips in reports are historical, not work to re-merge. Generated CHECKPOINT.md records actual latest HEAD/dirty state/available worktrees; the local bundle includes current user history and verified RTK documentation commits.

Verified complete source/history is in ignored `data/development-recovery/cutlist.bundle`. If /tmp disappears, verify/clone to a new writable directory, switch development/rtk-verification, compare with durable source here and review snapshots before integrating. /tmp alone is not recovery. Pending snapshots are UNVERIFIED and may predate final source; never blindly copy them. Bundle excludes dependencies/customer media/credentials. Fresh restore results are recorded below only after actual execution. No remote push.

`npm run checkpoint` validates/inventories and snapshots active allowlisted source; `npm run recover` validates read-only. Neither commits/resets/pushes/runs models or invents results. Core checks: npm test; test:timeline; test:timeline:gestures; test:timeline:viewport; test:editor:playback; test:editor:captions; test:editor:recovery; test:checkpoint; typecheck; build.

Creative projects/originals do not expire. Cookie workspaces are not recoverable accounts; retain originals/JSON/cookies. Known incomplete imports require reimport; uncertain/unleased/symlinked scratch/finalMP4s preserved, no orphan process killed. Linux single-worker required. Native font/decoder/animation parity, actual7–15hHD/RAM throughput, proxies/waveforms/filmstrips and advanced SaaS remain limits. No production deployment, realbilling, paidAPI, destructive migration or push occurred or is authorized by this handoff.

## Final recovery verification

Complete local bundle restored into fresh /tmp/cutlist-caption-recovery-cknzxcn2 at65ac0a5. Restored recovery validation,14preview tests and10actualJS/FFmpeg caption tests all passed using existing Python dependencies. Root source matched every tracked integration file before final metadata updates. Evidence: data/development-recovery/test-evidence/preview-caption-bundle-restored.log. Final metadata-only checkpoint follows; implementation unchanged.

## RTK verification — December 1, 2026

User-requested RTK-001 verification is complete; editor work was not expanded. Root was clean on main/cc3097a before this documentation change (user commit preserved). Prior /tmp worktrees disappeared; independent integration was recreated from current localroot at /tmp/cutlist-development, branch development/rtk-verification. Actual read-only native agents rtk_editor_audit and rtk_media_audit finished with no file changes; both used functions.exec → tools.exec_command and observed automatic condensed output. GlobalRTK counters stayed1command/13saved; history.db write-open fails EROFS30, so no new savings are credited. Lead owns AGENTS/permanent instructions and report/checkpoints. Global hook/config files are read-only inspected, not changed; no duplicate hook installation. Original editor UI/browser gate remains unchanged.

## Latest developer-tool checkpoint — December 1

RTK-001 COMPLETED (verification, not a statistics fix). Actual native rtk_editor_audit/rtk_media_audit inspected read-only with ordinary commands, no manual RTK prefixes. Main and both children show effective condensed status/grouped searches versus raw controls; counters remain1command/25input/12output/13saved/52percent/6ms and O_RDWR history.db probes fail EROFS30. No new token savings or internal event-trace guarantee. See RTK_VERIFICATION.md for exact commands/results.

AGENTS.md imports shared RTK instructions and adds permanent safe usage; original product/recovery/Agent Office sections preserved verbatim.4global config hashes unchanged; exactly1inspected RTK hook, no init/install/uninstall/config edits. Native editor auditor independently approved instructions/report. Both auditors handed off/inactive; Lead changed only documentation/backlog/checkpoints. npm run recover validates29tasks. Original first editor milestone and UI-005 TESTING remain unchanged; resume ordinary-browser gate when user requests editor work. No app regressions were rerun for this documentation-only task. Latest local commit/bundle and restore evidence follow in generated checkpoint/verification notes.


## RTK durable recovery verification

Verified integration commit `69721792b5f709dc58d6945a3496176fbcc1e64a` on `development/rtk-verification` contains exactly nine reviewed documentation/instruction files relative to user commit `cc3097a`; no application source changes. Full bundle was verified and atomically replaced. Fresh clone `/tmp/cutlist-rtk-recovery-8f3jrnsm` matched that commit and passed `node scripts/checkpoint.mjs --check` with 29 valid tasks, RTK import/report checks and the exact documentation allowlist. Actual evidence: `data/development-recovery/test-evidence/rtk-2026-12-01/bundle-restore.log` and `bundle-restore.json`. Final metadata-only checkpoint follows; use the latest branch tip in the verified bundle to resume. Root main/cc3097a and global hook/configuration remain unchanged.


## Resumed development — active assignments

Lead integrated independently reviewed specialist configurations eeebde3 and undoable project-bound clipboard model 66b293b in /tmp/cutlist-development. Root model tests23/23 passed. UI agent owns workspace and editor browser tests; specialists agent investigates discovery browser failure in separate worktree. Root AGENTS now reflects native workers, FFmpeg skill and authorized non-force Git pushes. UI-005/browser acceptance remains open: editor test reached line218 before ambiguous alert selector; discovery test stopped at line131 with ten benchmark sections. Authorized localhost access enabled the actual tests; neither test has passed yet. `next-env.d.ts` was restored only after checking it contained precisely the Next dev-server generated changes. Continue integrating reviewed UI, resolve test failures, test end-to-end, checkpoint, then commit and push reviewed verified work to existing origin without force.

ENG-005 UI integrated 2c1d9eb (agent888b384), independently reviewed by editor_next; UI agent independently reviewed model. Root model23, gesture13, playback14 and TypeScript passed. Real editor browser suite is running against authorized localhost; report actual outcome before acceptance. Separate clipboard_review is performing further read-only review. Specialists agent owns the discovery duplicate-key fix.

Real editor browser run passed clipboard scenarios and earlier alert selector, then failed auto-scroll cancellation at line285 (896 -> 1040 after Escape). UI agent investigating source. Independent reviewer found stale selection after undo; fix c104d89 integrated 5ac06ab and independently approved, real browser regression still pending. Specialist confirmed duplicate React sibling keys causing multiple discovery panels; fix/testing active. Do not mark browser milestone complete.

Autoscroll diagnostic: Chromium continued scrolling 672 to800 after Escape/mouseup, while monitored JS writes remained17. Test d279875 now asserts app animation writes stop, ghost removal and graph stability; independently reviewed. Full browser rerun active.

MED-005 IN_PROGRESS: reviewer identified possible caption replacement integrity issue (all cues out of source duration could invalidate existing caption block). Reproduction and isolated API fix/tests assigned to clipboard_review; do not assume confirmed until tested.

Browser rerun passed clipboard/stale selection/autoscroll checks but timed out at a later title because new test left playhead at 8s. Test restores playhead (31a9946); full rerun active. Discovery test progressed through exports/reopen/media/error checks after key fix but reports mobile horizontal overflow; specialist investigating.

MED-005 COMPLETED: actual API reproduced invalid caption replacement; reviewed fix cb355eb rejects empty frame-valid captions before DB update. Root focused API 2/2 passed; agent API7/7 passed; mixed cues remain valid. FFmpeg skill probed actual sample at115.15s. Editor suite advanced to conflict coverage and exposed browser-owned context setup; explicit context fix 404ff62 integrated, full rerun ongoing.

Discovery fix e42b18f independently reviewed and full isolated browser suite passed (sample, markers, caption/audio, exports, benchmark/batch, reopen, error, mobile320/390 themes). Lead viewed mobile screenshot and FFmpeg skill contact sheet/probe: 17.4s H.264/AAC 302x540, captions visible; no preview/export pixel parity asserted. Sample-only artifacts in ignored data/development-recovery/test-evidence/discovery-2026-12-01. Caption integrity fix separately reviewed and tested by specialist. Editor suite active; acceptance remains open.

Full root npm test passed 135 total (127 passed, 8 optional skips) in64.060s; raw log in ignored editor-2026-12-01 evidence. Real browser editor workflow exported an 8s 1280x720/30fps H.264/AAC file, passed isolation and earlier clipboard checks, then later locator problems delayed final full suite. UI agent fixes and reruns. Independent visual inspection found possible preview/export caption size/wrapping difference; matching-frame comparison assigned before making parity claims. Sample screenshots/export/contact sheet preserved in ignored editor-2026-12-01 evidence.

MED-006 IN_PROGRESS: same-frame0 comparison of the saved editor screenshot and FFmpeg skill export extraction confirmed caption preview/export size and wrapping mismatch (normalized preview glyph band ~41px vs export ~26px). Specialists assigned independent renderer fix/tests; preserve existing timing/overlap rules. Evidence editor-2026-12-01/export-frame0.png and editor-light.png. First milestone visual parity remains open.

ENG-005 COMPLETED for scoped copy/paste acceptance: real browser cases for buttons/shortcuts, guards, selection, undo/redo and overlap ran successfully, model23/gesture13/playback14 and typecheck pass, independent reviews completed. DEV-002 COMPLETED for config/instructions, without live custom-role invocation claim. Broader browser suite reached final assertion but caught target.closest on a Window event; guard integrated 1b7f8e3 and full rerun active. MED-006 caption preview/export size mismatch remains open; do not claim complete editor visual parity or phase completion.

Verified substantial milestone pushed without force to existing GitHub origin branch development/editor-reliability at 2384971. Inspected 27 changed paths and diff: no media/database files or common credential patterns; remote main remained cc3097a before push. Continue MED-006 parity work and editor browser rerun; phase2 not complete.

Full ordinary editor browser acceptance now PASSED exit0, including clip operations, canvas, export, recovery/conflict, isolation, caption boundaries and long timeline. UI-003/004/005 and QA-004 scoped criteria completed; isolated current production build passed. Evidence saved under ignored editor-2026-12-01. MED-006 same-frame caption size/wrap mismatch remains active; UI-001/REV-001 and complete milestone remain blocked on export parity and outstanding recovery review.

Passing editor browser acceptance and scoped status updates pushed as fast-forward to GitHub development/editor-reliability at6017f11. MED-006 visual parity remains active; do not mark first full milestone complete.

UI-006 IN_PROGRESS: editor_ui investigating genuine interrupted media import recovery via normal browser UI in isolated project; no result claimed. MED-006 specialist implementation/tests remain in progress; exact general caption/text parity is not assumed.

MED-006 scoped font-size/wrapping fix integrated 8ab7e2e, independent UI+lead review approved. Real-render and TTF metric tests2/2 pass (OpenCV/Pillow present), existing caption timing/overlap tests10/10 pass; agent API/media14/14 passed. Matching-frame preview/fixed export screenshots in ignored editor-2026-12-01 show improved sample size and wrapping. Do not claim universal parity: off-center/scaled titles, unusual Unicode/fallback fonts, escaping, shadow/line spacing and long-token behavior remain unverified. UI-006 interrupted-import browser investigation continues.

Caption sizing correction and scoped tests fast-forward pushed to GitHub development/editor-reliability at753fd66. UI-006 genuine interrupted-import recovery browser investigation continues; further off-center/scaled text parity is being investigated independently.

MED-007 IN_PROGRESS in /tmp/cutlist-text-wrap (development/text-wrap-parity), off-center/scaled text preview/export evidence and targeted fix if reproduced. UI-006 recovery investigation continues.

UI-006 COMPLETED scoped recovery test e0606cf; package script 8f33d97. Independent review approved; agent and root browser runs passed with isolated worker crash after32768/96044 bytes, UI download/keep/discard/reimport. Crash injected via real streaming API, not standard resumable UI upload; reimport used UI. Initial root rerun hit existing Next dev lock, then passed after stopping only our server. Logs in ignored editor-2026-12-01 evidence. MED-007 scaled text wrapping mismatch confirmed; investigation continues.

UI-006 verified milestone pushed to GitHub development/editor-reliability at7d767b1. MED-007 reproduced 200% title preview2 lines/export4; ASS scaling tags do not resolve ordering. Specialist implementing conservative explicit render-time rejection for risky scaled titles, preserving saved projects and short safe titles, with tests. No universal parity claim.

UI-007 IN_PROGRESS: editor_ui /tmp/cutlist-resumable-upload-browser, agent/resumable-upload-browser, tests actual interrupted normal chunk upload/reselect/reload. MED-007 specialist observed one browser autoscroll ghost assertion failure under parallel media load; isolated rerun active and clipboard_review independently investigates test race.

MED-007 scoped safety guard integrated 03a2869, root5/5 tests pass, independent review and real UI error check passed; agent caption10/editor media14/full browser pass. Risky scaled title export now gives clear remediation, preserves saved graph; guard may reject fitting narrow ASCII and all scaled non-ASCII. It does not implement universal wrapping parity. UI-007 real browser chunk interruption/reload/reselect resumed same upload and bytes; unhelpful network error being improved. Separate ghost-position browser assertion failed under concurrent load, passed alone; test race stabilization in progress, cause not conclusively established.

MED-007 scoped export guard pushed to GitHub development/editor-reliability at fa47da6. UI-007 actual interrupted normal chunk resume passed; network failure message improvement and browser assertion in progress. Ghost alignment test stabilization in progress in separate worktree.

UI-007 integrated browser test0bf7945, guidance c6889cb, npm command a038b89. Isolated browser verified interrupted chunk, reload/reselect, exact resumed bytes, cancellation and real server error; typecheck passed and independent review approved fetch-only catch. Root independent browser rerun pending; original files remain untouched.

UI-007 COMPLETED: root independently reran npm run test:editor:upload-resume exit0, confirming agent browser result and helpful network guidance; cancellation/server validation remain distinct. Added npm command a038b89. Agent and reviewer inactive; ghost-test stabilization remains active. Small free-port binding race in isolated test harness remains.

UI-007 complete and independently retested; upload recovery changes await milestone push. QA-005 is active in /tmp/cutlist-drag-preview-test (development/drag-preview-test-stability); independent review requested verifying ghost alignment after further scrolling, not merely its first appearance. MED-008 read-only preview/export parity investigation assigned to specialists. Lead owns documentation/integration.

UI-007 verified milestone pushed non-force to existing GitHub development/editor-reliability at ba911ae after reviewing changed paths and common credential patterns; bundle verified through ba911ae. MED-008 is investigating literal ASS punctuation changes; QA-005 stronger test in progress.

UI-008 editor_ui assigned an isolated proactive scaled-title export warning; exact guard parity and independent review required.

QA-005 completed: timeline auto-scroll ghost test now requires alignment across 80px additional scroll; focused isolated Chromium passed and independent UI review approved. Integrated 16c828e/053131c.

MED-008 completed: real preview/export text substitution fixed by safe ASS encoding, integrated c398a44. Root and independent reviewer each passed 5 actual-render tests; agent passed caption parity10 and editor media/API14. Literal punctuation and attack-shaped text checked; no universal glyph/Unicode/wrap parity claimed. UI-008 remains in progress.

MED-009 assigned to clipboard_review: persist adversarial actual-render punctuation/injection regression in an isolated worktree; independent reviewer already probed representative cases.

MED-008 and QA-005 milestone pushed non-force to GitHub development/editor-reliability at 60d892d after path and credential-pattern checks; durable bundle verified at same commit. UI-008 and MED-009 continue independently.

MED-010 assigned to specialists for a separate real-media investigation of the next common preview/export mismatch.

MED-010 active: a real 10fps source with in-point 0.033s previews its first frame but exports the next 0.1s frame. Bounded long-recording seek solution and real-media tests under investigation; do not claim frame parity for arbitrary source frame rates.

MED-009 completed: adversarial real-render regression independently reviewed and integrated f152d51; agent and root passed one test/six subcases. UI-008 agent commit 2643ed0 awaits independent review. MED-010 in-point frame issue investigation ongoing.

UI-008 completed: selected-title advisory mirrors render guard, with persistent polite live region; independent review approved. Lead and agent cross-language checks, TypeScript and isolated browser test passed; no actual screen-reader test claimed. Integrated 6eb0a01/1ba342e.

UI-008 and MED-009 pushed non-force to GitHub development/editor-reliability at d242dfe after changed-path and common credential-pattern checks; durable bundle verified through d242dfe. MED-010 source-frame seek investigation continues.

UI-009 assigned editor_ui: project-wide actionable title warning independent of current selection, in an isolated worktree; MED-010 source-frame fix investigation continues separately.

UI-009 completed: project-level actionable title warning identifies visible affected titles from any selection. Integrated b77f365; independent review and agent/lead TypeScript and isolated Chromium tests passed; no screen-reader test claimed.

UI-009 pushed non-force to GitHub development/editor-reliability at 0347123 after path and common credential-pattern checks; durable bundle verified through 0347123. MED-010 implementation and media regression review ongoing.

MED-010 review: pre-existing audio delay may be collapsed when source audio stream begins later than video; reproduction and fix/rejection requested. Long-GOP decode pre-roll may exceed the requested seek margin. No general A/V parity claim.

MED-010 unverified WIP eab3f0b is preserved in verified recovery bundle on development/preview-export-investigation; do not integrate before delayed-audio test and independent review. Agent continues in /tmp/cutlist-preview-export-investigation.

QA-006 independent real Chromium measurement: delayed-audio synthetic MP4 silent .1–.4s, first tone .510s (AAC stream start ~.479s; ~21ms measurement granularity). Confirms expected preview behavior; not all browsers tested.

MED-010 completed scoped fix: frame selection around source in-points and leading audio-stream delay corrected. Integrated 4bccc14/637b205; independent review, root 5 focused real-media, 14 media/API, 10 caption timing tests all passed. Synthetic VFR and delayed-audio fixtures documented. No guarantee for discontinuous/negative PTS, all codecs or long GOP decode costs.

QA-007: editor_ui and clipboard_review independently examine concrete remaining first-editor acceptance blockers after MED-010, with no source ownership; lead owns integration and checkpoints.

QA-007 completed: UI-010 tests real MP4 upload through first milestone; MED-011 investigates suspected video/text/caption stacking divergence, currently source-level only. Agents use separate worktrees. MED-010 pushed to development/editor-reliability at ab9f019.

MED-011 real browser/export checks refuted the suspected stacking mismatch for three tested overlap cases: captions over video and titles over captions match in preview/export. This establishes these cases only; reusable regression in progress.

UI-010 completed: full actual Chromium editor workflow passed with bundled MP4 upload and matching SRT (plus exact bytes, preview, edit, reopen, export and later sample-button cases); independently reviewed and integrated e47480f. Browser log and generated sample export saved as ignored recovery evidence. No universal visual parity claim.

QA-008 assigned editor_ui for targeted first-milestone preview/export evidence assessment; MED-011 separately builds overlap regression.

UI-010 acceptance test pushed non-force to GitHub development/editor-reliability at 8b7e7ea after changed-path and common credential-pattern checks; durable bundle verified through 8b7e7ea. MED-011 and QA-008 continue.

MED-011 completed: suspected stacking issue refuted; three actual Chromium/export comparisons with distinct upper footage passed in both agent and lead isolated runs, independently reviewed; regression integrated 57e0826. Caption-over-video, caption ordering and title-over-caption only; no universal pixel parity claim. QA-008 boundary comparison in progress.

Added npm commands for focused frame-seek, title-warning and layer-order regressions (95164fd); title-warning command independently passed.

MED-011 layer regression and focused test commands pushed non-force to GitHub development/editor-reliability at 934dd96 after changed-path and common credential-pattern checks; bundle verified. QA-008 boundary comparison remains active.

QA-008 WIP 8035a36 is in verified bundle under agent/milestone-frame-parity; test not yet passing and must not be integrated as verified. Actual cut-boundary/media measurements and final rerun pending.

QA-008 completed: agent and independent reviewer real browser/export test passed synthetic frames29/30, source reorder, zoom witness, title/caption box edges <=2px at320x180, observed max RGB25/255 under fixture tolerance32, and audible inserted music RMS .0182. Integrated 82a6aea; evidence is scoped, not whole-frame/sample-accurate or universal.

Strict milestone review found narrow evidence gaps: UI-011 verifies close/fresh-page project reopening; MED-012 compares actual caption animation onset. QA-008 passed scoped cut-boundary browser/export tests; no universal parity claim.

QA-008 synthetic cut-boundary regression pushed non-force to GitHub development/editor-reliability at 686ed5e after path and common credential-pattern checks; durable bundle verified. UI-011/MED-012 continue.

UI-011 source-reviewed test b6821a9 is in verified bundle; full browser run is in progress and has not yet passed.

UI-011 completed: full isolated Chromium workflow passed closing original editor page and reopening saved project in a fresh page in the same browser context, graph equality/visible clips/playback/export. Independently reviewed, integrated 2d0b7fc; this is not a browser or worker restart test.

UI-011 fresh-page recovery acceptance pushed non-force to GitHub development/editor-reliability at 3aa6ddd after path and common credential-pattern checks; durable bundle verified. MED-012 caption onset comparison active.

MED-012 WIP 4515f4a preserved in verified bundle on development/caption-onset-investigation; automated test has not yet passed. Chromium paused-seek may return stale frames; use sequential decoded export as oracle.

MED-012 completed: agent and independent reviewer passed normal/trim/section caption-onset browser vs sequential export test; bounds <=8px at1280, sampled centered ASCII cue. Integrated 1cccec7/5ff7919. npm run test:editor:caption-onset requires optional OpenCV (cv2) in .venv; no universal rendering guarantee.

QA-009 phase gate: lead running full Python regression; editor_ui and clipboard_review independently assess first milestone against actual tests/limitations. UI-001/INT-001/REV-001 remain unchanged until evidence is reviewed.

QA-009, UI-001, INT-001 and REV-001 COMPLETED for the scoped first local-editor milestone; 153 Python tests (145 pass/8 optional skip), focused editor suites, TypeScript, build and two independent reviews passed. Phase3 BLOCK-002 now active in a narrow block increment; broad phase2/SaaS not complete.

Phase3 shared contract: grayscale v1, no parameters, free visual block on video tracks (video/image), clip duration; applies to media only, captions/audio unchanged. editor_ui owns frontend registry/model/preview and tests; specialists owns Python validation/render and media tests, separate worktrees. Both raise compatible distinct block cap 3→4. Independent preview/export comparison required before exposure acceptance.

Scoped first-editor milestone and MED-012 pushed non-force to GitHub development/editor-reliability at ba52e10 after path/credential checks; bundle verified. BLOCK-003 frontend /tmp/cutlist-grayscale-frontend and BLOCK-004 renderer /tmp/cutlist-grayscale-render in progress.

BLOCK-004 backend grayscale agent commit 8db72ce preserved in bundle, 4 focused/29 existing tests passed; review and integrated browser/preview parity pending. Do not expose partially integrated feature.

Grayscale frontend/backend reviewed and integrated f7e239d/d61eab2. Root targeted model3, actual media4 and TypeScript passed; each agent reviewed the other side. Browser/export QA e2cb134 is running separately; BLOCK-003/004 remain TESTING until it passes.

BLOCK-003/BLOCK-004/QA-010 completed: Black & white block applies to video/image media only with declarative v1 empty parameters, undo/redo and serialization. Frontend and backend independently reviewed; root unit3/media4/TypeScript passed, agent and independent reviewer browser/export regression passed (synthetic blue preview RGB18/18/18 vs export17/17/17; yellow caption preserved). Separate RGBA rendering tests pass; single browser fixture is not universal parity. Integrated d61eab2/f7e239d/6e345f5. BLOCK-002 remains active for later block categories.

Grayscale milestone pushed non-force to GitHub development/editor-reliability at f04a7d4; verified bundle includes it. BLOCK-005 visual clip fade is in contract investigation by UI/media agents (no implementation yet); QA-011 separately investigates a concrete reliability issue.

BLOCK-005 implementation underway: visual-fade v1 has integer frames 1–300 (default 9); on clip-local frame n of D, F=min(frames,D/2), alpha=min(1,(n+.5)/F,(D-n-.5)/F). One frame stays opaque; source alpha is multiplied, captions/audio untouched. Agent prototype found FFmpeg needs 1/90000 timebase for half-frame phase; not yet integrated or independently verified. UI worktree /tmp/cutlist-visual-fade-design, media /tmp/cutlist-visual-fade. Their source ownership is disjoint.

QA-011 reproduced EXIF-oriented JPEG geometry mismatch in Chromium versus real export; MED-013 assigned to clipboard_review for focused repair in /tmp/cutlist-image-exif-orientation (agent/image-exif-orientation). Agent coordinates renderer edits with the fade worker; no fix or test pass is claimed yet. Next: review both changes, verify real preview/export parity and preserve work in the recovery bundle.

BLOCK-005 backend agent commit 6745bee is in the verified recovery bundle, branch development/visual-fade-investigation. Agent reports 3 focused and 33 existing render tests passing; integration, independent review and actual browser/export comparison remain pending.

BLOCK-005 frontend 66fc8b7 and backend 6745bee integrated into local clone as fe9a42c (including 7b0b8c6), copied into root after checking it matched the base, and remain under test. Frontend independent review found no blocker. Lead's frontend unit4, grayscale3 and model23 passed; media and browser tests pending. No completed milestone or push yet.

Lead's independent fade renderer3 and TypeScript checks also passed; independent backend review found no blocker. specialists is preparing a real browser/export parity regression; editor_ui is preparing a separate settings/undo/reopen browser regression. MED-013 synthetic all-orientation/mirror tests passed in agent worktree; cancellation/error paths and independent review still pending. Neither task is complete yet.

Fade browser/export QA WIP c847093/ccd397e on development/visual-fade-browser-qa in /tmp/cutlist-visual-fade-browser is preserved in the verified bundle. Test has not run or passed; do not treat those commits as verified.

MED-013 agent commit 8f8e899 integrated in local clone as 8266926 and copied to root after base check. Lead independently passed all four synthetic orientation/error/cancellation tests; agent additionally passed 18 existing tests and a standalone Chromium-canvas/export diagnostic for orientations 2/5/6/7. Independent code review and a persisted full-editor browser regression remain pending. Each used image is reprobed with a 30s timeout; cancellation is checked between probes, not during one.

First fade browser/export run reached export but decoded 31 frames for a 30-frame timeline; it failed and remains under investigation. A smaller direct renderer case had 30 stored frames with regular PTS, so it does not resolve the browser fixture. Preserve the failing output and inspect actual timestamps and passthrough decoding before changing assertions.

MED-013 independent code review found no blocker. clipboard_review is adding a persisted full-editor preview/export regression for rotated and mirrored synthetic JPEGs; code integration remains under test. Non-JPEG browser variants and many-image export performance remain unmeasured.

Fade settings real-browser regression passed in agent's isolated worktree and was independently reviewed: valid/invalid values, atomic undo/redo, Escape, lock and track compatibility, fresh-page recovery. Agent f5f4dd3 integrated as 90ed058; log saved under ignored recovery evidence. Fade export parity still failed pending investigation.

Fade frame-count investigation: ffprobe of the original browser export shows 30 stored frames, continuous 1/30s PTS, 1s duration; FFmpeg default output sync generated the extra decoded frame, passthrough decoding returns 30. Corrected test will assert stored timestamps and use passthrough; it has not yet passed.

MED-013 full-editor EXIF browser test WIP 5de5b45 on agent/image-exif-browser is preserved in the verified bundle. It has not run; do not treat the test or issue as completed yet.

BLOCK-005 layered fade browser/export QA df1e78a passed in agent's isolated worktree: 12 matched sampled frames, including section boundaries, lower image, yellow caption, saved settings and 30 stored PTS. Integrated final test as b21ced0; independent review and lead rerun pending. Synthetic test decodes ~83MB raw RGB and is not a long-stream benchmark.

BLOCK-005 COMPLETED: lead independently reran the layered fade browser/export test successfully (sampled frames 0,1,9,10,11,14,15,21,22,23,28,29); controls browser passed and both sides and the final parity test were independently reviewed. BLOCK-006 investigates cross-dissolve contract only in /tmp/cutlist-cross-dissolve on development/cross-dissolve-investigation; no transition implementation exists yet. MED-013 independent browser test is being strengthened to verify persisted asset-row equality after export.

MED-013 COMPLETED: updated full-editor EXIF 5/6 preview/export regression passed in agent and independent lead runs with stale project and asset dimensions, saved graph, asset-row and source-byte integrity checks. All eight synthetic JPEG orientations passed worker rendering tests. Added one decoded probe per visible image at export; cancellation can wait up to one 30-second probe and other image/browser combinations are unverified. BLOCK-006 contract research is active in separate UI/media worktrees; no cross-dissolve is shipped.

Post-milestone production build passed and full Python regression passed 164 tests (156 passed, 8 optional model skips; log in ignored recovery evidence). BLOCK-006 contract research identified a safe narrow first scope; agents now implement hidden model and server validation in separate worktrees. Export must reject nonempty transitions until preview/render implementation is complete. No transition UI or working transition is claimed.

Fade and image-orientation milestone pushed non-force to existing GitHub branch development/editor-reliability at e91903e after diff, changed-path and credential-pattern review; no changed media files found. Verified recovery bundle includes the milestone. Cross-dissolve work continues in isolated agent branches and is not included in that push.

BLOCK-006 safety gate: model-only transitions cannot be integrated merely with an export guard. A persisted, imported or recovered nonempty transition graph would otherwise preview as a hard cut without a removal control. Keep both agents' foundation commits isolated until loading/recovery explicitly reject unsupported transitions safely or matched preview and removal exist; preserve downloadable recovery. Client/server contract, resource bounds and tests still under review.

BLOCK-006 review: proposed bottommost-visible visual transition flattens each source against the opaque project background; synthetic FFmpeg section-split experiments passed, but no browser/export transition exists. QA found client/server edge differences in Unicode ID length and numeric JSON representation, now being aligned. Agent benchmarks of a synthetic 10,000-clip graph are validation-only, not editing or media throughput. Public save and client recovery/load gates are being implemented in isolated branches.

BLOCK-006 backend WIP 35a1e85 in development/cross-dissolve-investigation is in the verified recovery bundle, not integrated. Agent reports seven targeted validation/save/export-guard tests passed. It rejects nonempty transition graphs at save and export, pending verified client load/import/recovery protection; legacy projects remain supported. UI admission tests still running.

BLOCK-006 frontend model WIP 5b61e25 on agent/cross-dissolve-ui-assessment is also in the recovery bundle and not integrated. Browser tests for a separate admission/recovery guard are in progress. Agent reports backend WIP plus existing focused media suites passed 43/43; independent verification and client safety gate are still required.

Backend WIP follow-up e29ba1f avoids interval-index overhead for old transition-free graphs; agent reports focused 7/7 and it is included in the verified bundle. Client admission gate is being tested, including downloadable draft recovery and clear unsupported-project handling; QA review is active. None of this WIP has been integrated or pushed.

Client admission WIP eaa99f0 follows 5b61e25 and is in the verified bundle. Agent reports model6, legacy23, fade4, TypeScript and real Chromium load/switch/media-response/recovery tests passed; the rejected draft remains downloadable and server graph stays intact. Independent final client review and integrated testing remain pending; no transition functionality is exposed.

BLOCK-006 guarded foundation independently reviewed and integrated in the writable clone as 2d225f9 (backend c5e6eaf/9421a0c, frontend 33a6c35/2d225f9); bundle refreshed. Lead and QA independently passed model6 and server7; lead's TypeScript and browser admission/recovery test passed. QA final integrated review is pending before copying into root. Actual preview and renderer development has started from this guarded base in /tmp/cutlist-dissolve-preview and /tmp/cutlist-dissolve-renderer; public gates stay in place until preview/export/removal are verified.

QA found Project JSON remains enabled after a rejected initial project load and can download the empty default graph. clipboard_review owns a narrow button-disable fix and browser regression in its isolated integration-review branch; do not copy the foundation to root before fixing this. Preview and renderer agents avoid that navigation section.

QA recovery fix 2b18a07 integrated as 961cbdd, independently reviewed and lead/agent browser tests passed. Guarded foundation was copied to root only after checking every source path against e91903e; nonempty transitions remain blocked in normal preview/save/export and no control is exposed. Actual preview/renderer development continues in separate branches; foundation is not completion of BLOCK-006.

Actual dissolve WIP checkpoints 362f165 (internal renderer) and b70115a (preview) are preserved in the verified bundle. Agents report renderer4 actual FFmpeg and preview3/legacy14/TypeScript pass, including synthetic VFR preroll, short transition, transparent image, audio/caption hard cuts and section splits. These are unintegrated WIP, not browser/export parity; independent reviews and real integrated test are required before exposing the feature.

An agent accidentally cherry-picked renderer WIP into the integration checkout while preparing a harness; it was included in the push as 6688bf6. Public export remained gated. Non-force corrective revert 24bc7ba was pushed immediately; its resulting tree matches verified foundation a52fcd1. Original WIP remains on its isolated branch and in the recovery bundle. Agents must never write to the shared integration checkout; future pushes use an explicitly verified commit hash to avoid a moving HEAD race.

Renderer WIP 659f577 is now in the verified bundle: agent reports six focused FFmpeg tests, including combined outgoing effects and the eight-decoder limit. The separate test-only browser/export harness is being prepared in /tmp/cutlist-dissolve-harness; its admission bypass must never be copied to shipped source. A standalone Chromium CSS witness retained caption pixels through opacity changes; full editor/export parity remains pending.

Renderer test follow-up 9e791b2 is bundled and makes the resource-cap/export-gate tests run even without optional OpenCV; agent tested both with cv2 absent. First isolated browser/private-render harness passed six synthetic frames (20,21,24,27,29,30), transparent letterboxed incoming, upper layer, outgoing caption, section splits and 60 sequential stored PTS. Preliminary only: incoming video/audio/caption seam, source integrity and harness cleanup coverage are being added. Public gates remain in place.

Expanded isolated harness WIP 8a670da on agent/dissolve-browser-harness is bundled but has not run; it adds video/audio/caption seam, source-byte and cleanup checks. clipboard_review is implementing an unmounted accessible control separately in /tmp/cutlist-dissolve-controls; specialists is measuring a small synthetic 1080p render, not long-stream performance. Do not copy the harness-only admission bypass into product code.

Experimental 1080p performance: one synthetic 2s output from a 3s H.264 source on i5-1335U took 3.704s hard cut and 3.696s with a nine-frame dissolve; both had 60 frames at 30fps. Largest individual child peak RSS was 362,876/363,264 KiB, not combined concurrent memory; single short runs do not establish speed difference, 8GB suitability or long-stream throughput. Script saved in ignored recovery evidence. Expanded browser harness is running; incoming-caption export witness still to be added.

Expanded experimental browser/export harness 0c4f904 passed per agent and is bundled: synthetic 320×180 image/video, transparent letterboxing, higher layer, stored frame PTS, A/B caption pixels at seam, B element continuity, export 440/880 Hz witnesses and source-byte preservation. The test bypasses admission solely in an isolated copy; it does not expose or verify the normal workflow. Independent review and rerun pending. Unmounted control WIP 1f56609 is bundled; TypeScript/syntax pass, real browser test pending.

Unmounted control WIP 1f56609/a38547f passed its agent's real Chromium keyboard, validation, lock, undo/redo and disclosure test and independent source review; it is bundled, not exposed. Lead is independently rerunning the experimental parity harness. UI agent is addressing delayed incoming decoder readiness before combining preview/control in a separate rollout branch; public save/preview/export remain gated.

Lead independently reran the experimental parity harness successfully at sampled frames 20/21/24/27/29/30 and video/audio/caption seam. This remains a test-only admission bypass with 320×180 synthetic fixtures and sampled tolerances, not the normal editor workflow. Incoming-decoder readiness and full public-path acceptance remain outstanding.

Next isolated work: editor_ui implements a hold/status for slow incoming decoder readiness; specialists prepares backend rollout and actual API/export tests in /tmp/cutlist-dissolve-api, development/dissolve-api-rollout; clipboard_review builds an unconnected seam-drop planner in a separate branch. Gates in root remain unchanged. No public dissolve is complete until these pieces, save/export and normal browser use pass together.

Decoder-readiness WIP 686885a is preserved in the verified bundle; agent reports playback helper and TypeScript checks pass, while deterministic delayed-load/cancellation browser coverage is still pending. It holds at the transition and retains the outgoing picture until the incoming media is ready, rather than claiming seamless playback. Seam-drop planner worktree /tmp/cutlist-dissolve-drop-planner, branch agent/dissolve-drop-planner, remains unconnected.

Delayed-load test WIP a93a4f9 is bundled, not yet passed. UI agent identified that a stalled animation frame can jump across an entire short transition before readiness begins; an indexed start-frame clamp and regression are being added. Public feature remains gated.

UI WIP aedabb9 adds the indexed transition-start clamp; agent reports playback4 and existing playback14 plus TypeScript pass. Its initial delayed-load browser test failed waiting for the buffering status and is being diagnosed; no browser pass is claimed. Pure seam-drop planner WIP 1ac94f9 is bundled, with agent-reported six focused tests and TypeScript pass; it remains unconnected and independently reviewed status is pending.

UI rollout assembly WIP 78a3f78 on agent/dissolve-rollout and backend rollout WIP 123ca5e on development/dissolve-api-rollout are bundled, isolated and not ready to expose. Agent reports an initial real ASGI save/reopen/async-export pass before cleanup; cleaned rerun pending. UI delayed-load failure remains under investigation. Root and remote retain protective gates.

Backend agent reports cleaned rollout 12 focused API/FFmpeg tests passed, including ownership, invalid graphs, snapshots and source integrity; another exported-download owner check is being added. Seam planner 1ac94f9 passed a second agent's independent tests/review and remains unconnected. UI review identified stale imagery when seeking within a ready transition; agent is adding generation-safe rearming and browser coverage before rollout.

Backend rollout a1e1412, including cross-owner download denial, is bundled and independently source-reviewed without a backend-specific blocker; it must only integrate with matching preview/controls and verified older-client behavior. QA also requested tests for outgoing/music audio pause/resume, cached images, one-frame boundaries, and late asynchronous playback rejection after seek/unmount. Chained-dissolve actual-render regression is being added separately.

Readiness follow-up f70071b is bundled; agent reports generation/target-frame guards, paused-seek rearming, and stale play-promise rejection suppression. Prior delayed browser test also lacked the workspace cookie; harness was corrected. No delayed-load browser pass is claimed yet.

Backend WIP 8d3011f is bundled and agent reports all 90 synthetic frames/PTS passed across chained 9-frame and 1-frame dissolves with six unrelated upper-layer boundaries; independent review pending. QA flagged a potential normal-playback regression in f70071b: clearing a play-promise guard on every frame effect may discard a valid delayed rejection. UI agent is treating this as a blocker and adding intent/node identity coverage.

QA found 8d3011f's initial frame colors too similar for its tolerance; strengthening exposed repeated frames in a 30fps FFV1/Matroska reference. Cause is under investigation (source timestamps, renderer sampling and decoder synchronization); do not claim frame continuity for that fixture. UI follow-up 51ef4e3 is bundled and agent reports rearming on source/range changes and play-intent/node guards; browser evidence is pending.

MED-014 is a confirmed existing renderer issue: generated 30fps FFV1/Matroska frames at millisecond PTS are distinct, but `fps=30:round=up` repeats one in actual export. A different FFmpeg rounding mode produces the distinct frame in isolation; changing it safely requires browser/source-frame comparison and prior CFR/VFR seek regressions. Specialist investigating separately; no fix claimed. Readiness review found follow-up source addresses prior issues, but behavioral coverage remains incomplete.

MED-014 correction: the observed repeat is confirmed, but it is not yet established as a rendering defect: a nominal 2/30s sample precedes the source frame timestamp 0.067s. Blind `round=near` failed existing 24fps and 29.97fps seek tests, so the trial is not accepted. Related Chromium comparison is pending; retain current verified rounding until evidence supports a safe fix.

MED-014 Chromium comparison (lead, authorized local browser): FFV1 MKV cannot decode in Chromium (error 4); H.264 MKV and MP4 with identical millisecond PTS both show green at 0.066 and 2/30s, then blue at 0.067/0.068s. This matches existing export's prior-frame selection at the sampled boundary. Do not change rounding on nominal index assumptions; specialist is replacing the invalid nearest-frame oracle with timestamp-aware high-contrast regression.

Corrected chained regression 77f29cc passed per agent and independent source review; it compares all 90 synthetic frames to source PTS and rejects intentionally shifted references. It remains in isolated rollout. A standalone non-transition H.264 regression is being built in /tmp/cutlist-millisecond-pts on development/millisecond-frame-pts. Expanded readiness harness ae7b97f is bundled and running; its prior run passed rapid seek but stopped at a test selection/seek setup error, so no full pass yet.

MED-014 COMPLETED as an investigation: standalone non-transition regression b186711 independently reviewed and passed by agent and lead, integrated as 7bd6cff. It checks 90 output frames against source PTS for synthetic H.264 Matroska reused ranges and section boundaries; agent also passed existing 10/24/29.97/60fps seek tests. Chromium H.264 evidence covers one boundary; FFV1 is unsupported there. No production rounding changed.

MED-014 regression and integration safety instructions pushed non-force to development/editor-reliability at exact commit fd86448 after changed-path/credential scan; bundle verified. UI readiness remains isolated and gated; its latest test run passed same-interval seek and source-trim before a test context inherited an unsaved draft, which is now corrected and rerunning.

Independent readiness review found a remaining rollout blocker: incoming video can stall after its first decoded pre-roll frame, while the wall-clock playhead and other audio continue. Initial-load tests do not establish ongoing stall handling or changing-frame paint/audio alignment. UI agent is adding handling and behavioral coverage; no public dissolve is enabled. QA confirmed rollout branch includes the earlier unloaded Project JSON fix.

Readiness harness passed rapid same-interval seeks, source trim, initial hold/resume/pause/seek-away/error and current-playback delayed rejection; pause/resume stale rejection failed and remains under investigation. Ongoing incoming-video stalls remain unimplemented. QA is scaffolding an honest normal-interface click/save/reopen/export test in /tmp/cutlist-dissolve-public-acceptance (agent/dissolve-public-acceptance); drag acceptance waits for actual wiring. Backend isolated 13/13 API/media/validation tests passed on second review. All gates remain in root and remote.

Public acceptance scaffold be321d0 is syntax-checked, unrun and bundled; it uses normal UI/API without injection or gate bypass, and must not be integrated as a passing test. Actual drag-to-seam remains unimplemented. Keep protected root/remote gates until readiness, UI, backend and real public workflow are complete.

UI ongoing-stall handling WIP 912b3df is bundled; agent reports TypeScript pass only. Its browser test and independent review are pending. Pause/resume delayed-rejection test failure may be a test timing issue and is not yet classified; do not claim readiness or release.

Readiness independent review found no definite blocker in WIP 912b3df but identified seam-edge/one-frame delayed stall coverage, actual network/hardware stalls, painted-frame oracle and unrelated-media stalls as open limits. Latest harness 7e06711 fixes an invalid fixture; full run remains pending. Public acceptance scaffold 6b5b788 adds moving-marker checks but remains unrun. clipboard_review is building an isolated seam-drag adapter in /tmp/cutlist-dissolve-seam-drag; editor_ui continues readiness testing. No gates removed.

Harness 7e06711: agent reports sampled parity and four initial-delay cases passed; a simulated mid-playback stall froze timeline/audio but did not resume after canplay within 10 seconds. Deterministic stale-play tests were not reached. The incoming-only handler also drops its lease at the seam; a broader active-media buffering contract is under investigation. These are blockers, not completed tests. Lead separately generated and decoded the public-test synthetic media successfully: 60 frames and moving marker centroids 175.5/189.5 at frames 58/59; full browser acceptance remains unrun. Seam-drag session WIP c535fb0 is bundled, with four agent-run tests passing; not wired. specialists now investigates independent AI-002 discovery-to-editor backend integration in a separate worktree.

AI-002 isolated worktree /tmp/cutlist-discovery-editor (development/discovery-editor-foundation, base fd86448): discovery media expires and cleanup may race, so editor assets must become independently owned; agent is investigating a bounded, owner-checked transfer primitive. No endpoint is exposed. Drag WIP c99889e adds an unmounted adapter (agent typecheck passed, browser/review pending); preview WIP e423f9b adds an unconnected indexed preparation-boundary helper (agent playback test/typecheck passed). Both bundled. Lead executed old e91903e validator against a legacy graph and graph with transitions: legacy accepted, unknown track field rejected without mutating original; this is model-level evidence, not a full old-client browser test.

AI-002 isolated primitive d3a62fd passed eight agent-run real-media/security tests and independent source review; no route or UI is exposed. Hard links survive source unlink but share an inode, so in-place modification remains an unresolved immutability risk; specialist is checking and addressing it before route work. Drag harness 0880b7a initially failed startup because its synthetic URL was invalid; lead stopped only its own server, agent corrected fixture/startup diagnostics in 7f2a66f, rerun pending.

Isolated readiness harness 4c955a8 / preview 9894919 passed per UI agent: sampled parity, delayed loads, paused seeks/trims, simulated moving-video mid-stall resume/seek-away with video/music held, current/stale play rejection, and cached one-frame image seam. Simulated events are not real network/hardware evidence, and post-seam ordinary-media buffering remains a blocker. Unconnected coordination helpers 114aa57/e4a5718/5995c3d have agent-passing unit/TypeScript checks; lead independently passed the earlier boundary test. Gates remain closed.

Lead reran corrected isolated drag harness 7f2a66f in Chromium: keyboard callback, native drag/drop, undo, invalid feedback, cancellation, autoscroll and stale-graph cases passed. Production lane composition and the keyboard action remain unimplemented; no gate changed. Agent/lead independently passed drag planner/session tests. Coordinator helper 5995c3d independently source-reviewed by QA and specialist; it is unconnected and does not itself coordinate decoders. QA is starting a separate actual-media buffering regression, with worktree path to be confirmed.

Ordinary active-media buffering QA worktree confirmed: /tmp/cutlist-editor-active-buffering, branch agent/editor-active-buffering-test, based on fd86448.

Independent lead rerun of 508f422 did not pass: sampled preview/export frames and four initial delayed-load cases passed, but pause-after-preparation assertion failed because pause did not occur inside the dissolve (line 181). Agent earlier reported a full pass; failure is being classified as test timing versus product behavior, with no independent full pass claimed. QA has authored syntax-checked but unrun actual byte-range stall WIP b8b0ab3 in /tmp/cutlist-editor-active-buffering; current product expected to fail hold assertions. Controlled 70 ms drift test WIP a5ef1b0 is separately preserved and requires a negative-control run.

Lead ran actual-byte-range QA WIP 9c3e46f: all six scenarios timed out before Play at the readyState>=2 prerequisite. The editor preloads metadata, so this is fixture setup failure, not evidence about active buffering; QA is adjusting it. Browser test stopped its own temporary processes normally. Agent coordinator WIP 3d6375a adds an unmounted participant lease reconciler; agent reports five focused cases and TypeScript pass, real media adapter still absent. Discovery transfer WIP 8a34290 uses separate reflink/copy inodes; 12354ca adds lifecycle coordination but remains untested.

Development documentation checkpoint committed and pushed non-force to development/editor-reliability at 14e86bd63b116e86011cd31575aea4894141b4da after staged-file credential/binary scan; it contains no experimental implementation. Bundle remains the recovery source for isolated WIP branches.

Coordinator 3d6375a independently reviewed and unit-tested without a concrete lease issue; browser-media integration remains absent. A scoped corrective-seek negative control ab9d88f failed at the intended paused source-time assertion when the correction was disabled in the disposable copy, after earlier checks passed; positive run pending. UI is building an unmounted adapter in /tmp/cutlist-media-clock, branch agent/media-clock-adapter. Revised actual-byte test fa14191 requires metadata only and records native wait frame; rerun pending. AI-002 ASGI cancellation test hang reproduced even with trivial asyncio.to_thread shutdown in this sandbox; specialist is using a dedicated bounded executor and timed async polling, and reports one focused cancellation test passed; full suite pending.

UI agent reports controlled-drift harness ab9d88f passed fully: the scoped negative control failed specifically at the intended paused-source-time check with correction disabled, and the positive implementation passed; not yet independently rerun. Revised actual-byte QA test fa14191 is running: early video cases report INCONCLUSIVE because Chromium has readyState 0 with partial 28,000/34,592-byte responses; it has not established active-stall behavior. AI-002 lifecycle suite remains unverified after an ASGI hang; agent is diagnosing with bounded timeouts and a dedicated executor.

AI-002 final candidate 9ef1c04 independently passed all 17 real-media/ASGI tests by agent and lead; response follow-up 59ab487 passed 18/18 per agent. Independent QA then reproduced a release blocker: repeatedly cancelling the request task interrupts cleanup, releasing an admission slot before its background worker finishes, allowing the two-worker queue bound to be exceeded. Specialist is fixing it in the follow-up worktree; neither candidate is integrated. All six revised real-byte buffer cases remained inconclusive at metadata readyState 0 under partial responses; no active stall evidence. Media-clock WIP 647dff2 addresses initial adapter retarget and per-new-lease timeout feedback but is unmounted and requires review.

Further independent AI-002 review reproduced a FIFO source hang: opening a named pipe read-only blocks before regular-file validation while holding the discovery guard. This requires local filesystem tampering but can also delay shutdown. Specialist is adding nonblocking safe open and a no-writer regression alongside the repeated-cancellation fix. Do not integrate the earlier candidates.

AI-002 backend increment integrated as d18242c196b4ccd078bb9b64b1e97904b380f08f and pushed non-force to development/editor-reliability after staged-file credential/binary scan. Scoped real-media tests: candidate 20/20 independently passed agent and lead; integrated suite 34/34 including existing editor API/render passed. QA independently reproduced both blockers against fixed candidate 5a58be5: writerless FIFO rejected promptly and double cancellation retained its slot until worker completion. This endpoint copies/reflinks owned unexpired completed discovery video into independent editor storage and returns project plus asset ID; it has no editor UI, caption transfer or suggested-range insertion. Cancellation already inside the serialized commit may leave a saved asset visible on reload; probing/reflink cancellation is cooperative. AI-002 remains IN_PROGRESS. Specialist next owns unexposed transcript/range contract in /tmp/cutlist-discovery-editor-ranges.

Media-clock adapter ea52f42 remains unmounted; specialists reviewed its terminal-frame case, QA independently verified repeated waits no longer extend timeout. Real-byte test 59e7036 now generates a larger 20s synthetic fixture; only syntax/FFmpeg fixture generation checked, one-case browser diagnostic is pending.

Actual-byte regression single-case run (lead, larger synthetic video, QA WIP 59e7036) established a real current-editor defect: Chromium emitted native waiting at project frame 336 and the playhead advanced to 355 while response bytes remained held. No application fix is integrated yet; retain this as a failing regression for normal workspace coordinator work. UI adapter harness 66946d6 is authored and unrun. Pure discovery cue/range helper f4c61ea is unconnected, agent reports 4/4 tests; independent review and integration-bound validation pending. QA is also starting a separate unmounted frontend import component against d18242c, owned files only.

UI agent reports unmounted native adapter harness 66946d6 passed delayed initial loading and user pause using three actual media elements; sampled times .559/.559/.481s. It does not establish mid-playback native stall or normal workspace behavior. Independent pure conversion helper review found no core issue in narrow scope, but QA flagged very large integers potentially raising OverflowError and empty vs absent clip captions being indistinguishable; specialist checking before integration. Frontend import control worktree /tmp/cutlist-discovery-source-control, branch agent/discovery-source-control, owns new component/tests only; not mounted.

Standalone clock harness 3725e3f independently passed by agent and lead with synthetic native withheld video bytes: waiting at frame 55, clock held 55 and resumed 56, plus delayed initial loading/user pause. This is not the editor. UI now owns workspace integration 80e1daa in /tmp/cutlist-active-media-integration, agent/active-media-integration; source review notes paused timeout and premature ended require tests/fixes, and actual normal-browser regression pending. Source import UI WIP 4ebcc7b independently browser-ran but timed out waiting for its first mocked 401 alert; cause unclassified and QA adding diagnostics. Snapshot groundwork 094d7a7 remains unconnected, no durable atomic asset binding; UI review flagged JSON-native/lossless and intermediate allocation constraints.

Source-control browser harness 4ebcc7b failed first-alert setup; diagnostic follow-up 9c63be1 showed two project-list requests under React Strict Mode, with first 401 superseded by second success. QA is changing the mock to deny until explicit retry. Independent source review found no remaining blocker for isolated component; consumer must refetch/reconcile project revision. Workspace buffering WIP d9fe6c2 addresses paused timeout and premature-ended events, agent unit17/TypeScript pass; QA source-reviewed; normal real-byte editor run pending. Snapshot 0995e80 is still unconnected; independent review found size-precheck U+007F undercount (final bound still applies).

Import control isolated browser run 8b1bebc passed selection, keyboard/accessibility state, mocked 401/404/network errors, duplicate clicks and pending-request callbacks; source independently reviewed with stale project revision caveat. QA now owns page-level mounting and an actual sample/API acceptance test in its separate worktree. Normal editor buffering video/resume passed per UI on d9fe6c2; after queued-frame retarget fdd17fb all six actual-byte cases are running and no full pass claimed. Snapshot store 1ed366f is isolated with agent 11/11 tests and source review; actual atomic import/deletion binding not implemented.

Normal-editor real-byte fdd17fb suite currently running; agent reports video/resume and video/pause passed, remaining cases not yet known. Frontend source-import WIP is being mounted only for completed non-provisional video analyses with honest source-only copy messaging; actual no-mock browser acceptance pending. Snapshot store e2fd024 remains unconnected; agent reports 13/13 tests including reopen, orphan invisibility and 64 MiB/project quota; app transaction/deletion wiring and user-facing quota handling pending.

Normal editor actual-byte suite on isolated fdd17fb: video resume/pause/seek and audio pause/seek passed; audio resume failed because the playhead moved from frame 246 to 250 after the native waiting witness. Agent investigating; no full pass or integration claimed. Mounted import UI WIP 8971a56 passes TypeScript, actual sample/API browser test being built; component-only browser acceptance passed.

Import UI candidate fc59799 includes source-only scope, navigation notice and unambiguous duplicate-name labels; actual sample/API acceptance remains unrun and awaits browser slot. UI author added generation-guarded queued-frame fix 1eeddaf; prior audio/resume failure was not reproduced in two diagnostics, so three repeated real-byte audio runs and a full suite are now planned before integration. Snapshot opt-in wiring WIP d7dd48b passed 4 focused ASGI media cases per agent; no independent review/full regression or public retrieval.

Lead ran actual normal-browser sample→editor acceptance at fc59799: completed sample analysis, selected an owned project, imported via real API, verified original bytes/project graph and unchanged tracks/captions, followed Open project and waited for decoded preview; passed. Agent and specialist reviewed mounted source. The final mock-picker rerun failed only on an outdated expected success phrase after the component changed its link text; test fixed in 7f27f9d, rerun pending. Do not claim suggestions or captions transfer. Buffering 1eeddaf remains isolated, with a potential impure/eager React updater concern under review.

AI-003 COMPLETED scoped source handoff: UI aaa3f14cbfa9faf20fcc869a46e1229c68a63985 integrated and pushed non-force to development/editor-reliability after path/credential/binary scan. The real sample analysis→owned project import→playable source browser acceptance passed in both agent worktree and integrated checkout; final picker browser passed including duplicate project labels, stale jobs, errors and in-flight notice. Backend candidate 20/20 and integrated 34 API/media tests passed; TypeScript passed. Full recording only: no suggestion ranges, captions or user clip edits transferred. AI-002 remains active for those.

Current isolated work: editor_ui owns ordinary-media buffering in /tmp/cutlist-active-media-integration, agent/active-media-integration, at cd59c51 (WIP; not integrated). QA is independently reviewing the scheduler and identified a same-batch wait/release race; a fix is authored but actual-media regression must be rerun on the final revision. Earlier six-case test on fdd17fb passed five cases and failed audio resume, so no complete pass is claimed. specialists owns opt-in analysis snapshot/range WIP in /tmp/cutlist-snapshot-real-sample, development/discovery-snapshot-real-sample, at e470094; the normal sample test first failed due to an incorrect expected HTTP status, corrected but awaiting rerun. No public snapshot retrieval or transfer UI exists. clipboard_review independently reviews the playback change; lead owns integration. The verified remote/integration HEAD is aaa3f14cbfa9faf20fcc869a46e1229c68a63985; root main and uncommitted changes remain intact. The recovery bundle was refreshed with the then-current branches. Next: run the corrected sample and final playback tests separately, review their results and source, and integrate only a verified, coherent increment.
