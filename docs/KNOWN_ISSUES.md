# Known issues and remaining gates

| ID | Severity / task | State and next action |
|---|---|---|
| KI-001 | Acceptance status / UI-001, REV-001 | Ordinary browser access is available with authorized local execution; full editor and discovery workflows passed, including fresh-page reopen. The scoped first local-editor milestone was accepted after independent review and comprehensive regression; the broader editor and production SaaS remain incomplete. |
| KI-002 | Recovery constraint / REC-001 | Root .git remains read-only at main/cc3097a; reviewed source stays in this checkout and verified integration commits in a local clone and ignored recovery bundle. Verified milestones have been pushed non-force to the existing development/editor-reliability branch; do not rely on /tmp alone. |
| KI-003 | Local-mode privacy/recovery | Cookie workspaces have no real accounts/recovery/cross-device sharing. Clearing or expiring cookies loses access despite media persistence. Keep originals/JSON; account migration is phase7. Current product is not a public production SaaS. |
| KI-004 | Preview fidelity / REV-001 | Browser/export comparisons pass for selected sample, synthetic cut, layer ordering and caption-onset cases within documented tolerances. Native playback drift correction, full-frame/color fidelity, fallback fonts, unusual scripts, negative/discontinuous timestamps and every codec remain unverified; risky scaled titles have a conservative export guard. |
| KI-005 | Capacity / future performance | Horizontal timeline culling and adaptive ruler have browser coverage. Dense visible edits remain rendered; actual browser RAM and real 7–15-hour HD processing/GPU throughput remain unmeasured. No proxy/waveform/filmstrip generation yet. |
| KI-006 | Feature scope | Advanced transitions/effects/layouts/keyframes/speed/rotation controls, grouping/multiselect, multi-item drag/drop and broader interaction coverage, relinking/portable media bundles/history UI, AI Director/Magic Edit/recipes/brand kits/accounts/quotas/billing/marketplace remain planned. Existing clipper stays usable. |
| KI-007 | Recovery limits / MED-002 | Interrupted imports have owner recovery/download/explicit discard; browser tests cover streaming interruption and resumable chunks. Legacy completeness remains unknown. Cleanup conservatively preserves unleased/unknown/symlinked trees and final MP4s; single-worker Linux remains required. |
| KI-008 | Resolved / MED-004 | Export follows preview first-array cue priority for overlaps, retaining pop phase; actual JS/FFmpeg and scoped browser/export onset comparisons pass. Remaining general font/codec limits are in KI-004. |
| KI-009 | Development accounting / RTK-001 | Automatic main/native-agent output compression works, but history.db write-open fails EROFS30 in sandbox. Global counters stay1command/13saved; zero additional recorded savings. Repeat accounting in a writable normal-user context; do not weaken sandbox, reset or relocate counters. |
| KI-010 | Resolved image export parity / MED-013 | Rotated and mirrored JPEG geometry now uses decoded image dimensions, including stale saved projects. Independent tests covered all eight synthetic orientations in real exports and Chromium editor/export comparisons for orientations 5 and 6. Other browser/image combinations remain unverified; each used image is probed during export. |
| KI-011 | Resolved test sync / BLOCK-005 | Initial fade regression decoded an extra frame under FFmpeg's default output synchronization. Encoded export has 30 continuous 30 fps frames. Corrected passthrough decoding and encoded timestamp checks passed twice; this covers one synthetic scene. |
| KI-012 | Resolved recovery issue / BLOCK-006 | Project JSON is disabled until a project opens, preventing a misleading empty download after unsupported initial load. Browser tests cover the rejection and subsequent valid project; rejected browser drafts retain a separate download. |
| KI-013 | Resolved investigation / MED-014 | Chromium H.264 Matroska/MP4 with millisecond PTS shows the prior frame at 2/30s and the next at 0.067s, matching existing export at that boundary. Independently reviewed high-contrast source-PTS regression passed over 90 frames and reused sources. Other codecs/browser combinations remain unverified. |

