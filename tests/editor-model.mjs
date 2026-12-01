import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Node >=22.18 strips types but requires explicit ESM extensions. The application
// uses Next's bundler resolution; this test-only hook resolves its local TS imports.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try { return nextResolve(specifier, context); }
    catch (error) {
      if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw error;
    }
  },
});

const model = await import("../app/editor/model.ts");
const { BLOCK_REGISTRY, createBlock } = await import("../app/editor/blocks.ts");
const { createProject, createHistory, createAsset, applyCommand, commit, undo, redo, validateProject, serializeProject, parseProject, findClip, activeClips, projectDuration, secondsToFrames } = model;

function fixture() {
  let project = createProject("Two source portions", "project-1");
  project = applyCommand(project, { type: "add-asset", asset: createAsset({ id: "source-1", name: "Recording.mp4", kind: "video", duration: 120, hasAudio: true, url: "/api/editor/assets/source-1/media", width: 1280, height: 720, captions: [{ start: 10, end: 12, text: "The setup." }, { start: 40, end: 42, text: "The payoff." }] }) });
  project = applyCommand(project, { type: "insert", assetId: "source-1", sourceInFrame: 300, durationFrames: 150, id: "first" });
  project = applyCommand(project, { type: "insert", assetId: "source-1", sourceInFrame: 1200, durationFrames: 180, id: "second" });
  return project;
}

test("source intervals can repeat and reorder independently of source time", () => {
  const original = fixture();
  let project = applyCommand(original, { type: "reorder", trackId: original.tracks[0].id, clipId: "second", toIndex: 0 });
  assert.deepEqual(project.tracks[0].clips.map(clip => [clip.id, clip.startFrame, clip.sourceInFrame]), [["second", 0, 1200], ["first", 180, 300]]);
  project = applyCommand(project, { type: "insert", assetId: "source-1", sourceInFrame: 1200, durationFrames: 180, id: "reused" });
  assert.equal(projectDuration(project), 510);
  assert.equal(original.tracks[0].clips[0].id, "first", "commands do not mutate prior state");
});

test("split maps project time back to source time without losing a frame", () => {
  const original = fixture();
  const project = applyCommand(original, { type: "split", clipId: "second", atFrame: 211, newId: "right" });
  assert.deepEqual(project.tracks[0].clips.map(clip => [clip.id, clip.startFrame, clip.sourceInFrame, clip.durationFrames]), [["first", 0, 300, 150], ["second", 150, 1200, 61], ["right", 211, 1261, 119]]);
  assert.equal(projectDuration(project), projectDuration(original));
  assert.throws(() => applyCommand(project, { type: "split", clipId: "right", atFrame: 211 }), /inside the clip/);
});

test("duplicate reuses source and shifts following clips on that track", () => {
  const project = applyCommand(fixture(), { type: "duplicate", clipId: "first", id: "duplicate" });
  assert.deepEqual(project.tracks[0].clips.map(clip => [clip.id, clip.startFrame, clip.sourceInFrame]), [["first", 0, 300], ["duplicate", 150, 300], ["second", 300, 1200]]);
  assert.equal(project.assets.length, 1);
});

test("ripple delete closes the removed interval but preserves source ranges", () => {
  const project = applyCommand(fixture(), { type: "delete", clipId: "first", ripple: true });
  assert.deepEqual(project.tracks[0].clips.map(clip => [clip.startFrame, clip.sourceInFrame, clip.durationFrames]), [[0, 1200, 180]]);
});

test("ordinary delete preserves gaps and trim never changes original media", () => {
  const deleted = applyCommand(fixture(), { type: "delete", clipId: "first" });
  const trimmed = applyCommand(deleted, { type: "trim", clipId: "second", sourceInFrame: 1210, durationFrames: 100, startFrame: 160 });
  assert.equal(findClip(trimmed, "second").clip.startFrame, 160);
  assert.equal(trimmed.assets[0].durationFrames, 3600);
  assert.throws(() => applyCommand(trimmed, { type: "trim", clipId: "second", sourceInFrame: 3590, durationFrames: 11 }), /past the recording/);
});

test("collisions fail atomically; independent tracks can overlap", () => {
  const original = fixture();
  const before = serializeProject(original);
  assert.throws(() => applyCommand(original, { type: "move", clipId: "second", startFrame: 100 }), /cannot overlap/);
  assert.equal(serializeProject(original), before);
  let project = applyCommand(original, { type: "add-track", track: { id: "overlay", name: "Overlay", kind: "video", locked: false, muted: false, hidden: false, clips: [] } });
  project = applyCommand(project, { type: "move", clipId: "second", startFrame: 0, trackId: "overlay" });
  assert.equal(activeClips(project, 1).length, 2);
});

