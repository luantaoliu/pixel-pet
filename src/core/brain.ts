import { resolveSpeciesBehaviors } from '../behaviors/registry';
import type {
  ActivityTransitionOptions,
  AutonomousBehaviorSpec,
  BehaviorContext,
  PetActivity,
  PetEmotes,
  PetMoodState,
  PetPose,
  PetReactionSignal,
  PetSpeciesDefinition,
  PlatformSurface,
  SoundEffectName,
  WorldLayout,
} from '../types';
import type { ParticleSystem } from './particle-system';
import type { PeerSnapshot, PeerSocialKind } from './pet-hub';
import type { LandingEvent, PetPhysics } from './physics';
import { PropAI, type PropAIHost } from './prop-ai';
import type { ActiveProp, PropManager } from './prop-manager';
import type { SoundEngine } from './sound';
import { clamp, pickRandom, randomRange } from './spring';

interface ActivitySlot {
  activity: PetActivity;
  startedAt: number;
  until: number;
  locked: boolean;
  priority: number;
  behaviorSpec?: AutonomousBehaviorSpec;
}

export interface PetBrainOptions {
  sound?: SoundEngine;
  circadian?: boolean;
  pounceCursor?: boolean;
  speed?: number;
  durations?: Partial<Record<PetActivity, number | [number, number]>>;
  decisionInterval?: [number, number];
  /** Injectable clock hour provider (0..23) for deterministic testing. */
  getHour?: () => number;
}

/** 瞬时反射类动作：保持轻快，不被 speed 拖成慢动作 */
const SNAPPY_ACTIVITIES: ReadonlySet<PetActivity> = new Set([
  'boing',
  'startle',
  'bonk',
  'dizzy',
]);

/**
 * Slim, composable behavioral state machine.
 * Delegates prop pursuit/swatting to PropAI, autonomous quirks to BehaviorSpecs,
 * and unique species interactions to `species.behaviors.hooks`.
 */
export class PetBrain implements PropAIHost {
  species: PetSpeciesDefinition;
  readonly mood: PetMoodState = { affection: 0.35, annoyed: 0, energy: 0.85 };
  circadian: boolean;
  pounceCursor: boolean;
  speed: number;

  private readonly propAI: PropAI;
  private readonly sound?: SoundEngine;
  private readonly getHour: () => number;
  private readonly durations?: Partial<Record<PetActivity, number | [number, number]>>;
  private readonly decisionInterval: [number, number];
  private slot: ActivitySlot;
  private activityState: Record<string, unknown> = {};
  private cooldowns = new Map<string, number>();
  private recentTaps: number[] = [];
  private strokeTimestamps: number[] = [];
  private lastStrokePos: { x: number; t: number } | null = null;
  private lastUserInteractionAt = 0;
  private nextDecisionAt = 0;
  private nextBlinkAt = 0;
  private blinkUntil = 0;
  private nextSleepZAt = 0;
  private coyoteFallAt: number | null = null;
  private pendingJump: { surface: PlatformSurface; x: number; triggerAt: number; pounce: boolean } | null = null;
  private pendingCursorPounce = false;
  private pendingSaveFaceGroom = false;
  private pointerX: number | null = null;
  private pointerY: number | null = null;
  private lastPointerMoveAt = 0;
  private cursorWiggleSamples: Array<{ x: number; y: number; t: number }> = [];
  private lastPeerX: number | null = null;
  private typingTargetX: number | null = null;
  private typingGazeUntil = 0;
  private idleGlanceDir: -1 | 0 | 1 = 0;
  private nextIdleGlanceAt = 0;
  private lookOffset = 0;
  private lastLayout: WorldLayout | null = null;
  private heldStartedAt = 0;
  private heldSpeed = 0;
  private lastDragMoveAt = 0;
  private propSuppressUntil = 0;
  private suppressedPropUids = new Set<number>();
  private pendingBehavior: { id: string; expiresAt: number } | null = null;

  constructor(
    species: PetSpeciesDefinition,
    private readonly physics: PetPhysics,
    private readonly props: PropManager,
    private readonly particles: ParticleSystem,
    options?: PetBrainOptions
  ) {
    this.species = species;
    this.sound = options?.sound;
    this.circadian = options?.circadian ?? true;
    this.pounceCursor = options?.pounceCursor ?? true;
    this.speed = clamp(options?.speed ?? 1, 0.25, 3);
    this.durations = options?.durations;
    this.decisionInterval = options?.decisionInterval ?? [8500, 16000];
    this.getHour = options?.getHour ?? (() => new Date().getHours());
    this.propAI = new PropAI(physics, props, particles);

    const now = performance.now();
    this.lastUserInteractionAt = now;
    this.lastPointerMoveAt = now - 5000;
    this.nextDecisionAt = now + randomRange(5500, 9500) / this.speed;
    this.nextBlinkAt = now + randomRange(2200, 5000);
    this.nextIdleGlanceAt = now + randomRange(3200, 6200);
    this.slot = {
      activity: 'rest',
      startedAt: now,
      until: Infinity,
      locked: false,
      priority: 0,
    };
  }

  get activity(): PetActivity {
    return this.slot.activity;
  }

  get slotStartedAt(): number {
    return this.slot.startedAt;
  }

  get slotUntil(): number {
    return this.slot.until;
  }

  get propScores() {
    return { play: this.propAI.bestPropScore, leave: this.propAI.leaveScore };
  }

  get gaze(): number {
    return this.lookOffset;
  }

  get isBusyForSocial(): boolean {
    return (
      this.physics.mode !== 'ground' ||
      this.slot.locked ||
      this.slot.activity === 'sleep' ||
      this.slot.activity === 'angry' ||
      this.slot.activity === 'sulk' ||
      this.propAI.activePropUid !== null
    );
  }

  setSpecies(next: PetSpeciesDefinition): void {
    this.species = next;
    this.activityState = {};
    this.physics.configureBounce(next.personality.bounce.stiffness, next.personality.bounce.damping);
    this.physics.squash.impulse(2.2);
    this.enter('idle-stand', 1200, performance.now(), { force: true });
  }

  playSound(name: SoundEffectName, intensity = 1): void {
    this.sound?.play(name, intensity);
  }

  // ---------------------------------------------------------------------------
  // State transition guards (prevents repeated hover/click re-triggers)
  // ---------------------------------------------------------------------------

  isOnCooldown(key: string, now: number): boolean {
    return now < (this.cooldowns.get(key) ?? 0);
  }

  setCooldown(key: string, durationMs: number, now: number): void {
    this.cooldowns.set(key, now + durationMs);
  }

