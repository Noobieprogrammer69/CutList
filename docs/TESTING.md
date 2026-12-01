# Testing and benchmarks

Run commands from the repository root after installing project dependencies.

## Automated checks

```bash
npm test
npm run test:preview
npm run test:quality
npm run typecheck
npm run build
```

The Python/API suite uses real FFmpeg and in-process requests. Coverage includes captions-only, audio-only and combined input; sample with/without markers; silence, steady tones and spikes; source bounds, maximum duration and non-overlap; actual rendered interval audio/duration; captions, crops and timeline structure; byte ranges and versioned exports; private workspaces; retry, cancellation, restart, deletion and expiry; progressive chapters and cached speech; model-unavailable and grounding behavior; semantic-index contracts; held-out feedback evaluation; and setup/download recovery.

Fixture responses test model integration and validation. They do not establish the judgment quality of a real language or vision model.

## Optional model checks

Download the relevant models and start Ollama before running:

```bash
npm run test:speech
npm run test:editor
CUTLIST_TEST_SPEECH=1 CUTLIST_TEST_EDITOR=1 CUTLIST_TEST_VISION=1 CUTLIST_TEST_SEARCH=1 npm test
```

Model-dependent checks can skip when the required component or service is unavailable. Inspect the reported skips rather than treating them as exercised features.

## Browser workflow

Keep the ordinary app running in another terminal, then run:

```bash
npm run test:browser
```

To include actual sample transcription:

```bash
CUTLIST_BROWSER_ASR=1 npm run test:browser
```

The Playwright runner uses `/usr/bin/chromium` when available. Otherwise install Chromium with `npx playwright install chromium`. Override `PLAYWRIGHT_BASE_URL` and `PLAYWRIGHT_CHROMIUM_EXECUTABLE` when needed. Artifacts are written to `test-results/`.

The scripted workflow covers themes, sample/input combinations, bounded playback, downloads, clip edits and reload, feedback, subtitle/XML exports, independent quality labels, batch ZIPs, search/paging, decode errors, and mobile screenshots. It is authored coverage, not evidence that the complete workflow has been run in every environment.

## Quality and timing measurements

`npm run test:quality` evaluates seven authored English regression cases using temporal precision/recall at IoU ≥ 0.5. These [fixtures](../benchmarks/clip_quality.json) are not measured human editorial accuracy.

Label source intervals in the app's Real-footage quality benchmark, export its JSON, and evaluate it with:

```bash
npm run test:quality -- /path/to/cutlist-real-footage-benchmark.json
```

For reproducible timings:

```bash
npm run benchmark
npm run benchmark -- --skip-speech
npm run benchmark:hardware -- --captions /path/to/stream.vtt --output /tmp/cutlist-hardware.json
npm run benchmark:hardware -- --captions /path/to/stream.vtt --media /path/to/stream.mp4
```

The [recorded local benchmark](../benchmarks/local-performance.json) used the original 115-second synthetic sample. Speech took approximately 12 seconds and 1.6 GB peak subprocess memory; checkpoint reuse took approximately 0.01 seconds. A synthetic 15-hour transcript/ranking case exercised 10,800 cues and 900 events. Those numbers do not measure 15-hour media decoding, model review, actual stream quality, or a general speedup on other hardware.

The hardware benchmark compares real text-model calls on identical captions and reports unavailable devices/models explicitly. It does not infer speedup from hardware detection alone.

To regenerate the sample, install `espeak-ng`, then run `.venv/bin/python scripts/make_sample.py`. The synthetic conversation has matching SRT/VTT and no recorded human laughter; illustrative replay markers are not audience data.

## Previous recorded validation: November 26, 2026

The configured suite ran 92 tests: 87 passed and five optional model-service checks were skipped (CED, text review, still-image vision, visual-sequence inference, and semantic embeddings). Actual CPU speech recognition, anonymous voice embeddings, and the OpenCV no-face fallback were exercised. Four preview checks, seven authored quality fixtures, TypeScript, a production build, and desktop-entry validation passed.

