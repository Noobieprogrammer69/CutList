import { getBlock } from "./blocks";
import { applyCommand, findClip, MAX_PROJECT_FRAMES, type Command, type Project } from "./model";

/** Internal editor drags contain references and frame ranges, never project JSON or code. */
export type DragPayload =
  | { type: "asset"; assetId: string; sourceInFrame: number; durationFrames: number }
  | { type: "clip"; clipId: string; trackId: string; grabOffsetFrames?: number }
  | { type: "block"; blockId: string };
export type TimelineOptions = {
  snap?: boolean;
  /** Convert a fixed screen distance to frames in the UI, e.g. 8 / pixelsPerSecond * 30. */
  snapThresholdFrames?: number;
  playheadFrame?: number;
  /** A block may target an explicitly hit clip. Other drags use the pointer position. */
  targetClipId?: string;
};
export type TimelinePlan =
  | { valid: true; command: Command; startFrame: number; durationFrames: number; trackId: string; clipId?: string; snapped: boolean }
  | { valid: false; reason: string };

const invalid = (reason: string): TimelinePlan => ({ valid: false, reason });
const identifier = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 100;
const frame = (value: unknown, positive = false): value is number => Number.isSafeInteger(value) && (value as number) >= (positive ? 1 : 0) && (value as number) <= MAX_PROJECT_FRAMES;
const keys = (value: Record<string, unknown>, allowed: string[]) => Reflect.ownKeys(value).every(key => typeof key === "string" && allowed.includes(key));

/** Malformed or unsupported drag data is ignored. Never trust a DataTransfer cast. */
export function parseTimelinePayload(raw: unknown): DragPayload | null {
  try {
    const value: unknown = typeof raw === "string" ? (raw.length <= 4096 ? JSON.parse(raw) : null) : raw;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    if (Object.values(Object.getOwnPropertyDescriptors(value)).some(descriptor => !("value" in descriptor))) return null;
    const payload = value as Record<string, unknown>;
    if (!Object.hasOwn(payload, "type")) return null;
    if (payload.type === "asset" && keys(payload, ["type", "assetId", "sourceInFrame", "durationFrames"]) && ["assetId", "sourceInFrame", "durationFrames"].every(key => Object.hasOwn(payload, key)) && identifier(payload.assetId) && frame(payload.sourceInFrame) && frame(payload.durationFrames, true) && payload.sourceInFrame + payload.durationFrames <= MAX_PROJECT_FRAMES) {
      return { type: "asset", assetId: payload.assetId, sourceInFrame: payload.sourceInFrame, durationFrames: payload.durationFrames };
    }
    if (payload.type === "clip" && keys(payload, ["type", "clipId", "trackId", "grabOffsetFrames"]) && ["clipId", "trackId"].every(key => Object.hasOwn(payload, key)) && identifier(payload.clipId) && identifier(payload.trackId) && (payload.grabOffsetFrames === undefined || frame(payload.grabOffsetFrames))) {
      return { type: "clip", clipId: payload.clipId, trackId: payload.trackId, ...(payload.grabOffsetFrames === undefined ? {} : { grabOffsetFrames: payload.grabOffsetFrames }) };
    }
    if (payload.type === "block" && keys(payload, ["type", "blockId"]) && Object.hasOwn(payload, "blockId") && identifier(payload.blockId)) {
      getBlock(payload.blockId);
      return { type: "block", blockId: payload.blockId };
    }
    return null;
  } catch { return null; }
}

