/** Synthetic CPU queries only: no browser, decode, rendering or RAM measurement. */
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { registerHooks } from "node:module";
registerHooks({ resolve(specifier, context, nextResolve) { try { return nextResolve(specifier, context); } catch (error) { if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context); throw error; } } });
const { activeClips, projectDuration, validateProject } = await import("../app/editor/model.ts");
const { createBlock } = await import("../app/editor/blocks.ts");
const { createPreviewIndex, previewItemsAt, captionAtFrame } = await import("../app/editor/playback.ts");

const duration = 15 * 3600 * 30, tracks = 16, perTrack = 625, captionCount = 45000;
const captions = Array.from({ length: captionCount }, (_, i) => ({ startFrame: i * 36, endFrame: i * 36 + 30, text: `Synthetic spoken cue ${i}` }));
const project = {
  schemaVersion: 1, id: "preview-benchmark", name: "Synthetic 15h preview graph", revision: 0, fps: 30, width: 1280, height: 720, background: "#10141A",
  assets: [{ id: "source", name: "Synthetic recording metadata", kind: "video", durationFrames: duration, hasAudio: true, url: "/api/editor/assets/source/media", captions, width: 1280, height: 720 }],
  tracks: Array.from({ length: tracks }, (_, t) => ({ id: `track-${t}`, name: `Track ${t}`, kind: "video", locked: false, hidden: false, muted: false, clips: Array.from({ length: perTrack }, (_, c) => {
    const startFrame = Math.floor(c * duration / perTrack), durationFrames = c === perTrack - 1 ? duration - startFrame : 600;
    const sourceInFrame = Math.min(Math.floor(((c + t * 31) % perTrack) * duration / perTrack), duration - durationFrames);
    return { id: `clip-${t}-${c}`, assetId: "source", startFrame, sourceInFrame, durationFrames, volume: 1, transform: { x: .5, y: .5, scale: 1 }, blocks: [createBlock("caption-pop", {}, `caption-${t}-${c}`)] };
  }).reverse() }))
};
validateProject(project);
assert.equal(projectDuration(project), duration);
const before = JSON.stringify(project);
const start = performance.now(), index = createPreviewIndex(project), buildMilliseconds = performance.now() - start;
const frames = Array.from({ length: 100 }, (_, i) => Math.floor((400 + i * 2) * duration / perTrack) + i % 600);
// Both paths execute equivalent active-layer selection, asset resolution, source
// offset, caption-block selection, caption query and result construction.
function query(frame, indexed) {
  const items = indexed ? previewItemsAt(index, frame) : activeClips(project, frame);
  return items.map(({ track, clip, asset }) => {
    const sourceFrame = clip.sourceInFrame + frame - clip.startFrame;
    const block = clip.blocks.find(block => block.blockId === "caption-pop");
    const cue = block && asset ? indexed ? captionAtFrame(asset.captions, sourceFrame) : asset.captions.find(cue => cue.startFrame <= sourceFrame && sourceFrame < cue.endFrame) : undefined;
    return { track, clip, asset, sourceFrame, cue };
  });
}
const coldStart = performance.now(), cold = query(frames[0], true), firstCombinedQueryMilliseconds = performance.now() - coldStart;
assert.equal(cold.length, tracks);
for (const frame of [...frames, 0, duration - 1, duration]) {
  const old = query(frame, false), current = query(frame, true);
  assert.equal(old.length, current.length);
  old.forEach((value, i) => {
    for (const key of ["track", "clip", "asset", "cue", "sourceFrame"]) assert.equal(current[i][key], value[key]);
  });
}
assert.equal(JSON.stringify(project), before);
let checksum = 0;
function sample(indexed) {
  for (let i = 0; i < 10; i++) query(frames[i], indexed);
  const elapsed = [];
  for (const frame of frames) {
    const start = performance.now(), result = query(frame, indexed);
    elapsed.push(performance.now() - start);
    checksum += result.reduce((sum, item) => sum + item.clip.durationFrames + (item.cue?.startFrame ?? 0), 0);
  }
  elapsed.sort((a, b) => a - b);
  return { medianMilliseconds: Number(elapsed[50].toFixed(4)), p95Milliseconds: Number(elapsed[95].toFixed(4)) };
}
// Work counts are outside the timed operations. This chronological, non-overlap
// fixture has at most one caption candidate per indexed point query. Binary
// searches still read O(log n) index entries; candidate counts exclude those.
const totals = { activeItems: 0, oldClipPredicateChecks: 0, indexedClipCandidates: 0, captionQueries: 0, oldCaptionPredicateChecks: 0, indexedCaptionCandidates: 0 };
for (const frame of frames) {
  const items = query(frame, false);
  totals.oldClipPredicateChecks += perTrack * tracks;
  totals.activeItems += items.length; totals.indexedClipCandidates += items.length;
  for (const item of items) {
    totals.captionQueries++;
    const position = captions.findIndex(cue => cue.startFrame <= item.sourceFrame && item.sourceFrame < cue.endFrame);
    totals.oldCaptionPredicateChecks += position === -1 ? captions.length : position + 1;
    totals.indexedCaptionCandidates += position === -1 ? 0 : 1;
  }
}
console.log(JSON.stringify({
  kind: "synthetic CPU combined active-layer and caption query; no browser, media or memory benchmark",
  runtime: process.version,
  graph: { hours: 15, durationFrames: duration, clips: 10000, tracks, assets: 1, sourceCaptions: captionCount, captionBlocks: 10000, valid: true },
  workload: { warmupsPerPath: 10, samplesPerPath: frames.length, firstProjectFrame: frames[0], lastProjectFrame: frames.at(-1), sourceMapping: "track-dependent reused source ranges", equivalentSelectionsAndReferenceIdentities: true, ...totals },
  firstPreviewIndexBuildMilliseconds: Number(buildMilliseconds.toFixed(4)),
  firstCombinedQueryIncludingLazyCaptionIndexMilliseconds: Number(firstCombinedQueryMilliseconds.toFixed(4)),
  oldCombinedQuery: sample(false),
  indexedCombinedQuery: sample(true),
  checksum,
  limitations: [
    "Validated synthetic graph and cue timings only; no real recording is loaded or decoded.",
    "Timing excludes React reconciliation/layout/paint, native media seek/buffering, uploads, HD processing and RAM.",
    "Sixteen simultaneous video layers still require sixteen native playback/decoder adapters; this query index does not reduce that workload.",
    "Candidate counts exclude binary-search probes, block/asset lookup and result allocation, which remain included in query timings.",
    "Immutable clip/asset/caption replacements rebuild affected indices; cold construction is reported separately.",
    "Dense overlapping captions or long cues spanning shorter cues can require O(n) candidate work; original Array.find priority is always retained."
  ]
}, null, 2));
