import type {
  ActivityTransitionOptions,
  BehaviorContext,
  DriveName,
  PetActivity,
  PetBodyMetrics,
  PetEmoteKey,
  PetMoodState,
  PetSpeciesDefinition,
  PlatformSurface,
  PropApproachStyle,
  SoundEffectName,
  WorldLayout,
} from '../types';
import type { ParticleSystem } from './particle-system';
import type { PetPhysics } from './physics';
import type { ActiveProp, PropManager } from './prop-manager';
import { clamp, pickRandom } from './spring';

export interface PropAIHost {
  readonly species: PetSpeciesDefinition;
  readonly mood: PetMoodState;
  readonly speed: number;
  readonly activity: PetActivity;
  readonly slotStartedAt: number;
  readonly slotUntil: number;
  /** Body proportions of the species (reach, head height, bubble height). */
  readonly metrics: PetBodyMetrics;
  /** Homeostatic needs: eating relieves hunger, a good hunt relieves boredom, etc. */
  readonly drives: {
    relieve: (name: DriveName, amount: number) => void;
    raise: (name: DriveName, amount: number) => void;
    excite: (amount: number) => void;
  };
  isOnCooldown: (key: string, now: number) => boolean;
  setCooldown: (key: string, durationMs: number, now: number) => void;
  enter: (activity: PetActivity, durationMs: number, now: number, opts?: ActivityTransitionOptions) => boolean;
  scheduleJump: (surface: PlatformSurface, targetX: number, now: number, pounce: boolean) => void;
  buildContext: (dt: number, now: number, layout: WorldLayout) => BehaviorContext;
  emitSpeciesEmote: (key: PetEmoteKey, color: string) => void;
  /** Rewards the bond in proportion to how much a need (level 0..1) was actually met. */
  bond: (base: number, need?: DriveName, needLevel?: number) => void;
  playSound: (name: SoundEffectName, intensity?: number) => void;
}

/**
 * Dedicated prop-interaction subsystem extracted from PetBrain.
 * Handles head-bonk checks, diverse prop approaches (walk/sprint/pounce/bipedal),
 * drag-teasing swipes, playful bats, final KO paw-swat off-screen, and bite-by-bite eating.
 */
export class PropAI {
  activePropUid: number | null = null;
  shelterPropUid: number | null = null;
  approach: PropApproachStyle = 'walk';
  teaseSwatUntil = 0;

  private pounceDone = false;
  private attackExecuted = false;
  private nextEatBiteAt = 0;
  private pushDir: -1 | 1 = 1;
  /** How bored the pet was when it took up the current prop (decides how much a good game is worth). */
  private playNeed = 0.4;
  /** Toys and treats that simply fell from the sky bond far less than ones the user gave or waved. */
  private static giftFactor(prop: ActiveProp | undefined): number {
    return prop?.fromUser ? 1 : 0.25;
  }
  private curlIgnoredPropUids = new Set<number>();
  private curlDragIgnoreUntil = 0;

  constructor(
    private readonly physics: PetPhysics,
    private readonly props: PropManager,
    private readonly particles: ParticleSystem
  ) {}

  resetAttack(): void {
    this.attackExecuted = false;
  }

  /** Pops the pet out of a cardboard box when the user clicks the box! */
  popOutOfShelter(host: PropAIHost, propUid: number, now: number): boolean {
    if (this.shelterPropUid !== propUid || host.activity !== 'box-hide') return false;
    const prop = this.props.props.find(p => p.uid === propUid);
    this.shelterPropUid = null;
    this.activePropUid = null;
    if (prop) {
      this.particles.emitCrumbs(prop.x, prop.y - 14, prop.def.accentColor);
      this.props.consume(prop);
    }
    this.physics.hop.impulse(-250);
    this.physics.squash.impulse(2.4);
    host.playSound('boing', 1.0);
    // Popped out by the user's own poke: always a shared game
    host.bond(0.08, 'boredom', this.playNeed);
    this.particles.emitEmote(this.physics.x, this.physics.y - (host.metrics.emoteY + 2), '吓你!', '#e8645a');
    host.enter('boing', 620, now, { locked: true, priority: 3, force: true });
    return true;
  }

  cancel(): void {
    this.activePropUid = null;
    this.shelterPropUid = null;
    this.attackExecuted = false;
  }

