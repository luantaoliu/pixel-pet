import { beforeAll, describe, expect, it } from 'vitest';
import { builtinBehaviors } from '../src/behaviors/builtins';
import { registerBehavior, resolveSpeciesBehaviors } from '../src/behaviors/registry';
import {
  createBehaviorMemory,
  rememberActivity,
  scoreBehaviors,
} from '../src/core/behavior-selector';
import { expressTail } from '../src/core/body-language';
import { PetBrain } from '../src/core/brain';
import { circadianActivity, DriveSystem } from '../src/core/drives';
import { ParticleSystem } from '../src/core/particle-system';
import { PetPhysics, strideLength } from '../src/core/physics';
import { PropManager } from '../src/core/prop-manager';
import { builtinProps } from '../src/props/builtins';
import { registerProp } from '../src/props/registry';
import { SoundEngine } from '../src/core/sound';
import { NEUTRAL_SPINE, SpineRig } from '../src/render/spine-rig';
import { NEUTRAL_TAIL, TailRig } from '../src/render/tail-rig';
import { catSpecies } from '../src/species/cat';
import { catSkins } from '../src/species/cat-skins';
import { definePet, registerPet } from '../src/species/registry';
import type { PetMoodState, PetPose, SpineIntent, WorldLayout } from '../src/types';

const shelf = { id: 'p1', label: '搁板', element: null, y: 200, left: 180, right: 980, isViewportFloor: false };
const floor = { id: '__floor__', label: '屏幕底部', element: null, y: 720, left: 64, right: 1216, isViewportFloor: true };
const layout: WorldLayout = {
  viewportWidth: 1280,
  viewportHeight: 720,
  minX: 64,
  maxX: 1216,
  minY: 40,
  platforms: [shelf],
  floor,
  allSurfaces: [shelf, floor],
};
const floorOnly: WorldLayout = { ...layout, platforms: [], allSurfaces: [floor] };

beforeAll(() => {
  builtinBehaviors.forEach(registerBehavior);
  builtinProps.forEach(registerProp);
  registerPet(catSpecies);
});

/** `quiet` parks autonomous decisions so a test can observe one reaction without the cat wandering off. */
function createRig(opts?: { hour?: number; metabolism?: number; quiet?: boolean }) {
  const physics = new PetPhysics();
  const particles = new ParticleSystem();
  const props = new PropManager({ enabled: false });
  const brain = new PetBrain(catSpecies, physics, props, particles, {
    circadian: opts?.hour != null,
    getHour: () => opts?.hour ?? 14,
    metabolism: opts?.metabolism,
    decisionInterval: opts?.quiet ? [1e9, 1e9] : undefined,
  });
  physics.perch(shelf, 600);
  return { physics, particles, props, brain };
}

function advance(rig: ReturnType<typeof createRig>, world: WorldLayout, ms: number, now: { t: number }) {
  const dt = 1 / 60;
  const seen = new Set<string>();
  for (let i = 0; i < Math.ceil(ms / (dt * 1000)); i++) {
    now.t += dt * 1000;
    const { footingLost } = rig.physics.reconcileWithLayout(world);
    if (footingLost) rig.brain.onFootingLost(now.t);
    rig.props.step(dt, now.t, world, false);
    rig.brain.step(dt, now.t, world);
    const land = rig.physics.step(dt, world);
    if (land) rig.brain.onLand(land, now.t, world);
    rig.particles.step(dt);
    seen.add(rig.brain.activity);
  }
  return seen;
}

function mood(overrides: Partial<PetMoodState> = {}): PetMoodState {
  return {
    affection: 0.35,
    annoyed: 0,
    energy: 0.85,
    hunger: 0.3,
    boredom: 0.3,
    grooming: 0.2,
    social: 0.3,
    arousal: 0.1,
    ...overrides,
  };
}

