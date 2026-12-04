import type {
  CorePetPose,
  PetEmotes,
  PetPose,
  PetSkinDefinition,
  PetSpeciesDefinition,
} from '../types';

const REQUIRED_CORE_POSES: readonly CorePetPose[] = [
  'loaf',
  'stand',
  'blink',
  'walk1',
  'walk2',
  'walk3',
  'walk4',
  'sit',
  'sleep',
  'dozy',
  'alert',
  'happy',
  'angry',
  'held1',
  'held2',
  'jump',
  'land',
  'crouch',
  'swat',
  'groom',
  'stretch',
  'eat',
];

export const DEFAULT_EMOTES: PetEmotes = Object.freeze({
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
  fetch: ['交货!', '掉落!'],
  hungry: ['饿…', '开饭?', '咕噜~'],
  groom: ['舔舔', '理毛中'],
  bunt: ['蹭蹭', '♥'],
  slowBlink: ['眨…', '♥'],
  chatter: ['咔咔咔', '够不着…'],
  dream: ['…', 'zZ'],
});

export function createEmotes(overrides?: Partial<PetEmotes>): PetEmotes {
  return Object.freeze({ ...DEFAULT_EMOTES, ...overrides });
}

function validateFramesAndPalette(
  label: string,
  frames: Partial<Record<PetPose, readonly string[]>>,
  palette: Readonly<Record<string, string>>
): string[] {
  const errors: string[] = [];
  for (const pose of REQUIRED_CORE_POSES) {
    const frame = frames[pose];
    if (!frame || frame.length === 0) {
      errors.push(`${label} missing required core pose frame "${pose}".`);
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

  if (errors.length > 0) {
    throw new Error(
      `[vue-pixel-pet] Invalid species "${definition.id || '?'}":\n- ${errors.join('\n- ')}`
    );
  }

  return Object.freeze(definition);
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
