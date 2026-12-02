"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import ThemeToggle from "../theme-toggle";
import { uploadMedia } from "../upload";
import { applyCommand, commit, copyClip, createHistory, createProject, MAX_PROJECT_FRAMES, newId, projectDuration, redo, undo, type Asset, type Clip, type Clipboard, type Command, type History, type Project, type Track } from "./model";
import { BLOCK_REGISTRY, getBlock } from "./blocks";
import { reloadSavedProject, WorkspaceOperationGate } from "./recovery";
import ImportRecovery from "./import-recovery";
import { edgeAutoScroll, parseTimelinePayload, planTimelineDrop, planTimelineTrim, type DragPayload, type TimelinePlan } from "./timeline";
import { getTrackClipIndex, revealFrameScrollLeft, rulerTicks, timelineViewport, TIMELINE_LABEL_WIDTH, visibleTrackClips, zoomScrollLeft } from "./viewport";
import { captionAtFrame, createPreviewIndex, firstMediaEntryBetween, previewItemsAt } from "./playback";
import { titleExportWarning } from "./title-export-warning";
import { visualFadeOpacity } from "./visual-fade";
import { assertPreviewableProject } from "./preview-support";
import { MediaClockAdapter } from "./media-clock-adapter";
import { createFrameStore } from "./frame-store";

