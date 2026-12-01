import { createBlock, getBlock, validateBlock } from "./blocks";

/** Every time in the persisted graph is an integer frame at this fixed rate. */
export const EDITOR_FPS = 30;
export const HISTORY_LIMIT = 80;
export const MAX_PROJECT_FRAMES = 16 * 60 * 60 * EDITOR_FPS;
export type Caption = { startFrame: number; endFrame: number; text: string };
export type Asset = { id: string; name: string; kind: "video" | "audio" | "image"; durationFrames: number; hasAudio: boolean; url: string; captions: Caption[]; width?: number; height?: number };
export type Transform = { x: number; y: number; scale: number };
export type BlockInstance = { id: string; blockId: string; version: 1; parameters: Record<string, number | string | boolean> };
export type Clip = { id: string; assetId?: string; startFrame: number; sourceInFrame: number; durationFrames: number; volume: number; transform: Transform; text?: string; textColor?: string; textSize?: number; blocks: BlockInstance[] };
/** A visual-only transition over the outgoing clip's final frames. */
export type Transition = { id: string; kind: "cross-dissolve"; version: 1; fromClipId: string; toClipId: string; durationFrames: number };
export type Track = { id: string; name: string; kind: "video" | "audio" | "text"; locked: boolean; hidden: boolean; muted: boolean; clips: Clip[]; transitions?: Transition[] };
export type Project = { schemaVersion: 1; id: string; name: string; revision: number; fps: 30; width: number; height: number; background: string; assets: Asset[]; tracks: Track[] };
export type History = { past: Project[]; present: Project; future: Project[] };
/** An independent snapshot; it is transient and never persisted in the project. */
export type Clipboard = { projectId: string; trackKind: Track["kind"]; clip: Clip };
export type ClipPatch = Partial<Pick<Clip, "text" | "textColor" | "textSize" | "volume">>;
export type Command =
  | { type: "add-asset"; asset: Asset }
  | { type: "remove-asset"; assetId: string }
  | { type: "add-track"; track: Track }
  | { type: "insert"; assetId: string; sourceInFrame: number; durationFrames: number; trackId?: string; startFrame?: number; id?: string }
  | { type: "insert-text"; text: string; startFrame?: number; durationFrames?: number; trackId?: string; id?: string }
  | { type: "move"; clipId: string; trackId?: string; startFrame: number }
  | { type: "reorder"; trackId: string; clipId: string; toIndex: number }
  | { type: "trim"; clipId: string; sourceInFrame: number; durationFrames: number; startFrame?: number }
  | { type: "split"; clipId: string; atFrame: number; newId?: string }
  | { type: "duplicate"; clipId: string; id?: string }
  | { type: "paste"; clipboard: Clipboard; startFrame: number; trackId?: string; id?: string }
  | { type: "delete"; clipId: string; ripple?: boolean }
  | { type: "set-transform"; clipId: string; transform: Partial<Transform> }
  | { type: "set-clip"; clipId: string; patch: ClipPatch }
  | { type: "set-track"; trackId: string; patch: Partial<Pick<Track, "name" | "locked" | "hidden" | "muted">> }
  | { type: "apply-block"; clipId: string; blockId: string; parameters?: Record<string, number | string | boolean> }
  | { type: "remove-block"; clipId: string; blockId: string }
  | { type: "add-transition"; trackId: string; fromClipId: string; toClipId: string; durationFrames: number; id?: string }
  | { type: "set-transition"; trackId: string; transitionId: string; durationFrames: number }
  | { type: "remove-transition"; trackId: string; transitionId: string }
  | { type: "set-project"; patch: Partial<Pick<Project, "name" | "width" | "height" | "background">> };

export function newId(prefix = ""): string { return `${prefix ? `${prefix}-` : ""}${crypto.randomUUID()}`; }
export function secondsToFrames(seconds: number): number {
  if (!Number.isFinite(seconds)) throw new Error("Time must be finite.");
  return Math.round(seconds * EDITOR_FPS);
}
export function framesToSeconds(frames: number): number { return frames / EDITOR_FPS; }

