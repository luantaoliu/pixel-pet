import { behaviorRegistryVersion, resolveSpeciesBehaviors } from '../behaviors/registry';
import type {
  ActivityTag,
  ActivityVisualResolver,
  DriveName,
  PetActivity,
  PetBodyMetrics,
  PetEthogram,
  PetPose,
  PetSpeciesDefinition,
} from '../types';
import { builtinActivityTags } from './activities';
import { resolveRhythm, type ResolvedRhythm } from './rhythm';

/**
 * Everything the core needs to know about a species beyond its sprites, with defaults filled in.
 * This is the single reading point of the "species contract": the brain, the drive model, the
 * behavior selector and the renderer all ask here instead of assuming a cat.
 */
export interface SpeciesTraits {
  readonly metrics: PetBodyMetrics;
  /** Shared follow-up tendencies with the species' own on top. */
  readonly ethogram: PetEthogram;
  /** Seconds for each need to climb from 0 to 1 at metabolism 1. */
  readonly fillSeconds: Readonly<Record<DriveName, number>>;
  readonly rhythm: ResolvedRhythm;
  readonly walkCycle: readonly PetPose[];
  readonly runCycle: readonly PetPose[];
  /** Poses that mean "striding": the renderer swaps them for the distance-driven gait frame. */
  readonly stridePoses: ReadonlySet<PetPose>;
  /** Categories of an activity: species definition > behavior plugin > built-in classification. */
  tagsOf(activity: PetActivity): ReadonlySet<ActivityTag>;
  /** Look of a species-owned activity, if the species declared one. */
  visualOf(activity: PetActivity): ActivityVisualResolver | undefined;
}

/** What tends to follow what for most four-legged pets (multipliers on the follow-up's odds). */
export const DEFAULT_ETHOGRAM: PetEthogram = {
  sleep: { stretch: 6, yawn: 4, 'shake-off': 1.6 },
  'curl-ball': { stretch: 6, yawn: 4 },
  'nod-off': { yawn: 2 },
  'eat-prop': { 'curl-ball': 1.8, sunbathe: 1.5, rest: 1.5 },
  zoomies: { rest: 2, sit: 1.5 },
  'swat-prop': { sit: 1.3 },
  stretch: { wander: 2.2, 'scratch-ear': 1.4, 'climb-platform': 1.6 },
  yawn: { 'nod-off': 2.2, stretch: 2.2, 'curl-ball': 1.6 },
  sunbathe: { stretch: 2.6, yawn: 2 },
  'belly-trap': { stretch: 1.6 },
  dizzy: { 'shake-off': 2.4 },
  bonk: { 'shake-off': 2.5 },
  fall: { 'shake-off': 2.6 },
  held: { 'shake-off': 3 },
  purr: { 'belly-trap': 1.8, rest: 1.4 },
  sneeze: { 'shake-off': 1.5 },
};

/** Minutes for each need to build from nothing to unbearable while awake and idle. */
export const DEFAULT_NEED_MINUTES: Readonly<Record<DriveName, number>> = {
  hunger: 14,
  boredom: 4,
  grooming: 6,
  social: 7,
};

const DEFAULT_WALK_CYCLE: readonly PetPose[] = ['walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6'];
/** Gallop: flight -> front paws plant -> gather -> hind legs drive (see quadruped-kit). */
const DEFAULT_RUN_CYCLE: readonly PetPose[] = ['run1', 'run2', 'run3', 'run4'];

/** The built-in cat measures 128x72 screen pixels; every default below is its proportion. */
const REF_WIDTH = 128;
const REF_HEIGHT = 72;

/** Body metrics scaled from the sprite size, with the species' own numbers on top. */
export function resolveBodyMetrics(species: PetSpeciesDefinition): PetBodyMetrics {
  const sx = (species.grid.width * species.pixelSize) / REF_WIDTH;
  const sy = (species.grid.height * species.pixelSize) / REF_HEIGHT;
  const given = species.metrics ?? {};
  return {
    head: given.head ?? { x: Math.round(30 * sx), y: Math.round(40 * sy) },
    paw: given.paw ?? { x: Math.round(36 * sx), y: Math.round(34 * sy) },
    restNose: given.restNose ?? { x: Math.round(38 * sx), y: Math.round(16 * sy) },
    emoteY: given.emoteY ?? Math.round(66 * sy),
    shadowWidth: given.shadowWidth ?? Math.round(68 * sx),
    reach: given.reach ?? Math.round(36 * sx),
    rumpColumn: given.rumpColumn ?? Math.round((species.grid.width * 19) / 32),
  };
}

function mergeEthogram(base: PetEthogram, extra: PetEthogram | undefined): PetEthogram {
  if (!extra) return base;
  const merged: Record<string, Readonly<Record<string, number>>> = { ...base };
  for (const [activity, followUps] of Object.entries(extra)) {
    merged[activity] = { ...merged[activity], ...followUps };
  }
  return merged;
}

const cache = new WeakMap<PetSpeciesDefinition, SpeciesTraits>();

export function speciesTraits(species: PetSpeciesDefinition): SpeciesTraits {
  const cached = cache.get(species);
  if (cached) return cached;

  const walkCycle = species.gaits?.walk?.length ? species.gaits.walk : DEFAULT_WALK_CYCLE;
  const runCycle = species.gaits?.run?.length ? species.gaits.run : DEFAULT_RUN_CYCLE;

  const fillSeconds = {} as Record<DriveName, number>;
  for (const name of Object.keys(DEFAULT_NEED_MINUTES) as DriveName[]) {
    const minutes = species.needs?.[name];
    fillSeconds[name] = (typeof minutes === 'number' && minutes > 0 ? minutes : DEFAULT_NEED_MINUTES[name]) * 60;
  }

  // Tags declared by behavior plugins are looked up lazily: plugins may be registered after the
  // species is first used, so the per-activity cache is dropped whenever the registry changes.
  let tagCache = new Map<string, ReadonlySet<ActivityTag>>();
  let tagCacheVersion = -1;
  const tagsOf = (activity: PetActivity): ReadonlySet<ActivityTag> => {
    const version = behaviorRegistryVersion();
    if (version !== tagCacheVersion) {
      tagCache = new Map();
      tagCacheVersion = version;
    }
    let tags = tagCache.get(activity);
    if (!tags) {
      const declared =
        species.activities?.[activity]?.tags ??
        resolveSpeciesBehaviors(species).find(spec => spec.activity === activity && spec.tags)?.tags;
      tags = declared ? new Set(declared) : builtinActivityTags(activity);
      tagCache.set(activity, tags);
    }
    return tags;
  };

  const traits: SpeciesTraits = {
    metrics: resolveBodyMetrics(species),
    ethogram: mergeEthogram(DEFAULT_ETHOGRAM, species.ethogram),
    fillSeconds,
    rhythm: resolveRhythm(species.rhythm),
    walkCycle,
    runCycle,
    stridePoses: new Set<PetPose>([...DEFAULT_WALK_CYCLE, ...walkCycle]),
    tagsOf,
    visualOf: activity => species.activities?.[activity]?.visual,
  };
  cache.set(species, traits);
  return traits;
}
