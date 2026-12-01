/** Synthetic graph planning benchmark only. No browser, decode, render or RAM claim. */
import { performance } from "node:perf_hooks";
import { registerHooks } from "node:module";
registerHooks({ resolve(specifier, context, nextResolve) { try { return nextResolve(specifier, context); } catch (error) { if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context); throw error; } } });
const { validateProject } = await import("../app/editor/model.ts");
const { timelineViewport, getTrackClipIndex, visibleTrackClips, rulerTicks } = await import("../app/editor/viewport.ts");

const duration = 15 * 3600 * 30, perTrack = 625, count = 16, pixelsPerSecond = 42;
const project = {
  schemaVersion: 1, id: "viewport-benchmark", name: "Synthetic 15h graph", revision: 0, fps: 30, width: 1280, height: 720, background: "#10141A",
  assets: [{ id: "source", name: "Synthetic recording metadata", kind: "video", durationFrames: duration, hasAudio: true, url: "/api/editor/assets/source/media", captions: [], width: 1280, height: 720 }],
  tracks: Array.from({ length: count }, (_, t) => ({ id: `track-${t}`, name: `Track ${t}`, kind: "video", locked: false, hidden: false, muted: false, clips: Array.from({ length: perTrack }, (_, c) => ({ id: `clip-${t}-${c}`, assetId: "source", startFrame: Math.floor(c * duration / perTrack), sourceInFrame: Math.floor(c * duration / perTrack), durationFrames: 600, volume: 1, transform: { x: .5, y: .5, scale: 1 }, blocks: [] })).reverse() }))
};
validateProject(project);
const viewport = timelineViewport({ scrollLeft: 12 * 3600 * pixelsPerSecond, clientWidth: 1590, pixelsPerSecond, contentFrames: duration + 450 });
const indexStart = performance.now(), indexes = project.tracks.map(track => getTrackClipIndex(track.clips)), indexMilliseconds = performance.now() - indexStart;
function oldClock(frame) {
  const seconds = Math.max(0, frame / 30), minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}.${String(Math.floor(frame % 30)).padStart(2, "0")}`;
}
function oldPlan() {
  const clips = project.tracks.flatMap(track => track.clips.map(clip => ({ id: clip.id, left: clip.startFrame / 30 * pixelsPerSecond, width: clip.durationFrames / 30 * pixelsPerSecond })));
  const ticks = Array.from({ length: Math.ceil((duration / 30 + 15) / 5) }, (_, i) => ({ left: i * pixelsPerSecond * 5, frame: i * 150, label: oldClock(i * 150).slice(0, 5) }));
  return { clipWrappers: clips.length, rulerLabels: ticks.length };
}
function newPlan() {
  const clips = indexes.flatMap(index => visibleTrackClips(index, viewport).map(clip => ({ id: clip.id, left: clip.startFrame / 30 * pixelsPerSecond, width: clip.durationFrames / 30 * pixelsPerSecond })));
  const ticks = rulerTicks(viewport);
  return { clipWrappers: clips.length, rulerLabels: ticks.length };
}
function sample(operation) {
  for (let i = 0; i < 10; i++) operation();
  const elapsed = [];
  for (let i = 0; i < 100; i++) { const start = performance.now(); operation(); elapsed.push(performance.now() - start); }
  elapsed.sort((a, b) => a - b);
  return { medianMilliseconds: Number(elapsed[50].toFixed(4)), p95Milliseconds: Number(elapsed[95].toFixed(4)) };
}
console.log(JSON.stringify({
  kind: "synthetic CPU graph planning; no browser, media or memory benchmark",
  runtime: process.version,
  graph: { hours: 15, clips: 10000, tracks: 16, valid: true },
  viewport: { clientWidth: 1590, labelWidth: 150, pixelsPerSecond, scrollSeconds: 12 * 3600, overscanPixels: 200 },
  firstIndexBuildMilliseconds: Number(indexMilliseconds.toFixed(4)),
  oldAllClipAndFiveSecondRulerPlan: { ...oldPlan(), ...sample(oldPlan) },
  indexedVisiblePlan: { ...newPlan(), ...sample(newPlan) },
  limitations: ["Counts estimate clip-wrapper and ruler-label elements only, not every child DOM element.", "Timing excludes React reconciliation/layout/paint, decoding, uploads, HD media processing and RAM.", "Indices are rebuilt when immutable clip-array references change.", "Dense visible windows still include every intersecting clip; no constant element-count guarantee."]
}, null, 2));
