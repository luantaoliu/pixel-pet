import type { AutonomousBehaviorSpec, PetSpeciesDefinition } from '../types';

const globalBehaviors = new Map<string, AutonomousBehaviorSpec>();
let registryVersion = 0;

/** Bumps whenever the global plugin list changes (lets derived lookups refresh lazily). */
export function behaviorRegistryVersion(): number {
  return registryVersion;
}

/** Validates and freezes an AutonomousBehaviorSpec. */
export function defineBehavior(spec: AutonomousBehaviorSpec): AutonomousBehaviorSpec {
  if (!spec.id.trim()) throw new Error('[vue-pet] Behavior "id" must be non-empty.');
  return Object.freeze(spec);
}

/** Registers a reusable autonomous behavior available to all species (unless disabled). */
export function registerBehavior(spec: AutonomousBehaviorSpec): AutonomousBehaviorSpec {
  globalBehaviors.set(spec.id, spec);
  registryVersion++;
  return spec;
}

export function listBehaviors(): AutonomousBehaviorSpec[] {
  return [...globalBehaviors.values()];
}

/**
 * Resolves the effective behavior list for a given species:
 * global built-ins minus `species.behaviors.disable`, plus `species.behaviors.extra`.
 */
export function resolveSpeciesBehaviors(species: PetSpeciesDefinition): AutonomousBehaviorSpec[] {
  const disabled = new Set(species.behaviors?.disable ?? []);
  const byId = new Map<string, AutonomousBehaviorSpec>();

  for (const spec of globalBehaviors.values()) {
    if (!disabled.has(spec.id)) {
      byId.set(spec.id, spec);
    }
  }
  for (const extra of species.behaviors?.extra ?? []) {
    byId.set(extra.id, extra);
  }
  return [...byId.values()];
}
