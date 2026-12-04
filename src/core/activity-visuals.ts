import type { ActivityVisual, PetActivity, PetPose } from '../types';

/**
 * What the built-in activities look like.
 *
 * One small resolver per activity, looked up by name — there is no central `switch` to edit.
 * A species' own activities bring their looks along instead: a behavior plugin through
 * `resolveVisual`, anything else through `species.activities[name].visual`. The brain asks those
 * first and only then comes here; activities nobody describes simply look like resting.
 */

export interface CoreVisualContext {
  now: number;
  /** Milliseconds since the activity started. */
  elapsedMs: number;
  /** Global pace multiplier (animations keep step with it). */
  speed: number;
  /** The slow idle breathing shared by resting poses. */
  breath: number;
  /** Scratch state of the running activity. */
  state: Readonly<Record<string, unknown>>;
  /** True while a blink is due on a pose without live eyes (those swap to a blink frame instead). */
  blinkFrame(pose: PetPose): boolean;
  /** Whether live eyes are drawn on `pose` (so it can be shown with the lids shut). */
  hasLiveEyes(pose: PetPose): boolean;
  /** The posture it was petted in. */
  purrPosture: 'stand' | 'sit' | 'loaf';
  /** Any frame of the walk cycle (the renderer swaps in the right one by distance travelled). */
  stridePose: PetPose;
  /** Mid tease-swat while crouched at a toy. */
  teaseSwat: boolean;
  /** Tottering toward a toy on its hind legs. */
  bipedal: boolean;
}

export type CoreVisual = (v: CoreVisualContext) => ActivityVisual;

function cycle(poses: readonly PetPose[], now: number, frameMs: number): PetPose {
  return poses[Math.floor(now / frameMs) % poses.length];
}

const happy: CoreVisual = () => ({ pose: 'happy', breath: 0, shakeX: 0 });
const swat: CoreVisual = () => ({ pose: 'swat', breath: 0, shakeX: 0 });
const stride: CoreVisual = v => ({ pose: v.stridePose, breath: 0, shakeX: 0 });

const BELLY: readonly PetPose[] = ['belly', 'belly2', 'belly', 'belly3'];
const EAT: readonly PetPose[] = ['eat', 'crouch', 'happy'];

/** Sitting, with the smooth 4-stage idle tail wave of baked-tail sprites. */
const sit: CoreVisual = v => {
  // Blinks are procedural eyelids; only eye-less sprites still swap to the blink frame
  if (v.blinkFrame('sit')) return { pose: 'blink', breath: v.breath, shakeX: 0 };
  const cycleMs = 4200 / v.speed;
  const t = (v.now % cycleMs) / cycleMs;
  let pose: PetPose = 'sit';
  if (t >= 0.52 && t < 0.6) pose = 'sitSway';
  else if (t >= 0.6 && t < 0.68) pose = 'sitSway2';
  else if (t >= 0.68 && t < 0.78) pose = 'sitSway3';
  else if (t >= 0.78 && t < 0.86) pose = 'sitSway2';
  else if (t >= 0.86 && t < 0.94) pose = 'sitSway';
  return { pose, breath: v.breath, shakeX: 0 };
};

/** Lying down with paws tucked: the default look of any activity nobody describes. */
export const restVisual: CoreVisual = v => {
  if (v.blinkFrame('loaf')) return { pose: 'dozy', breath: v.breath, shakeX: 0 };
  const cycleMs = 4600 / v.speed;
  const t = (v.now % cycleMs) / cycleMs;
  let pose: PetPose = 'loaf';
  if (t >= 0.44 && t < 0.53) pose = 'loafSway2';
  else if (t >= 0.53 && t < 0.63) pose = 'loafSway';
  else if (t >= 0.63 && t < 0.72) pose = 'loafSway2';
  else if (t >= 0.72 && t < 0.82) pose = 'loaf';
  else if (t >= 0.82 && t < 0.92) pose = 'loafSway3';
  return { pose, breath: v.breath, shakeX: 0 };
};

