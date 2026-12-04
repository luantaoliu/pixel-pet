import type {
  ActivityTag,
  ActivityTransitionOptions,
  BehaviorContext,
  DriveName,
  PetActivity,
  PetBodyMetrics,
  PetEmoteKey,
  PetMoodState,
  PetSpeciesDefinition,
  PlatformSurface,
  SoundEffectName,
  WorldLayout,
} from '../types';
import type { BondEconomy } from './bond';
import type { DriveSystem } from './drives';
import type { ParticleSystem } from './particle-system';
import type { PetPhysics } from './physics';
import type { PetSenses } from './senses';
import { clamp, pickRandom } from './spring';

/** What the hands-on layer needs from the brain it belongs to. */
export interface InteractionHost {
  readonly species: PetSpeciesDefinition;
  readonly mood: PetMoodState;
  readonly drives: DriveSystem;
  readonly senses: PetSenses;
  readonly bondEconomy: BondEconomy;
  readonly metrics: PetBodyMetrics;
  readonly activity: PetActivity;
  readonly tags: ReadonlySet<ActivityTag>;
  readonly pounceCursor: boolean;
  /** Committed to what it is doing right now. */
  readonly slotLocked: boolean;
  /** Winding up for a jump. */
  readonly hasPendingJump: boolean;
  /** A toy has its attention. */
  readonly busyWithProp: boolean;
  /** Its footing just vanished and it has not started falling yet. */
  readonly teetering: boolean;
  readonly layout: WorldLayout | null;

  isOnCooldown(key: string, now: number): boolean;
  setCooldown(key: string, durationMs: number, now: number): void;
  canTransition(next: PetActivity, priority: number, now: number): boolean;
  enter(activity: PetActivity, durationMs: number, now: number, opts?: ActivityTransitionOptions): boolean;
  buildContext(dt: number, now: number, layout: WorldLayout): BehaviorContext;
  scheduleJump(surface: PlatformSurface, targetX: number, now: number, pounce: boolean): void;
  playSound(name: SoundEffectName, intensity?: number): void;
  /** One of the species' lines for `key`, `drop` pixels lower than the usual bubble height. */
  emitSpeciesEmote(key: PetEmoteKey, color: string, drop?: number): void;
  say(text: string, color: string, drop?: number): void;
  bond(base: number, need?: DriveName, needLevel?: number): void;
  adjustAffection(delta: number): void;
  /** Eye-level point of the head on the stage. */
  headPoint(): { x: number; y: number };
  /** Posture of the pose it is showing right now: 0 lying, 1 seated, 2 standing. */
  currentPosture(now: number): 0 | 1 | 2;
  /** Pops out of the box it is hiding in, if it is in one. Returns whether it was. */
  tapShelter(now: number): boolean;
  /** Drops every plan in flight (it has just been picked up). */
  abandonPlans(): void;
  /** The pounce being wound up is aimed at the cursor. */
  beginCursorPounce(): void;
}

/**
 * The hands-on layer: everything the user does to the pet with the pointer — moving the cursor
 * around it, stroking, tapping, picking it up and letting go — and the pet's immediate reactions.
 *
 * Reactions are species-neutral policy (a tap is a boing, too many are a tantrum, slow strokes
 * are bliss); what they look and sound like, and the exceptions, come from the species through
 * its emotes, voice, body language and `behaviors.hooks`.
 */
export class PetInteraction {
  /** Last known cursor position on the stage. */
  readonly pointer: { x: number | null; y: number | null; lastMoveAt: number };
  /** When the user last did anything with the pointer near this pet. */
  lastUserAt: number;
  /** Posture kept while purring so a petted loaf does not spring to its feet. */
  purrPosture: 'stand' | 'sit' | 'loaf' = 'stand';
  heldStartedAt = 0;

  private recentTaps: number[] = [];
  private strokeTimestamps: number[] = [];
  private lastStrokePos: { x: number; t: number } | null = null;
  /** Where on the body (logical sprite column) a hand last stroked, and when. */
  private touchX: number | null = null;
  private touchAt = -Infinity;
  private heldSpeed = 0;
  private lastDragMoveAt = 0;
  private cursorWiggleSamples: Array<{ x: number; y: number; t: number }> = [];

  constructor(
    private readonly host: InteractionHost,
    private readonly physics: PetPhysics,
    private readonly particles: ParticleSystem,
    now: number
  ) {
    this.lastUserAt = now;
    this.pointer = { x: null, y: null, lastMoveAt: now - 5000 };
  }

  // ---------------------------------------------------------------------------
  // Read-outs
  // ---------------------------------------------------------------------------

