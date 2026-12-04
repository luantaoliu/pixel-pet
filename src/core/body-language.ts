import { NEUTRAL_TAIL } from '../render/tail-rig';
import type { PetActivity, PetMoodState, TailIntent } from '../types';
import type { BodyMode } from './physics';
import { clamp } from './spring';

/**
 * Maps "what the pet is doing and feeling" onto tail body language:
 * relaxed sway, focused tip-twitch, irritated lashing, greeting quiver, frightened puff, sleepy limpness.
 * (The resting silhouette itself still comes from each pose's hand-drawn tail.)
 */

export interface BodyLanguageInput {
  activity: PetActivity;
  mode: BodyMode;
  mood: PetMoodState;
  /** 0..1 — how close the user is to tapping the pet into a rage. */
  irritation: number;
  /** Ground speed in px/s (0 when standing). */
  groundSpeed: number;
  /** Milliseconds spent in the current activity. */
  elapsedMs: number;
  /** True for a short while after a dream twitch fires. */
  dreaming: boolean;
  /** True while the cursor / a toy has the pet's undivided attention. */
  focused: boolean;
}

const HUNTING: ReadonlySet<PetActivity> = new Set([
  'crouch-prop',
  'phantom-hunt',
  'poke-cursor',
  'chatter',
  'push-prop',
  'ledge-peek',
]);

const MOVING: ReadonlySet<PetActivity> = new Set([
  'wander',
  'chase-prop',
  'zoomies',
  'fetch-prop',
  'seek-attention',
]);

const ASLEEP: ReadonlySet<PetActivity> = new Set(['sleep', 'curl-ball', 'sunbathe', 'nod-off']);

const DELIGHTED: ReadonlySet<PetActivity> = new Set([
  'purr',
  'knead',
  'head-bunt',
  'boing',
  'celebrate',
  'happy-spin',
  'eat-prop',
]);

export function resolveTailIntent(input: BodyLanguageInput): TailIntent {
  const { activity, mood } = input;
  const tail: TailIntent = { ...NEUTRAL_TAIL };

  if (input.mode === 'held') {
    tail.shape = 'droop';
    tail.limp = 0.9;
    tail.sway = 0.04;
    tail.puff = input.elapsedMs < 420 ? 1 : 0;
    return tail;
  }
  if (input.mode !== 'ground') {
    // Airborne: let inertia do the talking
    tail.sway = 0;
    tail.limp = 0.25;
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

  if (ASLEEP.has(activity)) {
    tail.limp = 0.6;
    tail.sway = activity === 'sunbathe' ? 0.12 : 0.02;
    tail.swayHz = 0.18;
    tail.twitch = input.dreaming ? 1 : 0;
    return tail;
  }

  if (HUNTING.has(activity)) {
    tail.sway = 0;
    tail.twitch = 1;
  } else if (MOVING.has(activity) && input.groundSpeed > 6) {
    // Tail counter-swings with the stride; faster gait = quicker, tighter swing
    tail.sway = clamp(0.3 - input.groundSpeed / 900, 0.12, 0.3);
    tail.swayHz = clamp(input.groundSpeed / 30, 1.1, 3.2);
  } else if (DELIGHTED.has(activity)) {
    tail.sway = 0.2;
    tail.quiver = clamp(0.35 + mood.affection * 0.65, 0, 1);
  } else if (activity === 'hungry-meow') {
    tail.shape = 'mid';
    tail.sway = 0.1;
    tail.quiver = 0.85;
  } else if (activity === 'belly-trap') {
    tail.sway = 0.5;
    tail.swayHz = 0.5;
  } else {
    // Idle: lazier pets barely move it, wired ones flick the tip
    tail.sway = clamp(0.22 + mood.arousal * 0.35, 0, 0.6);
    tail.swayHz = 0.28 + mood.arousal * 0.5;
    tail.twitch = input.focused ? 0.8 : mood.arousal > 0.4 ? mood.arousal * 0.8 : 0;
  }

  // The honest warning sign before the claws come out
  const irritation = clamp(Math.max(input.irritation, mood.annoyed * 0.8), 0, 1);
  if (irritation > 0.12) {
    tail.lash = Math.max(tail.lash, irritation * 0.95);
    tail.sway *= 1 - irritation;
    tail.quiver *= 1 - irritation;
  }
  return tail;
}

/** Target pupil dilation (0 slit .. 1 saucer) for the current state. */
export function resolvePupilDilation(input: {
  activity: PetActivity;
  mode: BodyMode;
  mood: PetMoodState;
  /** Local hour, or null when the day/night rhythm is off. */
  hour: number | null;
  focused: boolean;
}): number {
  const { activity, mood } = input;
  if (input.mode === 'held' || activity === 'startle' || activity === 'fall') return 1;
  let dilation = 0.3 + mood.arousal * 0.5;
  if (input.hour !== null && (input.hour >= 20 || input.hour < 6)) dilation += 0.14;
  if (mood.energy < 0.4) dilation -= 0.1;
  if (input.focused) dilation = Math.max(dilation, 0.7);
  if (
    activity === 'crouch-prop' ||
    activity === 'pounce-prop' ||
    activity === 'chase-prop' ||
    activity === 'phantom-hunt' ||
    activity === 'zoomies' ||
    activity === 'chatter' ||
    activity === 'bat-prop' ||
    activity === 'swat-prop'
  ) {
    dilation = Math.max(dilation, 0.95);
  }
  return clamp(dilation, 0.06, 1);
}
