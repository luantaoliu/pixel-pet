import { landingX, sweep } from './fences';
import type { PlatformSurface, WorldLayout } from '../types';
import { clamp, DampedSpring } from './spring';

export type BodyMode = 'ground' | 'air' | 'held' | 'arc';

export interface LandingEvent {
  surface: PlatformSurface;
  impactSpeed: number;
  dropHeight: number;
  final: boolean;
}

export interface ArcTravel {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  peakHeight: number;
  elapsed: number;
  duration: number;
  targetSurfaceId: string;
  pounce: boolean;
}

const GRAVITY = 1580; // px/s²

/** Distance (px) covered by one full 6-frame walk cycle: short quick steps when strolling, long bounds when sprinting. */
export function strideLength(speedPxPerSec: number): number {
  return clamp(21 + speedPxPerSec * 0.16, 24, 52);
}

/**
 * 2D physics body + damped spring rig for the pet.
 * Handles surface grounding, platform disappearance detection, parabolic jumps,
 * gravity drops with bounce, and Q-bounce squash/tilt/hop springs.
 */
export class PetPhysics {
  x = 240;
  y = 240;
  vx = 0;
  vy = 0;
  facing: -1 | 1 = -1;
  mode: BodyMode = 'ground';

  groundedSurfaceId: string | null = null;
  lastGroundedY = 0;

  /** Current ground speed along `facing` (px/s). Eases in/out instead of snapping to the requested pace. */
  groundSpeed = 0;
  /** 0..1 phase of the walk cycle, advanced by distance actually travelled (no foot sliding). */
  stridePhase = 0;
  private walkRequested = false;
  private lastWalkFacing: -1 | 1 = -1;
  private bouncedInAir = false;
  private arc: ArcTravel | null = null;

  get arcTargetSurfaceId(): string | null {
    return this.mode === 'arc' ? this.arc?.targetSurfaceId ?? null : null;
  }

  // Damped spring rig for Q-bounce feel
  readonly squash = new DampedSpring(1, 310, 12);
  readonly tilt = new DampedSpring(0, 130, 8);
  readonly hop = new DampedSpring(0, 420, 17);

  configureBounce(stiffness: number, damping: number): void {
    this.squash.stiffness = stiffness;
    this.squash.damping = damping;
  }

  /** Places the pet cleanly onto a surface. */
  perch(surface: PlatformSurface, atX = this.x): void {
    this.x = clamp(atX, surface.left, surface.right);
    this.y = surface.y;
    this.vx = 0;
    this.vy = 0;
    this.mode = 'ground';
    this.groundedSurfaceId = surface.id;
    this.lastGroundedY = surface.y;
    this.bouncedInAir = false;
    this.arc = null;
    this.groundSpeed = 0;
    this.tilt.target = 0;
    this.squash.target = 1;
  }

  /**
   * Checks whether our grounded surface moved, resized, or vanished (e.g. route change
   * to a page without v-pet-platform). Returns true when footing disappeared!
   */
  reconcileWithLayout(layout: WorldLayout): { footingLost: boolean; surface?: PlatformSurface } {
    if (this.mode === 'held' || this.mode === 'arc') {
      this.x = clamp(this.x, layout.minX, layout.maxX);
      return { footingLost: false };
    }

    if (this.mode === 'air') {
      this.x = clamp(this.x, layout.minX, layout.maxX);
      return { footingLost: false };
    }

    // Grounded: look up our current surface
    const surface = layout.allSurfaces.find(s => s.id === this.groundedSurfaceId);
    if (!surface) {
      // The platform we were standing on disappeared!
      this.groundedSurfaceId = null;
      this.lastGroundedY = this.y;
      return { footingLost: true };
    }

    // Platform is still here — keep feet locked to its Y (smoothly follows scroll/resize)
    const oldY = this.y;
    this.y = surface.y;
    if (this.x < surface.left || this.x > surface.right) {
      // If surface narrowed out from under the pet, either clamp on floor or fall off ledge
      if (surface.isViewportFloor) {
        this.x = clamp(this.x, surface.left, surface.right);
      } else if (Math.abs(this.x - clamp(this.x, surface.left, surface.right)) > 26) {
        this.groundedSurfaceId = null;
        this.lastGroundedY = oldY;
        return { footingLost: true };
      } else {
        this.x = clamp(this.x, surface.left, surface.right);
      }
    }
    this.lastGroundedY = this.y;
    return { footingLost: false, surface };
  }

