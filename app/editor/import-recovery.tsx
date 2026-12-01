"use client";
import { useEffect, useRef, useState } from "react";

type RecoveryFile = {
  id: string;
  name: string;
  bytes: number;
  expectedBytes: number | null;
  completeness: "incomplete" | "expected-size" | "unknown";
  message: string;
};
type Inventory = { artifacts: RecoveryFile[]; truncated: boolean; notice: string };
type Props = {
  projectId: string;
  disabled: boolean;
  refreshKey: number;
  onRestore: (id: string) => Promise<void>;
  onDiscard: (id: string) => Promise<void>;
};
function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
export default function ImportRecovery({ projectId, disabled, refreshKey, onRestore, onDiscard }: Props) {
  const [inventory, setInventory] = useState<Inventory | null>(null);
  const [error, setError] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState("");
  const [active, setActive] = useState("");
  const [refresh, setRefresh] = useState(0);
  const operation = useRef(false);
  const currentProject = useRef(projectId);
  currentProject.current = projectId;
  const base = `/api/editor/projects/${encodeURIComponent(projectId)}/recovery`;
  useEffect(() => { setInventory(null); setError(""); setConfirmDiscard(""); setActive(""); }, [projectId]);
  useEffect(() => {
    if (disabled) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch(base, { credentials: "include", signal: controller.signal });
          const value = await response.json();
          if (!response.ok) throw new Error(typeof value.detail === "string" ? value.detail : "Could not check interrupted imports.");
          if (!controller.signal.aborted) { setInventory(value); setError(""); }
        } catch (reason) { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not check interrupted imports."); }
      })();
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [base, disabled, refreshKey, refresh]);
  async function perform(file: RecoveryFile, action: "restore" | "discard") {
    if (operation.current || disabled) return;
    operation.current = true; setActive(file.id); setError("");
    const sourceProject = projectId;
    try {
      await (action === "restore" ? onRestore(file.id) : onDiscard(file.id));
      if (currentProject.current === sourceProject) {
        setInventory(value => value && ({ ...value, artifacts: value.artifacts.filter(item => item.id !== file.id) }));
        setConfirmDiscard(""); setRefresh(value => value + 1);
      }
    } catch (reason) {
      if (currentProject.current === sourceProject) setError(reason instanceof Error ? reason.message : "Recovery could not finish. Your file was preserved.");
    } finally { operation.current = false; if (currentProject.current === sourceProject) setActive(""); }
  }
  if (!inventory?.artifacts.length && !error) return null;
  return <section className="edit-import-recovery" aria-label="Interrupted imports">
    <h2>Interrupted imports</h2>
    <p>Your saved edits are safe. These files were left by an interrupted import.</p>
    {error && <p role="alert">{error}</p>}
    {inventory?.artifacts.map(file => <div key={file.id} className="edit-recovery-file">
      <strong>{file.name}</strong>
      <p>{fileSize(file.bytes)}{file.expectedBytes !== null ? ` of ${fileSize(file.expectedBytes)}` : ""} · {file.completeness === "incomplete" ? "Incomplete transfer" : file.completeness === "unknown" ? "Completion unknown" : "Transferred; needs a media check"}</p>
      <p>{file.message}</p>
      <div className="edit-recovery-actions">
        <button disabled={disabled || !!active || file.completeness === "incomplete"} onClick={() => void perform(file, "restore")}>{active === file.id ? "Working…" : "Recover media"}</button>
        <a href={`${base}/${encodeURIComponent(file.id)}/download`} download>Download file</a>
        <button disabled={disabled || !!active} onClick={() => setConfirmDiscard(file.id)}>Discard…</button>
      </div>
      {confirmDiscard === file.id && <div className="edit-recovery-confirm"><p>Delete this interrupted file permanently? Keep a download if you need it.</p><button disabled={disabled || !!active} onClick={() => void perform(file, "discard")}>Delete interrupted file</button><button disabled={disabled || !!active} onClick={() => setConfirmDiscard("")}>Keep file</button></div>}
    </div>)}
    {inventory?.truncated && <p>More files are preserved. Recover or discard some, then refresh.</p>}
    <button disabled={disabled || !!active} onClick={() => setRefresh(value => value + 1)}>Refresh recovery files</button>
  </section>;
}