export function createProject(name = "Untitled project", id = newId()): Project {
  return { schemaVersion: 1, id, name, revision: 0, fps: 30, width: 1280, height: 720, background: "#10141A", assets: [], tracks: [] };
}

/** Adapts source metadata; caption times supplied here are seconds, not frames. */
export function createAsset(input: Omit<Asset, "durationFrames" | "captions" | "id"> & { id?: string; duration: number; captions?: { start: number; end: number; text: string }[] }): Asset {
  const { duration, captions = [], id = newId(), ...metadata } = input;
  const durationFrames = Math.max(1, secondsToFrames(duration));
  return { ...metadata, id, durationFrames, captions: captions.map(cue => ({ startFrame: Math.max(0, secondsToFrames(cue.start)), endFrame: Math.min(durationFrames, secondsToFrames(cue.end)), text: cue.text })).filter(cue => cue.endFrame > cue.startFrame) };
}

const copy = <T,>(value: T): T => structuredClone(value);
// Assets are immutable after import. Reuse their potentially large caption arrays
// across undo snapshots; only timeline objects need copying for each gesture.
const copyGraph = (project: Project): Project => ({ ...project, assets: [...project.assets], tracks: copy(project.tracks) });
const trackEnd = (track: Track): number => Math.max(0, ...track.clips.map(clip => clip.startFrame + clip.durationFrames));
export function projectDuration(project: Project): number { return Math.max(0, ...project.tracks.map(trackEnd)); }
export function findClip(project: Project, clipId: string): { track: Track; clip: Clip } {
  for (const track of project.tracks) { const clip = track.clips.find(value => value.id === clipId); if (clip) return { track, clip }; }
  throw new Error("That timeline clip no longer exists.");
}
/** Copying does not edit the graph and remains valid if the original clip is deleted. */
export function copyClip(project: Project, clipId: string): Clipboard {
  const { track, clip } = findClip(project, clipId);
  return { projectId: project.id, trackKind: track.kind, clip: copy(clip) };
}
export function activeClips(project: Project, frame: number): { track: Track; clip: Clip; asset?: Asset }[] {
  return project.tracks.filter(track => !track.hidden).flatMap(track => track.clips.filter(clip => clip.startFrame <= frame && frame < clip.startFrame + clip.durationFrames).map(clip => ({ track, clip, asset: project.assets.find(asset => asset.id === clip.assetId) })));
}
export function snapFrame(project: Project, frame: number, excludeClipId?: string, thresholdFrames = 6): number {
  if (!Number.isFinite(frame) || !Number.isFinite(thresholdFrames) || thresholdFrames < 0) throw new Error("Choose a finite snapping position and distance.");
  const boundaries = [0, ...project.tracks.flatMap(track => track.clips.filter(clip => clip.id !== excludeClipId).flatMap(clip => [clip.startFrame, clip.startFrame + clip.durationFrames]))];
  const candidate = boundaries.reduce((best, boundary) => Math.abs(frame - boundary) < Math.abs(frame - best) ? boundary : best, Infinity);
  return Number.isFinite(candidate) && Math.abs(candidate - frame) <= thresholdFrames ? candidate : Math.max(0, Math.round(frame));
}

function requireTrack(project: Project, id: string): Track {
  const track = project.tracks.find(value => value.id === id);
  if (!track) throw new Error("That track no longer exists.");
  return track;
}
function unlocked(track: Track): void { if (track.locked) throw new Error("Unlock the track before editing it."); }
function targetTrack(project: Project, kind: Track["kind"], id?: string): Track {
  const selected = id ? requireTrack(project, id) : project.tracks.find(track => track.kind === kind && !track.locked);
  if (selected) {
    unlocked(selected);
    if (selected.kind !== kind) throw new Error(`Drop this item on a ${kind} track.`);
    return selected;
  }
  const track: Track = { id: newId("track"), name: kind === "video" ? "Video" : kind === "audio" ? "Music & audio" : "Text", kind, locked: false, hidden: false, muted: false, clips: [] };
  project.tracks.push(track);
  return track;
}
function blankClip(id: string, startFrame: number, durationFrames: number): Clip {
  return { id, startFrame, sourceInFrame: 0, durationFrames, volume: 1, transform: { x: .5, y: .5, scale: 1 }, blocks: [] };
}

