import { beforeAll, describe, expect, it } from 'vitest';
import { builtinBehaviors } from '../src/behaviors/builtins';
import { registerBehavior, resolveSpeciesBehaviors } from '../src/behaviors/registry';
import { PetBrain } from '../src/core/brain';
import { ParticleSystem } from '../src/core/particle-system';
import { PetPhysics } from '../src/core/physics';
import { PropManager } from '../src/core/prop-manager';
import { builtinProps } from '../src/props/builtins';
import { registerProp } from '../src/props/registry';
import { catSpecies } from '../src/species/cat';
import { catSkins } from '../src/species/cat-skins';
import { dog } from '../src/species/dog';
import {
  definePet,
  listSkinsForSpecies,
  registerPet,
  resolveSpeciesAndSkin,
} from '../src/species/registry';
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

beforeAll(() => {
  builtinBehaviors.forEach(registerBehavior);
  builtinProps.forEach(registerProp);
  registerPet(catSpecies);
});

function createRig(species = catSpecies, startX = 720) {
  const physics = new PetPhysics();
  const particles = new ParticleSystem();
  const props = new PropManager({ enabled: false });
  const brain = new PetBrain(species, physics, props, particles);
  physics.perch(cardPlatform, startX);
  return { physics, particles, props, brain };
}

function advance(
  rig: ReturnType<typeof createRig>,
  ms: number,
  nowRef: { t: number },
  events?: Parameters<PropManager['step']>[4]
) {
  const dt = 1 / 60;
  const steps = Math.ceil(ms / (dt * 1000));
  const seen = new Set<string>();
  for (let i = 0; i < steps; i++) {
    nowRef.t += dt * 1000;
    rig.props.step(dt, nowRef.t, layoutWithCard, false, events);
    rig.brain.step(dt, nowRef.t, layoutWithCard);
    const land = rig.physics.step(dt, layoutWithCard);
    if (land) rig.brain.onLand(land, nowRef.t, layoutWithCard);
    rig.particles.step(dt);
    seen.add(rig.brain.activity);
  }
  return seen;
}

describe('Props, Skins & Distinct Species Interactions', () => {
  it('cat chases wand, bats it, and paw-swats it physically off-screen', () => {
    const rig = createRig(catSpecies);
    const now = { t: 1000 };
    const removed: Array<{ id: string; reason: string }> = [];
    rig.props.spawn(layoutWithCard, 'wand', 460);
    advance(rig, 14000, now, {
      onRemoved: (p, reason) => removed.push({ id: p.def.id, reason }),
    });
    expect(removed).toEqual([{ id: 'wand', reason: 'swatted' }]);
    expect(rig.props.props.length).toBe(0);
  });

  it('cat eats dried fish bite-by-bite with crumbs and boosts affection', () => {
    const rig = createRig(catSpecies);
    const now = { t: 1000 };
    const startAff = rig.brain.mood.affection;
    const removed: Array<{ id: string; reason: string }> = [];
    rig.props.spawn(layoutWithCard, 'fish', 540);
    advance(rig, 7500, now, {
      onRemoved: (p, reason) => removed.push({ id: p.def.id, reason }),
    });
    expect(removed).toEqual([{ id: 'fish', reason: 'eaten' }]);
    expect(rig.brain.mood.affection).toBeGreaterThan(startAff);
  });

  it('head-bonk from a falling prop triggers bonk and immediate angry swat', () => {
    const rig = createRig(catSpecies, 500);
    const now = { t: 1000 };
    const removed: Array<{ id: string; reason: string }> = [];
    rig.props.spawn(layoutWithCard, 'paper', 500);
    const seen = advance(rig, 3500, now, {
      onRemoved: (p, reason) => removed.push({ id: p.def.id, reason }),
    });
    expect(seen.has('bonk')).toBe(true);
    expect(removed).toEqual([{ id: 'paper', reason: 'swatted' }]);
  });

  it('dog has distinct non-reskin interactions: happy-spin, instant belly, tail-chase, fetch-prop', () => {
    const rig = createRig(dog, 760);
    const now = { t: 1000 };
    const ids = resolveSpeciesBehaviors(dog).map(b => b.id);
    expect(ids).toContain('tail-chase');
    expect(ids).not.toContain('phantom-hunt');

    // 3 rapid taps -> happy-spin
    rig.brain.onTap(now.t, layoutWithCard);
    now.t += 60;
    rig.brain.onTap(now.t, layoutWithCard);
    now.t += 60;
    rig.brain.onTap(now.t, layoutWithCard);
    expect(rig.brain.activity).toBe('happy-spin');
    advance(rig, 1300, now);

    // Petting -> instant belly roll
    for (let i = 0; i < 16; i++) {
      rig.brain.onHoverMove(700 + (i % 2) * 20, now.t, layoutWithCard);
      now.t += 45;
    }
    expect(rig.brain.activity).toBe('belly-trap');

    // Prop drop -> dog fetches toy back toward cursor
    rig.brain.onPointerTrack(300, 200, now.t);
    rig.props.spawn(layoutWithCard, 'yarn', 640);
    const seen = advance(rig, 5000, now);
    expect(seen.has('fetch-prop')).toBe(true);
  });

  it('keeps species and skin cleanly decoupled (8 cat skins + 3 dog skins)', () => {
    const skins = listSkinsForSpecies(catSpecies);
    expect(skins.length).toBe(8);
    expect(Object.keys(catSkins)).toEqual(
      expect.arrayContaining([
        'tuxedo',
        'orange',
        'calico',
        'siamese-seal',
        'siamese-blue',
        'black',
        'silver',
        'ragdoll',
      ])
    );

    const siamese = resolveSpeciesAndSkin('cat', 'siamese-seal');
    expect(siamese?.species.id).toBe('cat');
    expect(siamese?.skin?.id).toBe('siamese-seal');

    const tricolorDog = resolveSpeciesAndSkin(dog, 'tricolor');
    expect(tricolorDog?.species.id).toBe('dog');
    expect(tricolorDog?.skin?.id).toBe('tricolor');
    expect(listSkinsForSpecies(dog).length).toBe(3);

    // Incompatible skin ID safely falls back to the species' defaultSkin
    const fallbackDog = resolveSpeciesAndSkin(dog, 'siamese-seal');
    expect(fallbackDog?.species.id).toBe('dog');
    expect(fallbackDog?.skin?.id).toBe('golden');
  });

  it('supports more than 3 simultaneous manual props via maxTotal (default 12)', () => {
    const props = new PropManager({ enabled: false });
    for (let i = 0; i < 6; i++) {
      expect(props.spawn(layoutWithCard, 'yarn', 300 + i * 40)).not.toBeNull();
    }
    expect(props.props.length).toBe(6);

    const capped = new PropManager({ enabled: false, maxTotal: 2 });
    expect(capped.spawn(layoutWithCard, 'yarn', 300)).not.toBeNull();
    expect(capped.spawn(layoutWithCard, 'paper', 350)).not.toBeNull();
    expect(capped.spawn(layoutWithCard, 'fish', 400)).toBeNull();
  });

  it('validates species profile and temperament bounds in definePet', () => {
    expect(() =>
      definePet({ ...catSpecies, id: 'bad', profile: { summary: '', bio: '', traits: [] } })
    ).toThrow(/profile\.bio/);

    expect(() =>
      definePet({ ...catSpecies, id: 'bad2', temperament: { ...catSpecies.temperament, chaos: 1.5 } })
    ).toThrow(/temperament\.chaos/);
  });
});
