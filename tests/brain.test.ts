import { beforeAll, describe, expect, it } from 'vitest';
import { builtinBehaviors } from '../src/behaviors/builtins';
import { registerBehavior } from '../src/behaviors/registry';
import { PetBrain } from '../src/core/brain';
import { ParticleSystem } from '../src/core/particle-system';
import { PetPhysics } from '../src/core/physics';
import { capturePosition, restorePosition } from '../src/core/pet-position';
import { PropManager } from '../src/core/prop-manager';
import { SoundEngine } from '../src/core/sound';
import { builtinProps } from '../src/props/builtins';
import { registerProp } from '../src/props/registry';
import { catSpecies } from '../src/species/cat';
import { registerPet } from '../src/species/registry';
import type { WorldLayout } from '../src/types';

const cardPlatform = {
  id: 'p1',
  label: '商品卡片',
  element: null,
  y: 200,
  left: 180,
  right: 980,
  isViewportFloor: false,
};
const floor = {
  id: '__floor__',
  label: '屏幕底部',
  element: null,
  y: 720,
  left: 64,
  right: 1216,
  isViewportFloor: true,
};
const layoutWithCard: WorldLayout = {
  viewportWidth: 1280,
  viewportHeight: 720,
  minX: 64,
  maxX: 1216,
  minY: 40,
  platforms: [cardPlatform],
  floor,
  allSurfaces: [cardPlatform, floor],
};
const layoutNoPlatform: WorldLayout = {
  viewportWidth: 1280,
  viewportHeight: 720,
  minX: 64,
  maxX: 1216,
  minY: 40,
  platforms: [],
  floor,
  allSurfaces: [floor],
};

beforeAll(() => {
  builtinBehaviors.forEach(registerBehavior);
  builtinProps.forEach(registerProp);
  registerPet(catSpecies);
});

function createRig(opts?: { hour?: number; sound?: boolean }) {
  const physics = new PetPhysics();
  const particles = new ParticleSystem();
  const props = new PropManager({ enabled: false });
  const sound = new SoundEngine(opts?.sound ?? false);
  const brain = new PetBrain(catSpecies, physics, props, particles, {
    sound,
    circadian: opts?.hour != null,
    getHour: () => opts?.hour ?? 14,
  });
  physics.perch(cardPlatform, 720);
  return { physics, particles, props, sound, brain };
}

function advance(
  rig: ReturnType<typeof createRig>,
  layout: WorldLayout,
  ms: number,
  nowRef: { t: number }
) {
  const dt = 1 / 60;
  const steps = Math.ceil(ms / (dt * 1000));
  const seen = new Set<string>();
  for (let i = 0; i < steps; i++) {
    nowRef.t += dt * 1000;
    const { footingLost } = rig.physics.reconcileWithLayout(layout);
    if (footingLost) rig.brain.onFootingLost(nowRef.t);
    rig.props.step(dt, nowRef.t, layout, false);
    rig.brain.step(dt, nowRef.t, layout);
    const land = rig.physics.step(dt, layout);
    if (land) rig.brain.onLand(land, nowRef.t, layout);
    rig.particles.step(dt);
    seen.add(rig.brain.activity);
  }
  return seen;
}

