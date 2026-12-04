import { beforeAll, describe, expect, it } from 'vitest';
import { builtinBehaviors } from '../src/behaviors/builtins';
import { defineBehavior, registerBehavior, resolveSpeciesBehaviors } from '../src/behaviors/registry';
import { createBehaviorMemory, rememberActivity, scoreBehaviors } from '../src/core/behavior-selector';
import { expressPurr, expressSpine, expressTail } from '../src/core/body-language';
import { PetBrain } from '../src/core/brain';
import { DriveSystem } from '../src/core/drives';
import { ParticleSystem } from '../src/core/particle-system';
import { PetPhysics } from '../src/core/physics';
import { PropManager } from '../src/core/prop-manager';
import { SoundEngine } from '../src/core/sound';
import { speciesTraits } from '../src/core/species-traits';
import { createPet } from '../src/create-pet';
import { builtinProps } from '../src/props/builtins';
import { registerProp } from '../src/props/registry';
import { resolveAvailablePose } from '../src/render/pixel-composer';
import { postureLevel } from '../src/render/posture';
import { createRigRecorder } from '../src/render/rig-recorder';
import { catSpecies } from '../src/species/cat';
import { dog } from '../src/species/dog';
import { felineVoice } from '../src/species/feline';
import { auditSpecies, createEmotes, definePet, registerPet } from '../src/species/registry';
import type {
  BodyLanguageInput,
  PetMoodState,
  PetSpeciesDefinition,
  PixelGrid,
  SoundRecipe,
  WorldLayout,
} from '../src/types';

/**
 * The species contract, exercised by an animal the core has never heard of:
 * "Pebble", a tail-less 12x8 critter with six frames, an activity, a voice and hours of its own.
 * Everything below must work without a single line of core code knowing about it.
 */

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

const STAND: PixelGrid = [
  '............',
  '...oooooo...',
  '..obbbbbbo..',
  '.obbebbbbbo.',
  '.obbbbbbbbo.',
  '.obbbbbbbbo.',
  '..oooooooo..',
  '..o..o..o...',
];
const withFeet = (feet: string): PixelGrid => [...STAND.slice(0, 7), feet];
const WALK1 = withFeet('.o..o..o....');
const WALK2 = withFeet('...o..o..o..');
const SLEEP: PixelGrid = [
  '............',
  '............',
  '............',
  '..oooooooo..',
  '.obbbbbbbbo.',
  '.obbobbbbbo.',
  '.obbbbbbbbo.',
  '..oooooooo..',
];
const WHEEL1 = withFeet('o...o...o...');
const WHEEL2 = withFeet('..o...o...o.');

let squeaks = 0;
const squeak: SoundRecipe = (s, vol) => {
  squeaks++;
  s.tone({ type: 'triangle', from: s.vary(2400, 0.05), to: 3100, duration: 0.06, gain: vol * 0.2 });
};

const wheelRun = defineBehavior({
  id: 'wheel-run',
  label: '跑轮',
  activity: 'wheel-run',
  tags: ['play', 'exertion', 'sprint', 'eyes-ahead'],
  tempo: 'active',
  relieves: { boredom: 0.9 },
  weight: ctx => 0.4 + ctx.mood.boredom,
  enter(ctx) {
    ctx.startActivity('wheel-run', 4000, { priority: 1, force: true });
    ctx.emitEmote('squeak', '#d69049');
    ctx.playSound('squeak');
  },
  resolveVisual: (_ctx, elapsed) => ({ pose: Math.floor(elapsed / 90) % 2 ? 'wheel2' : 'wheel1' }),
});

const profile = { summary: '一颗会跑轮的小石头', bio: '用来验证物种契约的极简小动物。', traits: ['夜行', '跑轮'] };
const temperament = { aloofness: 0.2, chaos: 0.5, playfulness: 0.8, laziness: 0.3, pride: 0.1 };
const palette = { o: '#3a3028', b: '#d8b98a', e: '#1c1612' };
const personality = (emotes = createEmotes()) => ({
  walkSpeed: 30,
  chaseSpeed: 60,
  jumpSpeed: 300,
  bounce: { stiffness: 320, damping: 12 },
  annoyanceThreshold: 5,
  swatToysOffLedge: false,
  emotes,
});

