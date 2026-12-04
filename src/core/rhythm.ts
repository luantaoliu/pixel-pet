import type { PetRhythm } from '../types';
import { clamp } from './spring';

/**
 * Daily rhythms: how lively a species is at a given local hour.
 * Every curve returns roughly 0.3 (deepest sleep) .. 1.2 (peak), and 0.8 when the rhythm is off.
 */

function bump(hour: number, center: number, width: number): number {
  let d = Math.abs((((hour % 24) + 24) % 24) - center);
  if (d > 12) d = 24 - d;
  return Math.exp(-(d * d) / (2 * width * width));
}

/** Dawn and dusk peaks, an early-afternoon doze, deepest sleep in the small hours (cats, dogs, rabbits). */
export function crepuscularActivity(hour: number): number {
  const level =
    0.62 + 0.52 * bump(hour, 7, 1.8) + 0.58 * bump(hour, 19.5, 2.2) - 0.34 * bump(hour, 2.5, 2.4) - 0.2 * bump(hour, 13.5, 1.8);
  return clamp(level, 0.25, 1.25);
}

/** Up with the sun, lively through the day, asleep at night (birds, squirrels). */
export function diurnalActivity(hour: number): number {
  const level = 0.62 + 0.5 * bump(hour, 10, 2.5) + 0.45 * bump(hour, 16.5, 2.5) - 0.36 * bump(hour, 2.5, 2.6);
  return clamp(level, 0.25, 1.25);
}

/** Lively through the night, fast asleep in the afternoon (hamsters, owls): the diurnal day, twelve hours over. */
export function nocturnalActivity(hour: number): number {
  return diurnalActivity(hour + 12);
}

export interface ResolvedRhythm {
  /** How lively the species is at this hour (0.8 when the rhythm is switched off). */
  level(hour: number | null): number;
  /** The same moment on the species' own schedule (a nocturnal animal's clock reads 2am at 2pm). */
  bodyClock(hour: number | null): number | null;
}

const NEUTRAL_LEVEL = 0.8;

export function resolveRhythm(rhythm: PetRhythm | undefined): ResolvedRhythm {
  let activity: (hour: number) => number;
  let offset = 0;
  if (rhythm === 'diurnal') {
    activity = diurnalActivity;
  } else if (rhythm === 'nocturnal') {
    activity = nocturnalActivity;
    offset = 12;
  } else if (rhythm && typeof rhythm === 'object') {
    activity = rhythm.activity;
    offset = rhythm.bodyClockOffset ?? 0;
  } else {
    activity = crepuscularActivity;
  }
  return {
    level: hour => (hour === null ? NEUTRAL_LEVEL : clamp(activity(hour), 0.1, 1.5)),
    bodyClock: hour => (hour === null ? null : (((hour + offset) % 24) + 24) % 24),
  };
}
