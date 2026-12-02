import { MediaReadinessCoordinator, type ParticipantToken } from "./media-readiness";

/** The caller must provide only currently visible/audible participants. The
 * target is derived from one frozen project frame; the caller owns frame-entry
 * scheduling and must mark seeks, trims, and project switches as discontinuities. */
export type ClockMedia = { id: string; node: HTMLMediaElement; targetSeconds: number; endSeconds?: number; futureAvailable?: boolean };
type Entry = ClockMedia & { nodeKey: string; token: ParticipantToken | null; needsFuture: boolean; cleanup: () => void };

/** Experimental and deliberately unmounted. A future workspace adapter must
 * verify painted frames and coordinate image readiness. */
export class MediaClockAdapter {
  private readonly leases = new MediaReadinessCoordinator();
  private readonly keys = new WeakMap<HTMLMediaElement, string>();
  private nextKey = 0;
  private entries = new Map<string, Entry>();
  private intent = false;
  private advancing = false;
  private generation = 0;
  private disposed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly timeoutMs: number;

  private readonly onWaiting: (waiting: boolean) => void;
  private readonly onError: (message: string) => void;
  constructor(onWaiting: (waiting: boolean) => void, onError: (message: string) => void, timeoutMs = 20000) { this.onWaiting = onWaiting; this.onError = onError; this.timeoutMs = timeoutMs; }

  update(media: readonly ClockMedia[], intent: boolean, discontinuity = false): void {
    if (this.disposed) throw new Error("The media clock is disposed.");
    const ids = new Set<string>(), nodes = new Set<HTMLMediaElement>();
    for (const item of media) {
      if (!item.id || ids.has(item.id) || nodes.has(item.node) || !Number.isFinite(item.targetSeconds) || item.targetSeconds < 0 || (item.endSeconds !== undefined && (!Number.isFinite(item.endSeconds) || item.endSeconds <= item.targetSeconds))) throw new Error("Invalid media clock participants.");
      ids.add(item.id); nodes.add(item.node);
    }
    const intentChanged = this.intent !== intent;
    if (intentChanged) this.generation++;
    this.intent = intent;
    const incoming = new Map(media.map(item => [item.id, item.node]));
    for (const [id, entry] of this.entries) if (incoming.get(id) !== entry.node) { entry.cleanup(); entry.node.pause(); this.entries.delete(id); }
    for (const item of media) {
      let entry = this.entries.get(item.id);
      if (!entry) {
        let nodeKey = this.keys.get(item.node);
        if (!nodeKey) { nodeKey = `node-${++this.nextKey}`; this.keys.set(item.node, nodeKey); }
        entry = { ...item, nodeKey, token: null, needsFuture: false, cleanup: () => {} };
        const owned = entry;
        const valid = () => !this.disposed && this.entries.get(item.id) === owned;
        const check = () => { if (valid()) this.check(owned); };
        const stall = () => { if (valid() && this.intent && owned.node.readyState < 3) this.handleStall(owned); };
        const fail = () => { if (valid()) this.fail(`Cannot decode ${owned.id} for playback.`); };
        const ended = () => { if (valid() && this.intent && owned.endSeconds !== undefined && owned.node.currentTime + .1 < owned.endSeconds) this.fail(`Playback of ${owned.id} ended before the clip's expected end.`); };
        for (const name of ["loadeddata", "canplay", "seeked"]) item.node.addEventListener(name, check);
        for (const name of ["waiting", "stalled"]) item.node.addEventListener(name, stall);
        item.node.addEventListener("error", fail); item.node.addEventListener("ended", ended);
        entry.cleanup = () => { for (const name of ["loadeddata", "canplay", "seeked"]) item.node.removeEventListener(name, check); for (const name of ["waiting", "stalled"]) item.node.removeEventListener(name, stall); item.node.removeEventListener("error", fail); item.node.removeEventListener("ended", ended); };
        this.entries.set(item.id, entry);
      } else Object.assign(entry, item);
    }
    const participants = [...this.entries.values()].map(entry => ({ id: entry.id, nodeKey: entry.nodeKey }));
    const restart = discontinuity || (intentChanged && intent);
    const previous = new Set(this.leases.pending());
    const pending = restart ? this.leases.reset(participants) : this.leases.reconcile(participants);
    // Each newly required participant gets a full shared buffering window.
    if (restart || pending.some(token => !previous.has(token))) this.clearTimer();
    const pendingById = new Map(pending.map(token => [token.id, token]));
    for (const entry of this.entries.values()) { entry.token = pendingById.get(entry.id) ?? null; if (restart) entry.needsFuture = false; }
    // Normal playback can drift without a waiting event. Rebarrier all media
    // only when the caller's current project-frame targets diverge materially.
    const drifted = this.advancing && intent && pending.length === 0 ? [...this.entries.values()].find(entry => Math.abs(entry.node.currentTime - entry.targetSeconds) > .12) : undefined;
    if (drifted) { this.handleStall(drifted); return; }
    this.publish();
    for (const entry of this.entries.values()) if (entry.token) {
      try { if (Math.abs(entry.node.currentTime - entry.targetSeconds) > .01) entry.node.currentTime = entry.targetSeconds; }
      catch { this.fail(`Cannot seek ${entry.id} for playback.`); return; }
      this.check(entry);
    }
  }

