import { landingX } from './fences';
import { resolveSpeciesBehaviors } from '../behaviors/registry';
import { postureLevel } from '../render/posture';
import { NEUTRAL_SPINE } from '../render/spine-rig';
import type {
  ActivityTag,
  ActivityTransitionOptions,
  ActivityVisual,
  AutonomousBehaviorSpec,
  BehaviorContext,
  BodyLanguageInput,
  DriveName,
  EyeState,
  PetActivity,
  PetBodyMetrics,
  PetEmoteKey,
  PetMoodState,
  PetPose,
  PetReactionSignal,
  PetSpeciesDefinition,
  PetThought,
  PlatformSurface,
  SoundEffectName,
  SpineIntent,
  TailIntent,
  WorldLayout,
} from '../types';
import { resolveCoreVisual } from './activity-visuals';
import {
  createBehaviorMemory,
  describeDecision,
  pickScored,
  rememberActivity,
  scoreBehaviors,
  type BehaviorMemory,
} from './behavior-selector';
import { expressPupils, expressPurr, expressSpine, expressTail } from './body-language';
import { BondEconomy, type BondMilestone } from './bond';
import { DRIVE_NAMES, DriveSystem } from './drives';
import { PetInteraction, type InteractionHost } from './interaction';
import type { ParticleSystem } from './particle-system';
import type { PeerSnapshot, PeerSocialKind } from './pet-hub';
import type { LandingEvent, PetPhysics } from './physics';
import { PropAI, type PropAIHost } from './prop-ai';
import type { ActiveProp, PropManager } from './prop-manager';
import { PetSenses, type AttentionTarget, type EarSide } from './senses';
import type { SoundEngine } from './sound';
import { speciesTraits, type SpeciesTraits } from './species-traits';
import { clamp, pickRandom, randomRange } from './spring';

export type { AttentionTarget } from './senses';

interface ActivitySlot {
  activity: PetActivity;
  /** Categories of `activity` for the current species (see `ActivityTag`). */
  tags: ReadonlySet<ActivityTag>;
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
  /** Multiplier on how fast needs (hunger / boredom / grooming / social) build up; 0 disables them. */
  metabolism?: number;
  /** Multiplier on how fast the long-term bond (affection hearts) grows. */
  bondRate?: number;
  /** Injectable clock hour provider (0..23) for deterministic testing. */
  getHour?: () => number;
}

export interface PetVisual {
  pose: PetPose;
  breath: number;
  shakeX: number;
  /** Body language for the procedural tail. */
  tail: TailIntent;
  /** Breathing, gait flex and posture for the procedural back. */
  spine: SpineIntent;
  /** Which ear tip is flicked outward this frame, if any. */
  ears: EarSide | null;
  /** Extra eyelid closure requested by the active behavior (0..1). */
  lid: number;
}

/**
 * The pet's state machine: one activity at a time, entered by reflexes, by the user, by props,
 * or — when it is at ease — by the needs-driven behavior selector.
 *
 * It orchestrates and owns no species knowledge. Classification of activities, body proportions,
 * rhythm, voice and body language are read from the species through `SpeciesTraits`; the pieces
 * with a life of their own live next door:
 *   `PetInteraction` — what the user's hands do        `PetSenses` — attention, eyes, ears
 *   `PropAI`         — toys and treats                 `BondEconomy` — affection
 *   `DriveSystem`    — needs                           `activity-visuals` — what activities look like
 */
export class PetBrain implements PropAIHost, InteractionHost {
  species: PetSpeciesDefinition;
  /** The species contract, with defaults filled in. */
  traits: SpeciesTraits;
  readonly mood: PetMoodState = {
    affection: 0.35,
    annoyed: 0,
    energy: 0.85,
    hunger: 0.3,
    boredom: 0.35,
    grooming: 0.25,
    social: 0.3,
    arousal: 0.15,
  };
  /** Homeostatic needs + arousal that motivate behavior selection. */
  readonly drives: DriveSystem;
  /** What it did recently (habituation + ethogram chaining). */
  readonly memory: BehaviorMemory = createBehaviorMemory();
  /** Attention, gaze, eyelids and ears. */
  readonly senses: PetSenses;
  /** Affection economy. */
  readonly bondEconomy: BondEconomy;
  /** Pointer-driven reactions (hover, stroke, tap, drag). */
  readonly interaction: PetInteraction;
  /** Breakdown of the latest autonomous decision. */
  thought: PetThought | null = null;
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
  private nextDecisionAt = 0;
  private circadianNow = 0.8;
  private hourNow: number | null = null;
  private exertion = 0;
  private pantPhase = 0;
  private nextDreamAt = 0;
  private dreamUntil = 0;
  private queuedBehavior: { id: string; notBefore: number; expiresAt: number } | null = null;
  /** Latest timestamp seen by any entry point (for code paths that are not handed `now`). */
  private clock = 0;
  private nextSleepZAt = 0;
  private coyoteFallAt: number | null = null;
  private pendingJump: { surface: PlatformSurface; x: number; triggerAt: number; pounce: boolean } | null = null;
  private pendingCursorPounce = false;
  private pendingSaveFace = false;
  private lastLayout: WorldLayout | null = null;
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
    this.traits = speciesTraits(species);
    this.sound = options?.sound;
    this.sound?.setVoice(species.voice);
    this.circadian = options?.circadian ?? true;
    this.pounceCursor = options?.pounceCursor ?? true;
    this.speed = clamp(options?.speed ?? 1, 0.25, 3);
    this.durations = options?.durations;
    this.decisionInterval = options?.decisionInterval ?? [8500, 16000];
    this.getHour = options?.getHour ?? (() => new Date().getHours());
    this.propAI = new PropAI(physics, props, particles);
    this.drives = new DriveSystem(this.mood, options?.metabolism ?? 1);
    this.drives.configure(this.traits.fillSeconds);
    this.bondEconomy = new BondEconomy(this.mood, options?.bondRate ?? 1, milestone => this.onBondMilestone(milestone));
    this.hourNow = this.circadian ? this.getHour() : null;
    this.circadianNow = this.traits.rhythm.level(this.hourNow);

