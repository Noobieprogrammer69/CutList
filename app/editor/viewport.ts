import { EDITOR_FPS, MAX_PROJECT_FRAMES, type Clip } from "./model";

/** Sticky labels occupy layout width but never advance the time coordinate. */
export const TIMELINE_LABEL_WIDTH = 150;
export const MAX_PINNED_CLIPS = 8;
export const MAX_RULER_TICKS = 256;
const MIN_ZOOM = 8, MAX_ZOOM = 120, DEFAULT_ZOOM = 42;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const nonnegative = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
const boundedFrames = (value: number) => Math.floor(clamp(nonnegative(value), 0, MAX_PROJECT_FRAMES));
const boundedZoom = (value: number) => Number.isFinite(value) ? clamp(value, MIN_ZOOM, MAX_ZOOM) : DEFAULT_ZOOM;

export type TimelineViewport = {
  /** Half-open interval, padded by a bounded number of screen pixels. */
  startFrame: number;
  endFrame: number;
  /** Floor/ceil bounds of the exposed time area before padding. */
  visibleStartFrame: number;
  visibleEndFrame: number;
  scrollLeft: number;
  visibleWidth: number;
  pixelsPerSecond: number;
  contentFrames: number;
};
export type ViewportGeometry = {
  scrollLeft: number;
  clientWidth: number;
  pixelsPerSecond: number;
  /** Drawable lane duration, including any empty insertion tail. */
  contentFrames: number;
  overscanPixels?: number;
};

/** Safe for initially unmeasured/hidden DOM nodes and stale resize positions. */
export function timelineViewport(input: ViewportGeometry): TimelineViewport {
  const pixelsPerSecond = boundedZoom(input.pixelsPerSecond), contentFrames = boundedFrames(input.contentFrames);
  const visibleWidth = Math.max(0, nonnegative(input.clientWidth) - TIMELINE_LABEL_WIDTH);
  const contentWidth = contentFrames / EDITOR_FPS * pixelsPerSecond;
  const scrollLeft = clamp(nonnegative(input.scrollLeft), 0, Math.max(0, contentWidth - visibleWidth));
  const at = (pixel: number, rounding: "floor" | "ceil") => clamp(Math[rounding](pixel / pixelsPerSecond * EDITOR_FPS), 0, contentFrames);
  const visibleStartFrame = at(scrollLeft, "floor");
  if (!visibleWidth || !contentFrames) return { startFrame: visibleStartFrame, endFrame: visibleStartFrame, visibleStartFrame, visibleEndFrame: visibleStartFrame, scrollLeft, visibleWidth, pixelsPerSecond, contentFrames };
  const overscan = input.overscanPixels === undefined ? 200 : clamp(nonnegative(input.overscanPixels), 0, 1000);
  return { startFrame: at(scrollLeft - overscan, "floor"), endFrame: at(scrollLeft + visibleWidth + overscan, "ceil"), visibleStartFrame, visibleEndFrame: at(scrollLeft + visibleWidth, "ceil"), scrollLeft, visibleWidth, pixelsPerSecond, contentFrames };
}

export type TrackClipIndex = {
  readonly clips: readonly Clip[];
  readonly prefixEndFrames: readonly number[];
  readonly byId: ReadonlyMap<string, Clip>;
};
const indexes = new WeakMap<readonly Clip[], TrackClipIndex>();

/** Immutable project arrays are indexed once per reference, never sorted in place. */
export function getTrackClipIndex(clips: readonly Clip[]): TrackClipIndex {
  const existing = indexes.get(clips);
  if (existing) return existing;
  const ordered = [...clips].sort((a, b) => a.startFrame - b.startFrame || a.id.localeCompare(b.id));
  let end = 0;
  const prefixEndFrames = ordered.map(clip => end = Math.max(end, clip.startFrame + clip.durationFrames));
  const index: TrackClipIndex = { clips: ordered, prefixEndFrames, byId: new Map(ordered.map(clip => [clip.id, clip])) };
  indexes.set(clips, index);
  return index;
}

function firstAtOrAfter(length: number, predicate: (index: number) => boolean): number {
  let low = 0, high = length;
  while (low < high) { const middle = low + Math.floor((high - low) / 2); if (predicate(middle)) high = middle; else low = middle + 1; }
  return low;
}

/** O(log n + visible clips + bounded pins) for the model's non-overlapping tracks.
 * A long clip crossing the left edge remains visible. Actual clip objects are retained.
 * Dense visible intervals still render all their clips; this is horizontal culling,
 * not permission to silently drop edits from a crowded viewport.
 */