describe('PetBrain core interactions & physics', () => {
  it('restores a pet relative to a resized perch after platform IDs change', () => {
    const pet = new PetPhysics();
    pet.perch(cardPlatform, 380);
    pet.facing = 1;
    const saved = capturePosition(pet, layoutWithCard);
    const resized = { ...cardPlatform, id: 'new-id', left: 100, right: 500, y: 240 };
    const layout = { ...layoutWithCard, platforms: [resized], allSurfaces: [resized, floor] };
    const restored = new PetPhysics();
    restorePosition(restored, layout, saved);
    expect(restored).toMatchObject({ x: 200, y: 240, facing: 1, groundedSurfaceId: 'new-id' });
  });

  it('falls from the saved coordinates when the original platform is missing', () => {
    const pet = new PetPhysics();
    pet.perch(cardPlatform, 380);
    const restored = new PetPhysics();
    restorePosition(restored, layoutNoPlatform, capturePosition(pet, layoutWithCard));
    expect(restored).toMatchObject({ mode: 'air', x: 380, y: 200, groundedSurfaceId: null });
  });

  it('emits warm-up emotes when affection crosses tiers without leaking across pets', () => {
    const rigA = createRig();
    const rigB = createRig();
    rigA.brain.mood.affection = 0.42;
    rigA.brain.adjustAffection(0.05);
    expect(rigA.particles.particles.some(p => p.kind === 'emote' && p.text === '亲近 +1 ♥')).toBe(true);
    expect(rigB.brain.mood.affection).toBe(0.35);

    rigA.brain.mood.affection = 0.72;
    rigA.brain.adjustAffection(0.05);
    expect(rigA.particles.particles.some(p => p.kind === 'emote' && p.text === '♥♥♥')).toBe(true);
  });

  it('prevents repeated hover re-triggering', () => {
    const rig = createRig();
    let t = 1000;
    let transitions = 0;
    let prev = rig.brain.activity;
    for (let i = 0; i < 20; i++) {
      rig.brain.onHoverEnter(t);
      if (rig.brain.activity !== prev) {
        transitions += 1;
        prev = rig.brain.activity;
      }
      t += 40;
    }
    expect(transitions).toBeLessThanOrEqual(1);
  });

  it('transitions from 6 rapid taps to angry -> cold-war sulk -> petting melts sulk', () => {
    const rig = createRig();
    const now = { t: 2000 };
    for (let i = 0; i < 6; i++) {
      rig.brain.onTap(now.t, layoutWithCard);
      now.t += 60;
    }
    expect(rig.brain.activity).toBe('angry');

    advance(rig, layoutWithCard, 1950, now);
    expect(rig.brain.activity).toBe('sulk');

    for (let i = 0; i < 16; i++) {
      rig.brain.onHoverMove(700 + (i % 2) * 20, now.t, layoutWithCard);
      now.t += 45;
    }
    expect(rig.brain.activity).toBe('purr');
  });

  it('drops to viewport bottom when platform disappears with dual safe/dizzy landing outcomes', () => {
    let sawSafe = false;
    let sawCrash = false;

    for (let trial = 0; trial < 25 && !(sawSafe && sawCrash); trial++) {
      const rig = createRig();
      const now = { t: 1000 };
      const seen = advance(rig, layoutNoPlatform, 2600, now);
      expect(rig.physics.y).toBe(720);
      expect(rig.physics.groundedSurfaceId).toBe('__floor__');
      if (seen.has('dizzy')) {
        sawCrash = true;
        expect(seen.has('sit')).toBe(true);
      } else {
        sawSafe = true;
      }
    }

    expect(sawSafe).toBe(true);
    expect(sawCrash).toBe(true);
  });

  it('executes zoomies and brakes into calm save-face sit', () => {
    const rig = createRig();
    const now = { t: 1000 };
    expect(rig.brain.triggerBehavior('zoomies', layoutWithCard, now.t)).toBe(true);
    const seen = advance(rig, layoutWithCard, 4000, now);
    expect(seen.has('zoomies')).toBe(true);
    expect(seen.has('sit')).toBe(true);
  });

  it('emits colorful confetti on react("celebrate")', () => {
    const rig = createRig();
    rig.brain.react('celebrate', undefined, 1000);
    expect(rig.brain.activity).toBe('celebrate');
    expect(rig.particles.particles.some(p => p.kind === 'confetti')).toBe(true);
  });

  it('applies circadian late-night drowsiness boost after 23:00', () => {
    const rig = createRig({ hour: 23 });
    const now = { t: 1000 };
    expect(rig.brain.triggerBehavior('nod-off', layoutWithCard, now.t)).toBe(true);
    advance(rig, layoutWithCard, 4200, now);
    const hasNightEmote = rig.particles.particles.some(
      p => p.kind === 'emote' && catSpecies.personality.emotes.lateNight.includes(p.text ?? '')
    );
    expect(hasNightEmote).toBe(true);
  });

  it('only tracks cursor with gaze during cursor-driven behaviors, not while idle', () => {
    const rig = createRig();
    const now = { t: 1000 };
    rig.physics.facing = -1;

    // While idle, moving cursor nearby should not force eye tracking
    rig.brain.onPointerTrack(rig.physics.x + 120, rig.physics.y - 20, now.t);
    rig.brain.step(1 / 60, now.t, layoutWithCard);
    expect(rig.brain.gaze).toBe(0);

    // During a cursor-driven behavior (seek-attention), pet looks toward cursor
    now.t += 100;
    rig.brain.enter('seek-attention', 2000, now.t, { force: true });
    rig.brain.step(1 / 60, now.t, layoutWithCard);
    expect(rig.brain.gaze).toBe(1);
  });

  it('triggers teaser-wand cursor pounce when wiggling cursor nearby', () => {
    const rig = createRig();
    const now = { t: 1000 };
    // Prime lastLayout
    rig.brain.step(1 / 60, now.t, layoutWithCard);

    const baseX = rig.physics.x - 130;
    const baseY = rig.physics.y - 30;
    const wiggleOffsets = [0, -35, 35, -35, 35, -30];
    for (const dx of wiggleOffsets) {
      now.t += 60;
      rig.brain.onPointerTrack(baseX + dx, baseY, now.t);
    }

    expect(rig.brain.activity).toBe('crouch-prop');
    const seen = advance(rig, layoutWithCard, 900, now);
    expect(seen.has('pounce-prop')).toBe(true);
  });

  it('watches a still wand, disengages, then responds to renewed movement', () => {
    const rig = createRig();
    const now = { t: 1000 };
    const wand = rig.props.spawn(layoutWithCard, 'wand')!;
    const x = rig.physics.x + 16;
    const y = rig.physics.y - 38;
    rig.props.dragTo(wand, x, y, now.t);
    advance(rig, layoutWithCard, 300, now);
    expect(rig.brain.resolveVisual(now.t).pose).toBe('swat');
    advance(rig, layoutWithCard, 900, now);
    expect(rig.brain.activity).toBe('idle-stand');
    rig.props.dragTo(wand, x + 2, y, now.t);
    advance(rig, layoutWithCard, 2200, now);
    expect(rig.brain.propScores.play).toBeLessThan(rig.brain.propScores.leave);
    expect(rig.brain.activity).toBe('sit');
    rig.props.dragTo(wand, x + 12, y, now.t);
    advance(rig, layoutWithCard, 300, now);
    expect(rig.brain.resolveVisual(now.t).pose).toBe('swat');
  });

  it('resolves a released wand after a held crouch and completes the normal bat', () => {
    const rig = createRig();
    const now = { t: 1000 };
    const wand = rig.props.spawn(layoutWithCard, 'wand')!;
    rig.props.dragTo(wand, rig.physics.x, rig.physics.y - 30, now.t);
    advance(rig, layoutWithCard, 300, now);
    wand.phase = 'grounded';
    wand.surfaceId = cardPlatform.id;
    wand.y = cardPlatform.y;
    advance(rig, layoutWithCard, 900, now);
    expect(wand.bats).toBeGreaterThan(0);
  });

  it('chooses nearby food over a stale held wand and sleeps through an available toy', () => {
    const rig = createRig();
    const now = { t: 1000 };
    rig.brain.mood.energy = 0.25;
    const wand = rig.props.spawn(layoutWithCard, 'wand')!;
    rig.props.dragTo(wand, rig.physics.x, rig.physics.y - 250, now.t);
    const fish = rig.props.spawn(layoutWithCard, 'fish', rig.physics.x)!;
    fish.phase = 'grounded';
    fish.surfaceId = cardPlatform.id;
    fish.y = cardPlatform.y;
    advance(rig, layoutWithCard, 1800, now);
    expect(fish.phase).toBe('consumed');
    const activities = advance(rig, layoutWithCard, 11000, now);
    expect(activities.has('sleep')).toBe(true);
    expect(rig.brain.mood.energy).toBeGreaterThan(0.4);
  });

  it('rests after sustained play and can approach the moving wand again after sleep', () => {
    const rig = createRig();
    const now = { t: 1000 };
    const wand = rig.props.spawn(layoutWithCard, 'wand')!;
    let slept = false;
    let resumed = false;
    for (let i = 0; i < 240; i++) {
      rig.props.dragTo(wand, rig.physics.x + (i % 2 ? 14 : -14), rig.physics.y - 36, now.t);
      const activities = advance(rig, layoutWithCard, 250, now);
      if (slept && activities.has('crouch-prop')) resumed = true;
      if (activities.has('sleep')) slept = true;
    }
    expect(slept).toBe(true);
    expect(resumed).toBe(true);
  });

  it('flips cat head vertically in belly-up pose so ears rest on the ground', () => {
    const belly = catSpecies.frames.belly!;
    const happy = catSpecies.frames.happy!;
    // In upright happy pose, ears are near top of head; in belly pose, head is flipped so top of head region is chin/open
    expect(belly).not.toEqual(happy);
    // Bottom row of head region (y = 17, x = 2..13) should contain ear/outline pixels from flipped head
    const bottomHeadSlice = belly[17].slice(2, 14);
    expect(bottomHeadSlice.replace(/\./g, '').length).toBeGreaterThan(0);
  });

  it('moves horizontally during wander instead of walking in place, and respects custom durations', () => {
    const physics = new PetPhysics();
    const props = new PropManager();
    const particles = new ParticleSystem();
    const brain = new PetBrain(catSpecies, physics, props, particles, {
      durations: { stretch: 4200 },
    });
    physics.perch(cardPlatform, 400);
    const rig = { physics, props, particles, brain };
    const now = { t: 1000 };

    brain.enter('stretch', 1400, now.t, { force: true });
    expect(brain.slotUntil - brain.slotStartedAt).toBe(4200);

    const startX = physics.x;
    brain.triggerBehavior('wander', layoutWithCard, now.t);
    advance(rig, layoutWithCard, 600, now);
    expect(Math.abs(physics.x - startX)).toBeGreaterThan(15);
  });

  it('scales sustained durations and walk pace by speed while keeping snappy reactions crisp', () => {
    const slowPhysics = new PetPhysics();
    const slowBrain = new PetBrain(catSpecies, slowPhysics, new PropManager(), new ParticleSystem(), { speed: 0.5 });
    slowPhysics.perch(cardPlatform, 400);

    // Calm/sustained activity duration doubles at speed 0.5
    slowBrain.enter('sit', 3000, 1000, { force: true });
    expect(slowBrain.slotUntil - slowBrain.slotStartedAt).toBe(6000);

    // Snappy reaction stays crisp and unstretched
    slowBrain.enter('boing', 520, 1000, { force: true });
    expect(slowBrain.slotUntil - slowBrain.slotStartedAt).toBe(520);
  });

  it('triggers knead (4-frame), shake-off, and scratch-ear behaviors with expressive poses', () => {
    const rig = createRig();
    const now = { t: 1000 };

    expect(rig.brain.triggerBehavior('knead', layoutWithCard, now.t)).toBe(true);
    expect(rig.brain.activity).toBe('knead');
    const kneadPoses = new Set<string>();
    for (let i = 0; i < 16; i++) {
      now.t += 220;
      rig.brain.step(1 / 60, now.t, layoutWithCard);
      kneadPoses.add(rig.brain.resolveVisual(now.t).pose);
    }
    expect(kneadPoses.has('knead1')).toBe(true);
    expect(kneadPoses.has('knead2')).toBe(true);
    expect(kneadPoses.has('knead3')).toBe(true);
    expect(kneadPoses.has('knead4')).toBe(true);

    expect(rig.brain.triggerBehavior('scratch-ear', layoutWithCard, now.t)).toBe(true);
    expect(rig.brain.activity).toBe('scratch-ear');
    const scratchPoses = new Set<string>();
    for (let i = 0; i < 12; i++) {
      now.t += 110;
      rig.brain.step(1 / 60, now.t, layoutWithCard);
      scratchPoses.add(rig.brain.resolveVisual(now.t).pose);
    }
    expect(scratchPoses.has('scratch1')).toBe(true);
    expect(scratchPoses.has('scratch2')).toBe(true);
    expect(scratchPoses.has('scratch3')).toBe(true);

    expect(rig.brain.triggerBehavior('shake-off', layoutWithCard, now.t)).toBe(true);
    expect(rig.brain.activity).toBe('shake-off');
    const shakePoses = new Set<string>();
    for (let i = 0; i < 24; i++) {
      now.t += 55;
      rig.brain.step(0.055, now.t, layoutWithCard);
      shakePoses.add(rig.brain.resolveVisual(now.t).pose);
    }
    expect(shakePoses.has('shake1')).toBe(true);
    expect(shakePoses.has('shake2')).toBe(true);
    expect(shakePoses.has('shake3')).toBe(true);
  });

  it('transitions held drag smoothly from brief startle to steady limp hang without 2-frame ping-pong', () => {
    const rig = createRig();
    const now = { t: 1000 };
    rig.physics.mode = 'held';
    rig.brain.onDragStart(now.t);
    expect(rig.brain.resolveVisual(now.t + 100).pose).toBe('held1');

    // Rapid downward drag stretches the cat vertically and tilts horizontally
    rig.brain.onDragMove(320, 260);
    expect(rig.physics.squash.target).toBeGreaterThan(1.1);
    expect(Math.abs(rig.physics.tilt.target)).toBeGreaterThan(5);

    // After initial startle window, holding settles steadily in held2 (no back-and-forth flicker)
    const steadyPoses = new Set<string>();
    for (let i = 0; i < 10; i++) {
      now.t += 180;
      rig.brain.step(1 / 60, now.t, layoutWithCard);
      if (now.t - 1000 >= 450) {
        steadyPoses.add(rig.brain.resolveVisual(now.t).pose);
      }
    }
    expect(rig.physics.squash.target).toBeGreaterThan(1.1);
    expect([...steadyPoses]).toEqual(['held2']);
  });

  it('cycles smoothly through all 6 walk frames during wander', () => {
    const rig = createRig();
    const now = { t: 1000 };
    expect(rig.brain.triggerBehavior('wander', layoutWithCard, now.t)).toBe(true);
    // The walk cycle follows distance travelled (no foot sliding), so the body has to actually move
    const poses = new Set<string>();
    for (let i = 0; i < 18; i++) {
      advance(rig, layoutWithCard, 55, now);
      if (rig.brain.activity === 'wander') poses.add(rig.brain.resolveVisual(now.t).pose);
    }
    for (const expected of ['walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6']) {
      expect(poses.has(expected)).toBe(true);
    }
  });

  it('interrupts active prop-chasing walk immediately when triggerBehavior is called, while newly dropped props can interrupt long sunbathe', () => {
    const rig = createRig();
    const now = { t: 1000 };
    const yarn = rig.props.spawn(layoutWithCard, 'yarn', rig.physics.x - 240)!;
    yarn.phase = 'grounded';
    yarn.surfaceId = cardPlatform.id;
    yarn.y = cardPlatform.y;

    // Cat starts walking toward the grounded yarn
    advance(rig, layoutWithCard, 200, now);
    expect(rig.brain.activity).toBe('chase-prop');

    // User clicks an action button: knead must take over immediately without old yarn hijacking it back
    expect(rig.brain.triggerBehavior('knead', layoutWithCard, now.t)).toBe(true);
    advance(rig, layoutWithCard, 400, now);
    expect(rig.brain.activity).toBe('knead');

    // Long sunbathe (26~40s) stays cozy until a NEW prop arrives to interrupt it
    expect(rig.brain.triggerBehavior('sunbathe', layoutWithCard, now.t)).toBe(true);
    expect(rig.brain.slotUntil - rig.brain.slotStartedAt).toBeGreaterThanOrEqual(25000);
    advance(rig, layoutWithCard, 500, now);
    expect(rig.brain.activity).toBe('sunbathe');

    const freshFish = rig.props.spawn(layoutWithCard, 'fish', rig.physics.x - 100)!;
    freshFish.phase = 'grounded';
    freshFish.surfaceId = cardPlatform.id;
    freshFish.y = cardPlatform.y;
    advance(rig, layoutWithCard, 200, now);
    expect(rig.brain.activity).not.toBe('sunbathe');
  });

  it('plays multi-stage yawn and long sunbathe without removed ekekek behavior', () => {
    const rig = createRig();
    const now = { t: 1000 };

    expect(rig.brain.triggerBehavior('ekekek', layoutWithCard, now.t)).toBe(false);

    expect(rig.brain.triggerBehavior('yawn', layoutWithCard, now.t)).toBe(true);
    const yawnPoses = new Set<string>();
    for (let i = 0; i < 45; i++) {
      now.t += 90;
      rig.brain.step(0.09, now.t, layoutWithCard);
      yawnPoses.add(rig.brain.resolveVisual(now.t).pose);
    }
    expect(yawnPoses.has('yawn1')).toBe(true);
    expect(yawnPoses.has('yawn2')).toBe(true);

    expect(rig.brain.triggerBehavior('sunbathe', layoutWithCard, now.t)).toBe(true);
    const sunPoses = new Set<string>();
    for (let i = 0; i < 50; i++) {
      now.t += 180;
      rig.brain.step(0.18, now.t, layoutWithCard);
      sunPoses.add(rig.brain.resolveVisual(now.t).pose);
    }
    expect(sunPoses.has('sunbathe1')).toBe(true);
    expect(sunPoses.has('sunbathe2')).toBe(true);
    expect(sunPoses.has('sunbathe3')).toBe(true);
    expect(sunPoses.has('sunbathe4')).toBe(true);

    // Idle sit & rest (loaf) tail waves must each cycle across >= 4 distinct poses
    rig.brain.enter('sit', 12000, now.t, { force: true });
    const sitPoses = new Set<string>();
    for (let i = 0; i < 48; i++) {
      now.t += 100;
      sitPoses.add(rig.brain.resolveVisual(now.t).pose);
    }
    expect(sitPoses.has('sit')).toBe(true);
    expect(sitPoses.has('sitSway')).toBe(true);
    expect(sitPoses.has('sitSway2')).toBe(true);
    expect(sitPoses.has('sitSway3')).toBe(true);

    rig.brain.enter('rest', 12000, now.t, { force: true });
    const loafPoses = new Set<string>();
    for (let i = 0; i < 52; i++) {
      now.t += 100;
      loafPoses.add(rig.brain.resolveVisual(now.t).pose);
    }
    expect(loafPoses.has('loaf')).toBe(true);
    expect(loafPoses.has('loafSway')).toBe(true);
    expect(loafPoses.has('loafSway2')).toBe(true);
    expect(loafPoses.has('loafSway3')).toBe(true);
  });

  it('falls naturally without teleporting to floor when hiding a shelf with active props or mid-jump', () => {
    // Case A: hiding shelf while chasing a prop must NOT snap physics.y to floor during coyote hover
    const rigA = createRig();
    const nowA = { t: 1000 };
    const yarn = rigA.props.spawn(layoutWithCard, 'yarn', rigA.physics.x - 180)!;
    yarn.phase = 'grounded';
    yarn.surfaceId = cardPlatform.id;
    yarn.y = cardPlatform.y;
    advance(rigA, layoutWithCard, 120, nowA);
    expect(rigA.brain.activity).toBe('chase-prop');
    expect(rigA.physics.y).toBe(cardPlatform.y);

    // Shelf disappears! Over the next 150ms (coyote hover), pet must remain near y=200, NOT jump to y=720
    advance(rigA, layoutNoPlatform, 150, nowA);
    expect(rigA.physics.y).toBeLessThan(260);
    // And after gravity completes, it lands smoothly on the floor (not teleported in 1 frame)
    let landedOnFloor = false;
    for (let i = 0; i < 120; i++) {
      advance(rigA, layoutNoPlatform, 20, nowA);
      if (rigA.physics.groundedSurfaceId === floor.id && rigA.physics.y === floor.y) {
        landedOnFloor = true;
        break;
      }
    }
    expect(landedOnFloor).toBe(true);

    // Case B: hiding target shelf mid-jump (arc mode) must fall smoothly instead of teleporting to floor
    const rigB = createRig();
    const nowB = { t: 1000 };
    rigB.physics.perch(floor, 420);
    rigB.physics.launchArcJump(cardPlatform, 460, false, 1);
    // Advance until just past arc completion with cardPlatform removed
    const dt = 1 / 60;
    let sawMidAirFallAfterArc = false;
    for (let i = 0; i < 65; i++) {
      nowB.t += dt * 1000;
      rigB.physics.step(dt, layoutNoPlatform);
      if (rigB.physics.mode === 'air' && rigB.physics.y < 420) {
        sawMidAirFallAfterArc = true;
        break;
      }
    }
    expect(sawMidAirFallAfterArc).toBe(true);
  });

  it('keeps yawn grounded at the butt and all non-boxPeek poses as single connected silhouettes', () => {
    for (const [pose, grid] of Object.entries(catSpecies.frames)) {
      if (!grid || pose === 'boxPeek') continue;
      const h = grid.length;
      const w = grid[0].length;
      const visited = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
      let comps = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (grid[y][x] !== '.' && !visited[y][x]) {
            comps++;
            const q: Array<[number, number]> = [[x, y]];
            visited[y][x] = true;
            while (q.length) {
              const [cx, cy] = q.shift()!;
              for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nx = cx + dx;
                const ny = cy + dy;
                if (nx >= 0 && nx < w && ny >= 0 && ny < h && !visited[ny][nx] && grid[ny][nx] !== '.') {
                  visited[ny][nx] = true;
                  q.push([nx, ny]);
                }
              }
            }
          }
        }
      }
      expect(comps, `pose "${pose}" should be 1 connected silhouette`).toBe(1);
    }

    // Yawn poses must keep both front legs (flush at x=12) AND rounded seated butt grounded on row 17
    for (const pose of ['yawn1', 'yawn2'] as const) {
      const bottom = catSpecies.frames[pose]![17];
      expect(bottom.slice(12, 21)).toBe('ooooooooo');
      // No stray front-leg pixel sticking out to the left at x=11
      expect(bottom[11]).toBe('.');
    }
  });

  it('keeps beg removed, plays slower sneeze, and runs multi-minute curl-ball with probabilistic disturbance', () => {
    const rig = createRig();
    const now = { t: 1000 };

    // Beg stays removed (grooming is back as a need-driven cat behavior, covered in lifelike.test.ts)
    expect(rig.brain.triggerBehavior('beg', layoutWithCard, now.t)).toBe(false);

    // Sneeze is unhurried (3600ms) and cycles through inhale -> deep inhale -> explosive recoil
    expect(rig.brain.triggerBehavior('sneeze', layoutWithCard, now.t)).toBe(true);
    expect(rig.brain.slotUntil - rig.brain.slotStartedAt).toBe(3600);
    const sneezePoses = new Set<string>();
    for (let i = 0; i < 40; i++) {
      now.t += 90;
      rig.brain.step(0.09, now.t, layoutWithCard);
      sneezePoses.add(rig.brain.resolveVisual(now.t).pose);
    }
    expect(sneezePoses.has('sneeze1')).toBe(true);
    expect(sneezePoses.has('sneeze2')).toBe(true);
    expect(sneezePoses.has('sneeze3')).toBe(true);

    // Curl-ball lasts 3~6 minutes (>= 180s) and visits all 3 gentle breathing/tail-curl frames
    expect(rig.brain.triggerBehavior('curl-ball', layoutWithCard, now.t)).toBe(true);
    expect(rig.brain.slotUntil - rig.brain.slotStartedAt).toBeGreaterThanOrEqual(180_000);
    const curlPoses = new Set<string>();
    for (let i = 0; i < 45; i++) {
      now.t += 200;
      rig.brain.step(0.2, now.t, layoutWithCard);
      curlPoses.add(rig.brain.resolveVisual(now.t).pose);
    }
    expect(curlPoses.has('curl1')).toBe(true);
    expect(curlPoses.has('curl2')).toBe(true);
    expect(curlPoses.has('curl3')).toBe(true);

    // Probabilistic disturbance: a fresh toy or tap sometimes wakes the curled cat and sometimes gets slept through
    let sawSleptThrough = false;
    let sawWokeUp = false;
    for (let trial = 0; trial < 35 && !(sawSleptThrough && sawWokeUp); trial++) {
      const r = createRig();
      const clock = { t: 1000 };
      expect(r.brain.triggerBehavior('curl-ball', layoutWithCard, clock.t)).toBe(true);
      const yarn = r.props.spawn(layoutWithCard, 'yarn', r.physics.x - 90)!;
      yarn.phase = 'grounded';
      yarn.surfaceId = cardPlatform.id;
      yarn.y = cardPlatform.y;
      advance(r, layoutWithCard, 250, clock);
      if (r.brain.activity === 'curl-ball') sawSleptThrough = true;
      else sawWokeUp = true;
    }
    expect(sawSleptThrough).toBe(true);
    expect(sawWokeUp).toBe(true);
  });

  it('hops into a cardboard box shelter and pops out when user pokes the box', () => {
    const rig = createRig();
    const now = { t: 1000 };
    const box = rig.props.spawn(layoutWithCard, 'box', rig.physics.x + 12)!;
    box.phase = 'grounded';
    box.surfaceId = cardPlatform.id;
    box.y = cardPlatform.y;

    const seen = advance(rig, layoutWithCard, 600, now);
    expect(seen.has('box-hide')).toBe(true);
    expect(rig.brain.resolveVisual(now.t).pose).toBe('boxPeek');

    expect(rig.brain.onShelterPoke(box.uid, now.t)).toBe(true);
    expect(rig.brain.activity).toBe('boing');
    expect(box.phase).toBe('consumed');
  });

  it('nudges a water cup toward the platform edge until it tumbles off and shatters', () => {
    const rig = createRig();
    const now = { t: 1000 };
    rig.physics.perch(cardPlatform, cardPlatform.right - 120);
    const cup = rig.props.spawn(layoutWithCard, 'cup', cardPlatform.right - 60)!;
    cup.phase = 'grounded';
    cup.surfaceId = cardPlatform.id;
    cup.y = cardPlatform.y;

    let shattered = false;
    for (let i = 0; i < 360; i++) {
      now.t += 1000 / 60;
      rig.props.step(1 / 60, now.t, layoutWithCard, false, {
        onShatter() {
          shattered = true;
        },
      });
      rig.brain.step(1 / 60, now.t, layoutWithCard);
      const land = rig.physics.step(1 / 60, layoutWithCard);
      if (land) rig.brain.onLand(land, now.t, layoutWithCard);
    }
    expect(shattered).toBe(true);
  });
});
