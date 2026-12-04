import { tagsOf } from '../core/body-language';
import { clamp } from '../core/spring';
import type {
  BodyLanguageInput,
  PetBodyLanguage,
  PetEthogram,
  PetVoice,
  SoundRecipe,
  SpineIntent,
  TailIntent,
} from '../types';

/**
 * Everything that makes a pet a *cat* rather than "an animal": what its tail and back say,
 * when it purrs, what it sounds like, and what it tends to do after what.
 *
 * None of this lives in the core. A species opts in by pointing at it (see `cat.ts`), so a
 * second feline can reuse the lot while a hamster or a dog brings its own — or nothing at all.
 */

// ---------------------------------------------------------------------------
// Body language
// ---------------------------------------------------------------------------

/**
 * Feline tail semantics: relaxed sway, focused tip-twitch, irritated lashing, greeting quiver,
 * frightened bottle-brush, sleepy limpness, and the tail going up when the rump is stroked.
 * (The resting silhouette itself still comes from each pose's hand-drawn tail.)
 */
export function felineTailIntent(input: BodyLanguageInput, base: TailIntent): TailIntent {
  const { activity, mood } = input;
  const tags = tagsOf(input);
  const tail: TailIntent = { ...base };

  if (input.mode === 'held') {
    // Scruffed: a moment of bottle-brush alarm, then it just hangs
    tail.puff = input.elapsedMs < 420 ? 1 : 0;
    return tail;
  }
  if (input.mode !== 'ground') {
    tail.puff = activity === 'fall' && input.elapsedMs < 500 ? 1 : 0;
    return tail;
  }

  if (activity === 'angry') {
    tail.shape = 'puff';
    tail.puff = 1;
    tail.lash = 0.3;
    tail.sway = 0;
    return tail;
  }
  if (activity === 'startle' || activity === 'bonk') {
    tail.shape = 'puff';
    tail.puff = 1;
    tail.sway = 0;
    return tail;
  }
  if (activity === 'sulk') {
    tail.lash = 0.7;
    tail.sway = 0;
    return tail;
  }
  if (activity === 'dizzy') {
    tail.limp = 0.8;
    tail.sway = 0.05;
    return tail;
  }

  if (tags.has('deep-rest')) {
    // Basking (resting but awake) keeps a lazy sway; dreams twitch the tip
    tail.sway = tags.has('asleep') ? 0.02 : 0.12;
    tail.twitch = input.dreaming ? 1 : 0;
    return tail;
  }

  if (tags.has('hunting')) {
    tail.sway = 0;
    tail.twitch = 1;
  } else if (tags.has('moving') && input.groundSpeed > 6) {
    // Counter-swing from the neutral baseline
  } else if (tags.has('delighted')) {
    tail.sway = 0.2;
    tail.swayHz = 0.35;
    tail.quiver = clamp(0.35 + mood.affection * 0.65, 0, 1);
  } else if (activity === 'hungry-meow') {
    tail.shape = 'mid';
    tail.sway = 0.1;
    tail.swayHz = 0.35;
    tail.quiver = 0.85;
  } else if (activity === 'belly-trap') {
    tail.sway = 0.5;
    tail.swayHz = 0.5;
  } else {
    // Idle: the tip flicks when something has its attention or it is wired
    tail.twitch = input.focused ? 0.8 : mood.arousal > 0.4 ? mood.arousal * 0.8 : 0;
  }

  // The honest warning sign before the claws come out
  const irritation = clamp(Math.max(input.irritation, mood.annoyed * 0.8), 0, 1);
  if (irritation > 0.12) {
    tail.lash = Math.max(tail.lash, irritation * 0.95);
    tail.sway *= 1 - irritation;
    tail.quiver *= 1 - irritation;
  }

  // A hand near the rump: the tail goes up ("elevator butt")
  if (input.stroked === 'rump') {
    tail.shape = 'mid';
    tail.quiver = Math.max(tail.quiver, 0.6);
  }
  return tail;
}