/** Apply one atomic, undoable gesture. Validation runs before returning any state. */
export function applyCommand(project: Project, command: Command): Project {
  const next = copyGraph(project);
  switch (command.type) {
    case "add-asset":
      if (next.assets.some(asset => asset.id === command.asset.id)) throw new Error("This asset is already in the project.");
      next.assets.push(copy(command.asset));
      break;
    case "remove-asset":
      if (next.tracks.some(track => track.clips.some(clip => clip.assetId === command.assetId))) throw new Error("Remove this asset's timeline clips before removing the asset.");
      next.assets = next.assets.filter(asset => asset.id !== command.assetId);
      break;
    case "add-track": next.tracks.push(copy(command.track)); break;
    case "insert": {
      const asset = next.assets.find(value => value.id === command.assetId);
      if (!asset) throw new Error("Import the media asset before adding it to the timeline.");
      const track = targetTrack(next, asset.kind === "audio" ? "audio" : "video", command.trackId);
      const clip = blankClip(command.id ?? newId("clip"), command.startFrame ?? trackEnd(track), command.durationFrames);
      Object.assign(clip, { assetId: asset.id, sourceInFrame: command.sourceInFrame });
      track.clips.push(clip);
      break;
    }
    case "insert-text": {
      const track = targetTrack(next, "text", command.trackId);
      const clip = blankClip(command.id ?? newId("text"), command.startFrame ?? 0, command.durationFrames ?? Math.max(EDITOR_FPS * 3, projectDuration(next)));
      Object.assign(clip, { text: command.text, textColor: "#FFFFFF", textSize: 40, transform: { x: .5, y: .2, scale: 1 } });
      track.clips.push(clip);
      break;
    }
    case "move": {
      const { track, clip } = findClip(next, command.clipId);
      unlocked(track);
      const target = command.trackId ? requireTrack(next, command.trackId) : track;
      unlocked(target);
      if (target.kind !== track.kind) throw new Error("Choose a compatible track.");
      track.clips = track.clips.filter(value => value.id !== clip.id);
      clip.startFrame = command.startFrame;
      target.clips.push(clip);
      break;
    }
    case "reorder": {
      const track = requireTrack(next, command.trackId); unlocked(track);
      const ordered = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
      const index = ordered.findIndex(clip => clip.id === command.clipId);
      if (index < 0) throw new Error("That clip is not on this track.");
      if (!Number.isInteger(command.toIndex) || command.toIndex < 0 || command.toIndex >= ordered.length) throw new Error("Choose a valid position in this track.");
      const [clip] = ordered.splice(index, 1); ordered.splice(command.toIndex, 0, clip);
      let cursor = 0;
      for (const item of ordered) { item.startFrame = cursor; cursor += item.durationFrames; }
      track.clips = ordered;
      break;
    }
    case "trim": {
      const { track, clip } = findClip(next, command.clipId); unlocked(track);
      clip.sourceInFrame = command.sourceInFrame; clip.durationFrames = command.durationFrames;
      if (command.startFrame !== undefined) clip.startFrame = command.startFrame;
      break;
    }
    case "split": {
      const { track, clip } = findClip(next, command.clipId); unlocked(track);
      const left = command.atFrame - clip.startFrame;
      if (!Number.isInteger(left) || left <= 0 || left >= clip.durationFrames) throw new Error("Place the playhead inside the clip before splitting.");
      const right = { ...copy(clip), id: command.newId ?? newId("clip"), startFrame: command.atFrame, sourceInFrame: clip.assetId ? clip.sourceInFrame + left : 0, durationFrames: clip.durationFrames - left, blocks: clip.blocks.map(block => ({ ...copy(block), id: newId("block") })) };
      clip.durationFrames = left; track.clips.push(right);
      break;
    }
    case "duplicate": {
      const { track, clip } = findClip(next, command.clipId); unlocked(track);
      const end = clip.startFrame + clip.durationFrames;
      for (const item of track.clips) if (item.startFrame >= end) item.startFrame += clip.durationFrames;
      track.clips.push({ ...copy(clip), id: command.id ?? newId("clip"), startFrame: end, blocks: clip.blocks.map(block => ({ ...copy(block), id: newId("block") })) });
      break;
    }
    case "paste": {
      const { clipboard } = command;
      if (!clipboard || clipboard.projectId !== next.id) throw new Error("Copy a clip from this project before pasting.");
      if (!["video", "audio", "text"].includes(clipboard.trackKind) || !clipboard.clip || typeof clipboard.clip !== "object" || !Array.isArray(clipboard.clip.blocks)) throw new Error("This copied clip is invalid. Copy it again.");
      const track = targetTrack(next, clipboard.trackKind, command.trackId);
      const clip = copy(clipboard.clip);
      clip.id = command.id ?? newId("clip");
      clip.startFrame = command.startFrame;
      clip.blocks = clip.blocks.map(block => ({ ...block, id: newId("block") }));
      track.clips.push(clip);
      break;
    }
    case "delete": {
      const { track, clip } = findClip(next, command.clipId); unlocked(track);
      track.clips = track.clips.filter(value => value.id !== clip.id);
      if (command.ripple) for (const item of track.clips) if (item.startFrame >= clip.startFrame + clip.durationFrames) item.startFrame -= clip.durationFrames;
      break;
    }
    case "set-transform": {
      const { track, clip } = findClip(next, command.clipId); unlocked(track);
      clip.transform = { ...clip.transform, ...command.transform };
      break;
    }
    case "set-clip": {
      const { track, clip } = findClip(next, command.clipId); unlocked(track);
      Object.assign(clip, command.patch);
      break;
    }
    case "set-track": Object.assign(requireTrack(next, command.trackId), command.patch); break;
    case "apply-block": {
      const { track, clip } = findClip(next, command.clipId); unlocked(track);
      if (track.kind === "text" || !getBlock(command.blockId).compatibleTargets.includes(track.kind)) throw new Error("This block is not compatible with that track.");
      const asset = next.assets.find(value => value.id === clip.assetId);
      if (command.blockId === "caption-pop" && !asset?.captions.length) throw new Error("Add timed captions to this source before applying a caption block.");
      if (command.blockId === "audio-fade" && !asset?.hasAudio) throw new Error("This source has no audio to fade.");
      const previous = clip.blocks.find(value => value.blockId === command.blockId);
      const block = createBlock(command.blockId, { ...previous?.parameters, ...command.parameters }, previous?.id ?? newId("block"));
      clip.blocks = [...clip.blocks.filter(value => value.blockId !== command.blockId), block];
      break;
    }
    case "remove-block": {
      const { track, clip } = findClip(next, command.clipId); unlocked(track);
      clip.blocks = clip.blocks.filter(value => value.blockId !== command.blockId);
      break;
    }
    case "add-transition": {
      const track = requireTrack(next, command.trackId); unlocked(track);
      track.transitions = [...(track.transitions ?? []), { id: command.id ?? newId("transition"), kind: "cross-dissolve", version: 1, fromClipId: command.fromClipId, toClipId: command.toClipId, durationFrames: command.durationFrames }];
      break;
    }
    case "set-transition": {
      const track = requireTrack(next, command.trackId); unlocked(track);
      const transition = track.transitions?.find(item => item.id === command.transitionId);
      if (!transition) throw new Error("That dissolve no longer exists.");
      transition.durationFrames = command.durationFrames;
      break;
    }
    case "remove-transition": {
      const track = requireTrack(next, command.trackId); unlocked(track);
      if (!track.transitions?.some(item => item.id === command.transitionId)) throw new Error("That dissolve no longer exists.");
      track.transitions = track.transitions.filter(item => item.id !== command.transitionId);
      break;
    }
    case "set-project": Object.assign(next, command.patch); break;
    default: throw new Error("Unsupported edit operation.");
  }
  for (const track of next.tracks) track.clips.sort((a, b) => a.startFrame - b.startFrame);
  if (JSON.stringify(next) === JSON.stringify(project)) return project;
  next.revision = project.revision + 1;
  validateProject(next);
  return next;
}

