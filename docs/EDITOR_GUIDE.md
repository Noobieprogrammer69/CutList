# Using the Cutlist editor

Start Cutlist with `npm run dev` (or `npm run build` then `npm start`). Open http://127.0.0.1:3000/dashboard for recent editing projects, or http://127.0.0.1:3000/editor for the workspace. The existing Find clips interface stays at `/`.

1. Create a project. In Media, choose Load sample for the bundled playable recording with matching captions, or Import media for your own video, audio or image. Imports use the existing resumable upload path; reselect the same file after a transfer interruption. The editor does not wait for transcription or AI review.
2. Select a media asset and enter source In/Out seconds. Drag the selected range onto a compatible timeline track, or click it to append. Choose a different range and repeat. The same recording can be reused in any source order. Audio creates/uses an audio track; images use a video track.
3. Drag a timeline clip onto another to reorder. Moving into free space preserves gaps; collisions on one track are rejected. Separate video tracks can overlap. Select a clip to trim its source/timeline frame positions, split at the playhead, duplicate, move earlier/later or delete. Ripple delete closes space on that track. Reordering packs that track from its start.
4. From Blocks, drag Pop captions or Punch in onto a video clip, or select a clip and use Apply. Pop captions requires actual timed source captions; import SRT/WebVTT into a video asset when needed. Audio fade applies to media with sound. Change supported block settings in Properties. No model creates imaginary captions or music.
5. Import your own authorized music and append it to the audio track. Set volume/fades; use track mute to compare. Add editable text from Blocks. Drag the canvas element or resize handle, or use Properties/arrow keys. Canvas coordinates are normalized to preserve position across aspect changes.
6. Use Undo/Redo (Ctrl/Command Z and Shift Z). Space plays/pauses; the preview follows timeline source offsets. The source player and timeline should not play together. Timeline seeking and source preview are different controls.
7. Autosave runs after edits; Save persists immediately. Reopen through Projects. If a crash draft appears, choose Recover draft or Keep saved version; download a conflicting draft before deciding. Another-tab revision conflicts never silently overwrite the saved version.
8. Export video saves the latest graph and queues original-source FFmpeg rendering. Watch real progress, cancel if needed, then Download MP4. An interrupted render leaves the project intact; export again to retry. Project JSON downloads edit metadata, not the original media or a self-contained backup.

Light/dark themes are shared with Find clips. Library and Properties collapse; desktop panel edges resize. Timeline zoom changes viewing scale, not timing. The workspace prioritizes desktop; mobile editing remains limited.

## Storage and compatibility

Creative projects/assets persist on the machine running the worker until explicitly deleted in Projects; they do not inherit analysis-job expiry. This is currently a private browser-cookie workspace, without recoverable accounts. Clearing cookies or letting the session expire removes access; keep original media and project JSON backups. A hosted worker's operator can access files on that server. No private footage is sent to paid/cloud AI by this editor.

Outputs use fixed 30 fps and original source media. Browser decoders may not support every FFmpeg-readable codec; H.264/AAC MP4 is the most straightforward preview format. Raw files/remote playlists are validated rather than blindly passed to FFmpeg. Rotated/non-square-pixel sources may require normalization; a precise error explains unsupported cases.

Current graph supports video/image, audio and text tracks plus three implemented blocks. Media layers stack in video-track order; captions appear above media and text above captions. Arbitrary interleaving, transitions, speed, rotation, masking, keyframes, animated words, waveform/proxy generation, group/multi-selection, recipes and AI Director remain pending. Unknown unsupported graph features are rejected at save/export.

Frame output timing is verified with real FFmpeg. Browser live playback uses native seek/buffering and a 120 ms drift correction threshold; full UI playback/drag verification is still pending because the development sandbox has no browser connection and denies local server sockets. Font rasterization and long-text wrapping can differ between browser CSS and exported ASS subtitles. Do not treat an authored browser test as proof of visual parity.

To run the ordinary browser acceptance test on your own running instance, use a second terminal:

```bash
npm run test:editor:browser
```

The test creates an editing project and produces artifacts in `test-results/`. It does not use paid APIs or real billing.

## Recovering an interrupted import

Reopen the project and select Media. If an import was interrupted after reaching editor storage, an Interrupted imports section lists preserved files. Recover media checks the recording with the same media pipeline before adding it to the library. Download file backs up the bytes, including incomplete files; it does not guarantee they are playable. Discard asks you to confirm permanent deletion of that interrupted file. Registered source media and timeline edits are unchanged by discard.

An incomplete transfer with a known byte-count mismatch cannot be recovered as complete: keep a backup if useful and reselect the original recording to resume its completed upload chunks or import it again. Older files may show Completion unknown; a decodable container is not proof that every original byte arrived. These preserved editor files do not automatically expire. Recovery is scoped to the same browser-cookie workspace, so it cannot restore access after cookies are lost.

After a worker restart, interrupted renders report an error and can be exported again from the saved project. Recognized unused render scratch is cleaned conservatively; active FFmpeg output and uncertain older files are preserved. The new recovery interface still awaits the ordinary browser acceptance run described above.

## Timeline gestures

Drag either edge of a timeline clip to preview a trim, then release to apply it. Start trimming moves the source-in and timeline start together; end trimming changes the out point. Trims stop at source limits, neighboring clips and a one-frame minimum. Other clips stay in place. Undo reverses the complete changed gesture.

For precise trimming, focus an edge button and press Left/Right for one frame, or Shift+Left/Right for one second. Existing Timing fields remain available. Holding Shift while dragging bypasses magnetic snapping. Clicking an edge without moving it makes no edit.

A valid timeline drop shows the proposed interval; an invalid destination explains the incompatibility, lock or overlap. Free moves retain the point where you grabbed the clip; dropping onto another clip on the same track reorders and packs that track. Dragging near visible timeline edges scrolls the timeline. Escape, pointer cancellation or leaving the app cancels provisional gestures; graph/project changes cancel stale gestures. Original recordings are untouched.

These controls are implemented and source-reviewed. The frame planner and real exports pass automated checks; native dragging, pointer capture, autoscroll and live visual parity remain pending ordinary-browser acceptance.

## Navigating a long timeline

Scroll horizontally to reach later footage. The timeline draws the visible range plus nearby clips; offscreen footage remains in the project and export. Selected, focused and actively dragged clips remain present while scrolling so ongoing interactions can retain their element. All edits intersecting a crowded visible range still appear.

Timeline zoom keeps the center time in view when the timeline bounds allow it. Show playhead returns the view to the current position without starting playback; Go to start, Go to end and Preview seek also reveal their positions. These viewing changes do not create undo steps or change source ranges. Long-timeline controls are implemented and source-reviewed; normal-browser interaction/performance verification remains pending, as described above.

When caption cues overlap within one source, preview and export use the first matching cue in the imported cue order. Cutlist keeps that cue's animation timing if it reappears after another cue ends. Separate captioned video layers retain their layer order. Browser/font comparison remains subject to the acceptance limits above.
