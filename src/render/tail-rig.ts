import type { TailIntent, TailShape } from '../types';

/**
 * Procedural tail: a chain of angular springs that eases between the hand-drawn tail shapes,
 * lags behind body motion (follow-through), and layers mood-driven motion on top
 * (relaxed sway, hunting tip-twitch, annoyed lashing, happy quiver, bottle-brush puff).
 *
 * Angles are measured from "straight behind the body" (0) rotating upward (90deg = straight up,
 * >90deg = hooking over the back), in a y-up frame. The sprite faces left, so the tail lives on the right.
 */

export const NEUTRAL_TAIL: TailIntent = Object.freeze({
  shape: null,
  sway: 0.3,
  swayHz: 0.35,
  twitch: 0,
  lash: 0,
  quiver: 0,
  puff: 0,
  limp: 0,
});

interface ShapeSpec {
  /** Angle at the root (degrees). */
  base: number;
  /** Angle at the tip (degrees). */
  tip: number;
  /** Fraction of the length after which the tail starts bending toward `tip`. */
  bendStart: number;
}

/** Target curves fitted to the original 8x10 hand-drawn tails. */
const SHAPES: Readonly<Record<TailShape, ShapeSpec>> = {
  up: { base: 64, tip: 54, bendStart: 0.3 },
  mid: { base: 63, tip: 94, bendStart: 0.3 },
  sway: { base: 61, tip: 142, bendStart: 0.34 },
  curl: { base: 56, tip: 36, bendStart: 0.15 },
  low: { base: 3, tip: 16, bendStart: 0.6 },
  puff: { base: 82, tip: 100, bendStart: 0.3 },
  droop: { base: -58, tip: -90, bendStart: 0.1 },
};

const DEG = Math.PI / 180;
const TWO_PI = Math.PI * 2;
const SEGMENTS = 8;
const SAMPLE_STEP = 0.5;
/** A sample keeps its pixel cell until it drifts this far from the cell center (kills 1px shimmer). */
const CELL_HYSTERESIS = 0.62;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function wrapAngle(a: number): number {
  let r = a % TWO_PI;
  if (r > Math.PI) r -= TWO_PI;
  else if (r < -Math.PI) r += TWO_PI;
  return r;
}

export function tailShapeAngle(shape: TailShape, s: number): number {
  const spec = SHAPES[shape];
  return (spec.base + (spec.tip - spec.base) * smoothstep(spec.bendStart, 1, s)) * DEG;
}

export interface TailStepInput {
  /** Root position in logical sprite pixels (pixel-edge coordinates, sprite facing left). */
  rootX: number;
  rootY: number;
  /** Resting shape suggested by the current pose. */
  shape: TailShape;
  intent: TailIntent;
  /** Body velocity in sprite space, logical px/s (x: negative = moving forward, y: positive = falling). */
  velX: number;
  velY: number;
  /** True when standing on something: the tail may rest on (but never sink below) the ground row. */
  grounded: boolean;
  /** Logical row of the ground line (sprite grid height). */
  groundY: number;
  /** Body tilt in radians (sprite-local clockwise), so a limp tail keeps hanging toward real gravity. */
  tilt?: number;
}

export interface TailRaster {
  /** Flat [x, y, rampIndex] triples in logical pixels. */
  fill: number[];
  /** Flat [x, y] pairs in logical pixels. */
  outline: number[];
  /** Changes whenever the rasterized pixels change (cheap redraw check). */
  key: string;
}

export class TailRig {
  readonly length: number;
  private readonly segLen: number;
  private readonly angle: number[] = [];
  private readonly vel: number[] = [];
  private readonly cellX: number[] = [];
  private readonly cellY: number[] = [];
  private cellsReady = false;
  private rootX = 0;
  private rootY = 0;
  private groundY = 18;
  private grounded = true;
  private puff = 0;
  private prevVelX = 0;
  private prevVelY = 0;
  private hasPrevVel = false;
  private phaseSway = Math.random() * TWO_PI;
  private phaseLash = 0;
  private phaseQuiver = 0;
  private twitchTimer = 0.6;
  private raster: TailRaster = { fill: [], outline: [], key: '' };
  private dirty = true;

