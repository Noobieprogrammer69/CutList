# Known issues and remaining gates

| ID | Severity / task | State and next action |
|---|---|---|
| KI-001 | Acceptance blocker / UI-001,REV-001 | No browser connection and sandbox loopback bind EPERM. Browser runner attempted but stopped at preflight. Run npm run dev outside this restriction, then npm run test:editor:browser; inspect screenshots/export before accepting first milestone. |
| KI-002 | Recovery constraint / REC-001 | Root .git remains read-only; user committed editor source on main/cc3097a before December1 RTK audit. Prior /tmp trees disappeared; integration was recreated from current root as development/rtk-verification and backed by data/development-recovery/cutlist.bundle. Preserve user commit; never rely on /tmp alone. No remote push. |
| KI-003 | Local-mode privacy/recovery | Cookie workspaces have no real accounts/recovery/cross-device sharing. Clearing or expiring cookies loses access despite media persistence. Keep originals/JSON; account migration is phase7. Current product is not a public production SaaS. |
| KI-004 | Preview fidelity / REV-001 | Native decoding/buffering uses120ms drift correction, not a measured frame-accurate live-preview guarantee. ASS/browser font rasterization, wrapping and outlines may differ. Source/frame/audio exports tested; ordinary browser visual comparison pending. |
| KI-005 | Capacity / future performance | Horizontal timeline culling and adaptive ruler are implemented/source-reviewed (UI-004 TESTING); dense visible edits all remain rendered. Synthetic valid15h/10000clip query tests pass, but actual browser DOM/layout/RAM and real7–15hour HD processing/GPU throughput remain unmeasured. No proxies/waveform/filmstrip generation yet. |
| KI-006 | Feature scope | Advanced transitions/effects/layouts/keyframes/speed/rotation controls, grouping/multiselect, multi-item drag/drop and broader interaction coverage, relinking/portable media bundles/history UI, AI Director/Magic Edit/recipes/brand kits/accounts/quotas/billing/marketplace remain planned. Existing clipper stays usable. |
| KI-007 | Recovery limits / MED-002 | Interrupted imports now have owner recovery/download/explicit discard. Known incomplete transfers require reimport; legacy completeness stays unknown. Restart cleanup only removes recognized leased derived scratch after active FFmpeg children exit; unleased/unknown/symlinked trees and final MP4s are intentionally preserved. No orphan process is killed. Single-worker Linux remains required. Panel interaction still needs browser verification. |
| KI-008 | Resolved / MED-004 | Export now follows preview first-array cue priority for overlaps, retaining pop phase. Caption-only frame timestamps fix one-frame-late switches. Actual JS/FFmpeg boundary/pixel checks and full133-test suite pass with8optional skips; ordinary-browser/font comparison remains KI-004. |
| KI-009 | Development accounting / RTK-001 | Automatic main/native-agent output compression works, but history.db write-open fails EROFS30 in sandbox. Global counters stay1command/13saved; zero additional recorded savings. Repeat accounting in a writable normal-user context; do not weaken sandbox, reset or relocate counters. |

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
