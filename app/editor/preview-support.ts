import { validateProject, type Project } from "./model";

/** Keep unsupported-but-valid future graphs out of the current preview.
 * Call before replacing editor state or admitting a browser recovery draft. */
export function assertPreviewableProject(value: unknown): asserts value is Project {
  validateProject(value);
  if (value.tracks.some(track => (track.transitions?.length ?? 0) > 0)) {
    throw new Error("This project contains dissolves that this editor cannot preview yet. Leave the saved project unchanged and open it in a version that supports dissolves.");
  }
}