  constructor(length: number, private readonly rampLength: number, private readonly random: () => number = Math.random) {
    this.length = Math.max(3, length);
    this.segLen = this.length / SEGMENTS;
    this.reset('up');
  }

  /** Snap straight to a resting shape (skin swap, teleport). */
  reset(shape: TailShape): void {
    for (let i = 0; i < SEGMENTS; i++) {
      this.angle[i] = tailShapeAngle(shape, (i + 0.5) / SEGMENTS);
      this.vel[i] = 0;
    }
    this.hasPrevVel = false;
    this.cellsReady = false;
    this.dirty = true;
  }

  /** Current absolute angle (radians) of segment `i` (0 = base). */
  segmentAngle(i: number): number {
    return this.angle[Math.max(0, Math.min(SEGMENTS - 1, i))];
  }

  /** Tip position in logical pixels (after the last step). */
  get tip(): { x: number; y: number } {
    let x = this.rootX;
    let y = this.rootY;
    for (let i = 0; i < SEGMENTS; i++) {
      x += Math.cos(this.angle[i]) * this.segLen;
      y -= Math.sin(this.angle[i]) * this.segLen;
    }
    return { x, y };
  }

  step(dt: number, input: TailStepInput): void {
    const safeDt = Math.max(0, Math.min(dt, 0.05));
    const { intent } = input;
    const shape = intent.shape ?? input.shape;
    this.rootX = input.rootX;
    this.rootY = input.rootY;
    this.groundY = input.groundY;
    this.grounded = input.grounded;
    this.puff = intent.puff;

    // Clamp wild velocities (teleports, tab resume) so they read as a flick, not an explosion
    const velX = Math.max(-240, Math.min(240, input.velX));
    const velY = Math.max(-240, Math.min(240, input.velY));
    const dvx = this.hasPrevVel ? velX - this.prevVelX : 0;
    const dvy = this.hasPrevVel ? velY - this.prevVelY : 0;
    this.prevVelX = velX;
    this.prevVelY = velY;
    this.hasPrevVel = true;

    this.phaseSway += safeDt * TWO_PI * Math.max(0.05, intent.swayHz);
    this.phaseLash += safeDt * TWO_PI * (1.5 + intent.lash * 1.3);
    this.phaseQuiver += safeDt * TWO_PI * 11;

    // Random tip flicks: the classic "I am focused / mildly irritated" tell
    let flick = 0;
    if (intent.twitch > 0.02) {
      this.twitchTimer -= safeDt;
      if (this.twitchTimer <= 0) {
        this.twitchTimer = (0.22 + this.random() * 1.1) / (0.3 + intent.twitch);
        flick = (this.random() < 0.5 ? -1 : 1) * (5 + 9 * intent.twitch);
      }
    }

    // Steady drag: the tail streams opposite to where the body is heading
    const speed = Math.hypot(velX, velY);
    const trailAngle = Math.atan2(velY, -velX);
    const trailAmount = Math.min(1, speed / 60);
    const limpGravity = -Math.PI / 2 + (input.tilt ?? 0);

    const substeps = safeDt > 0.02 ? 2 : 1;
    const h = safeDt / substeps;
    for (let step = 0; step < substeps; step++) {
      for (let i = 0; i < SEGMENTS; i++) {
        const s = (i + 0.5) / SEGMENTS;
        let target = tailShapeAngle(shape, s);

        target += intent.sway * 0.4 * Math.pow(s, 1.3) * Math.sin(this.phaseSway - s * 2.2);
        target += intent.lash * 0.8 * Math.pow(s, 0.9) * Math.sin(this.phaseLash - s * 1.3);
        target += intent.quiver * 0.11 * (0.3 + s) * Math.sin(this.phaseQuiver + i * 0.9);
        target += wrapAngle(trailAngle - target) * trailAmount * (0.1 + 0.55 * s);
        // A limp tail sags toward gravity the further out you go
        if (intent.limp > 0 && !this.grounded) {
          target += wrapAngle(limpGravity - target) * intent.limp * 0.35 * s;
        }

        const stiffness = (150 - 104 * s) * (1 - 0.55 * intent.limp);
        const zeta = 0.9 - 0.42 * s + 0.25 * intent.limp;
        const damping = 2 * zeta * Math.sqrt(stiffness);
        const accel = stiffness * wrapAngle(target - this.angle[i]) - damping * this.vel[i];
        this.vel[i] += accel * h;

        if (step === 0) {
          // Follow-through: sudden body acceleration whips the tail the other way
          const torque = Math.cos(this.angle[i]) * dvy + Math.sin(this.angle[i]) * dvx;
          this.vel[i] += Math.max(-9, Math.min(9, torque * 0.075 * s));
          if (flick !== 0 && i >= SEGMENTS - 3) {
            this.vel[i] += flick * (0.4 + (i - (SEGMENTS - 3)) * 0.3);
          }
        }

        this.vel[i] = Math.max(-40, Math.min(40, this.vel[i]));
        this.angle[i] += this.vel[i] * h;
      }
    }
    this.dirty = true;
  }