  /**
   * 0..1: how close the user is to tapping the pet into a rage (drives the warning body language).
   * One friendly tap is fine; from the second quick tap on, it starts saying "enough".
   */
  irritation(now: number): number {
    let recent = 0;
    for (const t of this.recentTaps) {
      if (now - t < 2300) recent++;
    }
    return clamp((recent - 1) / Math.max(1, this.host.species.personality.annoyanceThreshold - 2), 0, 1);
  }

  /** Logical sprite column a hand is stroking right now, or null. */
  touchColumn(now: number): number | null {
    return this.touchX !== null && now - this.touchAt < 300 ? this.touchX : null;
  }

  // ---------------------------------------------------------------------------
  // Cursor nearby
  // ---------------------------------------------------------------------------

  track(clientX: number, clientY: number, now: number): void {
    const pointer = this.pointer;
    const travelled =
      pointer.x == null || pointer.y == null ? null : Math.hypot(clientX - pointer.x, clientY - pointer.y);
    const moved = travelled === null || travelled > 4;
    if (!moved) return;
    pointer.x = clientX;
    pointer.y = clientY;
    pointer.lastMoveAt = now;
    this.lastUserAt = now;
    if (travelled !== null) this.noteCursorMotion(clientX, clientY, travelled);
    this.maybeCursorPounce(clientX, clientY, now);
  }

  /** Movement near the pet is interesting; the more of it (and the closer), the harder it is to ignore. */
  private noteCursorMotion(clientX: number, clientY: number, travelled: number): void {
    const head = this.host.headPoint();
    const dist = Math.hypot(clientX - head.x, clientY - head.y);
    if (dist > 360) return;
    const proximity = 1 - dist / 420;
    this.host.senses.noticeMotion(clamp(travelled / 220, 0, 0.3) * proximity);
    if (!this.host.tags.has('asleep')) {
      this.host.drives.excite(clamp(travelled / 2600, 0, 0.03) * proximity);
    }
  }

  /** A cursor wiggled like a feather wand within pouncing range is asking for it. */
  private maybeCursorPounce(clientX: number, clientY: number, now: number): void {
    const { host, physics } = this;
    const layout = host.layout;
    if (!host.pounceCursor || !layout) return;
    const act = host.activity;
    if (
      physics.mode !== 'ground' ||
      host.slotLocked ||
      host.hasPendingJump ||
      host.busyWithProp ||
      act === 'sleep' ||
      act === 'angry' ||
      act === 'sulk' ||
      act === 'belly-trap' ||
      host.isOnCooldown('pounce-cursor', now)
    ) {
      return;
    }

    const dx = clientX - physics.x;
    const dy = clientY - physics.y;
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

    const currentSurface = layout.allSurfaces.find(s => s.id === physics.groundedSurfaceId) ?? layout.floor;
    const cappedX = physics.x + Math.sign(dx) * Math.min(Math.abs(dx), 145);
    const targetX = clamp(cappedX, currentSurface.left, currentSurface.right);
    if (Math.abs(targetX - physics.x) < 36) return;

    this.cursorWiggleSamples = [];
    if (act === 'curl-ball' && Math.random() >= 0.3) {
      // Curled up tight: usually not worth getting up for
      host.setCooldown('pounce-cursor', 5000, now);
      physics.squash.impulse(0.35);
      return;
    }
    host.setCooldown('pounce-cursor', 9500, now);
    host.drives.excite(0.45);
    host.beginCursorPounce();
    host.emitSpeciesEmote('stare', '#c4633e', 12);
    host.playSound('boing', 0.65);
    host.scheduleJump(currentSurface, targetX, now, true);
  }

  // ---------------------------------------------------------------------------
  // Hovering and stroking
  // ---------------------------------------------------------------------------

  /** A hand is moving over the body at logical sprite column `logicalX` (null = it left). */
  stroke(logicalX: number | null, now: number): void {
    this.touchX = logicalX;
    if (logicalX !== null) this.touchAt = now;
  }

  hoverEnter(now: number): void {
    const { host, physics } = this;
    if (physics.mode !== 'ground' || host.teetering) return;
    const act = host.activity;
    if (act === 'sleep' || act === 'curl-ball' || act === 'angry' || act === 'sulk') return;
    if (host.isOnCooldown('hover', now)) return;

    host.setCooldown('hover', 2200, now);
    // A hand arriving after a quiet spell gets a little hello (once it likes you)
    if (now - this.lastUserAt > 40_000 && host.mood.affection > 0.4 && !host.isOnCooldown('hello', now)) {
      host.setCooldown('hello', 60_000, now);
      host.playSound('greet', 0.8);
    }
    const aloof = host.species.temperament.aloofness;
    physics.squash.impulse(aloof > 0.65 ? 0.65 : 1.25);
    if (act === 'rest' && Math.random() > aloof * 0.55) {
      host.enter('idle-stand', 1800, now, { priority: 1 });
    }
  }

