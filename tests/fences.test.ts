import { PetBrain } from '../src/core/brain';
import { ParticleSystem } from '../src/core/particle-system';
import { SoundEngine } from '../src/core/sound';
import { catSpecies } from '../src/species/cat';

import { describe, expect, it } from 'vitest';
import { PlatformRegistry } from '../src/core/platform-registry';
import { contain, landingX, layoutFor, resolveOverlap, roomAt, separate, sweep } from '../src/core/fences';
import { PetPhysics } from '../src/core/physics';
import { PropManager } from '../src/core/prop-manager';
import { registerBuiltins } from '../src/builtins';
import { createPet } from '../src/create-pet';

registerBuiltins();

function fixture() {
  const box = {
    isConnected: true, matches: () => false,
    getBoundingClientRect: () => ({left: 340, top: 220, right: 660, bottom: 540})
  };
  const registry = new PlatformRegistry();
  registry.setRoot({
    isConnected: true,
    getBoundingClientRect: () => ({left: 40, top: 20, width: 900, height: 720}),
    querySelectorAll: (s: string) => s === '.room' ? [box] : []
  } as unknown as HTMLElement);
  registry.setFences(['.room']);
  const world = registry.measure(64, 72);
  const fence = world.fences![0];
  return { registry, world, fence, room: fence.interior };
}

describe('rectangular fences', () => {
  it('measures local bounds, observes the element, and supports removing the selectors', () => {
    const { registry, world, fence } = fixture();
    expect(fence).toMatchObject({ left: 300, top: 200, right: 620, bottom: 520 });
    expect(roomAt(world, 400, 200)).toBeUndefined();
    expect(roomAt(world, 400, 201)).toBe(fence);
    expect(world.platforms).toEqual([fence.roof]);
    registry.setFences([]);
    expect(registry.measure(64, 72).fences).toBeUndefined();
    const pet = createPet({ fences: '.room' });
    pet.setFences();
    pet.destroy();
  });

  it('handles high speed motion, underside, roof tangency and corner grazes', () => {
    const { world } = fixture();
    const hit = (x: number, y: number, u: number, v: number) => sweep(world.fences!, x, y, u, v, 64, 72);
    expect(hit(100, 400, 800, 400)).toMatchObject({ face: 'left', x: 236 });
    expect(hit(790, 400, 100, 400)).toMatchObject({ face: 'right', x: 684 });
    expect(hit(400, 690, 400, 100)).toMatchObject({ face: 'bottom', y: 592 });
    expect(hit(200, 200, 500, 200)).toBeUndefined();
    expect(hit(270, 170, 290, 250)?.face).toBe('left');
    expect(hit(290, 180, 350, 240)?.face).toBe('top');
  });

  it('keeps the original diagonal jump trajectory through the entire box', () => {
    const { world } = fixture();
    const pet = new PetPhysics(), control = new PetPhysics();
    for (const body of [pet, control]) {
      body.perch({ ...world.floor, y: 440 }, 150);
      body.launchArcJump(world.floor, 810);
    }
    let crossed = false;
    for (let i = 0; i < 80; i++) {
      pet.step(1 / 60, world);
      control.step(1 / 60, { ...world, fences: undefined });
      expect([pet.x, pet.y, pet.mode]).toEqual([control.x, control.y, control.mode]);
      if (roomAt(world, pet.x, pet.y)) crossed = true;
    }
    expect(crossed).toBe(true);
    expect(pet.groundedSurfaceId).toBe(world.floor.id);
    expect(pet.x).toBe(810);
  });

  it('only redirects blocked landing points, never a clear passage or the roof', () => {
    const { world, fence } = fixture();
    expect(landingX(world, fence.roof, 400)).toBe(400);
    expect(landingX(world, world.floor, 400)).toBe(400);
    const crossing = { ...world.floor, y: 400 };
    expect(landingX(world, crossing, 400)).toBe(236);
    expect(landingX(world, { ...crossing, left: 320, right: 420 }, 400)).toBeUndefined();
  });

  it('slides past the corner without snapping onto the roof', () => {
    const { world } = fixture();
    const pet = new PetPhysics();
    pet.x = 289; pet.y = 170;
    pet.launchFreefall(0, 400);
    for (let i = 0; i < 130; i++) {
      const before = pet.x;
      pet.step(1 / 60, world);
      expect(Math.abs(pet.x - before)).toBeLessThan(5);
      expect(pet.x).toBeLessThan(300);
    }
    expect(pet.y).toBe(720);
  });

  it('lands on the top, walks there and stays enclosed after a manual transfer', () => {
    const { world, fence, room } = fixture();
    const pet = new PetPhysics();
    pet.x = 370; pet.y = 140; pet.launchFreefall();
    for (let i = 0; i < 35; i++) pet.step(1 / 60, world);
    expect(pet.groundedSurfaceId).toBe(fence.roof.id);
    pet.facing = 1;
    pet.walkStep(110, .1, fence.roof);
    expect(pet.x).toBeGreaterThan(370);
    contain(pet, room);
    pet.launchFreefall(950, -800);
    for (let i = 0; i < 150; i++) {
      pet.step(1 / 60, room);
      expect(pet.x).toBeGreaterThanOrEqual(364);
      expect(pet.x).toBeLessThanOrEqual(556);
      expect(pet.y).toBeGreaterThanOrEqual(272);
      expect(pet.y).toBeLessThanOrEqual(520);
    }
    expect(pet.groundedSurfaceId).toBe(room.floor.id);
  });

  it('keeps props in their own room, rebounds off walls and filters unreachable toys', () => {
    const { room, world } = fixture();
    const manager = new PropManager({ enabled: false });
    const ball = manager.spawn(room, 'yarn', 520)!;
    const food = manager.spawn(world, 'fish', 410)!;
    ball.vx = 600;
    food.vx = 0;
    for (let i = 0; i < 200; i++) {
      manager.step(1 / 60, i * 16, room, false, undefined, world);
      expect(ball.x).toBeLessThanOrEqual(620 - ball.width / 2);
      expect(ball.y).toBeLessThanOrEqual(520);
      if (i === 11) expect(ball.vx).toBeLessThan(0);
    }
    expect(ball.y).toBe(520);
    expect(food.y).toBe(200);
    expect(food.unreachable).toBe(true);
    manager.step(.016, 4000, world, false);
    expect(ball.unreachable).toBe(true);
    expect(food.unreachable).toBe(false);
  });
});