The implementation environment blocked local socket binding and access to a local model server, and had no connected browser. The ordinary browser workflow, desktop launch/install, real search/text/vision judgment, remote cloud deployment, and actual Premiere/Resolve imports were not verified there. No GPU speedup or human editorial accuracy was measured. Real 7–15-hour HD media processing was not benchmarked; long-duration transcript/range tests used synthetic data.

These are historical results, not a fresh test run on every subsequent documentation edit. Review the limitations when reporting coverage.

## Creative editor checks — November 29, 2026

```bash
npm run test:timeline
npm run test:editor:media
.venv/bin/python -m unittest worker.tests.test_editor_contract -v
npm run recover
npm run checkpoint
```

Fresh integrated suite: **107 tests, 99 passed and 8 optional skips, 31.561 seconds**. Timeline model: 19 passed; preview: 4 passed; authored quality fixtures: 7 passed. TypeScript, production build, browser-runner syntax and diff whitespace checks passed. The new cookie-authenticated contract test runs the real JS command reducer against server-probed video/music metadata, saves/reopens the graph and renders an actual 150-frame / 5-second MP4 with audio. Media tests independently inspect source colors/order, timing, rotation/pixel aspect, text pixels/zoom, captions, fades/mute, cancellation and authorization/revision/restart behavior.

The new normal-interface runner is `npm run test:editor:browser`, against a separately running app. It also includes regression scenarios for stale project reads and crash-draft recovery. It was attempted here but stopped at the cannot-reach-localhost preflight. In-app browser discovery returned no browser; a loopback bind probe returned EPERM. No interaction, screenshot or live-preview parity pass is claimed. UI-001 and REV-001 remain blocked until that acceptance gate runs successfully.

Eight optional skips cover installed sound/text/vision/search services and explicitly enabled real speech/chapter checks; no model download or paid service was needed for this editor increment. Test evidence logs are locally preserved under ignored data/development-recovery/test-evidence.

## Resumed reliability validation — November 29, 2026

```bash
npm run test:checkpoint
npm run test:editor:recovery
.venv/bin/python -m unittest discover -s worker/tests -p 'test_editor*.py' -v
```

Fresh full `npm test`: **122 tests, 114 passed and 8 optional model skips, 32.211 seconds**. The15 new recovery tests cover real owned import recovery/backup/discard, atomic rollback, mismatched/unknown transfer length, non-expiration, bounded inventory, symlink protection and restart cleanup. One test hard-kills an actual render parent while its FFmpeg child continues to hold the inherited lease, then verifies cleanup only after the child exits. The combined editor API/contract/recovery subset passed30 tests in the media agent worktree before integration.

Eight deferred-promise helper tests passed for failed conflict reload, validated replacement, operation exclusion, save/import ordering and failure cleanup. Eight checkpoint tests passed for backlog validation, snapshots/retention, hashes, static symlink rejection and atomic writes. Timeline19 and preview4 were freshly verified at session recovery. Integrated TypeScript, production build and browser-runner syntax passed. Quality fixtures were not rerun this increment because ranking did not change; prior evidence remains historical.

The browser runner now includes real same-turn duplicate file drops, second-tab revision conflicts/offline reload and source-player detach/exclusive playback. Those scenarios are authored, not executed. Fresh browser discovery is empty and socket bind returns EPERM; no ordinary-browser interaction, screenshot or live-preview parity is claimed. Do not complete UI-001/REV-001 until that environment gate is resolved and the actual runner passes.

## Timeline gestures — latest continuation, November29,2026

```bash
npm run test:timeline:gestures
.venv/bin/python -m unittest discover -s worker/tests -p test_editor_timeline_contract.py -v
```

