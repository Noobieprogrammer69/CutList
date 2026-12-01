import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
registerHooks({ resolve(specifier, context, nextResolve) { try { return nextResolve(specifier, context); } catch (error) { if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context); throw error; } } });
const { createProject, createAsset, applyCommand, findClip, createHistory, commit, undo, redo, MAX_PROJECT_FRAMES } = await import("../app/editor/model.ts");
const { parseTimelinePayload, planTimelineDrop, planTimelineTrim, edgeAutoScroll } = await import("../app/editor/timeline.ts");
const track = (id, kind = "video") => ({ id, kind, name: id, locked: false, hidden: false, muted: false, clips: [] });
const noSnap = { snap: false };
const clipDrag = (clipId = "one", trackId = "video", grabOffsetFrames) => ({ type: "clip", clipId, trackId, ...(grabOffsetFrames === undefined ? {} : { grabOffsetFrames }) });
const assetDrag = (assetId = "source", sourceInFrame = 30, durationFrames = 60) => ({ type: "asset", assetId, sourceInFrame, durationFrames });
function fixture() {
  let p = createProject("Gestures", "project");
  for (const [id, kind] of [["source", "video"], ["music", "audio"], ["photo", "image"]]) p = applyCommand(p, { type: "add-asset", asset: createAsset({ id, kind, name: id, duration: 30, hasAudio: kind !== "image", url: `/api/editor/assets/${id}/media`, captions: kind === "video" ? [{ start: 0, end: 3, text: "Timed words" }] : [] }) });
  for (const t of [track("video"), track("overlay"), track("audio", "audio"), track("text", "text")]) p = applyCommand(p, { type: "add-track", track: t });
  p = applyCommand(p, { type: "insert", id: "one", assetId: "source", sourceInFrame: 30, durationFrames: 60, startFrame: 60, trackId: "video" });
  p = applyCommand(p, { type: "insert", id: "two", assetId: "source", sourceInFrame: 300, durationFrames: 90, startFrame: 180, trackId: "video" });
  p = applyCommand(p, { type: "insert", id: "three", assetId: "source", sourceInFrame: 600, durationFrames: 60, startFrame: 360, trackId: "video" });
  return p;
}
function valid(plan) { assert.equal(plan.valid, true, plan.reason); return plan; }
function rejected(plan, reason) { assert.equal(plan.valid, false); if (reason) assert.match(plan.reason, reason); }

test("untrusted drag data is strict, finite, bounded and never throws", () => {
  for (const value of [null, [], 1, "{", "null", {}, { type: "unknown" }, { ...assetDrag(), durationFrames: 1.5 }, { ...assetDrag(), sourceInFrame: -1 }, { ...assetDrag(), durationFrames: Infinity }, { ...assetDrag(), sourceInFrame: MAX_PROJECT_FRAMES }, { ...clipDrag(), grabOffsetFrames: NaN }, { ...assetDrag(), shell: "x" }, { type: "block", blockId: "run-code" }, "x".repeat(4097), { get type() { throw Error("bad"); } }, Object.create(assetDrag()), { ...assetDrag(), [Symbol("extra")]: true }]) assert.equal(parseTimelinePayload(value), null);
  assert.deepEqual(parseTimelinePayload(JSON.stringify(assetDrag())), assetDrag());
  assert.deepEqual(parseTimelinePayload(clipDrag("one", "video", 10)), clipDrag("one", "video", 10));
  rejected(planTimelineDrop(fixture(), null, "video", 1));
  for (const n of [NaN, Infinity, Number.MAX_VALUE]) rejected(planTimelineDrop(fixture(), clipDrag(), "video", n));
});

test("drop previews use the exact validated command and stable insertion IDs", () => {
  const p = fixture(), before = structuredClone(p);
  const proposal = valid(planTimelineDrop(p, assetDrag(), "overlay", 32, noSnap));
  assert.deepEqual(planTimelineDrop(p, assetDrag(), "overlay", 32, noSnap), proposal);
  const next = applyCommand(p, proposal.command), inserted = findClip(next, proposal.clipId).clip;
  assert.equal(inserted.startFrame, proposal.startFrame); assert.equal(inserted.durationFrames, proposal.durationFrames);
  assert.equal(proposal.trackId, "overlay"); assert.deepEqual(p, before);
  const second = valid(planTimelineDrop(next, assetDrag(), "overlay", 120, noSnap));
  assert.notEqual(second.clipId, proposal.clipId);
});

test("free moves preserve grab offset across tracks and reject collisions atomically", () => {
  const p = fixture();
  const plan = valid(planTimelineDrop(p, clipDrag("one", "video", 25), "overlay", 225, noSnap));
  assert.equal(plan.startFrame, 200);
  const next = applyCommand(p, plan.command);
  assert.equal(findClip(next, "one").track.id, "overlay"); assert.equal(findClip(next, "one").clip.sourceInFrame, 30);
  assert.equal(valid(planTimelineDrop(p, clipDrag("one", "video", 25), "overlay", 10, noSnap)).startFrame, 0);
  rejected(planTimelineDrop(p, clipDrag("one", "video", 60), "overlay", 300), /inside/);
  rejected(planTimelineDrop(next, clipDrag("two"), "overlay", 210, noSnap), /overlap/);
  assert.equal(findClip(next, "one").clip.startFrame, 200);
});