  private handleStall(stalled: Entry): void {
    // Duplicate waiting events for an existing lease must not extend its deadline.
    if (stalled.token) { stalled.needsFuture = stalled.futureAvailable !== false; this.check(stalled); return; }
    // Targets must all describe the caller's last frozen project frame. Lease
    // every drifting participant before pausing so none can resume alone.
    const retarget: Entry[] = [];
    for (const entry of this.entries.values()) {
      if (entry === stalled || Math.abs(entry.node.currentTime - entry.targetSeconds) > .01) {
        entry.token = this.leases.stall(entry.id, entry.nodeKey) ?? null;
        if (entry === stalled) entry.needsFuture = entry.futureAvailable !== false;
        retarget.push(entry);
      }
    }
    this.clearTimer(); this.publish();
    for (const entry of retarget) {
      try { if (Math.abs(entry.node.currentTime - entry.targetSeconds) > .01) entry.node.currentTime = entry.targetSeconds; }
      catch { this.fail(`Cannot seek ${entry.id} for playback.`); return; }
      this.check(entry);
    }
  }

  private clearTimer(): void { if (this.timer) clearTimeout(this.timer); this.timer = undefined; }

  private check(entry: Entry): void {
    if (!entry.token || entry.node.seeking || entry.node.readyState < (entry.needsFuture ? 3 : 2) || Math.abs(entry.node.currentTime - entry.targetSeconds) > .02) return;
    if (this.leases.ready(entry.token)) { entry.token = null; entry.needsFuture = false; this.publish(); }
  }

  private publish(): void {
    const waiting = this.leases.waiting, next = this.intent && !waiting;
    if (waiting && this.intent && !this.timer) this.timer = setTimeout(() => { this.timer = undefined; if (!this.disposed && this.leases.waiting) this.fail("Playback could not buffer in time. Seek away and try again."); }, this.timeoutMs);
    if (!waiting || !this.intent) this.clearTimer();
    this.onWaiting(waiting);
    if (next === this.advancing) { if (!next) for (const entry of this.entries.values()) entry.node.pause(); return; }
    this.advancing = next;
    const generation = ++this.generation;
    for (const entry of this.entries.values()) {
      if (!next) entry.node.pause();
      else void entry.node.play().catch((reason: DOMException) => { if (!this.disposed && this.generation === generation && this.intent && this.entries.get(entry.id) === entry && reason.name !== "AbortError") this.fail(`Cannot play ${entry.id} in this browser.`); });
    }
  }

  private fail(message: string): void { this.intent = false; this.generation++; this.leases.reset([]); for (const entry of this.entries.values()) entry.token = null; this.publish(); this.onError(message); }
  dispose(): void { if (this.disposed) return; this.disposed = true; this.generation++; this.clearTimer(); for (const entry of this.entries.values()) { entry.cleanup(); entry.node.pause(); } this.entries.clear(); this.leases.reset([]); }
}
