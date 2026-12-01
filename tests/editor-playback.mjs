import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
registerHooks({ resolve(specifier, context, nextResolve) { try { return nextResolve(specifier, context); } catch (error) { if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context); throw error; } } });
const { activeClips, createProject, createHistory, commit, undo, redo, validateProject, MAX_PROJECT_FRAMES } = await import("../app/editor/model.ts");
const { createPreviewIndex, previewItemsAt, captionAtFrame } = await import("../app/editor/playback.ts");
const { getTrackClipIndex } = await import("../app/editor/viewport.ts");
const asset = (id = "source", captions = []) => ({ id, name: id, kind: "video", durationFrames: MAX_PROJECT_FRAMES, hasAudio: true, url: `/api/editor/assets/${id}/media`, captions });
const clip = (id, startFrame, durationFrames = 30, extra = {}) => ({ id, assetId: "source", startFrame, durationFrames, sourceInFrame: 0, volume: 1, blocks: [], transform: { x: .5, y: .5, scale: 1 }, ...extra });
const track = (id, clips, extra = {}) => ({ id, name: id, kind: "video", hidden: false, muted: false, locked: false, clips, ...extra });
const project = (tracks = [], assets = [asset()]) => ({ ...createProject("Playback test", "preview-test"), tracks, assets });
const naiveCaption = (captions, frame) => captions.find(cue => cue.startFrame <= frame && frame < cue.endFrame);
function sameItems(actual, expected) {
  assert.equal(actual.length, expected.length);
  actual.forEach((item, position) => {
    assert.equal(item.track, expected[position].track);
    assert.equal(item.clip, expected[position].clip);
    assert.equal(item.asset, expected[position].asset);
  });
}
function freeze(value) { if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); } return value; }
function random(seed) { let state = seed; return maximum => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state % maximum; }; }
function shuffle(values, next) { for (let i = values.length - 1; i > 0; i--) { const j = next(i + 1); [values[i], values[j]] = [values[j], values[i]]; } return values; }

test("preview matches activeClips at half-open starts, ends, gaps and unsorted clip arrays", () => {
  const source = asset(), p = project([track("back", [clip("late", 90), clip("first", 0), clip("middle", 30)]), track("front", [clip("overlay", 15, 90)])], [source]);
  validateProject(p);
  const index = createPreviewIndex(p);
  for (let frame = 0; frame <= 121; frame++) sameItems(previewItemsAt(index, frame), activeClips(p, frame));
  assert.deepEqual(previewItemsAt(index, 30).map(item => item.clip.id), ["middle", "overlay"]);
  assert.deepEqual(previewItemsAt(index, 60).map(item => item.clip.id), ["overlay"]);
  assert.equal(previewItemsAt(index, 120).length, 0);
});

test("hidden tracks are excluded while muted, locked and audio layers retain original references and order", () => {
  const sound = { ...asset("music"), kind: "audio" };
  const p = project([track("hidden", [clip("hidden-clip", 0)], { hidden: true }), track("muted", [clip("muted-clip", 0)], { muted: true }), track("locked", [clip("locked-clip", 0)], { locked: true }), track("audio", [clip("audio-clip", 0, 30, { assetId: "music" })], { kind: "audio" })], [asset(), sound]);
  validateProject(p);
  const values = previewItemsAt(createPreviewIndex(p), 0);
  sameItems(values, activeClips(p, 0));
  assert.deepEqual(values.map(item => item.track.id), ["muted", "locked", "audio"]);
  assert.equal(values[0].track.muted, true);
  assert.equal(values[2].asset, sound);
});

test("text, image, empty and missing-asset queries keep the existing adapter behavior without validating or repairing graphs", () => {
  const p = project([track("missing", [clip("missing-media", 0, 30, { assetId: "missing" })]), track("text", [clip("title", 0, 30, { assetId: undefined, text: "Title" })], { kind: "text" }), track("empty", [])], []);
  sameItems(previewItemsAt(createPreviewIndex(p), 0), activeClips(p, 0));
  assert.equal(previewItemsAt(createPreviewIndex(p), 0).every(item => item.asset === undefined), true);
  assert.deepEqual(previewItemsAt(createPreviewIndex(project()), 0), []);
  const image = { ...asset("still"), kind: "image", hasAudio: false };
  const picture = project([track("image", [clip("still-clip", 0, 30, { assetId: "still" })])], [image]);
  validateProject(picture);
  assert.equal(previewItemsAt(createPreviewIndex(picture), 0)[0].asset, image);
});

test("invalid and out-of-bounds preview frames return nothing, including the 16-hour exclusive boundary", () => {
  const p = project([track("edge", [clip("last", MAX_PROJECT_FRAMES - 1, 1)])]);
  validateProject(p);
  const index = createPreviewIndex(p);
  for (const value of [-1, -.1, .5, NaN, Infinity, -Infinity, MAX_PROJECT_FRAMES, MAX_PROJECT_FRAMES + 1, Number.MAX_SAFE_INTEGER]) assert.deepEqual(previewItemsAt(index, value), []);
  assert.equal(previewItemsAt(index, MAX_PROJECT_FRAMES - 1)[0].clip, p.tracks[0].clips[0]);
});

