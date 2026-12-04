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
} from './species/registry';
export { defineProp, registerProp, getPropDefinition, listPropDefinitions } from './props/registry';
export { createQuadrupedKit, hasQuadrupedPalette } from './render/quadruped-kit';
export { TailRig, NEUTRAL_TAIL, tailShapeAngle } from './render/tail-rig';
export type { TailRaster, TailStepInput } from './render/tail-rig';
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
} from './species/cat';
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
export { ETHOGRAM, scoreBehaviors } from './core/behavior-selector';
export type { BehaviorMemory, ScoredBehavior } from './core/behavior-selector';
export { SoundEngine } from './core/sound';
export { PetHub, globalPetHub, type PeerSnapshot, type PeerSocialKind } from './core/pet-hub';
export { PlatformRegistry, platformRegistry, VIEWPORT_FLOOR_ID } from './core/platform-registry';

// Public TypeScript contracts
export type {
  ActivityTransitionOptions,
  AutonomousBehaviorSpec,
  BehaviorContext,
  CorePetPose,
  DriveName,
  ExtendedPetPose,
  EyeAnchor,
  EyeState,
  LandingSummary,
  PetActivity,
  PetBehaviorConfig,
  PetController,
  PetEmotes,
  PetInteractionHooks,
  PetMoodState,
  PetOptions,
  PetPalette,
  PetPersonality,
  PetPose,
  PetProfile,
  PetPropId,
  PetReactionSignal,
  PetSkinDefinition,
  PetSnapshot,
  PetSpeciesDefinition,
  PetSpriteRig,
  PetTemperament,
  PetThought,
  PixelGrid,
  PlatformSurface,
  PropApproachStyle,
  PropDefinition,
  PropDropConfig,
  PropHandle,
  PropKind,
  PropPhysicsConfig,
  SoundEffectName,
  TailAnchor,
  TailIntent,
  TailShape,
  WorldLayout,
} from './types';
