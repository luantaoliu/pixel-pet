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
  /** Injectable clock hour provider (0..23) for deterministic testing. */
  getHour?: () => number;
}

const MOOD_STORAGE_KEY = 'vue-pixel-pet:affection';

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

  private readonly propAI: PropAI;
  private readonly sound?: SoundEngine;
  private readonly getHour: () => number;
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
  private idleGlanceDir: -1 | 0 | 1 = 0;
  private nextIdleGlanceAt = 0;
  private lookOffset = 0;
  private lastLayout: WorldLayout | null = null;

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
    this.getHour = options?.getHour ?? (() => new Date().getHours());
    this.propAI = new PropAI(physics, props, particles);

    const now = performance.now();
    this.lastUserInteractionAt = now;
    this.lastPointerMoveAt = now - 5000;
    this.nextDecisionAt = now + randomRange(2400, 4000);
    this.nextBlinkAt = now + randomRange(2200, 5000);
    this.nextIdleGlanceAt = now + randomRange(3200, 6200);
    this.mood.affection = this.loadAffection();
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
    this.slot = {
      activity,
      startedAt: now,
      until: Number.isFinite(durationMs) ? now + durationMs : Infinity,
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
      walkStep: speed => this.physics.walkStep(speed, dt, currentSurface),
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
      endActivity: (next = 'rest', dur = 2600) => {
        this.enter(next, dur, now, { force: true });
        this.nextDecisionAt = now + randomRange(2200, 4200);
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
    const targetX = clamp(clientX, currentSurface.left, currentSurface.right);
    if (Math.abs(targetX - this.physics.x) < 36) return;

    this.cursorWiggleSamples = [];
    this.setCooldown('pounce-cursor', 9500, now);
    this.pendingCursorPounce = true;
    this.particles.emitEmote(this.physics.x, this.physics.y - 54, '盯…', '#c4633e');
    this.playSound('boing', 0.65);
    this.scheduleJump(currentSurface, targetX, now, true);
  }

  onHoverEnter(now: number): void {
    if (this.physics.mode !== 'ground') return;
    if (this.slot.activity === 'sleep' || this.slot.activity === 'angry' || this.slot.activity === 'sulk') {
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
    if (this.physics.mode !== 'ground') return;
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
    if (this.physics.mode !== 'ground') return;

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

  onDragStart(now: number): void {
    this.lastUserInteractionAt = now;
    this.coyoteFallAt = null;
    this.pendingJump = null;
    this.pendingSaveFaceGroom = false;
    this.physics.mode = 'held';
    this.physics.groundedSurfaceId = null;
    this.physics.vx = 0;
    this.physics.vy = 0;
    this.enter('held', Infinity, now, { locked: true, priority: 5, force: true });
    this.physics.squash.impulse(3.1);
    this.physics.squash.target = 1.12;
    this.playSound('startle', 0.8);
    this.emitSpeciesEmote('startle', '#c4633e');
  }

  onDragMove(vxPxPerSec: number): void {
    this.physics.tilt.target = clamp(-vxPxPerSec * 0.032, -26, 26);
    if (Math.abs(vxPxPerSec) > 120) this.physics.facing = vxPxPerSec > 0 ? 1 : -1;
  }

  onDragEnd(vxPxPerSec: number, vyPxPerSec: number, now: number): void {
    this.physics.squash.target = 1;
    this.physics.tilt.target = 0;
    this.physics.launchFreefall(clamp(vxPxPerSec, -950, 950), clamp(vyPxPerSec, -850, 850));
    this.enter('fall', Infinity, now, { locked: false, priority: 4, force: true });
  }

  onFootingLost(now: number): void {
    if (this.physics.mode !== 'ground' || this.coyoteFallAt !== null) return;
    this.pendingJump = null;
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
    if (this.slot.activity === 'sleep') return;
    this.physics.squash.impulse(1.6);
    if (this.species.temperament.aloofness < 0.4) {
      this.physics.hop.impulse(-190);
    }
    this.emitSpeciesEmote('welcomeBack', '#588976');
  }

  react(signal: PetReactionSignal, targetX: number | undefined, now: number): void {
    if (this.physics.mode !== 'ground') return;
    if (this.slot.activity === 'sleep' && signal === 'typing') return;

    if (targetX != null && Math.abs(targetX - this.physics.x) > 18) {
      this.physics.facing = targetX > this.physics.x ? 1 : -1;
    }

    if (signal === 'typing') {
      if (this.isOnCooldown('typing', now)) return;
      this.setCooldown('typing', 650, now);
      this.physics.squash.impulse(0.75);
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
    if (this.physics.mode !== 'ground') return false;
    const spec = resolveSpeciesBehaviors(this.species).find(b => b.id === behaviorId);
    if (!spec) return false;
    const ctx = this.buildContext(0.016, now, layout);
    spec.enter(ctx);
    this.slot.behaviorSpec = spec;
    return true;
  }

  commandWalk(layout: WorldLayout, now: number): void {
    if (this.physics.mode !== 'ground') return;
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
    if (this.physics.mode !== 'ground') return;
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
    if (this.physics.mode !== 'ground') return;
    this.enter('sleep', randomRange(9000, 15000), now, { priority: 2, force: true });
  }

  // ---------------------------------------------------------------------------
  // Main per-frame brain tick
  // ---------------------------------------------------------------------------

  step(dt: number, now: number, layout: WorldLayout): void {
    this.lastLayout = layout;

    if (this.coyoteFallAt !== null && now >= this.coyoteFallAt) {
      this.coyoteFallAt = null;
      this.physics.launchFreefall(0, 75);
      this.enter('fall', Infinity, now, { locked: false, priority: 4, force: true });
      return;
    }

    if (this.pendingJump && now >= this.pendingJump.triggerAt) {
      const { surface, x, pounce } = this.pendingJump;
      this.pendingJump = null;
      const freshSurface = layout.allSurfaces.find(s => s.id === surface.id) ?? layout.floor;
      this.physics.launchArcJump(freshSurface, x, pounce);
      this.enter(pounce ? 'pounce-prop' : 'jump', 1200, now, { locked: true, priority: 3, force: true });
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

    // 2. Post-crash face-saving groom
    if (this.pendingSaveFaceGroom && now >= this.slot.until) {
      this.pendingSaveFaceGroom = false;
      this.emitSpeciesEmote('saveFace', '#6b7a72');
      this.enter('groom', 1800, now, { priority: 1, force: true });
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
    if (this.propAI.step(this, dt, now, layout)) return;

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
      this.nextDecisionAt = now + randomRange(2200, 4000);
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
      this.nextDecisionAt = now + 3000;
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
    this.nextDecisionAt = now + randomRange(2600, 5000);
  }

  scheduleJump(targetSurface: PlatformSurface, targetX: number, now: number, pounce: boolean): void {
    this.physics.facing = targetX >= this.physics.x ? 1 : -1;
    this.physics.squash.target = pounce ? 0.68 : 0.74;
    this.enter('crouch-prop', 220, now, { locked: true, priority: 3, force: true });
    this.pendingJump = { surface: targetSurface, x: targetX, triggerAt: now + 185, pounce };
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

    // 3. 移动、跳跃、舔毛、睡觉、翻肚皮等状态目视前方，不再像监控一样死盯鼠标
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
      act === 'sleep' ||
      act === 'nod-off' ||
      act === 'dizzy' ||
      act === 'belly-trap' ||
      act === 'tail-chase'
    ) {
      this.lookOffset = 0;
      return;
    }

    // 4. 仅在鼠标靠近（260px 内）且最近刚动过（2.2s 内）时才看鼠标
    const pointerIdleMs = now - this.lastPointerMoveAt;
    if (this.pointerX != null && this.pointerY != null && pointerIdleMs < 2200) {
      const dx = this.pointerX - this.physics.x;
      const dy = this.pointerY - this.physics.y;
      if (Math.hypot(dx, dy) < 260) {
        const worldDir = Math.abs(dx) < 18 ? 0 : Math.sign(dx);
        this.lookOffset = this.physics.facing < 0 ? worldDir : -worldDir;

        // 仅在鼠标刚刚移动且靠近时才自然转头，避免静止时机械反复转身
        if (
          pointerIdleMs < 900 &&
          (act === 'sit' || act === 'idle-stand' || act === 'seek-attention') &&
          Math.abs(dy) < 180 &&
          Math.abs(dx) > 64 &&
          !this.isOnCooldown('turn', now)
        ) {
          this.physics.facing = dx > 0 ? 1 : -1;
          this.setCooldown('turn', 2400, now);
        }
        return;
      }
    }

    // 5. 其余空闲时间偶尔自然左右张望，大部分时间目视前方
    if (now >= this.nextIdleGlanceAt) {
      const roll = Math.random();
      this.idleGlanceDir = roll < 0.7 ? 0 : roll < 0.85 ? -1 : 1;
      this.nextIdleGlanceAt = now + randomRange(2600, 5400);
    }
    this.lookOffset = this.idleGlanceDir;
  }

  resolveVisual(now: number): { pose: PetPose; breath: number; shakeX: number } {
    const act = this.slot.activity;
    const breath = Math.sin(now / 680) * 0.018;

    if (this.physics.mode === 'held') {
      return { pose: Math.floor(now / 115) % 2 === 0 ? 'held1' : 'held2', breath: 0, shakeX: 0 };
    }
    if (this.physics.mode === 'arc') {
      return { pose: this.physics.isPouncing ? 'pounce' : 'jump', breath: 0, shakeX: 0 };
    }
    if (this.physics.mode === 'air') {
      return {
        pose: this.physics.vy > 160 ? (Math.floor(now / 95) % 2 === 0 ? 'held1' : 'held2') : 'jump',
        breath: 0,
        shakeX: 0,
      };
    }

    if (this.coyoteFallAt !== null) {
      return {
        pose: Math.floor(now / 65) % 2 === 0 ? 'held1' : 'held2',
        breath: 0,
        shakeX: Math.sin(now / 16) * 2.0,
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
      case 'belly-trap':
        return { pose: 'belly', breath: Math.sin(now / 520) * 0.025, shakeX: 0 };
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
      case 'groom':
        return { pose: 'groom', breath: Math.sin(now / 420) * 0.02, shakeX: 0 };
      case 'stretch':
        return { pose: 'stretch', breath: 0, shakeX: 0 };
      case 'eat-prop':
        return { pose: Math.floor(now / 160) % 2 === 0 ? 'eat' : 'crouch', breath: 0, shakeX: 0 };
      case 'crouch-prop':
        if (now < this.propAI.teaseSwatUntil) return { pose: 'swat', breath: 0, shakeX: 0 };
        return { pose: 'crouch', breath: 0, shakeX: Math.sin(now / 36) * 2.1 };
      case 'bat-prop':
      case 'swat-prop':
        return { pose: 'swat', breath: 0, shakeX: 0 };
      case 'fetch-prop':
      case 'wander':
      case 'chase-prop': {
        if (act === 'chase-prop' && this.propAI.approach === 'bipedal') {
          return { pose: Math.floor(now / 80) % 2 === 0 ? 'bipedal1' : 'bipedal2', breath: 0, shakeX: 0 };
        }
        const stepMs = act === 'chase-prop' ? 72 : act === 'fetch-prop' ? 82 : 105;
        const walkPoses: readonly PetPose[] = ['walk1', 'walk2', 'walk3', 'walk4'];
        return { pose: walkPoses[Math.floor(now / stepMs) % 4], breath: 0, shakeX: 0 };
      }
      case 'sit':
      case 'seek-attention':
        return { pose: now < this.blinkUntil ? 'blink' : 'sit', breath, shakeX: 0 };
      case 'idle-stand':
        return { pose: now < this.blinkUntil ? 'blink' : 'stand', breath, shakeX: 0 };
      case 'rest':
      default:
        return { pose: now < this.blinkUntil ? 'dozy' : 'loaf', breath, shakeX: 0 };
    }
  }

  emitSpeciesEmote(key: keyof PetEmotes, color: string): void {
    const list = this.species.personality.emotes[key];
    if (!list.length) return;
    this.particles.emitEmote(this.physics.x, this.physics.y - 66, pickRandom(list), color);
  }

  adjustAffection(delta: number): void {
    this.mood.affection = clamp(this.mood.affection + delta, 0, 1);
    try {
      localStorage.setItem(MOOD_STORAGE_KEY, this.mood.affection.toFixed(2));
    } catch {
      // Ignore storage errors
    }
  }

  private loadAffection(): number {
    try {
      const saved = Number(localStorage.getItem(MOOD_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= 0 && saved <= 1) return saved;
    } catch {
      // Ignore storage errors
    }
    return 0.35;
  }
}
