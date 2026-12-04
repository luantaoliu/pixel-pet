import type { SpineIntent } from '../types';

/**
 * Procedural back: turns "what the body is doing" into whole-pixel bumps along the torso's
 * top contour, so the back breathes, see-saws with each stride, arches in a gallop's gather,
 * dips and rebounds on landing, and rises to meet a stroking hand — instead of being a rigid box.
 *
 * The rig works in normalized back coordinates (u = 0 at the shoulders .. 1 at the rump) so it
 * carries over between poses whose exposed back has a different length.
 */

export const NEUTRAL_SPINE: SpineIntent = Object.freeze({
  breathHz: 0.36,
  breathAmp: 0.8,
  gait: 0,
  gallop: 0,
  phase: 0,
  arch: 0,
  touchX: null,
});

/** The compiled strip the rig deforms (see `SpineStrip`; colors resolved by the renderer). */
export interface SpineShape {
  x: number;
  top: readonly number[];
  canLower: readonly boolean[];
}

export interface SpineWarp {
  /** Whole-pixel lift per column (positive = up), same length as the strip. */
  offsets: number[];
  /** Changes whenever any column moves (cheap redraw check). */
  key: string;
}

const TWO_PI = Math.PI * 2;
/** A column keeps its height until the ideal drifts this far from it (kills 1px shimmer). */
const HYSTERESIS = 0.62;
const MAX_RISE = 2;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function bell(u: number, center: number, width: number): number {
  const d = (u - center) / width;
  return Math.exp(-d * d);
}

export class SpineRig {
  private breathPhase = Math.random() * TWO_PI;
  /** Vertical bounce spring (landing dip & rebound). */
  private bounce = 0;
  private bounceVel = 0;
  /** Eased response to being stroked. */
  private touch = 0;
  private touchX = 0;
  private arch = 0;
  private gait = 0;
  private gallop = 0;
  private phase = 0;
  private breathAmp = 0;
  private quantized: number[] = [];

  /** Snap to rest (teleports, skin swaps). */
  reset(): void {
    this.bounce = 0;
    this.bounceVel = 0;
    this.touch = 0;
    this.arch = 0;
    this.quantized = [];
  }

  /**
   * @param dvY change of the body's vertical velocity this frame, in logical px/s
   *            (positive = suddenly moving down faster; a landing is a large negative jolt).
   */
  step(dt: number, intent: SpineIntent, dvY = 0): void {
    const safeDt = Math.max(0, Math.min(dt, 0.05));
    const ease = (rate: number) => 1 - Math.exp(-safeDt * rate);

    this.breathPhase = (this.breathPhase + safeDt * TWO_PI * Math.max(0.05, intent.breathHz)) % TWO_PI;
    this.breathAmp += (intent.breathAmp - this.breathAmp) * ease(4);
    this.gait += (intent.gait - this.gait) * ease(10);
    this.gallop += (intent.gallop - this.gallop) * ease(10);
    this.arch += (intent.arch - this.arch) * ease(9);
    this.phase = intent.phase;

    if (intent.touchX !== null) {
      this.touchX += (intent.touchX - this.touchX) * (this.touch < 0.05 ? 1 : ease(18));
      this.touch += (1 - this.touch) * ease(9);
    } else {
      this.touch += (0 - this.touch) * ease(5);
    }

    // Landing: the back gives, then springs back (jolt clamped so teleports cannot explode it)
    this.bounceVel += Math.max(-34, Math.min(34, dvY * 0.26));
    const substeps = safeDt > 0.02 ? 2 : 1;
    const h = safeDt / substeps;
    for (let i = 0; i < substeps; i++) {
      this.bounceVel += (-150 * this.bounce - 13 * this.bounceVel) * h;
      this.bounce += this.bounceVel * h;
    }
    this.bounce = Math.max(-1.6, Math.min(1.6, this.bounce));
  }

  /** Ideal (fractional) lift of the back at normalized position `u`, for logical column `x`. */
  private lift(u: number, x: number): number {
    // Breathing lifts the shoulders and ribcage as one piece, easing off toward the hips
    // (a plateau that starts at the neck reads as a breath; a lone bump mid-back reads as a hump)
    let lift = this.breathAmp * (0.5 - 0.5 * Math.cos(this.breathPhase)) * (1 - smoothstep(0.42, 0.9, u));
    // Walk: shoulders then hips rise, twice per stride, as a wave travelling down the back
    lift += this.gait * 0.95 * Math.sin(TWO_PI * 2 * this.phase - Math.PI * 1.15 * u);
    // Gallop: the back arches as the hind paws swing under (gather) and straightens out in flight
    const gather = Math.cos(TWO_PI * (this.phase - 0.625));
    if (gather > 0) lift += this.gallop * 1.75 * gather * bell(u, 0.5, 0.42);
    lift += this.arch * bell(u, 0.5, 0.44);
    lift += this.bounce * bell(u, 0.5, 0.55);
    lift += this.touch * 1.3 * bell(x, this.touchX, 2.6);
    return lift;
  }

  /** Quantizes the current state onto a pose's strip, keeping the outline closed. */
  warp(shape: SpineShape): SpineWarp {
    const n = shape.top.length;
    if (this.quantized.length !== n) this.quantized = new Array<number>(n).fill(0);
    const offsets = new Array<number>(n);

    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) : 0.5;
      const ideal = this.lift(u, shape.x + i);
      if (Math.abs(ideal - this.quantized[i]) > HYSTERESIS) this.quantized[i] = Math.round(ideal);
      const min = shape.canLower[i] ? -1 : 0;
      offsets[i] = Math.max(min, Math.min(MAX_RISE, this.quantized[i]));
    }

    // Neighbouring columns of the finished contour may differ by at most one row, otherwise fur
    // would poke through the outline. Pull the higher column down toward its neighbour.
    const row = (i: number) => shape.top[i] - offsets[i];
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < n; i++) {
        if (row(i) < row(i - 1) - 1) offsets[i] = shape.top[i] - (row(i - 1) - 1);
        else if (row(i - 1) < row(i) - 1) offsets[i - 1] = shape.top[i - 1] - (row(i) - 1);
      }
      for (let i = n - 2; i >= 0; i--) {
        if (row(i) < row(i + 1) - 1) offsets[i] = shape.top[i] - (row(i + 1) - 1);
        else if (row(i + 1) < row(i) - 1) offsets[i + 1] = shape.top[i + 1] - (row(i) - 1);
      }
    }

    return { offsets, key: offsets.join(',') };
  }
}
