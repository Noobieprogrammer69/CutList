import type { Clip } from "./model";

/** Midpoint-sampled visual opacity, in project frames, independent of source and render sections. */
export function visualFadeOpacity(clip: Pick<Clip, "blocks" | "startFrame" | "durationFrames">, projectFrame: number): number {
  const fade = clip.blocks.find(block => block.blockId === "visual-fade");
  if (!fade) return 1;
  const localFrame = projectFrame - clip.startFrame;
  if (localFrame < 0 || localFrame >= clip.durationFrames) return 0;
  const frames = Number(fade.parameters.frames ?? 9);
  const length = Math.min(frames, clip.durationFrames / 2);
  return Math.min(1, (localFrame + .5) / length, (clip.durationFrames - localFrame - .5) / length);
}