test("music uses an independent audio track and retains correct source timing", () => {
  let project = fixture();
  project = applyCommand(project, { type: "add-asset", asset: createAsset({ id: "music", name: "Own music.wav", kind: "audio", duration: 30, hasAudio: true, url: "/api/editor/assets/music/media" }) });
  project = applyCommand(project, { type: "insert", assetId: "music", sourceInFrame: 30, durationFrames: 300, startFrame: 0, id: "bed" });
  project = applyCommand(project, { type: "set-clip", clipId: "bed", patch: { volume: .2 } });
  assert.equal(findClip(project, "bed").track.kind, "audio");
  assert.equal(findClip(project, "bed").clip.volume, .2);
  assert.throws(() => applyCommand(project, { type: "insert", assetId: "music", sourceInFrame: 0, durationFrames: 1, trackId: project.tracks[0].id }), /audio track/);
  assert.throws(() => applyCommand(project, { type: "set-clip", clipId: "bed", patch: { volume: 1.01 } }), /Volume/);
});

test("locking prevents edit commands until explicitly unlocked", () => {
  const project = fixture();
  const locked = applyCommand(project, { type: "set-track", trackId: project.tracks[0].id, patch: { locked: true } });
  for (const command of [{ type: "delete", clipId: "first" }, { type: "set-transform", clipId: "first", transform: { x: .3 } }, { type: "apply-block", clipId: "first", blockId: "punch-in" }]) assert.throws(() => applyCommand(locked, command), /Unlock/);
});

test("text and direct canvas transforms survive portable serialization", () => {
  let project = applyCommand(fixture(), { type: "insert-text", id: "title", text: "A complete thought", startFrame: 10, durationFrames: 100 });
  project = applyCommand(project, { type: "set-transform", clipId: "title", transform: { x: .25, y: .75, scale: 1.4 } });
  project = applyCommand(project, { type: "set-clip", clipId: "title", patch: { text: "Corrected title", textSize: 60, textColor: "#FFD166" } });
  assert.deepEqual(parseProject(serializeProject(project)), project);
  assert.equal(findClip(project, "title").clip.sourceInFrame, 0);
  assert.equal(activeClips(project, 9).some(item => item.clip.id === "title"), false);
  assert.equal(activeClips(project, 10).some(item => item.clip.id === "title"), true);
  assert.equal(activeClips(project, 110).some(item => item.clip.id === "title"), false);
});

test("one transform commit is one undo action and redo is invalidated by branching", () => {
  let history = createHistory(fixture());
  history = commit(history, { type: "set-transform", clipId: "first", transform: { x: .3, y: .4, scale: 1.2 } });
  assert.equal(history.past.length, 1);
  const changedRevision = history.present.revision;
  history = undo(history);
  assert.equal(findClip(history.present, "first").clip.transform.x, .5);
  assert.equal(history.present.revision, changedRevision + 1);
  history = redo(history);
  assert.equal(findClip(history.present, "first").clip.transform.x, .3);
  history = undo(history);
  history = commit(history, { type: "set-clip", clipId: "first", patch: { volume: .4 } });
  assert.equal(history.future.length, 0);
  assert.equal(redo(history), history);
});

test("history is bounded and unchanged commands do not consume undo steps", () => {
  let history = createHistory(fixture());
  assert.equal(commit(history, { type: "set-project", patch: { name: history.present.name } }), history);
  for (let index = 0; index < 90; index++) history = commit(history, { type: "set-project", patch: { name: `Version ${index}` } });
  assert.equal(history.past.length, 80);
});

test("blocks are validated declarative instances and apply once per type", () => {
  let project = applyCommand(fixture(), { type: "apply-block", clipId: "first", blockId: "caption-pop" });
  project = applyCommand(project, { type: "apply-block", clipId: "first", blockId: "punch-in", parameters: { scale: 1.3 } });
  const blockId = findClip(project, "first").clip.blocks[1].id;
  project = applyCommand(project, { type: "apply-block", clipId: "first", blockId: "punch-in", parameters: { scale: 1.4 } });
  const blocks = findClip(project, "first").clip.blocks;
  assert.equal(blocks.length, 2); assert.equal(blocks[1].id, blockId);
  assert.equal(blocks[1].parameters.scale, 1.4);
  assert.deepEqual(BLOCK_REGISTRY.map(block => block.id), ["caption-pop", "punch-in", "audio-fade", "grayscale", "visual-fade"]);
  assert.throws(() => createBlock("run-code", {}), /Unsupported/);
  assert.throws(() => createBlock("punch-in", { code: "alert(1)" }), /Unknown/);
  assert.throws(() => createBlock("caption-pop", { color: "url(remote)" }), /valid color/);
  assert.throws(() => createBlock("audio-fade", { seconds: Infinity }), /between/);
  // Portable instances may omit defaults; rendering and preview use the registry defaults.
  const portable = structuredClone(project);
  portable.tracks[0].clips[0].blocks[0].parameters = {};
  assert.doesNotThrow(() => validateProject(portable));
});