  /** Checks if a falling prop bonked the pet directly on the head; returns true if handled. */
  checkHeadBonk(host: PropAIHost, now: number, layout: WorldLayout): boolean {
    const bonkedProp = this.props.findHeadBonk(this.physics.x, this.physics.y, host.metrics.head.y + 6, host.metrics.reach - 2);
    if (!bonkedProp || host.isOnCooldown('bonk', now)) return false;

    host.setCooldown('bonk', 1400, now);
    this.physics.squash.value = 0.68;
    this.physics.squash.impulse(-2.5);
    host.playSound('swat', 1.15);
    host.emitSpeciesEmote('bonk', '#b4492f');

    const awayDir: -1 | 1 = bonkedProp.x >= this.physics.x ? 1 : -1;
    this.physics.facing = awayDir;
    this.props.swatOffScreen(bonkedProp, awayDir, layout.viewportWidth);
    this.particles.emitSlash(bonkedProp.x, bonkedProp.y - 12, awayDir);
    host.enter('bonk', 600, now, { locked: true, priority: 4, force: true });
    return true;
  }

  // Goal arbitration follows Yuka's Think.arbitrate: compare each available target
  // with leaving it alone. A small bias for the current target prevents flip-flopping.
  bestPropScore = 0;
  leaveScore = 0;

  private selectTarget(
    host: PropAIHost,
    now: number,
    suppressedPropUids?: ReadonlySet<number>
  ): ActiveProp | null {
    this.leaveScore = 0.12 + 0.65 * (1 - host.mood.energy) ** 2;
    this.bestPropScore = 0;
    let best: ActiveProp | null = null;
    for (const prop of this.props.props) {
      if (prop.unreachable || prop.phase === 'consumed' || prop.phase === 'swatted') continue;
      if (suppressedPropUids && prop.phase !== 'dragged' && suppressedPropUids.has(prop.uid)) continue;
      if (host.activity === 'curl-ball' && prop.phase !== 'dragged' && this.curlIgnoredPropUids.has(prop.uid)) {
        continue;
      }
      if (prop.phase === 'carried') {
        this.bestPropScore = 1;
        return prop;
      }
      const treat = prop.def.kind === 'treat';
      const shelter = prop.def.kind === 'shelter';
      const edgePush = prop.def.kind === 'edge-push';
      if (host.activity === 'sulk' && !treat) continue;
      if (prop.pushedOffEdge) continue;
      const dx = prop.x - this.physics.x;
      const dy = prop.y - (this.physics.y - (host.metrics.head.y - 4));
      const proximity = 1 / (1 + Math.hypot(dx, dy) / 650);
      // A hungry pet wants the treat more; a bored one can't resist a toy (a played-out one can)
      let score = treat
        ? 0.8 + 0.35 * host.mood.hunger
        : shelter
          ? 0.92
          : edgePush
            ? 0.86
            : host.mood.energy *
              (0.65 + 0.35 * host.species.temperament.playfulness) *
              (0.82 + 0.5 * host.mood.boredom);
      if (prop.phase === 'dragged') {
        const age = now - (prop.dragMotion?.at ?? prop.createdAt);
        score *= 1.6 * clamp(1 - age / 3200, 0, 1);
      }
      score *= proximity;
      if (this.activePropUid === prop.uid) score *= 1.2;
      if (score > this.bestPropScore) {
        this.bestPropScore = score;
        best = prop;
      }
    }
    return this.bestPropScore > this.leaveScore ? best : null;
  }