test("same-track hits reorder using chronological indices and preserve source ranges", () => {
  const p = fixture();
  const plan = valid(planTimelineDrop(p, clipDrag("three"), "video", 190, noSnap));
  assert.deepEqual(plan.command, { type: "reorder", trackId: "video", clipId: "three", toIndex: 1 });
  assert.equal(plan.startFrame, 60);
  const next = applyCommand(p, plan.command);
  assert.deepEqual(next.tracks[0].clips.map(c => [c.id, c.startFrame, c.sourceInFrame]), [["one", 0, 30], ["three", 60, 600], ["two", 120, 300]]);
  assert.equal(valid(planTimelineDrop(p, clipDrag("one", "video", 10), "video", 300, noSnap)).command.type, "move");
});

test("both source and destination locks and incompatible or stale references reject", () => {
  const p = fixture(), locked = applyCommand(p, { type: "set-track", trackId: "video", patch: { locked: true } });
  rejected(planTimelineDrop(locked, clipDrag(), "overlay", 0), /Unlock/);
  rejected(planTimelineDrop(locked, assetDrag(), "video", 0), /Unlock/);
  rejected(planTimelineDrop(p, clipDrag(), "audio", 0), /compatible/);
  rejected(planTimelineDrop(p, assetDrag("music"), "video", 0), /audio track/);
  rejected(planTimelineDrop(p, assetDrag(), "text", 0), /video track/);
  rejected(planTimelineDrop(p, clipDrag("one", "overlay"), "video", 300), /moved/);
  rejected(planTimelineDrop(p, clipDrag("missing"), "video", 300), /no longer exists/);
  rejected(planTimelineDrop(p, assetDrag("missing"), "video", 300), /Import/);
  rejected(planTimelineDrop(p, assetDrag("source", 899, 2), "overlay", 300), /past the recording/);
  rejected(planTimelineDrop(p, assetDrag(), "missing", 300), /no longer exists/);
});

test("snapping aligns either clip edge, accepts pixel-derived thresholds and excludes itself", () => {
  const p = fixture();
  assert.equal(valid(planTimelineDrop(p, assetDrag(), "overlay", 124, { snapThresholdFrames: 4 })).startFrame, 120);
  assert.equal(valid(planTimelineDrop(p, assetDrag(), "overlay", 124, { snapThresholdFrames: 3.9 })).startFrame, 124);
  assert.equal(valid(planTimelineDrop(p, assetDrag(), "overlay", 303, { snapThresholdFrames: 4 })).startFrame, 300, "end snaps to existing start360");
  assert.equal(valid(planTimelineDrop(p, clipDrag(), "overlay", 64, { snapThresholdFrames: 5 })).startFrame, 64, "own start60 excluded");
  assert.equal(valid(planTimelineDrop(p, clipDrag(), "overlay", 47, { playheadFrame: 50, snapThresholdFrames: 4 })).startFrame, 50);
  rejected(planTimelineDrop(p, assetDrag(), "overlay", 1, { snapThresholdFrames: NaN }), /snapping/);
  const reorderedTracks = { ...p, tracks: [...p.tracks].reverse() };
  assert.equal(valid(planTimelineDrop(reorderedTracks, assetDrag(), "overlay", 303, { snapThresholdFrames: 4 })).startFrame, 300);
});

test("blocks require a real compatible target, captions and audio evidence", () => {
  const p = fixture(), caption = { type: "block", blockId: "caption-pop" };
  valid(planTimelineDrop(p, caption, "video", 65));
  rejected(planTimelineDrop(p, caption, "video", 120), /directly/);
  rejected(planTimelineDrop(p, caption, "overlay", 70, { targetClipId: "one" }), /directly/);
  const explicit = valid(planTimelineDrop(p, caption, "video", 0, { targetClipId: "one" }));
  assert.equal(explicit.clipId, "one"); assert.equal(explicit.startFrame, 60);
  const withoutCaptions = structuredClone(p); withoutCaptions.assets[0].captions = [];
  rejected(planTimelineDrop(withoutCaptions, caption, "video", 70), /timed captions/);
  const image = applyCommand(p, { type: "insert", assetId: "photo", sourceInFrame: 0, durationFrames: 100, trackId: "overlay", id: "image" });
  rejected(planTimelineDrop(image, { type: "block", blockId: "audio-fade" }, "overlay", 50), /no audio/);
});