  private canTransition(next: PetActivity, priority: number, now: number): boolean {
    if (this.slot.activity === next) return false;
    if (this.slot.locked && now < this.slot.until && priority <= this.slot.priority) {
      return false;
    }
    return true;
  }

  setSpeed(next: number): void {
    if (!Number.isFinite(next)) return;
    this.speed = clamp(next, 0.25, 3);
  }

  private resolveDuration(activity: PetActivity, fallbackMs: number): number {
    if (!Number.isFinite(fallbackMs)) return fallbackMs;
    const custom = this.durations?.[activity];
    if (custom !== undefined) {
      if (Array.isArray(custom)) {
        const [min, max] = custom;
        return Math.max(100, randomRange(min, Math.max(min, max)));
      }
      return Math.max(100, custom);
    }
    if (SNAPPY_ACTIVITIES.has(activity)) return fallbackMs;
    return Math.max(150, fallbackMs / this.speed);
  }

  private nextIdleDelay(): number {
    const [min, max] = this.decisionInterval;
    if (this.mood.energy < 0.42) {
      return randomRange(Math.min(min, 2400), Math.min(max, 4200));
    }
    return randomRange(min, Math.max(min, max)) / this.speed;
  }

  enter(
    activity: PetActivity,
    durationMs: number,
    now: number,
    opts: ActivityTransitionOptions & { behaviorSpec?: AutonomousBehaviorSpec } = {}
  ): boolean {
    const priority = opts.priority ?? 0;
    if (!opts.force && !this.canTransition(activity, priority, now)) {
      return false;
    }
    const resolvedDuration = this.resolveDuration(activity, durationMs);
    this.slot = {
      activity,
      startedAt: now,
      until: Number.isFinite(resolvedDuration) ? now + resolvedDuration : Infinity,
      locked: opts.locked ?? false,
      priority,
      behaviorSpec: opts.behaviorSpec,
    };
    for (const key of Object.keys(this.activityState)) {
      delete this.activityState[key];
    }
    this.propAI.resetAttack();
    if (
      activity !== 'stretch' &&
      activity !== 'crouch-prop' &&
      activity !== 'purr' &&
      activity !== 'held' &&
      activity !== 'nod-off'
    ) {
      this.physics.squash.target = 1;
    }
    return true;
  }

  buildContext(dt: number, now: number, layout: WorldLayout): BehaviorContext {
    const currentSurface =
      layout.allSurfaces.find(s => s.id === this.physics.groundedSurfaceId) ?? layout.floor;

    return {
      species: this.species,
      mood: this.mood,
      layout,
      currentSurface,
      now,
      dt,
      speed: this.speed,
      quietMs: now - this.lastUserInteractionAt,
      hour: this.circadian ? this.getHour() : null,
      pointer: {
        x: this.pointerX,
        y: this.pointerY,
        idleMs: now - this.lastPointerMoveAt,
      },
      pos: {
        x: this.physics.x,
        y: this.physics.y,
        facing: this.physics.facing,
        mode: this.physics.mode,
      },
      setFacing: dir => {
        this.physics.facing = dir;
      },
      walkStep: speed => this.physics.walkStep(speed * this.speed, dt, currentSurface),
      setSquashTarget: target => {
        this.physics.squash.target = target;
      },
      impulseSquash: dv => {
        this.physics.squash.impulse(dv);
      },
      impulseHop: dv => {
        this.physics.hop.impulse(dv);
      },
      scheduleJump: (surface, targetX, pounce = false) => {
        this.scheduleJump(surface, targetX, now, pounce);
      },
      launchFreefall: (vx = 0, vy = 0) => {
        this.physics.launchFreefall(vx, vy);
      },
      startActivity: (act, dur, opts) => this.enter(act, dur, now, opts),
      endActivity: (next = 'rest', dur = 5000) => {
        this.enter(next, dur, now, { force: true });
        this.nextDecisionAt = now + this.nextIdleDelay();
      },
      adjustAffection: delta => this.adjustAffection(delta),
      emitEmote: (key, color = '#e07569', overrideText) => {
        if (overrideText) {
          this.particles.emitEmote(this.physics.x, this.physics.y - 66, overrideText, color);
        } else {
          this.emitSpeciesEmote(key, color);
        }
      },
      emitRawEmote: (text, color = '#e07569') => {
        this.particles.emitEmote(this.physics.x, this.physics.y - 66, text, color);
      },
      emitDust: (intensity = 1) => {
        this.particles.emitDust(this.physics.x, this.physics.y, intensity);
      },
      emitSlash: (x, y) => {
        this.particles.emitSlash(
          x ?? this.physics.x + this.physics.facing * 36,
          y ?? this.physics.y - 34,
          this.physics.facing
        );
      },
      emitCrumbs: (x, y, color) => {
        this.particles.emitCrumbs(x, y, color);
      },
      emitConfetti: count => {
        this.particles.emitConfetti(this.physics.x, this.physics.y, count);
      },
      playSound: (name, intensity) => this.playSound(name, intensity),
      batProp: (prop, dir) => {
        this.props.bat(prop as ActiveProp, dir);
      },
      swatPropOffScreen: (prop, dir) => {
        this.props.swatOffScreen(prop as ActiveProp, dir, layout.viewportWidth);
      },
      carryProp: prop => {
        this.props.carry(prop as ActiveProp);
      },
      releaseCarriedProp: (prop, vx, vy) => {
        this.props.releaseCarried(prop as ActiveProp, vx, vy);
      },
      state: this.activityState,
    };
  }

  // ---------------------------------------------------------------------------
  // User & Peer Interactions
  // ---------------------------------------------------------------------------

  onPointerTrack(clientX: number, clientY: number, now: number): void {
    const moved =
      this.pointerX == null ||
      this.pointerY == null ||
      Math.hypot(clientX - this.pointerX, clientY - this.pointerY) > 4;
    this.pointerX = clientX;
    this.pointerY = clientY;
    if (moved) {
      this.lastPointerMoveAt = now;
      this.lastUserInteractionAt = now;
      this.maybeTriggerCursorPounce(clientX, clientY, now);
    }
  }

  private maybeTriggerCursorPounce(clientX: number, clientY: number, now: number): void {
    if (!this.pounceCursor || !this.lastLayout) return;
    if (
      this.physics.mode !== 'ground' ||
      this.slot.locked ||
      this.pendingJump !== null ||
      this.propAI.activePropUid !== null ||
      this.slot.activity === 'sleep' ||
      this.slot.activity === 'angry' ||
      this.slot.activity === 'sulk' ||
      this.slot.activity === 'belly-trap' ||
      this.isOnCooldown('pounce-cursor', now)
    ) {
      return;
    }

    const dx = clientX - this.physics.x;
    const dy = clientY - this.physics.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 52 || dist > 260 || Math.abs(dy) > 170) {
      if (dist > 300) this.cursorWiggleSamples = [];
      return;
    }