  /** Runs prop pursuit / interaction when an active prop exists. Returns true when prop AI owns this frame. */
  step(
    host: PropAIHost,
    dt: number,
    now: number,
    layout: WorldLayout,
    suppressedPropUids?: ReadonlySet<number>
  ): boolean {
    const act = host.activity;
    if (act !== 'curl-ball' && this.curlIgnoredPropUids.size > 0) {
      this.curlIgnoredPropUids.clear();
    }
    const targetProp = this.selectTarget(host, now, suppressedPropUids);

    if (
      !targetProp ||
      act === 'sleep' || act === 'nod-off' ||
      act === 'angry' ||
      act === 'held' ||
      act === 'startle' ||
      act === 'bonk' ||
      (act === 'sulk' && targetProp.def.kind !== 'treat')
    ) {
      if (this.activePropUid !== null) {
        this.activePropUid = null;
        this.shelterPropUid = null;
        if (
          act === 'chase-prop' ||
          act === 'crouch-prop' ||
          act === 'idle-stand' ||
          act === 'bat-prop' ||
          act === 'swat-prop' ||
          act === 'push-prop' ||
          act === 'box-hide'
        ) {
          host.enter('sit', 2000, now, {
            priority: 1,
            force: true,
          });
          return true;
        }
      }
      return false;
    }

    // Deeply curled fur-ball nap: props do NOT always disturb the cat!
    if (act === 'curl-ball') {
      if (targetProp.phase === 'dragged') {
        if (now < this.curlDragIgnoreUntil) return false;
        if (Math.random() >= 0.55) {
          this.curlDragIgnoreUntil = now + 3600;
          this.physics.squash.impulse(0.35);
          this.particles.emitEmote(this.physics.x, this.physics.y - (host.metrics.emoteY - 12), '呼…', '#7b8c82');
          return false;
        }
      } else {
        const wakeChance = targetProp.def.kind === 'treat' ? 0.65 : 0.35;
        if (Math.random() >= wakeChance) {
          this.curlIgnoredPropUids.add(targetProp.uid);
          this.physics.squash.impulse(0.3);
          this.particles.emitEmote(this.physics.x, this.physics.y - (host.metrics.emoteY - 12), '呼…', '#7b8c82');
          return false;
        }
      }
      this.curlIgnoredPropUids.clear();
    }

    if (act === 'sulk' && targetProp.def.kind === 'treat') {
      host.emitSpeciesEmote('forgive', '#e07569');
    }

    this.stepTarget(host, targetProp, dt, now, layout);
    return true;
  }

  private pickApproach(host: PropAIHost, prop: ActiveProp): PropApproachStyle {
    const allowed = host.species.behaviors?.propApproaches ?? ['walk', 'sprint', 'pounce'];
    if (prop.def.kind === 'treat' && allowed.includes('sprint') && Math.random() < 0.45) {
      return 'sprint';
    }
    if (host.species.temperament.chaos > 0.5 && allowed.includes('pounce') && Math.random() < 0.38) {
      return 'pounce';
    }
    return pickRandom(allowed);
  }

