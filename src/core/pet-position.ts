import type { PlatformSurface, WorldLayout } from '../types';
import type { PetPhysics } from './physics';
import { clamp } from './spring';

export interface PetPosition {
  x: number;
  y: number;
  facing: -1 | 1;
  surface?: { floor: boolean; elementId: string; label: string; offset: number };
}

export function capturePosition(pet: PetPhysics, layout: WorldLayout): PetPosition {
  const surface = layout.allSurfaces.find(item => item.id === pet.groundedSurfaceId);
  const position: PetPosition = {
    x: pet.x / Math.max(1, layout.viewportWidth),
    y: pet.y / Math.max(1, layout.viewportHeight),
    facing: pet.facing,
  };
  if (pet.mode === 'ground' && surface) {
    position.surface = {
      floor: surface.isViewportFloor,
      elementId: surface.element?.id ?? '',
      label: surface.label,
      offset: (pet.x - surface.left) / Math.max(1, surface.right - surface.left),
    };
  }
  return position;
}

export function restorePosition(pet: PetPhysics, layout: WorldLayout, saved?: PetPosition): void {
  if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return;
  const x = clamp(saved.x * layout.viewportWidth, layout.minX, layout.maxX);
  const y = clamp(saved.y * layout.viewportHeight, layout.minY, layout.floor.y);
  const anchor = saved.surface;
  pet.facing = saved.facing === 1 ? 1 : -1;
  if (anchor && Number.isFinite(anchor.offset)) {
    // Generated platform IDs depend on discovery order. Prefer a DOM ID, then fall back to a non-empty label near the saved position.
    const byId = anchor.elementId
      ? layout.platforms.filter(item => item.element?.id === anchor.elementId)
      : [];
    const matches =
      byId.length > 0
        ? byId
        : anchor.label
          ? layout.platforms.filter(item => item.label === anchor.label)
          : [];
    const distance = (item: PlatformSurface) =>
      Math.hypot(item.left + anchor.offset * (item.right - item.left) - x, item.y - y);
    const surface = anchor.floor ? layout.floor : matches.sort((a, b) => distance(a) - distance(b))[0];
    if (surface) {
      pet.perch(surface, surface.left + (surface.right - surface.left) * clamp(anchor.offset, 0, 1));
      return;
    }
  }
  // The platform disappeared or the page was closed mid-drag. Gravity finds the next landing.
  pet.x = x;
  pet.y = y;
  pet.launchFreefall();
}