/** The arched "Halloween cat" back of fright and anger; a dazed back sags. */
export function felineSpinePosture(input: BodyLanguageInput): Partial<SpineIntent> | null {
  const { activity } = input;
  if (activity === 'startle' || (activity === 'fall' && input.elapsedMs < 400)) return { arch: 1.6 };
  if (activity === 'angry') return { arch: 0.9 };
  if (activity === 'sulk') return { arch: 0.6 };
  if (activity === 'dizzy' || activity === 'bonk') return { arch: -0.7 };
  return null;
}

/** How hard it is purring: flat out when petted, softer while kneading or rubbing against you. */
export function felinePurrLevel(input: BodyLanguageInput): number {
  switch (input.activity) {
    case 'purr':
      return 1;
    case 'head-bunt': {
      const arrivedAt = input.state?.arrivedAt;
      return typeof arrivedAt === 'number' && arrivedAt >= 0 ? 0.75 : 0;
    }
    case 'knead':
      return 0.55;
    case 'belly-trap':
      return input.mood.affection > 0.6 ? 0.35 : 0;
    default:
      return 0;
  }
}

export const felineBodyLanguage: PetBodyLanguage = Object.freeze({
  tail: felineTailIntent,
  spine: felineSpinePosture,
  purr: felinePurrLevel,
  slowBlink: true,
});

// ---------------------------------------------------------------------------
// Ethogram
// ---------------------------------------------------------------------------

/**
 * What a cat tends to do after what, on top of the shared defaults: above all, groom — after
 * meals, tumbles, sprints and being carried — and knead / bunt when it is feeling affectionate.
 */
export const felineEthogram: PetEthogram = Object.freeze({
  sleep: { groom: 2.2 },
  'curl-ball': { groom: 2.2 },
  'eat-prop': { groom: 7 },
  zoomies: { groom: 2.6 },
  'swat-prop': { groom: 1.6 },
  'phantom-hunt': { groom: 1.8 },
  knead: { 'curl-ball': 4.5, rest: 2 },
  stretch: { groom: 1.5 },
  groom: { rest: 1.8, sunbathe: 1.7, 'curl-ball': 1.6, sit: 1.3 },
  sunbathe: { groom: 1.5 },
  'belly-trap': { groom: 1.6 },
  dizzy: { groom: 3 },
  bonk: { groom: 1.8 },
  fall: { groom: 2.2 },
  held: { groom: 2.6 },
  purr: { knead: 2.4, 'head-bunt': 2 },
  'head-bunt': { knead: 1.8, 'belly-trap': 1.5 },
  sneeze: { groom: 1.8 },
  'hungry-meow': { 'seek-attention': 1.8 },
});

// ---------------------------------------------------------------------------
// Voice
// ---------------------------------------------------------------------------

/**
 * A meow is rolled fresh every time: a quiet one comes out short and high, a demanding one
 * long, lower and drawn out ("mrraaow").
 */
const meow: SoundRecipe = (s, vol) => {
  const r = (min: number, max: number) => min + s.random() * (max - min);
  const demand = clamp((vol - 0.7) / 0.6, 0, 1);
  const f = r(500, 630) * (1.08 - demand * 0.14);
  const d = r(0.36, 0.5) * (0.85 + demand * 0.55);
  const peak = r(0.12, 0.2) * d;
  s.voice({
    type: 'sawtooth',
    pitch: [
      [0, f * 0.84],
      [peak, f * r(1.18, 1.3)],
      [d * 0.5, f * 1.1],
      [d, f * r(0.66, 0.78)],
    ],
    formants: [
      // First formant opens ("mi-a") then closes ("-ow"); second gives the nasal "i" its edge
      { sweep: [[0, 700], [peak, 1080], [d * 0.55, 920], [d, 520]], q: 4, gain: 1 },
      { sweep: [[0, 2100], [peak, 2950], [d * 0.55, 2300], [d, 1300]], q: 6, gain: 0.5 },
    ],
    duration: d,
    gain: vol * 0.37,
    attack: 0.035,
    release: d * 0.4,
    vibrato: [r(5, 7), 0.012 + demand * 0.01],
    breath: 0.05,
  });
};

