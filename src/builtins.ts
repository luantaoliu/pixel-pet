import { builtinBehaviors } from './behaviors/builtins';
import { registerBehavior } from './behaviors/registry';
import { builtinProps } from './props/builtins';
import { registerProp } from './props/registry';
import { catSpecies } from './species/cat';
import { registerPet } from './species/registry';

let builtinsRegistered = false;

/**
 * Registers the lean default built-ins:
 * - Default Cat species (with 8 skins, default 'tuxedo')
 * - Composable built-in behaviors
 * - Built-in props
 *
 * Extra species (like `pixel-pet/species/dog`) stay tree-shakeable unless explicitly imported.
 */
export function registerBuiltins(): void {
  if (builtinsRegistered) return;
  builtinsRegistered = true;

  for (const behavior of builtinBehaviors) {
    registerBehavior(behavior);
  }
  registerPet(catSpecies);

  for (const prop of builtinProps) {
    registerProp(prop);
  }
}
