/**
 * Lightweight multi-pet peer hub enabling pets mounted in the same stage/provider
 * to notice, greet, or playfully swat each other when they cross paths!
 */

export interface PeerSnapshot {
  id: string;
  speciesId: string;
  x: number;
  y: number;
  surfaceId: string | null;
  busy: boolean;
}

export type PeerSocialKind = 'greet' | 'swat';

export interface PeerEntry {
  id: string;
  getSnapshot: () => PeerSnapshot;
  onEncounter: (other: PeerSnapshot, kind: PeerSocialKind, now: number) => void;
}

let nextPeerUid = 1;

export class PetHub {
  private peers = new Map<string, PeerEntry>();
  private lastEncounterAt = 0;

  register(
    getSnapshot: () => PeerSnapshot,
    onEncounter: (other: PeerSnapshot, kind: PeerSocialKind, now: number) => void
  ): { id: string; unregister: () => void } {
    const id = `peer-${nextPeerUid++}`;
    this.peers.set(id, { id, getSnapshot, onEncounter });
    return {
      id,
      unregister: () => {
        this.peers.delete(id);
      },
    };
  }

  get peerCount(): number {
    return this.peers.size;
  }

  /**
   * Checks whether `selfId` is close to another idle peer on the same surface.
   * Returns the encountered peer if an interaction should fire (debounced globally).
   */
  checkEncounter(selfId: string, now: number, selfAloofness: number): { peer: PeerSnapshot; kind: PeerSocialKind } | null {
    if (this.peers.size < 2 || now - this.lastEncounterAt < 11000) return null;
    const selfEntry = this.peers.get(selfId);
    if (!selfEntry) return null;
    const me = selfEntry.getSnapshot();
    if (me.busy || !me.surfaceId) return null;

    for (const [otherId, entry] of this.peers) {
      if (otherId === selfId) continue;
      const other = entry.getSnapshot();
      if (other.busy || other.surfaceId !== me.surfaceId) continue;
      if (Math.abs(other.x - me.x) < 88) {
        this.lastEncounterAt = now;
        const kind: PeerSocialKind = Math.random() < selfAloofness * 0.55 ? 'swat' : 'greet';
        entry.onEncounter(me, kind === 'swat' ? 'swat' : 'greet', now);
        return { peer: other, kind };
      }
    }
    return null;
  }
}

export const globalPetHub = new PetHub();
