import { ACTIVITY_TAGS } from '../core/activities';
import { POSE_FALLBACK, resolveAvailablePose } from '../render/pixel-composer';
import type {
  BuiltinPetEmotes,
  BuiltinPetPose,
  PetEmotes,
  PetPose,
  PetSkinDefinition,
  PetSpeciesDefinition,
} from '../types';

/** The only frame a species has to draw; every other built-in pose falls back toward it. */
const REQUIRED_POSES: readonly PetPose[] = ['stand'];

export const DEFAULT_EMOTES: BuiltinPetEmotes = Object.freeze({
  greet: ['♥', '♪', '打招呼'],
  purr: ['♥', 'HP+1', '♪'],
  curious: ['?', '盯…', '嗅嗅'],
  startle: ['?!', '惊!'],
  angry: ['#!', '怒!', '警觉!'],
  sulk: ['冷战中', '无视…'],
  forgive: ['消气', '好感+1', '♥'],
  swat: ['拍飞!', '暴击!', '啪!'],
  eat: ['嚼嚼', '饱食+1', '♥'],
  sleep: ['z', 'Z'],
  nodOff: ['困意+1', '点头…'],
  lateNight: ['深夜模式', '困意+1', 'Zzz'],
  celebrate: ['CLEAR!', '★', '撒花!'],
  peerGreet: ['嗅嗅', '打招呼', '♥'],
  peerSwat: ['推开!', '啪!'],
  attention: ['贴近…', '♪', '摇晃'],
  zoomies: ['冲刺!', '暴走!', '加速!'],
  phantom: ['虚空索敌', '锁定!', '?'],
  safeLand: ['稳!', '完美落地'],
  crashLand: ['啪叽!', '眩晕…', 'HP-1'],
  saveFace: ['装作无事', '强行理毛'],
  welcomeBack: ['已上线', '盯…'],
  bonk: ['咚!', '命中!', '?!'],
  belly: ['翻肚皮'],
  bellyTrap: ['反击!', '暴击!'],
  ledgePeek: ['探头…', '张望…'],
  pokeCursor: ['试探', '戳!'],
  hungry: ['饿…', '开饭?', '咕噜~'],
  slowBlink: ['眨…', '♥'],
  dream: ['…', 'zZ'],
  stare: ['盯…'],
  caught: ['抓到了!'],
  missed: ['扑空…'],
  enough: ['够了…'],
  dozing: ['Zz…', '别吵…'],
  bondUp: ['亲近 +1 ♥'],
  bondMax: ['♥♥♥'],
});

/**
 * A species' lines: the defaults, with any of them replaced and any number of the species'
 * own keys added (`createEmotes({ greet: ['吱!'], stuffCheeks: ['塞塞塞'] })`).
 */
export function createEmotes(
  overrides?: Partial<BuiltinPetEmotes> & Readonly<Record<string, readonly string[]>>
): PetEmotes {
  return Object.freeze({ ...DEFAULT_EMOTES, ...overrides }) as PetEmotes;
}

function validateFramesAndPalette(
  label: string,
  frames: Partial<Record<PetPose, readonly string[]>>,
  palette: Readonly<Record<string, string>>
): string[] {
  const errors: string[] = [];
  for (const pose of REQUIRED_POSES) {
    const frame = frames[pose];
    if (!frame || frame.length === 0) {
      errors.push(`${label} missing required pose frame "${pose}".`);
    }
  }
  for (const pose of Object.keys(frames) as PetPose[]) {
    const frame = frames[pose];
    if (!frame) continue;
    for (let y = 0; y < frame.length; y++) {
      const row = frame[y];
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        if (ch !== '.' && ch !== ' ' && !palette[ch]) {
          errors.push(`${label} pose "${pose}" uses undefined palette token "${ch}" at (${x}, ${y}).`);
          break;
        }
      }
    }
  }
  return errors;
}

/** Validates and freezes a standalone skin definition (palette + frames + eyeAnchors). */
export function defineSkin(skin: PetSkinDefinition): PetSkinDefinition {
  const errors: string[] = [];
  if (!skin.id.trim()) errors.push('Skin "id" must be non-empty.');
  if (!skin.name.trim()) errors.push('Skin "name" must be non-empty.');
  errors.push(...validateFramesAndPalette(`Skin "${skin.id || '?'}"`, skin.frames, skin.palette));
  if (errors.length > 0) {
    throw new Error(`[vue-pixel-pet] Invalid skin:\n- ${errors.join('\n- ')}`);
  }
  return Object.freeze(skin);
}

const speciesRegistry = new Map<string, PetSpeciesDefinition>();
const extraSkinsRegistry = new Map<string, Map<string, PetSkinDefinition>>();

