/**
 * pixel-pet — Framework-agnostic pixel-art desktop pet companion library.
 *
 * Main entry bundles ONLY the lean core + Cat species (with 8 skins) + built-in props.
 * Extra species (e.g. `pixel-pet/species/dog`) stay 100% tree-shakeable!
 */

import './style.css';
import { registerBuiltins } from './builtins';

registerBuiltins();

// Primary entry
export { createPet } from './create-pet';
export { registerBuiltins } from './builtins';
export { PetProp } from './types';

// Composable behavior framework
export {
  defineBehavior,
  registerBehavior,
  listBehaviors,
  resolveSpeciesBehaviors,
} from './behaviors/registry';
export {
  builtinBehaviors,
  climbPlatformBehavior,
  zoomiesBehavior,
  phantomHuntBehavior,
  ledgePeekBehavior,
  pokeCursorBehavior,
  nodOffBehavior,
  bellyTrapBehavior,
  wanderBehavior,
  stretchBehavior,
  shakeOffBehavior,
  scratchEarBehavior,
  yawnBehavior,
  sunbatheBehavior,
  sneezeBehavior,
  curlBallBehavior,
  seekAttentionBehavior,
  sitBehavior,
  restBehavior,
} from './behaviors/builtins';

// Species, skins & prop authoring specs
export {
  definePet,
  defineSkin,
  registerPet,
  registerSkin,
  resolveSpeciesAndSkin,
  resolveSkinForSpecies,
  listSkinsForSpecies,
  getPetSpecies,
  listPetSpecies,
  DEFAULT_EMOTES,
  createEmotes,
  auditSpecies,
} from './species/registry';
export type { SpeciesAudit } from './species/registry';
export { defineProp, registerProp, getPropDefinition, listPropDefinitions } from './props/registry';
export { createQuadrupedKit, hasQuadrupedPalette } from './render/quadruped-kit';
export { TailRig, NEUTRAL_TAIL, tailShapeAngle } from './render/tail-rig';
export type { TailRaster, TailStepInput } from './render/tail-rig';
export { SpineRig, NEUTRAL_SPINE } from './render/spine-rig';
export type { SpineShape, SpineWarp } from './render/spine-rig';
export type {
  QuadrupedBodyOverrides,
  QuadrupedHeadSet,
  QuadrupedKitInput,
  QuadrupedKitOutput,
  QuadrupedTailSet,
} from './render/quadruped-kit';
export {
  composeGrid,
  prerenderGrid,
  compileSpeciesSprites,
  resolveAvailablePose,
  POSE_FALLBACK,
  EXTENDED_POSE_FALLBACK,
} from './render/pixel-composer';
export type { PixelLayer, CompiledSpeciesSprites } from './render/pixel-composer';

// Default Cat species & 7 built-in cat skins
export {
  catSpecies,
  kneadBehavior,
  groomBehavior,
  headBuntBehavior,
  hungryMeowBehavior,
  chatterBehavior,
  type CatActivity,
} from './species/cat';
// What makes a cat a cat: reusable by any feline species
export {
  felineBodyLanguage,
  felineEthogram,
  felineVoice,
  felineTailIntent,
  felineSpinePosture,
  felinePurrLevel,
} from './species/feline';
export {
  catSkins,
  tuxedoCatSkin,
  orangeCatSkin,
  calicoCatSkin,
  siameseSealSkin,
  blackCatSkin,
  silverCatSkin,
  ragdollCatSkin,
  type CatSkinId,
} from './species/cat-skins';

// Built-in props
export {
  wandProp,
  yarnBallProp,
  paperBallProp,
  driedFishProp,
  cardboardBoxProp,
  waterCupProp,
  builtinProps,
} from './props/builtins';

// Core primitives
export { DampedSpring } from './core/spring';
export { DriveSystem, circadianActivity, driveUrgency, DRIVE_NAMES } from './core/drives';
export { scoreBehaviors } from './core/behavior-selector';
export type { BehaviorMemory, ScoredBehavior } from './core/behavior-selector';
export { SoundEngine } from './core/sound';
export { GENERIC_SOUNDS } from './core/sound-library';

// The species contract: what the core asks of (and assumes about) any animal
export {
  speciesTraits,
  resolveBodyMetrics,
  DEFAULT_ETHOGRAM,
  DEFAULT_NEED_MINUTES,
  type SpeciesTraits,
} from './core/species-traits';
export { builtinActivityTags, isBuiltinActivity, ACTIVITY_TAGS } from './core/activities';
export { baseTailIntent, basePupilDilation, baseSpinePosture } from './core/body-language';
export { crepuscularActivity, diurnalActivity, nocturnalActivity, resolveRhythm } from './core/rhythm';
export { CORE_ACTIVITY_VISUALS } from './core/activity-visuals';
export { BondEconomy } from './core/bond';
export { PetHub, globalPetHub, type PeerSnapshot, type PeerSocialKind } from './core/pet-hub';
export { PlatformRegistry, platformRegistry, VIEWPORT_FLOOR_ID } from './core/platform-registry';

// Public TypeScript contracts
export type {
  ActivityTag,
  ActivityTransitionOptions,
  ActivityVisual,
  ActivityVisualResolver,
  AutonomousBehaviorSpec,
  BehaviorContext,
  BodyLanguageInput,
  BuiltinPetActivity,
  BuiltinPetEmotes,
  BuiltinPetPose,
  BuiltinSoundName,
  CorePetPose,
  DriveName,
  EarFlickPatch,
  ExtendedPetPose,
  EyeAnchor,
  EyeState,
  LandingSummary,
  PetActivity,
  PetActivityDefinition,
  PetBehaviorConfig,
  PetBodyLanguage,
  PetBodyMetrics,
  PetController,
  PetEmoteKey,
  PetEmotes,
  PetEthogram,
  PetFrames,
  PetInteractionHooks,
  PetMoodState,
  PetOptions,
  PetPalette,
  PetPersonality,
  PetPose,
  PetPoseTraits,
  PetPosture,
  PetProfile,
  PetPropId,
  PetReactionSignal,
  PetRhythm,
  PetSkinDefinition,
  PetSnapshot,
  PetSpeciesDefinition,
  PetSpriteRig,
  PetTemperament,
  PetThought,
  PetVoice,
  PixelGrid,
  PlatformConfig,
  PlatformInput,
  PlatformOptions,
  PlatformSurface,
  PropApproachStyle,
  PropDefinition,
  PropDropConfig,
  PropHandle,
  PropKind,
  PropPhysicsConfig,
  SoundEffectName,
  SoundRecipe,
  SoundSynth,
  SpineIntent,
  SpineStrip,
  TailAnchor,
  TailIntent,
  TailShape,
  WorldLayout,
} from './types';