test("indices cache immutable project, track and asset arrays without sorting or mutating originals", () => {
  const p = freeze(project([track("one", [clip("late", 90), clip("early", 0)])]));
  const before = JSON.stringify(p), index = createPreviewIndex(p), saved = createPreviewIndex({ ...p, revision: 1 });
  assert.equal(createPreviewIndex(p), index);
  assert.equal(saved.tracks, index.tracks);
  assert.equal(saved.assets, index.assets);
  assert.equal(index.tracks[0].clips, getTrackClipIndex(p.tracks[0].clips));
  assert.notEqual(createPreviewIndex({ ...p, assets: [...p.assets] }).assets, index.assets);
  assert.notEqual(createPreviewIndex({ ...p, tracks: [...p.tracks] }).tracks, index.tracks);
  assert.equal(previewItemsAt(index, 0)[0].clip, p.tracks[0].clips[1]);
  assert.equal(JSON.stringify(p), before);
});

test("history edits, undo, redo, hide changes and asset replacements cannot reuse stale query data", () => {
  let h = createHistory(project([track("one", [clip("portion", 30, 30)])]));
  const initial = h.present, originalIndex = createPreviewIndex(initial);
  h = commit(h, { type: "move", clipId: "portion", startFrame: 90 });
  assert.equal(previewItemsAt(createPreviewIndex(h.present), 30).length, 0);
  sameItems(previewItemsAt(createPreviewIndex(h.present), 90), activeClips(h.present, 90));
  h = undo(h);
  sameItems(previewItemsAt(createPreviewIndex(h.present), 30), activeClips(h.present, 30));
  assert.notEqual(createPreviewIndex(h.present), originalIndex);
  assert.notEqual(previewItemsAt(createPreviewIndex(h.present), 30)[0].clip, initial.tracks[0].clips[0]);
  assert.equal(previewItemsAt(createPreviewIndex(h.present), 30)[0].asset, initial.assets[0]);
  h = redo(h);
  assert.equal(previewItemsAt(createPreviewIndex(h.present), 90)[0].clip.id, "portion");
  h = commit(h, { type: "set-track", trackId: "one", patch: { hidden: true } });
  assert.equal(previewItemsAt(createPreviewIndex(h.present), 90).length, 0);
  const replacement = { ...initial.assets[0], name: "Replacement metadata", captions: [{ startFrame: 0, endFrame: 30, text: "New cue" }] };
  const changed = { ...initial, assets: [replacement] };
  assert.equal(previewItemsAt(createPreviewIndex(changed), 30)[0].asset, replacement);
  assert.equal(previewItemsAt(originalIndex, 30)[0].asset, initial.assets[0]);
});

test("seeded valid randomized graphs match activeClips for every integer frame and boundary", () => {
  const next = random(0xC017157);
  for (let run = 0; run < 20; run++) {
    const sources = Array.from({ length: 5 }, (_, i) => asset(`asset-${i}`));
    const tracks = Array.from({ length: 8 }, (_, layer) => {
      let cursor = next(20);
      const clips = Array.from({ length: 40 }, (_, i) => {
        const duration = 1 + next(20), value = clip(`${run}-${layer}-${i}`, cursor, duration, { assetId: sources[next(sources.length)].id, sourceInFrame: next(1000) });
        cursor += duration + next(10); return value;
      });
      return track(`layer-${layer}`, shuffle(clips, next), { hidden: next(5) === 0, muted: next(3) === 0 });
    });
    const p = project(tracks, sources); validateProject(p);
    const index = createPreviewIndex(p);
    for (let frame = 0; frame <= index.durationFrames; frame++) sameItems(previewItemsAt(index, frame), activeClips(p, frame));
  }
});

test("caption starts are inclusive and ends exclusive with original-array priority across tied unsorted overlaps", () => {
  const cues = freeze([{ startFrame: 50, endFrame: 100, text: "first in array" }, { startFrame: 0, endFrame: 70, text: "earlier in time" }, { startFrame: 50, endFrame: 120, text: "same start" }, { startFrame: 5, endFrame: 120, text: "long overlap" }, { startFrame: 120, endFrame: 121, text: "next" }]);
  const before = JSON.stringify(cues);
  for (let frame = 0; frame < 123; frame++) assert.equal(captionAtFrame(cues, frame), naiveCaption(cues, frame));
  assert.equal(captionAtFrame(cues, 50), cues[0]);
  assert.equal(captionAtFrame(cues, 100), cues[2]);
  assert.equal(captionAtFrame(cues, 120), cues[4]);
  assert.equal(JSON.stringify(cues), before);
});

