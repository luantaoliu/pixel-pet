import type { DriveName, PetMoodState } from '../types';
import { clamp } from './spring';

/** Bond milestones worth a little celebration when crossed upward. */
export type BondMilestone = 'close' | 'devoted';

const MILESTONES: ReadonlyArray<readonly [level: number, name: BondMilestone]> = [
  [0.45, 'close'],
  [0.75, 'devoted'],
];

/**
 * Bond economy: affection is earned slowly, by giving the pet what it actually needs.
 *
 * A reward counts for more the stronger the need it met, and for less every time the same kind
 * of reward is repeated in quick succession — so mashing one button does nothing, while feeding
 * it when hungry, playing when bored and petting when it asks all add up.
 */
export class BondEconomy {
  /** Multiplier on how fast the bond grows (0 freezes it). */
  rate: number;
  /** Short-lived "had enough of that for now" per kind of reward. */
  private heat = new Map<string, { level: number; at: number }>();

  constructor(
    private readonly mood: PetMoodState,
    rate = 1,
    private readonly onMilestone?: (milestone: BondMilestone) => void
  ) {
    this.rate = Math.max(0, rate);
  }

  /** How "used up" a kind of reward currently is (0 fresh .. 1 worthless), cooling off over ~2 minutes. */
  heatLevel(key: string, now: number): number {
    const heat = this.heat.get(key);
    return heat ? heat.level * Math.pow(0.5, Math.max(0, now - heat.at) / 75_000) : 0;
  }

  /**
   * Rewards the bond for an interaction worth `base`, scaled by how much of `need` it met
   * (`needLevel` 0..1, read from the mood when omitted). Non-positive amounts apply as they are.
   */
  reward(base: number, now: number, need?: DriveName, needLevel?: number): void {
    if (base <= 0) {
      this.adjust(base);
      return;
    }
    const key = need ?? 'misc';
    const level = needLevel ?? (need ? this.mood[need] : 0.45);
    const heat = this.heatLevel(key, now);
    this.heat.set(key, { level: Math.min(1, heat + 0.3), at: now });
    this.adjust(base * 0.25 * this.rate * (0.3 + 1.4 * clamp(level, 0, 1)) * (1 - heat) ** 2);
  }

  /** Raw affection change (no economy): prefer `reward()` for anything the user can trigger. */
  adjust(delta: number): void {
    const prev = this.mood.affection;
    const next = clamp(prev + delta, 0, 1);
    this.mood.affection = next;
    if (delta <= 0) return;
    for (const [level, name] of MILESTONES) {
      if (prev < level && next >= level) {
        this.onMilestone?.(name);
        break;
      }
    }
  }
}
