# MED-004 independent integration review

Lead reviewed actual caption_parity source/test/fixture work from27a9fe7, commit5393e037 integrated9cc8e24. Four owned files only; root browser SRT follow-up is separately Lead-owned after UI handoff. No shared core edits occurred.

Confirmed existing two-dialogue overlap defect by direct subtitles() reproduction. Reviewed O(nlogn) source sweep/lazy heap, disjoint winner spans/bisect ranges, per-job local lookup reuse (no global/private-data retention), original cue refs, hidden/layer/escaping invariants and original clipped-onset animation. Requested empty/reversed range guard, present/tested. Renderer process/lease/cleanup/ownership/resource limits are untouched.

Initial7/8 new tests exposed actual one-frame-late cue winner at frame75 from nearest ASS centisecond rounding. Approved caption-only integer frame floor conversion: timestamp is strictly after preceding30fps frame and at/before target. General/text stamps unchanged. Added unit residue proof and actual frame10/11/12/75/76 comparisons pass. Real pixels compare independent single-original-cue exports (not fabricated disjoint cue onsets), including resume/trim/reuse/hidden/gaps/sections. Mean absolute RGB crop error<1/255 and white-maskIoU>.94; sourceSHA256 unchanged.

Actual root full suite133tests:125pass,8optional model skips,37.786s; all10newtests included. Final committed bytes exactly match tested renderer/fixture/test. Agent10newpassed5.494s and31existingpassed8.989s after correction. Source/fixture/browser syntax checks pass. Frontend source unchanged since earlier rootTypeScript/build/14preview passes; no redundant rebuild needed for Python-only renderer correction.

MED-004 completed within its scoped criteria. UI-005/UI-004/UI-003 remain TESTING; UI-001/REV-001 BLOCKED; INT-001 TESTING. Native browser/font/popup interpolation/layout/decoder/HD/RAM performance is not certified. Caption events represent<10ms early within30fps frame boundaries, libass millisecond animation remains approximate. Benchmark evidence is CPU-only. No models/dependencies/paidservices/deployment/realbilling/push.