export function createHistory(project: Project): History { validateProject(project); return { past: [], present: copy(project), future: [] }; }
export function commit(history: History, command: Command): History {
  const present = applyCommand(history.present, command);
  if (present === history.present) return history;
  return { past: [...history.past, history.present].slice(-HISTORY_LIMIT), present, future: [] };
}
export function undo(history: History): History {
  if (!history.past.length) return history;
  const present = { ...copyGraph(history.past[history.past.length - 1]), revision: history.present.revision + 1 };
  return { past: history.past.slice(0, -1), present, future: [history.present, ...history.future].slice(0, HISTORY_LIMIT) };
}
export function redo(history: History): History {
  if (!history.future.length) return history;
  const present = { ...copyGraph(history.future[0]), revision: history.present.revision + 1 };
  return { past: [...history.past, history.present].slice(-HISTORY_LIMIT), present, future: history.future.slice(1) };
}

function fail(message: string): never { throw new Error(message); }
function frame(value: unknown, label: string, positive = false, maximum = MAX_PROJECT_FRAMES): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < (positive ? 1 : 0) || (value as number) > maximum) fail(`${label} must be a ${positive ? "positive" : "nonnegative"} integer frame within the supported limit.`);
}
function finite(value: unknown, min: number, max: number, label: string): void { if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) fail(`${label} must be between ${min} and ${max}.`); }
function identifier(value: unknown, label: string): void { if (typeof value !== "string" || !value || value.length > 100) fail(`Invalid ${label} identifier.`); }
function text(value: unknown, label: string, max = 10000): void { if (typeof value !== "string" || value.length > max) fail(`Invalid ${label}.`); }
function color(value: unknown): void { if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) fail("Choose a six-digit hex color."); }
function fields(value: object, allowed: readonly string[], label: string): void {
  if (Object.keys(value).some(key => !allowed.includes(key))) fail(`Unsupported ${label} properties. This editor cannot preview or export them.`);
}