    const now = performance.now();
    this.senses = new PetSenses(now);
    this.interaction = new PetInteraction(this, physics, particles, now);
    // First decision comes a little early so a fresh pet feels alive (but still honors a custom interval)
    const [minDecision, maxDecision] = this.decisionInterval;
    this.nextDecisionAt =
      now + clamp(randomRange(5500, 9500), minDecision * 0.65, Math.max(minDecision, maxDecision)) / this.speed;
    this.slot = {
      activity: 'rest',
      tags: this.traits.tagsOf('rest'),
      startedAt: now,
      until: Infinity,
      locked: false,
      priority: 0,
    };
  }

  // ---------------------------------------------------------------------------
  // Read-outs
  // ---------------------------------------------------------------------------

  get activity(): PetActivity {
    return this.slot.activity;
  }

  /** Categories of the current activity. */
  get tags(): ReadonlySet<ActivityTag> {
    return this.slot.tags;
  }

  get slotStartedAt(): number {
    return this.slot.startedAt;
  }

  get slotUntil(): number {
    return this.slot.until;
  }

  get slotLocked(): boolean {
    return this.slot.locked;
  }

  get hasPendingJump(): boolean {
    return this.pendingJump !== null;
  }

  get busyWithProp(): boolean {
    return this.propAI.activePropUid !== null;
  }

  get teetering(): boolean {
    return this.coyoteFallAt !== null;
  }

  get layout(): WorldLayout | null {
    return this.lastLayout;
  }

  get metrics(): PetBodyMetrics {
    return this.traits.metrics;
  }

  get propScores() {
    return { play: this.propAI.bestPropScore, leave: this.propAI.leaveScore };
  }

  /** Smoothed eye state rendered on open-eyed poses. */
  get eyes(): EyeState {
    return this.senses.eyes;
  }

  /** What currently holds its gaze. */
  get attention(): AttentionTarget {
    return this.senses.attention;
  }

  get gaze(): number {
    return this.senses.gaze;
  }

  /** How hard it is purring right now (0..1), for the continuous purr loop. Always 0 for species that do not purr. */
  get purrLevel(): number {
    return expressPurr(this.species, this.bodyInput(this.clock, null));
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

  /** Eye-level point of the head on the stage. */
  headPoint(): { x: number; y: number } {
    const head = this.metrics.head;
    return { x: this.physics.x + this.physics.facing * head.x, y: this.physics.y - head.y };
  }

  setSpecies(next: PetSpeciesDefinition): void {
    this.species = next;
    this.traits = speciesTraits(next);
    this.activityState = {};
    this.drives.configure(this.traits.fillSeconds);
    this.sound?.setVoice(next.voice);
    this.physics.configureBounce(next.personality.bounce.stiffness, next.personality.bounce.damping);
    this.physics.squash.impulse(2.2);
    this.enter('idle-stand', 1200, performance.now(), { force: true });
  }

  setSpeed(next: number): void {
    if (!Number.isFinite(next)) return;
    this.speed = clamp(next, 0.25, 3);
  }

  // ---------------------------------------------------------------------------
  // Voice, speech bubbles, affection
  // ---------------------------------------------------------------------------

  playSound(name: SoundEffectName, intensity = 1): void {
    // The purr loop belongs to species that purr
    if (name === 'purr' && !this.species.bodyLanguage?.purr) return;
    this.sound?.play(name, intensity);
  }

  /** A speech bubble above the head (`drop` pixels lower than usual, e.g. while lying down). */
  say(text: string, color: string, drop = 0): void {
    this.particles.emitEmote(this.physics.x, this.physics.y - (this.metrics.emoteY - drop), text, color);
  }

  /** One of the species' lines for `key`; silently nothing if it has none. */
  emitSpeciesEmote(key: PetEmoteKey, color: string, drop = 0): void {
    const list = this.species.personality.emotes[key];
    if (!list?.length) return;
    this.say(pickRandom(list), color, drop);
  }

  /** Rewards the bond through the affection economy (see `BondEconomy`). */
  bond(base: number, need?: DriveName, needLevel?: number): void {
    this.bondEconomy.reward(base, this.clock, need, needLevel);
  }

  /** Raw affection change (no economy): prefer `bond()` for anything the user can trigger. */
  adjustAffection(delta: number): void {
    this.bondEconomy.adjust(delta);
  }

  private onBondMilestone(milestone: BondMilestone): void {
    this.physics.hop.impulse(milestone === 'close' ? -160 : -210);
    this.emitSpeciesEmote(milestone === 'close' ? 'bondUp' : 'bondMax', '#e8645a', -2);
  }

  // ---------------------------------------------------------------------------
  // State transitions
  // ---------------------------------------------------------------------------

  isOnCooldown(key: string, now: number): boolean {
    return now < (this.cooldowns.get(key) ?? 0);
  }

  setCooldown(key: string, durationMs: number, now: number): void {
    this.cooldowns.set(key, now + durationMs);
  }

  canTransition(next: PetActivity, priority: number, now: number): boolean {
    if (this.slot.activity === next) return false;
    if (this.slot.locked && now < this.slot.until && priority <= this.slot.priority) {
      return false;
    }
    return true;
  }

  private resolveDuration(activity: PetActivity, tags: ReadonlySet<ActivityTag>, fallbackMs: number): number {
    if (!Number.isFinite(fallbackMs)) return fallbackMs;
    const custom = this.durations?.[activity];
    if (custom !== undefined) {
      if (Array.isArray(custom)) {
        const [min, max] = custom;
        return Math.max(100, randomRange(min, Math.max(min, max)));
      }
      return Math.max(100, custom);
    }
    // Reflexes stay snappy instead of being dragged into slow motion by the global speed
    if (tags.has('reflex')) return fallbackMs;
    return Math.max(150, fallbackMs / this.speed);
  }

  private nextIdleDelay(now: number): number {
    const [min, max] = this.decisionInterval;
    if (this.mood.energy < 0.42) {
      return randomRange(Math.min(min, 2400), Math.min(max, 4200));
    }
    // A pressing need or a wired mood shortens the daydreaming between decisions.
    // Needs only a human can satisfy (food, company) just make it restless while someone is around.
    const someoneAround = now - this.interaction.lastUserAt < 45_000;
    let pressing = Math.max(this.mood.boredom, this.mood.grooming);
    if (someoneAround) pressing = Math.max(pressing, this.mood.hunger, this.mood.social);
    const hurry = 1 - clamp((pressing - 0.55) / 0.45, 0, 1) * 0.4 - this.mood.arousal * 0.25;
    return (randomRange(min, Math.max(min, max)) / this.speed) * clamp(hurry, 0.45, 1);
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
    const tags = this.traits.tagsOf(activity);
    const resolvedDuration = this.resolveDuration(activity, tags, durationMs);
    const previous = this.slot;
    if (previous.activity !== activity && !previous.tags.has('filler')) {
      rememberActivity(this.memory, previous.activity, now, previous.behaviorSpec ?? null);
    }
    this.slot = {
      activity,
      tags,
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
    if (!tags.has('keep-squash')) {
      this.physics.squash.target = 1;
    }
    return true;
  }

  buildContext(dt: number, now: number, layout: WorldLayout): BehaviorContext {
    const currentSurface =
      layout.allSurfaces.find(s => s.id === this.physics.groundedSurfaceId) ?? layout.floor;
    const pointer = this.interaction.pointer;
    const hour = this.circadian ? this.getHour() : null;

    return {
      species: this.species,
      mood: this.mood,
      layout,
      currentSurface,
      now,
      dt,
      speed: this.speed,
      quietMs: now - this.interaction.lastUserAt,
      hour,
      bodyClock: this.traits.rhythm.bodyClock(hour),
      circadian: this.circadianNow,
      tags: this.slot.tags,
      metrics: this.metrics,
      pointer: {
        x: pointer.x,
        y: pointer.y,
        idleMs: now - pointer.lastMoveAt,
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
      lunge: speed => this.physics.lunge(speed * this.speed),
      lookAt: (x, y = null, holdMs = 1200) => {
        if (x == null) this.senses.releaseGaze();
        else this.senses.holdGaze(x, y, now + holdMs);
      },
      slowBlink: () => this.senses.startSlowBlink(now),
      excite: amount => this.drives.excite(amount),
      relieve: (drive, amount) => this.drives.relieve(drive, amount),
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
        this.nextDecisionAt = now + this.nextIdleDelay(now);
      },
      adjustAffection: (delta, need) => this.bond(delta, need),
      emitEmote: (key, color = '#e07569', overrideText) => {
        if (overrideText) this.say(overrideText, color);
        else this.emitSpeciesEmote(key, color);
      },
      emitRawEmote: (text, color = '#e07569') => {
        this.say(text, color);
      },
      emitDust: (intensity = 1) => {
        this.particles.emitDust(this.physics.x, this.physics.y, intensity);
      },
      emitSlash: (x, y) => {
        const paw = this.metrics.paw;
        this.particles.emitSlash(
          x ?? this.physics.x + this.physics.facing * paw.x,
          y ?? this.physics.y - paw.y,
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
  // The user's hands (see PetInteraction)
  // ---------------------------------------------------------------------------

  onPointerTrack(clientX: number, clientY: number, now: number): void {
    this.interaction.track(clientX, clientY, now);
  }

  /** A hand is moving over the body at logical sprite column `logicalX` (null = it left). */
  onStroke(logicalX: number | null, now: number): void {
    this.interaction.stroke(logicalX, now);
  }

  onHoverEnter(now: number): void {
    this.interaction.hoverEnter(now);
  }

  onHoverMove(clientX: number, now: number, layout?: WorldLayout): void {
    this.clock = now;
    this.interaction.hoverMove(clientX, now, layout);
  }

  onHoverLeave(): void {
    this.interaction.hoverLeave();
  }

  onTap(now: number, layout?: WorldLayout): void {
    this.clock = now;
    this.interaction.tap(now, layout);
  }

  onDragStart(now: number): void {
    this.interaction.dragStart(now);
  }

  onDragMove(vxPxPerSec: number, vyPxPerSec = 0): void {
    this.interaction.dragMove(vxPxPerSec, vyPxPerSec);
  }

  onDragEnd(vxPxPerSec: number, vyPxPerSec: number, now: number): void {
    this.interaction.dragEnd(vxPxPerSec, vyPxPerSec, now);
  }

  onShelterPoke(propUid: number, now: number): boolean {
    this.interaction.touchUser(now);
    return this.propAI.popOutOfShelter(this, propUid, now);
  }

  tapShelter(now: number): boolean {
    if (this.slot.activity !== 'box-hide' || this.propAI.shelterPropUid === null) return false;
    this.propAI.popOutOfShelter(this, this.propAI.shelterPropUid, now);
    return true;
  }

  abandonPlans(): void {
    this.coyoteFallAt = null;
    this.pendingJump = null;
    this.pendingSaveFace = false;
    this.pendingBehavior = null;
    this.queuedBehavior = null;
    this.senses.releaseGaze();
    this.propSuppressUntil = 0;
    this.suppressedPropUids.clear();
  }

  beginCursorPounce(): void {
    this.pendingCursorPounce = true;
  }

  /** The affectionate slow blink. */
  startSlowBlink(now: number): void {
    this.senses.startSlowBlink(now);
  }

  /** Swivels an ear tip for a moment (toward a sound, or just because). */
  flickEar(side: EarSide, now: number, twice = false): void {
    this.senses.flickEar(side, now, twice);
  }

  /** Something made a noise at stage x: the nearer ear turns to it (even while dozing). */
  onNoise(x: number, now: number): void {
    const behind = (x - this.physics.x) * this.physics.facing < 0;
    this.senses.flickEar(behind ? 'back' : 'front', now, true);
    if (!this.slot.tags.has('deep-rest')) this.drives.excite(0.06);
  }

  // ---------------------------------------------------------------------------
  // World events
  // ---------------------------------------------------------------------------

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
    this.drives.excite(intensity * 0.12);

    if (!event.final) return;

    if (this.pendingCursorPounce) {
      this.pendingCursorPounce = false;
      const pointer = this.interaction.pointer;
      const hitCursor =
        pointer.x != null &&
        pointer.y != null &&
        Math.hypot(pointer.x - this.physics.x, pointer.y - this.physics.y) < 82;
      if (hitCursor) {
        const paw = this.metrics.paw;
        this.particles.emitSlash(
          this.physics.x + this.physics.facing * (paw.x - 10),
          this.physics.y - (paw.y - 4),
          this.physics.facing
        );
        this.emitSpeciesEmote('caught', '#e07569', 12);
        this.bond(0.03, 'boredom');
        this.drives.relieve('boredom', 0.3);
        this.playSound('swat', 0.85);
        this.enter('boing', 560, now, { priority: 2, force: true });
      } else {
        this.emitSpeciesEmote('missed', '#6b7a72', 12);
        this.enter('idle-stand', 650, now, { priority: 1, force: true });
        if (this.species.temperament.pride > 0.45) {
          this.pendingSaveFace = true;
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
        this.drives.raise('grooming', 0.25);
        this.emitSpeciesEmote('crashLand', '#b4492f');
        if (this.species.temperament.pride > 0.45) {
          this.pendingSaveFace = true;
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
    this.drives.excite(0.2);
    this.drives.relieve('social', 0.2);
    this.senses.notePeer(other.x);
    this.physics.facing = other.x >= this.physics.x ? 1 : -1;
    if (kind === 'swat') {
      this.enter('peer-greet', 620, now, { locked: true, priority: 2, force: true });
      this.activityState.swat = true;
      this.physics.squash.impulse(2.0);
      this.playSound('swat', 0.75);
      const paw = this.metrics.paw;
      this.particles.emitSlash(
        this.physics.x + this.physics.facing * (paw.x - 4),
        this.physics.y - paw.y,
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
    this.drives.evolveOffline(awayMs);
    if (awayMs < 35000 || this.physics.mode !== 'ground') return;
    if (this.slot.tags.has('asleep')) return;
    this.physics.squash.impulse(1.6);
    if (this.species.temperament.aloofness < 0.4 || this.mood.affection >= 0.75) {
      this.physics.hop.impulse(-190);
    }
    this.playSound('welcome', 0.8);
    this.emitSpeciesEmote('welcomeBack', '#588976');
  }

  react(signal: PetReactionSignal, targetX: number | undefined, now: number): void {
    if (this.physics.mode !== 'ground') return;
    if (signal === 'typing' && this.slot.tags.has('asleep')) return;

    if (targetX != null && Math.abs(targetX - this.physics.x) > 18) {
      this.physics.facing = targetX > this.physics.x ? 1 : -1;
    }

    if (signal === 'typing') {
      if (targetX != null) this.senses.watchTyping(targetX, now + 1500);
      if (this.isOnCooldown('typing', now)) return;
      this.setCooldown('typing', 650, now);
      this.physics.squash.impulse(1.05);
      if (targetX != null) this.onNoise(targetX, now);
      return;
    }

    this.drives.excite(signal === 'curious' ? 0.15 : 0.3);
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

  // ---------------------------------------------------------------------------
  // Commands
  // ---------------------------------------------------------------------------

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
    this.pendingSaveFace = false;
    this.propAI.cancel();
    const ctx = this.buildContext(0.016, now, layout);
    this.memory.lastAt.set(spec.id, now);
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
    if (current.isViewportFloor && layout.fences) {
      const passage = layout.fences.find(f => f.bottom + layout.bodyHeight! <= current.y);
      if (passage) {
        this.abandonPlans();
        this.propAI.cancel();
        this.enter('wander', Infinity, now, { force: true });
        const right = this.physics.x < (passage.left + passage.right) / 2;
        this.activityState.fenceWalkTo = clamp(right ? passage.right + layout.minX + 8 : passage.left - layout.minX - 8,
          current.left, current.right);
        return;
      }
    }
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

  scheduleJump(targetSurface: PlatformSurface, targetX: number, now: number, pounce: boolean): void {
    this.physics.facing = targetX >= this.physics.x ? 1 : -1;
    this.physics.squash.target = pounce ? 0.72 : 0.78;
    const windupMs = (pounce ? 380 : 250) / clamp(this.speed, 0.4, 2.4);
    this.enter('crouch-prop', windupMs + 40, now, { locked: true, priority: 3, force: true });
    this.pendingJump = { surface: targetSurface, x: targetX, triggerAt: now + windupMs, pounce };
  }

  // ---------------------------------------------------------------------------
  // Main per-frame tick
  // ---------------------------------------------------------------------------

  step(dt: number, now: number, layout: WorldLayout): void {
    this.lastLayout = layout;
    this.clock = now;
    this.hourNow = this.circadian ? this.getHour() : null;
    this.circadianNow = this.traits.rhythm.level(this.hourNow);
    this.drives.step(dt, {
      activity: this.slot.activity,
      tags: this.slot.tags,
      temperament: this.species.temperament,
      circadian: this.circadianNow,
      foodAvailable: this.props.offersTreats,
    });
    // A hungry pet makes the next timed drop far more likely to be something edible
    this.props.treatBias = clamp((this.mood.hunger - 0.55) / 0.4, 0, 0.85);
    this.senses.decay(dt);
    this.stepExertion(dt);
    this.think(dt, now, layout);
    this.senses.updateEyes(dt, now, expressPupils(this.species, this.bodyInput(now, null)), this.restingLid(now));
  }

  /** Breathlessness: builds while sprinting, wears off at rest. */
  private stepExertion(dt: number): void {
    const tags = this.slot.tags;
    const sprinting = tags.has('sprint') || (tags.has('exertion') && this.physics.groundSpeed > 50);
    this.exertion = clamp(this.exertion + (sprinting ? dt * 0.34 : -dt * 0.075), 0, 1);
    this.pantPhase += dt * Math.PI * 2 * (1.8 + this.exertion * 2.6);
  }

  /** Resting lid height: content half-lidded loaf, heavy eyes when tired, wide open when something is up. */
  private restingLid(now: number): number {
    if (this.senses.focused || this.physics.mode !== 'ground') return 0;
    let lid = 0;
    if (this.slot.activity === 'rest' && now - this.slot.startedAt > 4000) lid = 0.24;
    if (this.mood.energy < 0.42 && this.slot.tags.has('at-ease')) lid = 0.38;
    return lid;
  }

  /** Returns the affectionate slow blink to a cursor resting close to its face (species that do that). */
  private maybeSlowBlink(now: number): void {
    if (!this.species.bodyLanguage?.slowBlink) return;
    const pointer = this.interaction.pointer;
    if (pointer.x == null || pointer.y == null) return;
    if (!this.slot.tags.has('at-ease')) return;
    if (this.mood.annoyed > 0.2 || this.isOnCooldown('slowBlink', now)) return;
    const stillMs = now - pointer.lastMoveAt;
    if (stillMs < 900 || stillMs > 6000) return;
    const head = this.headPoint();
    if (Math.hypot(pointer.x - head.x, pointer.y - head.y) > 130) return;
    if (this.mood.affection < 0.12 + this.species.temperament.aloofness * 0.25) return;

    this.setCooldown('slowBlink', randomRange(22000, 38000), now);
    this.senses.startSlowBlink(now);
    this.senses.holdGaze(pointer.x, pointer.y, now + 1700);
    this.emitSpeciesEmote('slowBlink', '#e07569');
    this.bond(0.02, 'social');
    this.drives.relieve('social', 0.12);
  }

  private think(dt: number, now: number, layout: WorldLayout): void {
    if (this.physics.mode === 'held') {
      this.interaction.stepHeld(now);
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

    if (typeof this.activityState.fenceWalkTo === 'number' && this.physics.mode === 'ground') {
      const dx = this.activityState.fenceWalkTo - this.physics.x;
      this.physics.facing = dx > 0 ? 1 : -1;
      if (!layout.fences || Math.abs(dx) < 5 || now - this.slot.startedAt > 8000 ||
          this.physics.walkStep(this.species.personality.chaseSpeed * this.speed, dt, layout.floor)) {
        this.enter('idle-stand', 500, now, { force: true });
      }
      return;
    }

    if (this.pendingJump && now >= this.pendingJump.triggerAt) {
      const { surface, x, pounce } = this.pendingJump;
      this.pendingJump = null;
      const freshSurface = layout.allSurfaces.find(s => s.id === surface.id);
      const destination = freshSurface && layout.fences ? landingX(layout, freshSurface, x) : x;
      if (!freshSurface || destination === undefined) {
        this.enter('idle-stand', 600, now, { priority: 1, force: true });
        return;
      }
      this.particles.emitDust(this.physics.x, this.physics.y, pounce ? 0.95 : 0.65);
      // The little sound some animals make as they hop up somewhere
      if (!pounce && freshSurface.y < this.physics.y - 30 && Math.random() < 0.3) this.playSound('hop', 0.45);
      this.physics.launchArcJump(freshSurface, destination, pounce, this.speed);
      this.enter(pounce ? 'pounce-prop' : 'jump', 1400, now, { locked: true, priority: 3, force: true });
      return;
    }

    this.mood.annoyed = Math.max(0, this.mood.annoyed - dt * 0.08);
    this.stepRestAndEffort(dt, now);
    this.observe(now);

    if (this.physics.mode !== 'ground') return;

    // 1. Head bonk check
    if (this.propAI.checkHeadBonk(this, now, layout)) return;

    // 2. Post-crash face-saving sit (calmly pretending nothing happened)
    if (this.pendingSaveFace && now >= this.slot.until) {
      this.pendingSaveFace = false;
      this.emitSpeciesEmote('saveFace', '#6b7a72');
      this.enter('sit', 2400, now, { priority: 1, force: true });
      // Displacement behavior: "I meant to do that" (for species that have one)
      const cover = this.species.routines?.saveFace;
      if (cover) this.queuedBehavior = { id: cover, notBefore: now + 1100, expiresAt: now + 4000 };
      return;
    }

    // 3. Doing the thing is what satisfies the need (spread over the behavior, front-loaded for long ones)
    const elapsed = now - this.slot.startedAt;
    const duration = this.slot.until - this.slot.startedAt;
    const activeSpec = this.slot.behaviorSpec;
    if (activeSpec?.relieves && activeSpec.activity === this.slot.activity) {
      const spreadSec = clamp(duration / 1000, 1.5, 12);
      for (const drive of DRIVE_NAMES) {
        const relief = activeSpec.relieves[drive];
        if (relief) this.drives.relieve(drive, (relief * dt) / spreadSec);
      }
    }
    this.maybeSlowBlink(now);

    // Species-owned activities driven from hooks (e.g. a dog's fetch)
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
      const wokeUp = this.slot.tags.has('asleep');
      this.enter('rest', Infinity, now, { force: true });
      this.nextDecisionAt = now + this.nextIdleDelay(now);
      if (wokeUp && Math.random() < 0.85) {
        // Near-fixed action pattern: nobody gets up from a nap without a stretch or a yawn
        const wake = this.species.routines?.wake;
        this.queuedBehavior = {
          id: wake?.length ? pickRandom(wake) : Math.random() < 0.65 ? 'stretch' : 'yawn',
          notBefore: now + 700,
          expiresAt: now + 6000,
        };
      }
    }

    // 8. Pick next autonomous behavior from composable BehaviorSpecs
    if (this.slot.tags.has('at-ease')) {
      const queued = this.queuedBehavior;
      if (queued && now >= queued.notBefore) {
        this.queuedBehavior = null;
        if (now < queued.expiresAt && this.triggerBehavior(queued.id, layout, now)) return;
      }
      if (now >= this.nextDecisionAt) {
        this.pickNextAutonomousBehavior(dt, now, layout);
      }
    }
  }

  /** Sleep restores energy (and dreams), effort spends it. */
  private stepRestAndEffort(dt: number, now: number): void {
    const tags = this.slot.tags;
    if (this.slot.activity === 'sleep') {
      this.mood.energy = clamp(this.mood.energy + dt * 0.06, 0, 1);
      if (now >= this.nextSleepZAt) {
        this.nextSleepZAt = now + 1500;
        this.particles.emitEmote(
          this.physics.x + this.physics.facing * 12,
          this.physics.y - (this.metrics.emoteY - 12),
          pickRandom(this.species.personality.emotes.sleep),
          '#588976'
        );
      }
    } else if (tags.has('asleep')) {
      // Dozing off or curled up: lighter sleep, slower recovery
      this.mood.energy = clamp(this.mood.energy + dt * 0.035, 0, 1);
    }

    if (tags.has('asleep')) {
      // Dreaming: a paw / tail-tip twitch every so often
      if (now >= this.nextDreamAt) {
        this.nextDreamAt = now + randomRange(7000, 16000);
        if (now - this.slot.startedAt > 5000) {
          this.dreamUntil = now + 900;
          this.physics.squash.impulse(randomRange(-0.3, 0.3));
          if (Math.random() < 0.4) {
            this.emitSpeciesEmote('dream', '#7b8c82');
            if (Math.random() < 0.5) this.playSound('dream', 0.3);
          }
        }
      }
    } else if (tags.has('exertion')) {
      this.mood.energy = clamp(this.mood.energy - dt * 0.018, 0.15, 1);
    }
  }

  /** Lets the senses look around; a cursor that newly catches its eye gets an ear first. */
  private observe(now: number): void {
    const act = this.slot.activity;
    const pointer = this.interaction.pointer;
    const activeProp = this.props.props.find(p => !p.unreachable && p.uid === this.propAI.activePropUid);
    const noticedCursor = this.senses.observe({
      now,
      activity: act,
      tags: this.slot.tags,
      grounded: this.physics.mode === 'ground',
      x: this.physics.x,
      facing: this.physics.facing,
      head: this.headPoint(),
      pointer,
      prop: activeProp ? { x: activeProp.x, y: activeProp.y - activeProp.height * 0.5 } : null,
      stalkingCursor: this.pendingCursorPounce && (act === 'crouch-prop' || act === 'pounce-prop'),
      arousal: this.mood.arousal,
    });
    if (noticedCursor && pointer.x != null) this.onNoise(pointer.x, now);
  }

  /**
   * Needs-driven utility selection: every candidate's base weight is scaled by how much the pet
   * needs it, how stale it feels, and what naturally follows the last thing it did.
   */
  private pickNextAutonomousBehavior(dt: number, now: number, layout: WorldLayout): void {
    const ctx = this.buildContext(dt, now, layout);
    if (this.mood.energy < 0.42 && this.triggerBehavior('nod-off', layout, now)) {
      this.thought = { chosenId: 'nod-off', chosenLabel: '打瞌睡', candidates: [], urge: 'sleep' };
      return;
    }
    const scored = scoreBehaviors(resolveSpeciesBehaviors(this.species), ctx, this.memory);
    const chosen = pickScored(scored);

    if (!chosen) {
      this.nextDecisionAt = now + this.nextIdleDelay(now);
      return;
    }

    this.thought = describeDecision(chosen, scored, this.drives.mostUrgent()?.name ?? null);
    this.memory.lastAt.set(chosen.spec.id, now);
    chosen.spec.enter(ctx);
    this.slot.behaviorSpec = chosen.spec;
    this.nextDecisionAt = now + this.nextIdleDelay(now);
  }

  // ---------------------------------------------------------------------------
  // What it looks like
  // ---------------------------------------------------------------------------

  /** Everything a species' body language may want to know about this instant. */
  private bodyInput(now: number, stroked: 'back' | 'rump' | null): BodyLanguageInput {
    return {
      activity: this.slot.activity,
      tags: this.slot.tags,
      mode: this.physics.mode,
      mood: this.mood,
      irritation: this.interaction.irritation(now),
      groundSpeed: this.physics.groundSpeed,
      elapsedMs: now - this.slot.startedAt,
      dreaming: now < this.dreamUntil,
      focused: this.senses.focused,
      hour: this.hourNow,
      stroked,
      state: this.activityState,
    };
  }

  /** Final per-frame look: pose (with distance-driven gait), breathing, shake, tail and back. */
  resolveVisual(now: number): PetVisual {
    const base = this.resolvePose(now);
    const act = this.slot.activity;
    const tags = this.slot.tags;
    const grounded = this.physics.mode === 'ground';
    let pose = base.pose;
    let breath = base.breath ?? 0;

    // Paws land where the body actually is: the gait follows distance travelled, not the clock.
    // Past the species' gallop speed the sprint cycle replaces the walk cycle.
    const speed = this.physics.groundSpeed;
    const gallopSpeed = this.species.personality.gallopSpeed;
    let striding = false;
    let galloping = false;
    if (grounded && this.traits.stridePoses.has(pose)) {
      striding = speed > 2;
      galloping = striding && gallopSpeed !== undefined && speed >= gallopSpeed;
      const cycle = galloping ? this.traits.runCycle : this.traits.walkCycle;
      pose = striding ? cycle[Math.floor(this.physics.stridePhase * cycle.length) % cycle.length] : 'stand';
    }

    // Catching its breath after a sprint
    if (grounded && this.exertion > 0.05 && tags.has('at-ease')) {
      breath += Math.sin(this.pantPhase) * 0.024 * this.exertion;
    }

    // A hand on the body (ignored while it is in no mood for it)
    const touchColumn = this.interaction.touchColumn(now);
    const touched =
      grounded &&
      touchColumn !== null &&
      this.mood.annoyed < 0.4 &&
      act !== 'angry' &&
      act !== 'sulk' &&
      act !== 'startle';
    const stroked = !touched
      ? null
      : touchColumn >= this.metrics.rumpColumn && !tags.has('deep-rest')
        ? 'rump'
        : 'back';
    const input = this.bodyInput(now, stroked);

    const tail: TailIntent = { ...expressTail(this.species, input), ...base.tail };

    // The back rises to meet a stroking hand, breathes, and flexes with the gait
    const spine: SpineIntent = {
      ...NEUTRAL_SPINE,
      phase: this.physics.stridePhase,
      touchX: touched ? touchColumn : null,
    };
    if (!grounded) {
      spine.breathAmp = 0;
    } else if (striding) {
      spine.breathAmp = 0;
      spine.gallop = galloping ? 1 : 0;
      spine.gait = galloping ? 0 : clamp(speed / 40, 0.55, 1);
    } else if (tags.has('deep-rest')) {
      // Slow, deep sleeping breaths
      spine.breathHz = 0.26;
      spine.breathAmp = 1;
    } else if (tags.has('at-ease')) {
      // Out of breath after a sprint -> quick, heavy breathing that settles down
      spine.breathHz = 0.36 + this.exertion * 1.3;
      spine.breathAmp = 0.8 + this.exertion * 0.4;
    } else {
      spine.breathHz = 0.42;
      spine.breathAmp = 0.6;
    }
    Object.assign(spine, expressSpine(this.species, input), base.spine);

    return {
      pose,
      breath,
      shakeX: base.shakeX ?? 0,
      tail,
      spine,
      ears: this.senses.earFlick(now),
      lid: base.lid ?? 0,
    };
  }

  /** Posture of the pose it is showing right now: 0 lying, 1 seated, 2 standing. */
  currentPosture(now: number): 0 | 1 | 2 {
    return postureLevel(this.resolvePose(now).pose, this.species.poses);
  }

  /** True when this species draws live eyes on `pose` (so blinks are eyelids, not a pose swap). */
  private hasLiveEyes(pose: PetPose): boolean {
    return !!this.species.eyeAnchors?.[pose]?.length;
  }

  /**
   * The pose for this instant. Body states the physics imposes come first, then whoever owns the
   * activity gets to describe it: the running behavior, the species, and finally the core's own
   * table of built-in looks.
   */
  private resolvePose(now: number): ActivityVisual {
    if (this.physics.mode === 'held') {
      // One-way scruff transition (never 2-frame ping-pong): brief initial surprise -> calm limp hang
      const heldFor = Math.max(0, now - this.interaction.heldStartedAt);
      return { pose: heldFor < 380 ? 'held1' : 'held2', breath: Math.sin(now / 620) * 0.022, shakeX: 0 };
    }
    if (this.physics.mode === 'arc') {
      const t = this.physics.arcProgress;
      const pose: PetPose =
        t < 0.34 ? 'jump' : t < 0.86 ? (this.physics.isPouncing ? 'pounce' : 'jump') : 'land';
      return { pose, breath: 0, shakeX: 0 };
    }
    if (this.physics.mode === 'air') {
      return { pose: this.physics.vy > 180 ? 'land' : 'jump', breath: 0, shakeX: 0 };
    }
    if (this.coyoteFallAt !== null) {
      return { pose: 'alert', breath: 0, shakeX: Math.sin(now / 18) * 1.8 };
    }

    const act = this.slot.activity;
    const elapsedMs = now - this.slot.startedAt;
    const owned = this.slot.behaviorSpec?.resolveVisual ?? this.traits.visualOf(act);
    if (owned && this.lastLayout) {
      const custom = owned(this.buildContext(0.016, now, this.lastLayout), elapsedMs, this.slot.until - this.slot.startedAt);
      if (custom) return custom;
    }

    return resolveCoreVisual(act, {
      now,
      elapsedMs,
      speed: this.speed,
      breath: Math.sin(now / 680) * 0.018,
      state: this.activityState,
      blinkFrame: pose => this.senses.blinking(now) && !this.hasLiveEyes(pose),
      hasLiveEyes: pose => this.hasLiveEyes(pose),
      purrPosture: this.interaction.purrPosture,
      stridePose: this.traits.walkCycle[0],
      teaseSwat: now < this.propAI.teaseSwatUntil,
      bipedal: this.propAI.approach === 'bipedal',
    });
  }
}