Thirteen new planner tests pass: strict/untrusted payloads, exact ghost/commit interval, stable insert IDs, grab offsets, compatible/locked tracks, collisions, reorder, snapping/self-exclusion, block evidence/targets, source/neighbor/text/image bounds, one-frame minimum, pure cancellation/one undo step and scroll geometry. The actual JS-planner->cookie-API->FFmpeg contract passed1 test in1.931s before final integration and passes in the full suite. It saves/reopens reordered/trimmed/reused footage and inspects150frames/5seconds, source colors, empty/silent gaps, retained audio, ownership and immutable source SHA256.

Final integrated `npm test`: **123 tests,115 passed /8 optional model skips,32.741s**. Root TypeScript and productionbuild pass. This continuation also executed model19,checkpoint8,recovery8 and planner13; browser-runner syntax and diff checks pass. No quality/model inference benchmark was rerun; earlier optional-model/quality evidence stays historical.

The ordinary browser runner adds real mouse/keyboard trim, zero-motion/Escape/pointercancel, locked/incompatible drops, duration ghost placement, malformed external payload rejection, cancelled canvas drop, autoscroll and stop cleanup. Those browser cases are authored and independently source-reviewed, not executed here. Empty browser discovery and socket EPERM remain. UI-003 must remain TESTING until native interaction/visual/export acceptance runs. Synthetic45000caption planning medians (~10ms) measure pure graph work, not browser/long-media performance.

## Horizontal viewport — latest continuation, November29,2026

```bash
npm run test:timeline:viewport
npm run benchmark:timeline
```

Actual root checks on final integrated source: viewport12/model19 pass; TypeScript, productionbuild and browser-runner syntax pass. Full `npm test`:123tests,115passed/8optional model skips in42.084s, including the actual cookie-owned API/FFmpeg contract with viewport selection. That fixture queries only finalclip[120,150) while the unchanged complete graph saves/reopens/exports150frames5seconds with all3source portions, expected color/gap/audio samples and immutable original SHA256. Independent agent review approved. Planner13 also passed during recovery/in both agent worktrees; unchanged checkpoint/recovery helper checks remain prior evidence rather than new runs this increment.

The12viewport tests exercise half-open bounds, long crossing/unsorted clips, cache/ref integrity, bounded pins, deleted/missing IDs, sticky labels/fractional geometry, resizing/invalid geometry, far16h zoom extremes, adaptive hour labels/tick cap, temporal zoom anchors, reveal and dense mathematical intervals. The dense10000-one-frame helper stress case exceeds per-track graph limits and is not presented as a valid project. The separate benchmark graph validates all supported limits:15h/10000clips/16tracks,1590pxviewport,150pxlabels,42px/s at12h,200pxoverscan.

Root Nodev26.7.0 benchmark,10warmups/100samples: old10000wrappers/10803labels versus indexed16/22; firstindex2.8615ms; old median3.4459ms/p955.1594ms, indexedmedian0.0261ms/p950.0555ms. Both plans map to the same wrapper geometry; old labels include formatting. This measures CPU graph planning only, not React/DOM/layout/paint, recording decode/transcription, HD processing, upload or RAM. Times vary with machine/load. No browser speedup multiplier or constant cap on truly visible edits is claimed. JSON evidence: ignored data/development-recovery/test-evidence/viewport-final-benchmark.json.

The browser runner adds a separate~1h project made by normal sample/insert/duplicate controls, then checks actual viewport culling/ruler count, focused/selected/native-drag source retention, zoom anchor, Show playhead keyboard action, start/end navigation and unchanged saved graph. These scenarios are authored and syntaxchecked, not executed. Browser selection says unavailable and local socket creation returns EPERM. UI-004/UI-003 remain TESTING and UI-001/REV-001 BLOCKED. Inspect actual browser artifacts before completing any of these. No new models/dependencies or paid services were required.

## Indexed preview reads — current continuation