  /** Rasterizes the chain into a 2px tube (3px while puffed) with a 1px outline. */
  rasterize(): TailRaster {
    if (!this.dirty) return this.raster;
    this.dirty = false;

    const sampleCount = Math.ceil(this.length / SAMPLE_STEP) + 1;
    const maxY = this.grounded ? this.groundY - 2 : Infinity;
    const fillMap = new Map<number, number>();
    const KEY_OFFSET = 512;
    const pack = (x: number, y: number) => (x + KEY_OFFSET) * 2048 + (y + KEY_OFFSET);

    let px = this.rootX;
    let py = this.rootY;
    let walked = 0;
    let seg = 0;
    for (let j = 0; j < sampleCount; j++) {
      const dist = Math.min(this.length, j * SAMPLE_STEP);
      while (seg < SEGMENTS && walked + this.segLen <= dist + 1e-6) {
        px += Math.cos(this.angle[seg]) * this.segLen;
        py -= Math.sin(this.angle[seg]) * this.segLen;
        walked += this.segLen;
        seg++;
      }
      const a = this.angle[Math.min(seg, SEGMENTS - 1)];
      const rest = dist - walked;
      const sx = px + Math.cos(a) * rest;
      const sy = Math.min(maxY, py - Math.sin(a) * rest);

      if (
        !this.cellsReady ||
        Math.abs(sx - this.cellX[j]) > CELL_HYSTERESIS ||
        Math.abs(sy - this.cellY[j]) > CELL_HYSTERESIS
      ) {
        this.cellX[j] = Math.round(sx);
        this.cellY[j] = Math.round(sy);
      }
      const cx = this.cellX[j];
      const cy = this.cellY[j];
      const t = dist / this.length;
      const ramp = Math.min(this.rampLength - 1, Math.floor(t * this.rampLength));
      const thick = this.puff > 0.5 && t > 0.28;
      const from = -1;
      const to = thick ? 1 : 0;
      for (let oy = from; oy <= to; oy++) {
        for (let ox = from; ox <= to; ox++) {
          fillMap.set(pack(cx + ox, cy + oy), ramp);
        }
      }
    }
    this.cellsReady = true;

    const fill: number[] = [];
    const outlineSet = new Set<number>();
    for (const [packed, ramp] of fillMap) {
      const x = Math.floor(packed / 2048) - KEY_OFFSET;
      const y = (packed % 2048) - KEY_OFFSET;
      fill.push(x, y, ramp);
      const neighbors = [pack(x + 1, y), pack(x - 1, y), pack(x, y + 1), pack(x, y - 1)];
      for (const n of neighbors) {
        if (!fillMap.has(n)) outlineSet.add(n);
      }
    }
    const outline: number[] = [];
    for (const packed of outlineSet) {
      outline.push(Math.floor(packed / 2048) - KEY_OFFSET, (packed % 2048) - KEY_OFFSET);
    }

    this.raster = { fill, outline, key: fill.join(',') };
    return this.raster;
  }
}
