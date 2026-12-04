import type { ActivityTag, BuiltinPetActivity, PetActivity } from '../types';

/**
 * The one place where built-in activities are classified.
 *
 * Everything else in the core asks "is this play?", "is it asleep?", "should it look ahead?"
 * through these tags and never by name — which is what lets a species bring activities of its
 * own (`'wheel-run'`, `'fetch-prop'`, `'knead'`, …) without touching the core: it declares their
 * tags on the behavior (`AutonomousBehaviorSpec.tags`) or the species (`activities[name].tags`).
 */
const BUILTIN_TAGS: Readonly<Record<BuiltinPetActivity, readonly ActivityTag[]>> = {
  // Idling
  rest: ['at-ease', 'filler'],
  'idle-stand': ['at-ease', 'filler'],
  sit: ['at-ease', 'filler'],

  // Sleep and deep rest
  sleep: ['asleep', 'deep-rest', 'eyes-ahead'],
  'nod-off': ['asleep', 'deep-rest', 'eyes-ahead', 'keep-squash'],
  'curl-ball': ['asleep', 'deep-rest', 'eyes-ahead'],
  sunbathe: ['deep-rest', 'eyes-ahead'],

  // Getting around
  wander: ['moving', 'exertion', 'eyes-ahead'],
  jump: ['filler', 'eyes-ahead'],
  fall: ['eyes-ahead'],
  held: ['keep-squash'],
  zoomies: ['play', 'moving', 'exertion', 'sprint', 'thrill', 'eyes-ahead'],
  'seek-attention': ['moving', 'watch-cursor'],

  // Reactions and moods
  boing: ['reflex', 'filler', 'delighted'],
  celebrate: ['delighted'],
  'happy-spin': ['delighted'],
  purr: ['delighted', 'keep-squash'],
  'belly-trap': ['eyes-ahead'],
  angry: [],
  sulk: [],
  startle: ['reflex', 'filler'],
  dizzy: ['reflex', 'eyes-ahead'],
  bonk: ['reflex'],
  'peer-greet': ['filler'],

  // Body care and little quirks
  stretch: ['keep-squash', 'eyes-ahead'],
  'shake-off': ['eyes-ahead'],
  'scratch-ear': ['eyes-ahead'],
  yawn: ['eyes-ahead'],
  sneeze: ['eyes-ahead'],

  // Hunting games
  'phantom-hunt': ['play', 'hunting', 'thrill'],
  'ledge-peek': ['hunting'],
  'poke-cursor': ['play', 'hunting', 'watch-cursor'],

  // Props
  'box-hide': ['play'],
  'push-prop': ['play', 'hunting'],
  // (no 'sprint': a chase only leaves it panting when it actually got up to speed, see PetBrain.stepExertion)
  'chase-prop': ['play', 'moving', 'exertion', 'thrill', 'eyes-ahead'],
  'pounce-prop': ['play', 'thrill', 'eyes-ahead'],
  'crouch-prop': ['play', 'hunting', 'thrill', 'filler', 'keep-squash', 'eyes-ahead'],
  'bat-prop': ['play', 'thrill'],
  'swat-prop': ['play', 'thrill', 'eyes-ahead'],
  'eat-prop': ['delighted', 'eyes-ahead'],
};

export const ACTIVITY_TAGS: ReadonlySet<ActivityTag> = new Set<ActivityTag>([
  'asleep',
  'deep-rest',
  'at-ease',
  'filler',
  'reflex',
  'play',
  'exertion',
  'sprint',
  'hunting',
  'moving',
  'delighted',
  'thrill',
  'eyes-ahead',
  'watch-cursor',
  'keep-squash',
]);

const NO_TAGS: ReadonlySet<ActivityTag> = new Set();
const builtinSets = new Map<string, ReadonlySet<ActivityTag>>(
  Object.entries(BUILTIN_TAGS).map(([activity, tags]) => [activity, new Set(tags)])
);

/** Tags of a built-in activity (empty for names the core does not ship). */
export function builtinActivityTags(activity: PetActivity): ReadonlySet<ActivityTag> {
  return builtinSets.get(activity) ?? NO_TAGS;
}

export function isBuiltinActivity(activity: PetActivity): activity is BuiltinPetActivity {
  return builtinSets.has(activity);
}