  /** Starts a free-fall / ballistic throw (used after drag release or when platform vanishes). */
  launchFreefall(vx = 0, vy = 0): void {
    this.mode = 'air';
    this.groundedSurfaceId = null;
    this.lastGroundedY = this.y;
    this.vx = vx;
    this.vy = vy;
    this.bouncedInAir = false;
    this.arc = null;
  }

  get isPouncing(): boolean {
    return this.mode === 'arc' && !!this.arc?.pounce;
  }

  get arcProgress(): number {
    if (this.mode !== 'arc' || !this.arc || this.arc.duration <= 0) return 0;
    return clamp(this.arc.elapsed / this.arc.duration, 0, 1);
  }

  /** Starts a guaranteed parabolic arc jump onto a target surface (up, down, or predatory pounce). */
  launchArcJump(targetSurface: PlatformSurface, targetX: number, pounce = false, speed = 1): void {
    const endX = clamp(targetX, targetSurface.left, targetSurface.right);
    const dx = endX - this.x;
    const dy = targetSurface.y - this.y;
    const dist = Math.hypot(dx, dy);
    const pace = clamp(speed, 0.4, 2.4);
    const duration = (pounce
      ? clamp(0.42 + dist / 760, 0.42, 0.64)
      : clamp(0.5 + dist / 860, 0.5, 0.86)) / pace;
    const peakHeight = pounce
      ? clamp(24 + dist * 0.16, 24, 52)
      : clamp(Math.max(42, Math.abs(dy) * 0.3 + 32), 42, 125);

    if (Math.abs(dx) > 4) {
      this.facing = dx > 0 ? 1 : -1;
    }

    this.mode = 'arc';
    this.groundedSurfaceId = null;
    this.lastGroundedY = this.y;
    this.vx = 0;
    this.vy = 0;
    this.arc = {
      startX: this.x,
      startY: this.y,
      endX,
      endY: targetSurface.y,
      peakHeight,
      elapsed: 0,
      duration,
      targetSurfaceId: targetSurface.id,
      pounce,
    };
    this.squash.value = pounce ? 1.24 : 1.2;
    this.squash.target = 1;
    this.squash.impulse(-0.55);
  }

  /**
   * Walks along the current surface toward `facing`, easing the actual ground speed toward the
   * requested pace (quick push-off, quicker braking). Returns true if a boundary was reached.
   */
  walkStep(speedPxPerSec: number, dt: number, surface: PlatformSurface): boolean {
    this.walkRequested = true;
    if (this.facing !== this.lastWalkFacing) {
      // Turning around kills most of the momentum
      this.groundSpeed *= 0.3;
      this.lastWalkFacing = this.facing;
    }
    const accel = Math.max(240, speedPxPerSec * 4.2);
    if (this.groundSpeed < speedPxPerSec) {
      this.groundSpeed = Math.min(speedPxPerSec, this.groundSpeed + accel * dt);
    } else {
      this.groundSpeed = Math.max(speedPxPerSec, this.groundSpeed - accel * 1.5 * dt);
    }
    return this.advanceOnGround(this.groundSpeed * dt, surface);
  }

  /** Instant burst of ground speed that then coasts to a stop (lunges, recoils, skids). */
  lunge(speedPxPerSec: number): void {
    if (this.mode !== 'ground') return;
    this.lastWalkFacing = this.facing;
    this.groundSpeed = Math.max(this.groundSpeed, speedPxPerSec);
  }