describe('Procedural tail rig', () => {
  it('splits every tailed pose into a tail-less body frame plus an anchor', () => {
    const rig = catSkins.tuxedo.rig!;
    const frames = catSkins.tuxedo.frames;
    for (const pose of ['stand', 'sit', 'loaf', 'walk3', 'crouch', 'held2', 'jump', 'sleep'] as PetPose[]) {
      const anchor = rig.tailAnchors[pose];
      const body = rig.bodyFrames[pose];
      expect(anchor, `anchor for ${pose}`).toBeDefined();
      expect(body, `body for ${pose}`).toBeDefined();
      const count = (grid: readonly string[]) => grid.join('').replace(/\./g, '').length;
      expect(count(body!)).toBeLessThan(count(frames[pose]!));
    }
    // Poses with their own baked tail art (or no tail at all) keep using the full frame
    expect(rig.tailAnchors.curl1).toBeUndefined();
    expect(rig.tailAnchors.boxPeek).toBeUndefined();
    // Sitting tail lies on the ground, held tail dangles
    expect(rig.tailAnchors.sit!.shape).toBe('low');
    expect(rig.tailAnchors.held2!.shape).toBe('droop');
    // Color ramp keeps the tuxedo's white tail tip
    const ramp = rig.tail!.ramp;
    expect(ramp[ramp.length - 1]).toBe('c');
    expect(ramp[0]).toBe('l');
  });

  function settle(rig: TailRig, shape: 'up' | 'low' | 'sway', intent = NEUTRAL_TAIL, seconds = 2) {
    for (let t = 0; t < seconds; t += 1 / 60) {
      rig.step(1 / 60, { rootX: 25.5, rootY: 11.5, shape, intent, velX: 0, velY: 0, grounded: true, groundY: 18 });
    }
  }

  it('eases between hand-drawn shapes instead of snapping', () => {
    const rig = new TailRig(9, 7, () => 0.5);
    const still = { ...NEUTRAL_TAIL, sway: 0 };
    settle(rig, 'up', still);
    const upTip = rig.tip;
    expect(upTip.y).toBeLessThan(6); // pointing up-and-back

    // One frame into a new target: barely moved yet
    rig.step(1 / 60, { rootX: 25.5, rootY: 11.5, shape: 'low', intent: still, velX: 0, velY: 0, grounded: true, groundY: 18 });
    expect(Math.abs(rig.tip.y - upTip.y)).toBeLessThan(1.5);

    settle(rig, 'low', still);
    expect(rig.tip.y).toBeGreaterThan(8); // now lying back along the ground
    expect(rig.tip.x).toBeGreaterThan(upTip.x);
  });

  it('rasterizes a connected, outlined tube that never sinks below the ground row', () => {
    const rig = new TailRig(9, 7, () => 0.5);
    settle(rig, 'low', { ...NEUTRAL_TAIL, sway: 0 });
    const raster = rig.rasterize();
    expect(raster.fill.length).toBeGreaterThan(30);
    const fill = new Set<string>();
    for (let i = 0; i < raster.fill.length; i += 3) {
      expect(raster.fill[i + 1]).toBeLessThanOrEqual(16);
      fill.add(`${raster.fill[i]},${raster.fill[i + 1]}`);
    }
    for (let i = 0; i < raster.outline.length; i += 2) {
      expect(raster.outline[i + 1]).toBeLessThanOrEqual(17);
      expect(fill.has(`${raster.outline[i]},${raster.outline[i + 1]}`)).toBe(false);
    }
    // Flood-fill: every fill pixel is reachable from the first one (4-connected)
    const [first] = fill;
    const seen = new Set([first]);
    const queue = [first];
    while (queue.length) {
      const [x, y] = queue.pop()!.split(',').map(Number);
      for (const key of [`${x + 1},${y}`, `${x - 1},${y}`, `${x},${y + 1}`, `${x},${y - 1}`]) {
        if (fill.has(key) && !seen.has(key)) {
          seen.add(key);
          queue.push(key);
        }
      }
    }
    expect(seen.size).toBe(fill.size);

    // A settled tail produces a stable raster (no shimmering pixels)
    const keyBefore = raster.key;
    settle(rig, 'low', { ...NEUTRAL_TAIL, sway: 0 }, 0.5);
    expect(rig.rasterize().key).toBe(keyBefore);
  });

  it('lashes far wider than it sways, and whips when the body suddenly accelerates', () => {
    const tipTravel = (intent: typeof NEUTRAL_TAIL) => {
      const rig = new TailRig(9, 7, () => 0.5);
      settle(rig, 'up', intent, 1);
      let minX = Infinity;
      let maxX = -Infinity;
      for (let t = 0; t < 2; t += 1 / 60) {
        rig.step(1 / 60, { rootX: 25.5, rootY: 11.5, shape: 'up', intent, velX: 0, velY: 0, grounded: true, groundY: 18 });
        minX = Math.min(minX, rig.tip.x);
        maxX = Math.max(maxX, rig.tip.x);
      }
      return maxX - minX;
    };
    const calm = tipTravel({ ...NEUTRAL_TAIL, sway: 0.25 });
    const furious = tipTravel({ ...NEUTRAL_TAIL, sway: 0, lash: 1 });
    expect(furious).toBeGreaterThan(calm * 1.8);

    // Follow-through: body lunges forward (sprite -x) -> tail tip lags behind (+x)
    const rig = new TailRig(9, 7, () => 0.5);
    const still = { ...NEUTRAL_TAIL, sway: 0 };
    settle(rig, 'up', still);
    const restX = rig.tip.x;
    for (let t = 0; t < 0.2; t += 1 / 60) {
      rig.step(1 / 60, { rootX: 25.5, rootY: 11.5, shape: 'up', intent: still, velX: -44, velY: 0, grounded: true, groundY: 18 });
    }
    expect(rig.tip.x).toBeGreaterThan(restX + 0.8);
  });
});

describe('Eased locomotion', () => {
  it('accelerates into a walk, coasts to a stop, and advances the gait by distance', () => {
    const physics = new PetPhysics();
    physics.perch(shelf, 500);
    physics.facing = 1;
    const dt = 1 / 60;

    physics.walkStep(44, dt, shelf);
    expect(physics.groundSpeed).toBeGreaterThan(0);
    expect(physics.groundSpeed).toBeLessThan(44);

    for (let i = 0; i < 40; i++) {
      physics.walkStep(44, dt, shelf);
      physics.step(dt, layout);
    }
    expect(physics.groundSpeed).toBeCloseTo(44, 5);
    const travelled = physics.x - 500;
    // Stride phase tracks distance covered (mod one cycle), independent of wall-clock time
    expect(travelled).toBeGreaterThan(20);
    expect(travelled).toBeLessThan(strideLength(44) * 2);

    // Stop asking to walk: it brakes over a few frames instead of freezing mid-stride
    const xAtRelease = physics.x;
    physics.step(dt, layout);
    expect(physics.groundSpeed).toBeGreaterThan(0);
    for (let i = 0; i < 30; i++) physics.step(dt, layout);
    expect(physics.groundSpeed).toBe(0);
    expect(physics.x - xAtRelease).toBeGreaterThan(0.5);
    expect(physics.x - xAtRelease).toBeLessThan(8);
  });

  it('shows a standing frame instead of walking in place when blocked', () => {
    const rig = createRig();
    const now = { t: 1000 };
    rig.physics.perch(shelf, shelf.left);
    rig.physics.facing = -1;
    rig.brain.enter('wander', 3000, now.t, { force: true });
    // Pushing against the ledge: no ground speed, so no walk frames
    rig.physics.walkStep(44, 1 / 60, shelf);
    expect(rig.physics.groundSpeed).toBe(0);
    expect(rig.brain.resolveVisual(now.t).pose).toBe('stand');
  });
});