// Reproduce the 1100 × 417 CSS-pixel playground, including the 67px passage.
function playground(x: number, gap = 67) {
  const registry = new PlatformRegistry();
  const box = { matches: () => false, getBoundingClientRect: () =>
    ({ left: 418, top: 86, right: 682, bottom: 417 - gap }) };
  registry.setRoot({
    isConnected: true,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1100, height: 417 }),
    querySelectorAll: (s: string) => s === '.pen' ? [box] : []
  } as unknown as HTMLElement);
  registry.setFences('.pen');
  const world = registry.measure(64, 72);
  const pet = new PetPhysics();
  pet.perch(world.floor, x);
  const props = new PropManager({ enabled: false });
  const brain = new PetBrain(catSpecies, pet, props, new ParticleSystem(), {
    sound: new SoundEngine(false), circadian: false
  });
  let now = performance.now();
  function until(done: () => boolean, frames = 480) {
    for (let i = 0; i < frames; i++) {
      const dt = 1 / 60;
      now += dt * 1000;
      const { x, y } = pet;
      pet.reconcileWithLayout(world);
      props.step(dt, now, world, false);
      brain.step(dt, now, world);
      const landing = pet.step(dt, world, x, y);
      if (landing) brain.onLand(landing, now, world);
      if (pet.mode !== 'arc') expect(pet.x > 418 && pet.x < 682 && pet.y > 86 && pet.y < 417 - gap).toBe(false);
      if (done()) return true;
    }
    return false;
  }
  return { pet, brain, props, world, now, until, roof: world.fences![0].roof };
}