/** Validate portable/untrusted JSON as well as newly generated operations. */
export function validateProject(value: unknown): asserts value is Project {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("Invalid editor project.");
  const project = value as Project;
  if (project.schemaVersion !== 1) fail("This editor project version is not supported.");
  fields(project, ["schemaVersion", "id", "name", "revision", "fps", "width", "height", "background", "assets", "tracks", "createdAt", "updatedAt"], "project");
  identifier(project.id, "project"); text(project.name, "project name", 200); frame(project.revision, "Revision", false, 1_000_000_000);
  if (!project.name.trim()) fail("Give the project a name between 1 and 200 characters.");
  if (project.fps !== EDITOR_FPS) fail("This editor project must use 30 frames per second.");
  for (const dimension of [project.width, project.height]) if (!Number.isInteger(dimension) || dimension < 64 || dimension > 3840 || dimension % 2) fail("Canvas dimensions must be even numbers between 64 and 3840.");
  color(project.background);
  if (!Array.isArray(project.assets) || project.assets.length > 128 || !Array.isArray(project.tracks) || project.tracks.length > 16) fail("This project exceeds the supported limit of 128 assets and 16 tracks.");
  const ids = new Set<string>();
  const unique = (id: string, label: string) => { identifier(id, label); if (ids.has(id)) fail(`Duplicate ${label} identifier.`); ids.add(id); };
  for (const asset of project.assets) {
    if (!asset || typeof asset !== "object") fail("Invalid source asset.");
    fields(asset, ["id", "name", "kind", "durationFrames", "hasAudio", "url", "captions", "width", "height", "mimeType"], "asset");
    unique(asset.id, "asset"); text(asset.name, "asset name", 1000);
    if (!["video", "audio", "image"].includes(asset.kind)) fail("Unsupported source media kind.");
    frame(asset.durationFrames, "Source duration", true);
    if (typeof asset.hasAudio !== "boolean") fail("Invalid source audio metadata.");
    text(asset.url, "media URL", 4096);
    if (!asset.url.startsWith("/api/") || !Array.isArray(asset.captions) || asset.captions.length > 50000) fail("Use protected media URLs from this Cutlist server and valid source captions.");
    for (const cue of asset.captions) {
      if (!cue || typeof cue !== "object") fail("Invalid source caption.");
      fields(cue, ["startFrame", "endFrame", "text"], "caption");
      frame(cue.startFrame, "Caption start"); frame(cue.endFrame, "Caption end", true); text(cue.text, "caption", 10000);
      if (cue.endFrame <= cue.startFrame || cue.endFrame > asset.durationFrames) fail("Caption timings must be inside the source.");
    }
    for (const size of [asset.width, asset.height]) if (size !== undefined && (!Number.isInteger(size) || size < 1 || size > 32768)) fail("Invalid source dimensions.");
  }
  let totalClips = 0;
  for (const track of project.tracks) {
    if (!track || typeof track !== "object") fail("Invalid timeline track.");
    fields(track, ["id", "name", "kind", "locked", "hidden", "muted", "clips", "transitions"], "track");
    unique(track.id, "track"); text(track.name, "track name", 100);
    if (!track.name.trim()) fail("Track names must be between 1 and 100 characters.");
    if (!["video", "audio", "text"].includes(track.kind) || [track.locked, track.hidden, track.muted].some(flag => typeof flag !== "boolean") || !Array.isArray(track.clips)) fail("Invalid track settings.");
    if (track.clips.length > 1000) fail("Use at most 1,000 clip instances per track.");
    totalClips += track.clips.length; if (totalClips > 10000) fail("This project exceeds the supported timeline clip limit.");
    let previousEnd = 0;
    for (const clip of [...track.clips].sort((a, b) => a?.startFrame - b?.startFrame)) {
      if (!clip || typeof clip !== "object") fail("Invalid timeline clip.");
      fields(clip, ["id", "assetId", "startFrame", "sourceInFrame", "durationFrames", "volume", "transform", "text", "textColor", "textSize", "blocks"], "clip");
      unique(clip.id, "clip"); frame(clip.startFrame, "Clip start"); frame(clip.sourceInFrame, "Source in"); frame(clip.durationFrames, "Clip duration", true);
      if (clip.startFrame < previousEnd) fail("Clips on the same track cannot overlap. Move the clip to a separate track or a free position.");
      previousEnd = clip.startFrame + clip.durationFrames;
      if (!Number.isSafeInteger(previousEnd) || previousEnd > MAX_PROJECT_FRAMES) fail("Keep the project timeline within 16 hours.");
      finite(clip.volume, 0, 1, "Volume");
      if (!clip.transform || typeof clip.transform !== "object") fail("Invalid canvas transform.");
      fields(clip.transform, ["x", "y", "scale"], "transform");
      finite(clip.transform.x, -2, 3, "Horizontal position"); finite(clip.transform.y, -2, 3, "Vertical position"); finite(clip.transform.scale, .05, 8, "Scale");
      const asset = project.assets.find(item => item.id === clip.assetId);
      if (track.kind === "text") {
        if (clip.assetId !== undefined || clip.sourceInFrame !== 0) fail("Text layers cannot refer to source media.");
        text(clip.text, "text layer", 2000);
        if (!clip.text?.trim().length) fail("Text clips need between 1 and 2,000 nonblank characters.");
      } else {
        if (!asset) fail("A timeline clip refers to missing media.");
        if (track.kind === "audio" ? asset.kind !== "audio" : asset.kind === "audio") fail("The media does not match its track type.");
        if (clip.sourceInFrame + clip.durationFrames > asset.durationFrames) fail("The selected source interval extends past the recording.");
      }
      if (clip.textColor !== undefined) color(clip.textColor);
      if (clip.textSize !== undefined) finite(clip.textSize, 12, 200, "Text size");
      if (!Array.isArray(clip.blocks) || clip.blocks.length > 5) fail("Invalid edit blocks.");
      const blockKinds = new Set<string>();
      for (const block of clip.blocks) {
        if (!block || typeof block !== "object") fail("Invalid edit block.");
        unique(block.id, "block"); validateBlock(block);
        if (blockKinds.has(block.blockId)) fail("A clip can have only one instance of each edit block.");
        blockKinds.add(block.blockId);
        if (track.kind === "text" || !getBlock(block.blockId).compatibleTargets.includes(track.kind)) fail("An edit block is incompatible with its track.");
        if (block.blockId === "caption-pop" && (asset?.kind !== "video" || !asset.captions.length)) fail("A caption block needs video with timed source captions.");
        if (block.blockId === "audio-fade" && !asset?.hasAudio) fail("An audio fade needs source audio.");
      }
    }
  }
  // Validate references only after every track and clip has been checked. Each
  // transition is confined to a hard-cut seam; no source or timeline ranges
  // are changed. Preview/export support is deliberately not exposed yet.
  if (!project.tracks.some(track => track.transitions !== undefined)) return;
  const orderedTracks = project.tracks.map(track => [...track.clips].sort((a, b) => a.startFrame - b.startFrame));
  let totalTransitions = 0;
  for (const [trackIndex, track] of project.tracks.entries()) {
    if (track.transitions === undefined) continue;
    if (!Array.isArray(track.transitions) || track.transitions.length > 1000) fail("Invalid timeline transitions.");
    totalTransitions += track.transitions.length;
    if (totalTransitions > 10000) fail("This project exceeds the supported transition limit.");
    if (track.transitions.length && track.kind !== "video") fail("Dissolves require a video track.");
    const ordered = orderedTracks[trackIndex];
    const clipIndices = new Map(ordered.map((clip, index) => [clip.id, index]));
    const seams = new Set<string>();
    for (const transition of track.transitions) {
      if (!transition || typeof transition !== "object" || Array.isArray(transition)) fail("Invalid dissolve.");
      fields(transition, ["id", "kind", "version", "fromClipId", "toClipId", "durationFrames"], "transition");
      if (typeof transition.id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(transition.id)) fail("Invalid transition identifier.");
      unique(transition.id, "transition");
      if (transition.kind !== "cross-dissolve" || transition.version !== 1) fail("Unsupported transition type or version.");
      identifier(transition.fromClipId, "outgoing clip"); identifier(transition.toClipId, "incoming clip");
      frame(transition.durationFrames, "Dissolve duration", true, 300);
      const index = clipIndices.get(transition.fromClipId);
      const outgoing = index === undefined ? undefined : ordered[index], incoming = index === undefined ? undefined : ordered[index + 1];
      if (!outgoing || !incoming || incoming.id !== transition.toClipId || outgoing.startFrame + outgoing.durationFrames !== incoming.startFrame) fail("Remove or adjust the dissolve before changing its adjacent clips.");
      if (seams.has(outgoing.id)) fail("Only one dissolve can be placed at a clip boundary.");
      seams.add(outgoing.id);
      const duration = transition.durationFrames;
      if (duration > outgoing.durationFrames) fail("Shorten or remove the dissolve before shortening its outgoing clip.");
      const incomingAsset = project.assets.find(asset => asset.id === incoming.assetId)!;
      if (incomingAsset.kind === "video" && incoming.sourceInFrame < duration) fail("The incoming video needs enough source frames before its selected in-point for the dissolve.");
      if (incoming.blocks.some(block => block.blockId === "visual-fade")) fail("Remove the incoming visual fade before applying a dissolve.");
      const seam = incoming.startFrame;
      if (!track.hidden) for (let lowerIndex = 0; lowerIndex < trackIndex; lowerIndex++) {
        const lower = project.tracks[lowerIndex];
        if (lower.kind !== "video" || lower.hidden) continue;
        const clips = orderedTracks[lowerIndex];
        // The validated clips do not overlap: locate the first whose end is
        // after the dissolve starts, then check its start against the seam.
        let lo = 0, hi = clips.length;
        while (lo < hi) { const mid = (lo + hi) >>> 1; if (clips[mid].startFrame + clips[mid].durationFrames <= seam - duration) lo = mid + 1; else hi = mid; }
        if (lo < clips.length && clips[lo].startFrame < seam) fail("Remove or hide lower video footage during this dissolve before editing the timeline.");
      }
    }
  }
}

export function serializeProject(project: Project): string { validateProject(project); return JSON.stringify(project, null, 2); }
export function parseProject(json: string): Project { const value: unknown = JSON.parse(json); validateProject(value); return value; }