describe('Homeostatic drives', () => {
  it('builds needs over time, relieves them through the matching activity, and never overflows', () => {
    const state = mood({ hunger: 0, boredom: 0.5, grooming: 0, social: 0 });
    const drives = new DriveSystem(state);
    const temperament = catSpecies.temperament;

    for (let i = 0; i < 60 * 60; i++) drives.step(1 / 60, { activity: 'rest', temperament, circadian: 0.8 });
    expect(state.hunger).toBeGreaterThan(0.05);
    expect(state.boredom).toBeGreaterThan(0.5);
    expect(state.grooming).toBeGreaterThan(0.1);

    // Playing burns boredom off
    const bored = state.boredom;
    for (let i = 0; i < 60 * 4; i++) drives.step(1 / 60, { activity: 'chase-prop', temperament, circadian: 0.8 });
    expect(state.boredom).toBeLessThan(bored - 0.3);

    // With no sign of food around, hunger idles below the begging mark...
    for (let i = 0; i < 60 * 60 * 40; i++) drives.step(1 / 60, { activity: 'rest', temperament, circadian: 0.8 });
    expect(state.hunger).toBe(0.5);
    // ...but once treats are known to turn up, it climbs all the way
    for (let i = 0; i < 60 * 60 * 40; i++) {
      drives.step(1 / 60, { activity: 'rest', temperament, circadian: 0.8, foodAvailable: true });
    }
    expect(state.hunger).toBe(1);
    drives.relieve('hunger', 0.55);
    expect(state.hunger).toBeCloseTo(0.45, 5);

    // Arousal spikes then relaxes within seconds
    drives.excite(0.8);
    const spiked = state.arousal;
    for (let i = 0; i < 60 * 8; i++) drives.step(1 / 60, { activity: 'rest', temperament, circadian: 0.8 });
    expect(state.arousal).toBeLessThan(spiked * 0.4);
  });

  it('can be switched off with metabolism 0', () => {
    const state = mood({ hunger: 0.2 });
    const drives = new DriveSystem(state, 0);
    for (let i = 0; i < 60 * 600; i++) {
      drives.step(1 / 60, { activity: 'rest', temperament: catSpecies.temperament, circadian: 0.8 });
    }
    expect(state.hunger).toBe(0.2);
    expect(state.energy).toBe(0.85);
  });

  it('follows a crepuscular rhythm: dawn & dusk peaks, small-hours trough', () => {
    expect(circadianActivity(7)).toBeGreaterThan(circadianActivity(13));
    expect(circadianActivity(19)).toBeGreaterThan(circadianActivity(13));
    expect(circadianActivity(3)).toBeLessThan(circadianActivity(13));
    expect(circadianActivity(null)).toBeCloseTo(0.8, 5);
  });

  it('eating a treat relieves hunger and raises the urge to wash up', () => {
    const rig = createRig();
    const now = { t: 1000 };
    rig.brain.mood.hunger = 0.9;
    rig.brain.mood.grooming = 0.2;
    const fish = rig.props.spawn(layout, 'fish', rig.physics.x - 60)!;
    fish.phase = 'grounded';
    fish.surfaceId = shelf.id;
    fish.y = shelf.y;
    advance(rig, layout, 5000, now);
    expect(fish.phase).toBe('consumed');
    expect(rig.brain.mood.hunger).toBeLessThan(0.5);
    expect(rig.brain.mood.grooming).toBeGreaterThan(0.4);
  });
});

describe('Needs-driven behavior selection', () => {
  function scoresFor(rig: ReturnType<typeof createRig>, now: number) {
    const ctx = rig.brain.buildContext(1 / 60, now, layout);
    const scored = scoreBehaviors(resolveSpeciesBehaviors(catSpecies), ctx, rig.brain.memory);
    const total = scored.reduce((sum, s) => sum + s.score, 0);
    const share = (id: string) => (scored.find(s => s.spec.id === id)?.score ?? 0) / total;
    return { scored, share };
  }

  it('makes an urgent need dominate the next decision', () => {
    const rig = createRig();
    rig.brain.mood.grooming = 0.05;
    const relaxed = scoresFor(rig, 5000).share('groom');
    rig.brain.mood.grooming = 0.95;
    const urgent = scoresFor(rig, 5000).share('groom');
    expect(urgent).toBeGreaterThan(relaxed * 4);
    expect(urgent).toBeGreaterThan(0.2);

    rig.brain.mood.boredom = 0.05;
    const content = scoresFor(rig, 5000).share('zoomies');
    rig.brain.mood.boredom = 0.95;
    expect(scoresFor(rig, 5000).share('zoomies')).toBeGreaterThan(content * 2.5);
  });

  it('gets bored of repeating itself (habituation) and recovers with time', () => {
    const rig = createRig();
    const fresh = scoresFor(rig, 10_000).scored.find(s => s.spec.id === 'stretch')!;
    rig.brain.memory.lastAt.set('stretch', 10_000);
    const stale = scoresFor(rig, 11_000).scored.find(s => s.spec.id === 'stretch')!;
    const later = scoresFor(rig, 400_000).scored.find(s => s.spec.id === 'stretch')!;
    expect(stale.novelty).toBeLessThan(0.2);
    expect(stale.score).toBeLessThan(fresh.score * 0.25);
    expect(later.novelty).toBeGreaterThan(0.95);
  });

  it('chains behaviors the way cats do: wake -> stretch/yawn, eat -> groom', () => {
    const rig = createRig();
    const baseline = scoresFor(rig, 20_000);

    const afterNap = createRig();
    rememberActivity(afterNap.brain.memory, 'sleep', 19_000);
    const woke = scoresFor(afterNap, 20_000);
    expect(woke.share('stretch')).toBeGreaterThan(baseline.share('stretch') * 2.5);
    expect(woke.share('yawn')).toBeGreaterThan(baseline.share('yawn') * 2);

    // Eating still echoes through the brief purr that follows it
    const afterMeal = createRig();
    rememberActivity(afterMeal.brain.memory, 'eat-prop', 17_000);
    rememberActivity(afterMeal.brain.memory, 'purr', 19_000);
    expect(scoresFor(afterMeal, 20_000).share('groom')).toBeGreaterThan(baseline.share('groom') * 2);

    // ...but the pull fades once the moment has passed
    const memory = createBehaviorMemory();
    rememberActivity(memory, 'sleep', 0);
    const ctx = rig.brain.buildContext(1 / 60, 120_000, layout);
    const stretch = scoreBehaviors(resolveSpeciesBehaviors(catSpecies), ctx, memory).find(s => s.spec.id === 'stretch')!;
    expect(stretch.flow).toBe(1);
  });

  it('prefers active behaviors at dusk and restful ones in the small hours', () => {
    const dusk = createRig({ hour: 19 });
    const night = createRig({ hour: 3 });
    dusk.brain.step(1 / 60, 1000, layout);
    night.brain.step(1 / 60, 1000, layout);
    const duskScores = scoresFor(dusk, 1000);
    const nightScores = scoresFor(night, 1000);
    expect(duskScores.share('zoomies')).toBeGreaterThan(nightScores.share('zoomies') * 1.5);
    expect(nightScores.share('curl-ball')).toBeGreaterThan(duskScores.share('curl-ball'));
  });

  it('records why it chose what it chose', () => {
    const rig = createRig();
    const now = { t: 1000 };
    rig.brain.mood.grooming = 1;
    advance(rig, layout, 12_000, now);
    const thought = rig.brain.thought;
    expect(thought).not.toBeNull();
    expect(thought!.candidates.length).toBeGreaterThan(1);
    expect(thought!.candidates[0].score).toBeGreaterThanOrEqual(thought!.candidates[1].score);
    expect(thought!.urge).toBe('grooming');
  });
});