/** Short, high, questioning: the polite ask / greeting. */
const mew: SoundRecipe = (s, vol) => {
  const f = s.vary(760, 0.1);
  const d = s.vary(0.2, 0.15);
  s.voice({
    type: 'sawtooth',
    pitch: [[0, f * 0.9], [d * 0.45, f * 1.16], [d, f * 1.02]],
    formants: [
      { sweep: [[0, 950], [d * 0.5, 1250], [d, 1000]], q: 4, gain: 1 },
      { sweep: [[0, 2700], [d, 3100]], q: 6, gain: 0.5 },
    ],
    duration: d,
    gain: vol * 0.3,
    attack: 0.03,
    release: d * 0.45,
    breath: 0.05,
  });
};

/** "Brrrp?": the rising, rolled chirp cats greet you (and announce jumps) with. */
const trill: SoundRecipe = (s, vol) => {
  const f = s.vary(430, 0.1);
  const d = s.vary(0.27, 0.12);
  s.voice({
    type: 'triangle',
    pitch: [[0, f], [d, f * 1.62]],
    formants: [{ sweep: [[0, 1200], [d, 2100]], q: 3.2, gain: 1 }],
    duration: d,
    gain: vol * 0.5,
    attack: 0.02,
    release: 0.1,
    tremolo: [s.vary(30, 0.1), 0.7],
  });
};

/** One tooth-click of a chatter burst. */
const chirp: SoundRecipe = (s, vol) => {
  s.noise({ duration: 0.018, gain: vol * 0.13, filter: 'highpass', freq: 1800 });
  s.tone({ type: 'triangle', from: s.vary(1250, 0.08), to: 880, duration: 0.05, gain: vol * 0.15 });
};

/** A startled "mrrp!" rather than a synthetic blip. */
const mrrp: SoundRecipe = (s, vol) => {
  const f = s.vary(520, 0.1);
  s.voice({
    type: 'triangle',
    pitch: [[0, f], [0.07, f * 1.75], [0.13, f * 1.5]],
    formants: [{ sweep: [[0, 1300], [0.13, 2400]], q: 3, gain: 1 }],
    duration: 0.13,
    gain: vol * 0.48,
    attack: 0.008,
    release: 0.06,
  });
};

const hiss: SoundRecipe = (s, vol) => {
  s.noise({
    duration: s.vary(0.45, 0.12),
    gain: vol * 0.26,
    filter: 'bandpass',
    freq: [[0, 5200], [0.1, 4300], [0.45, 3400]],
    q: 0.9,
    attack: 0.03,
  });
};

/** Losing its temper: a short yowl riding on a hiss. */
const yowl: SoundRecipe = (s, vol) => {
  const f = s.vary(250, 0.08);
  s.voice({
    type: 'sawtooth',
    pitch: [[0, f * 1.25], [0.1, f * 1.5], [0.36, f * 0.85]],
    formants: [
      { sweep: [[0, 900], [0.12, 1400], [0.36, 800]], q: 2.5, gain: 1 },
      { sweep: [[0, 2500], [0.36, 2000]], q: 4, gain: 0.4 },
    ],
    duration: 0.36,
    gain: vol * 0.22,
    attack: 0.015,
    release: 0.14,
    tremolo: [28, 0.35],
    breath: 0.12,
  });
  hiss(s, vol * 0.8);
};

/**
 * The cat's voice. Besides its own calls it answers the core's cues: a mew for a greeting hand,
 * a trill when it hops up or you come back, and a small mew in its dreams.
 */
export const felineVoice: PetVoice = Object.freeze({
  meow,
  mew,
  trill,
  chirp,
  hiss,
  startle: mrrp,
  angry: yowl,
  greet: 'mew',
  hop: 'trill',
  welcome: 'trill',
  dream: 'mew',
});