  private advanceOnGround(distance: number, surface: PlatformSurface): boolean {
    const startX = this.x;
    const nextX = this.x + this.facing * distance;
    let hitEdge = false;
    if (nextX <= surface.left) {
      this.x = surface.left;
      hitEdge = true;
    } else if (nextX >= surface.right) {
      this.x = surface.right;
      hitEdge = true;
    } else {
      this.x = nextX;
      this.y = surface.y;
    }
    const moved = Math.abs(this.x - startX);
    if (moved > 0) {
      this.stridePhase = (this.stridePhase + moved / strideLength(this.groundSpeed)) % 1;
    }
    if (hitEdge) this.groundSpeed = 0;
    return hitEdge;
  }

  /** Finds the highest surface beneath (atX, startY..endY). */
  findSurfaceBelow(layout: WorldLayout, atX: number, startY: number, endY: number): PlatformSurface | undefined {
    for (const surface of layout.allSurfaces) {
      if (layout.fences?.some(f => f.roof === surface)) continue; // handled by swept contact
      if (atX >= surface.left - 8 && atX <= surface.right + 8) {
        if (surface.y >= startY - 2 && surface.y <= endY + 1) {
          return surface;
        }
      }
    }
    return undefined;
  }

  /** Advances physics & springs by dt seconds. Emits a LandingEvent on surface contact. */
  step(dt: number, layout: WorldLayout, startX = this.x, startY = this.y): LandingEvent | null {
    // A planned jump owns the entire trajectory, including its landing frame.
    const jumping = this.mode === 'arc';
    let landing: LandingEvent | null = null;

    if (this.mode !== 'ground') {
      this.groundSpeed = 0;
    } else if (!this.walkRequested && this.groundSpeed > 0) {
      // Nobody asked to keep walking this frame: brake and coast the last few pixels
      const decel = Math.max(380, this.groundSpeed * 7);
      this.groundSpeed = Math.max(0, this.groundSpeed - decel * dt);
      const surface = layout.allSurfaces.find(s => s.id === this.groundedSurfaceId);
      if (surface && this.groundSpeed > 0) this.advanceOnGround(this.groundSpeed * dt, surface);
    }
    this.walkRequested = false;

    if (this.mode === 'arc' && this.arc) {
      this.arc.elapsed += dt;
      const t = Math.min(1, this.arc.elapsed / this.arc.duration);
      const easeX = 1 - Math.pow(1 - t, 1.45); // snappy launch, smooth landing settle
      const baseX = this.arc.startX + (this.arc.endX - this.arc.startX) * easeX;
      const baseY = this.arc.startY + (this.arc.endY - this.arc.startY) * t;
      const arcOffset = Math.sin(Math.PI * t) * this.arc.peakHeight;
      this.x = clamp(baseX, layout.minX, layout.maxX);
      this.y = Math.max(layout.minY, baseY - arcOffset);
      // Nose lifts UP on takeoff, levels at apex, dips gently into dive/landing
      const tiltAmp = this.arc.pounce ? 11 : 9;
      this.tilt.target = -this.facing * Math.cos(Math.PI * t) * tiltAmp;

      if (t >= 1) {
        const wasPounce = this.arc.pounce;
        const target = layout.allSurfaces.find(s => s.id === this.arc!.targetSurfaceId);
        if (!target) {
          // Target platform disappeared mid-jump: fall naturally with gravity instead of teleporting to floor!
          this.launchFreefall(0, 60);
        } else {
          const safeX = layout.fences && !layout.fences.some(f => f.roof === target)
            ? landingX(layout, target, this.arc.endX)
            : this.arc.endX;
          if (safeX === undefined) {
            this.launchFreefall(0, 60);
          } else {
            const dropHeight = Math.max(0, target.y - this.lastGroundedY);
            this.perch(target, safeX);
            const impactSpeed = wasPounce ? 360 : 320;
            this.applyLandingSquash(impactSpeed);
            landing = { surface: target, impactSpeed, dropHeight, final: true };
          }
        }
      }
    } else if (this.mode === 'air') {
      const prevY = this.y;
      this.vy += GRAVITY * dt;
      this.vx *= Math.pow(0.32, dt);

      const projectedX = this.x + this.vx * dt;
      const clampedX = clamp(projectedX, layout.minX, layout.maxX);
      if (projectedX !== clampedX) {
        this.vx *= -0.42;
      }
      this.x = clampedX;

      let nextY = this.y + this.vy * dt;
      if (nextY < layout.minY) {
        nextY = layout.minY;
        this.vy = Math.abs(this.vy) * 0.35;
      }

      this.tilt.target = clamp(this.vx * 0.024, -18, 18);

      const hit = this.vy >= 0 ? this.findSurfaceBelow(layout, this.x, prevY, nextY) : undefined;
      if (hit) {
        const impact = this.vy;
        const dropHeight = Math.max(0, hit.y - this.lastGroundedY);
        this.y = hit.y;
        this.applyLandingSquash(impact);

        if (impact > 240 && !this.bouncedInAir) {
          this.vy = -impact * 0.28;
          this.vx *= 0.65;
          this.bouncedInAir = true;
          landing = { surface: hit, impactSpeed: impact, dropHeight, final: false };
        } else {
          this.perch(hit, this.x);
          landing = { surface: hit, impactSpeed: impact, dropHeight, final: true };
        }
      } else if (nextY >= layout.floor.y) {
        const impact = Math.max(120, this.vy);
        const dropHeight = Math.max(0, layout.floor.y - this.lastGroundedY);
        this.applyLandingSquash(impact);
        this.perch(layout.floor, this.x);
        landing = { surface: layout.floor, impactSpeed: impact, dropHeight, final: true };
      } else {
        this.y = nextY;
      }
    }

    if (layout.roomId && this.mode !== 'held') {
      this.x = clamp(this.x, layout.minX, layout.maxX);
      this.y = clamp(this.y, layout.minY, layout.floor.y);
    }
    if (!jumping && layout.fences && this.mode !== 'held') {
      const hit = sweep(layout.fences, startX, startY, this.x, this.y, layout.minX, layout.bodyHeight!, layout.viewportWidth);
      if (hit && hit.fence.roof !== landing?.surface) {
        this.x = hit.x;
        this.y = hit.y;
        if (hit.face === 'top') {
          const surface = hit.fence.roof;
          const impactSpeed = Math.max(0, this.vy);
          const dropHeight = Math.max(0, hit.y - this.lastGroundedY);
          this.perch(surface, hit.x);
          landing = { surface, impactSpeed, dropHeight, final: true };
        } else {
          const side = hit.face === 'left' ? -1 : hit.face === 'right' ? 1 : 0;
          if (side) this.facing = side;
          this.groundSpeed = 0;
          if (this.mode !== 'ground' || landing) {
            // Discard the arc, otherwise its next sample would jump back through the wall.
            this.launchFreefall(side * 150, side ? 30 : Math.max(30, this.vy));
            landing = null;
          }
        }
      }
    }

    // Advance all three springs smoothly every frame
    this.squash.step(dt);
    this.tilt.step(dt);
    this.hop.step(dt);

    return landing;
  }

  /** Applies volume-preserving impact squash proportional to landing speed. */
  applyLandingSquash(impactSpeed: number): void {
    const strength = clamp(impactSpeed / 900, 0.16, 0.44);
    this.squash.value = clamp(1 - strength, 0.56, 0.9);
    this.squash.impulse(-strength * 4.5);
    this.squash.target = 1;
  }

  /** Height above the nearest floor directly underneath (used for contact shadow scaling). */
  getAltitude(layout: WorldLayout): number {
    if (this.mode === 'ground') return 0;
    const below = this.findSurfaceBelow(layout, this.x, this.y, layout.floor.y) ?? layout.floor;
    return Math.max(0, below.y - this.y);
  }
}