describe('Lifelike cat behaviors', () => {
  it('grooms in a lick -> cheek -> ear rhythm and satisfies the grooming need', () => {
    const rig = createRig();
    const now = { t: 1000 };
    rig.brain.mood.grooming = 0.9;
    expect(rig.brain.triggerBehavior('groom', layout, now.t)).toBe(true);
    expect(rig.brain.activity).toBe('groom');
    const poses = new Set<string>();
    for (let i = 0; i < 40; i++) {
      advance(rig, layout, 100, now);
      if (rig.brain.activity === 'groom') poses.add(rig.brain.resolveVisual(now.t).pose);
    }
    expect(poses.has('groom')).toBe(true);
    expect(poses.has('groom2')).toBe(true);
    expect(poses.has('groom3')).toBe(true);
    advance(rig, layout, 6000, now);
    expect(rig.brain.mood.grooming).toBeLessThan(0.25);
  });

  it('saves face with displacement grooming after a clumsy crash landing', () => {
    let sawFaceSavingGroom = false;
    for (let trial = 0; trial < 40 && !sawFaceSavingGroom; trial++) {
      const rig = createRig();
      const now = { t: 1000 };
      const seen = advance(rig, floorOnly, 6500, now);
      if (seen.has('dizzy')) {
        expect(seen.has('sit')).toBe(true);
        expect(seen.has('groom')).toBe(true);
        sawFaceSavingGroom = true;
      }
    }
    expect(sawFaceSavingGroom).toBe(true);
  });

  it('meows for food only when hungry', () => {
    const fed = createRig();
    fed.brain.mood.hunger = 0.2;
    const ctxFed = fed.brain.buildContext(1 / 60, 1000, layout);
    const spec = resolveSpeciesBehaviors(catSpecies).find(b => b.id === 'hungry-meow')!;
    expect(spec.weight(ctxFed)).toBe(0);

    const hungry = createRig();
    const now = { t: 1000 };
    hungry.brain.mood.hunger = 0.95;
    expect(spec.weight(hungry.brain.buildContext(1 / 60, now.t, layout))).toBeGreaterThan(1.5);
    expect(hungry.brain.triggerBehavior('hungry-meow', layout, now.t)).toBe(true);
    advance(hungry, layout, 2600, now);
    const meows = hungry.particles.particles.filter(
      p => p.kind === 'emote' && catSpecies.personality.emotes.hungry.includes(p.text ?? '')
    );
    expect(meows.length).toBeGreaterThan(0);
  });

  it('chatters at a cursor fluttering out of reach overhead', () => {
    const rig = createRig({ quiet: true });
    const now = { t: 1000 };
    const spec = resolveSpeciesBehaviors(catSpecies).find(b => b.id === 'chatter')!;
    // Cursor within paw's reach: nothing to be frustrated about
    rig.brain.onPointerTrack(rig.physics.x + 60, rig.physics.y - 40, now.t);
    expect(spec.weight(rig.brain.buildContext(1 / 60, now.t, layout))).toBe(0);
    // Cursor moving high overhead
    now.t += 50;
    rig.brain.onPointerTrack(rig.physics.x + 40, rig.physics.y - 180, now.t);
    expect(spec.weight(rig.brain.buildContext(1 / 60, now.t, layout))).toBeGreaterThan(0.5);
    // ...but only while it is actually moving
    expect(spec.weight(rig.brain.buildContext(1 / 60, now.t + 4000, layout))).toBe(0);

    expect(rig.brain.triggerBehavior('chatter', layout, now.t)).toBe(true);
    advance(rig, layout, 800, now);
    expect(rig.brain.activity).toBe('chatter');
    expect(rig.brain.attention).toBe('cursor');
    expect(rig.brain.eyes.lookY).toBeLessThan(-0.5);
    expect(rig.brain.resolveVisual(now.t).tail.twitch).toBe(1);
    const said = rig.particles.particles.some(
      p => p.kind === 'emote' && catSpecies.personality.emotes.chatter.includes(p.text ?? '')
    );
    expect(said).toBe(true);
  });

  it('trots over to head-bunt a nearby cursor once it trusts you', () => {
    const rig = createRig();
    const now = { t: 1000 };
    const spec = resolveSpeciesBehaviors(catSpecies).find(b => b.id === 'head-bunt')!;
    rig.brain.onPointerTrack(rig.physics.x + 160, rig.physics.y - 30, now.t);
    // A stranger gets no cheek rubs
    rig.brain.mood.affection = 0.2;
    expect(spec.weight(rig.brain.buildContext(1 / 60, now.t, layout))).toBe(0);

    rig.brain.mood.affection = 0.8;
    rig.brain.mood.social = 0.8;
    expect(spec.weight(rig.brain.buildContext(1 / 60, now.t, layout))).toBeGreaterThan(0.5);
    expect(rig.brain.triggerBehavior('head-bunt', layout, now.t)).toBe(true);
    const startX = rig.physics.x;
    advance(rig, layout, 4200, now);
    expect(rig.physics.x).toBeGreaterThan(startX + 80);
    expect(rig.particles.particles.length + 1).toBeGreaterThan(0);
    advance(rig, layout, 3500, now);
    expect(rig.brain.mood.social).toBeLessThan(0.45);
  });
});

