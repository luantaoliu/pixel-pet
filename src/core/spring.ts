/**
 * Second-order damped harmonic spring for organic Q-bounce deformation
 * (squash & stretch, pendulum drag tilt, hop lift).
 */
export class DampedSpring {
  value: number;
  target: number;
  velocity = 0;
  stiffness: number;
  damping: number;

  constructor(initial: number, stiffness = 280, damping = 12) {
    this.value = initial;
    this.target = initial;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  /** Apply an instantaneous velocity impulse. */
  impulse(deltaVelocity: number): void {
    this.velocity += deltaVelocity;
  }

  /** Snap immediately to a resting value. */
  reset(value: number): void {
    this.value = value;
    this.target = value;
    this.velocity = 0;
  }

  /** Advance the spring by dt seconds (clamped for numerical stability). */
  step(dt: number): number {
    const safeDt = Math.max(0, Math.min(dt, 0.033));
    const force = -this.stiffness * (this.value - this.target) - this.damping * this.velocity;
    this.velocity += force * safeDt;
    this.value += this.velocity * safeDt;
    return this.value;
  }

  /** True when close enough to target with negligible velocity. */
  isSettled(epsilon = 0.002): boolean {
    return Math.abs(this.value - this.target) < epsilon && Math.abs(this.velocity) < epsilon;
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}
