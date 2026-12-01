"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Project } from "./editor/model";

type Summary = { id: string; name: string };
type Props = {
  jobId: string;
  onImported?: (result: { project: Project; assetId: string }) => void;
};
const API = process.env.NEXT_PUBLIC_WORKER_URL || "";

async function responseValue(response: Response): Promise<unknown> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body && typeof body === "object" && "detail" in body ? body.detail : null;
    throw new Error(typeof detail === "string" ? detail : `Request failed (${response.status}).`);
  }
  return body;
}

/** The server independently checks ownership of both the job and project. */
export default function DiscoverySourceImport({ jobId, onImported }: Props) {
  const selectId = useId();
  const [projects, setProjects] = useState<Summary[]>([]);
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [completedProject, setCompletedProject] = useState("");
  const [retry, setRetry] = useState(0);
  const active = useRef(false);
  const generation = useRef(0);
  const currentJob = useRef(jobId); currentJob.current = jobId;
  const callback = useRef(onImported); callback.current = onImported;
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    const controller = new AbortController();
    const current = ++generation.current;
    setProjects([]); setSelected(""); setLoading(true); setBusy(active.current); setError(""); setCompletedProject("");
    void (async () => {
      try {
        const value = await responseValue(await fetch(`${API}/api/editor/projects?summary=true`, { credentials: "include", signal: controller.signal }));
        if (!Array.isArray(value) || value.some(p => !p || typeof p.id !== "string" || typeof p.name !== "string")) throw new Error("The project list could not be read.");
        if (generation.current === current && currentJob.current === jobId) setProjects(value);
      } catch (reason) {
        if (!controller.signal.aborted && generation.current === current && currentJob.current === jobId) setError(reason instanceof Error ? reason.message : "Could not load projects.");
      } finally { if (generation.current === current && currentJob.current === jobId) setLoading(false); }
    })();
    return () => { controller.abort(); generation.current++; };
  }, [jobId, retry]);

  async function importRecording() {
    if (active.current || !selected || !!completedProject || loading) return;
    active.current = true;
    const current = generation.current, target = selected;
    setBusy(true); setError("");
    let result: { project: Project; assetId: string } | null = null;
    try {
      let response: Response;
      try { response = await fetch(`${API}/api/editor/projects/${encodeURIComponent(target)}/discovery/${encodeURIComponent(jobId)}/asset`, { method: "POST", credentials: "include" }); }
      catch { throw new Error("The import connection was interrupted. Check the project before trying again; the recording may already have been added."); }
      const value = await responseValue(response);
      if (!value || typeof value !== "object" || !("project" in value) || !("assetId" in value)) throw new Error("The import response could not be read. Check the project before trying again.");
      const candidate = value as { project: Project; assetId: string };
      if (!candidate.project || candidate.project.id !== target || typeof candidate.assetId !== "string" || !Array.isArray(candidate.project.assets) || !candidate.project.assets.some(asset => asset.id === candidate.assetId)) throw new Error("The import response could not be verified. Check the project before trying again.");
      result = candidate;
      if (generation.current === current && currentJob.current === jobId) setCompletedProject(target);
    } catch (reason) {
      if (generation.current === current && currentJob.current === jobId) setError(reason instanceof Error ? reason.message : "Could not import the recording.");
    } finally {
      active.current = false;
      if (mounted.current) setBusy(false);
    }
    if (result && mounted.current && generation.current === current && currentJob.current === jobId) callback.current?.(result);
  }

  const projectNameCounts = new Map<string, number>();
  for (const project of projects) { const name = project.name.trim().toLocaleLowerCase(); projectNameCounts.set(name, (projectNameCounts.get(name) || 0) + 1); }

  return <section className="discovery-source-import" aria-label="Import recording into editor">
    <h3>Import recording into editor</h3>
    <p>The full source recording will be copied to your selected project. Suggested clips and captions are not transferred yet.</p>
    {loading ? <p role="status">Loading your projects…</p> : <>
      {projects.length ? <><label htmlFor={selectId}>Editing project</label>{" "}<select id={selectId} value={selected} disabled={busy} onChange={event => { setSelected(event.target.value); setCompletedProject(""); setError(""); }}>
        <option value="">Choose a project</option>{projects.map(project => <option key={project.id} value={project.id}>{project.name}{(projectNameCounts.get(project.name.trim().toLocaleLowerCase()) || 0) > 1 ? ` · ${project.id}` : ""}</option>)}
      </select>{" "}<button className="small-button" type="button" disabled={!selected || busy || !!completedProject} onClick={() => void importRecording()}>{busy ? "Importing recording…" : completedProject ? "Recording imported" : "Import recording"}</button></> : !error && <p>No editing projects yet. <a href="/dashboard">Create a project</a> before importing this recording.</p>}
      {busy && <p role="status">If you leave this analysis, the import may still finish. Check your project before trying again.</p>}
      {error && <p role="alert">{error}</p>}
      {error && !projects.length && <button className="small-button" type="button" onClick={() => setRetry(n => n + 1)}>Retry loading projects</button>}
      {completedProject && <p role="status">Recording imported. <a href={`/editor?project=${encodeURIComponent(completedProject)}`}>Open project</a> to add it to the timeline.</p>}
    </>}
  </section>;
}
