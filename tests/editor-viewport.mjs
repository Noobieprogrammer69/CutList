import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
registerHooks({ resolve(specifier, context, nextResolve) { try { return nextResolve(specifier, context); } catch (error) { if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context); throw error; } } });
const { MAX_PROJECT_FRAMES } = await import("../app/editor/model.ts");
const { timelineViewport, getTrackClipIndex, visibleTrackClips, rulerTicks, zoomScrollLeft, revealFrameScrollLeft, MAX_PINNED_CLIPS, MAX_RULER_TICKS, TIMELINE_LABEL_WIDTH } = await import("../app/editor/viewport.ts");
const clip = (id, startFrame, durationFrames = 30) => ({ id, startFrame, durationFrames, sourceInFrame: 0, volume: 1, blocks: [], transform: { x: .5, y: .5, scale: 1 } });
const geometry = (overrides = {}) => timelineViewport({ scrollLeft: 0, clientWidth: 1150, pixelsPerSecond: 30, contentFrames: 30000, overscanPixels: 0, ...overrides });
const ids = values => values.map(value => value.id);
const approximately = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} differs from ${expected}`);

test("half-open query excludes touching neighbors and retains crossing long clips", () => {
  const clips = [clip("ends-at-left", 0, 120), clip("crossing", 120, 1000), clip("right-edge", 1120, 60)];
  const index = getTrackClipIndex(clips);
  assert.deepEqual(ids(visibleTrackClips(index, { startFrame: 120, endFrame: 1120 })), ["crossing"]);
  assert.deepEqual(ids(visibleTrackClips(index, { startFrame: 200, endFrame: 220 })), ["crossing"]);
  assert.deepEqual(ids(visibleTrackClips(index, { startFrame: 1120, endFrame: 1180 })), ["right-edge"]);
  assert.deepEqual(visibleTrackClips(index, { startFrame: 400, endFrame: 400 }), []);
});

test("unsorted server arrays are indexed once without changing clips, order or source ranges", () => {
  const clips = [clip("late", 1000), clip("early", 0), clip("middle", 500)], before = structuredClone(clips);
  const index = getTrackClipIndex(clips);
  assert.equal(getTrackClipIndex(clips), index);
  assert.notEqual(getTrackClipIndex([...clips]), index);
  assert.deepEqual(ids(index.clips), ["early", "middle", "late"]);
  const queried = visibleTrackClips(index, { startFrame: 0, endFrame: 1030 });
  assert.equal(queried[0], clips[1]); assert.equal(queried[2], clips[0]);
  assert.deepEqual(clips, before);
});

test("bounded explicit pins retain offscreen identities and disappear when unpinned", () => {
  const clips = Array.from({ length: 30 }, (_, index) => clip(`clip-${index}`, index * 60));
  const index = getTrackClipIndex(clips), window = { startFrame: 600, endFrame: 630 };
  const selected = visibleTrackClips(index, window, { pinnedIds: ["clip-20", "clip-0", "clip-10", "clip-20", "missing"] });
  assert.deepEqual(ids(selected), ["clip-0", "clip-10", "clip-20"]);
  assert.equal(selected[2], clips[20]);
  assert.deepEqual(ids(visibleTrackClips(index, window)), ["clip-10"]);
  const bounded = visibleTrackClips(index, { startFrame: 0, endFrame: 0 }, { pinnedIds: clips.map(value => value.id) });
  assert.equal(bounded.length, MAX_PINNED_CLIPS);
  assert.deepEqual(ids(bounded), clips.slice(0, MAX_PINNED_CLIPS).map(value => value.id));
  const afterRemoval = getTrackClipIndex(clips.filter(value => value.id !== "clip-20"));
  assert.deepEqual(ids(visibleTrackClips(afterRemoval, window, { pinnedIds: ["clip-20", "missing"] })), ["clip-10"]);
  assert.deepEqual(visibleTrackClips(getTrackClipIndex([]), window, { pinnedIds: ["missing"] }), []);
});

test("sticky labels and fractional pixels use exposed time floor/ceil, with bounded overscan", () => {
  const view = geometry({ scrollLeft: 300.5, clientWidth: 950, pixelsPerSecond: 60 });
  assert.equal(view.visibleWidth, 800);
  assert.equal(view.visibleStartFrame, 150); assert.equal(view.visibleEndFrame, 551);
  assert.equal(view.startFrame, 150); assert.equal(view.endFrame, 551);
  const padded = timelineViewport({ scrollLeft: 300.5, clientWidth: 950, pixelsPerSecond: 60, contentFrames: 30000 });
  assert.equal(padded.startFrame, 50); assert.equal(padded.endFrame, 651);
  const bounded = geometry({ scrollLeft: 3000, overscanPixels: 999999 });
  assert.equal(bounded.startFrame, 2000); assert.equal(bounded.endFrame, 5000);
});

test("resizing clamps stale scroll to real content and never advances time by label width", () => {
  const before = geometry({ scrollLeft: 2500, clientWidth: 650, contentFrames: 3000 });
  assert.equal(before.scrollLeft, 2500); assert.equal(before.visibleStartFrame, 2500);
  const wider = geometry({ scrollLeft: before.scrollLeft, clientWidth: 1650, contentFrames: 3000 });
  assert.equal(wider.scrollLeft, 1500); assert.equal(wider.visibleEndFrame, 3000);
  const tiny = geometry({ scrollLeft: 100, clientWidth: TIMELINE_LABEL_WIDTH - 1 });
  assert.equal(tiny.visibleWidth, 0); assert.equal(tiny.startFrame, tiny.endFrame);
  assert.deepEqual(rulerTicks(tiny), []);
});

test("unmeasured, negative and nonfinite DOM geometry produces bounded safe empty windows", () => {
  const bad = timelineViewport({ scrollLeft: Infinity, clientWidth: NaN, pixelsPerSecond: NaN, contentFrames: -1 });
  assert.deepEqual([bad.startFrame, bad.endFrame, bad.scrollLeft, bad.visibleWidth], [0, 0, 0, 0]);
  assert.equal(bad.pixelsPerSecond, 42);
  assert.equal(geometry({ pixelsPerSecond: -100 }).pixelsPerSecond, 8);
  assert.equal(geometry({ pixelsPerSecond: 500 }).pixelsPerSecond, 120);
  assert.equal(geometry({ contentFrames: Number.MAX_SAFE_INTEGER }).contentFrames, MAX_PROJECT_FRAMES);
  for (const view of [bad, geometry({ scrollLeft: -20, overscanPixels: NaN }), geometry({ contentFrames: 0 })]) {
    for (const value of Object.values(view)) assert.equal(Number.isFinite(value), true);
    assert.ok(view.startFrame >= 0 && view.endFrame >= view.startFrame && view.endFrame <= view.contentFrames);
  }
});

test("far-end 16-hour geometry is accurate at both supported zoom extremes", () => {
  for (const pixelsPerSecond of [8, 120]) {
    const view = geometry({ pixelsPerSecond, scrollLeft: Number.MAX_SAFE_INTEGER, contentFrames: MAX_PROJECT_FRAMES });
    assert.equal(view.visibleEndFrame, MAX_PROJECT_FRAMES);
    assert.equal(view.endFrame, MAX_PROJECT_FRAMES);
    assert.ok(view.visibleStartFrame > MAX_PROJECT_FRAMES - 4000);
    const last = clip("last", MAX_PROJECT_FRAMES - 30, 30);
    assert.equal(visibleTrackClips(getTrackClipIndex([last]), view)[0], last);
    const ticks = rulerTicks(view);
    assert.ok(ticks.length > 0 && ticks.length <= MAX_RULER_TICKS);
    assert.ok(ticks.at(-1).label.startsWith("16:") || ticks.at(-1).label.startsWith("15:59:"));
    assert.ok(ticks.every(tick => tick.frame <= MAX_PROJECT_FRAMES));
  }
});

test("ruler covers visible window only and formats hours, minutes and seconds without truncation", () => {
  const at = seconds => geometry({ scrollLeft: seconds * 30, contentFrames: MAX_PROJECT_FRAMES, clientWidth: 450 });
  assert.equal(rulerTicks(at(0))[0].label, "00:00");
  assert.equal(rulerTicks(at(3598)).find(tick => tick.frame === 3600 * 30)?.label, "1:00:00");
  assert.equal(rulerTicks(at(15 * 3600 + 42)).find(tick => tick.frame === (15 * 3600 + 45) * 30)?.label, "15:00:45");
  for (const pixelsPerSecond of [8, 120]) {
    const view = geometry({ pixelsPerSecond, scrollLeft: 15 * 3600 * pixelsPerSecond, contentFrames: MAX_PROJECT_FRAMES, overscanPixels: 200 });
    const ticks = rulerTicks(view);
    assert.ok(ticks.length < 50);
    assert.ok(ticks.every(tick => tick.frame >= view.startFrame && tick.frame <= view.endFrame));
    assert.ok(ticks.every(tick => tick.left === tick.frame / 30 * pixelsPerSecond));
    assert.ok(ticks.slice(1).every((tick, index) => tick.left - ticks[index].left >= 79.99));
  }
});

test("ruler output remains bounded even with unrealistic huge measured viewport widths", () => {
  const full = geometry({ clientWidth: 1e12, contentFrames: MAX_PROJECT_FRAMES, overscanPixels: 1e12 });
  assert.ok(rulerTicks(full, 20).length <= MAX_RULER_TICKS);
  assert.ok(rulerTicks(full, NaN).every(tick => Number.isInteger(tick.frame)));
});

test("zoom preserves the temporal center or explicit anchor except necessary boundary clamps", () => {
  for (const [oldZoom, newZoom] of [[8, 120], [120, 8], [42, 80]]) {
    const old = geometry({ pixelsPerSecond: oldZoom, scrollLeft: 10000, contentFrames: MAX_PROJECT_FRAMES });
    const changed = zoomScrollLeft(oldZoom, newZoom, old.scrollLeft, 1150, MAX_PROJECT_FRAMES);
    assert.ok(Math.abs((old.scrollLeft + 500) / oldZoom - (changed + 500) / newZoom) < 1e-8);
  }
  approximately(zoomScrollLeft(30, 60, 500, 1150, 30000, 0), 1000);
  assert.equal(zoomScrollLeft(120, 8, 0, 1150, 3000), 0);
  assert.equal(zoomScrollLeft(8, 120, Number.MAX_SAFE_INTEGER, 1150, 30000, 1000), 119000);
});

test("revealing frames moves only as required, handles end bounds and keeps zero-width stable", () => {
  const view = geometry({ scrollLeft: 1000, clientWidth: 1150 });
  assert.equal(revealFrameScrollLeft(1500, view), 1000);
  approximately(revealFrameScrollLeft(500, view), 468);
  approximately(revealFrameScrollLeft(2500, view), 1532);
  assert.equal(revealFrameScrollLeft(0, view), 0);
  assert.equal(revealFrameScrollLeft(999999, view), 29000);
  const tiny = geometry({ clientWidth: 100, scrollLeft: 500 });
  assert.equal(revealFrameScrollLeft(5000, tiny), tiny.scrollLeft);
});

test("culling matches naive intersection on a dense mathematical interval stress case without dropping visible clips", () => {
  const clips = Array.from({ length: 10000 }, (_, i) => clip(`dense-${i}`, i, 1)).reverse();
  const index = getTrackClipIndex(clips);
  for (const [startFrame, endFrame] of [[0, 1], [500, 505], [9000, 10000], [0, 10000]]) {
    const actual = visibleTrackClips(index, { startFrame, endFrame });
    const expected = clips.filter(c => c.startFrame < endFrame && c.startFrame + c.durationFrames > startFrame).sort((a, b) => a.startFrame - b.startFrame);
    assert.deepEqual(actual, expected);
  }
  assert.equal(visibleTrackClips(index, { startFrame: 0, endFrame: 10000 }).length, 10000);
});
