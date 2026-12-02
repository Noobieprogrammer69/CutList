# BLOCK-006 cross-dissolve feasibility

Status: feasibility complete; no transition is enabled by this work.

## Current behavior and graph contract

The current branch has a declarative `cross-dissolve` v1 relation in the hidden project model. It is stored on a video track and names two adjacent clip IDs. Its integer duration is 1–300 frames at 30 fps. The dissolve is described as occupying the outgoing clip's final frames, so it does not change clip positions, source ranges, or project duration. Incoming video must have at least `durationFrames` of earlier source handle (`sourceInFrame >= durationFrames`); an incoming image can hold its still without a source handle. The outgoing clip must be at least as long as the transition. Only one dissolve may use a seam, and incoming clips with `visual-fade` are rejected.

The model/server validation rejects a dissolve when visible video below its track intersects the half-open transition interval `[seam - durationFrames, seam)`. This is necessary for an implementation that flattens the two transition sources against the project background; otherwise it would erase lower footage. Upper layers, captions and text should continue to composite above the transitioned track. Same-track clips remain non-overlapping in the saved graph.

This relation is not yet a working edit. `previewItemsAt` returns only clips active in the ordinary half-open timeline range and has no transition query. `SyncedMedia` only creates media elements for those active clips, so the incoming decoder is absent during its preroll interval. The workspace has no transition-removal control. The API rejects nonempty transitions on save, the client admission guard refuses them for preview/recovery, and the renderer explicitly rejects them before launching FFmpeg. A graph that cannot be removed safely must not enter normal preview, save or export.

## Real FFmpeg-skill experiment

Used the installed FFmpeg skill (`probe.py`, `cut.py`, `join.py`, `probe.py`, `look.py`) and repository-owned synthetic/sample inputs. No source was overwritten. Inputs were probed before editing:

| Input | Measured properties |
|---|---|
| `worker/tests/fixtures/synthetic-delayed-audio.mp4` | 2.000 s, H.264, 160×90, 30 fps, 60 video frames; mono AAC starts at 0.478667 s |
| `public/sample/studio-notes.mp4` | 115.151973 s, H.264/AAC, 960×540, 10 fps |

The skill's lossless `cut.py --start 0 --end 2` produced a 2.200 s copy of the sample (packet precision; +200 ms from the requested duration). `join.py` then joined that with the synthetic delayed-audio fixture using `--transition dissolve --duration 0.3 --width 160 --height 90 --fps 30 --no-hw`. It encoded a 160×90 H.264/AAC output. The tool reported 4.200 s of inputs, a 0.300 s transition overlap, 9 transition frames, and 3.900 s expected output. Independent skill probing measured 3.900 s, 117 frames, 30 fps and 3.900 s mono AAC. The predicted frame count matches `66 + 60 - 9 = 117`.

The skill's 3×2 contact sheet sampled 0.333, 1.000, 1.667, 2.333, 3.000 and 3.667 seconds; the separate 1.800-second still landed inside the 1.700–2.000 second dissolve. The pixels were inspected. This demonstrates one real small-frame FFmpeg dissolve and output timing only. The skill join automatically crossfades audio and shortens the sequence by the transition duration. It is not a valid preview/export-parity oracle for Cutlist's visual-only, duration-preserving candidate contract. The input pair also does not test the editor's lower-layer compositor, browser media readiness, audio hard cut, decoder memory, one-frame clip playback, or render-section continuity.

The experiment ran at 160×90. The command was still running after the tool’s first 1.2-second wait and completed by the next poll, so total wall time was not measured. This is not an 8 GB laptop memory/performance guarantee or long-media benchmark. GNU `/usr/bin/time` was unavailable, so peak RSS was not measured. The FFmpeg-skill join contract documents a minimum transition duration of 0.05 s, above one 30 fps frame (0.0333 s); the skill tool therefore cannot provide a one-frame dissolve experiment. The project renderer's one-frame feasibility remains unverified.

## Feasibility conclusion

A narrow implementation is feasible if it treats the relation as an overlay operation on the outgoing tail and preserves the graph's selected source ranges and total duration. For each project frame `f` in `[S-D,S)`, where `S` is the incoming clip start and `D` is the integer transition length, the preview/export adapters would need both sources: outgoing source frame `out.sourceInFrame + f - out.startFrame`, and incoming preroll frame `in.sourceInFrame - D + f - (S-D)`. At `f=S`, ordinary incoming playback begins at exactly `in.sourceInFrame`. For linear midpoint sampling, incoming opacity can be `(f - (S-D) + 0.5) / D` and outgoing opacity its complement. A shared pure frame plan should drive browser visibility/opacity and export section generation so the boundary cannot use different rounding.

Before enablement, implementation must resolve and test these constraints:

1. Keep admission closed until a transition can be removed through the UI and every route into an unpreviewable graph (open, switch, local recovery, import, save, export) either supports it or refuses it with recoverable draft preservation.
2. Preload and decode the incoming source before the first transition frame. The media clock must include it in readiness, pause on a real stall, resume at the same project frame, and release its decoder after the transition. `preload="metadata"` alone is not evidence that the preroll frame is decoded.
3. Define video-only behavior: outgoing audio remains governed by the outgoing clip through frame `S-1`; incoming audio starts at `S`; track mute and clip volume remain unchanged. Captions follow each source's existing source-frame rules and retain priority. Text/caption/upper media layers keep their existing z-order.
4. Enforce the lower-visible-layer restriction against the exact transition interval (including hidden/unhidden edits and layers that touch either half-open boundary). Transparent stills, transforms, grayscale, outgoing/incoming visual fades and image holds need explicit parity decisions. Unsupported combinations must be rejected in both browser admission and worker render validation.
5. Test `D=1`, one-frame outgoing/incoming timeline clips, the smallest supported source handles, `D=300`/10-second bound, start/end of project, gaps, adjacent transitions sharing a clip, source reuse, section/cut boundaries, hidden/muted tracks, recovery after refusal, and byte-for-byte original-media preservation.
6. Compare actual browser preview to decoded exported frames at every transition frame and at `S-1`, `S`, and adjacent section edges. Verify total frame count and source frame selection; measure audio samples around `S` to show the visual transition did not invent an audio crossfade. Include delayed-AAC and VFR fixtures, but do not generalize beyond tested sources/codecs.
7. Bound concurrent decoders, filter buffers, temporary disk and render cost for the accepted project-size limits on an 8 GB target. The current small FFmpeg-skill experiment does not measure any of these limits.

Until those acceptance checks pass independently in browser and export, preserve the explicit guards. Current capabilities missing: transition-aware browser composition/readiness, a removal/edit UI, positive worker rendering, Cutlist-specific preview/export parity, one-frame real-output evidence, lower-layer matched compositing, and 8 GB resource measurements.

## Files and validation

This feasibility increment adds a synthetic case manifest and a test that verifies candidate graph shapes validate, nonempty transitions are rejected before rendering starts, and source bytes remain unchanged. It does not modify editor, API or renderer implementation, shared backlog/status documents, or expose controls.
