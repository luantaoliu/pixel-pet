import type { PlatformSurface, WorldLayout } from '../types';
import { clamp } from './spring';

/**
 * Architectural rule — Position is the single source of truth:
 * Fences are modeled as hollow 4-wall enclosures, not solid blocks toggled by a separate roomId state.
 * Whether a body (pet or prop) is inside a fence is always derived from its live coordinates via `roomAt`.
 * When a fence appears around a body whose center is already inside, `resolveOverlap` naturally keeps it
 * inside the 4 walls instead of teleporting it out; only a body grazing a wall from outside is nudged off.
 */

export interface Fence {
  id: string;
  roof: PlatformSurface;
  left: number;
  right: number;
  top: number;
  bottom: number;
  interior: WorldLayout;
}

export function addFence(world: WorldLayout, roof: PlatformSurface, left: number, right: number,
  bottom: number, halfWidth: number, height: number): void {
  const rawTop = roof.y;
  const cLeft = Math.max(0, left);
  const cRight = Math.min(world.viewportWidth, right);
  const cTop = Math.max(world.minY, rawTop);
  const cBottom = Math.min(world.viewportHeight, bottom);
  // A box's visible region must fit a standing pet. Nested and overlapping boxes are not rooms.
  if (cRight - cLeft < 2 * halfWidth || cBottom - cTop < height ||
      world.fences?.some(f => cLeft < f.right && cRight > f.left && cTop < f.bottom && cBottom > f.top)) return;
  const roofVisible = rawTop >= world.minY && rawTop <= world.viewportHeight - 14 && roof.left <= roof.right;
  const floor = { ...world.floor, id: roof.id + ':floor', y: cBottom, left: cLeft + halfWidth, right: cRight - halfWidth };
  const interior: WorldLayout = {
    roomId: roof.id, viewportWidth: world.viewportWidth, viewportHeight: world.viewportHeight,
    minX: floor.left, maxX: floor.right, minY: cTop + height,
    platforms: [], allSurfaces: [floor], floor
  };
  const fence: Fence = { id: roof.id, left: cLeft, right: cRight, top: cTop, bottom: cBottom, roof, interior };
  (world.fences ??= []).push(fence);
  if (roofVisible) world.platforms.push(roof);
}

/** Returns the fence whose hollow interior currently contains `(x, y - bodyHeight / 2)`. */
export function roomAt(world: WorldLayout, x: number, y: number, bodyHeight = 0): Fence | undefined {
  const cy = y - bodyHeight * 0.5;
  return world.fences?.find(f => x > f.left && x < f.right && cy > f.top && cy < f.bottom);
}

/** Derives the active layout for a body purely from its position (or its in-flight arc target). */
export function layoutFor(world: WorldLayout, x: number, y: number, bodyHeight: number,
  arcTargetSurfaceId?: string | null): WorldLayout {
  if (!world.fences?.length) return world;
  if (arcTargetSurfaceId) {
    const targetRoom = world.fences.find(f => f.interior.allSurfaces.some(s => s.id === arcTargetSurfaceId));
    return targetRoom ? targetRoom.interior : world;
  }
  return roomAt(world, x, y, bodyHeight)?.interior ?? world;
}

export function contain(body: { x: number; y: number }, layout: WorldLayout): void {
  body.x = clamp(body.x, layout.minX, layout.maxX);
  body.y = clamp(body.y, layout.minY, layout.floor.y);
}

/**
 * Resolves a discontinuity (drag release, resize, or a newly enabled fence):
 * - If the body's center is already inside a fence, keep it cleanly within that fence's 4 walls.
 * - Otherwise, nudge it clear of any outer wall it is straddling.
 */
export function resolveOverlap(world: WorldLayout, body: { x: number; y: number }, half: number, height: number): Fence | undefined {
  const inside = roomAt(world, body.x, body.y, height);
  if (inside) {
    body.x = clamp(body.x, inside.left + half, inside.right - half);
    body.y = clamp(body.y, inside.top + height, inside.bottom);
    return inside;
  }
  separate(world, body, half, height);
  return undefined;
}

interface Contact {
  fence: Fence;
  face: 'left' | 'right' | 'top' | 'bottom';
  t: number;
  x: number;
  y: number;
}

function isLeftSealed(fences: Fence[], fence: Fence, half: number, height: number, viewportWidth?: number): boolean {
  if (viewportWidth !== undefined && fence.left < 2 * half) return true;
  return fences.some(other =>
    other !== fence && other.right <= fence.left && fence.left - other.right < 2 * half &&
    other.top < fence.bottom + height && fence.top < other.bottom + height);
}

function isRightSealed(fences: Fence[], fence: Fence, half: number, height: number, viewportWidth?: number): boolean {
  if (viewportWidth !== undefined && viewportWidth - fence.right < 2 * half) return true;
  return fences.some(other =>
    other !== fence && other.left >= fence.right && other.left - fence.right < 2 * half &&
    other.top < fence.bottom + height && fence.top < other.bottom + height);
}

