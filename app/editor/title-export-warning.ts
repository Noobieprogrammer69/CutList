import type { Clip, Track } from "./model";

/** Advisory mirror of the renderer's scaled-title export guard.
 * The server remains authoritative; cross-language tests detect rule drift.
 */
export function titleExportWarning(width: number, track: Pick<Track, "kind" | "hidden">, clip: Clip): string | null {
  if (track.hidden || track.kind !== "text" || clip.text === undefined || Math.abs(clip.transform.scale - 1) <= 1e-9) return null;
  if (/[^\x20-\x7e\n]/u.test(clip.text)) return "This scaled title may wrap differently in the exported video. Set its scale to 100% or use printable ASCII text, then export again.";
  const longestLine = clip.text.split("\n").reduce((longest, line) => Math.max(longest, line.length), 0);
  const bound = longestLine * (clip.textSize ?? 40) * Math.max(1, clip.transform.scale) * 1.05;
  if (bound > width * .85) return "This scaled title may wrap differently in the exported video. Set its scale to 100%, shorten the title, or reduce its text size, then export again.";
  return null;
}
