import type { PropDefinition } from '../types';

const propRegistry = new Map<string, PropDefinition>();

/**
 * Validates and freezes a PropDefinition for use in timed drops or manual spawning.
 */
export function defineProp(definition: PropDefinition): PropDefinition {
  const errors: string[] = [];
  if (!definition.id.trim()) errors.push('Prop "id" must be non-empty.');
  if (!definition.grid.length) errors.push('Prop "grid" must not be empty.');

  for (let y = 0; y < definition.grid.length; y++) {
    const row = definition.grid[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch !== '.' && ch !== ' ' && !definition.palette[ch]) {
        errors.push(`Prop "${definition.id}" uses undefined color "${ch}" at (${x}, ${y}).`);
        break;
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`[vue-pet] Invalid prop "${definition.id || '?'}":\n- ${errors.join('\n- ')}`);
  }

  return Object.freeze(definition);
}

export function registerProp(prop: PropDefinition): PropDefinition {
  propRegistry.set(prop.id, prop);
  return prop;
}

export function getPropDefinition(id: string): PropDefinition | undefined {
  return propRegistry.get(id);
}

export function listPropDefinitions(): PropDefinition[] {
  return [...propRegistry.values()];
}