export const CORE_ACTIVITY_VISUALS: Readonly<Record<string, CoreVisual>> = {
  rest: restVisual,
  sit,
  'seek-attention': sit,
  'idle-stand': v => ({ pose: v.blinkFrame('stand') ? 'blink' : 'stand', breath: v.breath, shakeX: 0 }),
  sleep: v => ({ pose: 'sleep', breath: Math.sin(v.now / 1050) * 0.042, shakeX: 0 }),

  purr(v) {
    // Stay in whatever posture it was being petted in, eyes blissfully shut
    const breath = Math.sin(v.now / 360) * 0.028;
    if (v.purrPosture === 'loaf' && v.hasLiveEyes('loaf')) return { pose: 'loaf', breath, shakeX: 0, lid: 0.92 };
    if (v.purrPosture === 'sit' && v.hasLiveEyes('sit')) return { pose: 'sit', breath, shakeX: 0, lid: 0.92 };
    return { pose: 'happy', breath, shakeX: 0 };
  },
  'belly-trap': v => ({
    pose: cycle(BELLY, v.now, 560 / v.speed),
    breath: Math.sin(v.now / 620) * 0.025,
    shakeX: 0,
  }),
  boing: happy,
  celebrate: happy,
  'happy-spin': happy,
  'peer-greet': v => ({ pose: v.state.swat ? 'swat' : 'happy', breath: 0, shakeX: 0 }),
  angry: v => ({ pose: 'angry', breath: 0, shakeX: Math.sin(v.now / 20) * 1.8 }),
  sulk: v => ({ pose: 'sulk', breath: v.breath * 0.6, shakeX: 0 }),
  dizzy: v => ({ pose: 'dizzy', breath: 0, shakeX: Math.sin(v.now / 45) * 1.1 }),
  bonk: v => ({ pose: 'dizzy', breath: 0, shakeX: Math.sin(v.now / 18) * 2.4 }),
  startle: () => ({ pose: 'alert', breath: 0, shakeX: 0 }),
  stretch: () => ({ pose: 'stretch', breath: 0, shakeX: 0 }),

  wander: stride,
  'chase-prop': v =>
    v.bipedal
      ? { pose: Math.floor(v.now / (80 / v.speed)) % 2 === 0 ? 'bipedal1' : 'bipedal2', breath: 0, shakeX: 0 }
      : stride(v),
  'crouch-prop': v =>
    v.teaseSwat ? swat(v) : { pose: 'crouch', breath: 0, shakeX: Math.sin(v.now / 46) * 1.5 },
  'bat-prop': swat,
  'swat-prop': swat,
  'push-prop': v =>
    // Sits and eyes the thing first, then the paw comes out
    v.elapsedMs < 540 / v.speed ? { pose: 'sit', breath: Math.sin(v.now / 520) * 0.015, shakeX: 0 } : swat(v),
  'eat-prop': v => ({ pose: cycle(EAT, v.now, 155 / v.speed), breath: 0, shakeX: 0 }),
  'box-hide': v => {
    const period = 2600 / v.speed;
    const t = (v.elapsedMs % period) / period;
    // Duck gently inside, then pop ears & eyes up to peek around
    const bob = t < 0.3 ? -0.1 : Math.sin(v.now / 540) * 0.025;
    return { pose: 'boxPeek', breath: bob, shakeX: t > 0.45 && t < 0.65 ? Math.sin(v.now / 90) * 0.9 : 0 };
  },
};

/** The look of a built-in activity; anything unknown rests. */
export function resolveCoreVisual(activity: PetActivity, v: CoreVisualContext): ActivityVisual {
  const visual = Object.prototype.hasOwnProperty.call(CORE_ACTIVITY_VISUALS, activity)
    ? CORE_ACTIVITY_VISUALS[activity]
    : restVisual;
  return visual(v);
}
