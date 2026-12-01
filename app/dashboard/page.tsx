"use client";
import { useEffect, useState } from "react";
import ThemeToggle from "../theme-toggle";
import { readResponse } from "../types";
import "./projects.css";

type Summary = { id: string; name: string; revision: number; updatedAt?: number };
const API = process.env.NEXT_PUBLIC_WORKER_URL || "";
export default function ProjectsPage() {
  const [projects, setProjects] = useState<Summary[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState("");
  async function refresh(signal?: AbortSignal) {
    try {
      const result = await readResponse(await fetch(`${API}/api/editor/projects?summary=true`, { credentials: "include", signal }));
      setProjects(Array.isArray(result) ? result : result.projects);
      setError("");
    } catch (e) { if (!signal?.aborted) setError(e instanceof Error ? e.message : "Cannot load projects. Start the Cutlist worker."); }
    finally { if (!signal?.aborted) setLoading(false); }
  }
  useEffect(() => { const controller = new AbortController(); void refresh(controller.signal); return () => controller.abort(); }, []);
  async function create() {
    setBusy(true); setError("");
    try {
      const project = await readResponse(await fetch(`${API}/api/editor/projects`, {method:"POST", credentials:"include", headers:{"Content-Type":"application/json"}, body:JSON.stringify({name:"Untitled project"})}));
      window.location.assign(`/editor?project=${encodeURIComponent(project.id)}`);
    } catch (e) { setError(e instanceof Error ? e.message : "Cannot create the project."); setBusy(false); }
  }
  async function deleteProject(id: string) {
    setBusy(true);
    try {
      await readResponse(await fetch(`${API}/api/editor/projects/${encodeURIComponent(id)}`, {method:"DELETE",credentials:"include"}));
      setDeleting(""); await refresh();
    } catch(e) { setError(e instanceof Error ? e.message : "Cannot delete this project."); }
    finally { setBusy(false); }
  }
  return <div className="project-library">
    <header><a href="/" className="wordmark">cutlist</a><nav aria-label="Workspace"><a aria-current="page" href="/dashboard">Projects</a><a href="/">Find clips</a><ThemeToggle/></nav></header>
    <main>
      <div className="project-heading"><div><p className="project-kicker">YOUR EDITING DESK</p><h1>Make your next cut.</h1><p>Bring footage, captions and music together. Shape the story on your timeline.</p></div><button disabled={busy} onClick={create}>{busy ? "Creating…" : "+ New project"}</button></div>
      <div className="project-actions"><a href="/editor">Open editor</a><a href="/">Find moments in a recording →</a></div>
      <section aria-label="Recent editing projects"><div className="project-list-tools"><h2>Editing projects</h2><label>Search projects<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search by name"/></label><button className="project-refresh" onClick={()=>void refresh()}>Refresh</button></div>
        {error && <p role="alert" className="project-error">{error} <a href="/">Open Find clips to unlock an invitation-protected workspace.</a></p>}
        {loading ? <p role="status">Loading your projects…</p> : projects.length === 0 && !error ? <div className="project-empty"><h3>A blank timeline. A new story.</h3><p>Create a project, then load the sample or import a recording. Manual editing needs no AI model.</p><button disabled={busy} onClick={create}>Create your first project</button></div> : <ul className="project-list">{projects.filter(p=>p.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map(project=><li key={project.id}><a href={`/editor?project=${encodeURIComponent(project.id)}`}><span className="project-film" aria-hidden="true">▶</span><span><strong>{project.name}</strong><small>Saved revision {project.revision}{project.updatedAt ? ` · ${new Date(project.updatedAt*1000).toLocaleDateString()}` : ""}</small></span><span className="project-open">Open →</span></a>{deleting === project.id ? <span className="project-delete-confirm"><button disabled={busy} onClick={()=>void deleteProject(project.id)}>Delete project and files</button><button disabled={busy} onClick={()=>setDeleting("")}>Cancel</button></span> : <button className="project-delete" aria-label={`Delete ${project.name}`} disabled={busy} onClick={()=>setDeleting(project.id)}>Delete</button>}</li>)}</ul>}
      </section>
      <p className="project-storage-note">Editing projects are saved on the machine running Cutlist until you delete them. This browser’s private workspace cookie controls access. Keep a project JSON backup and your original media; clearing cookies removes access to this workspace.</p>
    </main>
  </div>;
}
