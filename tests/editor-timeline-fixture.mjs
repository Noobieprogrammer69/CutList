// Real server-probed asset -> actual gesture planner -> authoritative graph.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) { try { return next(specifier, context); } catch (error) { if (error.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) return next(`${specifier}.ts`, context); throw error; } } });
const { createHistory, commit, undo, redo, projectDuration, validateProject } = await import('../app/editor/model.ts');
const { planTimelineDrop, planTimelineTrim } = await import('../app/editor/timeline.ts');
const { getTrackClipIndex, visibleTrackClips } = await import('../app/editor/viewport.ts');
const { createPreviewIndex, previewItemsAt } = await import('../app/editor/playback.ts');
const source = JSON.parse(readFileSync(0, 'utf8'));
const asset = source.assets.find(item => item.kind === 'video');
assert.ok(asset && asset.durationFrames >= 120);
let history = createHistory(source);
history = commit(history, { type: 'set-project', patch: { width: 320, height: 180, name: 'Gesture export contract' } });
const trackId = history.present.tracks.find(track => track.kind === 'video').id;
const options = { snap: false };
const consume = proposal => {
  assert.equal(proposal.valid, true, proposal.reason);
  const previousSteps = history.past.length;
  history = commit(history, proposal.command);
  assert.equal(history.past.length, previousSteps + 1, 'a completed gesture is one undo step');
  return history.present.tracks.find(track => track.id === proposal.trackId).clips;
};
const footage = (sourceInFrame, durationFrames) => ({ type: 'asset', assetId: asset.id, sourceInFrame, durationFrames });
let clips = consume(planTimelineDrop(history.present, footage(0, 60), trackId, 0, options));
const firstId = clips[0].id;
clips = consume(planTimelineDrop(history.present, footage(60, 60), trackId, 60, options));
const secondId = clips.find(clip => clip.id !== firstId).id;
consume(planTimelineDrop(history.present, { type: 'clip', clipId: secondId, trackId, grabOffsetFrames: 0 }, trackId, 0, options));
consume(planTimelineTrim(history.present, secondId, 'start', 15, options));
consume(planTimelineTrim(history.present, secondId, 'end', 45, options));
consume(planTimelineTrim(history.present, firstId, 'end', 90, options));
clips = consume(planTimelineDrop(history.present, footage(90, 30), trackId, 90, options));
const reusedId = clips.find(clip => ![firstId, secondId].includes(clip.id)).id;
consume(planTimelineDrop(history.present, { type: 'clip', clipId: reusedId, trackId, grabOffsetFrames: 15 }, trackId, 135, options));
const expected = JSON.stringify(history.present);
const audioId = history.present.tracks.find(track => track.kind === 'audio').id;
assert.equal(planTimelineDrop(history.present, footage(0, 30), audioId, 0, options).valid, false);
// Planning an abandoned trim changes neither creative state nor undo history.
assert.equal(planTimelineTrim(history.present, secondId, 'end', 40, options).valid, true);
assert.equal(JSON.stringify(history.present), expected);
history = redo(undo(history));
assert.equal(JSON.stringify({ ...history.present, revision: JSON.parse(expected).revision }), expected);
clips = history.present.tracks.find(track => track.id === trackId).clips;
assert.deepEqual(clips.map(clip => [clip.startFrame, clip.sourceInFrame, clip.durationFrames]), [[15, 75, 30], [60, 0, 30], [120, 90, 30]]);
assert.equal(projectDuration(history.present), 150);
assert.equal(history.present.assets.length, 1);
// A viewport is a presentation query, never a smaller project to save/export.
// Only the final reused source is on screen; all three edits must still render.
const fullGraph = JSON.stringify(history.present);
const windowed = visibleTrackClips(getTrackClipIndex(clips), { startFrame: 120, endFrame: 150 });
assert.deepEqual(windowed.map(clip => clip.id), [reusedId]);
assert.equal(windowed[0], clips[2], 'window queries reuse the authoritative clip');
assert.equal(JSON.stringify(history.present), fullGraph, 'culling cannot prune project data');
assert.equal(history.present.tracks.find(track => track.id === trackId).clips.length, 3);
// Preview resolves full project time, independently of the visible timeline.
// Every boundary/gap and each reused source range must match the rendered graph.
const previewIndex = createPreviewIndex(history.present);
for (const [frame, clipId, sourceFrame] of [
  [0, null], [14, null], [15, secondId, 75], [44, secondId, 104],
  [45, null], [59, null], [60, firstId, 0], [89, firstId, 29],
  [90, null], [119, null], [120, reusedId, 90], [149, reusedId, 119],
  [150, null],
]) {
  const items = previewItemsAt(previewIndex, frame);
  assert.equal(items.length, clipId ? 1 : 0, `preview layer count at frame ${frame}`);
  if (clipId) {
    assert.equal(items[0].clip.id, clipId);
    assert.equal(items[0].clip.sourceInFrame + frame - items[0].clip.startFrame, sourceFrame);
    assert.equal(items[0].asset, history.present.assets[0]);
    assert.equal(items[0].clip, clips.find(clip => clip.id === clipId));
  }
}
assert.equal(JSON.stringify(history.present), fullGraph, 'preview cannot mutate persisted/exported edits');
validateProject(history.present);
process.stdout.write(JSON.stringify({ ...history.present, revision: source.revision }));