test("seeded unsorted and overlapping randomized caption queries exactly match naive find", () => {
  const next = random(0xCA9710);
  for (let run = 0; run < 30; run++) {
    const cues = shuffle(Array.from({ length: 180 }, (_, i) => { const startFrame = next(1200); return { startFrame, endFrame: startFrame + 1 + next(180), text: `${run}-${i}` }; }), next);
    const boundaries = new Set([0, 1400, ...cues.flatMap(cue => [cue.startFrame - 1, cue.startFrame, cue.endFrame - 1, cue.endFrame])]);
    for (let frame = 0; frame < 1400; frame++) boundaries.add(frame);
    for (const frame of boundaries) assert.equal(captionAtFrame(cues, frame), naiveCaption(cues, frame));
  }
});

test("new caption arrays, changed cue timing and cue replacements use fresh indices and preserve identities", () => {
  const original = [{ startFrame: 30, endFrame: 60, text: "Old" }];
  assert.equal(captionAtFrame(original, 30), original[0]);
  const appended = [...original, { startFrame: 90, endFrame: 120, text: "Appended" }];
  assert.equal(captionAtFrame(appended, 90), appended[1]);
  const replacement = [{ ...original[0], startFrame: 90, endFrame: 120, text: "Replacement" }];
  assert.equal(captionAtFrame(replacement, 30), undefined);
  assert.equal(captionAtFrame(replacement, 90), replacement[0]);
  assert.equal(captionAtFrame(original, 30), original[0]);
  const prioritized = [appended[1], ...original];
  assert.equal(captionAtFrame(prioritized, 90), appended[1]);
});

test("50,000 chronological cues reuse their immutable index without reading the full source cue list per frame", () => {
  let startReads = 0, endReads = 0;
  const cues = Array.from({ length: 50000 }, (_, i) => Object.freeze({ get startFrame() { startReads++; return i * 30; }, get endFrame() { endReads++; return i * 30 + 15; }, text: String(i) }));
  Object.freeze(cues);
  assert.equal(captionAtFrame(cues, 1499970), cues.at(-1));
  startReads = 0; endReads = 0;
  for (const frame of [0, 15, 750000, 750015, 1499970, 1499985]) assert.equal(captionAtFrame(cues, frame), frame % 30 === 0 ? cues[frame / 30] : undefined);
  assert.ok(startReads < 120, `Repeated indexed queries read ${startReads} starts`);
  assert.ok(endReads < 12, `Repeated indexed queries read ${endReads} ends`);
});

test("dense overlapping captions and a long-spanning cue retain original precedence without dropping matches", () => {
  const dense = Array.from({ length: 5000 }, (_, i) => ({ startFrame: i, endFrame: 10000, text: String(i) })).reverse();
  for (const frame of [0, 1, 150, 4999, 5000, 9999, 10000]) assert.equal(captionAtFrame(dense, frame), naiveCaption(dense, frame));
  const spanning = [{ startFrame: 9000, endFrame: 9001, text: "Original winner" }, { startFrame: 0, endFrame: 10000, text: "Long" }, ...Array.from({ length: 9000 }, (_, i) => ({ startFrame: i, endFrame: i + 1, text: String(i) }))];
  assert.equal(captionAtFrame(spanning, 9000), spanning[0]);
  assert.equal(captionAtFrame(spanning, 9001), spanning[1]);
});

test("caption lookups use source time when a source portion is reused at different project times", () => {
  const cues = [{ startFrame: 300, endFrame: 330, text: "Source cue" }], source = asset("source", cues);
  const p = project([track("video", [clip("first-use", 0, 60, { sourceInFrame: 300 }), clip("second-use", 900, 60, { sourceInFrame: 300 })])], [source]);
  validateProject(p);
  const index = createPreviewIndex(p);
  for (const frame of [0, 29, 30, 900, 929, 930]) {
    const item = previewItemsAt(index, frame)[0];
    const sourceFrame = item.clip.sourceInFrame + frame - item.clip.startFrame;
    assert.equal(captionAtFrame(item.asset.captions, sourceFrame), frame % 900 < 30 ? cues[0] : undefined);
  }
  assert.equal(captionAtFrame(cues, 0), undefined);
  assert.equal(captionAtFrame(cues, 900), undefined);
});

test("empty, invalid and 16-hour caption boundaries are safe and half-open", () => {
  const cues = [{ startFrame: MAX_PROJECT_FRAMES - 1, endFrame: MAX_PROJECT_FRAMES, text: "Last frame" }];
  assert.equal(captionAtFrame(cues, MAX_PROJECT_FRAMES - 1), cues[0]);
  for (const frame of [-1, -.1, .1, NaN, Infinity, -Infinity, MAX_PROJECT_FRAMES, MAX_PROJECT_FRAMES + 1]) assert.equal(captionAtFrame(cues, frame), undefined);
  assert.equal(captionAtFrame([], 0), undefined);
});