function overlapsFence(fences: Fence[], f: Fence, x: number, y: number, half: number, height: number, viewportWidth?: number): boolean {
  if (x <= f.left - half || x >= f.right + half || y <= f.top || y >= f.bottom + height) return false;
  if (!isLeftSealed(fences, f, half, height, viewportWidth) && y - f.top + x < f.left) return false;
  if (!isRightSealed(fences, f, half, height, viewportWidth) && y - f.top + f.right < x) return false;
  return true;
}

// Sweep the bottom centre against rectangles expanded by the body's dimensions.
// Only entering faces count: moving along a roof or away from a wall is legal.
export function sweep(fences: Fence[], x: number, y: number, endX: number, endY: number,
  half: number, height: number, viewportWidth?: number): Contact | undefined {
  const dx = endX - x, dy = endY - y;
  let hit: Contact | undefined;
  for (const fence of fences) {
    const left = fence.left - half, right = fence.right + half;
    const top = fence.top, bottom = fence.bottom + height;
    const leftSealed = isLeftSealed(fences, fence, half, height, viewportWidth);
    const rightSealed = isRightSealed(fences, fence, half, height, viewportWidth);
    // Clip against half planes. Bevel the two upper corners on passable sides so a graze
    // slides off the side instead of snapping the pet's centre onto the roof.
    let enter = -Infinity, exit = Infinity;
    let face: Contact['face'] = 'top';
    function clip(distance: number, speed: number, side: Contact['face']): void {
      if (speed === 0) {
        if (distance <= 0) exit = -Infinity;
      } else if (speed < 0) {
        exit = Math.min(exit, -distance / speed);
      } else if (-distance / speed > enter) {
        enter = -distance / speed;
        face = side;
      }
    }
    clip(y - top, dy, 'top');
    clip(bottom - y, -dy, 'bottom');
    clip(x - left, dx, 'left');
    clip(right - x, -dx, 'right');
    if (!leftSealed) clip(x - fence.left + y - top, dx + dy, 'left');
    if (!rightSealed) clip(fence.right - x + y - top, dy - dx, 'right');
    if (enter >= -1e-8 && enter <= 1 && enter < exit && (!hit || enter < hit.t)) {
      const t = Math.max(0, enter);
      hit = { fence, face, t, x: x + dx * t, y: y + dy * t };
    }
  }
  return hit;
}

// Only for discontinuities (drag release, resize or a newly inserted wall).
export function separate(world: WorldLayout, body: {x: number; y: number}, half: number, height: number): void {
  const fences = world.fences;
  if (!fences?.length) return;
  const maxX = Math.max(half, world.viewportWidth - half);
  const inBounds = (p: { x: number; y: number }) =>
    p.x >= half && p.x <= maxX && p.y >= world.minY && p.y <= world.viewportHeight;
  const isFree = (p: { x: number; y: number }) =>
    fences.every(other => !overlapsFence(fences, other, p.x, p.y, half, height, world.viewportWidth));
  const distance = (p: { x: number; y: number }) => Math.abs(p.x - body.x) + Math.abs(p.y - body.y);

  for (let pass = 0; pass < 4; pass++) {
    const overlapping = fences.filter(f => overlapsFence(fences, f, body.x, body.y, half, height, world.viewportWidth));
    if (!overlapping.length) return;
    const candidates: { x: number; y: number }[] = [];
    for (const f of overlapping) {
      candidates.push(
        { x: clamp(body.x, half, maxX), y: f.top },
        { x: f.left - half, y: body.y },
        { x: f.right + half, y: body.y },
        { x: clamp(body.x, half, maxX), y: f.bottom + height }
      );
    }
    const valid = candidates.filter(inBounds);
    const free = valid.filter(isFree);
    const pool = free.length ? free : valid;
    const target = pool.sort((a, b) => distance(a) - distance(b))[0];
    if (target) {
      Object.assign(body, target);
      if (free.length) return;
    } else {
      // Squeezed with no single-axis exit: lift onto the highest overlapping roof.
      body.x = clamp(body.x, half, maxX);
      body.y = Math.max(world.minY, Math.min(...overlapping.map(f => f.top)));
      return;
    }
  }
}

// Choose a legal destination before takeoff; never correct a jump in flight.
export function landingX(world: WorldLayout, target: PlatformSurface, x: number): number | undefined {
  const walls = world.fences?.filter(f => target.y > f.top && target.y < f.bottom + world.bodyHeight!);
  if (!walls?.length) return x;
  const candidates = [clamp(x, target.left, target.right)];
  for (const wall of walls) candidates.push(wall.left - world.minX, wall.right + world.minX);
  return candidates.filter(p => p >= target.left && p <= target.right &&
    walls.every(f => p <= f.left - world.minX || p >= f.right + world.minX))
    .sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0];
}