New editor projects do not automatically expire; existing discovery jobs retain their selected1/7/30day retention. JSON downloads contain metadata, not original footage, and cross-project JSON import/relink is not implemented. New caption blocks require real timed video captions; old clipping caption/audio workflows are preserved.

Resolved this increment: nested SQLite write deadlock; non-atomic asset/graph writes; audio width0 metadata; hidden-track export duration; native gain mismatch; malformed graph500s; arbitrary paths/unknown effects; caption/layer/fade mismatch; stale project reopen; crash-draft overwrite; out-of-range playhead; source/timeline double audio; TypeScript scanning recovery snapshots. Actual regression evidence is in IMPLEMENTATION_STATUS.md and agent reports.

Resolved in the resumed reliability increment: failed conflict reload clearing dirty state; same-turn file-drop races; autosave/manual-save versus media revision races; detached source playback; stale recovery inventory across projects; crash-interrupted imports with no recovery action; hard-parent-death cleanup racing live FFmpeg children; hardcoded previous-agent checkpoint assignments. Actual helper/API/FFmpeg tests and independent reviews passed; no browser pass is inferred.

Gesture update: pointer/keyboard edge trims, compatible drop feedback, duration ghosts, grab offsets and cancellable scrolling are now implemented (UI-003 TESTING). Pure planning/real export checks pass; native gesture execution remains unverified here. A synthetic15hour45000caption planning test measured about10ms median, not real browser/HD analysis throughput. Horizontal viewport rendering is now implemented/source-reviewed; ordinary-browser focus/drag/scroll acceptance remains pending.


QA-004: real browser runners now reach the app with authorized localhost access. Editor test stops at an ambiguous role=alert selector; discovery test sees ten benchmark summaries. Investigations in progress; no full browser pass claimed.

Active browser regressions: timeline Escape autoscroll assertion fails (896 to1040 after cancellation); duplicate React keys cause repeated discovery panels. Stale selection after undo fixed in source and independently reviewed; browser rerun pending.

MED-006 confirmed: editor caption preview/export size and wrapping differ at matching frame0 (preview glyph ~41px vs export ~26px normalized). Fix and real same-frame validation in progress; do not claim visual parity.

Update: ordinary browser access succeeded with authorized localhost execution; both browser suites passed. Prior test setup/selector and React duplicate-key issues are fixed. Confirmed MED-006 visual caption size/wrap mismatch still blocks parity.

Update MED-006: known sample caption-size/wrap mismatch corrected and verified at matching frame for bundled Noto font. General parity for off-center/scaled titles, fallback Unicode fonts, escaping, shadows/line spacing and long tokens remains unverified.

MED-007: scaled 200% title wraps into two lines in preview and four in export on same-frame reproduction. Investigation in progress. UI-006 tested real interrupted streaming route; interrupted normal resumable upload path remains separately unverified.

MED-007 mitigation: risky scaled titles are explicitly refused on export to avoid a known layout mismatch; this conservative rule also refuses some fitting narrow ASCII and all scaled non-ASCII. Full wrap parity remains future work. One browser ghost assertion failed under concurrent load and passed alone; independent test-race investigation underway.

UI-007 update: normal resumable chunk interruption/reload/reselect tested successfully and network guidance added. Isolated browser test allocates free ports before binding, leaving a small potential port race.

MED-008: exports now preserve tested literal braces and backslashes while neutralizing ASS overrides; visual tests use dimensions/position, not OCR. Complex scripts, inserted word-joiner effects on wrapping, bare carriage returns and broader Unicode/layout parity remain unverified.

MED-010 active: a real 10fps source with in-point 0.033s previews its first frame but exports the next 0.1s frame. Bounded long-recording seek solution and real-media tests under investigation; do not claim frame parity for arbitrary source frame rates.