  hoverMove(clientX: number, now: number, layout?: WorldLayout): void {
    const { host, physics } = this;
    if (physics.mode !== 'ground' || host.teetering) return;
    if (host.activity === 'angry' || host.activity === 'swat-prop') return;

    if (this.lastStrokePos) {
      const dtMs = Math.max(1, now - this.lastStrokePos.t);
      const speed = Math.abs(clientX - this.lastStrokePos.x) / dtMs;
      if (speed > 0.04 && speed < 0.95) this.strokeTimestamps.push(now);
    }
    this.lastStrokePos = { x: clientX, t: now };
    this.strokeTimestamps = this.strokeTimestamps.filter(t => now - t < 950);

    if (this.strokeTimestamps.length < 13 || host.isOnCooldown('purr', now)) return;
    this.strokeTimestamps = [];
    host.setCooldown('purr', 2200, now);

    // Petting a sulking pet is how you make up
    if (host.activity === 'sulk') {
      host.mood.annoyed = 0;
      host.bond(0.08, 'social');
      host.enter('purr', 1800, now, { priority: 3, force: true });
      physics.squash.target = 0.9;
      host.playSound('purr');
      host.emitSpeciesEmote('forgive', '#e07569');
      return;
    }

    const activeLayout = layout ?? host.layout;
    const onPet = host.species.behaviors?.hooks?.onPet;
    if (activeLayout && onPet) {
      if (onPet(host.buildContext(0.016, now, activeLayout))) {
        host.playSound('purr');
        return;
      }
    }

    // Enough is enough: keep petting a pet that has had its fill and the mood turns
    if (host.mood.social < 0.06 && host.bondEconomy.heatLevel('social', now) > 0.55) {
      host.mood.annoyed = Math.min(1, host.mood.annoyed + 0.32);
      physics.squash.impulse(0.8);
      if (host.mood.annoyed >= 0.85) {
        const paw = host.metrics.paw;
        this.particles.emitSlash(physics.x + physics.facing * (paw.x - 10), physics.y - paw.y, physics.facing);
        host.playSound('swat', 0.8);
        host.emitSpeciesEmote('sulk', '#6b7a72');
        host.adjustAffection(-0.01);
        host.enter('sulk', 2800, now, { priority: 2, force: true });
      } else {
        host.emitSpeciesEmote('enough', '#6b7a72', 6);
      }
      return;
    }

    // Bliss: stay in whatever posture it was being petted in
    const posture = host.currentPosture(now);
    if (host.enter('purr', 1900, now, { locked: false, priority: 2 })) {
      this.purrPosture = posture === 0 ? 'loaf' : posture === 1 ? 'sit' : 'stand';
      physics.squash.target = 0.9;
      physics.squash.impulse(-0.9);
      host.bond(0.11, 'social');
      host.drives.relieve('social', 0.35);
      host.mood.annoyed = Math.max(0, host.mood.annoyed - 0.4);
      host.playSound('purr');
      host.emitSpeciesEmote('purr', '#e07569');
    }
  }

  hoverLeave(): void {
    this.lastStrokePos = null;
    this.strokeTimestamps = [];
  }

  // ---------------------------------------------------------------------------
  // Tapping
  // ---------------------------------------------------------------------------

  tap(now: number, layout?: WorldLayout): void {
    const { host, physics } = this;
    this.lastUserAt = now;
    if (physics.mode !== 'ground' || host.teetering) return;
    host.drives.excite(0.14);
    if (host.tapShelter(now)) return;

    if (host.activity === 'sleep' || host.activity === 'nod-off') {
      this.startleAwake(now, 650, 0.84, 3.2, -190);
      return;
    }

    this.recentTaps = this.recentTaps.filter(t => now - t < 2300);
    this.recentTaps.push(now);
    const threshold = host.species.personality.annoyanceThreshold;
    // Two taps short of losing it: an audible warning to go with the body language
    if (this.recentTaps.length === threshold - 2 && !host.isOnCooldown('growl', now)) {
      host.setCooldown('growl', 4000, now);
      host.playSound('warn', 0.8);
    }

    if (this.recentTaps.length >= threshold) {
      this.recentTaps = [];
      host.mood.annoyed = 1;
      if (host.enter('angry', 1800, now, { locked: true, priority: 4, force: true })) {
        physics.squash.value = 1.18;
        physics.squash.impulse(-2.2);
        physics.hop.impulse(-140);
        host.playSound('angry');
        host.emitSpeciesEmote('angry', '#b4492f');
        host.adjustAffection(-0.015);
      }
      return;
    }

    if (host.activity === 'sulk') {
      if (!host.isOnCooldown('sulkTap', now)) {
        host.setCooldown('sulkTap', 900, now);
        physics.squash.impulse(0.7);
        host.emitSpeciesEmote('sulk', '#6b7a72');
      }
      return;
    }

    if (host.activity === 'curl-ball') {
      if (Math.random() < 0.55) {
        this.startleAwake(now, 620, 0.86, 2.8, -170);
      } else {
        physics.squash.impulse(0.45);
        host.emitSpeciesEmote('dozing', '#7b8c82', 12);
      }
      return;
    }

    const activeLayout = layout ?? host.layout;
    const onTap = host.species.behaviors?.hooks?.onTap;
    if (activeLayout && onTap) {
      const ctx = host.buildContext(0.016, now, activeLayout);
      ctx.state.__activity = host.activity;
      if (onTap(ctx, this.recentTaps.length)) return;
    }

    if (host.isOnCooldown('tap', now) || !host.canTransition('boing', 2, now)) {
      physics.squash.impulse(0.85);
      return;
    }

    host.setCooldown('tap', 320, now);
    host.enter('boing', 520, now, { locked: true, priority: 2 });
    physics.squash.value = 0.78;
    physics.squash.impulse(4.4);
    physics.hop.impulse(-235);
    host.playSound('boing');
    host.bond(0.04, 'social');
    host.drives.relieve('social', 0.08);
    const greeting = host.mood.affection > 0.7 ? '♥♥' : pickRandom(host.species.personality.emotes.greet);
    host.say(greeting, '#e07569', -2);
  }