const pebble: PetSpeciesDefinition = definePet({
  id: 'pebble',
  name: '小石头',
  profile,
  temperament,
  grid: { width: 12, height: 8 },
  pixelSize: 4,
  footBaseline: 8,
  palette,
  frames: { stand: STAND, walk1: WALK1, walk2: WALK2, sleep: SLEEP, wheel1: WHEEL1, wheel2: WHEEL2 },
  personality: personality(createEmotes({ greet: ['吱!'], squeak: ['吱吱!'] })),
  behaviors: { extra: [wheelRun], disable: ['sunbathe'] },
  poses: { wheel1: { posture: 'standing' }, wheel2: { posture: 'standing' }, burrow: { posture: 'lying', fallback: 'sleep' } },
  gaits: { walk: ['walk1', 'walk2'] },
  activities: {
    'cheek-stuff': { tags: ['delighted', 'eyes-ahead'], visual: () => ({ pose: 'burrow', shakeX: 1 }) },
  },
  voice: { squeak, greet: 'squeak', startle: 'squeak', growl: null },
  rhythm: 'nocturnal',
  needs: { hunger: 6 },
  ethogram: { 'wheel-run': { rest: 3 } },
  routines: { wake: ['wheel-run'] },
});

beforeAll(() => {
  builtinBehaviors.forEach(registerBehavior);
  builtinProps.forEach(registerProp);
  registerPet(catSpecies);
});

function createRig(species: PetSpeciesDefinition, opts?: { hour?: number; quiet?: boolean; sound?: SoundEngine }) {
  const physics = new PetPhysics();
  const particles = new ParticleSystem();
  const props = new PropManager({ enabled: false });
  const brain = new PetBrain(species, physics, props, particles, {
    circadian: opts?.hour != null,
    getHour: () => opts?.hour ?? 14,
    decisionInterval: opts?.quiet ? [1e9, 1e9] : undefined,
    sound: opts?.sound,
  });
  physics.perch(shelf, 600);
  return { physics, particles, props, brain };
}

function advance(
  rig: ReturnType<typeof createRig>,
  ms: number,
  now: { t: number },
  eachFrame?: (now: number) => void
): Set<string> {
  const dt = 1 / 60;
  const seen = new Set<string>();
  for (let i = 0; i < Math.ceil(ms / (dt * 1000)); i++) {
    now.t += dt * 1000;
    const { footingLost } = rig.physics.reconcileWithLayout(layout);
    if (footingLost) rig.brain.onFootingLost(now.t);
    rig.props.step(dt, now.t, layout, false);
    rig.brain.step(dt, now.t, layout);
    const land = rig.physics.step(dt, layout);
    if (land) rig.brain.onLand(land, now.t, layout);
    rig.particles.step(dt);
    seen.add(rig.brain.activity);
    eachFrame?.(now.t);
  }
  return seen;
}

function bodyInput(overrides: Partial<BodyLanguageInput> = {}): BodyLanguageInput {
  const mood: PetMoodState = {
    affection: 0.5,
    annoyed: 0,
    energy: 0.8,
    hunger: 0.3,
    boredom: 0.3,
    grooming: 0.2,
    social: 0.3,
    arousal: 0.1,
  };
  return { activity: 'rest', mode: 'ground', mood, irritation: 0, groundSpeed: 0, elapsedMs: 1000, dreaming: false, focused: false, ...overrides };
}

