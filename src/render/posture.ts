import type { PetPose, PetPoseTraits } from '../types';

/** Rough body height class of a pose: used to add a soft "plop down" / "push up" when it changes. */
export type PostureLevel = 0 | 1 | 2;

const LYING = /^(loaf|dozy|sleep|curl|sunbathe|belly|dizzy|stretch)/;
const SEATED = /^(sit|groom|scratch|yawn|sneeze[12]|sulk|boxPeek|bipedal)/;

const DECLARED: Readonly<Record<string, PostureLevel>> = { lying: 0, seated: 1, standing: 2 };

/**
 * 0 = lying, 1 = sitting, 2 = on all fours.
 * A species' own poses say so in `poses[name].posture`; built-in pose names are recognized by name.
 */
export function postureLevel(pose: PetPose, poseTraits?: Readonly<Record<string, PetPoseTraits>>): PostureLevel {
  const declared = poseTraits?.[pose]?.posture;
  if (declared) return DECLARED[declared];
  if (LYING.test(pose)) return 0;
  if (SEATED.test(pose)) return 1;
  return 2;
}