test("start trims keep the right edge fixed and advance or restore matching source frames", () => {
  const p = fixture();
  let plan = valid(planTimelineTrim(p, "one", "start", 85, noSnap));
  let next = findClip(applyCommand(p, plan.command), "one").clip;
  assert.deepEqual([next.startFrame, next.sourceInFrame, next.durationFrames], [85, 55, 35]);
  assert.equal(next.startFrame + next.durationFrames, 120);
  plan = valid(planTimelineTrim(p, "one", "start", -200, noSnap));
  next = findClip(applyCommand(p, plan.command), "one").clip;
  assert.deepEqual([next.startFrame, next.sourceInFrame, next.durationFrames], [30, 0, 90]);
  const oneFrame = valid(planTimelineTrim(p, "one", "start", 1000, noSnap));
  assert.equal(oneFrame.startFrame, 119); assert.equal(oneFrame.durationFrames, 1);
});

test("trims clamp to neighbor collisions and source ends without ripple", () => {
  const p = fixture();
  const start = valid(planTimelineTrim(p, "two", "start", 0, noSnap));
  assert.deepEqual([start.startFrame, start.durationFrames], [120, 150]);
  const end = valid(planTimelineTrim(p, "one", "end", 99999, noSnap));
  assert.equal(end.durationFrames, 120);
  const next = applyCommand(p, end.command);
  assert.equal(findClip(next, "two").clip.startFrame, 180);
  const sourceEnd = valid(planTimelineTrim(p, "three", "end", 10000, noSnap));
  assert.equal(sourceEnd.durationFrames, 300);
  const oneFrame = valid(planTimelineTrim(p, "one", "end", -100, noSnap));
  assert.equal(oneFrame.durationFrames, 1);
});

test("trim snapping excludes own edge and uses a deterministic exact boundary", () => {
  const p = fixture();
  assert.equal(valid(planTimelineTrim(p, "one", "end", 124, { snapThresholdFrames: 5 })).durationFrames, 64);
  const plan = valid(planTimelineTrim(p, "one", "end", 178, { snapThresholdFrames: 3 }));
  assert.equal(plan.startFrame + plan.durationFrames, 180); assert.equal(plan.snapped, true);
  assert.equal(valid(planTimelineTrim(p, "one", "start", 63, { snapThresholdFrames: 4 })).startFrame, 63);
  rejected(planTimelineTrim(p, "one", "end", NaN), /finite/);
  rejected(planTimelineTrim(p, "missing", "end", 100), /no longer exists/);
  rejected(planTimelineTrim(p, "one", "other", 100), /start or end/);
});

test("text and images keep their supported model source semantics", () => {
  let p = fixture();
  p = applyCommand(p, { type: "insert-text", id: "title", trackId: "text", startFrame: 60, durationFrames: 60, text: "Title" });
  p = applyCommand(p, { type: "insert", id: "still", trackId: "overlay", assetId: "photo", sourceInFrame: 20, startFrame: 100, durationFrames: 60 });
  const textStart = valid(planTimelineTrim(p, "title", "start", 0, noSnap));
  assert.equal(findClip(applyCommand(p, textStart.command), "title").clip.sourceInFrame, 0);
  const textEnd = valid(planTimelineTrim(p, "title", "end", MAX_PROJECT_FRAMES + 100, noSnap));
  assert.equal(textEnd.startFrame + textEnd.durationFrames, MAX_PROJECT_FRAMES);
  const imageStart = valid(planTimelineTrim(p, "still", "start", 0, noSnap));
  assert.equal(imageStart.startFrame, 80); assert.equal(imageStart.durationFrames, 80);
  const imageEnd = valid(planTimelineTrim(p, "still", "end", 2000, noSnap));
  assert.equal(imageEnd.durationFrames, 880);
  const locked = applyCommand(p, { type: "set-track", trackId: "text", patch: { locked: true } });
  rejected(planTimelineTrim(locked, "title", "end", 100), /Unlock/);
});

test("any number of previews and cancellation consume no undo, one commit consumes one", () => {
  let h = createHistory(fixture());
  const original = h.present;
  for (let frame = 125; frame < 180; frame++) valid(planTimelineTrim(h.present, "one", "end", frame, noSnap));
  assert.equal(h.past.length, 0); assert.equal(h.present, original, "cancelling is discarding pure proposals");
  const proposal = valid(planTimelineTrim(h.present, "one", "end", 160, noSnap));
  h = commit(h, proposal.command); assert.equal(h.past.length, 1);
  assert.equal(findClip(h.present, "one").clip.durationFrames, 100);
  h = undo(h); assert.equal(findClip(h.present, "one").clip.durationFrames, 60);
  h = redo(h); assert.equal(findClip(h.present, "one").clip.durationFrames, 100);
});

test("edge scrolling is bounded, directional and stops outside valid geometry", () => {
  assert.equal(edgeAutoScroll(200, 100, 500), 0);
  assert.equal(edgeAutoScroll(100, 100, 500), -18);
  assert.equal(edgeAutoScroll(500, 100, 500), 18);
  assert.equal(edgeAutoScroll(120, 100, 500, 10), -6);
  assert.equal(edgeAutoScroll(-500, 100, 500, 10), -10);
  for (const args of [[NaN, 100, 500], [100, 500, 100], [100, 100, 500, -1], [100, 100, 500, Infinity]]) assert.equal(edgeAutoScroll(...args), 0);
});