function optionsFor(options: TimelineOptions): Required<Pick<TimelineOptions, "snap" | "snapThresholdFrames">> & TimelineOptions {
  if (options.snap !== undefined && typeof options.snap !== "boolean") throw new Error("Choose a valid snapping setting.");
  if (options.snapThresholdFrames !== undefined && (typeof options.snapThresholdFrames !== "number" || !Number.isFinite(options.snapThresholdFrames) || options.snapThresholdFrames < 0 || options.snapThresholdFrames > MAX_PROJECT_FRAMES)) throw new Error("Choose a finite snapping distance.");
  if (options.playheadFrame !== undefined && !frame(options.playheadFrame)) throw new Error("Choose a valid playhead frame.");
  if (options.targetClipId !== undefined && !identifier(options.targetClipId)) throw new Error("Choose a valid target clip.");
  return { ...options, snap: options.snap ?? true, snapThresholdFrames: options.snapThresholdFrames ?? 6 };
}
function pointerFrame(value: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) throw new Error("Choose a finite timeline frame.");
  return Math.round(value);
}
function boundaries(project: Project, exclude: string | undefined, options: TimelineOptions): number[] {
  return [...new Set([0, ...(options.playheadFrame === undefined ? [] : [options.playheadFrame]), ...project.tracks.flatMap(track => track.clips.filter(clip => clip.id !== exclude).flatMap(clip => [clip.startFrame, clip.startFrame + clip.durationFrames]))])].sort((a, b) => a - b);
}
function snappedPosition(project: Project, start: number, duration: number, exclude: string | undefined, options: ReturnType<typeof optionsFor>): number {
  if (!options.snap) return start;
  let result = start, distance = Infinity;
  // Start wins equal-distance ties, then the earlier edge. No dependence on track order.
  for (const offset of [0, ...(duration ? [duration] : [])]) {
    for (const edge of boundaries(project, exclude, options)) {
      const candidate = edge - offset, delta = Math.abs(candidate - start);
      if (candidate >= 0 && candidate + duration <= MAX_PROJECT_FRAMES && delta <= options.snapThresholdFrames && delta < distance) { result = candidate; distance = delta; }
    }
  }
  return result;
}
function checked(project: Project, command: Command, trackId: string, clipId: string | undefined, snapped: boolean): TimelinePlan {
  // Preview validates the exact eventual command. It never mutates history or the source graph.
  const preview = applyCommand(project, command);
  const track = preview.tracks.find(item => item.id === trackId);
  const clip = track?.clips.find(item => item.id === clipId);
  if (!clip) throw new Error("The proposed timeline edit has no target clip.");
  return { valid: true, command, trackId, clipId, startFrame: clip.startFrame, durationFrames: clip.durationFrames, snapped };
}

/** Plan a single atomic drop on an existing track. The UI commits only plan.command. */
export function planTimelineDrop(project: Project, raw: unknown, trackId: string, atFrame: number, supplied: TimelineOptions = {}): TimelinePlan {
  try {
    const payload = parseTimelinePayload(raw);
    if (!payload) return invalid("This item cannot be dropped on the timeline.");
    const options = optionsFor(supplied), pointer = Math.max(0, pointerFrame(atFrame));
    const track = project.tracks.find(item => item.id === trackId);
    if (!track) return invalid("That track no longer exists.");
    if (track.locked) return invalid("Unlock the track before editing it.");
    if (payload.type === "block") {
      const target = options.targetClipId ? track.clips.find(clip => clip.id === options.targetClipId) : track.clips.find(clip => pointer >= clip.startFrame && pointer < clip.startFrame + clip.durationFrames);
      if (!target) return invalid("Drop an edit block directly on a compatible clip.");
      return checked(project, { type: "apply-block", clipId: target.id, blockId: payload.blockId }, track.id, target.id, false);
    }
    if (payload.type === "clip") {
      const original = findClip(project, payload.clipId);
      if (original.track.id !== payload.trackId) return invalid("The dragged clip moved to another track. Start dragging it again.");
      if (original.track.locked) return invalid("Unlock the source track before moving the clip.");
      if (track.kind !== original.track.kind) return invalid("Choose a compatible track.");
      const offset = payload.grabOffsetFrames ?? 0;
      if (offset >= original.clip.durationFrames) return invalid("The drag position must be inside the clip.");
      // Reordering is intentional only when the pointer hits another clip on the same track.
      const ordered = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
      const hit = ordered.find(clip => clip.id !== original.clip.id && pointer >= clip.startFrame && pointer < clip.startFrame + clip.durationFrames);
      if (original.track.id === track.id && hit) return checked(project, { type: "reorder", trackId: track.id, clipId: original.clip.id, toIndex: ordered.findIndex(clip => clip.id === hit.id) }, track.id, original.clip.id, false);
      const start = Math.max(0, pointer - offset), proposed = snappedPosition(project, start, original.clip.durationFrames, original.clip.id, options);
      return checked(project, { type: "move", clipId: original.clip.id, trackId: track.id, startFrame: proposed }, track.id, original.clip.id, proposed !== start);
    }
    const asset = project.assets.find(item => item.id === payload.assetId);
    if (!asset) return invalid("Import this media before adding it to the timeline.");
    const kind = asset.kind === "audio" ? "audio" : "video";
    if (track.kind !== kind) return invalid(`Drop this item on a ${kind} track.`);
    const start = snappedPosition(project, pointer, payload.durationFrames, undefined, options);
    // Stable for the lifetime of the proposal: the command carries the inserted ID.
    const used = new Set([project.id, ...project.assets.map(item => item.id), ...project.tracks.flatMap(item => [item.id, ...item.clips.flatMap(value => [value.id, ...value.blocks.map(block => block.id)])])]);
    let suffix = 1;
    while (used.has(`clip-drop-${suffix}`)) suffix++;
    const id = `clip-drop-${suffix}`;
    return checked(project, { type: "insert", id, assetId: asset.id, sourceInFrame: payload.sourceInFrame, durationFrames: payload.durationFrames, trackId: track.id, startFrame: start }, track.id, id, start !== pointer);
  } catch (reason) { return invalid(reason instanceof Error ? reason.message : "This timeline edit is invalid."); }
}

