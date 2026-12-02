/** A local barrier for a future coordinated playback clock. This class does not
 * inspect media elements; the adapter must verify source time and decoded data. */
export class MediaReadiness {
  private epoch = 0;
  private pending = new Map<string, number>();
  private serial = 0;

  /** Invalidate all asynchronous callbacks from the previous frame or project. */
  reset(): void {
    this.epoch++;
    this.pending.clear();
  }

  /** A new hold supersedes an older hold for the same media identifier. */
  hold(id: string): { epoch: number; serial: number; id: string } {
    const token = { epoch: this.epoch, serial: ++this.serial, id };
    this.pending.set(id, token.serial);
    return token;
  }

  /** Stale callbacks cannot release a newer hold or another media element. */
  release(token: { epoch: number; serial: number; id: string }): boolean {
    if (token.epoch !== this.epoch || this.pending.get(token.id) !== token.serial) return false;
    this.pending.delete(token.id);
    return true;
  }

  get waiting(): boolean { return this.pending.size > 0; }
}

export type MediaParticipant = { id: string; nodeKey: string };
type BarrierToken = ReturnType<MediaReadiness["hold"]>;
export type ParticipantToken = { readonly id: string; readonly nodeKey: string; readonly hold: BarrierToken };

/** Experimental state only: the adapter must supply unique keys for actual
 * mounted nodes and validate decoded time before reporting readiness. The class
 * never changes playback intent, runs timers, or touches browser media. */
export class MediaReadinessCoordinator {
  private readonly barrier = new MediaReadiness();
  private active = new Map<string, { nodeKey: string; token: ParticipantToken | null }>();

  /** Replacing an active participant cancels its previous lease; unchanged nodes
   * keep theirs, including when an incoming clip is promoted across a seam. */
  reconcile(participants: readonly MediaParticipant[]): ParticipantToken[] {
    const next = new Map<string, string>(), keys = new Set<string>();
    for (const participant of participants) {
      if (!participant.id || !participant.nodeKey || next.has(participant.id) || keys.has(participant.nodeKey)) throw new Error("Media participants must have unique IDs and node keys.");
      next.set(participant.id, participant.nodeKey); keys.add(participant.nodeKey);
    }
    for (const [id, current] of this.active) {
      if (next.get(id) !== current.nodeKey) {
        if (current.token) this.barrier.release(current.token.hold);
        this.active.delete(id);
      }
    }
    for (const [id, nodeKey] of next) {
      if (!this.active.has(id)) {
        const token = { id, nodeKey, hold: this.barrier.hold(id) };
        this.active.set(id, { nodeKey, token });
      }
    }
    return this.pending();
  }

  /** A seek, project change or adapter-detected discontinuity requires fresh
   * preparation even if a clip ID and DOM node are otherwise unchanged. */
  reset(participants: readonly MediaParticipant[]): ParticipantToken[] {
    // Validate before changing any current lease.
    const seen = new Set<string>(), keys = new Set<string>();
    for (const participant of participants) {
      if (!participant.id || !participant.nodeKey || seen.has(participant.id) || keys.has(participant.nodeKey)) throw new Error("Media participants must have unique IDs and node keys.");
      seen.add(participant.id); keys.add(participant.nodeKey);
    }
    this.barrier.reset();
    this.active.clear();
    return this.reconcile(participants);
  }

  /** A running node can acquire a fresh lease on a real buffering event. */
  stall(id: string, nodeKey: string): ParticipantToken | undefined {
    const current = this.active.get(id);
    if (!current || current.nodeKey !== nodeKey) return undefined;
    const token = { id, nodeKey, hold: this.barrier.hold(id) };
    current.token = token;
    return token;
  }

  ready(token: ParticipantToken): boolean {
    const current = this.active.get(token.id);
    if (!current || current.nodeKey !== token.nodeKey || current.token !== token || !this.barrier.release(token.hold)) return false;
    current.token = null;
    return true;
  }

  pending(): ParticipantToken[] { return [...this.active.values()].flatMap(item => item.token ? [item.token] : []); }
  get waiting(): boolean { return this.barrier.waiting; }
}