describe('fence playground navigation', () => {
  it('walks beneath the box in the screenshot', () => {
    const {pet, brain, world, now, until} = playground(747);
    brain.commandWalk(world, now);
    expect(until(() => pet.x < 354 && pet.y === 417)).toBe(true);
  });

  it.each([200, 550, 747, 960])('reaches the roof from x=%i without passing through the box', x => {
    const {pet, brain, world, now, until, roof} = playground(x);
    brain.commandJump(world, now);
    expect(until(() => pet.groundedSurfaceId === roof.id)).toBe(true);
  });

  it.each([40, 67])('reaches and eats a treat on the roof with %i px of clearance', gap => {
    const {brain, props, world, roof, until} = playground(747, gap);
    const fish = props.spawn(world, 'fish', 550)!;
    Object.assign(fish, { phase:'grounded', y:roof.y, surfaceId:roof.id, vx:0, vy:0 });
    brain.mood.hunger = 1;
    expect(until(() => fish.bitesLeft < 3)).toBe(true);
  });

  it('jumps down from the roof to eat a treat on the ground below', () => {
    const {pet, brain, props, world, roof, until} = playground(550);
    pet.perch(roof, 550);
    const fish = props.spawn(world, 'fish', 570)!;
    Object.assign(fish, { phase:'grounded', y:417, surfaceId:world.floor.id, vx:0, vy:0 });
    brain.mood.hunger = 1;
    expect(until(() => fish.bitesLeft < 3, 720)).toBe(true);
  });
});

describe('separate platform and fence inputs', () => {
  it('combines selectors and coordinate rects independently and supports removal by id', () => {
    const { registry } = fixture();
    const line = { x: 110, y: 190, width: 90, height: 2, id: 'shelf' };
    const room = { x: 70, y: 380, width: 190, height: 230, id: 'pen' };
    registry.setSelectors(['.legacy', line]);
    registry.setFences(['.room', room]);
    const world = registry.measure(64, 72);
    expect(world.fences).toHaveLength(2);
    expect(world.platforms).toHaveLength(3);
    expect(world.platforms[0]).toMatchObject({ left: 110, right: 200, y: 190, element: null });
    expect(world.fences?.[0].top).toBe(200);

    // Clearing fences leaves normal platforms untouched
    registry.removeFence('pen');
    expect(registry.measure(64, 72).fences).toHaveLength(1);
    registry.setFences([]);
    expect(registry.measure(64, 72).fences).toBeUndefined();
    expect(registry.measure(64, 72).platforms).toHaveLength(1);

    registry.addFence(room);
    expect(registry.measure(64, 72).fences?.[0].top).toBe(380);
    registry.removePlatform('shelf');
    expect(registry.measure(64, 72).platforms).toHaveLength(1); // only fence roof remains
  });

  it('creates a pet on numeric platforms without a DOM and manages fences independently', () => {
    const pet = createPet({ platforms: { x: 110, y: 200, width: 190, height: 1 } });
    expect(pet.getState().y).toBe(200);
    pet.setFences([{ x: 130, y: 290, width: 230, height: 200, id: 'pen' }]);
    pet.setPlatforms([]);
    pet.home();
    expect(pet.getState().y).toBe(290);
    pet.setFences([]);
    pet.destroy();
  });
});

