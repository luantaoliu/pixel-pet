import { describe, expect, it } from 'vitest';
import { createPet } from '../src/create-pet';
import { globalPetHub, PetHub } from '../src/core/pet-hub';
import { PlatformRegistry } from '../src/core/platform-registry';
import { SoundEngine } from '../src/core/sound';
import { dog } from '../src/species/dog';

describe('Multi-Pet PetHub, Scoped PlatformRegistry & SoundEngine', () => {
  it('triggers peer encounter when two idle pets are close on the same surface', () => {
    const hub = new PetHub();
    const events: Array<{ peer: string; kind: string }> = [];

    const p1 = hub.register(
      () => ({ id: p1.id, speciesId: 'cat', x: 300, y: 200, surfaceId: 's1', busy: false }),
      (other, kind) => events.push({ peer: other.speciesId, kind })
    );
    const p2 = hub.register(
      () => ({ id: p2.id, speciesId: 'dog', x: 350, y: 200, surfaceId: 's1', busy: false }),
      (other, kind) => events.push({ peer: other.speciesId, kind })
    );

    expect(hub.peerCount).toBe(2);
    const enc = hub.checkEncounter(p1.id, 20000, 0.8);
    expect(enc).not.toBeNull();
    expect(enc?.peer.speciesId).toBe('dog');
    expect(events.length).toBe(1);

    // Debounced right after encounter
    expect(hub.checkEncounter(p1.id, 21000, 0.8)).toBeNull();

    p1.unregister();
    p2.unregister();
    expect(hub.peerCount).toBe(0);
  });

  it('keeps scoped PlatformRegistry instances isolated and supports add/remove by selector', () => {
    const regA = new PlatformRegistry();
    const regB = new PlatformRegistry();
    regA.setSelectors(['.card', '.ledger']);
    expect(regA.hasSelectors()).toBe(true);
    expect(regB.hasSelectors()).toBe(false);

    regA.addPlatform('.dialog');
    regA.addPlatform('.card'); // duplicate ignored
    expect(regA.getSelectors()).toEqual(['.card', '.ledger', '.dialog']);

    regA.removePlatform('.ledger');
    expect(regA.getSelectors()).toEqual(['.card', '.dialog']);
  });

  it('createPet supports multi-pet hub sharing and clean destroy without Vue', () => {
    const p1 = createPet({ species: 'cat', skin: 'orange' });
    const p2 = createPet({ species: dog, skin: 'tricolor' });
    expect(globalPetHub.peerCount).toBe(2);
    expect(p1.getState().skinId).toBe('orange');
    expect(p2.getState().speciesId).toBe('dog');
    expect(p2.getState().skinId).toBe('tricolor');
    expect(p2.getState().x).not.toBe(p1.getState().x);

    p1.destroy();
    p2.destroy();
    expect(globalPetHub.peerCount).toBe(0);
  });

  it('deduplicates repeated createPet calls with the same petId while keeping distinct petIds independent', () => {
    const first = createPet({ petId: 'dup-cat', skin: 'tuxedo' });
    expect(globalPetHub.peerCount).toBe(1);

    // Calling again with the same petId replaces the previous instance automatically (prevents HMR/remount stacking)
    const replaced = createPet({ petId: 'dup-cat', skin: 'orange' });
    expect(globalPetHub.peerCount).toBe(1);
    expect(replaced.getState().skinId).toBe('orange');

    // A different petId coexists cleanly for multi-pet encounters
    const second = createPet({ petId: 'other-cat', skin: 'calico' });
    expect(globalPetHub.peerCount).toBe(2);

    // Destroying the already-replaced first handle is a safe no-op and must not remove the replacement
    first.destroy();
    expect(globalPetHub.peerCount).toBe(2);

    replaced.destroy();
    second.destroy();
    expect(globalPetHub.peerCount).toBe(0);
  });

  it('SoundEngine safely no-ops when muted or without Web Audio API', () => {
    const sound = new SoundEngine(false, 0.4);
    expect(() => sound.play('boing')).not.toThrow();
    sound.configure(true, 0.5);
    expect(() => sound.play('celebrate')).not.toThrow();
    expect(() => sound.destroy()).not.toThrow();
  });
});
