import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
registerHooks({ resolve(specifier, context, nextResolve) {
  try { return nextResolve(specifier, context); }
  catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    throw error;
  }
} });
const { getBlock, createBlock } = await import("../app/editor/blocks.ts");
const { visualFadeOpacity } = await import("../app/editor/visual-fade.ts");
const { createAsset, createProject, applyCommand, createHistory, commit, undo, redo, findClip, parseProject, serializeProject, validateProject } = await import("../app/editor/model.ts");

function projectWithAsset(kind, id = kind) {
  const asset = createAsset({ id, name: `${id}.media`, kind, duration: 5, hasAudio: kind !== "image", url: `/api/editor/assets/${id}/media`, ...(kind !== "audio" ? { width: 320, height: 180 } : {}), captions: kind === "video" ? [{ start: 0, end: 1, text: "Caption" }] : [] });
  let project = applyCommand(createProject("Test", "project"), { type: "add-asset", asset });
  return applyCommand(project, { type: "insert", assetId: id, sourceInFrame: 0, durationFrames: 60, id: `${id}-clip` });
}
function clip(durationFrames, frames = 9, startFrame = 100) {
  return { startFrame, durationFrames, blocks: [createBlock("visual-fade", { frames }, "fade")] };
}
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

test("visual fade registry is clip-scoped and validates whole-frame settings", () => {
  const block = getBlock("visual-fade");
  assert.deepEqual([block.version, block.category, block.compatibleTargets, block.durationRule, block.entitlement], [1, "visual", ["video"], "clip", "free"]);
  assert.equal(createBlock("visual-fade", {}, "a").parameters.frames, 9);
  for (const frames of [0, 301, 1.5, Infinity, "9", true]) assert.throws(() => createBlock("visual-fade", { frames }), /whole number/);
  for (const frames of [1, 300]) assert.equal(createBlock("visual-fade", { frames }).parameters.frames, frames);
  assert.throws(() => createBlock("visual-fade", { code: "x" }), /Unknown/);
});

test("midpoint opacity is symmetric, clipped to duration and project-relative", () => {
  const full = clip(30);
  for (const [frame, expected] of [[100, 1/18], [108, 17/18], [109, 1], [120, 1], [121, 17/18], [129, 1/18]]) close(visualFadeOpacity(full, frame), expected);
  assert.equal(visualFadeOpacity(full, 99), 0); assert.equal(visualFadeOpacity(full, 130), 0);
  close(visualFadeOpacity(clip(1), 100), 1);
  for (const frame of [100, 101]) close(visualFadeOpacity(clip(2), frame), .5);
  [1/3, 1, 1/3].forEach((value, i) => close(visualFadeOpacity(clip(3), 100 + i), value));
  const explicit = clip(10, 2); [0.25, 0.75, 1, 1, 1, 1, 1, 1, .75, .25].forEach((value, i) => close(visualFadeOpacity(explicit, 100 + i), value));
  assert.equal(visualFadeOpacity({ startFrame: 0, durationFrames: 3, blocks: [] }, 0), 1);
});

test("five blocks survive serialization; updating the fade is one undoable command", () => {
  let project = projectWithAsset("video");
  for (const blockId of ["caption-pop", "punch-in", "audio-fade", "grayscale", "visual-fade"]) project = applyCommand(project, { type: "apply-block", clipId: "video-clip", blockId });
  assert.deepEqual(parseProject(serializeProject(project)), project);
  const original = findClip(project, "video-clip").clip.blocks.find(block => block.blockId === "visual-fade");
  let history = commit(createHistory(project), { type: "apply-block", clipId: "video-clip", blockId: "visual-fade", parameters: { frames: 15 } });
  const changed = findClip(history.present, "video-clip").clip.blocks.find(block => block.blockId === "visual-fade");
  assert.equal(changed.id, original.id); assert.equal(changed.parameters.frames, 15); assert.equal(history.past.length, 1);
  history = undo(history); assert.equal(findClip(history.present, "video-clip").clip.blocks.find(block => block.blockId === "visual-fade").parameters.frames, 9);
  history = redo(history); assert.equal(findClip(history.present, "video-clip").clip.blocks.find(block => block.blockId === "visual-fade").parameters.frames, 15);
  const invalid = structuredClone(history.present); findClip(invalid, "video-clip").clip.blocks.push(createBlock("grayscale", {}, "sixth"));
  assert.throws(() => validateProject(invalid), /Invalid edit blocks/);
});

test("video and image are compatible; audio and title clips reject fade", () => {
  let image = projectWithAsset("image"); image = applyCommand(image, { type: "apply-block", clipId: "image-clip", blockId: "visual-fade" });
  assert.deepEqual(parseProject(serializeProject(image)), image);
  const audio = projectWithAsset("audio");
  assert.throws(() => applyCommand(audio, { type: "apply-block", clipId: "audio-clip", blockId: "visual-fade" }), /not compatible/);
  const title = applyCommand(audio, { type: "insert-text", id: "title", text: "Title" });
  assert.throws(() => applyCommand(title, { type: "apply-block", clipId: "title", blockId: "visual-fade" }), /not compatible/);
});
