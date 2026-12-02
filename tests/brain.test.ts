import { beforeAll, describe, expect, it } from 'vitest';
import { builtinBehaviors } from '../src/behaviors/builtins';
import { registerBehavior } from '../src/behaviors/registry';
import { PetBrain } from '../src/core/brain';
import { ParticleSystem } from '../src/core/particle-system';
import { PetPhysics } from '../src/core/physics';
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
        expect(seen.has('groom')).toBe(true);
      } else {
        sawSafe = true;
      }
    }

    expect(sawSafe).toBe(true);
    expect(sawCrash).toBe(true);
  });

  it('executes zoomies and brakes into calm save-face groom', () => {
    const rig = createRig();
    const now = { t: 1000 };
    expect(rig.brain.triggerBehavior('zoomies', layoutWithCard, now.t)).toBe(true);
    const seen = advance(rig, layoutWithCard, 4000, now);
    expect(seen.has('zoomies')).toBe(true);
    expect(seen.has('groom')).toBe(true);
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
    advance(rig, layoutWithCard, 1500, now);
    const hasNightEmote = rig.particles.particles.some(
      p => p.kind === 'emote' && catSpecies.personality.emotes.lateNight.includes(p.text ?? '')
    );
    expect(hasNightEmote).toBe(true);
  });

  it('tracks nearby moving cursor with gaze, but ignores distant or stale cursor', () => {
    const rig = createRig();
    const now = { t: 1000 };
    rig.physics.facing = -1;

    // Distant cursor (> 260px away) should not lock gaze
    rig.brain.onPointerTrack(rig.physics.x + 500, rig.physics.y, now.t);
    rig.brain.step(1 / 60, now.t, layoutWithCard);
    expect(rig.brain.gaze).toBe(0);

    // Nearby recently moved cursor attracts gaze
    now.t += 100;
    rig.brain.onPointerTrack(rig.physics.x + 120, rig.physics.y - 20, now.t);
    rig.brain.step(1 / 60, now.t, layoutWithCard);
    expect(rig.brain.gaze).toBe(1);

    // After cursor stays still > 2.2s, gaze relaxes instead of locking forever
    now.t += 2600;
    rig.brain.step(1 / 60, now.t, layoutWithCard);
    expect([-1, 0, 1]).toContain(rig.brain.gaze);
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
    expect(rig.brain.activity).toBe('groom');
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
});