test("caption blocks require actual timed captions; audio fades need audio", () => {
  let project = fixture();
  project.assets[0].captions = []; project.assets[0].hasAudio = false;
  assert.throws(() => applyCommand(project, { type: "apply-block", clipId: "first", blockId: "caption-pop" }), /timed captions/);
  assert.throws(() => applyCommand(project, { type: "apply-block", clipId: "first", blockId: "audio-fade" }), /no audio/);
});

test("untrusted project versions, fractional frames, missing media and block payloads fail", () => {
  const original = fixture();
  for (const mutate of [
    project => { project.schemaVersion = 99; },
    project => { project.name = "   "; },
    project => { project.tracks[0].clips[0].sourceInFrame = .1; },
    project => { project.assets = []; },
    project => { project.tracks[0].clips[0].durationFrames = Infinity; },
    project => { project.tracks[0].clips[0].id = "second"; },
    project => { project.tracks[0].clips[0].blocks = [{ id: "unsafe", blockId: "javascript", version: 1, parameters: {} }]; },
  ]) { const invalid = structuredClone(original); mutate(invalid); assert.throws(() => validateProject(invalid)); }
});

test("local model rejects graphs beyond the server-supported v1 limits", () => {
  const original = fixture();
  assert.throws(() => applyCommand(original, { type: "insert-text", text: "x".repeat(2001) }), /text layer/);
  assert.throws(() => applyCommand(original, { type: "insert-text", text: "   " }), /nonblank/);
  assert.throws(() => applyCommand(original, { type: "set-track", trackId: original.tracks[0].id, patch: { name: "x".repeat(101) } }), /track name/);
  assert.throws(() => applyCommand(original, { type: "move", clipId: "second", startFrame: model.MAX_PROJECT_FRAMES - 100 }), /16 hours/);
  assert.throws(() => applyCommand(original, { type: "insert-text", id: "x".repeat(101), text: "Title" }), /identifier/);
  let project = original;
  for (let index = 1; index < 16; index++) project = applyCommand(project, { type: "add-track", track: { id: `track-${index}`, name: "Layer", kind: "text", clips: [], locked: false, muted: false, hidden: false } });
  assert.throws(() => applyCommand(project, { type: "add-track", track: { id: "track-17", name: "Layer", kind: "text", clips: [], locked: false, muted: false, hidden: false } }), /16 tracks/);
});

test("unsupported operations and external media URLs cannot hide in portable graphs", () => {
  for (const mutate of [
    graph => { graph.tracks[0].clips[0].speed = 2; },
    graph => { graph.tracks[0].clips[0].transform.rotation = 90; },
    graph => { graph.assets[0].path = "/etc/passwd"; },
    graph => { graph.assets[0].url = "https://external.example/private-upload"; },
    graph => { graph.assets[0].url = "javascript:alert(1)"; },
  ]) { const graph = fixture(); mutate(graph); assert.throws(() => validateProject(graph)); }
});

test("half-open frame intervals stop exactly at selected end", () => {
  const project = fixture();
  assert.equal(activeClips(project, 149)[0].clip.id, "first");
  assert.equal(activeClips(project, 150)[0].clip.id, "second");
  assert.equal(activeClips(project, 330).length, 0);
  assert.equal(secondsToFrames(12.18), 365);
});

test("snapping uses source-independent timeline edges and excludes the moving clip", () => {
  const project = fixture();
  assert.equal(model.snapFrame(project, 146), 150);
  assert.equal(model.snapFrame(project, 143), 143);
  assert.equal(model.snapFrame(project, 326, "second"), 326);
  assert.equal(model.snapFrame(project, -2), 0);
});

test("remove asset rejects in-use footage and hidden tracks leave the timeline intact", () => {
  const project = fixture();
  assert.throws(() => applyCommand(project, { type: "remove-asset", assetId: "source-1" }), /timeline clips/);
  const hidden = applyCommand(project, { type: "set-track", trackId: project.tracks[0].id, patch: { hidden: true } });
  assert.equal(activeClips(hidden, 0).length, 0);
  assert.equal(projectDuration(hidden), projectDuration(project));
});