/** Just enough Web Audio for the engine to build its graphs on. */
function stubAudio() {
  const param = () => ({
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelScheduledValues() {},
  });
  let sources = 0;
  const node = () => ({
    connect() {},
    start() {},
    stop() {},
    frequency: param(),
    gain: param(),
    Q: param(),
    pan: param(),
    threshold: param(),
    knee: param(),
    ratio: param(),
    attack: param(),
    release: param(),
  });
  const source = () => {
    sources++;
    return node();
  };
  const ctx = {
    currentTime: 0,
    sampleRate: 8000,
    destination: {},
    createOscillator: source,
    createBufferSource: source,
    createGain: node,
    createBiquadFilter: node,
    createDynamicsCompressor: node,
    createStereoPanner: node,
    createBuffer: (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
  };
  return { ctx: ctx as unknown as BaseAudioContext, sources: () => sources };
}

describe('Species contract: sprites', () => {
  it('needs only a `stand` frame; every other built-in pose borrows one along its fallback chain', () => {
    const blob = definePet({
      id: 'blob',
      name: '一帧怪',
      profile,
      temperament,
      grid: { width: 12, height: 8 },
      pixelSize: 4,
      footBaseline: 8,
      palette,
      frames: { stand: STAND },
      personality: personality(),
    });
    for (const pose of ['loaf', 'sleep', 'walk4', 'held2', 'groom3', 'boxPeek', 'anything-at-all']) {
      expect(resolveAvailablePose(blob.frames, pose)).toBe('stand');
    }
    expect(() => definePet({ ...blob, frames: {} as never })).toThrow(/stand/);

    // More frames = more of the vocabulary resolves to something of its own
    expect(resolveAvailablePose(pebble.frames, 'dozy', pebble.poses)).toBe('stand');
    expect(resolveAvailablePose(pebble.frames, 'walk3', pebble.poses)).toBe('walk1');
    expect(resolveAvailablePose(pebble.frames, 'walk6', pebble.poses)).toBe('walk2');
    expect(resolveAvailablePose(pebble.frames, 'curl1', pebble.poses)).toBe('sleep');
    // A species' own pose names: drawn as they are, or through the fallback it declares
    expect(resolveAvailablePose(pebble.frames, 'wheel2', pebble.poses)).toBe('wheel2');
    expect(resolveAvailablePose(pebble.frames, 'burrow', pebble.poses)).toBe('sleep');
    expect(postureLevel('burrow', pebble.poses)).toBe(0);
    expect(postureLevel('wheel1', pebble.poses)).toBe(2);
  });

  it('audits a work-in-progress species: what is drawn, what borrows what, which contract parts exist', () => {
    const audit = auditSpecies(pebble);
    expect(audit.drawn.sort()).toEqual(['sleep', 'stand', 'walk1', 'walk2', 'wheel1', 'wheel2']);
    expect(audit.custom.sort()).toEqual(['wheel1', 'wheel2']);
    expect(audit.borrowed).toContainEqual({ pose: 'happy', shownAs: 'stand' });
    expect(audit.borrowed).toContainEqual({ pose: 'curl2', shownAs: 'stand' });
    expect(audit.borrowed.some(entry => entry.pose === 'sleep')).toBe(false);
    expect(audit.contract).toMatchObject({
      rig: { tail: false, spine: false, ears: false },
      liveEyes: false,
      bodyLanguage: false,
      voice: true,
      rhythm: true,
      needs: true,
      ethogram: true,
      activities: ['cheek-stuff'],
    });

    // The built-in cat draws the whole vocabulary and fills in the expressive parts
    const cat = auditSpecies(catSpecies, 'tuxedo');
    expect(cat.borrowed).toEqual([]);
    expect(cat.contract).toMatchObject({ rig: { tail: true, spine: true, ears: true }, liveEyes: true, bodyLanguage: true, voice: true });
  });

  it('rejects contract mistakes early, with a message that names them', () => {
    const base = { ...pebble, id: 'broken' };
    expect(() => definePet({ ...base, activities: { dig: { tags: ['digging' as never] } } })).toThrow(/unknown activity tag "digging"/);
    expect(() => definePet({ ...base, needs: { hunger: 0 } })).toThrow(/needs\.hunger/);
    expect(() => definePet({ ...base, gaits: { walk: [] } })).toThrow(/gaits\.walk/);
    expect(() => definePet({ ...base, rhythm: 'sometimes' as never })).toThrow(/rhythm/);
    expect(() => definePet({ ...base, voice: { squeak: 42 as never } })).toThrow(/voice\.squeak/);
  });

  it('scales body proportions from the sprite size unless the species gives its own', () => {
    const cat = speciesTraits(catSpecies).metrics;
    expect(cat).toMatchObject({ head: { x: 30, y: 40 }, paw: { x: 36, y: 34 }, emoteY: 66, shadowWidth: 68, reach: 36, rumpColumn: 19 });

    const small = speciesTraits(pebble).metrics;
    expect(small.emoteY).toBeLessThan(cat.emoteY * 0.5);
    expect(small.shadowWidth).toBeLessThan(cat.shadowWidth * 0.5);
    expect(small.reach).toBeLessThan(cat.reach * 0.5);

    const custom = speciesTraits(definePet({ ...pebble, id: 'pebble-tall', metrics: { emoteY: 50 } })).metrics;
    expect(custom.emoteY).toBe(50);
    expect(custom.reach).toBe(small.reach);
  });

  it('records the flexible back and ear patches of any layered sprite, tail or no tail', () => {
    const torso: PixelGrid = ['.oooooo.', 'obbbbbbo', 'obbbbbbo', 'obbbbbbo', 'obbbbbbo', '.oooooo.'];
    const head: PixelGrid = ['o..o', 'oboo', 'obbo', '.oo.'];
    const headPricked: PixelGrid = ['.oo.', 'oboo', 'obbo', '.oo.'];
    const recorder = createRigRecorder({
      flexBodies: [torso],
      ears: { heads: [head], rest: head[0], front: headPricked[0], back: head[0] },
    });
    const frame = recorder.compose(14, 8, [
      { grid: torso, x: 5, y: 2 },
      { grid: head, x: 0, y: 0 },
    ]);
    const rig = recorder.build({ stand: frame });
    expect(rig.tailAnchors).toEqual({});
    expect(rig.spines.stand!.top.length).toBeGreaterThanOrEqual(4);
    expect(rig.ears.stand!.front.length).toBeGreaterThan(0);

    // ... and a species may ship such a rig without any tail part at all
    const tailless = definePet({ ...pebble, id: 'pebble-rigged', rig: { bodyFrames: {}, tailAnchors: {}, spines: rig.spines, ears: rig.ears } });
    expect(auditSpecies(tailless).contract.rig).toEqual({ tail: false, spine: true, ears: true });
  });
});

describe('Species contract: activities', () => {
  it('lets a species bring its own activity: the core classifies it by its tags, not its name', () => {
    const rig = createRig(pebble, { quiet: true });
    const now = { t: performance.now() };
    advance(rig, 200, now);
    rig.brain.mood.boredom = 0.9;
    const energyBefore = rig.brain.mood.energy;

    expect(rig.brain.triggerBehavior('wheel-run', layout, now.t)).toBe(true);
    expect(rig.brain.activity).toBe('wheel-run');
    expect([...rig.brain.tags].sort()).toEqual(['exertion', 'eyes-ahead', 'play', 'sprint']);

    const poses = new Set<string>();
    advance(rig, 3000, now, t => poses.add(rig.brain.resolveVisual(t).pose));
    expect([...poses].sort()).toEqual(['wheel1', 'wheel2']);
    // Tagged as play -> burns boredom; as exertion -> costs energy; as a sprint -> leaves it panting
    expect(rig.brain.mood.boredom).toBeLessThan(0.45);
    expect(rig.brain.mood.energy).toBeLessThan(energyBefore);

    advance(rig, 1600, now);
    expect(rig.brain.activity).toBe('rest');
    const breaths = new Set<number>();
    advance(rig, 600, now, t => breaths.add(Math.round(rig.brain.resolveVisual(t).spine.breathHz * 100)));
    expect(Math.max(...breaths)).toBeGreaterThan(60);
  });

  it('draws activities a species enters from its hooks through `activities[name].visual`', () => {
    const rig = createRig(pebble, { quiet: true });
    const now = { t: performance.now() };
    advance(rig, 100, now);
    rig.brain.enter('cheek-stuff', 2000, now.t, { force: true });
    advance(rig, 100, now);
    expect(rig.brain.tags.has('delighted')).toBe(true);
    expect(rig.brain.resolveVisual(now.t)).toMatchObject({ pose: 'burrow', shakeX: 1 });

    // The dog's hook-driven fetch moved out of the core's switch the same way
    const dogRig = createRig(dog, { quiet: true });
    advance(dogRig, 100, now);
    dogRig.brain.enter('fetch-prop', 1000, now.t, { force: true });
    expect(dogRig.brain.tags.has('play')).toBe(true);
    expect(dogRig.brain.tags.has('moving')).toBe(true);
  });

  it('gives every activity the core itself can enter a look and a classification of its own', () => {
    // Guards against moving a "species" activity out of the core while the core still uses it
    const rig = createRig(pebble, { quiet: true });
    const now = { t: performance.now() };
    advance(rig, 100, now);
    const lying = rig.brain.resolveVisual(now.t).pose;
    for (const activity of ['happy-spin', 'boing', 'celebrate']) {
      rig.brain.enter(activity, 1000, now.t, { force: true });
      expect(rig.brain.tags.has('delighted')).toBe(true);
      expect(rig.brain.resolveVisual(now.t).pose).toBe('happy');
    }
    expect(lying).not.toBe('happy');
  });

  it('walks on its own gait cycle', () => {
    const rig = createRig(pebble, { quiet: true });
    const now = { t: performance.now() };
    advance(rig, 100, now);
    expect(rig.brain.triggerBehavior('wander', layout, now.t)).toBe(true);
    const poses = new Set<string>();
    advance(rig, 2500, now, t => {
      if (rig.brain.activity === 'wander') poses.add(rig.brain.resolveVisual(t).pose);
    });
    expect(poses.has('walk1') && poses.has('walk2')).toBe(true);
    for (const pose of poses) expect(['walk1', 'walk2', 'stand']).toContain(pose);
  });

  it('survives a long, eventful day without ever asking for a frame it cannot draw', () => {
    const rig = createRig(pebble);
    const now = { t: performance.now() };
    const frames = pebble.frames as Record<string, unknown>;
    let minute = 0;
    for (let chunk = 0; chunk < 36; chunk++) {
      // Every few seconds something happens to it: taps, strokes, a lift and drop, a celebration
      if (chunk % 6 === 1) rig.brain.onTap(now.t, layout);
      if (chunk % 6 === 3) {
        rig.brain.onDragStart(now.t);
        rig.physics.y -= 120;
        advance(rig, 300, now);
        rig.brain.onDragEnd(40, 0, now.t);
      }
      if (chunk % 9 === 5) rig.brain.react('celebrate', undefined, now.t);
      if (chunk % 12 === 7) rig.brain.commandSleep(now.t);
      rig.brain.onPointerTrack(600 + (chunk % 5) * 30, 170, now.t);
      advance(rig, 5000, now, t => {
        const pose = rig.brain.resolveVisual(t).pose;
        expect(frames[resolveAvailablePose(pebble.frames, pose, pebble.poses)]).toBeTruthy();
      });
      minute += 5 / 60;
    }
    expect(minute).toBeCloseTo(3, 5);
    for (const level of Object.values(rig.brain.mood)) {
      expect(level).toBeGreaterThanOrEqual(0);
      expect(level).toBeLessThanOrEqual(1);
    }
  });
});

describe('Species contract: expression', () => {
  it('speaks with its own voice: recipes, aliases for the core cues, and silences', () => {
    const audio = stubAudio();
    const engine = new SoundEngine(true, 0.5);
    engine.useContext(audio.ctx);

    // No voice: generic effects only, and the "warn" cue falls back to the generic growl
    expect(engine.canPlay('boing')).toBe(true);
    expect(engine.canPlay('warn')).toBe(true);
    expect(engine.canPlay('meow')).toBe(false);
    expect(engine.canPlay('greet')).toBe(false);

    engine.setVoice(pebble.voice);
    expect(engine.canPlay('squeak')).toBe(true);
    expect(engine.canPlay('greet')).toBe(true);
    expect(engine.canPlay('growl')).toBe(false);
    expect(engine.canPlay('warn')).toBe(false);
    expect(engine.canPlay('meow')).toBe(false);

    squeaks = 0;
    engine.play('greet', 0.8);
    engine.play('startle');
    expect(squeaks).toBe(2);
    const afterSqueaks = audio.sources();
    expect(afterSqueaks).toBeGreaterThan(0);
    engine.play('meow');
    engine.play('growl');
    engine.play('no-such-sound');
    expect(audio.sources()).toBe(afterSqueaks);

    // The cat's calls live with the cat, and answer the same cues in its own way
    engine.setVoice(felineVoice);
    for (const name of ['meow', 'mew', 'trill', 'chirp', 'hiss', 'greet', 'hop', 'welcome', 'dream', 'warn', 'angry']) {
      expect(engine.canPlay(name)).toBe(true);
    }
    engine.play('meow');
    expect(audio.sources()).toBeGreaterThan(afterSqueaks);
  });

  it('switches voice with the species, and only purring species purr', () => {
    const audio = stubAudio();
    const engine = new SoundEngine(true, 0.5);
    engine.useContext(audio.ctx);
    const rig = createRig(pebble, { quiet: true, sound: engine });
    const now = { t: performance.now() };
    advance(rig, 100, now);
    expect(engine.canPlay('squeak')).toBe(true);

    // Being petted is bliss for anyone, but only a cat rumbles
    rig.brain.enter('purr', 2000, now.t, { force: true });
    advance(rig, 100, now);
    expect(rig.brain.purrLevel).toBe(0);
    const before = audio.sources();
    rig.brain.playSound('purr');
    expect(audio.sources()).toBe(before);

    rig.brain.setSpecies(catSpecies);
    expect(engine.canPlay('squeak')).toBe(false);
    expect(engine.canPlay('meow')).toBe(true);
    rig.brain.enter('purr', 2000, now.t, { force: true });
    advance(rig, 100, now);
    expect(rig.brain.purrLevel).toBe(1);
    rig.brain.playSound('purr');
    expect(audio.sources()).toBeGreaterThan(before);
  });

  it('keeps cat body language with the cat: other species get plain physics', () => {
    const startled = bodyInput({ activity: 'startle' });
    expect(expressTail(catSpecies, startled)).toMatchObject({ shape: 'puff', puff: 1 });
    expect(expressSpine(catSpecies, startled)).toEqual({ arch: 1.6 });
    expect(expressTail(pebble, startled)).toMatchObject({ shape: null, puff: 0, lash: 0, quiver: 0 });
    expect(expressSpine(pebble, startled)).toBeNull();

    // What physics dictates holds for everyone: a carried tail hangs, a sleeping one lies limp
    expect(expressTail(pebble, bodyInput({ mode: 'held', activity: 'held' }))).toMatchObject({ shape: 'droop', limp: 0.9 });
    expect(expressTail(pebble, bodyInput({ activity: 'sleep' })).limp).toBeGreaterThan(0.5);
    expect(expressSpine(pebble, bodyInput({ activity: 'dizzy' }))).toEqual({ arch: -0.7 });

    expect(expressPurr(catSpecies, bodyInput({ activity: 'purr' }))).toBe(1);
    expect(expressPurr(pebble, bodyInput({ activity: 'purr' }))).toBe(0);
    expect(expressPurr(dog, bodyInput({ activity: 'belly-trap', mood: { ...bodyInput().mood, affection: 0.9 } }))).toBe(0);
  });

  it('says its own lines at its own height, and stays quiet about lines it does not have', () => {
    const rig = createRig(pebble, { quiet: true });
    const now = { t: performance.now() };
    advance(rig, 100, now);
    rig.particles.particles.length = 0;
    const ctx = rig.brain.buildContext(1 / 60, now.t, layout);
    ctx.emitEmote('squeak', '#d69049');
    const bubble = rig.particles.particles.find(p => p.kind === 'emote')!;
    expect(bubble.text).toBe('吱吱!');
    expect(bubble.y).toBe(rig.physics.y - speciesTraits(pebble).metrics.emoteY);

    rig.particles.particles.length = 0;
    expect(() => ctx.emitEmote('no-such-line')).not.toThrow();
    expect(rig.particles.particles).toHaveLength(0);
    // Built-in lines it did not override still come from the defaults
    ctx.emitEmote('celebrate');
    expect(rig.particles.particles).toHaveLength(1);
  });
});

describe('Species contract: daily life', () => {
  it('keeps its own hours: a nocturnal animal is lively at night and its body clock runs twelve hours over', () => {
    const night = speciesTraits(pebble).rhythm;
    expect(night.level(23)).toBeGreaterThan(night.level(14) * 2);
    expect(night.level(null)).toBeCloseTo(0.8, 5);
    expect(night.bodyClock(14)).toBe(2);
    expect(night.bodyClock(23)).toBe(11);
    expect(night.bodyClock(null)).toBeNull();

    const cat = speciesTraits(catSpecies).rhythm;
    expect(cat.level(7)).toBeGreaterThan(cat.level(13));
    expect(cat.bodyClock(14)).toBe(14);

    // 2pm is the small hours for it: the shared nod-off behavior is as keen as a cat's at 2am
    const nodOff = (species: PetSpeciesDefinition, hour: number) => {
      const rig = createRig(species, { hour, quiet: true });
      const now = { t: performance.now() };
      advance(rig, 50, now);
      rig.brain.mood.energy = 0.6;
      const ctx = rig.brain.buildContext(1 / 60, now.t, layout);
      return resolveSpeciesBehaviors(species).find(spec => spec.id === 'nod-off')!.weight(ctx);
    };
    expect(nodOff(pebble, 14)).toBeGreaterThan(0);
    expect(nodOff(pebble, 2)).toBe(0);
    expect(nodOff(catSpecies, 2)).toBeGreaterThan(0);
    expect(nodOff(catSpecies, 14)).toBe(0);
  });

  it('gets hungry at its own pace', () => {
    const grow = (species: PetSpeciesDefinition) => {
      const mood = { ...bodyInput().mood, hunger: 0 };
      const drives = new DriveSystem(mood);
      drives.configure(speciesTraits(species).fillSeconds);
      drives.everFed = true;
      for (let i = 0; i < 60; i++) drives.step(1, { activity: 'rest', temperament, circadian: 0.8 });
      return mood.hunger;
    };
    expect(grow(pebble) / grow(catSpecies)).toBeCloseTo(14 / 6, 1);
  });

  it('follows its own ethogram and routines', () => {
    // After a spin on the wheel it likes a lie-down (its own ethogram on top of the shared one)
    const flow = (species: PetSpeciesDefinition) => {
      const rig = createRig(species, { quiet: true });
      const now = performance.now();
      const memory = createBehaviorMemory();
      rememberActivity(memory, 'wheel-run', now - 1000);
      const ctx = rig.brain.buildContext(1 / 60, now, layout);
      return scoreBehaviors(resolveSpeciesBehaviors(species), ctx, memory).find(s => s.spec.id === 'rest')!.flow;
    };
    expect(flow(pebble)).toBe(3);
    expect(flow(catSpecies)).toBe(1);
    // ... while still inheriting what holds for everyone
    expect(speciesTraits(pebble).ethogram.sleep.stretch).toBe(6);
    // ... and without the cat's habits (no grooming after meals)
    expect(speciesTraits(pebble).ethogram['eat-prop'].groom).toBeUndefined();
    expect(speciesTraits(catSpecies).ethogram['eat-prop'].groom).toBe(7);

    // Its wake-up routine is a run on the wheel instead of a stretch (it happens most mornings)
    let ranOnWaking = false;
    for (let attempt = 0; attempt < 12 && !ranOnWaking; attempt++) {
      const rig = createRig(pebble, { quiet: true });
      const now = { t: performance.now() };
      advance(rig, 100, now);
      rig.brain.enter('sleep', 400, now.t, { force: true });
      ranOnWaking = advance(rig, 2500, now).has('wheel-run');
    }
    expect(ranOnWaking).toBe(true);
  });

  it('runs headless through createPet like any built-in species', () => {
    const pet = createPet({ species: pebble, petId: 'contract-pebble' });
    expect(pet.getState()).toMatchObject({ speciesId: 'pebble', speciesName: '小石头' });
    expect(pet.triggerBehavior('wheel-run')).toBe(true);
    pet.setSpecies(catSpecies);
    expect(pet.getState().speciesId).toBe('cat');
    pet.destroy();
  });
});