/** Checks the optional parts of the species contract (anything omitted is fine). */
function validateContract(definition: PetSpeciesDefinition): string[] {
  const errors: string[] = [];
  const checkTags = (owner: string, tags: readonly string[] | undefined) => {
    for (const tag of tags ?? []) {
      if (!ACTIVITY_TAGS.has(tag as never)) {
        errors.push(`${owner} uses unknown activity tag "${tag}" (known: ${[...ACTIVITY_TAGS].join(', ')}).`);
      }
    }
  };

  for (const [activity, def] of Object.entries(definition.activities ?? {})) {
    checkTags(`Species "activities.${activity}"`, def.tags);
    if (def.visual !== undefined && typeof def.visual !== 'function') {
      errors.push(`Species "activities.${activity}.visual" must be a function.`);
    }
  }
  for (const spec of definition.behaviors?.extra ?? []) {
    checkTags(`Behavior "${spec.id}"`, spec.tags);
  }

  for (const gait of ['walk', 'run'] as const) {
    const cycle = definition.gaits?.[gait];
    if (cycle !== undefined && cycle.length === 0) {
      errors.push(`Species "gaits.${gait}" must list at least one pose (or be omitted).`);
    }
  }

  for (const [need, minutes] of Object.entries(definition.needs ?? {})) {
    if (typeof minutes !== 'number' || !(minutes > 0)) {
      errors.push(`Species "needs.${need}" must be a positive number of minutes.`);
    }
  }

  const metrics = definition.metrics;
  if (metrics) {
    for (const key of ['emoteY', 'shadowWidth', 'reach', 'rumpColumn'] as const) {
      const value = metrics[key];
      if (value !== undefined && !(value >= 0)) errors.push(`Species "metrics.${key}" must be a non-negative number.`);
    }
  }

  const rhythm = definition.rhythm;
  if (
    rhythm !== undefined &&
    rhythm !== 'crepuscular' &&
    rhythm !== 'diurnal' &&
    rhythm !== 'nocturnal' &&
    !(typeof rhythm === 'object' && typeof rhythm.activity === 'function')
  ) {
    errors.push('Species "rhythm" must be "crepuscular", "diurnal", "nocturnal" or { activity(hour) }.');
  }

  for (const [name, entry] of Object.entries(definition.voice ?? {})) {
    if (entry !== null && typeof entry !== 'function' && typeof entry !== 'string') {
      errors.push(`Species "voice.${name}" must be a recipe function, the name of another sound, or null.`);
    }
  }
  return errors;
}

/** Validates and freezes a PetSpeciesDefinition. */
export function definePet(definition: PetSpeciesDefinition): PetSpeciesDefinition {
  const errors: string[] = [];

  if (!definition.id.trim()) errors.push('Species "id" must be a non-empty string.');
  if (!definition.name.trim()) errors.push('Species "name" must be a non-empty string.');
  if (!definition.profile?.bio?.trim()) {
    errors.push('Species "profile.bio" must describe the pet and its personality.');
  }
  if (!definition.profile?.summary?.trim()) {
    errors.push('Species "profile.summary" must be a non-empty one-line tagline.');
  }

  for (const axis of ['aloofness', 'chaos', 'playfulness', 'laziness', 'pride'] as const) {
    const val = definition.temperament?.[axis];
    if (typeof val !== 'number' || val < 0 || val > 1) {
      errors.push(`Species "temperament.${axis}" must be a number in [0, 1].`);
    }
  }

  if (definition.grid.width <= 0 || definition.grid.height <= 0) {
    errors.push('Species "grid" dimensions must be positive.');
  }

  errors.push(
    ...validateFramesAndPalette(
      `Species "${definition.id || '?'}"`,
      definition.frames,
      definition.palette
    )
  );
  errors.push(...validateContract(definition));

  if (errors.length > 0) {
    throw new Error(
      `[vue-pixel-pet] Invalid species "${definition.id || '?'}":\n- ${errors.join('\n- ')}`
    );
  }

  return Object.freeze(definition);
}

/** What `auditSpecies` reports about a species (or one of its skins). */
export interface SpeciesAudit {
  speciesId: string;
  skinId: string | null;
  /** Poses with a frame of their own. */
  drawn: PetPose[];
  /** Built-in poses without a frame, and the frame that stands in for each. */
  borrowed: Array<{ pose: BuiltinPetPose; shownAs: PetPose }>;
  /** The species' own pose names (not part of the built-in vocabulary). */
  custom: PetPose[];
  /** Which optional parts of the species contract are filled in. */
  contract: {
    rig: { tail: boolean; spine: boolean; ears: boolean };
    liveEyes: boolean;
    metrics: boolean;
    bodyLanguage: boolean;
    voice: boolean;
    rhythm: boolean;
    needs: boolean;
    ethogram: boolean;
    activities: string[];
  };
}

