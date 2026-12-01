// Real playback selection, consumed by Python's export parity tests. All imports
// resolve relative to this fixture's worktree; no built output or model needed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return next(`${specifier}.ts`, context);
    throw error;
  }
} });
const { captionAtFrame, createPreviewIndex, previewItemsAt } = await import("../app/editor/playback.ts");
const input = JSON.parse(readFileSync(0, "utf8"));
const before = JSON.stringify(input);
const cases = (input.cases ?? []).map(({ captions, frames }) => frames.map(frame => {
  const selected = captionAtFrame(captions, frame);
  assert.equal(selected, captions.find(cue => cue.startFrame <= frame && frame < cue.endFrame));
  return selected ? captions.indexOf(selected) : -1;
}));
const index = input.project && createPreviewIndex(input.project);
const project = (input.projectFrames ?? []).map(frame => previewItemsAt(index, frame).flatMap(({ track, clip, asset }) => {
  if (!clip.blocks.some(block => block.blockId === "caption-pop")) return [];
  const selected = asset && captionAtFrame(asset.captions, clip.sourceInFrame + frame - clip.startFrame);
  return selected ? [{ trackId: track.id, clipId: clip.id, text: selected.text }] : [];
}));
assert.equal(JSON.stringify(input), before, "Playback mutated its input graph/captions");
process.stdout.write(JSON.stringify({ cases, project }));