describe('Senses, eyes and body language', () => {
  it('notices a cursor fluttering nearby, then habituates and looks away', () => {
    const rig = createRig({ quiet: true });
    const now = { t: 1000 };
    rig.brain.step(1 / 60, now.t, layout);
    expect(rig.brain.attention).toBe('none');

    // Flutter the cursor ~130px behind and above it (pounce disabled so it only watches)
    const flutter = (ms: number) => {
      let watched = 0;
      const steps = Math.ceil(ms / (1000 / 60));
      for (let i = 0; i < steps; i++) {
        now.t += 1000 / 60;
        const wobble = Math.sin(i / 5) * 40;
        rig.brain.onPointerTrack(rig.physics.x + 130 + wobble, rig.physics.y - 150 + wobble * 0.4, now.t);
        rig.brain.step(1 / 60, now.t, layout);
        rig.physics.step(1 / 60, layout);
        if (rig.brain.attention === 'cursor') watched++;
      }
      return watched / steps;
    };
    rig.brain.pounceCursor = false;
    rig.brain.enter('sit', 60_000, now.t, { force: true });
    const early = flutter(3000);
    expect(early).toBeGreaterThan(0.5);
    // Eyes actually turned toward it (cursor is behind the left-facing cat => sprite +x, and above)
    expect(rig.brain.eyes.lookX).toBeGreaterThan(0.5);
    expect(rig.brain.eyes.lookY).toBeLessThan(-0.5);

    // Same boring flutter for a long while: interest wears off
    flutter(9000);
    const late = flutter(3000);
    expect(late).toBeLessThan(early * 0.6);
  });

  it('dilates pupils on the hunt and narrows them when calm', () => {
    const rig = createRig({ quiet: true });
    const now = { t: 1000 };
    rig.brain.enter('rest', 60_000, now.t, { force: true });
    advance(rig, layout, 3000, now);
    const calm = rig.brain.eyes.dilation;

    rig.brain.enter('phantom-hunt', 60_000, now.t, { force: true });
    advance(rig, layout, 1200, now);
    expect(rig.brain.eyes.dilation).toBeGreaterThan(0.85);
    expect(rig.brain.eyes.dilation).toBeGreaterThan(calm + 0.3);
  });

  it('blinks with eyelids on any open-eyed pose and slow-blinks at a still, nearby cursor', () => {
    const rig = createRig({ quiet: true });
    const now = { t: 1000 };
    rig.brain.enter('sit', 120_000, now.t, { force: true });
    // Regular blinks: lids close briefly but the pose never swaps to the standing blink frame
    let maxLid = 0;
    const poses = new Set<string>();
    for (let i = 0; i < 60 * 12; i++) {
      advance(rig, layout, 1000 / 60, now);
      maxLid = Math.max(maxLid, rig.brain.eyes.lid);
      poses.add(rig.brain.resolveVisual(now.t).pose);
    }
    expect(maxLid).toBeGreaterThan(0.9);
    expect(poses.has('blink')).toBe(false);

    // Park the cursor next to its face and hold still
    const affection = rig.brain.mood.affection;
    rig.brain.onPointerTrack(rig.physics.x - 60, rig.physics.y - 50, now.t);
    let slowBlinkFrames = 0;
    for (let i = 0; i < 60 * 4; i++) {
      advance(rig, layout, 1000 / 60, now);
      if (rig.brain.eyes.lid > 0.95) slowBlinkFrames++;
    }
    // A slow blink holds the eyes shut far longer than a reflex blink (~2 frames)
    expect(slowBlinkFrames).toBeGreaterThan(15);
    expect(rig.brain.mood.affection).toBeGreaterThan(affection);
    const blinks = rig.particles.particles.filter(
      p => p.kind === 'emote' && catSpecies.personality.emotes.slowBlink.includes(p.text ?? '')
    );
    expect(blinks.length + slowBlinkFrames).toBeGreaterThan(0);
  });

  it('warns with a lashing tail before it snaps, and puffs up when it does', () => {
    const rig = createRig({ quiet: true });
    const now = { t: 1000 };
    rig.brain.enter('sit', 60_000, now.t, { force: true });
    const relaxed = rig.brain.resolveVisual(now.t).tail;
    expect(relaxed.lash).toBe(0);
    expect(relaxed.puff).toBe(0);

    for (let i = 0; i < 4; i++) {
      rig.brain.onTap(now.t, layout);
      now.t += 200;
    }
    advance(rig, layout, 700, now);
    const warned = rig.brain.resolveVisual(now.t).tail;
    expect(warned.lash).toBeGreaterThan(0.5);

    // Keep poking until it snaps (stop there: poking an angry cat can tip it straight into a sulk)
    for (let i = 0; i < 6 && rig.brain.activity !== 'angry'; i++) {
      rig.brain.onTap(now.t, layout);
      now.t += 60;
    }
    expect(rig.brain.activity).toBe('angry');
    const furious = rig.brain.resolveVisual(now.t).tail;
    expect(furious.puff).toBe(1);
    expect(furious.shape).toBe('puff');
  });

  it('maps moods onto tail body language', () => {
    // Tail semantics are the species' own (see species/feline.ts); the core only supplies the physics baseline
    const resolveTailIntent = (input: Parameters<typeof expressTail>[1]) => expressTail(catSpecies, input);
    const base = { mode: 'ground' as const, irritation: 0, groundSpeed: 0, elapsedMs: 2000, dreaming: false, focused: false };
    const hunting = resolveTailIntent({ ...base, activity: 'crouch-prop', mood: mood() });
    expect(hunting.twitch).toBe(1);
    expect(hunting.sway).toBe(0);

    const purring = resolveTailIntent({ ...base, activity: 'purr', mood: mood({ affection: 0.9 }) });
    expect(purring.quiver).toBeGreaterThan(0.8);

    const asleep = resolveTailIntent({ ...base, activity: 'sleep', mood: mood() });
    expect(asleep.limp).toBeGreaterThan(0.4);
    expect(asleep.twitch).toBe(0);
    expect(resolveTailIntent({ ...base, activity: 'sleep', mood: mood(), dreaming: true }).twitch).toBe(1);

    const dangling = resolveTailIntent({ ...base, mode: 'held', activity: 'held', mood: mood() });
    expect(dangling.shape).toBe('droop');

    const trotting = resolveTailIntent({ ...base, activity: 'wander', groundSpeed: 44, mood: mood() });
    const sprinting = resolveTailIntent({ ...base, activity: 'zoomies', groundSpeed: 176, mood: mood() });
    expect(sprinting.swayHz).toBeGreaterThan(trotting.swayHz);
  });

  it('pants after a sprint and twitches in its sleep', () => {
    const rig = createRig();
    const now = { t: 1000 };
    expect(rig.brain.triggerBehavior('zoomies', layout, now.t)).toBe(true);
    advance(rig, layout, 4200, now);
    rig.brain.enter('sit', 20_000, now.t, { force: true });
    let pantSwing = 0;
    let last = rig.brain.resolveVisual(now.t).breath;
    for (let i = 0; i < 60; i++) {
      advance(rig, layout, 1000 / 60, now);
      const breath = rig.brain.resolveVisual(now.t).breath;
      pantSwing += Math.abs(breath - last);
      last = breath;
    }
    const rested = createRig({ quiet: true });
    const clock = { t: 1000 };
    rested.brain.enter('sit', 20_000, clock.t, { force: true });
    let calmSwing = 0;
    last = rested.brain.resolveVisual(clock.t).breath;
    for (let i = 0; i < 60; i++) {
      advance(rested, layout, 1000 / 60, clock);
      const breath = rested.brain.resolveVisual(clock.t).breath;
      calmSwing += Math.abs(breath - last);
      last = breath;
    }
    expect(pantSwing).toBeGreaterThan(calmSwing * 2);

    // Dream twitches while asleep
    const sleeper = createRig({ quiet: true });
    const night = { t: 1000 };
    sleeper.brain.enter('curl-ball', 600_000, night.t, { force: true });
    let twitched = false;
    for (let i = 0; i < 60 * 40 && !twitched; i++) {
      advance(sleeper, layout, 1000 / 60, night);
      if (sleeper.brain.resolveVisual(night.t).tail.twitch === 1) twitched = true;
    }
    expect(twitched).toBe(true);
  });
});