/** Non-ripple trimming: clamp to adjacent clips, source bounds and a one-frame minimum. */
export function planTimelineTrim(project: Project, clipId: string, edge: "start" | "end", boundaryFrame: number, supplied: TimelineOptions = {}): TimelinePlan {
  try {
    if (edge !== "start" && edge !== "end") return invalid("Choose a start or end trim handle.");
    const options = optionsFor(supplied), requested = pointerFrame(boundaryFrame);
    const { track, clip } = findClip(project, clipId);
    if (track.locked) return invalid("Unlock the track before trimming it.");
    const start = clip.startFrame, end = start + clip.durationFrames;
    const others = track.clips.filter(item => item.id !== clip.id);
    const previousEnd = Math.max(0, ...others.filter(item => item.startFrame < start).map(item => item.startFrame + item.durationFrames));
    const nextStart = Math.min(MAX_PROJECT_FRAMES, ...others.filter(item => item.startFrame >= end).map(item => item.startFrame));
    const asset = project.assets.find(item => item.id === clip.assetId);
    if (track.kind !== "text" && !asset) return invalid("This clip refers to missing source media.");
    const lower = edge === "start" ? Math.max(previousEnd, asset ? start - clip.sourceInFrame : 0) : start + 1;
    const upper = edge === "start" ? end - 1 : Math.min(nextStart, asset ? start + asset.durationFrames - clip.sourceInFrame : MAX_PROJECT_FRAMES);
    if (lower > upper) return invalid("There is no available range for this trim.");
    const snapped = snappedPosition(project, Math.max(0, requested), 0, clip.id, options);
    const boundary = Math.max(lower, Math.min(upper, snapped));
    const command: Command = edge === "start"
      ? { type: "trim", clipId, startFrame: boundary, sourceInFrame: asset ? clip.sourceInFrame + boundary - start : 0, durationFrames: end - boundary }
      : { type: "trim", clipId, sourceInFrame: clip.sourceInFrame, durationFrames: boundary - start };
    return checked(project, command, track.id, clip.id, snapped !== requested && snapped === boundary);
  } catch (reason) { return invalid(reason instanceof Error ? reason.message : "This trim is invalid."); }
}

/** Horizontal edge velocity in pixels per animation tick. Callers own scheduling/cancellation. */
export function edgeAutoScroll(clientX: number, left: number, right: number, maxSpeed = 18): number {
  if (![clientX, left, right, maxSpeed].every(Number.isFinite) || right <= left || maxSpeed < 0) return 0;
  const band = Math.min(48, (right - left) / 2);
  if (clientX < left + band) return -Math.round(maxSpeed * Math.min(1, (left + band - clientX) / band));
  if (clientX > right - band) return Math.round(maxSpeed * Math.min(1, (clientX - right + band) / band));
  return 0;
}
