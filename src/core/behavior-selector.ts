import type {
  AutonomousBehaviorSpec,
  BehaviorContext,
  DriveName,
  PetActivity,
  PetThought,
} from '../types';
import { DRIVE_NAMES, driveUrgency } from './drives';
import { speciesTraits } from './species-traits';
import { clamp } from './spring';

/**
 * Utility-based behavior selection.
 *
 * Each candidate's hand-tuned base weight is multiplied by four context terms:
 *   need     — how badly the pet wants what this behavior relieves (homeostatic drives)
 *   novelty  — habituation: something it just did feels stale for a while
 *   flow     — ethogram transitions: what naturally follows the previous activity
 *              (shared defaults + the species' own `ethogram`, see `species-traits.ts`)
 *   tempo    — active vs. restful behaviors against time of day, energy and arousal
 * The winner is then sampled in proportion to utility, so the pet stays surprising
 * without ever being random.
 */

/** How long the previous activity keeps shaping what comes next. */
const FLOW_WINDOW_MS = 32_000;
const DEFAULT_REFRACTORY_MS = 45_000;

export interface RecentActivity {
  activity: PetActivity;
  at: number;
  /** Spec that produced it, if any (for per-spec `leadsTo`). */
  spec: AutonomousBehaviorSpec | null;
}

export interface BehaviorMemory {
  /** When each behavior id was last entered. */
  lastAt: Map<string, number>;
  /** Most recent notable (non-idle) activities, newest first — they drive ethogram flow. */
  recent: RecentActivity[];
}

export function createBehaviorMemory(): BehaviorMemory {
  return { lastAt: new Map(), recent: [] };
}

/** Records that a notable activity just ended so follow-up behaviors can chain off it. */
export function rememberActivity(
  memory: BehaviorMemory,
  activity: PetActivity,
  now: number,
  spec: AutonomousBehaviorSpec | null = null
): void {
  if (memory.recent[0]?.activity === activity) {
    memory.recent[0].at = now;
    return;
  }
  memory.recent.unshift({ activity, at: now, spec });
  if (memory.recent.length > 4) memory.recent.length = 4;
}

export interface ScoredBehavior {
  spec: AutonomousBehaviorSpec;
  base: number;
  need: number;
  novelty: number;
  flow: number;
  tempo: number;
  score: number;
}

export function scoreBehavior(
  spec: AutonomousBehaviorSpec,
  ctx: BehaviorContext,
  memory: BehaviorMemory
): ScoredBehavior {
  const base = Math.max(0, spec.weight(ctx));

  let need = 1;
  if (spec.relieves) {
    for (const drive of DRIVE_NAMES) {
      const relief = spec.relieves[drive];
      if (relief) need += relief * driveUrgency(ctx.mood[drive]);
    }
  }

  const last = memory.lastAt.get(spec.id);
  const tau = spec.refractoryMs ?? DEFAULT_REFRACTORY_MS;
  const novelty = last === undefined ? 1 : 1 - 0.9 * Math.exp(-Math.max(0, ctx.now - last) / tau);

  // The latest activity pulls hardest; older ones still echo (eat -> purr -> ... -> groom)
  const ethogram = speciesTraits(ctx.species).ethogram;
  let flow = 1;
  for (let i = 0; i < memory.recent.length; i++) {
    const entry = memory.recent[i];
    if (ctx.now - entry.at > FLOW_WINDOW_MS) break;
    const mult = (ethogram[entry.activity]?.[spec.id] ?? 1) * (entry.spec?.leadsTo?.[spec.id] ?? 1);
    flow *= i === 0 ? mult : Math.pow(mult, 0.6);
  }

  let tempo = 1;
  if (spec.tempo === 'active') {
    tempo = (0.45 + 0.9 * ctx.circadian) * (0.5 + 0.7 * ctx.mood.energy) * (1 + 0.6 * ctx.mood.arousal);
  } else if (spec.tempo === 'restful') {
    tempo = (1.4 - 0.6 * ctx.circadian) * (1.45 - 0.65 * ctx.mood.energy) * (1 - 0.5 * ctx.mood.arousal);
  }

  return { spec, base, need, novelty, flow, tempo, score: base * need * novelty * flow * Math.max(0, tempo) };
}

export function scoreBehaviors(
  specs: readonly AutonomousBehaviorSpec[],
  ctx: BehaviorContext,
  memory: BehaviorMemory
): ScoredBehavior[] {
  return specs.map(spec => scoreBehavior(spec, ctx, memory)).filter(entry => entry.score > 0);
}

/** Roulette-wheel sampling proportional to utility. */
export function pickScored(scored: readonly ScoredBehavior[], random: () => number = Math.random): ScoredBehavior | null {
  if (scored.length === 0) return null;
  const total = scored.reduce((sum, item) => sum + item.score, 0);
  let roll = random() * total;
  for (const item of scored) {
    roll -= item.score;
    if (roll <= 0) return item;
  }
  return scored[scored.length - 1];
}

/** Compact decision record for debug HUDs ("why is it doing that?"). */
export function describeDecision(
  chosen: ScoredBehavior,
  scored: readonly ScoredBehavior[],
  urge: DriveName | 'sleep' | null
): PetThought {
  const total = scored.reduce((sum, item) => sum + item.score, 0) || 1;
  const candidates = [...scored]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(item => ({ id: item.spec.id, label: item.spec.label, score: clamp(item.score / total, 0, 1) }));
  return { chosenId: chosen.spec.id, chosenLabel: chosen.spec.label, candidates, urge };
}