    this.cursorWiggleSamples.push({ x: clientX, y: clientY, t: now });
    this.cursorWiggleSamples = this.cursorWiggleSamples.filter(s => now - s.t <= 650);
    if (this.cursorWiggleSamples.length < 4) return;

    let pathLen = 0;
    let reversals = 0;
    let lastDir = 0;
    for (let i = 1; i < this.cursorWiggleSamples.length; i++) {
      const stepX = this.cursorWiggleSamples[i].x - this.cursorWiggleSamples[i - 1].x;
      const stepY = this.cursorWiggleSamples[i].y - this.cursorWiggleSamples[i - 1].y;
      pathLen += Math.hypot(stepX, stepY);
      if (Math.abs(stepX) >= 6) {
        const dir = Math.sign(stepX);
        if (lastDir !== 0 && dir !== lastDir) reversals++;
        lastDir = dir;
      }
    }

    const isTeasing = (pathLen >= 135 && reversals >= 2) || pathLen >= 220;
    if (!isTeasing) return;

    const currentSurface =
      this.lastLayout.allSurfaces.find(s => s.id === this.physics.groundedSurfaceId) ??
      this.lastLayout.floor;
    const rawDx = clientX - this.physics.x;
    const cappedX = this.physics.x + Math.sign(rawDx) * Math.min(Math.abs(rawDx), 145);
    const targetX = clamp(cappedX, currentSurface.left, currentSurface.right);
    if (Math.abs(targetX - this.physics.x) < 36) return;

