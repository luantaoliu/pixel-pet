import { describe, expect, it, vi } from 'vitest';
import { globalPetHub } from '../src/core/pet-hub';

const vueHooks: Record<string, Array<() => void>> = {
  mounted: [],
  activated: [],
  deactivated: [],
  beforeUnmount: [],
};

vi.mock('vue', () => ({
  shallowRef: <T>(v: T) => ({ value: v }),
  onMounted: (fn: () => void) => vueHooks.mounted.push(fn),
  onActivated: (fn: () => void) => vueHooks.activated.push(fn),
  onDeactivated: (fn: () => void) => vueHooks.deactivated.push(fn),
  onBeforeUnmount: (fn: () => void) => vueHooks.beforeUnmount.push(fn),
}));

const reactEffects: Array<() => void | (() => void)> = [];

vi.mock('react', () => ({
  useRef: <T>(v: T) => ({ current: v }),
  useEffect: (fn: () => void | (() => void)) => reactEffects.push(fn),
}));

import { usePet as useVuePet } from '../src/vue';
import { usePet as useReactPet } from '../src/react';

describe('Framework adapters (pixel-pet/vue & pixel-pet/react)', () => {
  it('Vue usePet mounts, survives keep-alive deactivate/activate, and cleans up on unmount', () => {
    vueHooks.mounted.length = 0;
    vueHooks.activated.length = 0;
    vueHooks.deactivated.length = 0;
    vueHooks.beforeUnmount.length = 0;

    let lazySkin = 'orange';
    const pet = useVuePet(() => ({ skin: lazySkin }));
    expect(pet.value).toBeNull();
    expect(globalPetHub.peerCount).toBe(0);

    // Mount creates the pet using the lazy getter
    vueHooks.mounted.forEach(fn => fn());
    expect(pet.value).not.toBeNull();
    expect(pet.value?.getState().skinId).toBe('orange');
    expect(globalPetHub.peerCount).toBe(1);

    // Calling activated right after mount does not duplicate
    vueHooks.activated.forEach(fn => fn());
    expect(globalPetHub.peerCount).toBe(1);

    // <keep-alive> deactivate destroys cleanly
    vueHooks.deactivated.forEach(fn => fn());
    expect(pet.value).toBeNull();
    expect(globalPetHub.peerCount).toBe(0);

    // <keep-alive> re-activate recreates cleanly
    lazySkin = 'calico';
    vueHooks.activated.forEach(fn => fn());
    expect(pet.value?.getState().skinId).toBe('calico');
    expect(globalPetHub.peerCount).toBe(1);

    // Unmount cleans up
    vueHooks.beforeUnmount.forEach(fn => fn());
    expect(pet.value).toBeNull();
    expect(globalPetHub.peerCount).toBe(0);
  });

  it('React usePet mounts and handles StrictMode double-effect cleanup cleanly', () => {
    reactEffects.length = 0;

    const petRef = useReactPet(() => ({ skin: 'ragdoll' }));
    expect(petRef.current).toBeNull();
    expect(reactEffects.length).toBe(1);

    // First StrictMode mount -> cleanup
    const cleanup1 = reactEffects[0]();
    expect(petRef.current?.getState().skinId).toBe('ragdoll');
    expect(globalPetHub.peerCount).toBe(1);
    cleanup1?.();
    expect(petRef.current).toBeNull();
    expect(globalPetHub.peerCount).toBe(0);

    // Second StrictMode mount -> final unmount
    const cleanup2 = reactEffects[0]();
    expect(petRef.current?.getState().skinId).toBe('ragdoll');
    expect(globalPetHub.peerCount).toBe(1);
    cleanup2?.();
    expect(petRef.current).toBeNull();
    expect(globalPetHub.peerCount).toBe(0);
  });
});