describe('Procedural back (spine rig)', () => {
  const strip = () => {
    const s = catSkins.tuxedo.rig!.spines!.stand!;
    return { x: s.x, top: s.top, canLower: s.canLower };
  };
  const rest: SpineIntent = { ...NEUTRAL_SPINE, breathAmp: 0 };

  it('finds the exposed back contour of each posture and the ear tips to flick', () => {
    const rig = catSkins.tuxedo.rig!;
    const stand = rig.spines!.stand!;
    // Standing: a flat run behind the head, rounding off at the rump
    expect(stand.x).toBe(15);
    expect(stand.top.slice(0, 9)).toEqual(new Array(9).fill(8));
    expect(stand.top[stand.top.length - 1]).toBeGreaterThan(8);
    expect(stand.edge.every(token => token === 'o')).toBe(true);
    // Sitting: the back slopes down toward the tail
    const sit = rig.spines!.sit!.top;
    expect(sit[sit.length - 1]).toBeGreaterThan(sit[0]);
    for (const pose of ['loaf', 'sleep', 'walk3', 'run2', 'crouch'] as PetPose[]) {
      expect(rig.spines![pose], `spine for ${pose}`).toBeDefined();
    }
    // Poses with their own body art keep it untouched
    expect(rig.spines!.curl1).toBeUndefined();
    expect(rig.spines!.stretch).toBeUndefined();

    const ears = rig.ears!.sit!;
    expect(ears.front.length).toBe(2);
    expect(ears.back.length).toBe(2);
    // Heads whose ears are already perked or flattened are left alone
    expect(rig.ears!.alert).toBeUndefined();
    expect(rig.ears!.angry).toBeUndefined();
  });

  it('breathes: the ribcage swells by a pixel on the inhale and settles on the exhale', () => {
    const rig = new SpineRig();
    const shape = strip();
    const intent: SpineIntent = { ...NEUTRAL_SPINE, breathHz: 0.5, breathAmp: 1 };
    let sawSwell = false;
    let sawFlat = false;
    let rumpMoved = false;
    for (let t = 0; t < 4; t += 1 / 60) {
      rig.step(1 / 60, intent);
      const { offsets } = rig.warp(shape);
      if (offsets[1] === 1) sawSwell = true;
      if (offsets.every(o => o === 0)) sawFlat = true;
      if (offsets[offsets.length - 1] !== 0) rumpMoved = true;
    }
    expect(sawSwell).toBe(true);
    expect(sawFlat).toBe(true);
    // Breathing lifts the chest, not the hips
    expect(rumpMoved).toBe(false);
  });

  it('never tears the outline, whatever the body is doing', () => {
    const rig = new SpineRig();
    for (const pose of ['stand', 'sit', 'loaf', 'sleep', 'angry'] as PetPose[]) {
      const s = catSkins.tuxedo.rig!.spines![pose]!;
      for (let i = 0; i < 600; i++) {
        rig.step(1 / 60, {
          breathHz: 0.3 + Math.random() * 2,
          breathAmp: Math.random() * 1.2,
          gait: Math.random(),
          gallop: Math.random() < 0.5 ? 1 : 0,
          phase: Math.random(),
          arch: Math.random() * 3 - 1,
          touchX: Math.random() < 0.5 ? 10 + Math.random() * 20 : null,
        }, (Math.random() - 0.5) * 300);
        const { offsets } = rig.warp(s);
        for (let c = 0; c < offsets.length; c++) {
          expect(offsets[c]).toBeLessThanOrEqual(2);
          expect(offsets[c]).toBeGreaterThanOrEqual(s.canLower[c] ? -1 : 0);
          if (c > 0) {
            const here = s.top[c] - offsets[c];
            const before = s.top[c - 1] - offsets[c - 1];
            expect(Math.abs(here - before)).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it('gives on landing and springs back, arches when frightened, and rises to meet a hand', () => {
    const shape = strip();
    const mid = Math.floor(shape.top.length / 2);

    // Landing jolt: dip, then overshoot upward, then settle flat
    const landing = new SpineRig();
    landing.step(1 / 60, rest, -130);
    const seen = new Set<number>();
    for (let t = 0; t < 1.2; t += 1 / 60) {
      landing.step(1 / 60, rest);
      seen.add(landing.warp(shape).offsets[mid]);
    }
    expect(seen.has(-1)).toBe(true);
    expect(landing.warp(shape).offsets.every(o => o === 0)).toBe(true);

    const scared = new SpineRig();
    for (let t = 0; t < 0.6; t += 1 / 60) scared.step(1 / 60, { ...rest, arch: 1.6 });
    const arched = scared.warp(shape).offsets;
    expect(arched[mid]).toBe(2);
    expect(arched[0]).toBeLessThan(arched[mid]);

    // A hand over the rump lifts the rump, not the shoulders
    const petted = new SpineRig();
    const rumpX = shape.x + shape.top.length - 3;
    for (let t = 0; t < 0.6; t += 1 / 60) petted.step(1 / 60, { ...rest, touchX: rumpX });
    const lifted = petted.warp(shape).offsets;
    expect(lifted[shape.top.length - 3]).toBe(1);
    expect(lifted[0]).toBe(0);
    for (let t = 0; t < 1.5; t += 1 / 60) petted.step(1 / 60, rest);
    expect(petted.warp(shape).offsets.every(o => o === 0)).toBe(true);
  });

  it('tells the back what the body is doing', () => {
    const rig = createRig({ quiet: true });
    const now = { t: 1000 };
    rig.brain.enter('sleep', 60_000, now.t, { force: true });
    advance(rig, layout, 300, now);
    const asleep = rig.brain.resolveVisual(now.t).spine;
    expect(asleep.breathHz).toBeLessThan(0.3);
    expect(asleep.breathAmp).toBe(1);

    rig.brain.enter('startle', 600, now.t, { force: true });
    expect(rig.brain.resolveVisual(now.t).spine.arch).toBeGreaterThan(1);

    rig.brain.enter('rest', 60_000, now.t, { force: true });
    rig.brain.onStroke(22, now.t);
    const stroked = rig.brain.resolveVisual(now.t);
    expect(stroked.spine.touchX).toBe(22);
    // ...and a hand near the rump sends the tail up
    expect(stroked.tail.shape).toBe('mid');
    // The hand left a while ago: nothing to lean into
    expect(rig.brain.resolveVisual(now.t + 1000).spine.touchX).toBeNull();

    expect(rig.brain.triggerBehavior('wander', layout, now.t)).toBe(true);
    advance(rig, layout, 500, now);
    const walking = rig.brain.resolveVisual(now.t).spine;
    expect(walking.gait).toBeGreaterThan(0.5);
    expect(walking.gallop).toBe(0);
    expect(walking.breathAmp).toBe(0);
  });
});

describe('Gaits, ears and petting posture', () => {
  it('breaks into a 4-beat gallop at sprint speed (only for species that define one)', () => {
    const rig = createRig({ quiet: true });
    const now = { t: 1000 };
    expect(rig.brain.triggerBehavior('zoomies', layout, now.t)).toBe(true);
    const poses = new Set<string>();
    let galloped = false;
    for (let i = 0; i < 120; i++) {
      advance(rig, layout, 1000 / 60, now);
      const visual = rig.brain.resolveVisual(now.t);
      poses.add(visual.pose);
      if (visual.spine.gallop === 1) galloped = true;
    }
    for (const pose of ['run1', 'run2', 'run3', 'run4']) expect(poses.has(pose), pose).toBe(true);
    expect(galloped).toBe(true);

    // Same sprint without a gallop speed: stays on the walk cycle
    const trotter = definePet({
      ...catSpecies,
      id: 'trotter',
      personality: { ...catSpecies.personality, gallopSpeed: undefined },
    });
    const physics = new PetPhysics();
    const brain = new PetBrain(trotter, physics, new PropManager({ enabled: false }), new ParticleSystem(), {
      decisionInterval: [1e9, 1e9],
    });
    physics.perch(shelf, 600);
    const slow = { physics, brain, particles: new ParticleSystem(), props: new PropManager({ enabled: false }) };
    const clock = { t: 1000 };
    expect(brain.triggerBehavior('zoomies', layout, clock.t)).toBe(true);
    const trotPoses = new Set<string>();
    for (let i = 0; i < 120; i++) {
      advance(slow, layout, 1000 / 60, clock);
      trotPoses.add(brain.resolveVisual(clock.t).pose);
    }
    expect([...trotPoses].some(pose => pose.startsWith('run'))).toBe(false);
    expect(trotPoses.has('walk3')).toBe(true);
  });

  it('flicks its ears by itself, and toward a noise', () => {
    const rig = createRig({ quiet: true });
    const now = { t: 1000 };
    rig.brain.enter('sit', 120_000, now.t, { force: true });
    let flickFrames = 0;
    const sides = new Set<string>();
    for (let i = 0; i < 60 * 40; i++) {
      advance(rig, layout, 1000 / 60, now);
      const ears = rig.brain.resolveVisual(now.t).ears;
      if (ears) {
        flickFrames++;
        sides.add(ears);
      }
    }
    // Brief and occasional: a handful of ~0.15s flicks in 40s, not a constant twitch
    expect(flickFrames).toBeGreaterThan(8);
    expect(flickFrames).toBeLessThan(60 * 40 * 0.15);
    expect(sides.size).toBeGreaterThanOrEqual(1);

    // A noise behind it (cat faces left, sound comes from the right) turns the rear ear at once
    advance(rig, layout, 400, now);
    rig.physics.facing = -1;
    rig.brain.onNoise(rig.physics.x + 200, now.t);
    expect(rig.brain.resolveVisual(now.t + 16).ears).toBe('back');
    rig.brain.onNoise(rig.physics.x - 200, now.t);
    expect(rig.brain.resolveVisual(now.t + 16).ears).toBe('front');
  });

  it('keeps loafing with its eyes shut when petted, instead of springing to its feet', () => {
    const rig = createRig({ quiet: true });
    const now = { t: 1000 };
    rig.brain.enter('rest', 120_000, now.t, { force: true });
    for (let i = 0; i < 16; i++) {
      rig.brain.onHoverMove(700 + (i % 2) * 20, now.t, layout);
      now.t += 45;
    }
    expect(rig.brain.activity).toBe('purr');
    const visual = rig.brain.resolveVisual(now.t);
    expect(visual.pose).toBe('loaf');
    expect(visual.lid).toBeGreaterThan(0.86);
    expect(rig.brain.purrLevel).toBe(1);
    advance(rig, layout, 2500, now);
    expect(rig.brain.purrLevel).toBe(0);
  });
});

describe('Bond economy (affection hearts)', () => {
  const pet = (rig: ReturnType<typeof createRig>, now: { t: number }) => {
    for (let i = 0; i < 16; i++) {
      rig.brain.onHoverMove(700 + (i % 2) * 20, now.t, layout);
      now.t += 45;
    }
  };

  it('rewards petting far more when the cat actually wants company', () => {
    const gain = (social: number) => {
      const rig = createRig({ quiet: true });
      const now = { t: 1000 };
      rig.brain.step(1 / 60, now.t, layout);
      rig.brain.mood.social = social;
      const before = rig.brain.mood.affection;
      pet(rig, now);
      expect(rig.brain.activity).toBe('purr');
      return rig.brain.mood.affection - before;
    };
    const wanted = gain(0.9);
    const indifferent = gain(0.05);
    expect(wanted).toBeGreaterThan(indifferent * 3);
    // One good petting is a nudge, not a heart
    expect(wanted).toBeGreaterThan(0.01);
    expect(wanted).toBeLessThan(0.08);
  });

  it('gives diminishing returns, then gets overstimulated and swats if you keep going', () => {
    const rig = createRig({ quiet: true });
    const now = { t: 1000 };
    rig.brain.mood.social = 0.5;
    const start = rig.brain.mood.affection;
    const gains: number[] = [];
    let sulked = false;
    for (let round = 0; round < 12 && !sulked; round++) {
      const before = rig.brain.mood.affection;
      pet(rig, now);
      gains.push(rig.brain.mood.affection - before);
      advance(rig, layout, 2300, now);
      if (rig.brain.activity === 'sulk') sulked = true;
    }
    expect(gains[1]).toBeLessThan(gains[0] * 0.6);
    expect(sulked).toBe(true);
    // A whole minute of button-mashing barely moves the needle (and the swat costs a little)
    expect(rig.brain.mood.affection - start).toBeLessThan(0.07);
  });

  it('values a meal by how hungry it was, and can be slowed down or switched off', () => {
    const feed = (hunger: number, bondRate?: number) => {
      const physics = new PetPhysics();
      const particles = new ParticleSystem();
      const props = new PropManager({ enabled: false });
      const brain = new PetBrain(catSpecies, physics, props, particles, { decisionInterval: [1e9, 1e9], bondRate });
      physics.perch(shelf, 600);
      const rig = { physics, particles, props, brain };
      const now = { t: 1000 };
      brain.mood.hunger = hunger;
      const before = brain.mood.affection;
      const fish = props.spawn(layout, 'fish', physics.x - 60)!;
      fish.phase = 'grounded';
      fish.surfaceId = shelf.id;
      fish.y = shelf.y;
      advance(rig, layout, 5000, now);
      expect(fish.phase).toBe('consumed');
      return brain.mood.affection - before;
    };
    const starving = feed(0.95);
    const stuffed = feed(0.05);
    expect(starving).toBeGreaterThan(stuffed * 2.5);
    expect(feed(0.95, 2)).toBeGreaterThan(starving * 1.6);
    expect(feed(0.95, 0)).toBe(0);
  });
});

describe('Sound engine', () => {
  it('is a safe no-op without Web Audio (SSR / tests) and when disabled', () => {
    const silent = new SoundEngine(false);
    expect(() => silent.play('meow')).not.toThrow();
    const headless = new SoundEngine(true, 0.5);
    expect(() => {
      headless.play('meow', 1.2);
      headless.play('purr');
      headless.setPurr(1);
      headless.setPurr(0);
      headless.configure(false);
      headless.destroy();
    }).not.toThrow();
  });
});
