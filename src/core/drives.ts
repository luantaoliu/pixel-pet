import type { DriveName, PetActivity, PetMoodState, PetTemperament } from '../types';
import { clamp } from './spring';

/**
 * Homeostatic drive model ("what does the pet need right now?").
 *
 * Four slow needs creep up over minutes and are only brought back down by the matching
 * behavior (eating, playing, grooming, company). A fifth, fast variable — arousal — spikes on
 * stimuli and decays within seconds. Behavior selection reads these instead of rolling blind dice,
 * so the pet's day gets a believable rhythm: play -> eat -> groom -> nap.
 */

export const DRIVE_NAMES: readonly DriveName[] = ['hunger', 'boredom', 'grooming', 'social'];

/** Seconds for each need to climb from 0 to 1 at metabolism 1 while awake and idle. */
const FILL_SECONDS: Readonly<Record<DriveName, number>> = {
  hunger: 14 * 60,
  boredom: 4 * 60,
  grooming: 6 * 60,
  social: 7 * 60,
};

/** Activities that count as play and burn boredom off while they last. */
const PLAY_ACTIVITIES: ReadonlySet<PetActivity> = new Set([
  'chase-prop',
  'crouch-prop',
  'pounce-prop',
  'bat-prop',
  'swat-prop',
  'push-prop',
  'fetch-prop',
  'zoomies',
  'phantom-hunt',
  'poke-cursor',
  'tail-chase',
  'box-hide',
  'chatter',
]);

const ASLEEP: ReadonlySet<PetActivity> = new Set(['sleep', 'curl-ball', 'nod-off']);

/**
 * Crepuscular activity curve: cats (and most pets) peak around dawn and dusk,
 * doze through early afternoon and sleep deepest in the small hours.
 * Returns roughly 0.3 (3am) .. 1.2 (7am / 7:30pm); `null` hour = rhythm disabled.
 */
export function circadianActivity(hour: number | null): number {
  if (hour === null) return 0.8;
  const bump = (center: number, width: number) => {
    let d = Math.abs(hour - center);
    if (d > 12) d = 24 - d;
    return Math.exp(-(d * d) / (2 * width * width));
  };
  const level = 0.62 + 0.52 * bump(7, 1.8) + 0.58 * bump(19.5, 2.2) - 0.34 * bump(2.5, 2.4) - 0.2 * bump(13.5, 1.8);
  return clamp(level, 0.25, 1.25);
}

/** Non-linear urgency: needs are easy to ignore until they are not. */
export function driveUrgency(level: number): number {
  return 6 * Math.pow(clamp(level, 0, 1), 2.3);
}

/** Without any sign that food exists here, hunger idles below the "start begging" mark. */
const HUNGER_CEILING_WITHOUT_FOOD = 0.5;

export interface DriveStepInput {
  activity: PetActivity;
  temperament: PetTemperament;
  /** Crepuscular activity level (see `circadianActivity`). */
  circadian: number;
  /** True when treats can show up on their own (e.g. timed drops that include one). */
  foodAvailable?: boolean;
}

export class DriveSystem {
  /** Multiplier on how fast needs build up (0 disables the slow needs entirely). */
  metabolism: number;
  /** A pet that has been fed here before expects to be fed again (hunger may climb all the way). */
  everFed = false;

  constructor(private readonly mood: PetMoodState, metabolism = 1) {
    this.metabolism = Math.max(0, metabolism);
  }

  step(dt: number, input: DriveStepInput): void {
    const { mood } = this;
    const asleep = ASLEEP.has(input.activity);
    const playing = PLAY_ACTIVITIES.has(input.activity);
    const rate = this.metabolism * dt;

    if (rate > 0) {
      // Never been fed and nothing edible ever appears? Then it does not expect dinner from this page.
      const hungerCeiling = this.everFed || input.foodAvailable ? 1 : HUNGER_CEILING_WITHOUT_FOOD;
      const hungrier = mood.hunger + (rate / FILL_SECONDS.hunger) * (asleep ? 0.4 : playing ? 1.5 : 1);
      mood.hunger = clamp(Math.min(hungrier, Math.max(hungerCeiling, mood.hunger)), 0, 1);
      mood.grooming = clamp(mood.grooming + (rate / FILL_SECONDS.grooming) * (asleep ? 0.3 : 1), 0, 1);

      if (playing) {
        mood.boredom = clamp(mood.boredom - dt * 0.11, 0, 1);
      } else {
        const playful = 0.6 + input.temperament.playfulness * 0.8;
        mood.boredom = clamp(
          mood.boredom + (rate / FILL_SECONDS.boredom) * playful * (asleep ? 0.15 : 1),
          0,
          1
        );
      }

      // Aloof pets need company far less often; nobody wants it while sulking
      const clingy = 1.3 - input.temperament.aloofness * 0.7;
      if (input.activity === 'sulk' || input.activity === 'angry') {
        mood.social = clamp(mood.social - dt * 0.2, 0, 1);
      } else {
        mood.social = clamp(mood.social + (rate / FILL_SECONDS.social) * clingy * (asleep ? 0.25 : 1), 0, 1);
      }
    }

    // Arousal relaxes toward a baseline that follows time of day and remaining energy
    const baseline = asleep ? 0.02 : clamp(0.06 + 0.16 * input.circadian * mood.energy, 0, 0.35);
    const halfLife = asleep ? 1.6 : 3.4;
    mood.arousal = baseline + (mood.arousal - baseline) * Math.pow(0.5, dt / halfLife);

    // Staying awake slowly costs energy even without play (naps come by themselves)
    if (!asleep && this.metabolism > 0) {
      const drained = mood.energy - (rate / (26 * 60)) * (1.35 - input.circadian * 0.45);
      mood.energy = Math.max(Math.min(mood.energy, 0.12), drained);
    }
  }

  relieve(name: DriveName, amount: number): void {
    if (name === 'hunger' && amount > 0.2) this.everFed = true;
    this.mood[name] = clamp(this.mood[name] - amount, 0, 1);
  }

  raise(name: DriveName, amount: number): void {
    if (this.metabolism <= 0) return;
    this.mood[name] = clamp(this.mood[name] + amount, 0, 1);
  }

  /** Spike short-term excitement (cursor teasing, loud landings, surprise taps). */
  excite(amount: number): void {
    this.mood.arousal = clamp(this.mood.arousal + amount, 0, 1);
  }

  /** Needs keep building while the page is closed (but never past "quite hungry"). */
  evolveOffline(awayMs: number): void {
    if (this.metabolism <= 0) return;
    const seconds = Math.max(0, awayMs) / 1000;
    for (const name of DRIVE_NAMES) {
      const grown = this.mood[name] + (seconds * this.metabolism) / (FILL_SECONDS[name] * 2.5);
      this.mood[name] = clamp(grown, 0, 0.85);
    }
    this.mood.arousal = 0.1;
  }

  /** The need that currently stands out, if any is past the "noticeable" mark. */
  mostUrgent(threshold = 0.6): { name: DriveName; level: number } | null {
    let best: { name: DriveName; level: number } | null = null;
    for (const name of DRIVE_NAMES) {
      const level = this.mood[name];
      if (level >= threshold && (!best || level > best.level)) best = { name, level };
    }
    return best;
  }
}