export function visibleTrackClips(index: TrackClipIndex, viewport: Pick<TimelineViewport, "startFrame" | "endFrame">, options: { pinnedIds?: readonly string[] } = {}): Clip[] {
  const start = boundedFrames(viewport.startFrame), end = boundedFrames(viewport.endFrame);
  const found = new Set<string>(), result: Clip[] = [];
  if (end > start) {
    const first = firstAtOrAfter(index.clips.length, position => index.prefixEndFrames[position] > start);
    const last = firstAtOrAfter(index.clips.length, position => index.clips[position].startFrame >= end);
    for (let position = first; position < last; position++) {
      const clip = index.clips[position];
      if (clip.startFrame + clip.durationFrames > start) { found.add(clip.id); result.push(clip); }
    }
  }
  for (const id of options.pinnedIds?.slice(0, MAX_PINNED_CLIPS) ?? []) {
    const clip = index.byId.get(id);
    if (clip && !found.has(id)) {
      const position = firstAtOrAfter(result.length, offset => result[offset].startFrame > clip.startFrame || (result[offset].startFrame === clip.startFrame && result[offset].id.localeCompare(clip.id) >= 0));
      result.splice(position, 0, clip); found.add(id);
    }
  }
  return result;
}

export type RulerTick = { frame: number; left: number; label: string };
function niceFrameStep(wanted: number): number {
  // Exact project-frame ticks below one second; decimal seconds above it.
  if (wanted <= 1) return 1;
  if (wanted <= 2) return 2;
  if (wanted <= 5) return 5;
  if (wanted <= 10) return 10;
  if (wanted <= 15) return 15;
  const seconds = wanted / EDITOR_FPS, magnitude = 10 ** Math.floor(Math.log10(seconds));
  for (const factor of [1, 2, 5, 10]) if (factor * magnitude * EDITOR_FPS >= wanted) return Math.max(1, Math.round(factor * magnitude * EDITOR_FPS));
  return Math.ceil(wanted);
}
function tickLabel(frame: number): string {
  const seconds = Math.floor(frame / EDITOR_FPS), hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60, remainder = seconds % 60;
  const suffix = frame % EDITOR_FPS ? `.${String(Math.round(frame % EDITOR_FPS / EDITOR_FPS * 100)).padStart(2, "0")}` : "";
  return `${hours ? `${hours}:` : ""}${String(hours ? minutes : Math.floor(seconds / 60)).padStart(2, "0")}:${String(remainder).padStart(2, "0")}${suffix}`;
}

/** Tick count depends on the viewport, never the recording duration. */
export function rulerTicks(viewport: TimelineViewport, minSpacingPixels = 80): RulerTick[] {
  if (viewport.endFrame <= viewport.startFrame || !viewport.visibleWidth) return [];
  const spacing = Number.isFinite(minSpacingPixels) ? clamp(minSpacingPixels, 20, 1000) : 80;
  const step = niceFrameStep(Math.max(spacing / viewport.pixelsPerSecond * EDITOR_FPS, (viewport.endFrame - viewport.startFrame) / (MAX_RULER_TICKS - 1)));
  const first = Math.ceil(viewport.startFrame / step) * step, ticks: RulerTick[] = [];
  for (let frame = first; frame <= viewport.endFrame && ticks.length < MAX_RULER_TICKS; frame += step) ticks.push({ frame, left: frame / EDITOR_FPS * viewport.pixelsPerSecond, label: tickLabel(frame) });
  return ticks;
}

/** Preserve the time under a screen anchor (center by default), then clamp. */
export function zoomScrollLeft(oldPixelsPerSecond: number, newPixelsPerSecond: number, scrollLeft: number, clientWidth: number, contentFrames: number, anchorOffset?: number): number {
  const old = timelineViewport({ scrollLeft, clientWidth, pixelsPerSecond: oldPixelsPerSecond, contentFrames, overscanPixels: 0 });
  const anchor = anchorOffset === undefined ? old.visibleWidth / 2 : clamp(nonnegative(anchorOffset), 0, old.visibleWidth);
  const proposed = (old.scrollLeft + anchor) / old.pixelsPerSecond * boundedZoom(newPixelsPerSecond) - anchor;
  return timelineViewport({ scrollLeft: proposed, clientWidth, pixelsPerSecond: newPixelsPerSecond, contentFrames, overscanPixels: 0 }).scrollLeft;
}

/** Reveal a target without moving a viewport which already exposes it. */
export function revealFrameScrollLeft(frame: number, viewport: TimelineViewport, paddingPixels = 32): number {
  if (!viewport.visibleWidth) return viewport.scrollLeft;
  const target = boundedFrames(frame) / EDITOR_FPS * viewport.pixelsPerSecond;
  const padding = Math.min(nonnegative(paddingPixels), viewport.visibleWidth / 2);
  let proposed = viewport.scrollLeft;
  if (target < proposed + padding) proposed = target - padding;
  else if (target > proposed + viewport.visibleWidth - padding) proposed = target - viewport.visibleWidth + padding;
  return timelineViewport({ scrollLeft: proposed, clientWidth: viewport.visibleWidth + TIMELINE_LABEL_WIDTH, pixelsPerSecond: viewport.pixelsPerSecond, contentFrames: viewport.contentFrames, overscanPixels: 0 }).scrollLeft;
}