    this.cursorWiggleSamples = [];
    if (this.slot.activity === 'curl-ball' && Math.random() >= 0.3) {
      this.setCooldown('pounce-cursor', 5000, now);
      this.physics.squash.impulse(0.35);
      return;
    }
    this.setCooldown('pounce-cursor', 9500, now);
    this.pendingCursorPounce = true;
    this.particles.emitEmote(this.physics.x, this.physics.y - 54, '盯…', '#c4633e');
    this.playSound('boing', 0.65);
    this.scheduleJump(currentSurface, targetX, now, true);
  }

  onHoverEnter(now: number): void {
    if (this.physics.mode !== 'ground' || this.coyoteFallAt !== null) return;
    if (
      this.slot.activity === 'sleep' ||
      this.slot.activity === 'curl-ball' ||
      this.slot.activity === 'angry' ||
      this.slot.activity === 'sulk'
    ) {
      return;
    }
    if (this.isOnCooldown('hover', now)) return;

    this.setCooldown('hover', 2200, now);
    const aloof = this.species.temperament.aloofness;
    this.physics.squash.impulse(aloof > 0.65 ? 0.65 : 1.25);
    if (this.slot.activity === 'rest' && Math.random() > aloof * 0.55) {
      this.enter('idle-stand', 1800, now, { priority: 1 });
    }
  }

  onHoverMove(clientX: number, now: number, layout?: WorldLayout): void {
    if (this.physics.mode !== 'ground' || this.coyoteFallAt !== null) return;
    if (this.slot.activity === 'angry' || this.slot.activity === 'swat-prop') return;

    if (this.lastStrokePos) {
      const dtMs = Math.max(1, now - this.lastStrokePos.t);
      const speed = Math.abs(clientX - this.lastStrokePos.x) / dtMs;
      if (speed > 0.04 && speed < 0.95) this.strokeTimestamps.push(now);
    }
    this.lastStrokePos = { x: clientX, t: now };
    this.strokeTimestamps = this.strokeTimestamps.filter(t => now - t < 950);

    if (this.strokeTimestamps.length >= 13 && !this.isOnCooldown('purr', now)) {
      this.strokeTimestamps = [];
      this.setCooldown('purr', 2200, now);

      if (this.slot.activity === 'sulk') {
        this.mood.annoyed = 0;
        this.adjustAffection(0.08);
        this.enter('purr', 1800, now, { priority: 3, force: true });
        this.physics.squash.target = 0.9;
        this.playSound('purr');
        this.emitSpeciesEmote('forgive', '#e07569');
        return;
      }

      const activeLayout = layout ?? this.lastLayout;
      if (activeLayout && this.species.behaviors?.hooks?.onPet) {
        const ctx = this.buildContext(0.016, now, activeLayout);
        if (this.species.behaviors.hooks.onPet(ctx)) {
          this.playSound('purr');
          return;
        }
      }

      if (this.enter('purr', 1900, now, { locked: false, priority: 2 })) {
        this.physics.squash.target = 0.9;
        this.physics.squash.impulse(-0.9);
        this.adjustAffection(0.11);
        this.mood.annoyed = Math.max(0, this.mood.annoyed - 0.4);
        this.playSound('purr');
        this.emitSpeciesEmote('purr', '#e07569');
      }
    }
  }

  onHoverLeave(): void {
    this.lastStrokePos = null;
    this.strokeTimestamps = [];
  }

  onTap(now: number, layout?: WorldLayout): void {
    this.lastUserInteractionAt = now;
    if (this.physics.mode !== 'ground' || this.coyoteFallAt !== null) return;
    if (this.slot.activity === 'box-hide' && this.propAI.shelterPropUid !== null) {
      this.propAI.popOutOfShelter(this, this.propAI.shelterPropUid, now);
      return;
    }

    if (this.slot.activity === 'sleep' || this.slot.activity === 'nod-off') {
      this.enter('startle', 650, now, { locked: true, priority: 3, force: true });
      this.physics.squash.value = 0.84;
      this.physics.squash.impulse(3.2);
      this.physics.hop.impulse(-190);
      this.playSound('startle');
      this.emitSpeciesEmote('startle', '#c4633e');
      return;
    }

    this.recentTaps = this.recentTaps.filter(t => now - t < 2300);
    this.recentTaps.push(now);

    if (this.recentTaps.length >= this.species.personality.annoyanceThreshold) {
      this.recentTaps = [];
      this.mood.annoyed = 1;
      if (this.enter('angry', 1800, now, { locked: true, priority: 4, force: true })) {
        this.physics.squash.value = 1.18;
        this.physics.squash.impulse(-2.2);
        this.physics.hop.impulse(-140);
        this.playSound('angry');
        this.emitSpeciesEmote('angry', '#b4492f');
      }
      return;
    }

    if (this.slot.activity === 'sulk') {
      if (!this.isOnCooldown('sulkTap', now)) {
        this.setCooldown('sulkTap', 900, now);
        this.physics.squash.impulse(0.7);
        this.emitSpeciesEmote('sulk', '#6b7a72');
      }
      return;
    }

    if (this.slot.activity === 'curl-ball') {
      if (Math.random() < 0.55) {
        this.enter('startle', 620, now, { locked: true, priority: 3, force: true });
        this.physics.squash.value = 0.86;
        this.physics.squash.impulse(2.8);
        this.physics.hop.impulse(-170);
        this.playSound('startle');
        this.emitSpeciesEmote('startle', '#c4633e');
      } else {
        this.physics.squash.impulse(0.45);
        this.particles.emitEmote(
          this.physics.x,
          this.physics.y - 54,
          Math.random() < 0.5 ? '呼噜…' : '别吵…',
          '#7b8c82'
        );
      }
      return;
    }

    const activeLayout = layout ?? this.lastLayout;
    if (activeLayout && this.species.behaviors?.hooks?.onTap) {
      const ctx = this.buildContext(0.016, now, activeLayout);
      ctx.state.__activity = this.slot.activity;
      if (this.species.behaviors.hooks.onTap(ctx, this.recentTaps.length)) return;
    }

    if (this.isOnCooldown('tap', now) || !this.canTransition('boing', 2, now)) {
      this.physics.squash.impulse(0.85);
      return;
    }

    this.setCooldown('tap', 320, now);
    this.enter('boing', 520, now, { locked: true, priority: 2 });
    this.physics.squash.value = 0.78;
    this.physics.squash.impulse(4.4);
    this.physics.hop.impulse(-235);
    this.playSound('boing');
    this.adjustAffection(0.04);
    const highAffection = this.mood.affection > 0.7;
    this.particles.emitEmote(
      this.physics.x,
      this.physics.y - 68,
      highAffection ? '♥♥' : pickRandom(this.species.personality.emotes.greet),
      '#e07569'
    );
  }

  onShelterPoke(propUid: number, now: number): boolean {
    this.lastUserInteractionAt = now;
    return this.propAI.popOutOfShelter(this, propUid, now);
  }

  onDragStart(now: number): void {
    this.lastUserInteractionAt = now;
    this.heldStartedAt = now;
    this.heldSpeed = 0;
    this.lastDragMoveAt = now;
    this.coyoteFallAt = null;
    this.pendingJump = null;
    this.pendingSaveFaceGroom = false;
    this.pendingBehavior = null;
    this.propSuppressUntil = 0;
    this.suppressedPropUids.clear();
    this.physics.mode = 'held';
    this.physics.groundedSurfaceId = null;
    this.physics.vx = 0;
    this.physics.vy = 0;
    this.enter('held', Infinity, now, { locked: true, priority: 5, force: true });
    this.physics.squash.impulse(3.2);
    // "Cats are liquid": droop into a long stretchy noodle when scruff-held!
    this.physics.squash.target = 1.18 + this.species.temperament.laziness * 0.14;
    this.playSound('startle', 0.8);
    this.emitSpeciesEmote('startle', '#c4633e');
  }

  onDragMove(vxPxPerSec: number, vyPxPerSec = 0): void {
    const now = performance.now();
    this.lastDragMoveAt = now;
    this.heldSpeed = Math.hypot(vxPxPerSec, vyPxPerSec);
    // Pivot is at scruff (top): dragging right swings lower body left (+deg pendulum lag)
    this.physics.tilt.target = clamp(vxPxPerSec * 0.046, -36, 36);
    // Upward yank stretches longer; downward drop momentarily compresses (weightless liquid feel)
    const baseStretch = 1.18 + this.species.temperament.laziness * 0.16;
    const verticalDelta = clamp(-vyPxPerSec * 0.00028, -0.24, 0.22);
    this.physics.squash.target = clamp(baseStretch + verticalDelta, 0.9, 1.44);
    if (Math.abs(vxPxPerSec) > 120) this.physics.facing = vxPxPerSec > 0 ? 1 : -1;
  }

  onDragEnd(vxPxPerSec: number, vyPxPerSec: number, now: number): void {
    this.heldSpeed = 0;
    this.physics.squash.target = 1;
    this.physics.tilt.target = 0;
    this.physics.launchFreefall(clamp(vxPxPerSec, -950, 950), clamp(vyPxPerSec, -850, 850));
    this.enter('fall', Infinity, now, { locked: false, priority: 4, force: true });
  }

  onFootingLost(now: number): void {
    if (this.physics.mode !== 'ground' || this.coyoteFallAt !== null) return;
    this.pendingJump = null;
    this.propAI.cancel();
    this.enter('startle', 260, now, { locked: true, priority: 4, force: true });
    this.physics.squash.impulse(2.4);
    this.playSound('startle');
    this.emitSpeciesEmote('startle', '#c4633e');
    this.coyoteFallAt = now + 200;
  }

  onLand(event: LandingEvent, now: number, layout?: WorldLayout): void {
    const intensity = clamp(event.impactSpeed / 520, 0.4, 1.9);
    this.particles.emitDust(this.physics.x, event.surface.y, intensity);
    this.playSound('land', intensity);

    if (!event.final) return;

    if (this.pendingCursorPounce) {
      this.pendingCursorPounce = false;
      const hitCursor =
        this.pointerX != null &&
        this.pointerY != null &&
        Math.hypot(this.pointerX - this.physics.x, this.pointerY - this.physics.y) < 82;
      if (hitCursor) {
        this.particles.emitSlash(
          this.physics.x + this.physics.facing * 26,
          this.physics.y - 30,
          this.physics.facing
        );
        this.particles.emitEmote(this.physics.x, this.physics.y - 54, '抓到了!', '#e07569');
        this.adjustAffection(0.03);
        this.playSound('swat', 0.85);
        this.enter('boing', 560, now, { priority: 2, force: true });
      } else {
        this.particles.emitEmote(this.physics.x, this.physics.y - 54, '扑空…', '#6b7a72');
        this.enter('idle-stand', 650, now, { priority: 1, force: true });
        if (this.species.temperament.pride > 0.45) {
          this.pendingSaveFaceGroom = true;
        }
      }
      this.nextDecisionAt = now + randomRange(1800, 3200);
      return;
    }

    const activeLayout = layout ?? this.lastLayout;
    if (activeLayout && this.species.behaviors?.hooks?.onLand) {
      const ctx = this.buildContext(0.016, now, activeLayout);
      if (this.species.behaviors.hooks.onLand(ctx, event)) return;
    }

    if (event.dropHeight > 105) {
      const crashChance = clamp(0.24 + this.species.temperament.chaos * 0.28, 0.2, 0.55);
      if (Math.random() < crashChance) {
        this.particles.emitDust(this.physics.x, event.surface.y, 1.8);
        this.physics.squash.value = 0.58;
        this.enter('dizzy', 1050, now, { locked: false, priority: 3, force: true });
        this.emitSpeciesEmote('crashLand', '#b4492f');
        if (this.species.temperament.pride > 0.45) {
          this.pendingSaveFaceGroom = true;
        }
      } else {
        this.enter('idle-stand', 800, now, { priority: 2, force: true });
        this.emitSpeciesEmote('safeLand', '#588976');
      }
      return;
    }

    if (this.pendingBehavior) {
      const queued = this.pendingBehavior;
      this.pendingBehavior = null;
      if (now < queued.expiresAt && activeLayout && this.triggerBehavior(queued.id, activeLayout, now)) {
        return;
      }
    }

    this.enter('idle-stand', 850, now, { priority: 1, force: true });
    this.nextDecisionAt = now + randomRange(1600, 3000);
  }

  /** Multi-pet social encounter reaction triggered by PetHub. */
  onPeerEncounter(other: PeerSnapshot, kind: PeerSocialKind, now: number): void {
    if (this.isBusyForSocial) return;
    this.lastPeerX = other.x;
    this.physics.facing = other.x >= this.physics.x ? 1 : -1;
    if (kind === 'swat') {
      this.enter('peer-greet', 620, now, { locked: true, priority: 2, force: true });
      this.activityState.swat = true;
      this.physics.squash.impulse(2.0);
      this.playSound('swat', 0.75);
      this.particles.emitSlash(
        this.physics.x + this.physics.facing * 32,
        this.physics.y - 34,
        this.physics.facing
      );
      this.emitSpeciesEmote('peerSwat', '#c4633e');
    } else {
      this.enter('peer-greet', 950, now, { locked: false, priority: 2, force: true });
      this.activityState.swat = false;
      this.physics.hop.impulse(-150);
      this.physics.squash.impulse(1.6);
      this.playSound('boing', 0.75);
      this.emitSpeciesEmote('peerGreet', '#e07569');
    }
  }

  recoverEnergy(awayMs: number): void {
    // A full offline rest takes 30 minutes. Ignore backwards wall-clock changes.
    this.mood.energy = clamp(this.mood.energy + Math.max(0, awayMs) / 1_800_000, 0, 1);
  }

  onReturnFromBackground(awayMs: number, now: number): void {
    this.recoverEnergy(awayMs);
    if (awayMs < 35000 || this.physics.mode !== 'ground') return;
    if (this.slot.activity === 'sleep' || this.slot.activity === 'curl-ball') return;
    this.physics.squash.impulse(1.6);
    if (this.species.temperament.aloofness < 0.4 || this.mood.affection >= 0.75) {
      this.physics.hop.impulse(-190);
    }
    this.emitSpeciesEmote('welcomeBack', '#588976');
  }

  react(signal: PetReactionSignal, targetX: number | undefined, now: number): void {
    if (this.physics.mode !== 'ground') return;
    if ((this.slot.activity === 'sleep' || this.slot.activity === 'curl-ball') && signal === 'typing') return;

    if (targetX != null && Math.abs(targetX - this.physics.x) > 18) {
      this.physics.facing = targetX > this.physics.x ? 1 : -1;
    }

    if (signal === 'typing') {
      if (targetX != null) {
        this.typingTargetX = targetX;
        this.typingGazeUntil = now + 1500;
      }
      if (this.isOnCooldown('typing', now)) return;
      this.setCooldown('typing', 650, now);
      this.physics.squash.impulse(1.05);
      return;
    }

    if (signal === 'celebrate') {
      if (this.enter('celebrate', 1200, now, { locked: true, priority: 3, force: true })) {
        this.physics.squash.value = 0.76;
        this.physics.squash.impulse(4.8);
        this.physics.hop.impulse(-280);
        this.particles.emitConfetti(this.physics.x, this.physics.y, 16);
        this.playSound('celebrate');
        this.emitSpeciesEmote('celebrate', '#e86f68');
      }
    } else if (signal === 'happy') {
      if (this.enter('boing', 560, now, { locked: true, priority: 2 })) {
        this.physics.squash.value = 0.8;
        this.physics.squash.impulse(4);
        this.physics.hop.impulse(-210);
        this.playSound('boing');
        this.emitSpeciesEmote('greet', '#e07569');
      }
    } else if (signal === 'curious') {
      this.physics.squash.impulse(1.2);
      this.emitSpeciesEmote('curious', '#588976');
    } else if (signal === 'startle') {
      if (this.enter('startle', 550, now, { locked: true, priority: 3 })) {
        this.physics.hop.impulse(-190);
        this.playSound('startle');
        this.emitSpeciesEmote('startle', '#c4633e');
      }
    }
  }

  triggerBehavior(behaviorId: string, layout: WorldLayout, now: number): boolean {
    const spec = resolveSpeciesBehaviors(this.species).find(b => b.id === behaviorId);
    if (!spec) return false;
    if (this.coyoteFallAt !== null) return false;
    if (this.physics.mode === 'arc' || this.physics.mode === 'air') {
      this.pendingBehavior = { id: behaviorId, expiresAt: now + 1800 };
      return true;
    }
    if (this.physics.mode !== 'ground') return false;
    this.pendingBehavior = null;
    this.pendingJump = null;
    this.pendingSaveFaceGroom = false;
    this.propAI.cancel();
    const ctx = this.buildContext(0.016, now, layout);
    spec.enter(ctx);
    this.slot.behaviorSpec = spec;
    if (behaviorId !== 'wander' && Number.isFinite(this.slot.until)) {
      this.propSuppressUntil = this.slot.until;
      this.suppressedPropUids = new Set(this.props.props.map(p => p.uid));
    }
    return true;
  }

  commandWalk(layout: WorldLayout, now: number): void {
    if (this.physics.mode !== 'ground' || this.coyoteFallAt !== null) return;
    const current = layout.allSurfaces.find(s => s.id === this.physics.groundedSurfaceId) ?? layout.floor;
    const others = layout.platforms.filter(s => s.id !== current.id);
    if (others.length > 0) {
      const target = pickRandom(others);
      const landX = randomRange(target.left + 16, Math.max(target.left + 16, target.right - 16));
      this.scheduleJump(target, landX, now, false);
      return;
    }
    this.triggerBehavior('wander', layout, now);
  }

  commandJump(layout: WorldLayout, now: number): void {
    if (this.physics.mode !== 'ground' || this.coyoteFallAt !== null) return;
    const current = layout.allSurfaces.find(s => s.id === this.physics.groundedSurfaceId) ?? layout.floor;
    if (current.isViewportFloor && layout.platforms.length > 0) {
      const target = layout.platforms[layout.platforms.length - 1];
      this.scheduleJump(target, clamp(this.physics.x, target.left + 12, target.right - 12), now, false);
      return;
    }
    const destX = clamp(this.physics.x + this.physics.facing * 90, current.left, current.right);
    this.scheduleJump(current, destX, now, false);
  }

  commandSleep(now: number): void {
    if (this.physics.mode !== 'ground' || this.coyoteFallAt !== null) return;
    this.enter('sleep', randomRange(16000, 26000), now, { priority: 2, force: true });
  }

  // ---------------------------------------------------------------------------
  // Main per-frame brain tick
  // ---------------------------------------------------------------------------

  step(dt: number, now: number, layout: WorldLayout): void {
    this.lastLayout = layout;

    // Fluid dangle physics while held: gently elongate over time and relax pendulum when cursor pauses
    if (this.physics.mode === 'held') {
      const heldFor = Math.max(0, now - this.heldStartedAt);
      const droopFactor = clamp(heldFor / 900, 0, 1);
      const idleSinceMove = now - this.lastDragMoveAt;
      if (idleSinceMove > 70) {
        this.heldSpeed *= 0.85;
        const liquidStretch = 1.16 + this.species.temperament.laziness * 0.16 + droopFactor * 0.1;
        this.physics.squash.target = clamp(liquidStretch, 1.12, 1.38);
        this.physics.tilt.target = Math.sin(now / 420) * 3.5;
      }
      return;
    }

    if (this.coyoteFallAt !== null) {
      if (now >= this.coyoteFallAt) {
        this.coyoteFallAt = null;
        this.physics.launchFreefall(0, 75);
        this.enter('fall', Infinity, now, { locked: false, priority: 4, force: true });
      }
      return;
    }

    if (this.pendingJump && now >= this.pendingJump.triggerAt) {
      const { surface, x, pounce } = this.pendingJump;
      this.pendingJump = null;
      const freshSurface = layout.allSurfaces.find(s => s.id === surface.id);
      if (!freshSurface) {
        this.enter('idle-stand', 600, now, { priority: 1, force: true });
        return;
      }
      this.particles.emitDust(this.physics.x, this.physics.y, pounce ? 0.95 : 0.65);
      this.physics.launchArcJump(freshSurface, x, pounce, this.speed);
      this.enter(pounce ? 'pounce-prop' : 'jump', 1400, now, { locked: true, priority: 3, force: true });
      return;
    }

    this.mood.annoyed = Math.max(0, this.mood.annoyed - dt * 0.08);
    if (this.slot.activity === 'sleep') {
      this.mood.energy = clamp(this.mood.energy + dt * 0.06, 0, 1);
      if (now >= this.nextSleepZAt) {
        this.nextSleepZAt = now + 1500;
        this.particles.emitEmote(
          this.physics.x + this.physics.facing * 12,
          this.physics.y - 54,
          pickRandom(this.species.personality.emotes.sleep),
          '#588976'
        );
      }
    } else if (this.slot.activity === 'curl-ball') {
      this.mood.energy = clamp(this.mood.energy + dt * 0.035, 0, 1);
    } else if (
      this.slot.activity === 'chase-prop' ||
      this.slot.activity === 'zoomies' ||
      this.slot.activity === 'wander'
    ) {
      this.mood.energy = clamp(this.mood.energy - dt * 0.018, 0.15, 1);
    }

    this.updateGaze(now);
    if (now >= this.nextBlinkAt) {
      this.blinkUntil = now + 135;
      this.nextBlinkAt = now + randomRange(2600, 5600);
    }

    if (this.physics.mode !== 'ground') return;

    // 1. Head bonk check
    if (this.propAI.checkHeadBonk(this, now, layout)) return;

    // 2. Post-crash face-saving sit (calmly pretending nothing happened)
    if (this.pendingSaveFaceGroom && now >= this.slot.until) {
      this.pendingSaveFaceGroom = false;
      this.emitSpeciesEmote('saveFace', '#6b7a72');
      this.enter('sit', 2400, now, { priority: 1, force: true });
      return;
    }

    // 3. Species custom activity hooks (e.g., dog fetch-prop / happy-spin)
    const elapsed = now - this.slot.startedAt;
    const duration = this.slot.until - this.slot.startedAt;
    if (this.species.behaviors?.hooks?.onActivityStep) {
      const ctx = this.buildContext(dt, now, layout);
      if (this.species.behaviors.hooks.onActivityStep(ctx, this.slot.activity, elapsed, duration)) {
        if (now >= this.slot.until) this.enter('rest', Infinity, now, { force: true });
        return;
      }
    }

    // 4. Prop pursuit / play / swat / eat delegated to PropAI
    const suppressedUids = now < this.propSuppressUntil ? this.suppressedPropUids : undefined;
    if (this.propAI.step(this, dt, now, layout, suppressedUids)) return;

    // 5. Active composable autonomous behavior
    if (this.slot.behaviorSpec?.step) {
      const ctx = this.buildContext(dt, now, layout);
      this.slot.behaviorSpec.step(ctx, elapsed, duration);
      if (this.physics.mode !== 'ground') return;
    }

    // 6. Celebration bounce second hop
    if (this.slot.activity === 'celebrate' && elapsed > 420 && !this.activityState.hop2) {
      this.activityState.hop2 = true;
      this.physics.facing = this.physics.facing === 1 ? -1 : 1;
      this.physics.hop.impulse(-240);
      this.physics.squash.impulse(3.2);
    }

    // 7. Timed activity completion
    if (now >= this.slot.until) {
      if (this.slot.activity === 'angry') {
        if (this.species.temperament.aloofness > 0.45) {
          this.physics.facing = this.physics.facing === 1 ? -1 : 1;
          this.enter('sulk', 5200, now, { priority: 2, force: true });
          this.emitSpeciesEmote('sulk', '#6b7a72');
          return;
        }
        this.enter('sit', 2000, now, { force: true });
        this.nextDecisionAt = now + 2000;
        return;
      }
      this.enter('rest', Infinity, now, { force: true });
      this.nextDecisionAt = now + this.nextIdleDelay();
    }

    // 8. Pick next autonomous behavior from composable BehaviorSpecs
    if (
      now >= this.nextDecisionAt &&
      (this.slot.activity === 'rest' ||
        this.slot.activity === 'idle-stand' ||
        this.slot.activity === 'sit')
    ) {
      this.pickNextAutonomousBehavior(dt, now, layout);
    }
  }

  private pickNextAutonomousBehavior(dt: number, now: number, layout: WorldLayout): void {
    const ctx = this.buildContext(dt, now, layout);
    if (this.mood.energy < 0.42 && this.triggerBehavior('nod-off', layout, now)) return;
    const candidates = resolveSpeciesBehaviors(this.species)
      .map(spec => ({ spec, weight: Math.max(0, spec.weight(ctx)) }))
      .filter(entry => entry.weight > 0);

    if (candidates.length === 0) {
      this.nextDecisionAt = now + this.nextIdleDelay();
      return;
    }

    const total = candidates.reduce((sum, item) => sum + item.weight, 0);
    let roll = Math.random() * total;
    let chosen = candidates[0].spec;
    for (const item of candidates) {
      roll -= item.weight;
      if (roll <= 0) {
        chosen = item.spec;
        break;
      }
    }

    chosen.enter(ctx);
    this.slot.behaviorSpec = chosen;
    this.nextDecisionAt = now + this.nextIdleDelay();
  }

  scheduleJump(targetSurface: PlatformSurface, targetX: number, now: number, pounce: boolean): void {
    this.physics.facing = targetX >= this.physics.x ? 1 : -1;
    this.physics.squash.target = pounce ? 0.72 : 0.78;
    const windupMs = (pounce ? 380 : 250) / clamp(this.speed, 0.4, 2.4);
    this.enter('crouch-prop', windupMs + 40, now, { locked: true, priority: 3, force: true });
    this.pendingJump = { surface: targetSurface, x: targetX, triggerAt: now + windupMs, pounce };
  }

  private updateGaze(now: number): void {
    const activeProp = this.props.props.find(p => p.uid === this.propAI.activePropUid);
    if (activeProp) {
      const dx = activeProp.x - this.physics.x;
      const worldDir = Math.abs(dx) < 16 ? 0 : Math.sign(dx);
      this.lookOffset = this.physics.facing < 0 ? worldDir : -worldDir;
      return;
    }

    const act = this.slot.activity;

    // 1. 双宠打招呼时看向同伴
    if (act === 'peer-greet' && this.lastPeerX != null) {
      const dx = this.lastPeerX - this.physics.x;
      const worldDir = Math.abs(dx) < 16 ? 0 : Math.sign(dx);
      this.lookOffset = this.physics.facing < 0 ? worldDir : -worldDir;
      return;
    }

    // 2. 生闷气时故意扭头不看鼠标
    if (act === 'sulk' || act === 'angry') {
      if (this.pointerX != null) {
        const dx = this.pointerX - this.physics.x;
        const awayDir = dx >= 0 ? -1 : 1;
        this.lookOffset = this.physics.facing < 0 ? awayDir : -awayDir;
      } else {
        this.lookOffset = 0;
      }
      return;
    }

    // 3. 只有宠物自己触发与鼠标相关的动作，或正在看用户打字时才转视线
    if (now < this.typingGazeUntil && this.typingTargetX != null) {
      const dx = this.typingTargetX - this.physics.x;
      const worldDir = Math.abs(dx) < 18 ? 0 : Math.sign(dx);
      this.lookOffset = this.physics.facing < 0 ? worldDir : -worldDir;
      return;
    }

    if (
      (act === 'poke-cursor' ||
        act === 'seek-attention' ||
        (this.pendingCursorPounce && (act === 'crouch-prop' || act === 'pounce-prop'))) &&
      this.pointerX != null
    ) {
      const dx = this.pointerX - this.physics.x;
      const worldDir = Math.abs(dx) < 18 ? 0 : Math.sign(dx);
      this.lookOffset = this.physics.facing < 0 ? worldDir : -worldDir;
      return;
    }

    // 4. 移动、跳跃、舔毛、睡觉、翻肚皮等状态目视前方
    if (
      this.physics.mode !== 'ground' ||
      act === 'wander' ||
      act === 'zoomies' ||
      act === 'jump' ||
      act === 'fall' ||
      act === 'pounce-prop' ||
      act === 'crouch-prop' ||
      act === 'chase-prop' ||
      act === 'swat-prop' ||
      act === 'eat-prop' ||
      act === 'groom' ||
      act === 'stretch' ||
      act === 'knead' ||
      act === 'shake-off' ||
      act === 'scratch-ear' ||
      act === 'sleep' ||
      act === 'nod-off' ||
      act === 'sunbathe' ||
      act === 'curl-ball' ||
      act === 'yawn' ||
      act === 'sneeze' ||
      act === 'dizzy' ||
      act === 'belly-trap' ||
      act === 'tail-chase'
    ) {
      this.lookOffset = 0;
      return;
    }

    // 5. 其余空闲时间偶尔自然左右张望，大部分时间目视前方
    if (now >= this.nextIdleGlanceAt) {
      const roll = Math.random();
      this.idleGlanceDir = roll < 0.72 ? 0 : roll < 0.86 ? -1 : 1;
      this.nextIdleGlanceAt = now + randomRange(2800, 5600);
    }
    this.lookOffset = this.idleGlanceDir;
  }

  resolveVisual(now: number): { pose: PetPose; breath: number; shakeX: number } {
    const act = this.slot.activity;
    const breath = Math.sin(now / 680) * 0.018;

    if (this.physics.mode === 'held') {
      // One-way scruff transition (never 2-frame ping-pong): brief initial surprise -> calm limp liquid hang
      const heldFor = Math.max(0, now - this.heldStartedAt);
      return {
        pose: heldFor < 380 ? 'held1' : 'held2',
        breath: Math.sin(now / 620) * 0.022,
        shakeX: 0,
      };
    }
    if (this.physics.mode === 'arc') {
      const t = this.physics.arcProgress;
      const pose: PetPose =
        t < 0.34 ? 'jump' : t < 0.86 ? (this.physics.isPouncing ? 'pounce' : 'jump') : 'land';
      return { pose, breath: 0, shakeX: 0 };
    }
    if (this.physics.mode === 'air') {
      return {
        pose: this.physics.vy > 180 ? 'land' : 'jump',
        breath: 0,
        shakeX: 0,
      };
    }

    if (this.coyoteFallAt !== null) {
      return {
        pose: 'alert',
        breath: 0,
        shakeX: Math.sin(now / 18) * 1.8,
      };
    }

    if (this.slot.behaviorSpec?.resolveVisual && this.lastLayout) {
      const ctx = this.buildContext(0.016, now, this.lastLayout);
      const custom = this.slot.behaviorSpec.resolveVisual(
        ctx,
        now - this.slot.startedAt,
        this.slot.until - this.slot.startedAt
      );
      if (custom) {
        return { pose: custom.pose, breath: custom.breath ?? 0, shakeX: custom.shakeX ?? 0 };
      }
    }

    switch (act) {
      case 'sleep':
        return { pose: 'sleep', breath: Math.sin(now / 1050) * 0.042, shakeX: 0 };
      case 'purr':
        return { pose: 'happy', breath: Math.sin(now / 360) * 0.028, shakeX: 0 };
      case 'belly-trap': {
        const seq: readonly PetPose[] = ['belly', 'belly2', 'belly', 'belly3'];
        return {
          pose: seq[Math.floor(now / (560 / this.speed)) % seq.length],
          breath: Math.sin(now / 620) * 0.025,
          shakeX: 0,
        };
      }
      case 'boing':
      case 'happy-spin':
      case 'celebrate':
        return { pose: 'happy', breath: 0, shakeX: 0 };
      case 'peer-greet':
        return { pose: this.activityState.swat ? 'swat' : 'happy', breath: 0, shakeX: 0 };
      case 'angry':
        return { pose: 'angry', breath: 0, shakeX: Math.sin(now / 20) * 1.8 };
      case 'sulk':
        return { pose: 'sulk', breath: breath * 0.6, shakeX: 0 };
      case 'dizzy':
        return { pose: 'dizzy', breath: 0, shakeX: Math.sin(now / 45) * 1.1 };
      case 'bonk':
        return { pose: 'dizzy', breath: 0, shakeX: Math.sin(now / 18) * 2.4 };
      case 'startle':
        return { pose: 'alert', breath: 0, shakeX: 0 };
      case 'groom': {
        const seq: readonly PetPose[] = ['groom', 'groom2', 'groom3', 'groom2'];
        return {
          pose: seq[Math.floor(now / (360 / this.speed)) % seq.length],
          breath: Math.sin(now / 420) * 0.02,
          shakeX: 0,
        };
      }
      case 'stretch':
        return { pose: 'stretch', breath: 0, shakeX: 0 };
      case 'eat-prop': {
        const seq: readonly PetPose[] = ['eat', 'crouch', 'happy'];
        return { pose: seq[Math.floor(now / (155 / this.speed)) % seq.length], breath: 0, shakeX: 0 };
      }
      case 'crouch-prop':
        if (now < this.propAI.teaseSwatUntil) return { pose: 'swat', breath: 0, shakeX: 0 };
        return { pose: 'crouch', breath: 0, shakeX: Math.sin(now / 46) * 1.5 };
      case 'bat-prop':
      case 'swat-prop':
        return { pose: 'swat', breath: 0, shakeX: 0 };
      case 'push-prop': {
        const elapsed = now - this.slot.startedAt;
        const windupMs = 540 / this.speed;
        if (elapsed < windupMs) {
          return { pose: 'sit', breath: Math.sin(now / 520) * 0.015, shakeX: 0 };
        }
        return { pose: 'swat', breath: 0, shakeX: 0 };
      }
      case 'box-hide': {
        const elapsed = now - this.slot.startedAt;
        const cycle = (elapsed % (2600 / this.speed)) / (2600 / this.speed);
        // Duck gently inside, then pop ears & eyes up to peek around
        const bob = cycle < 0.3 ? -0.1 : Math.sin(now / 540) * 0.025;
        return { pose: 'boxPeek', breath: bob, shakeX: cycle > 0.45 && cycle < 0.65 ? Math.sin(now / 90) * 0.9 : 0 };
      }
      case 'fetch-prop':
      case 'wander':
      case 'chase-prop': {
        if (act === 'chase-prop' && this.propAI.approach === 'bipedal') {
          return { pose: Math.floor(now / (80 / this.speed)) % 2 === 0 ? 'bipedal1' : 'bipedal2', breath: 0, shakeX: 0 };
        }
        const baseStepMs = act === 'chase-prop' ? 56 : act === 'fetch-prop' ? 68 : 108;
        const stepMs = baseStepMs / this.speed;
        const walkPoses: readonly PetPose[] = ['walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6'];
        return { pose: walkPoses[Math.floor(now / stepMs) % walkPoses.length], breath: 0, shakeX: 0 };
      }
      case 'sit':
      case 'seek-attention': {
        if (now < this.blinkUntil) return { pose: 'blink', breath, shakeX: 0 };
        // Smooth 4-stage idle tail wave (low -> curl -> up -> mid -> up -> curl -> low)
        const sitCycleMs = 4200 / this.speed;
        const sitT = (now % sitCycleMs) / sitCycleMs;
        let sitPose: PetPose = 'sit';
        if (sitT >= 0.52 && sitT < 0.6) sitPose = 'sitSway';
        else if (sitT >= 0.6 && sitT < 0.68) sitPose = 'sitSway2';
        else if (sitT >= 0.68 && sitT < 0.78) sitPose = 'sitSway3';
        else if (sitT >= 0.78 && sitT < 0.86) sitPose = 'sitSway2';
        else if (sitT >= 0.86 && sitT < 0.94) sitPose = 'sitSway';
        return { pose: sitPose, breath, shakeX: 0 };
      }
      case 'idle-stand':
        return { pose: now < this.blinkUntil ? 'blink' : 'stand', breath, shakeX: 0 };
      case 'rest':
      default: {
        if (now < this.blinkUntil) return { pose: 'dozy', breath, shakeX: 0 };
        // Smooth 4-stage idle loaf tail wave (up -> mid -> sway -> mid -> up -> curl -> up)
        const loafCycleMs = 4600 / this.speed;
        const loafT = (now % loafCycleMs) / loafCycleMs;
        let loafPose: PetPose = 'loaf';
        if (loafT >= 0.44 && loafT < 0.53) loafPose = 'loafSway2';
        else if (loafT >= 0.53 && loafT < 0.63) loafPose = 'loafSway';
        else if (loafT >= 0.63 && loafT < 0.72) loafPose = 'loafSway2';
        else if (loafT >= 0.72 && loafT < 0.82) loafPose = 'loaf';
        else if (loafT >= 0.82 && loafT < 0.92) loafPose = 'loafSway3';
        return { pose: loafPose, breath, shakeX: 0 };
      }
    }
  }

  emitSpeciesEmote(key: keyof PetEmotes, color: string): void {
    const list = this.species.personality.emotes[key];
    if (!list.length) return;
    this.particles.emitEmote(this.physics.x, this.physics.y - 66, pickRandom(list), color);
  }

  adjustAffection(delta: number): void {
    const prev = this.mood.affection;
    const next = clamp(prev + delta, 0, 1);
    this.mood.affection = next;
    if (delta > 0) {
      if (prev < 0.45 && next >= 0.45) {
        this.physics.hop.impulse(-160);
        this.particles.emitEmote(this.physics.x, this.physics.y - 68, '亲近 +1 ♥', '#e8645a');
      } else if (prev < 0.75 && next >= 0.75) {
        this.physics.hop.impulse(-210);
        this.particles.emitEmote(this.physics.x, this.physics.y - 68, '♥♥♥', '#e8645a');
      }
    }
  }
}