const MIME = "application/x-cutlist-edit";
const DRAFT = "cutlist.editor.draft.";
const visuallyHidden: CSSProperties = { position: "absolute", width: 1, height: 1, margin: -1, padding: 0, overflow: "hidden", clip: "rect(0, 0, 0, 0)", whiteSpace: "nowrap", border: 0 };
type Payload = DragPayload;
type DropPreview = { trackId: string; plan: TimelinePlan };
type ProjectSummary = { id: string; name: string; revision: number; assetCount: number };
type RenderJob = { id: string; status: string; progress: number; message?: string; url?: string; error?: string };
const clock = (frames: number) => { const n = Math.max(0, Math.floor(frames / 30)); return `${Math.floor(n / 60).toString().padStart(2, "0")}:${(n % 60).toString().padStart(2, "0")}.${Math.round(frames % 30).toString().padStart(2, "0")}`; };
const seconds = (frames: number) => Number((frames / 30).toFixed(3));
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  if (!response.ok) { const value = await response.json().catch(() => ({})); throw new Error(value.detail || value.error || `Request failed (${response.status})`); }
  return response.json();
}
function readDrag(event: DragEvent): Payload | null { try { const raw = event.dataTransfer.getData(MIME); return raw.length <= 4096 ? parseTimelinePayload(JSON.parse(raw)) : null; } catch { return null; } }
function removeDraft(id: string) { try { localStorage.removeItem(DRAFT + id); } catch { /* Saving still works without browser storage. */ } }
function downloadJSON(value: unknown, name: string) { const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" })); const a = document.createElement("a"); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 500); }

export default function EditorWorkspace() {
  const [history, setHistory] = useState<History>(() => createHistory(createProject()));
  const historyRef = useRef(history); historyRef.current = history;
  const project = history.present;
  const [switching, setSwitching] = useState(false);
  const initialized = useRef(false), recoveryPending = useRef(false), switchingProject = useRef(false), projectRequest = useRef(0);
  const workspaceOperation = useRef(new WorkspaceOperationGate());
  const [loaded, setLoaded] = useState(false), [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedAsset, setSelectedAsset] = useState(""), [selection, setSelection] = useState("");
  const [clipboard, setClipboard] = useState<Clipboard | null>(null);
  const [sourceIn, setSourceIn] = useState(0), [sourceOut, setSourceOut] = useState(10);
  const [transcriptSearch, setTranscriptSearch] = useState(""), [transcriptPage, setTranscriptPage] = useState(0);
  const [buffering, setBuffering] = useState(false), waitingRef = useRef(false), clockGeneration = useRef(0), missingMedia = useRef(false);
  const frameStoreRef = useRef<ReturnType<typeof createFrameStore> | null>(null);
  if (!frameStoreRef.current) frameStoreRef.current = createFrameStore();
  const frameStore = frameStoreRef.current;
  const frame = useSyncExternalStore(frameStore.subscribe, frameStore.getSnapshot, () => 0);
  const frozenFrame = useRef(frame);
  // Explicit seeks take priority over a late wait from the previous media node.
  const setFrame = useCallback((next: number | ((current: number) => number)) => {
    const resolved = typeof next === "function" ? next(frameStore.getSnapshot()) : next;
    frozenFrame.current = resolved; clockGeneration.current++;
    frameStore.set(resolved);
  }, [frameStore]);
  useLayoutEffect(() => { frozenFrame.current = frame; }, [frame]);
  const [playing, setPlayingState] = useState(false), playingIntent = useRef(false), [zoom, setZoom] = useState(42);
  const setPlaying = useCallback((next: boolean | ((current: boolean) => boolean)) => {
    const value = typeof next === "function" ? next(playingIntent.current) : next;
    if (!value) clockGeneration.current++;
    playingIntent.current = value;
    setPlayingState(value);
  }, []);
  const [mediaRevision, setMediaRevision] = useState(0), [clockRestart, setClockRestart] = useState(0);
  const mediaNodes = useRef(new Map<string, HTMLMediaElement>()), mediaClock = useRef<MediaClockAdapter | null>(null);
  const registerMedia = useCallback((id: string, node: HTMLMediaElement | null) => { const previous = mediaNodes.current.get(id); if (node === previous || (!node && !previous)) return; if (node) mediaNodes.current.set(id, node); else mediaNodes.current.delete(id); setMediaRevision(value => value + 1); }, []);
  const [leftOpen, setLeftOpen] = useState(true), [rightOpen, setRightOpen] = useState(true), [libraryTab, setLibraryTab] = useState("media");
  const [error, setError] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState("");
  const [saved, setSaved] = useState("Opening workspace…"), [dirty, setDirty] = useState(false), [recovery, setRecovery] = useState<{ project: Project; baseRevision?: number } | null>(null);
  const [render, setRender] = useState<RenderJob | null>(null), [dropPreview, setDropPreview] = useState<DropPreview | null>(null);
  const [trimPreview, setTrimPreview] = useState<{ clipId: string; plan: TimelinePlan } | null>(null);
  const timelineScroll = useRef<HTMLDivElement>(null);
  const [timelineBounds, setTimelineBounds] = useState({ scrollLeft: 0, clientWidth: 1000 });
  const [gestureClip, setGestureClip] = useState(""), [focusedClip, setFocusedClip] = useState("");
  const pendingZoomScroll = useRef<number | null>(null);
  const timelineCancel = useRef<(update?: boolean) => void>(() => {}), trimCancel = useRef<(() => void) | null>(null);
  const canvasCancel = useRef<(() => void) | null>(null);
  const activeDrag = useRef<{ payload: Payload; projectId: string; tracks: Project["tracks"]; assets: Project["assets"] } | null>(null);
  const dragTarget = useRef<{ lane: HTMLElement; trackId: string; clientX: number; clientY: number; shiftKey: boolean } | null>(null);
  const autoScroll = useRef<{ raf: number; last: number; clientX: number; clientY: number; refresh: () => void } | null>(null);
  const nativeDragCancelled = useRef(false), gestureMounted = useRef(true);
  const lastDropPlan = useRef<{ tracks: Project["tracks"]; assets: Project["assets"]; key: string; plan: TimelinePlan } | null>(null);
  const revision = useRef(0), saving = useRef(false), dirtyRef = useRef(false), lockedConflict = useRef(false);
  const sourcePlayer = useRef<HTMLMediaElement | null>(null);
  const bindSourcePlayer = useCallback((node: HTMLMediaElement | null) => { if (sourcePlayer.current !== node) sourcePlayer.current?.pause(); sourcePlayer.current = node; }, []);
  const canvas = useRef<HTMLDivElement>(null), canvasArea = useRef<HTMLDivElement>(null), fileInput = useRef<HTMLInputElement>(null), captionInput = useRef<HTMLInputElement>(null), uploadAbort = useRef<AbortController | null>(null);
  const [stageBounds, setStageBounds] = useState({ width: 640, height: 360 }), [transformDraft, setTransformDraft] = useState<{ id: string; x: number; y: number; scale: number } | null>(null);
  const duration = useMemo(() => projectDuration(project), [project]);
  const contentFrames = Math.min(MAX_PROJECT_FRAMES, Math.max(duration + 450, Math.ceil(800 / zoom * 30)));
  const pxWidth = contentFrames / 30 * zoom;
  const viewport = useMemo(() => timelineViewport({ ...timelineBounds, pixelsPerSecond: zoom, contentFrames }), [timelineBounds, zoom, contentFrames]);
  const trackIndices = useMemo(() => new Map(project.tracks.map(track => [track.id, getTrackClipIndex(track.clips)])), [project.tracks]);
  const pinnedIds = useMemo(() => [selection, gestureClip, focusedClip].filter(Boolean), [selection, gestureClip, focusedClip]);
  const visibleClips = useMemo(() => new Map(project.tracks.map(track => [track.id, visibleTrackClips(trackIndices.get(track.id)!, viewport, { pinnedIds })])), [project.tracks, trackIndices, viewport, pinnedIds]);
  const ticks = useMemo(() => rulerTicks(viewport), [viewport]);
  const clipCount = useMemo(() => project.tracks.reduce((count, track) => count + track.clips.length, 0), [project.tracks]);
  const displayFrame = Math.min(frame, Math.max(0, duration - 1));
  const previewIndex = useMemo(() => createPreviewIndex(project), [project.tracks, project.assets]);
  const canvasItems = useMemo(() => previewItemsAt(previewIndex, displayFrame), [previewIndex, displayFrame]);
  const canvasWidth = Math.max(1, Math.min(stageBounds.width, stageBounds.height * project.width / project.height));
  const asset = project.assets.find(a => a.id === selectedAsset);
  const transcriptMatches = useMemo(() => asset?.captions.filter(cue => !transcriptSearch || cue.text.toLowerCase().includes(transcriptSearch.toLowerCase())) || [], [asset, transcriptSearch]);
  const selectedTrack = useMemo(() => project.tracks.find(t => t.clips.some(c => c.id === selection)), [project.tracks, selection]);
  const selectedClip = selectedTrack?.clips.find(c => c.id === selection);
  const selectedTitleWarning = selectedClip && selectedTrack ? titleExportWarning(project.width, selectedTrack, selectedClip) : null;
  const titleWarningMessage = selectedTitleWarning ? `This title cannot currently be exported. ${selectedTitleWarning} You can still edit and save this project.` : "";
  const titlesNeedingAttention = useMemo(() => project.tracks.flatMap(track => track.clips.filter(clip => titleExportWarning(project.width, track, clip))).sort((a, b) => a.startFrame - b.startFrame), [project.tracks, project.width]);
  const selectedClipAsset = project.assets.find(a => a.id === selectedClip?.assetId);
  const selectedLocked = !!selectedTrack?.locked;
  const base = `/api/editor/projects/${project.id}`;
  const playbackError = useCallback((message: string) => { setError(message); setPlaying(false); }, []);
  const previousClock = useRef<{ frame: number; playing: boolean; projectId: string; tracks: Project["tracks"]; assets: Project["assets"] } | null>(null);
  useLayoutEffect(() => {
    const clock = new MediaClockAdapter(waiting => { const blocked = waiting || missingMedia.current, wasBlocked = waitingRef.current; if (blocked && !wasBlocked) { clockGeneration.current++; frameStore.set(frozenFrame.current); } waitingRef.current = blocked; if (wasBlocked && !blocked) setClockRestart(value => value + 1); setBuffering(blocked); }, playbackError);
    mediaClock.current = clock;
    return () => { clock.dispose(); if (mediaClock.current === clock) mediaClock.current = null; };
  }, [playbackError]);
  useLayoutEffect(() => {
    const clock = mediaClock.current; if (!clock) return;
    const desired = canvasItems.filter(({ asset, track, clip }) => asset && (asset.kind === "video" || (asset.kind === "audio" && !track.muted && clip.volume > 0)));
    const media = desired.flatMap(({ asset, clip }) => { const node = mediaNodes.current.get(clip.id); if (!node || !asset) return []; const sourceFrame = clip.sourceInFrame + displayFrame - clip.startFrame; return [{ id: clip.id, node, targetSeconds: sourceFrame / 30, endSeconds: (clip.sourceInFrame + clip.durationFrames) / 30, futureAvailable: sourceFrame < asset.durationFrames - 1 && displayFrame < clip.startFrame + clip.durationFrames - 1 }]; });
    missingMedia.current = media.length !== desired.length;
    const previous = previousClock.current;
    const discontinuity = !previous || previous.projectId !== project.id || previous.tracks !== project.tracks || previous.assets !== project.assets || ((!playing || buffering) && previous.frame !== displayFrame);
    previousClock.current = { frame: displayFrame, playing, projectId: project.id, tracks: project.tracks, assets: project.assets };
    clock.update(media, playing && !missingMedia.current, discontinuity);
    if (missingMedia.current) { if (!waitingRef.current) { clockGeneration.current++; frameStore.set(frozenFrame.current); } waitingRef.current = true; setBuffering(true); }
  }, [canvasItems, displayFrame, mediaRevision, playing, buffering, project.id, project.tracks, project.assets]);

  const markDirty = useCallback(() => { dirtyRef.current = true; setDirty(true); setSaved("Unsaved changes"); }, []);
  const command = useCallback((operation: Command) => {
    try { if (!initialized.current || recoveryPending.current || switchingProject.current) { setError("Resolve the recovery draft or finish opening the project before editing."); return false; } timelineCancel.current(); setError(""); const next = commit(historyRef.current, operation); if (next === historyRef.current) return false; assertPreviewableProject(next.present); historyRef.current = next; setHistory(next); markDirty(); return true; }
    catch (reason) { setError(reason instanceof Error ? reason.message : "The edit could not be applied."); return false; }
  }, [markDirty]);
  const copySelection = useCallback(() => {
    if (!initialized.current || recoveryPending.current || switchingProject.current || !selection) return;
    try { setClipboard(copyClip(historyRef.current.present, selection)); setError(""); setNotice("Clip copied. Move the playhead, then paste into an empty range on the first unlocked compatible track."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "The clip could not be copied."); }
  }, [selection]);
  const pasteAtPlayhead = useCallback(() => {
    if (!clipboard || clipboard.projectId !== historyRef.current.present.id) return;
    const id = newId("clip");
    if (command({ type: "paste", clipboard, startFrame: frame, id })) { setPlaying(false); setSelection(id); setNotice(`Clip pasted at ${clock(frame)}.`); }
  }, [clipboard, command, frame]);
  const updateHistory = (action: "undo" | "redo") => { if (recoveryPending.current || switchingProject.current) return; timelineCancel.current(); const next = action === "undo" ? undo(historyRef.current) : redo(historyRef.current); if (next === historyRef.current) return; historyRef.current = next; setHistory(next); markDirty(); };

  function stopAutoScroll() { if (autoScroll.current) cancelAnimationFrame(autoScroll.current.raf); autoScroll.current = null; }
  function cancelTimelineGesture(update = true) {
    pendingZoomScroll.current = null;
    if (activeDrag.current || dragTarget.current) nativeDragCancelled.current = true;
    stopAutoScroll(); trimCancel.current?.(); trimCancel.current = null; canvasCancel.current?.(); canvasCancel.current = null;
    activeDrag.current = null; dragTarget.current = null; lastDropPlan.current = null;
    if (update && gestureMounted.current) { setDropPreview(null); setTrimPreview(null); setTransformDraft(null); setGestureClip(""); }
  }
  timelineCancel.current = cancelTimelineGesture;
  function scrollDuringGesture(clientX: number, clientY: number, refresh: () => void) {
    if (autoScroll.current) { Object.assign(autoScroll.current, { clientX, clientY, refresh }); return; }
    const state = { raf: 0, last: 0, clientX, clientY, refresh }; autoScroll.current = state;
    const tick = (now: number) => {
      if (autoScroll.current !== state || !gestureMounted.current) return;
      const scroller = timelineScroll.current;
      if (scroller) {
        const rect = scroller.getBoundingClientRect();
        const delta = state.clientY >= rect.top && state.clientY <= rect.bottom ? edgeAutoScroll(state.clientX, rect.left + TIMELINE_LABEL_WIDTH, rect.right) : 0;
        if (delta) { const previous = scroller.scrollLeft; scroller.scrollLeft += delta * Math.min(2, (state.last ? now - state.last : 16.667) / 16.667); if (previous !== scroller.scrollLeft) state.refresh(); }
      }
      state.last = now; state.raf = requestAnimationFrame(tick);
    };
    state.raf = requestAnimationFrame(tick);
  }

  function revealTimelineFrame(nextFrame: number) {
    const node = timelineScroll.current; if (!node) return;
    node.scrollLeft = revealFrameScrollLeft(nextFrame, timelineViewport({ scrollLeft: node.scrollLeft, clientWidth: node.clientWidth, pixelsPerSecond: zoom, contentFrames }));
  }
  function seekTimeline(nextFrame: number, reveal = true) {
    const target = Math.min(duration, Math.max(0, Math.round(nextFrame)));
    setPlaying(false); setFrame(target); if (reveal) revealTimelineFrame(target);
  }
  function changeTimelineZoom(nextZoom: number) {
    cancelTimelineGesture();
    const node = timelineScroll.current;
    if (node) pendingZoomScroll.current = zoomScrollLeft(zoom, nextZoom, node.scrollLeft, node.clientWidth, Math.min(MAX_PROJECT_FRAMES, Math.max(duration + 450, Math.ceil(800 / nextZoom * 30))));
    setZoom(nextZoom);
  }

  // Called only by a handler holding the workspace lease or by guarded save().
  const saveWhileOwned = useCallback(async (manual = false) => {
    if (recoveryPending.current || saving.current || !dirtyRef.current || lockedConflict.current || !loaded) return;
    saving.current = true; setSaved("Saving…");
    const snapshot = historyRef.current.present;
    try {
      const result = await request<Project>(`/api/editor/projects/${snapshot.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...snapshot, revision: revision.current }) });
      if (historyRef.current.present.id !== snapshot.id) return;
      revision.current = result.revision;
      const unchanged = historyRef.current.present === snapshot;
      const current = { ...historyRef.current, present: { ...historyRef.current.present, revision: result.revision } };
      historyRef.current = current; setHistory(current);
      if (unchanged) { dirtyRef.current = false; setDirty(false); removeDraft(snapshot.id); setSaved("All changes saved"); }
      else setSaved("Saving latest edits…");
      setProjects(list => [{ ...result, assetCount: result.assets.length }, ...list.filter(p => p.id !== result.id)]);
      if (manual && unchanged) setNotice("Project saved. You can close this tab and reopen it from Projects.");
    } catch (reason) { const message = reason instanceof Error ? reason.message : "Save failed"; setSaved("Save needs attention"); setError(`${message}. Your draft is kept in this browser. Download the project before clearing browser data.`); if (/revision|conflict|changed/i.test(message)) lockedConflict.current = true; }
    finally { saving.current = false; }
  }, [loaded]);
  const save = useCallback((manual = false) => workspaceOperation.current.run(() => saveWhileOwned(manual)), [saveWhileOwned]);

  async function openProject(value: Project, replaceDirty = false) {
    assertPreviewableProject(value);
    if (dirtyRef.current && !replaceDirty) throw new Error("Save or download your current draft before opening another project.");
    sourcePlayer.current?.pause();
    setPlaying(false); setFrame(0); setSelection(""); setClipboard(current => current?.projectId === value.id ? current : null); setFocusedClip(""); setGestureClip(""); pendingZoomScroll.current = null; if (timelineScroll.current) timelineScroll.current.scrollLeft = 0; recoveryPending.current = false; setRecovery(null); setRender(null); setError("");
    revision.current = value.revision; lockedConflict.current = false;
    const next = createHistory(value); historyRef.current = next; setHistory(next); dirtyRef.current = false; setDirty(false); initialized.current = true; setLoaded(true); setSaved("All changes saved"); setSelectedAsset(value.assets[0]?.id || "");
    try { const draft = JSON.parse(localStorage.getItem(DRAFT + value.id) || "null"); if (draft?.project?.id === value.id && JSON.stringify(draft.project) !== JSON.stringify(value)) { recoveryPending.current = true; setRecovery(draft); } } catch { /* Malformed recovery data is ignored. */ }
    window.history.replaceState(null, "", `/editor?project=${value.id}`);
  }
  async function refreshProjects() { const list = await request<ProjectSummary[]>("/api/editor/projects?summary=true"); setProjects(list); return list; }
  async function selectProject(id: string) {
    if (recoveryPending.current || switchingProject.current) return;
    const release = workspaceOperation.current.acquire();
    if (!release) { setError("Finish the current operation before opening another project."); return; }
    const token = ++projectRequest.current; switchingProject.current = true; setSwitching(true); setPlaying(false); sourcePlayer.current?.pause();
    try {
      await saveWhileOwned(); if (dirtyRef.current) throw new Error("Save your current draft before opening another project.");
      const value = await request<Project>(`/api/editor/projects/${encodeURIComponent(id)}`);
      if (projectRequest.current === token) await openProject(value);
    } catch (reason) { if (projectRequest.current === token) setError(String(reason)); }
    finally { release(); if (projectRequest.current === token) { switchingProject.current = false; setSwitching(false); } }
  }
  async function createNew() {
    if (recoveryPending.current || switchingProject.current) return;
    const release = workspaceOperation.current.acquire();
    if (!release) { setError("Finish the current operation before creating another project."); return; }
    const token = ++projectRequest.current; switchingProject.current = true; setSwitching(true); setPlaying(false); sourcePlayer.current?.pause(); setBusy("Creating project…");
    try {
      await saveWhileOwned(); if (dirtyRef.current) throw new Error("Save the current project before creating another.");
      const value = await request<Project>("/api/editor/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Untitled project" }) });
      if (projectRequest.current === token) { await openProject(value); await refreshProjects(); }
    } catch (reason) { if (projectRequest.current === token) setError(String(reason)); }
    finally { release(); if (projectRequest.current === token) { switchingProject.current = false; setSwitching(false); setBusy(""); } }
  }
  useEffect(() => { let stopped = false; (async () => { try { const list = await refreshProjects(); if (stopped) return; const id = new URLSearchParams(window.location.search).get("project"); const selected = id ? await request<Project>(`/api/editor/projects/${encodeURIComponent(id)}`) : list[0] ? await request<Project>(`/api/editor/projects/${list[0].id}`) : undefined; if (stopped) return; if (selected) await openProject(selected); else { const value = await request<Project>("/api/editor/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Untitled project" }) }); if (!stopped) { await openProject(value); setProjects([{ ...value, assetCount: value.assets.length }]); } } } catch (reason) { setError(String(reason)); setSaved("Could not open workspace"); } })(); return () => { stopped = true; }; }, []); // One workspace initialization.
  useEffect(() => { if (!loaded || !dirty || recoveryPending.current) return; try { localStorage.setItem(DRAFT + project.id, JSON.stringify({ project, baseRevision: revision.current })); } catch { setError("Browser recovery storage is full. Save the project or download its JSON."); } if (busy) return; const timer = setTimeout(() => void save(), 900); return () => clearTimeout(timer); }, [project, dirty, loaded, save, busy]);
  useEffect(() => { const warn = (event: BeforeUnloadEvent) => { if (dirtyRef.current) { event.preventDefault(); event.returnValue = ""; } }; window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn); }, []);
  useEffect(() => { const node = canvasArea.current; if (!node) return; const observer = new ResizeObserver(entries => setStageBounds({ width: entries[0].contentRect.width, height: entries[0].contentRect.height })); observer.observe(node); return () => observer.disconnect(); }, [loaded, leftOpen, rightOpen]);
  useEffect(() => {
    const node = timelineScroll.current; if (!node) return;
    let raf = 0;
    const measure = () => {
      raf = 0; const scrollLeft = node.scrollLeft, clientWidth = node.clientWidth;
      setTimelineBounds(previous => previous.scrollLeft === scrollLeft && previous.clientWidth === clientWidth ? previous : { scrollLeft, clientWidth });
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(measure); };
    node.addEventListener("scroll", schedule, { passive: true });
    const observer = new ResizeObserver(schedule); observer.observe(node); schedule();
    return () => { node.removeEventListener("scroll", schedule); observer.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, []);
  useLayoutEffect(() => {
    const node = timelineScroll.current; if (!node) return;
    if (pendingZoomScroll.current !== null) { node.scrollLeft = pendingZoomScroll.current; pendingZoomScroll.current = null; }
    const scrollLeft = node.scrollLeft, clientWidth = node.clientWidth;
    setTimelineBounds(previous => previous.scrollLeft === scrollLeft && previous.clientWidth === clientWidth ? previous : { scrollLeft, clientWidth });
  }, [zoom, contentFrames, project.id]);
  useEffect(() => { if (frameStore.getSnapshot() > duration) setFrame(duration); }, [duration, frameStore, setFrame]);
  useEffect(() => { if (playing) sourcePlayer.current?.pause(); }, [playing]);
  useEffect(() => { setSelection(current => current && !project.tracks.some(track => track.clips.some(clip => clip.id === current)) ? "" : current); }, [project.tracks]);
  useEffect(() => () => sourcePlayer.current?.pause(), []);
  useEffect(() => { cancelTimelineGesture(); }, [project.id, project.tracks, project.assets, switching, recovery]);
  useEffect(() => {
    gestureMounted.current = true;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") timelineCancel.current(); };
    const cancel = () => { timelineCancel.current(); setFocusedClip(""); };
    const ended = () => { timelineCancel.current(); nativeDragCancelled.current = false; };
    window.addEventListener("keydown", escape, true); window.addEventListener("blur", cancel); window.addEventListener("dragend", ended);
    return () => { gestureMounted.current = false; timelineCancel.current(false); window.removeEventListener("keydown", escape, true); window.removeEventListener("blur", cancel); window.removeEventListener("dragend", ended); };
  }, []);
  useEffect(() => { if (!playing || buffering) return; const start = performance.now(), startFrame = frame, generation = clockGeneration.current; let raf = 0; const setClockFrame = (next: number) => { if (!waitingRef.current && clockGeneration.current === generation) frameStore.set(next); }; const tick = () => { if (waitingRef.current || clockGeneration.current !== generation) return; const next = startFrame + Math.floor((performance.now() - start) * 30 / 1000); const boundary = firstMediaEntryBetween(previewIndex, startFrame, next); if (boundary !== undefined) { setClockFrame(boundary); setClockRestart(value => value + 1); return; } if (next >= duration) { setClockFrame(duration); return; } setClockFrame(next); raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf); }, [playing, buffering, duration, previewIndex, clockRestart]);
  useEffect(() => { if (playing && !buffering && duration > 0 && frame >= duration) setPlaying(false); }, [playing, buffering, frame, duration]);
  useEffect(() => { if (!render || !["queued", "running", "processing"].includes(render.status)) return; const timer = setTimeout(async () => { try { setRender(await request<RenderJob>(`${base}/exports/${render.id}`)); } catch (reason) { setError(String(reason)); setRender(null); } }, 750); return () => clearTimeout(timer); }, [render, base]);
  useEffect(() => { const key = (event: KeyboardEvent) => { if (event.defaultPrevented || event.isComposing || recoveryPending.current || switchingProject.current) return; const target = event.target instanceof Element ? event.target : null; if (target?.closest("input,textarea,select,[contenteditable]:not([contenteditable='false'])")) return; const mod = (event.ctrlKey || event.metaKey) && !event.altKey; const letter = event.key.toLowerCase(); const selectedExists = !!selection && historyRef.current.present.tracks.some(track => track.clips.some(clip => clip.id === selection)); if (mod && !event.shiftKey && letter === "c" && selectedExists && window.getSelection()?.isCollapsed !== false) { event.preventDefault(); copySelection(); } else if (mod && !event.shiftKey && letter === "v" && clipboard?.projectId === historyRef.current.present.id) { event.preventDefault(); pasteAtPlayhead(); } else if (mod && letter === "z") { event.preventDefault(); updateHistory(event.shiftKey ? "redo" : "undo"); } else if (event.code === "Space") { if (target?.closest("button,a[href]")) return; event.preventDefault(); if (duration) { if (frame >= duration) { setFrame(0); revealTimelineFrame(0); } setPlaying(value => !value); } } else if (event.key === "Delete" && selection) command({ type: "delete", clipId: selection, ripple: false }); else if (event.key === "Escape") { setSelection(""); setTransformDraft(null); setDropPreview(null); } }; window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key); }, [selection, duration, frame, command, zoom, contentFrames, clipboard, copySelection, pasteAtPlayhead]);
  useEffect(() => { if (asset) { setTranscriptPage(0); setTranscriptSearch(""); setSourceIn(0); setSourceOut(Math.min(10, seconds(asset.durationFrames))); } }, [selectedAsset]);

  function beginMediaOperation() {
    if (!initialized.current || recoveryPending.current || switchingProject.current) { setError("Finish opening the project or resolve its recovery draft first."); return null; }
    const release = workspaceOperation.current.acquire();
    if (!release) setError("Finish the current operation before starting another.");
    return release;
  }
  async function importMedia(file: File) {
    const release = beginMediaOperation(); if (!release) return;
    setError(""); setBusy(`Preparing ${file.name}…`); const controller = new AbortController(); uploadAbort.current = controller;
    try { await saveWhileOwned(); if (dirtyRef.current) throw new Error("Save your draft before importing media."); setBusy(`Uploading ${file.name} · 0%`); const uploadId = await uploadMedia("", file, n => setBusy(`Uploading ${file.name} · ${n}%`), controller.signal); setBusy("Checking media…"); const value = await request<Project>(`${base}/assets`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ uploadId }), signal: controller.signal }); acceptServer(value); setSelectedAsset(value.assets.at(-1)?.id || ""); setLibraryTab("media"); setNotice("Media added. Choose its source range, then drag it onto the timeline."); }
    catch (reason) { setError(controller.signal.aborted ? "Upload cancelled. Reselect the same file to resume its completed chunks." : String(reason)); }
    finally { release(); uploadAbort.current = null; setBusy(""); }
  }
  function acceptServer(value: Project) {
    if (value.id !== historyRef.current.present.id) throw new Error("The media response belongs to another project. Your current draft is unchanged.");
    assertPreviewableProject(value);
    revision.current = value.revision;
    if (dirtyRef.current && historyRef.current.present.id === value.id) {
      const merged = { ...historyRef.current.present, assets: value.assets, revision: value.revision };
      const old = historyRef.current; const next = { ...old, present: merged, past: old.past.map(p => ({ ...p, assets: value.assets })), future: old.future.map(p => ({ ...p, assets: value.assets })) }; historyRef.current = next; setHistory(next); markDirty();
    } else { const old = historyRef.current; const next = { ...old, present: value, past: old.past.map(p => ({ ...p, assets: value.assets })), future: old.future.map(p => ({ ...p, assets: value.assets })) }; historyRef.current = next; setHistory(next); dirtyRef.current = false; setDirty(false); setSaved("All changes saved"); removeDraft(value.id); }
  }
  async function loadSample() { const release = beginMediaOperation(); if (!release) return; setBusy("Loading playable sample and captions…"); try { await saveWhileOwned(); if (dirtyRef.current) throw new Error("Save your draft before loading sample media."); const value = await request<Project>(`${base}/sample`, { method: "POST" }); acceptServer(value); setSelectedAsset(value.assets.at(-1)?.id || ""); setNotice("Sample loaded with matching captions. Pick two different ranges to build your edit."); } catch (reason) { setError(String(reason)); } finally { release(); setBusy(""); } }
  async function importCaptions(file: File) { if (!asset) return; const release = beginMediaOperation(); if (!release) return; setBusy("Reading captions…"); try { await saveWhileOwned(); if (dirtyRef.current) throw new Error("Save your draft first."); const value = await request<Project>(`${base}/assets/${asset.id}/captions?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file }); acceptServer(value); setNotice("Captions imported. Drop the Animated captions block onto a video clip."); } catch (reason) { setError(String(reason)); } finally { release(); setBusy(""); } }
  async function restoreImport(id: string) {
    const release = beginMediaOperation(); if (!release) throw new Error("Finish the current operation or recovery decision before restoring an import.");
    setBusy("Recovering interrupted import…");
    try {
      await saveWhileOwned(); if (dirtyRef.current) throw new Error("Save your current draft before restoring an import.");
      const value = await request<Project>(`${base}/recovery/${encodeURIComponent(id)}/restore`, { method: "POST" });
      acceptServer(value); setSelectedAsset(value.assets.at(-1)?.id || "");
      setNotice("Interrupted import recovered. The media is available in your asset library.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Import recovery failed."); throw reason; }
    finally { release(); setBusy(""); }
  }
  async function discardImport(id: string) {
    const release = beginMediaOperation(); if (!release) throw new Error("Finish the current operation or recovery decision before discarding an import.");
    setBusy("Discarding interrupted import…");
    try {
      await request(`${base}/recovery/${encodeURIComponent(id)}`, { method: "DELETE" });
      setNotice("Interrupted import discarded. Your saved assets and timeline are unchanged.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Import discard failed."); throw reason; }
    finally { release(); setBusy(""); }
  }
  const sourcePayload = (): Payload | null => { if (!asset) return null; const start = Math.max(0, Math.min(asset.durationFrames - 1, Math.round(sourceIn * 30))); const end = Math.max(start + 1, Math.min(asset.durationFrames, Math.round(sourceOut * 30))); return { type: "asset", assetId: asset.id, sourceInFrame: start, durationFrames: end - start }; };
  function insertSource() { const payload = sourcePayload(); if (payload?.type !== "asset") return; command({ type: "insert", assetId: payload.assetId, sourceInFrame: payload.sourceInFrame, durationFrames: payload.durationFrames }); }
  function applyBlock(blockId: string, clipId = selection) { if (!clipId) { setError("Select a timeline clip, then apply a block."); return; } command({ type: "apply-block", clipId, blockId }); }
  async function exportVideo() { const release = beginMediaOperation(); if (!release) return; setPlaying(false); setError(""); setBusy("Preparing export…"); try { await saveWhileOwned(true); if (dirtyRef.current) throw new Error("Save all edits before exporting."); const job = await request<RenderJob>(`${base}/exports`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision: revision.current }) }); setRender(job); } catch (reason) { setError(String(reason)); } finally { release(); setBusy(""); } }
  async function reloadConflictedProject() {
    if (recoveryPending.current || switchingProject.current) return;
    const release = workspaceOperation.current.acquire();
    if (!release) { setError("Finish the current operation before reloading the project."); return; }
    switchingProject.current = true; setSwitching(true); setPlaying(false); sourcePlayer.current?.pause();
    try {
      const snapshot = historyRef.current.present;
      downloadJSON(snapshot, "cutlist-recovery.json");
      await reloadSavedProject(snapshot.id, () => request<Project>(`/api/editor/projects/${snapshot.id}`), value => openProject(value, true));
    } catch (reason) { setError(`${reason instanceof Error ? reason.message : "Reload failed"}. Your unsaved draft is still open. Retry when the connection is available.`); }
    finally { release(); switchingProject.current = false; setSwitching(false); }
  }
  function recoverDraft() { if (!recovery) return; try { assertPreviewableProject(recovery.project); } catch (reason) { setError(`${reason instanceof Error ? reason.message : "The recovery draft is invalid."} Download the draft for inspection; the saved project is unchanged.`); return; } if (recovery.baseRevision !== revision.current) { setError("The server has a newer project revision. Download this recovered draft before reloading; it has not overwritten your saved project."); return; } const next = createHistory(recovery.project); historyRef.current = next; setHistory(next); recoveryPending.current = false; setRecovery(null); markDirty(); }
  function beginDrag(event: DragEvent, payload: Payload) {
    if (!initialized.current || recoveryPending.current || switchingProject.current || trimCancel.current) { event.preventDefault(); return; }
    cancelTimelineGesture(); nativeDragCancelled.current = false;
    const parsed = parseTimelinePayload(payload); if (!parsed) { event.preventDefault(); return; }
    activeDrag.current = { payload: parsed, projectId: project.id, tracks: project.tracks, assets: project.assets };
    if (parsed.type === "clip") setGestureClip(parsed.clipId);
    event.dataTransfer.setData(MIME, JSON.stringify(parsed)); event.dataTransfer.effectAllowed = parsed.type === "clip" ? "move" : "copy";
    setPlaying(false); sourcePlayer.current?.pause();
  }
  function showDropPreview(trackId: string, plan: TimelinePlan) {
    setDropPreview(previous => previous?.trackId === trackId && JSON.stringify(previous.plan) === JSON.stringify(plan) ? previous : { trackId, plan });
  }
  function refreshDropPreview(): TimelinePlan | null {
    const target = dragTarget.current, active = activeDrag.current, current = historyRef.current.present;
    if (!target || nativeDragCancelled.current || recoveryPending.current || switchingProject.current) return null;
    if (active && (active.projectId !== current.id || active.tracks !== current.tracks || active.assets !== current.assets)) { cancelTimelineGesture(); return null; }
    const pointer = Math.round((target.clientX - target.lane.getBoundingClientRect().left) / zoom * 30);
    const hit = document.elementFromPoint(target.clientX, target.clientY)?.closest<HTMLElement>("[data-clip-id]");
    const targetClipId = hit?.closest(".edit-track-lane") === target.lane ? hit.dataset.clipId : undefined;
    const key = JSON.stringify([active?.payload, target.trackId, pointer, target.shiftKey, frame, targetClipId, zoom]);
    if (lastDropPlan.current?.tracks === current.tracks && lastDropPlan.current.assets === current.assets && lastDropPlan.current.key === key) return lastDropPlan.current.plan;
    const plan = active ? planTimelineDrop(current, active.payload, target.trackId, pointer, { snap: !target.shiftKey, snapThresholdFrames: 8 / zoom * 30, playheadFrame: frame, targetClipId }) : { valid: false as const, reason: "Release to validate this Cutlist item." };
    showDropPreview(target.trackId, plan);
    lastDropPlan.current = { tracks: current.tracks, assets: current.assets, key, plan }; return plan;
  }
  function dragOverLane(event: DragEvent, track: Track) {
    if (!event.dataTransfer.types.includes(MIME) || nativeDragCancelled.current) return;
    event.preventDefault(); event.stopPropagation();
    const lane = (event.currentTarget as HTMLElement).closest<HTMLElement>(".edit-track-lane"); if (!lane) return;
    dragTarget.current = { lane, trackId: track.id, clientX: event.clientX, clientY: event.clientY, shiftKey: event.shiftKey };
    const plan = refreshDropPreview();
    const active = activeDrag.current;
    event.dataTransfer.dropEffect = plan && !plan.valid ? "none" : active?.payload.type === "clip" ? "move" : "copy";
    scrollDuringGesture(event.clientX, event.clientY, refreshDropPreview);
  }
  function leaveLane(event: DragEvent) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    stopAutoScroll(); dragTarget.current = null; lastDropPlan.current = null; setDropPreview(null);
  }
  function finishDrag(event: DragEvent): Payload | null {
    if (!event.dataTransfer.types.includes(MIME)) return null;
    event.preventDefault(); event.stopPropagation();
    const payload = readDrag(event), cancelled = nativeDragCancelled.current;
    const current = historyRef.current.present, active = activeDrag.current;
    const stale = active && (active.projectId !== current.id || active.tracks !== current.tracks || active.assets !== current.assets);
    cancelTimelineGesture();
    if (!cancelled) nativeDragCancelled.current = false;
    if (cancelled || stale) return null;
    if (!payload) setError("This dragged item is invalid. Drag a source range, timeline clip, or supported edit block.");
    return payload;
  }
  function dropAt(event: DragEvent, track: Track, clipId?: string) {
    const lane = (event.currentTarget as HTMLElement).closest<HTMLElement>(".edit-track-lane"), payload = finishDrag(event);
    if (!payload || !lane) return;
    const plan = planTimelineDrop(historyRef.current.present, payload, track.id, (event.clientX - lane.getBoundingClientRect().left) / zoom * 30, { snap: !event.shiftKey, snapThresholdFrames: 8 / zoom * 30, playheadFrame: frame, targetClipId: clipId });
    if (plan.valid) command(plan.command); else setError(plan.reason);
  }
  function dropEmpty(event: DragEvent) {
    const payload = finishDrag(event); if (!payload) return;
    if (payload.type === "asset") command({ type: "insert", assetId: payload.assetId, sourceInFrame: payload.sourceInFrame, durationFrames: payload.durationFrames });
    else setError("Drop a source range here to create its first compatible track.");
  }
  function dropCanvas(event: DragEvent) {
    const payload = finishDrag(event); if (!payload) return;
    if (payload.type === "block") applyBlock(payload.blockId);
    else if (payload.type === "asset") command({ type: "insert", assetId: payload.assetId, sourceInFrame: payload.sourceInFrame, durationFrames: payload.durationFrames });
  }
  function trimPointer(event: ReactPointerEvent<HTMLButtonElement>, clip: Clip, edge: "start" | "end") {
    if (event.button !== 0 || recoveryPending.current || switchingProject.current || !initialized.current) return;
    event.preventDefault(); event.stopPropagation(); cancelTimelineGesture(); setSelection(clip.id); setGestureClip(clip.id); setPlaying(false);
    const snapshot = historyRef.current.present, pointerId = event.pointerId, originX = event.clientX, scrollStart = timelineScroll.current?.scrollLeft || 0;
    const boundary = edge === "start" ? clip.startFrame : clip.startFrame + clip.durationFrames;
    const handle = event.currentTarget; let latest: TimelinePlan | null = null, lastX = event.clientX, lastShift = event.shiftKey, finished = false, lastProposal = "";
    const preview = () => {
      if (finished || historyRef.current.present.id !== snapshot.id || historyRef.current.present.tracks !== snapshot.tracks || historyRef.current.present.assets !== snapshot.assets) { cancelTimelineGesture(); return; }
      const proposed = boundary + Math.round((lastX - originX + (timelineScroll.current?.scrollLeft || 0) - scrollStart) / zoom * 30), key = `${proposed}:${lastShift}`;
      if (key === lastProposal) return; lastProposal = key;
      // A press/release or returning to the origin never edits a nearby snap target.
      if (proposed === boundary) { latest = null; setTrimPreview(null); return; }
      latest = planTimelineTrim(snapshot, clip.id, edge, proposed, { snap: !lastShift, snapThresholdFrames: 8 / zoom * 30, playheadFrame: frame });
      setTrimPreview(previous => previous?.clipId === clip.id && JSON.stringify(previous.plan) === JSON.stringify(latest) ? previous : { clipId: clip.id, plan: latest! });
    };
    const move = (e: PointerEvent) => { if (e.pointerId !== pointerId) return; lastX = e.clientX; lastShift = e.shiftKey; preview(); scrollDuringGesture(e.clientX, e.clientY, preview); };
    const cleanup = () => {
      if (finished) return; finished = true;
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", finish); window.removeEventListener("pointercancel", cancel);
      handle.removeEventListener("lostpointercapture", cancel); trimCancel.current = null;
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
    };
    const finish = (e: PointerEvent) => {
      if (e.pointerId !== pointerId || finished) return;
      lastX = e.clientX; lastShift = e.shiftKey; preview();
      const plan = latest, current = historyRef.current.present, validSnapshot = current.id === snapshot.id && current.tracks === snapshot.tracks && current.assets === snapshot.assets;
      cleanup(); stopAutoScroll(); setTrimPreview(null); setGestureClip("");
      if (validSnapshot && plan?.valid) command(plan.command);
    };
    const cancel = () => cancelTimelineGesture();
    trimCancel.current = cleanup;
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", finish); window.addEventListener("pointercancel", cancel);
    handle.addEventListener("lostpointercapture", cancel); try { handle.setPointerCapture(pointerId); } catch { /* Window listeners still track a pointer if capture is unavailable. */ }
    preview();
  }
  function trimKey(event: React.KeyboardEvent<HTMLButtonElement>, clip: Clip, edge: "start" | "end") {
    if (event.key === " " || event.key === "Enter") { event.preventDefault(); event.stopPropagation(); return; }
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const boundary = (edge === "start" ? clip.startFrame : clip.startFrame + clip.durationFrames) + (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 30 : 1);
    const plan = planTimelineTrim(historyRef.current.present, clip.id, edge, boundary, { snap: false });
    if (plan.valid) command(plan.command); else setError(plan.reason);
  }
  function canvasPointer(event: ReactPointerEvent, clip: Clip, resize = false) {
    if (project.tracks.some(t => t.locked && t.clips.some(c => c.id === clip.id)) || !canvas.current || event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); cancelTimelineGesture(); setSelection(clip.id); setPlaying(false);
    const snapshot = historyRef.current.present, pointerId = event.pointerId;
    const rect = canvas.current.getBoundingClientRect(), origin = { ...clip.transform }, x = event.clientX, y = event.clientY; let next = origin, finished = false;
    const move = (e: PointerEvent) => { if (e.pointerId !== pointerId) return; next = resize ? { ...origin, scale: Math.max(.1, Math.min(4, origin.scale + (e.clientX - x) / rect.width * 2)) } : { ...origin, x: Math.max(0, Math.min(1, origin.x + (e.clientX - x) / rect.width)), y: Math.max(0, Math.min(1, origin.y + (e.clientY - y) / rect.height)) }; if (Math.abs(next.x - .5) < .015) next.x = .5; if (Math.abs(next.y - .5) < .015) next.y = .5; setTransformDraft({ id: clip.id, ...next }); };
    const cleanup = () => { if (finished) return; finished = true; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", finish); window.removeEventListener("pointercancel", cancel); canvasCancel.current = null; };
    const finish = (e: PointerEvent) => { if (e.pointerId !== pointerId || finished) return; cleanup(); setTransformDraft(null); const current = historyRef.current.present; if (current.id === snapshot.id && current.tracks === snapshot.tracks && current.assets === snapshot.assets && JSON.stringify(next) !== JSON.stringify(origin)) command({ type: "set-transform", clipId: clip.id, transform: next }); };
    const cancel = () => cancelTimelineGesture(); canvasCancel.current = cleanup;
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", finish); window.addEventListener("pointercancel", cancel);
  }
  return <div className="edit-app">
    <div role="status" aria-live="polite" aria-atomic="true" aria-label="Title export guidance" style={visuallyHidden}>{titleWarningMessage}</div>
    <header className="edit-topbar">
      <a className="edit-brand" href="/" aria-label="Cutlist clip discovery">Cutlist<span>EDITOR</span></a>
      <input className="edit-project-name" aria-label="Project name" value={project.name} disabled={!loaded || switching || !!recovery} onChange={event => command({ type: "set-project", patch: { name: event.target.value } })} />
      <span className="edit-save-state" role="status">{saved}</span>
      <div className="edit-top-actions"><button onClick={() => void save(true)} disabled={!loaded || !dirty || !!busy || switching || !!recovery}>Save</button><button onClick={() => downloadJSON(project, `${project.name || "project"}.cutlist.json`)} disabled={!loaded}>Project JSON</button><ThemeToggle /><button className="edit-primary" onClick={() => void exportVideo()} disabled={!loaded || !duration || !!busy || !!(render && ["queued", "running", "processing"].includes(render.status))}>Export video ↗</button></div>
    </header>
    <nav inert={!loaded || switching || !!recovery} className="edit-toolbar" aria-label="Editor tools">
      <button aria-expanded={leftOpen} onClick={() => setLeftOpen(!leftOpen)}>☰ Library</button><button aria-expanded={rightOpen} onClick={() => setRightOpen(!rightOpen)}>Properties ☷</button>
      <span className="edit-separator"/><button aria-label="Undo" disabled={!history.past.length} onClick={() => updateHistory("undo")}>↶ Undo</button><button aria-label="Redo" disabled={!history.future.length} onClick={() => updateHistory("redo")}>↷ Redo</button>
      <span className="edit-separator"/><button aria-label="Copy selected clip" aria-keyshortcuts="Control+C Meta+C" title="Copy selected clip (Ctrl/Cmd+C)" disabled={!selectedClip} onClick={copySelection}>Copy</button><button aria-label="Paste clip at playhead" aria-keyshortcuts="Control+V Meta+V" title="Paste at playhead (Ctrl/Cmd+V)" disabled={!clipboard || clipboard.projectId !== project.id} onClick={pasteAtPlayhead}>Paste</button>
      <span className="edit-toolbar-hint">Drag footage into the timeline. Every edit stays reversible.</span><a href="/">Find clips</a>
    </nav>
    {loaded && titlesNeedingAttention.length > 0 && <div className="edit-message edit-recovery" data-testid="project-title-export-guidance"><span>{titlesNeedingAttention.length} {titlesNeedingAttention.length === 1 ? "title needs" : "titles need"} attention before export. You can still edit and save.</span><button disabled={switching || !!recovery} onClick={() => { cancelTimelineGesture(); setSelection(titlesNeedingAttention[0].id); setRightOpen(true); seekTimeline(titlesNeedingAttention[0].startFrame); }}>Review first title</button></div>}
    {error && <div className="edit-message edit-error" role="alert">{error}<button aria-label="Dismiss error" onClick={() => setError("")}>×</button>{lockedConflict.current && <button onClick={() => void reloadConflictedProject()} disabled={switching}>Download draft & reload saved project</button>}</div>}
    {notice && <div className="edit-message" role="status">{notice}<button aria-label="Dismiss message" onClick={() => setNotice("")}>×</button></div>}
    {recovery && <div className="edit-message edit-recovery" role="alert">A browser draft is available for this project.<button onClick={recoverDraft}>Recover draft</button><button onClick={() => downloadJSON(recovery.project, "cutlist-recovered-project.json")}>Download draft</button><button onClick={() => { removeDraft(project.id); recoveryPending.current = false; setRecovery(null); }}>Keep saved version</button></div>}
    {busy && <div className="edit-message" role="status"><span className="edit-spinner"/>{busy}{uploadAbort.current && <button onClick={() => uploadAbort.current?.abort()}>Cancel upload</button>}</div>}
    {render && <div className={`edit-message ${render.status === "error" || render.status === "failed" ? "edit-error" : ""}`} role="status"><strong>Export {render.status}</strong><progress max="100" value={render.progress || 0}/><span>{render.message || render.error}</span>{["queued", "running", "processing"].includes(render.status) && <button onClick={async () => { try { setRender(await request<RenderJob>(`${base}/exports/${render.id}/cancel`, { method: "POST" })); } catch (reason) { setError(String(reason)); } }}>Cancel export</button>}{["complete", "completed"].includes(render.status) && <a className="edit-download" download href={`${base}/exports/${render.id}/download`}>Download MP4</a>}<button onClick={() => setRender(null)} aria-label="Hide export status">×</button></div>}
    <div className="edit-workbench" inert={!loaded || switching || !!recovery}>
      {leftOpen && <aside className="edit-library edit-panel" aria-label="Asset and block library">
        <div className="edit-panel-tabs" role="tablist" aria-label="Library"><button role="tab" aria-selected={libraryTab === "media"} onClick={() => setLibraryTab("media")}>Media</button><button role="tab" aria-selected={libraryTab === "blocks"} onClick={() => setLibraryTab("blocks")}>Blocks</button><button role="tab" aria-selected={libraryTab === "projects"} onClick={() => { setLibraryTab("projects"); void refreshProjects(); }}>Projects</button></div>
        {libraryTab === "media" && <>
          <div className="edit-import-zone" onDragOver={event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }} onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) void importMedia(file); }}><strong>Your source material</strong><p>Drop video, audio, or an image here.</p><button className="edit-primary" onClick={() => fileInput.current?.click()} disabled={!loaded || !!busy}>Import media</button><button onClick={() => void loadSample()} disabled={!loaded || !!busy}>Load sample</button><input type="file" ref={fileInput} aria-label="Import media file" hidden accept="video/*,audio/*,image/*" onChange={event => { const file = event.target.files?.[0]; if (file) void importMedia(file); event.target.value = ""; }}/></div>
          {loaded && <ImportRecovery key={project.id} projectId={project.id} disabled={!!busy || switching || !!recovery} onRestore={restoreImport} onDiscard={discardImport} refreshKey={project.revision}/>}
          <div className="edit-assets">{project.assets.map(item => <button className={`edit-asset ${selectedAsset === item.id ? "is-selected" : ""}`} key={item.id} onClick={() => setSelectedAsset(item.id)} draggable onDragStart={event => beginDrag(event, { type: "asset", assetId: item.id, sourceInFrame: 0, durationFrames: Math.min(item.durationFrames, 300) })}><span className="edit-asset-icon">{item.kind === "audio" ? "♫" : item.kind === "image" ? "▧" : "▶"}</span><span><strong>{item.name}</strong><small>{item.kind} · {clock(item.durationFrames)}{item.captions?.length ? ` · ${item.captions.length} caption cues` : ""}</small></span></button>)}</div>
          {asset && <section className="edit-source" aria-label="Source range"><h2>Source range</h2>{asset.kind === "video" && <video ref={bindSourcePlayer} onPlay={() => setPlaying(false)} key={asset.id} src={asset.url} controls preload="metadata" aria-label="Source preview"/>}{asset.kind === "audio" && <audio ref={bindSourcePlayer} onPlay={() => setPlaying(false)} key={asset.id} src={asset.url} controls preload="metadata"/>}{asset.kind === "image" && <img src={asset.url} alt={asset.name}/>}<div className="edit-fields"><label>In (seconds)<input aria-label="Source in seconds" type="number" min="0" max={Math.max(0, seconds(asset.durationFrames) - 1 / 30)} step="0.1" value={sourceIn} onChange={event => setSourceIn(Math.max(0, Math.min(sourceOut - 1 / 30, Number(event.target.value))))}/></label><label>Out (seconds)<input aria-label="Source out seconds" type="number" min={sourceIn + 1 / 30} max={seconds(asset.durationFrames)} step="0.1" value={sourceOut} onChange={event => setSourceOut(Math.max(sourceIn + 1 / 30, Math.min(seconds(asset.durationFrames), Number(event.target.value))))}/></label></div><button className="edit-range-drag" draggable onDragStart={event => { const payload = sourcePayload(); if (payload) beginDrag(event, payload); }} onClick={insertSource} disabled={!!busy}>⠿ Drag selected range · {clock(Math.round((sourceOut - sourceIn) * 30))}<small>or click to append</small></button><button onClick={() => captionInput.current?.click()} disabled={asset.kind !== "video" || !!busy}>Add SRT / WebVTT captions</button><input type="file" ref={captionInput} hidden aria-label="Caption file" accept=".srt,.vtt" onChange={event => { const file = event.target.files?.[0]; if (file) void importCaptions(file); event.target.value = ""; }}/>{asset.captions?.length > 0 && <details className="edit-transcript"><summary>Transcript · drag a passage</summary><label>Search transcript<input aria-label="Search source transcript" value={transcriptSearch} onChange={event => { setTranscriptSearch(event.target.value); setTranscriptPage(0); }}/></label><p>{transcriptMatches.length} matching cues · {transcriptMatches.length ? transcriptPage * 50 + 1 : 0}–{Math.min(transcriptMatches.length, (transcriptPage + 1) * 50)}</p>{transcriptMatches.slice(transcriptPage * 50, (transcriptPage + 1) * 50).map((cue, index) => <button key={index} draggable onDragStart={event => beginDrag(event, { type: "asset", assetId: asset.id, sourceInFrame: cue.startFrame, durationFrames: cue.endFrame - cue.startFrame })} onClick={() => { setSourceIn(seconds(cue.startFrame)); setSourceOut(seconds(cue.endFrame)); }}><small>{clock(cue.startFrame)}</small>{cue.text}</button>)}<div className="edit-action-grid"><button disabled={transcriptPage === 0} onClick={() => setTranscriptPage(n => n - 1)}>Previous cues</button><button disabled={(transcriptPage + 1) * 50 >= transcriptMatches.length} onClick={() => setTranscriptPage(n => n + 1)}>Next cues</button></div></details>}</section>}
        </>}
        {libraryTab === "blocks" && <div className="edit-blocks"><h2>Smart Edit Blocks</h2><p>Drop a block onto a compatible timeline clip. Select a clip to use the Apply button.</p>{BLOCK_REGISTRY.map(block => <div className="edit-block" key={block.id} draggable onDragStart={event => beginDrag(event, { type: "block", blockId: block.id })}><span className={`edit-block-preview ${block.category}`} aria-hidden="true">{block.id === "grayscale" ? <span className="edit-gray-swatch"><i/><i/><i/></span> : block.id === "visual-fade" ? <span className="edit-fade-swatch"><i/><i/><i/><i/><i/></span> : block.id === "caption-pop" ? "Say it clearly" : block.id === "punch-in" ? "↗ 115%" : "◀ ▂▃▅▇ ▶"}</span><strong>{block.name}</strong><p>{block.description}</p><button onClick={() => applyBlock(block.id)} disabled={!selectedClip || selectedLocked || (block.category === "visual" && selectedTrack?.kind !== "video")}>Apply to selected clip</button></div>)}<button onClick={() => { const id = newId("text"); command({ type: "insert-text", id, text: "Your title", startFrame: frame, durationFrames: 150 }); setSelection(id); }}>＋ Add editable text</button></div>}
        {libraryTab === "projects" && <div className="edit-project-list"><h2>Your projects</h2><button className="edit-primary" onClick={() => void createNew()} disabled={!loaded || !!busy || switching || !!recovery}>＋ New project</button><p>Saved on this Cutlist server, in your private browser workspace. Original media stays linked to these projects.</p>{projects.map(item => <button disabled={!!busy} key={item.id} className={item.id === project.id ? "is-selected" : ""} onClick={() => void selectProject(item.id)}><strong>{item.name}</strong><small>{item.assetCount} assets · revision {item.revision}</small></button>)}</div>}
      </aside>}
      <section className="edit-stage" aria-label="Video preview workspace">
        <div className="edit-stage-top"><span>Canvas</span><select aria-label="Canvas aspect ratio" value={`${project.width}:${project.height}`} onChange={event => { const [width, height] = event.target.value.split(":").map(Number); command({ type: "set-project", patch: { width, height } }); }}><option value="1280:720">16:9 · HD 720p</option><option value="1920:1080">16:9 · Landscape</option><option value="1080:1920">9:16 · Vertical</option><option value="1080:1080">1:1 · Square</option><option value="1080:1350">4:5 · Portrait</option></select><button onClick={() => canvas.current?.requestFullscreen()}>Full screen</button></div>
        <div className="edit-canvas-area" ref={canvasArea}><div className="edit-canvas" data-testid="editor-canvas" ref={canvas} style={{ aspectRatio: `${project.width}/${project.height}`, width: canvasWidth, height: canvasWidth * project.height / project.width, background: project.background, "--canvas-font-scale": canvasWidth / project.width, "--canvas-ratio": project.width / project.height } as CSSProperties} onDragOver={event => { if (event.dataTransfer.types.includes(MIME) && !nativeDragCancelled.current) event.preventDefault(); }} onDrop={dropCanvas}>
          {!duration && <div className="edit-canvas-empty"><span>＋</span><strong>Make room for your story.</strong><p>Import footage or load the sample.<br/>Drag a source range onto the timeline to begin.</p></div>}
          {canvasItems.map(({ track, clip, asset: media }) => { const transform = transformDraft?.id === clip.id ? transformDraft : clip.transform; const punch = clip.blocks.find(b => b.blockId === "punch-in"); const punchScale = Number(punch?.parameters.scale ?? 1); const activeFrame = displayFrame - clip.startFrame; const cueFrame = clip.sourceInFrame + activeFrame; const captionBlock = clip.blocks.find(b => b.blockId === "caption-pop"); const cue = captionBlock && media && captionAtFrame(media.captions, cueFrame); const selected = selection === clip.id; const style: CSSProperties = { left: `${transform.x * 100}%`, top: `${transform.y * 100}%`, transform: `translate(-50%, -50%) scale(${transform.scale * punchScale})` }; return <div className="edit-canvas-item" key={clip.id} data-preview-clip-id={clip.id} data-source-frame={media ? cueFrame : undefined}>
            {media?.kind === "audio" ? <SyncedMedia asset={media} clip={clip} frame={displayFrame} muted={track.muted || track.hidden} onError={playbackError} register={registerMedia}/> : !track.hidden && <div className={`edit-visual-layer ${selected ? "is-selected" : ""} ${clip.text !== undefined ? "edit-text-layer" : ""}`} style={style} role="button" tabIndex={0} aria-label={`Canvas ${clip.text || media?.name || "element"}`} onPointerDown={event => canvasPointer(event, clip)} onFocus={() => setSelection(clip.id)} onKeyDown={event => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) { event.preventDefault(); command({ type: "set-transform", clipId: clip.id, transform: { x: Math.max(0, Math.min(1, clip.transform.x + (event.key === "ArrowLeft" ? -.01 : event.key === "ArrowRight" ? .01 : 0))), y: Math.max(0, Math.min(1, clip.transform.y + (event.key === "ArrowUp" ? -.01 : event.key === "ArrowDown" ? .01 : 0))) } }); } }}>
              {media && <SyncedMedia asset={media} clip={clip} frame={displayFrame} muted={track.muted} onError={playbackError} register={registerMedia} />}{clip.text !== undefined && <span style={{ fontSize: (clip.textSize ?? 40) * canvasWidth / project.width, color: clip.textColor || "#FFFFFF" }}>{clip.text}</span>}{selected && <button className="edit-resize-handle" aria-label="Resize selected canvas element" onPointerDown={event => canvasPointer(event, clip, true)}/>}
            </div>}
            {cue && !track.hidden && <div className="edit-caption-preview" data-caption-start-frame={cue.startFrame} data-caption-end-frame={cue.endFrame} style={{ left: `${Number(captionBlock?.parameters.x ?? .5) * 100}%`, top: `${Number(captionBlock?.parameters.y ?? .86) * 100}%`, color: String(captionBlock?.parameters.color || "#FFFFFF"), fontSize: Number(captionBlock?.parameters.size || 40) * canvasWidth / project.width, transform: `translate(-50%, -50%) scale(${1 + .06 * Math.min(1, Math.max(0, (cueFrame - Math.max(cue.startFrame, clip.sourceInFrame)) / 3.6))})` }}>{cue.text}</div>}
          </div>; })}
          {transformDraft && <><div className="edit-guide edit-guide-x"/><div className="edit-guide edit-guide-y"/></>}
        </div></div>
        <div className="edit-transport"><button aria-label="Go to start" onClick={() => seekTimeline(0)}>▏◀</button><button className="edit-play" aria-label={playing ? "Pause timeline" : "Play timeline"} disabled={!duration} onClick={() => { if (frame >= duration) { setFrame(0); revealTimelineFrame(0); } setPlaying(!playing); }}>{playing ? "Ⅱ" : "▶"}</button><button aria-label="Go to end" disabled={!duration} onClick={() => seekTimeline(duration)}>▶▕</button><output aria-label="Timeline time">{clock(frame)} <span>/ {clock(duration)}</span></output><input type="range" aria-label="Preview seek" min="0" max={Math.max(1, duration)} value={frame} step="1" onChange={event => seekTimeline(Number(event.target.value))}/>{buffering && <span role="status">{playing ? "Buffering playback…" : "Loading preview…"}</span>}</div>
      </section>
      {rightOpen && <aside className="edit-properties edit-panel" aria-label="Contextual properties"><h2>{selectedClip ? "Clip properties" : "Project properties"}</h2>{selectedClip && selectedTrack ? <>
        <p className="edit-property-subtitle">{selectedClipAsset?.name || "Text element"} · {selectedTrack.name}{selectedLocked ? " · Track locked" : ""}</p>
        <fieldset disabled={selectedLocked}><legend>Timing</legend><div className="edit-fields"><label>Timeline start (s)<input aria-label="Clip timeline start seconds" type="number" min="0" step=".1" value={seconds(selectedClip.startFrame)} onChange={event => command({ type: "move", clipId: selection, startFrame: Math.round(Number(event.target.value) * 30) })}/></label><label>Duration (s)<input aria-label="Clip duration seconds" type="number" min=".034" step=".1" value={seconds(selectedClip.durationFrames)} onChange={event => command({ type: "trim", clipId: selection, sourceInFrame: selectedClip.sourceInFrame, durationFrames: Math.round(Number(event.target.value) * 30) })}/></label>{selectedClipAsset && <label>Source in (s)<input aria-label="Clip source in seconds" type="number" min="0" step=".1" value={seconds(selectedClip.sourceInFrame)} onChange={event => command({ type: "trim", clipId: selection, sourceInFrame: Math.round(Number(event.target.value) * 30), durationFrames: selectedClip.durationFrames })}/></label>}</div><div className="edit-action-grid"><button onClick={() => command({ type: "split", clipId: selection, atFrame: frame })} disabled={frame <= selectedClip.startFrame || frame >= selectedClip.startFrame + selectedClip.durationFrames}>Split at playhead</button><button onClick={() => command({ type: "duplicate", clipId: selection })}>Duplicate</button><button onClick={() => { command({ type: "delete", clipId: selection, ripple: true }); setSelection(""); }}>Ripple delete</button><button onClick={() => { command({ type: "delete", clipId: selection }); setSelection(""); }}>Delete</button><button disabled={selectedTrack.clips.findIndex(c => c.id === selection) === 0} onClick={() => command({ type: "reorder", trackId: selectedTrack.id, clipId: selection, toIndex: selectedTrack.clips.findIndex(c => c.id === selection) - 1 })}>Move earlier</button><button disabled={selectedTrack.clips.findIndex(c => c.id === selection) === selectedTrack.clips.length - 1} onClick={() => command({ type: "reorder", trackId: selectedTrack.id, clipId: selection, toIndex: selectedTrack.clips.findIndex(c => c.id === selection) + 1 })}>Move later</button></div></fieldset>
        <fieldset disabled={selectedLocked}><legend>Position & scale</legend><div className="edit-fields"><label>X (%)<input aria-label="Element horizontal position" type="number" min="0" max="100" value={Math.round(selectedClip.transform.x * 100)} onChange={event => command({ type: "set-transform", clipId: selection, transform: { x: Number(event.target.value) / 100 } })}/></label><label>Y (%)<input aria-label="Element vertical position" type="number" min="0" max="100" value={Math.round(selectedClip.transform.y * 100)} onChange={event => command({ type: "set-transform", clipId: selection, transform: { y: Number(event.target.value) / 100 } })}/></label><label>Scale (%)<input aria-label="Element scale percent" type="number" min="10" max="400" value={Math.round(selectedClip.transform.scale * 100)} onChange={event => command({ type: "set-transform", clipId: selection, transform: { scale: Number(event.target.value) / 100 } })}/></label></div><button onClick={() => command({ type: "set-transform", clipId: selection, transform: { x: .5, y: .5, scale: 1 } })}>Reset transform</button></fieldset>
        {selectedClip.text !== undefined && <fieldset disabled={selectedLocked}><legend>Text</legend><label>Title text<textarea aria-label="Text content" value={selectedClip.text} onChange={event => command({ type: "set-clip", clipId: selection, patch: { text: event.target.value } })}/></label><div className="edit-fields"><label>Size (px)<input type="number" min="12" max="200" value={selectedClip.textSize ?? 40} onChange={event => command({ type: "set-clip", clipId: selection, patch: { textSize: Number(event.target.value) } })}/></label><label>Color<input type="color" value={selectedClip.textColor || "#FFFFFF"} onChange={event => command({ type: "set-clip", clipId: selection, patch: { textColor: event.target.value } })}/></label></div></fieldset>}
        {selectedTitleWarning && <p className="edit-help-text" data-testid="title-export-guidance">{titleWarningMessage}</p>}
        {selectedClipAsset?.hasAudio && <fieldset disabled={selectedLocked}><legend>Audio</legend><label>Volume · {Math.round(selectedClip.volume * 100)}%<input aria-label="Clip volume" type="range" min="0" max="1" step=".01" value={selectedClip.volume} onChange={event => command({ type: "set-clip", clipId: selection, patch: { volume: Number(event.target.value) } })}/></label></fieldset>}
        <fieldset disabled={selectedLocked}><legend>Applied blocks</legend>{selectedClip.blocks.length ? selectedClip.blocks.map(block => <div key={block.id}><div className="edit-applied-block"><span>{getBlock(block.blockId)?.name || block.blockId}</span><button aria-label={`Remove ${block.blockId}`} onClick={() => command({ type: "remove-block", clipId: selection, blockId: block.blockId })}>×</button></div>{block.blockId === "visual-fade" && <FadeFramesInput value={Number(block.parameters.frames ?? 9)} onCommit={frames => command({ type: "apply-block", clipId: selection, blockId: "visual-fade", parameters: { frames } })}/>}</div>) : <p>Choose Blocks in the library, then drop an effect onto this clip.</p>}</fieldset>
      </> : <><p>The same project graph drives the canvas, timeline, and final render.</p><label>Background<input aria-label="Canvas background" type="color" value={project.background} onChange={event => command({ type: "set-project", patch: { background: event.target.value } })}/></label><dl><dt>Frame rate</dt><dd>30 fps</dd><dt>Canvas</dt><dd>{project.width} × {project.height}</dd><dt>Duration</dt><dd>{clock(duration)}</dd></dl><button onClick={() => { const id = newId("text"); command({ type: "insert-text", id, text: "Your title", startFrame: frame, durationFrames: 150 }); setSelection(id); }}>＋ Add text layer</button><p className="edit-help-text">Click an element on the canvas to move it. Drag its corner to resize. Arrow keys nudge a selected element.</p></>}</aside>}
    </div>
    <section inert={!loaded || switching || !!recovery} className="edit-timeline" aria-label="Multitrack timeline">
      <div className="edit-timeline-toolbar"><strong>Timeline</strong><button aria-label="Add video track" onClick={() => command({ type: "add-track", track: { id: newId("track"), name: "Video layer", kind: "video", locked: false, hidden: false, muted: false, clips: [] } })}>＋ Video track</button><span>{clipCount} clips · {clock(duration)}</span><button aria-label="Show playhead" disabled={!duration} onClick={() => revealTimelineFrame(frame)}>Show playhead</button><label>Zoom<input aria-label="Timeline zoom" type="range" min="8" max="120" value={zoom} onChange={event => changeTimelineZoom(Number(event.target.value))}/></label><span>Space: play/pause · Ctrl/⌘ Z: undo</span></div>
      <div className="edit-timeline-scroll" ref={timelineScroll} data-visible-start-frame={viewport.visibleStartFrame} data-visible-end-frame={viewport.visibleEndFrame}>
        {!clipCount && <div className="edit-empty-timeline" data-testid="timeline-empty-drop" onDragOver={event => { if (event.dataTransfer.types.includes(MIME) && !nativeDragCancelled.current) event.preventDefault(); }} onDrop={dropEmpty}><strong>⠿ Drop your first source range here</strong><span>A compatible track is created automatically.</span></div>}
        <div className="edit-ruler"><span className="edit-track-label">TRACKS · 30 FPS</span><div className="edit-ruler-content" style={{ width: pxWidth }} onClick={event => seekTimeline((event.clientX - event.currentTarget.getBoundingClientRect().left) / zoom * 30, false)}>{ticks.map(tick => <span key={tick.frame} data-ruler-frame={tick.frame} style={{ left: tick.left }}>{tick.label}</span>)}<i className="edit-playhead" style={{ left: frame / 30 * zoom }}/></div></div>
        {project.tracks.map(track => {
          const drop = dropPreview?.trackId === track.id ? dropPreview.plan : null;
          return <div className={`edit-track ${track.locked ? "is-locked" : ""}`} key={track.id}>
            <div className="edit-track-label"><strong>{track.name}</strong><div><button title={track.locked ? "Unlock track" : "Lock track"} aria-label={`${track.locked ? "Unlock" : "Lock"} ${track.name}`} aria-pressed={track.locked} onClick={() => command({ type: "set-track", trackId: track.id, patch: { locked: !track.locked } })}>{track.locked ? "🔒" : "◇"}</button><button aria-label={`${track.hidden ? "Show" : "Hide"} ${track.name}`} aria-pressed={track.hidden} onClick={() => command({ type: "set-track", trackId: track.id, patch: { hidden: !track.hidden } })}>{track.hidden ? "◌" : "◉"}</button><button aria-label={`${track.muted ? "Unmute" : "Mute"} ${track.name}`} aria-pressed={track.muted} onClick={() => command({ type: "set-track", trackId: track.id, patch: { muted: !track.muted } })}>{track.muted ? "♩×" : "♩"}</button></div></div>
            <div className={`edit-track-lane ${drop ? drop.valid ? "is-drop-active" : "is-drop-invalid" : ""}`} data-track-id={track.id} data-drop-valid={drop ? String(drop.valid) : undefined} style={{ width: pxWidth }} onDragOver={event => dragOverLane(event, track)} onDragLeave={leaveLane} onDrop={event => dropAt(event, track)} onClick={event => { if (event.target === event.currentTarget) { setSelection(""); setPlaying(false); setFrame(Math.min(duration, Math.max(0, Math.round((event.clientX - event.currentTarget.getBoundingClientRect().left) / zoom * 30)))); } }}>
              {!track.clips.length && <span className="edit-track-empty">Drop {track.kind === "audio" ? "music or audio" : track.kind === "text" ? "text" : "footage"} here</span>}
              {visibleClips.get(track.id)!.map(clip => {
                const media = project.assets.find(a => a.id === clip.assetId), trimming = trimPreview?.clipId === clip.id ? trimPreview.plan : null;
                const display = trimming?.valid ? { ...clip, startFrame: trimming.startFrame, durationFrames: trimming.durationFrames, sourceInFrame: trimming.command.type === "trim" ? trimming.command.sourceInFrame : clip.sourceInFrame } : clip;
                const label = media?.name || clip.text || "Text";
                return <div role="group" tabIndex={0} aria-label={`Timeline clip ${label} at ${clock(clip.startFrame)}`} data-clip-id={clip.id} onFocus={() => setFocusedClip(clip.id)} onBlur={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setFocusedClip(current => current === clip.id ? "" : current); }} className={`edit-timeline-clip ${track.kind} ${selection === clip.id ? "is-selected" : ""} ${trimming ? "is-trimming" : ""}`} key={clip.id} style={{ left: display.startFrame / 30 * zoom, width: Math.max(14, display.durationFrames / 30 * zoom) }} draggable={!track.locked && !trimPreview} onDragStart={event => { if ((event.target as HTMLElement).closest(".edit-trim-handle")) { event.preventDefault(); return; } beginDrag(event, { type: "clip", clipId: clip.id, trackId: track.id, grabOffsetFrames: Math.max(0, Math.min(clip.durationFrames - 1, Math.round((event.clientX - event.currentTarget.getBoundingClientRect().left) / zoom * 30))) }); }} onDragEnd={() => cancelTimelineGesture()} onClick={event => { event.stopPropagation(); if ((event.target as HTMLElement).closest(".edit-trim-handle")) return; setSelection(clip.id); seekTimeline(clip.startFrame); }} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); setSelection(clip.id); seekTimeline(clip.startFrame); } }} onDragOver={event => dragOverLane(event, track)} onDrop={event => dropAt(event, track, clip.id)}>
                  <button className="edit-trim-handle edit-trim-start" type="button" aria-label={`Trim start of ${label}`} aria-describedby="edit-timeline-gesture-help" title="Trim start · arrow keys: one frame, Shift: one second" disabled={track.locked} draggable={false} onDragStart={event => { event.preventDefault(); event.stopPropagation(); }} onPointerDown={event => trimPointer(event, clip, "start")} onKeyDown={event => trimKey(event, clip, "start")} onClick={event => event.stopPropagation()}/>
                  <span>{label}</span><small>{clock(display.sourceInFrame)} → {clock(display.sourceInFrame + display.durationFrames)}</small><div className="edit-clip-blocks">{clip.blocks.map(block => <i key={block.id}>{getBlock(block.blockId)?.name}</i>)}</div>
                  <button className="edit-trim-handle edit-trim-end" type="button" aria-label={`Trim end of ${label}`} aria-describedby="edit-timeline-gesture-help" title="Trim end · arrow keys: one frame, Shift: one second" disabled={track.locked} draggable={false} onDragStart={event => { event.preventDefault(); event.stopPropagation(); }} onPointerDown={event => trimPointer(event, clip, "end")} onKeyDown={event => trimKey(event, clip, "end")} onClick={event => event.stopPropagation()}/>
                </div>;
              })}
              <i className="edit-playhead" style={{ left: frame / 30 * zoom }}/>
              {drop?.valid && <i className="edit-drop-ghost" data-testid="timeline-drop-ghost" style={{ left: drop.startFrame / 30 * zoom, width: Math.max(1, drop.durationFrames / 30 * zoom) }}><span>{drop.command.type === "apply-block" ? "Apply block" : drop.command.type === "reorder" ? "Reorder" : drop.command.type === "move" ? "Move" : "Insert"} · {clock(drop.startFrame)}{drop.snapped ? " · snapped" : ""}</span></i>}
            </div>
          </div>;
        })}
      </div>
      <p className={`edit-timeline-feedback ${dropPreview && !dropPreview.plan.valid ? "is-invalid" : ""}`} role="status" aria-live="polite">{dropPreview ? dropPreview.plan.valid ? `${dropPreview.plan.command.type === "apply-block" ? "Apply block" : dropPreview.plan.command.type === "reorder" ? "Reorder clip" : "Place clip"} at ${clock(dropPreview.plan.startFrame)} · ${clock(dropPreview.plan.durationFrames)} long${dropPreview.plan.snapped ? " · snapped" : ""}` : dropPreview.plan.reason : trimPreview ? trimPreview.plan.valid ? `Trim: ${clock(trimPreview.plan.startFrame)} to ${clock(trimPreview.plan.startFrame + trimPreview.plan.durationFrames)}. Release to apply; Escape cancels.` : trimPreview.plan.reason : "Drag to an empty range to move, or onto another clip to reorder. Overlap is allowed across tracks."}</p>
      <p className="edit-timeline-note" id="edit-timeline-gesture-help">Drag clip edges to trim. Arrow keys on an edge: one frame; Shift + arrows: one second. Copy a selected clip with Ctrl/Cmd+C and paste at the playhead with Ctrl/Cmd+V. Hold Shift while dragging to bypass snapping. Escape cancels. Source footage stays untouched.</p>
    </section>
  </div>;
}

