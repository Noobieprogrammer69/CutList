import { validateProject, type Project } from "./model";

/** Browser events can arrive before React has rendered the busy state. */
export class WorkspaceOperationGate {
  private active = false;

  acquire(): (() => void) | null {
    if (this.active) return null;
    this.active = true;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active = false;
    };
  }

  /** Timer and manual saves use the same synchronous gate as asset mutations. */
  async run(work: () => Promise<void>): Promise<boolean> {
    const release = this.acquire();
    if (!release) return false;
    try { await work(); return true; }
    finally { release(); }
  }
}

/** Fetch and validate first; a failed reload must leave the dirty draft intact. */
export async function reloadSavedProject(
  projectId: string,
  load: () => Promise<Project>,
  replace: (project: Project) => void | Promise<void>,
): Promise<void> {
  const value = await load();
  if (value.id !== projectId) throw new Error("The saved project changed while reloading. Your draft is unchanged.");
  validateProject(value);
  await replace(value);
}