  private startleAwake(now: number, durationMs: number, squash: number, kick: number, hop: number): void {
    const { host, physics } = this;
    host.enter('startle', durationMs, now, { locked: true, priority: 3, force: true });
    physics.squash.value = squash;
    physics.squash.impulse(kick);
    physics.hop.impulse(hop);
    host.playSound('startle');
    host.emitSpeciesEmote('startle', '#c4633e');
  }

  /** The user did something to this pet that is not a pointer event on it (e.g. poked its box). */
  touchUser(now: number): void {
    this.lastUserAt = now;
  }

  // ---------------------------------------------------------------------------
  // Picking it up
  // ---------------------------------------------------------------------------

  dragStart(now: number): void {
    const { host, physics } = this;
    this.lastUserAt = now;
    this.heldStartedAt = now;
    this.heldSpeed = 0;
    this.lastDragMoveAt = now;
    host.abandonPlans();
    host.drives.excite(0.5);
    host.drives.raise('grooming', 0.1);
    physics.mode = 'held';
    physics.groundedSurfaceId = null;
    physics.vx = 0;
    physics.vy = 0;
    host.enter('held', Infinity, now, { locked: true, priority: 5, force: true });
    physics.squash.impulse(3.2);
    // Scruff-held bodies droop into a long stretchy noodle (lazier pets more so)
    physics.squash.target = 1.18 + host.species.temperament.laziness * 0.14;
    host.playSound('startle', 0.8);
    host.emitSpeciesEmote('startle', '#c4633e');
  }

  dragMove(vxPxPerSec: number, vyPxPerSec = 0): void {
    const { host, physics } = this;
    this.lastDragMoveAt = performance.now();
    this.heldSpeed = Math.hypot(vxPxPerSec, vyPxPerSec);
    // Pivot is at scruff (top): dragging right swings lower body left (+deg pendulum lag)
    physics.tilt.target = clamp(vxPxPerSec * 0.046, -36, 36);
    // Upward yank stretches longer; downward drop momentarily compresses (weightless liquid feel)
    const baseStretch = 1.18 + host.species.temperament.laziness * 0.16;
    const verticalDelta = clamp(-vyPxPerSec * 0.00028, -0.24, 0.22);
    physics.squash.target = clamp(baseStretch + verticalDelta, 0.9, 1.44);
    if (Math.abs(vxPxPerSec) > 120) physics.facing = vxPxPerSec > 0 ? 1 : -1;
  }

  dragEnd(vxPxPerSec: number, vyPxPerSec: number, now: number): void {
    const { host, physics } = this;
    this.heldSpeed = 0;
    physics.squash.target = 1;
    physics.tilt.target = 0;
    physics.launchFreefall(clamp(vxPxPerSec, -950, 950), clamp(vyPxPerSec, -850, 850));
    host.enter('fall', Infinity, now, { locked: false, priority: 4, force: true });
  }

  /** Dangling while held: gently elongates over time and the pendulum relaxes when the hand pauses. */
  stepHeld(now: number): void {
    const { host, physics } = this;
    const heldFor = Math.max(0, now - this.heldStartedAt);
    const droopFactor = clamp(heldFor / 900, 0, 1);
    if (now - this.lastDragMoveAt > 70) {
      this.heldSpeed *= 0.85;
      const liquidStretch = 1.16 + host.species.temperament.laziness * 0.16 + droopFactor * 0.1;
      physics.squash.target = clamp(liquidStretch, 1.12, 1.38);
      physics.tilt.target = Math.sin(now / 420) * 3.5;
    }
  }
}