```bash
npm run test:editor:playback
npm run benchmark:editor:playback
.venv/bin/python -m unittest discover -s worker/tests -p 'test_editor*.py' -v
```

Actual final preview source checks:14new unit tests passed;31editor/API/media/recovery tests passed9.449s; TypeScript,productionbuild and browser/fixture syntax passed. Unit cases compare randomized valid graphs to activeClips and unsorted/overlapping/tied caption arrays to first .find, including half-open/max bounds/source reuse/history/cache identity and50kcue getter-read counts (not wall-time assertions). Actual server-probed JS fixtures preserve source/gap/end/shifted-caption timing before cookie-owned save/reopen and150frameFFmpeg exports. Root freshviewport12 also passed; agent existing model19/planner13/viewport12/recovery8passed. Full123Python suite remains prior evidence until renderer changes justify rerunning it.

Root synthetic combined-query benchmark: valid15h/10000clips/16tracks/45000sourcecues/10000actual caption-pop blocks. Both paths perform equivalent active layer, asset, block, source offset, cue and result work and agree by identity/sourceframe at102sample/edge frames.10warmups/100samples: oldmedian1.6795ms,p953.5994ms; indexedmedian0.0213ms,p950.0347ms. Indexbuild1.415ms; firstquery+lazycueindex3.9211ms. Candidate counts over100samples: old1mclip predicates/37,501,680caption predicates versus1600activeclip/1408cue candidates; candidates excludebinaryprobes and are not total operations. Timings includeprobes/allocation/blocklookups. PureNodeCPU, no real recording decode, browser/layout/paint,16native decoder performance, HD analysis orRAM measure. Dense caption overlaps may still queryO(n). Raw JSON/logs under ignoreddata/development-recovery/test-evidence/preview-final-*.

UI-005 actual sample/reuse/native paused seeking/cue±1/clipboundary/edit/undo/reopen cases are authored, syntaxchecked and independently reviewed. Actual runner exits1 at cannot-reachlocalhostpreflight; no browser launched. No browser/image/livevisualparity pass. MED-004 now fixes an independently reproduced existing overlapping-cue export/preview mismatch; its future test results must be recorded separately after actual execution.

## Final caption export verification

```bash
npm run test:editor:captions
npm test
```

Final root full suite: **133 tests,125 passed/8 optional model skips in37.786s**. All10new caption checks execute actualJS first-cue selection, naive every-frame comparisons, ASS source/project/segment mapping, original-onset resume, escaping/layers, empty/reversed ranges, per-job cache and realFFmpeg references. Final agent new10passed5.494s and existing31passed8.989s. Initial8test run had7pass/1realframe75failure caused by rounding; caption-only frame timestamp flooring plus two added residue checks resolved it. Source/test bytes were unchanged between root run and final media commit.

Real media compares actual overlapping export to independent single-original-cue exports at exact frame10/11/12 and75/76 switches, source trim/reuse, hidden/gap/section boundaries and midpop resumes. Caption crop mean absolute RGB difference<1/255 and white-mask intersection-over-union>.94 allow H.264 history noise; original source SHA256 is unchanged. Integer-frame floor stamps preserve exclusive ends; ASS event representation<10ms early and millisecond animation/font differences remain. This establishes export-vs-actualJS logical/pixel-reference behavior, not native browser rasterization or decoding performance.

Root synthetic50kcue resolution printed disjoint/dense construction75.474/114.820ms and1000rangequeries1.268/1.741ms. These are Python CPU-only, no timing assertion or browser/HD/RAM throughput claim. Full log: ignoreddata/development-recovery/test-evidence/caption-final-python.log.

Lead added a normal-browser overlapping-SRT file-import/reopen/boundary scenario after UI agent handoff. Syntax passes; it is authored/unexecuted along with prior native seeking/drag/visual acceptance. Current browser unavailable/socketEPERM. UI-005 and first milestone stay open. No new models/dependencies/paid services or remote push.
