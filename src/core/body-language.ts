import { NEUTRAL_TAIL } from '../render/tail-rig';
import type {
  ActivityTag,
  BodyLanguageInput,
  PetSpeciesDefinition,
  SpineIntent,
  TailIntent,
} from '../types';
import { builtinActivityTags } from './activities';
import { clamp } from './spring';

/**
 * Species-neutral body language: only what physics and physiology dictate for any animal.
 * A carried tail hangs, a sleeping one lies limp, a trotting one counter-swings; pupils widen
 * with excitement and darkness; a dazed back sags.
 *
 * What a tail *means* (a cat's bottle-brush fright, a dog's wag) is the species' business:
 * see `PetBodyLanguage`, and `src/species/feline.ts` for the cat's.
 */

/** Categories of the activity being expressed (falls back to the built-in classification). */
export function tagsOf(input: BodyLanguageInput): ReadonlySet<ActivityTag> {
  return input.tags ?? builtinActivityTags(input.activity);
}

export function baseTailIntent(input: BodyLanguageInput): TailIntent {
  const { mood } = input;
  const tags = tagsOf(input);
  const tail: TailIntent = { ...NEUTRAL_TAIL };

  if (input.mode === 'held') {
    tail.shape = 'droop';
    tail.limp = 0.9;
    tail.sway = 0.04;
    return tail;
  }
  if (input.mode !== 'ground') {
    // Airborne: let inertia do the talking
    tail.sway = 0;
    tail.limp = 0.25;
    return tail;
  }
  if (tags.has('deep-rest')) {
    tail.limp = 0.6;
    tail.sway = 0.02;
    tail.swayHz = 0.18;
    return tail;
  }
  if (tags.has('moving') && input.groundSpeed > 6) {
    // Counter-swings with the stride; faster gait = quicker, tighter swing
    tail.sway = clamp(0.3 - input.groundSpeed / 900, 0.12, 0.3);
    tail.swayHz = clamp(input.groundSpeed / 30, 1.1, 3.2);
    return tail;
  }
  // Idle: calm pets barely move it, wired ones more
  tail.sway = clamp(0.22 + mood.arousal * 0.35, 0, 0.6);
  tail.swayHz = 0.28 + mood.arousal * 0.5;
  return tail;
}

/** Target pupil dilation (0 pinpoint .. 1 saucer): arousal, darkness, tiredness, focus, adrenaline. */
export function basePupilDilation(input: BodyLanguageInput): number {
  const { activity, mood } = input;
  if (input.mode === 'held' || activity === 'startle' || activity === 'fall') return 1;
  let dilation = 0.3 + mood.arousal * 0.5;
  const hour = input.hour ?? null;
  if (hour !== null && (hour >= 20 || hour < 6)) dilation += 0.14;
  if (mood.energy < 0.4) dilation -= 0.1;
  if (input.focused) dilation = Math.max(dilation, 0.7);
  if (tagsOf(input).has('thrill')) dilation = Math.max(dilation, 0.95);
  return clamp(dilation, 0.06, 1);
}

/** A dazed animal's back sags; everything else about posture is species body language. */
export function baseSpinePosture(input: BodyLanguageInput): Partial<SpineIntent> | null {
  return input.activity === 'dizzy' || input.activity === 'bonk' ? { arch: -0.7 } : null;
}

export function expressTail(species: PetSpeciesDefinition, input: BodyLanguageInput): TailIntent {
  const base = baseTailIntent(input);
  return species.bodyLanguage?.tail ? species.bodyLanguage.tail(input, base) : base;
}

export function expressPupils(species: PetSpeciesDefinition, input: BodyLanguageInput): number {
  const base = basePupilDilation(input);
  return species.bodyLanguage?.pupils ? clamp(species.bodyLanguage.pupils(input, base), 0, 1) : base;
}

export function expressSpine(species: PetSpeciesDefinition, input: BodyLanguageInput): Partial<SpineIntent> | null {
  return species.bodyLanguage?.spine ? species.bodyLanguage.spine(input) : baseSpinePosture(input);
}

/** Level 0..1 of the contentment rumble; always 0 for species that do not purr. */
export function expressPurr(species: PetSpeciesDefinition, input: BodyLanguageInput): number {
  if (input.mode !== 'ground' || !species.bodyLanguage?.purr) return 0;
  return clamp(species.bodyLanguage.purr(input), 0, 1);
}