test("copy and paste preserve source ranges and blocks as one undoable operation", () => {
  let project = applyCommand(fixture(), { type: "apply-block", clipId: "first", blockId: "punch-in", parameters: { scale: 1.3 } });
  const clipboard = model.copyClip(project, "first");
  const original = findClip(project, "first").clip;
  assert.notEqual(clipboard.clip, original);
  assert.notEqual(clipboard.clip.blocks[0], original.blocks[0]);
  const before = serializeProject(project);
  let history = createHistory(project);
  history = commit(history, { type: "paste", clipboard, startFrame: 330, id: "pasted" });
  const pasted = findClip(history.present, "pasted").clip;
  assert.deepEqual([pasted.startFrame, pasted.sourceInFrame, pasted.durationFrames], [330, 300, 150]);
  assert.equal(pasted.assetId, original.assetId);
  assert.deepEqual(pasted.blocks[0].parameters, original.blocks[0].parameters);
  assert.notEqual(pasted.blocks[0].id, original.blocks[0].id);
  assert.equal(serializeProject(project), before);
  assert.equal(history.past.length, 1);
  history = undo(history);
  assert.throws(() => findClip(history.present, "pasted"), /no longer exists/);
  history = redo(history);
  assert.equal(findClip(history.present, "pasted").clip.sourceInFrame, 300);
  assert.deepEqual(parseProject(serializeProject(history.present)), history.present);
});

test("clipboard survives source deletion and reuses media without duplicating assets", () => {
  let project = fixture();
  const clipboard = model.copyClip(project, "first");
  project = applyCommand(project, { type: "delete", clipId: "first" });
  project = applyCommand(project, { type: "paste", clipboard, startFrame: 0, id: "restored" });
  assert.equal(findClip(project, "restored").clip.sourceInFrame, 300);
  assert.equal(project.assets.length, 1);
  assert.equal(project.tracks.length, 1);
});

test("paste validates target, source, project, collisions, and frame bounds atomically", () => {
  const project = fixture();
  const clipboard = model.copyClip(project, "first");
  const before = serializeProject(project);
  assert.throws(() => applyCommand(project, { type: "paste", clipboard, startFrame: 1 }), /cannot overlap/);
  assert.throws(() => applyCommand(project, { type: "paste", clipboard, startFrame: -1 }), /Clip start/);
  assert.throws(() => applyCommand(project, { type: "paste", clipboard, startFrame: 330.5 }), /Clip start/);
  assert.throws(() => applyCommand(project, { type: "paste", clipboard: { ...clipboard, projectId: "different" }, startFrame: 330 }), /this project/);
  assert.throws(() => applyCommand(project, { type: "paste", clipboard: { ...clipboard, clip: { ...clipboard.clip, assetId: "missing" } }, startFrame: 330 }), /missing media/);
  assert.throws(() => applyCommand(project, { type: "paste", clipboard: { ...clipboard, clip: { ...clipboard.clip, sourceInFrame: 3599 } }, startFrame: 330 }), /past the recording/);
  const locked = applyCommand(project, { type: "set-track", trackId: project.tracks[0].id, patch: { locked: true } });
  assert.doesNotThrow(() => model.copyClip(locked, "first"));
  assert.throws(() => applyCommand(locked, { type: "paste", clipboard, trackId: locked.tracks[0].id, startFrame: 330 }), /Unlock/);
  assert.equal(serializeProject(project), before);
});

test("paste supports text and audio on compatible tracks and regenerates every block ID", () => {
  let project = fixture();
  project = applyCommand(project, { type: "insert-text", text: "A title", id: "title", startFrame: 0, durationFrames: 30 });
  project = applyCommand(project, { type: "add-asset", asset: createAsset({ id: "music", name: "Music", kind: "audio", duration: 10, hasAudio: true, url: "/api/editor/assets/music/media" }) });
  project = applyCommand(project, { type: "insert", assetId: "music", sourceInFrame: 30, durationFrames: 60, id: "music-clip" });
  project = applyCommand(project, { type: "apply-block", clipId: "music-clip", blockId: "audio-fade" });
  const textClipboard = model.copyClip(project, "title");
  const musicClipboard = model.copyClip(project, "music-clip");
  assert.throws(() => applyCommand(project, { type: "paste", clipboard: musicClipboard, trackId: project.tracks[0].id, startFrame: 330 }), /audio track/);
  project = applyCommand(project, { type: "paste", clipboard: textClipboard, startFrame: 30, id: "title-2" });
  project = applyCommand(project, { type: "paste", clipboard: musicClipboard, startFrame: 60, id: "music-2" });
  assert.equal(findClip(project, "title-2").clip.text, "A title");
  assert.equal(findClip(project, "music-2").clip.sourceInFrame, 30);
  assert.notEqual(findClip(project, "music-2").clip.blocks[0].id, musicClipboard.clip.blocks[0].id);
});