describe('fence edge cases: narrow gaps, squeezing and viewport clipping', () => {
  function worldWith(boxes: { x: number; y: number; width: number; height: number; id?: string }[], w = 900, h = 720) {
    const registry = new PlatformRegistry();
    registry.setRoot({
      isConnected: true,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
      querySelectorAll: () => [],
    } as unknown as HTMLElement);
    registry.setFences(boxes);
    return registry.measure(64, 72);
  }

  it('lands on the roof instead of wedging into an impassable viewport-edge gap', () => {
    const world = worldWith([{ x: 80, y: 200, width: 240, height: 260, id: 'edge' }]);
    const pet = new PetPhysics();
    pet.x = 70;
    pet.y = 140;
    pet.launchFreefall(0, 120);
    for (let i = 0; i < 60; i++) pet.step(1 / 60, world);
    expect(pet.mode).toBe('ground');
    expect(pet.groundedSurfaceId).toBe(world.fences![0].roof.id);
    expect(pet.y).toBe(200);
  });

  it('prevents ping-ponging and resolves separation in a narrow gap between two fences', () => {
    const world = worldWith([
      { x: 100, y: 200, width: 200, height: 260, id: 'left' },
      { x: 380, y: 200, width: 200, height: 260, id: 'right' },
    ]);
    // Falling into the 80px crack (< 128px pet width) lands on a roof cleanly
    const pet = new PetPhysics();
    pet.x = 340;
    pet.y = 140;
    pet.launchFreefall(0, 100);
    for (let i = 0; i < 60; i++) pet.step(1 / 60, world);
    expect(pet.mode).toBe('ground');
    expect(pet.y).toBe(200);

    // Static separation from inside the narrow gap escapes both fences cleanly
    const stuck = { x: 340, y: 320 };
    separate(world, stuck, 64, world.bodyHeight!);
    for (const f of world.fences!) {
      const inside = stuck.x > f.left - 64 && stuck.x < f.right + 64 && stuck.y > f.top && stuck.y < f.bottom + world.bodyHeight!;
      expect(inside).toBe(false);
    }
  });

  it('keeps an enclosed fence alive when partially clipped by viewport scroll or resize', () => {
    const world = worldWith([{ x: 300, y: 500, width: 260, height: 260, id: 'scrolled' }], 900, 720);
    expect(world.fences).toHaveLength(1);
    expect(world.fences![0].bottom).toBe(720);
    expect(world.fences![0].interior.floor.y).toBe(720);
    // Clipped above minY: interior stays valid, off-screen roof is not exposed as an outdoor platform
    const topClipped = worldWith([{ x: 300, y: 10, width: 260, height: 260, id: 'top' }], 900, 720);
    expect(topClipped.fences).toHaveLength(1);
    expect(topClipped.platforms).toHaveLength(0);
  });

  it('aborts arc landing to freefall if a fence blocks the landing spot mid-jump', () => {
    const empty = worldWith([]);
    const pet = new PetPhysics();
    const target = { ...empty.floor, y: 400, left: 320, right: 420 };
    pet.perch(empty.floor, 150);
    pet.launchArcJump(target, 370);
    const blocked = worldWith([{ x: 300, y: 200, width: 240, height: 260, id: 'sudden' }]);
    blocked.allSurfaces = [target, blocked.floor];
    for (let i = 0; i < 80; i++) {
      pet.step(1 / 60, blocked);
      if (pet.mode === 'air') break;
    }
    expect(pet.mode).toBe('air');
  });

  it('naturally encloses a toy or pet when a fence reappears around it instead of teleporting it out', () => {
    const world = worldWith([{ x: 300, y: 200, width: 260, height: 260, id: 'pen' }]);
    const fence = world.fences![0];
    const manager = new PropManager({ enabled: false });

    // Toy fell into the middle while the fence was hidden
    const toy = manager.spawn(world, 'yarn', 430)!;
    toy.y = 320;
    toy.vx = 0;
    toy.vy = 20;

    // Re-enabling the fence keeps the toy inside and lets it land on the fence floor
    expect(resolveOverlap(world, toy, toy.width / 2, toy.height)).toBe(fence);
    for (let i = 0; i < 120; i++) {
      manager.step(1 / 60, i * 16, world, false, undefined, world);
      expect(toy.x).toBeGreaterThanOrEqual(fence.left + toy.width / 2);
      expect(toy.x).toBeLessThanOrEqual(fence.right - toy.width / 2);
      expect(toy.y).toBeLessThanOrEqual(fence.bottom);
    }
    expect(toy.y).toBe(fence.bottom);
    expect(toy.unreachable).toBe(true); // pet is outside, toy is inside

    // Pet in the middle when fence appears is also naturally inside
    const pet = { x: 430, y: 380 };
    expect(resolveOverlap(world, pet, 64, world.bodyHeight!)).toBe(fence);
    expect(layoutFor(world, pet.x, pet.y, world.bodyHeight!).roomId).toBe(fence.id);
  });
});