MED-010 review: pre-existing audio delay may be collapsed when source audio stream begins later than video; reproduction and fix/rejection requested. Long-GOP decode pre-roll may exceed the requested seek margin. No general A/V parity claim.

MED-010 update: representative CFR/VFR seek and leading delayed AAC audio now pass real-render and Chromium comparisons. Negative or discontinuous source timestamps, later gaps, other codecs/browser implementations and exact audio timing remain unverified; decoding can start at an earlier GOP keyframe, with no strict seek-cost bound.

MED-011 real browser/export checks refuted the suspected stacking mismatch for three tested overlap cases: captions over video and titles over captions match in preview/export. This establishes these cases only; reusable regression in progress.

Cross-dissolve remains unavailable while incoming-media readiness and normal-path preview/export are verified. The isolated stall simulation does not establish behavior for real network/hardware stalls or other media tracks; one-frame and seam-edge cases require targeted evidence.

AI-002 transfer WIP hard links a completed discovery source into editor storage. It survives unlink but would share in-place content changes; independent immutability has not been established. Keep it unexposed until addressed and owner-checked API coverage passes.

Actual-byte-range buffering test 9c3e46f times out in setup before Play; the test must accept metadata readiness and verify a real waiting event after playback starts. This is not proof of product stall behavior.

AI-002 endpoint WIP has a reproduced repeated-request-cancellation admission race at 9ef1c04/59ab487: a slot can be released before its worker finishes. Do not integrate until its fix and regression are independently verified.

AI-002 transfer WIP must reject a FIFO without blocking: open currently occurs before fstat while holding the job guard. Independent QA reproduced a hang; fix/regression pending.

AI-002 FIFO and repeated-cancellation admission issues above are resolved in d18242c, with targeted independent repros and 20 regression tests. Captions, edited segments and frontend handoff are still not supported. Cooperative cancellation after the commit begins may result in an imported asset visible on reload.

Normal editor playback: real delayed HTTP video bytes produced a native waiting event at frame 336 but the timeline advanced to frame 355 before data resumed (synthetic 20s fixture, one Chromium run). No fix is integrated; a standalone coordinator is under development.

December 2 recovery: the previous /tmp worktrees were missing but durable bundle remained intact. Playback still has only an earlier six-case run (5 passed, audio/resume failed) on fdd17fb; a later candidate cd59c51 passed four focused scheduling/helper files but still needs real-byte browser acceptance. Discovery opt-in snapshot candidate f0647ab has 13 focused tests, but corrected full sample ASGI test is pending. Snapshot is not shown or retrievable in the normal editor, and suggestions/captions are still not transferred. Server-side provisional-result reachability requires validation before exposing any workflow.


Resolved December 2: normal editor video/audio playback now pauses at actual native buffering events, including stale scheduled-frame protection. Browser evidence covers a synthetic 20-second 160x90 H.264/AAC source only; other codecs, browsers, hardware/network stalls and long-HD throughput remain unmeasured. Discovery snapshots remain explicit internal backend groundwork; no normal UI retrieves or applies them, and AI-002 remains open. Cross-dissolve preview/rendering remains unavailable pending BLOCK-006 acceptance.


## Current resumed blockers

- AI-002 snapshot retrieval/caption-range application is not implemented in the integrated tree. An owner-scoped read/apply implementation and independently reviewed normal-browser workflow are pending; default import must continue to import media only.
- BLOCK-006 feasibility report/test is complete, but cross-dissolve is still not an implemented feature: no transition control/render is enabled pending frame/audio continuity, preview/export parity and resource-bound evidence.
- An initial remote fetch failed at DNS resolution; a retry succeeded and verified remote `0f39da0`. Resumed local commits are not pushed yet.
- Agent Office status was saved, but the Office peer tool reported the Office is not open in this remote environment; live activity-list visibility is therefore unverified. A BLOCK-006 patch helper initially wrote only its three assigned untracked report/test files into the protected main checkout; they were preserved unstaged, and the worker is recovering them to the isolated worktree.
