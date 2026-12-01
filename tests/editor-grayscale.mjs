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
const { createAsset, createProject, applyCommand, createHistory, commit, undo, redo, findClip, parseProject, serializeProject, validateProject } = await import("../app/editor/model.ts");

function projectWithAsset(kind, id = kind) {
  const asset = createAsset({ id, name: `${id}.media`, kind, duration: 5, hasAudio: kind !== "image", url: `/api/editor/assets/${id}/media`, ...(kind !== "audio" ? { width: 320, height: 180 } : {}), captions: kind === "video" ? [{ start: 0, end: 1, text: "Caption" }] : [] });
  let project = applyCommand(createProject("Test", "project"), { type: "add-asset", asset });
  project = applyCommand(project, { type: "insert", assetId: id, sourceInFrame: 0, durationFrames: 60, id: `${id}-clip` });
  return project;
}

test("grayscale is a declarative, parameterless free visual block", () => {
  const def = getBlock("grayscale");
  assert.deepEqual([def.version, def.name, def.category, def.compatibleTargets, def.durationRule, def.entitlement, def.parameters], [1, "Black & white", "visual", ["video"], "clip", "free", {}]);
  assert.deepEqual(createBlock("grayscale", {}, "block"), { id: "block", blockId: "grayscale", version: 1, parameters: {} });
  assert.throws(() => createBlock("grayscale", { strength: 1 }), /Unknown/);
});

test("four distinct video blocks serialize and grayscale undo/redo is atomic", () => {
  let project = projectWithAsset("video");
  for (const blockId of ["caption-pop", "punch-in", "audio-fade"]) project = applyCommand(project, { type: "apply-block", clipId: "video-clip", blockId });
  let history = createHistory(project);
  history = commit(history, { type: "apply-block", clipId: "video-clip", blockId: "grayscale" });
  const applied = findClip(history.present, "video-clip").clip;
  assert.deepEqual(applied.blocks.map(block => block.blockId), ["caption-pop", "punch-in", "audio-fade", "grayscale"]);
  assert.equal(history.past.length, 1);
  assert.deepEqual(parseProject(serializeProject(history.present)), history.present);
  const before = undo(history); assert.equal(findClip(before.present, "video-clip").clip.blocks.length, 3);
  assert.deepEqual(findClip(redo(before).present, "video-clip").clip.blocks, applied.blocks);
  const invalid = structuredClone(history.present); findClip(invalid, "video-clip").clip.blocks.push(createBlock("visual-fade", {}, "fifth"), createBlock("grayscale", {}, "sixth"));
  assert.throws(() => validateProject(invalid), /Invalid edit blocks/);
});

test("grayscale applies to an image and rejects audio and text without modifying them", () => {
  let project = projectWithAsset("image");
  project = applyCommand(project, { type: "apply-block", clipId: "image-clip", blockId: "grayscale" });
  assert.equal(findClip(project, "image-clip").clip.blocks[0].blockId, "grayscale");
  assert.deepEqual(parseProject(serializeProject(project)), project);
  const audio = projectWithAsset("audio"), snapshot = serializeProject(audio);
  assert.throws(() => applyCommand(audio, { type: "apply-block", clipId: "audio-clip", blockId: "grayscale" }), /not compatible/);
  assert.equal(serializeProject(audio), snapshot);
  const text = applyCommand(audio, { type: "insert-text", id: "title", text: "Title" });
  assert.throws(() => applyCommand(text, { type: "apply-block", clipId: "title", blockId: "grayscale" }), /not compatible/);
});