function FadeFramesInput({ value, onCommit }: { value: number; onCommit: (frames: number) => void }) {
  const [draft, setDraft] = useState(String(value)), [error, setError] = useState("");
  const cancel = useRef(false);
  useEffect(() => { setDraft(String(value)); setError(""); }, [value]);
  function finish() {
    if (cancel.current) { cancel.current = false; setDraft(String(value)); setError(""); return; }
    const frames = Number(draft);
    if (!/^\d+$/.test(draft) || !Number.isInteger(frames) || frames < 1 || frames > 300) { setError("Enter a whole number from 1 to 300."); return; }
    setError(""); setDraft(String(frames)); if (frames !== value) onCommit(frames);
  }
  return <div className="edit-fade-settings"><label>Fade length (frames)<input aria-label="Fade length (frames)" aria-invalid={!!error} type="number" min="1" max="300" step="1" value={draft} onChange={event => { setDraft(event.target.value); setError(""); }} onBlur={finish} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel.current = true; event.currentTarget.blur(); } }}/></label><p>{(value / 30).toFixed(2)} seconds per edge; short clips use shorter fades.</p>{error && <p role="alert">{error}</p>}</div>;
}

function SyncedMedia({ asset, clip, frame, muted, onError, register }: { asset: Asset; clip: Clip; frame: number; muted: boolean; onError: (message: string) => void; register: (id: string, node: HTMLMediaElement | null) => void }) {
  const media = useRef<HTMLMediaElement | null>(null), eligible = asset.kind !== "audio" || (!muted && clip.volume > 0);
  const bind = useCallback((node: HTMLMediaElement | null) => { media.current = node; register(clip.id, eligible ? node : null); }, [clip.id, eligible, register]);
  useLayoutEffect(() => { const node = media.current; if (!node) return; const fade = clip.blocks.find(block => block.blockId === "audio-fade"); const edge = Math.min(Number(fade?.parameters.seconds || 0), clip.durationFrames / 60); const elapsed = (frame - clip.startFrame) / 30; const remaining = (clip.durationFrames - (frame - clip.startFrame)) / 30; const gain = edge ? Math.max(0, Math.min(1, elapsed / edge, remaining / edge)) : 1; node.volume = Math.max(0, Math.min(1, clip.volume * gain)); node.muted = muted; if (!eligible) node.pause(); }, [clip.blocks, clip.durationFrames, clip.startFrame, clip.volume, frame, muted, eligible]);
  const visualStyle: CSSProperties = { filter: clip.blocks.some(block => block.blockId === "grayscale") ? "grayscale(1)" : undefined, opacity: visualFadeOpacity(clip, frame) };
  if (asset.kind === "image") return <img src={asset.url} alt={asset.name} draggable={false} style={visualStyle}/>;
  if (asset.kind === "audio") return <audio ref={bind} src={asset.url} preload="metadata" onError={() => onError(`Cannot decode ${asset.name} for browser preview. Try MP4 with H.264/AAC; original media remains available for export.`)}/>;
  return <video ref={bind} src={asset.url} preload="metadata" playsInline onError={() => onError(`Cannot decode ${asset.name} for browser preview. Try MP4 with H.264/AAC; original media remains available for export.`)} aria-label={`Timeline preview ${asset.name}`} style={visualStyle} />;
}
