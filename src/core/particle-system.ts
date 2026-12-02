import { pickRandom, randomRange } from './spring';

export type ParticleKind = 'emote' | 'dust' | 'crumb' | 'slash' | 'confetti';

export interface PetParticle {
  id: number;
  kind: ParticleKind;
  text?: string;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  age: number;
  lifetime: number;
  opacity: number;
  scale: number;
  flipX?: boolean;
}

const CONFETTI_COLORS = ['#e86f68', '#f5c754', '#588976', '#5698c6', '#ee9aa0', '#e6a56b'];

let nextParticleId = 1;

/**
 * Lightweight viewport-space particle pool for emotes, pixel claw swipes,
 * landing dust puffs, treat crumbs, and business-event celebration confetti.
 */
export class ParticleSystem {
  particles: PetParticle[] = [];

  emitEmote(x: number, y: number, text: string, color = '#e07569'): void {
    this.particles.push({
      id: nextParticleId++,
      kind: 'emote',
      text,
      color,
      x: x + randomRange(-10, 10),
      y,
      vx: randomRange(-14, 14),
      vy: -48,
      size: 13,
      rotation: randomRange(-6, 6),
      age: 0,
      lifetime: 0.95,
      opacity: 1,
      scale: 0.5,
    });
  }

  emitDust(x: number, y: number, intensity = 1): void {
    const count = Math.min(8, Math.max(3, Math.round(3 + intensity * 3)));
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.particles.push({
        id: nextParticleId++,
        kind: 'dust',
        color: '#c9c1b0',
        x: x + side * randomRange(6, 22),
        y: y - randomRange(1, 5),
        vx: side * randomRange(28, 72) * Math.min(1.5, intensity),
        vy: -randomRange(16, 48),
        size: randomRange(4, 7),
        rotation: 0,
        age: 0,
        lifetime: randomRange(0.32, 0.52),
        opacity: 0.85,
        scale: 1,
      });
    }
  }

  emitCrumbs(x: number, y: number, color = '#d89b58'): void {
    for (let i = 0; i < 5; i++) {
      this.particles.push({
        id: nextParticleId++,
        kind: 'crumb',
        color,
        x: x + randomRange(-8, 8),
        y: y - randomRange(4, 10),
        vx: randomRange(-68, 68),
        vy: -randomRange(70, 145),
        size: randomRange(3, 5),
        rotation: randomRange(0, 360),
        age: 0,
        lifetime: randomRange(0.38, 0.62),
        opacity: 1,
        scale: 1,
      });
    }
  }

  emitSlash(x: number, y: number, facing: -1 | 1): void {
    this.particles.push({
      id: nextParticleId++,
      kind: 'slash',
      color: '#ee9a88',
      x,
      y,
      vx: facing * 28,
      vy: -10,
      size: 3,
      rotation: 0,
      age: 0,
      lifetime: 0.22,
      opacity: 1,
      scale: 0.85,
      flipX: facing > 0,
    });
  }

  /** Colorful pixel confetti burst triggered by pet.react('celebrate')! */
  emitConfetti(x: number, y: number, count = 14): void {
    for (let i = 0; i < count; i++) {
      const angle = randomRange(-Math.PI * 0.88, -Math.PI * 0.12);
      const speed = randomRange(120, 270);
      this.particles.push({
        id: nextParticleId++,
        kind: 'confetti',
        color: pickRandom(CONFETTI_COLORS),
        x: x + randomRange(-12, 12),
        y: y - randomRange(18, 42),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: randomRange(4, 6),
        rotation: randomRange(0, 360),
        age: 0,
        lifetime: randomRange(0.75, 1.25),
        opacity: 1,
        scale: 1,
      });
    }
  }

  step(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.lifetime) {
        this.particles.splice(i, 1);
        continue;
      }
      const t = p.age / p.lifetime;

      if (p.kind === 'emote') {
        p.x += p.vx * dt;
        p.y += p.vy * dt * (1 - t * 0.55);
        p.scale =
          t < 0.18
            ? 0.5 + (t / 0.18) * 0.72
            : t < 0.35
              ? 1.22 - ((t - 0.18) / 0.17) * 0.22
              : 1;
        p.opacity = t > 0.65 ? 1 - (t - 0.65) / 0.35 : 1;
      } else if (p.kind === 'dust') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= Math.pow(0.08, dt);
        p.scale = 1 + t * 0.6;
        p.opacity = (1 - t) * 0.75;
      } else if (p.kind === 'crumb') {
        p.vy += 620 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rotation += 260 * dt;
        p.opacity = t > 0.65 ? 1 - (t - 0.65) / 0.35 : 1;
      } else if (p.kind === 'confetti') {
        p.vy += 420 * dt;
        p.vx *= Math.pow(0.35, dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rotation += 340 * dt;
        p.opacity = t > 0.68 ? 1 - (t - 0.68) / 0.32 : 1;
      } else if (p.kind === 'slash') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.scale = 0.85 + t * 0.45;
        p.opacity = 1 - t * t;
      }
    }
  }

  clear(): void {
    this.particles.length = 0;
  }
}
