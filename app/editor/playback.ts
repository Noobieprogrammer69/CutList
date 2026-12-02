import { MAX_PROJECT_FRAMES, type Asset, type Caption, type Clip, type Project, type Track } from "./model";
import { getTrackClipIndex, visibleTrackClips, type TrackClipIndex } from "./viewport";

type IndexedTrack = { readonly track: Track; readonly clips: TrackClipIndex };
export type PreviewIndex = {
  readonly tracks: readonly IndexedTrack[];
  readonly assets: ReadonlyMap<string, Asset>;
  readonly durationFrames: number;
};
export type PreviewItem = { track: Track; clip: Clip; asset?: Asset };

const projects = new WeakMap<Project, PreviewIndex>();
const assetMaps = new WeakMap<readonly Asset[], ReadonlyMap<string, Asset>>();
const trackLists = new WeakMap<readonly Track[], readonly IndexedTrack[]>();
const validFrame = (frame: number) => Number.isInteger(frame) && frame >= 0 && frame < MAX_PROJECT_FRAMES;

/** Derived only from immutable graph references; never alters or validates the graph.
 * Revision-only project replacements reuse both the track indices and the asset map.
 * Source captions are indexed lazily when a caption block actually queries them.
 */
export function createPreviewIndex(project: Project): PreviewIndex {
  const existing = projects.get(project);
  if (existing) return existing;
  let assets = assetMaps.get(project.assets);
  if (!assets) {
    const next = new Map<string, Asset>();
    for (const asset of project.assets) if (!next.has(asset.id)) next.set(asset.id, asset);
    assets = next;
    assetMaps.set(project.assets, assets);
  }
  let tracks = trackLists.get(project.tracks);
  if (!tracks) {
    tracks = project.tracks.map(track => ({ track, clips: getTrackClipIndex(track.clips) }));
    trackLists.set(project.tracks, tracks);
  }
  const durationFrames = tracks.reduce((end, item) => Math.max(end, item.clips.prefixEndFrames.at(-1) ?? 0), 0);
  const index: PreviewIndex = { tracks, assets, durationFrames };
  projects.set(project, index);
  return index;
}

/** Point query in project time. Hidden layers are excluded; muted layers remain
 * visible and retain their audio flags for the existing playback adapter.
 * Valid model tracks do not overlap, so queries cost O(tracks * log(clips/track)
 * + active clips). The viewport helper retains the actual clip objects.
 */
export function previewItemsAt(index: PreviewIndex, frame: number): PreviewItem[] {
  if (!validFrame(frame) || frame >= index.durationFrames) return [];
  const result: PreviewItem[] = [];
  const interval = { startFrame: frame, endFrame: frame + 1 };
  for (const { track, clips } of index.tracks) {
    if (track.hidden) continue;
    for (const clip of visibleTrackClips(clips, interval)) result.push({ track, clip, asset: clip.assetId === undefined ? undefined : index.assets.get(clip.assetId) });
  }
  return result;
}

type IndexedCaption = { readonly caption: Caption; readonly position: number };
type CaptionIndex = { readonly cues: readonly IndexedCaption[]; readonly prefixEndFrames: readonly number[] };
const captionIndexes = new WeakMap<readonly Caption[], CaptionIndex>();

function firstTrue(length: number, predicate: (position: number) => boolean): number {
  let low = 0, high = length;
  while (low < high) { const middle = low + Math.floor((high - low) / 2); if (predicate(middle)) high = middle; else low = middle + 1; }
  return low;
}

/** Point query in SOURCE time, with exactly the original Array.find priority.
 * Imported caption arrays may be unsorted, overlapping or tied: chronological
 * order is only an index, never a new cue priority. New immutable arrays get a
 * new index and the original cue objects are returned. Normal non-overlapping
 * chronological cues cost O(log n + 1) per frame after O(n log n) construction.
 * Dense overlaps or a long cue spanning many shorter cues can widen the candidate
 * range to O(n); every matching cue is considered rather than silently dropped.
 */
export function captionAtFrame(captions: readonly Caption[], sourceFrame: number): Caption | undefined {
  if (!validFrame(sourceFrame)) return undefined;
  let index = captionIndexes.get(captions);
  if (!index) {
    const cues = captions.map((caption, position) => ({ caption, position })).sort((a, b) => a.caption.startFrame - b.caption.startFrame || a.position - b.position);
    let end = 0;
    index = { cues, prefixEndFrames: cues.map(({ caption }) => end = Math.max(end, caption.endFrame)) };
    captionIndexes.set(captions, index);
  }
  const first = firstTrue(index.cues.length, position => index.prefixEndFrames[position] > sourceFrame);
  const last = firstTrue(index.cues.length, position => index.cues[position].caption.startFrame > sourceFrame);
  let best: IndexedCaption | undefined;
  for (let position = first; position < last; position++) {
    const cue = index.cues[position];
    if (cue.caption.endFrame > sourceFrame && (!best || cue.position < best.position)) best = cue;
    if (best?.position === 0) break;
  }
  return best?.caption;
}

// This entry index lets the playback clock visit even a one-frame media clip
// before advancing, so that its DOM element can join the readiness barrier.
const mediaEntries = new WeakMap<PreviewIndex, readonly number[]>();
export function firstMediaEntryBetween(index: PreviewIndex, after: number, through: number): number | undefined {
  let starts = mediaEntries.get(index);
  if (!starts) {
    const unique = new Set<number>();
    for (const { track, clips } of index.tracks) {
      if (track.hidden) continue;
      for (const clip of clips.clips) {
        const asset = clip.assetId ? index.assets.get(clip.assetId) : undefined;
        if (asset?.kind === "video" || (asset?.kind === "audio" && !track.muted && clip.volume > 0)) unique.add(clip.startFrame);
      }
    }
    starts = [...unique].sort((a, b) => a - b); mediaEntries.set(index, starts);
  }
  const value = starts[firstTrue(starts.length, position => starts![position] > after)];
  return value !== undefined && value <= through ? value : undefined;
}

/** A React frame update can run after a decoder wait or even after its later
 * recovery. Reject updates scheduled under an earlier clock generation. */
export function guardedClockFrame(previous: number, next: number, scheduledGeneration: number, currentGeneration: number, waiting: boolean): number {
  return waiting || scheduledGeneration !== currentGeneration ? previous : next;
}