  private stepTarget(
    host: PropAIHost,
    prop: ActiveProp,
    dt: number,
    now: number,
    layout: WorldLayout
  ): void {
    const currentSurface =
      layout.allSurfaces.find(s => s.id === this.physics.groundedSurfaceId) ?? layout.floor;

    // Newly noticed prop
    if (this.activePropUid !== prop.uid) {
      this.activePropUid = prop.uid;
      this.playNeed = host.mood.boredom;
      this.approach = this.pickApproach(host, prop);
      this.pounceDone = false;
      this.physics.facing = prop.x >= this.physics.x ? 1 : -1;
      if (!host.isOnCooldown('noticeProp', now)) {
        host.setCooldown('noticeProp', 1500, now);
        this.physics.squash.impulse(1.8);
        host.drives.excite(0.35);
        this.particles.emitEmote(
          this.physics.x,
          this.physics.y - host.metrics.emoteY,
          prop.def.kind === 'treat' ? '♥!' : this.approach === 'bipedal' ? '冲!' : '!',
          prop.def.accentColor
        );
      }
      host.enter('chase-prop', Infinity, now, { priority: 2, force: true });
    }

    // User dragging/waving toy to tease pet
    if (prop.phase === 'dragged') {
      if (host.activity === 'box-hide' && this.shelterPropUid === prop.uid) {
        this.shelterPropUid = null;
        this.physics.hop.impulse(-170);
        host.enter('idle-stand', 700, now, { priority: 2, force: true });
        return;
      }
      const dx = prop.x - this.physics.x;
      if (Math.abs(dx) > 10) this.physics.facing = dx > 0 ? 1 : -1;
      const stillMs = now - (prop.dragMotion?.at ?? prop.createdAt);
      const height = Math.abs(prop.y - (this.physics.y - (host.metrics.head.y - 4)));
      const reachable = height < 110 && prop.x >= currentSurface.left - 36 && prop.x <= currentSurface.right + 36;
      let next: PetActivity = 'idle-stand';
      if (reachable && stillMs < 950) {
        next = Math.abs(dx) > host.metrics.reach ? 'chase-prop' : 'crouch-prop';
      }
      if (host.activity !== next) host.enter(next, Infinity, now, { priority: 2, force: true });
      if (next === 'chase-prop') {
        this.physics.walkStep(host.species.personality.chaseSpeed * host.speed, dt, currentSurface);
      } else if (next === 'crouch-prop') {
        this.physics.squash.target = 0.82;
        if (Math.hypot(dx, height) < 82 && now - host.slotStartedAt >= 240 / host.speed && !host.isOnCooldown('wandHop', now)) {
          host.setCooldown('wandHop', 1800 / host.speed, now);
          this.teaseSwatUntil = now + 280 / host.speed;
          host.mood.energy = Math.max(0.15, host.mood.energy - 0.065);
          this.physics.hop.impulse(-220);
          this.physics.squash.impulse(2.0);
          host.playSound('swat', 0.7);
          this.particles.emitSlash(prop.x, prop.y - prop.height * 0.5, this.physics.facing);
        }
      }
      return;
    }

    // Watch high falling prop
    if (prop.phase === 'falling' && prop.y < currentSurface.y - 140) {
      this.physics.facing = prop.x >= this.physics.x ? 1 : -1;
      host.enter('idle-stand', Infinity, now, { priority: 2, force: true });
      return;
    }

    // Crouch-wiggle before batting / swatting
    if (host.activity === 'crouch-prop' && Number.isFinite(host.slotUntil)) {
      this.physics.facing = prop.x >= this.physics.x ? 1 : -1;
      this.physics.squash.target = 0.8;
      if (now >= host.slotUntil) {
        const readyForSwat =
          host.species.personality.swatToysOffLedge &&
          prop.bats >= (prop.def.batsBeforeSwat ?? 2);
        host.enter(readyForSwat ? 'swat-prop' : 'bat-prop', readyForSwat ? 540 : 400, now, {
          locked: true,
          priority: 3,
          force: true,
        });
      }
      return;
    }

    // Playful bat
    if (host.activity === 'bat-prop') {
      if (!this.attackExecuted && now - host.slotStartedAt >= 120 / host.speed) {
        this.attackExecuted = true;
        const dir: -1 | 1 = prop.x >= this.physics.x ? 1 : -1;
        this.physics.facing = dir;
        this.physics.squash.impulse(2.0);
        host.playSound('swat', 0.8);
        this.props.bat(prop, dir);
        this.particles.emitSlash(prop.x, prop.y - 16, dir);
      }
      if (now >= host.slotUntil) {
        this.approach = this.pickApproach(host, prop);
        this.pounceDone = false;
        host.enter('chase-prop', Infinity, now, { priority: 2, force: true });
      }
      return;
    }

    // Final KO PAW SWAT -> sends toy spinning OFF-SCREEN!
    if (host.activity === 'swat-prop') {
      if (!this.attackExecuted && now - host.slotStartedAt >= 130 / host.speed) {
        this.attackExecuted = true;
        const swatDir: -1 | 1 = prop.x >= this.physics.x ? 1 : -1;
        this.physics.facing = swatDir;
        this.physics.squash.value = 1.2;
        this.physics.squash.impulse(-2.6);
        this.physics.hop.impulse(-125);
        host.playSound('swat', 1.2);
        this.props.swatOffScreen(prop, swatDir, layout.viewportWidth);
        this.particles.emitSlash(prop.x, prop.y - 18, swatDir);
        host.emitSpeciesEmote('swat', prop.def.accentColor);
        host.drives.relieve('boredom', 0.25);
        host.bond(0.06 * PropAI.giftFactor(prop), 'boredom', this.playNeed);
      }
      if (now >= host.slotUntil) {
        this.activePropUid = null;
        host.enter('sit', 2400, now, {
          priority: 1,
          force: true,
        });
      }
      return;
    }

    // Hiding inside cardboard box (shelter)
    if (host.activity === 'box-hide') {
      if (prop.def.kind !== 'shelter' || prop.phase !== 'grounded') {
        this.shelterPropUid = null;
        this.activePropUid = null;
        this.physics.hop.impulse(-170);
        host.enter('idle-stand', 700, now, { priority: 2, force: true });
        return;
      }
      this.physics.x = prop.x;
      this.physics.y = prop.y;
      if (now >= host.slotUntil) {
        this.shelterPropUid = null;
        this.activePropUid = null;
        this.particles.emitCrumbs(prop.x, prop.y - 14, prop.def.accentColor);
        this.props.consume(prop);
        this.physics.hop.impulse(-180);
        this.physics.squash.impulse(1.8);
        host.playSound('boing', 0.8);
        host.bond(0.08 * PropAI.giftFactor(prop), 'boredom', this.playNeed);
        this.particles.emitEmote(this.physics.x, this.physics.y - (host.metrics.emoteY - 2), '舒服~', '#e07569');
        host.enter('happy-spin', 680, now, { priority: 2, force: true });
      }
      return;
    }

    // Deliberate slow paw-pushing a cup toward the platform edge
    if (host.activity === 'push-prop') {
      this.physics.facing = this.pushDir;
      const windupMs = 560 / host.speed;
      if (!this.attackExecuted && now - host.slotStartedAt >= windupMs) {
        this.attackExecuted = true;
        this.physics.squash.impulse(1.5);
        host.playSound('swat', 0.65);
        this.props.nudge(prop, this.pushDir, 215);
        this.particles.emitSlash(prop.x, prop.y - 16, this.pushDir);

        // On flat viewport floor (no cliff to push off), tip & splash after 3 nudges
        if (currentSurface.isViewportFloor && prop.bats >= 3) {
          this.particles.emitCrumbs(prop.x, prop.y - 10, '#6ec4eb');
          this.particles.emitCrumbs(prop.x, prop.y - 10, '#fffdf8');
          this.particles.emitEmote(this.physics.x, this.physics.y - (host.metrics.emoteY - 2), '哗啦!', '#58a8d8');
          this.props.consume(prop);
          this.activePropUid = null;
          host.enter('sit', 2400, now, { priority: 1, force: true });
          return;
        }
      }
      if (prop.pushedOffEdge) {
        this.activePropUid = null;
        this.particles.emitEmote(this.physics.x, this.physics.y - (host.metrics.emoteY - 2), '不关我事', '#6b7a72');
        host.bond(0.04 * PropAI.giftFactor(prop), 'boredom', this.playNeed);
        host.enter('sit', 2600, now, { priority: 1, force: true });
        return;
      }
      if (now >= host.slotUntil) {
        host.enter('chase-prop', Infinity, now, { priority: 2, force: true });
      }
      return;
    }

    // Bite-by-bite eating for treats
    if (host.activity === 'eat-prop') {
      this.physics.facing = prop.x >= this.physics.x ? 1 : -1;
      if (now >= this.nextEatBiteAt) {
        this.nextEatBiteAt = now + 520 / host.speed;
        this.physics.squash.impulse(-1.4);
        host.playSound('crunch');
        this.particles.emitCrumbs(prop.x, prop.y - 6, prop.def.accentColor);
        const done = this.props.takeBite(prop);
        if (done) {
          this.activePropUid = null;
          host.bond(0.16 * PropAI.giftFactor(prop), 'hunger');
          host.mood.energy = clamp(host.mood.energy + 0.15, 0, 1);
          host.drives.relieve('hunger', 0.55);
          host.drives.raise('grooming', 0.3);
          host.emitSpeciesEmote('eat', '#e07569');
          host.enter('purr', 1800, now, { priority: 2, force: true });
        } else if (prop.bitesLeft === 2) {
          this.particles.emitEmote(this.physics.x, this.physics.y - (host.metrics.emoteY - 6), '嚼嚼', '#d69049');
        }
      }
      return;
    }

    // Cross-platform jump toward prop
    const propSurface = prop.surfaceId
      ? layout.allSurfaces.find(s => s.id === prop.surfaceId)
      : undefined;

    if (propSurface && propSurface.id !== currentSurface.id) {
      // A roof is directly reachable. Never chase a point inside its wall.
      const launchX = layout.fences?.some(f => f.roof === propSurface)
        ? this.physics.x : clamp(prop.x, currentSurface.left, currentSurface.right);
      const dxLaunch = launchX - this.physics.x;
      if (Math.abs(dxLaunch) > 22) {
        this.physics.facing = dxLaunch > 0 ? 1 : -1;
        host.enter('chase-prop', Infinity, now, { priority: 2, force: true });
        this.physics.walkStep(host.species.personality.chaseSpeed * host.speed, dt, currentSurface);
      } else {
        const landX = clamp(
          prop.x - (prop.x > this.physics.x ? 34 : -34),
          propSurface.left,
          propSurface.right
        );
        host.scheduleJump(propSurface, landX, now, this.approach === 'pounce');
      }
      return;
    }

    // Same-surface pursuit: walk, sprint, bipedal dash, or short athletic pounce!
    const dx = prop.x - this.physics.x;
    const absDx = Math.abs(dx);
    // How close it has to get depends on how far the species can reach
    const reach = host.metrics.reach;
    const strikeDist = prop.def.kind === 'shelter' ? reach - 8 : prop.def.kind === 'treat' ? reach : reach + 8;

    if (
      prop.def.kind === 'toy' &&
      this.approach === 'pounce' &&
      !this.pounceDone &&
      absDx > reach + 32 &&
      absDx < reach + 112
    ) {
      this.pounceDone = true;
      const landX = clamp(prop.x - Math.sign(dx) * (reach - 4), currentSurface.left, currentSurface.right);
      this.particles.emitEmote(this.physics.x, this.physics.y - (host.metrics.emoteY - 2), '扑!', prop.def.accentColor);
      host.scheduleJump(currentSurface, landX, now, true);
      return;
    }

    // For edge-push (cup), position on the inner side of the cup so we push it TOWARD the nearest edge!
    if (prop.def.kind === 'edge-push') {
      const distLeft = prop.x - currentSurface.left;
      const distRight = currentSurface.right - prop.x;
      const pushDir: -1 | 1 = currentSurface.isViewportFloor
        ? (dx >= 0 ? 1 : -1)
        : distLeft < distRight
          ? -1
          : 1;
      const desiredX = clamp(prop.x - pushDir * 36, currentSurface.left, currentSurface.right);
      const pushDx = desiredX - this.physics.x;
      if (Math.abs(pushDx) > 16) {
        this.physics.facing = pushDx > 0 ? 1 : -1;
        host.enter('chase-prop', Infinity, now, { priority: 2, force: true });
        const hitEdge = this.physics.walkStep(
          host.species.personality.walkSpeed * 1.15 * host.speed,
          dt,
          currentSurface
        );
        if (!hitEdge) return;
      }
      this.pushDir = pushDir;
      this.physics.facing = pushDir;
      this.attackExecuted = false;
      this.particles.emitEmote(
        this.physics.x,
        this.physics.y - (host.metrics.emoteY - 2),
        prop.bats === 0 ? '盯…' : '再推一点…',
        '#58a8d8'
      );
      host.enter('push-prop', 1150, now, { locked: true, priority: 3, force: true });
      return;
    }

    if (absDx > strikeDist) {
      this.physics.facing = dx > 0 ? 1 : -1;
      host.enter('chase-prop', Infinity, now, { priority: 2, force: true });
      const speedMult =
        prop.def.kind === 'shelter'
          ? 0.85
          : this.approach === 'bipedal'
            ? 1.24
            : this.approach === 'sprint'
              ? 1.15
              : 0.86;
      const hitEdge = this.physics.walkStep(
        host.species.personality.chaseSpeed * speedMult * host.speed,
        dt,
        currentSurface
      );
      if (this.approach === 'bipedal' && prop.def.kind !== 'shelter' && Math.random() < dt * 7 * host.speed) {
        this.particles.emitDust(this.physics.x, this.physics.y, 0.45);
      }
      if (hitEdge && absDx > strikeDist + 24) {
        host.enter('sit', 2000, now, { priority: 1, force: true });
      }
      return;
    }

    // Reached prop! Allow species hook to take over (e.g. dog fetch-prop!)
    this.physics.facing = dx >= 0 ? 1 : -1;
    if (host.species.behaviors?.hooks?.onPropReach) {
      const ctx = host.buildContext(dt, now, layout);
      if (host.species.behaviors.hooks.onPropReach(ctx, prop)) return;
    }

    if (prop.def.kind === 'shelter') {
      // Wait beside a box that is still tumbling in: only a settled one is a place to hide
      if (prop.phase !== 'grounded') return;
      this.shelterPropUid = prop.uid;
      this.physics.x = prop.x;
      this.physics.y = prop.y;
      this.physics.hop.impulse(-150);
      this.physics.squash.impulse(1.8);
      this.particles.emitDust(prop.x, prop.y, 0.8);
      host.playSound('boing', 0.75);
      this.particles.emitEmote(prop.x, prop.y - 64, '纸箱!', prop.def.accentColor);
      host.enter('box-hide', 8800, now, { locked: false, priority: 3, force: true });
      return;
    }

    if (prop.def.kind === 'treat') {
      this.nextEatBiteAt = now + 320 / host.speed;
      host.enter('eat-prop', 3600, now, { locked: true, priority: 3, force: true });
    } else {
      const crouchMs = prop.bats >= (prop.def.batsBeforeSwat ?? 2) ? 760 : 580;
      host.enter('crouch-prop', crouchMs, now, { locked: true, priority: 3, force: true });
      if (prop.bats === 0) {
        host.emitSpeciesEmote('curious', '#588976');
      }
    }
  }
}