/**
 * A progress report for whoever is drawing a new animal: which poses exist, which built-in ones
 * still borrow another frame (and which), and which optional parts of the contract are in place.
 * Nothing here is an error — a species runs from its very first `stand` frame.
 */
export function auditSpecies(species: PetSpeciesDefinition, skinId?: string): SpeciesAudit {
  const skin = skinId ? resolveSkinForSpecies(species, skinId) : null;
  const frames = skin?.frames ?? species.frames;
  const rig = skin ? skin.rig : species.rig;
  const eyeAnchors = skin?.eyeAnchors ?? species.eyeAnchors;
  const builtin = ['stand', ...Object.keys(POSE_FALLBACK)] as BuiltinPetPose[];
  const builtinSet = new Set<string>(builtin);
  const drawn = (Object.keys(frames) as PetPose[]).filter(pose => !!frames[pose]);

  return {
    speciesId: species.id,
    skinId: skin?.id ?? null,
    drawn,
    borrowed: builtin
      .filter(pose => !frames[pose])
      .map(pose => ({ pose, shownAs: resolveAvailablePose(frames, pose, species.poses) })),
    custom: drawn.filter(pose => !builtinSet.has(pose)),
    contract: {
      rig: {
        tail: !!rig?.tail && Object.keys(rig.tailAnchors).length > 0,
        spine: Object.keys(rig?.spines ?? {}).length > 0,
        ears: Object.keys(rig?.ears ?? {}).length > 0,
      },
      liveEyes: Object.keys(eyeAnchors ?? {}).length > 0,
      metrics: !!species.metrics,
      bodyLanguage: !!species.bodyLanguage,
      voice: Object.keys(species.voice ?? {}).length > 0,
      rhythm: species.rhythm !== undefined,
      needs: Object.keys(species.needs ?? {}).length > 0,
      ethogram: Object.keys(species.ethogram ?? {}).length > 0,
      activities: Object.keys(species.activities ?? {}),
    },
  };
}

/** Registers a species so <VPet species="id" /> can instantiate it by ID. */
export function registerPet(species: PetSpeciesDefinition): PetSpeciesDefinition {
  speciesRegistry.set(species.id, species);
  return species;
}

/** Attaches an additional custom skin to any registered species at runtime. */
export function registerSkin(speciesId: string, skin: PetSkinDefinition): PetSkinDefinition {
  let map = extraSkinsRegistry.get(speciesId);
  if (!map) {
    map = new Map();
    extraSkinsRegistry.set(speciesId, map);
  }
  map.set(skin.id, skin);
  return skin;
}

/** Resolves a species input (ID or direct object) + optional skin ID (falling back to defaultSkin). */
export function resolveSpeciesAndSkin(
  input?: string | PetSpeciesDefinition,
  explicitSkinId?: string
): { species: PetSpeciesDefinition; skin: PetSkinDefinition | null } | undefined {
  const species =
    input && typeof input === 'object'
      ? input
      : (input ? speciesRegistry.get(input) : undefined) ?? speciesRegistry.values().next().value;
  if (!species) return undefined;

  const skin =
    resolveSkinForSpecies(species, explicitSkinId) ??
    (species.defaultSkin ? resolveSkinForSpecies(species, species.defaultSkin) : null);

  return { species, skin };
}

export function resolveSkinForSpecies(
  species: PetSpeciesDefinition,
  skinId?: string
): PetSkinDefinition | null {
  const key = skinId ?? species.defaultSkin;
  if (!key) return null;
  const extra = extraSkinsRegistry.get(species.id)?.get(key);
  if (extra) return extra;
  return species.skins?.[key] ?? null;
}

export function listSkinsForSpecies(species: PetSpeciesDefinition): PetSkinDefinition[] {
  const combined = new Map<string, PetSkinDefinition>();
  if (species.skins) {
    for (const [id, sk] of Object.entries(species.skins)) {
      combined.set(id, sk);
    }
  }
  const extras = extraSkinsRegistry.get(species.id);
  if (extras) {
    for (const [id, sk] of extras.entries()) {
      combined.set(id, sk);
    }
  }
  return [...combined.values()];
}

export function getPetSpecies(id?: string): PetSpeciesDefinition | undefined {
  return resolveSpeciesAndSkin(id)?.species;
}

export function listPetSpecies(): PetSpeciesDefinition[] {
  return [...speciesRegistry.values()];
}
