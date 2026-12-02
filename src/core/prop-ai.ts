import type {
  ActivityTransitionOptions,
  BehaviorContext,
  PetActivity,
  PetEmotes,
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
  readonly activity: PetActivity;
  readonly slotStartedAt: number;
  readonly slotUntil: number;
  isOnCooldown: (key: string, now: number) => boolean;
  setCooldown: (key: string, durationMs: number, now: number) => void;
  enter: (activity: PetActivity, durationMs: number, now: number, opts?: ActivityTransitionOptions) => boolean;
  scheduleJump: (surface: PlatformSurface, targetX: number, now: number, pounce: boolean) => void;
  buildContext: (dt: number, now: number, layout: WorldLayout) => BehaviorContext;
  emitSpeciesEmote: (key: keyof PetEmotes, color: string) => void;
  adjustAffection: (delta: number) => void;
  playSound: (name: SoundEffectName, intensity?: number) => void;
}

/**
 * Dedicated prop-interaction subsystem extracted from PetBrain.
 * Handles head-bonk checks, diverse prop approaches (walk/sprint/pounce/bipedal),
 * drag-teasing swipes, playful bats, final KO paw-swat off-screen, and bite-by-bite eating.
 */
export class PropAI {
  activePropUid: number | null = null;
  approach: PropApproachStyle = 'walk';
  teaseSwatUntil = 0;

  private pounceDone = false;
  private attackExecuted = false;
  private nextEatBiteAt = 0;

  constructor(
    private readonly physics: PetPhysics,
    private readonly props: PropManager,
    private readonly particles: ParticleSystem
  ) {}

  resetAttack(): void {
    this.attackExecuted = false;
  }

  /** Checks if a falling prop bonked the pet directly on the head; returns true if handled. */
  checkHeadBonk(host: PropAIHost, now: number, layout: WorldLayout): boolean {
    const bonkedProp = this.props.findHeadBonk(this.physics.x, this.physics.y);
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

  private selectTarget(host: PropAIHost, now: number): ActiveProp | null {
    this.leaveScore = 0.12 + 0.65 * (1 - host.mood.energy) ** 2;
    this.bestPropScore = 0;
    let best: ActiveProp | null = null;
    for (const prop of this.props.props) {
      if (prop.phase === 'consumed' || prop.phase === 'swatted') continue;
      if (prop.phase === 'carried') {
        this.bestPropScore = 1;
        return prop;
      }
      const treat = prop.def.kind === 'treat';
      if (host.activity === 'sulk' && !treat) continue;
      const dx = prop.x - this.physics.x;
      const dy = prop.y - (this.physics.y - 36);
      const proximity = 1 / (1 + Math.hypot(dx, dy) / 650);
      let score = treat ? 0.95 : host.mood.energy * (0.65 + 0.35 * host.species.temperament.playfulness);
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
  step(host: PropAIHost, dt: number, now: number, layout: WorldLayout): boolean {
    const act = host.activity;
    const targetProp = this.selectTarget(host, now);

    if (
      !targetProp ||
      act === 'sleep' || act === 'nod-off' ||
      act === 'angry' ||
      act === 'held' ||
      act === 'bonk' ||
      (act === 'sulk' && targetProp.def.kind !== 'treat')
    ) {
      if (this.activePropUid !== null) {
        this.activePropUid = null;
        if (act === 'chase-prop' || act === 'crouch-prop' || act === 'idle-stand' || act === 'bat-prop' || act === 'swat-prop') {
          host.enter(host.species.temperament.pride > 0.5 ? 'groom' : 'sit', 1500, now, {
            priority: 1,
            force: true,
          });
          return true;
        }
      }
      return false;
    }

    if (act === 'sulk' && targetProp.def.kind === 'treat') {
      host.emitSpeciesEmote('forgive', '#e07569');
    }

    this.stepTarget(host, targetProp, dt, now, layout);
    return true;
  }

  private pickApproach(host: PropAIHost, prop: ActiveProp): PropApproachStyle {
    const allowed = host.species.behaviors?.propApproaches ?? ['walk', 'sprint', 'pounce', 'bipedal'];
    if (prop.def.kind === 'treat' && allowed.includes('bipedal') && Math.random() < 0.45) {
      return 'bipedal';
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
      this.approach = this.pickApproach(host, prop);
      this.pounceDone = false;
      this.physics.facing = prop.x >= this.physics.x ? 1 : -1;
      if (!host.isOnCooldown('noticeProp', now)) {
        host.setCooldown('noticeProp', 1500, now);
        this.physics.squash.impulse(1.8);
        this.particles.emitEmote(
          this.physics.x,
          this.physics.y - 66,
          prop.def.kind === 'treat' ? '♥!' : this.approach === 'bipedal' ? '冲!' : '!',
          prop.def.accentColor
        );
      }
      host.enter('chase-prop', Infinity, now, { priority: 2, force: true });
    }

    // User dragging/waving toy to tease pet
    if (prop.phase === 'dragged') {
      const dx = prop.x - this.physics.x;
      if (Math.abs(dx) > 10) this.physics.facing = dx > 0 ? 1 : -1;
      const stillMs = now - (prop.dragMotion?.at ?? prop.createdAt);
      const height = Math.abs(prop.y - (this.physics.y - 36));
      const reachable = height < 110 && prop.x >= currentSurface.left - 36 && prop.x <= currentSurface.right + 36;
      let next: PetActivity = 'idle-stand';
      if (reachable && stillMs < 950) {
        next = Math.abs(dx) > 36 ? 'chase-prop' : 'crouch-prop';
      }
      if (host.activity !== next) host.enter(next, Infinity, now, { priority: 2, force: true });
      if (next === 'chase-prop') {
        this.physics.walkStep(host.species.personality.chaseSpeed, dt, currentSurface);
      } else if (next === 'crouch-prop') {
        this.physics.squash.target = 0.82;
        if (Math.hypot(dx, height) < 82 && now - host.slotStartedAt >= 180 && !host.isOnCooldown('wandHop', now)) {
          host.setCooldown('wandHop', 1450, now);
          this.teaseSwatUntil = now + 240;
          host.mood.energy = Math.max(0.15, host.mood.energy - 0.065);
          this.physics.hop.impulse(-240);
          this.physics.squash.impulse(2.2);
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
        host.enter(readyForSwat ? 'swat-prop' : 'bat-prop', readyForSwat ? 460 : 320, now, {
          locked: true,
          priority: 3,
          force: true,
        });
      }
      return;
    }

    // Playful bat
    if (host.activity === 'bat-prop') {
      if (!this.attackExecuted && now - host.slotStartedAt >= 90) {
        this.attackExecuted = true;
        const dir: -1 | 1 = prop.x >= this.physics.x ? 1 : -1;
        this.physics.facing = dir;
        this.physics.squash.impulse(2.1);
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
      if (!this.attackExecuted && now - host.slotStartedAt >= 95) {
        this.attackExecuted = true;
        const swatDir: -1 | 1 = prop.x >= this.physics.x ? 1 : -1;
        this.physics.facing = swatDir;
        this.physics.squash.value = 1.2;
        this.physics.squash.impulse(-2.8);
        this.physics.hop.impulse(-130);
        host.playSound('swat', 1.2);
        this.props.swatOffScreen(prop, swatDir, layout.viewportWidth);
        this.particles.emitSlash(prop.x, prop.y - 18, swatDir);
        host.emitSpeciesEmote('swat', prop.def.accentColor);
        host.adjustAffection(0.06);
      }
      if (now >= host.slotUntil) {
        this.activePropUid = null;
        host.enter(host.species.temperament.pride > 0.5 ? 'groom' : 'sit', 1600, now, {
          priority: 1,
          force: true,
        });
      }
      return;
    }

    // Bite-by-bite eating for treats
    if (host.activity === 'eat-prop') {
      this.physics.facing = prop.x >= this.physics.x ? 1 : -1;
      if (now >= this.nextEatBiteAt) {
        this.nextEatBiteAt = now + 430;
        this.physics.squash.impulse(-1.4);
        host.playSound('crunch');
        this.particles.emitCrumbs(prop.x, prop.y - 6, prop.def.accentColor);
        const done = this.props.takeBite(prop);
        if (done) {
          this.activePropUid = null;
          host.adjustAffection(0.16);
          host.mood.energy = clamp(host.mood.energy + 0.15, 0, 1);
          host.emitSpeciesEmote('eat', '#e07569');
          host.enter('purr', 1400, now, { priority: 2, force: true });
        } else if (prop.bitesLeft === 2) {
          this.particles.emitEmote(this.physics.x, this.physics.y - 60, '嚼嚼', '#d69049');
        }
      }
      return;
    }

    // Cross-platform jump toward prop
    const propSurface = prop.surfaceId
      ? layout.allSurfaces.find(s => s.id === prop.surfaceId)
      : undefined;

    if (propSurface && propSurface.id !== currentSurface.id) {
      const launchX = clamp(prop.x, currentSurface.left, currentSurface.right);
      const dxLaunch = launchX - this.physics.x;
      if (Math.abs(dxLaunch) > 22) {
        this.physics.facing = dxLaunch > 0 ? 1 : -1;
        host.enter('chase-prop', Infinity, now, { priority: 2, force: true });
        this.physics.walkStep(host.species.personality.chaseSpeed, dt, currentSurface);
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

    // Same-surface pursuit: walk, sprint, bipedal dash, or flying pounce!
    const dx = prop.x - this.physics.x;
    const absDx = Math.abs(dx);
    const strikeDist = prop.def.kind === 'treat' ? 36 : 44;

    if (this.approach === 'pounce' && !this.pounceDone && absDx > 85 && absDx < 240) {
      this.pounceDone = true;
      const landX = clamp(prop.x - Math.sign(dx) * 30, currentSurface.left, currentSurface.right);
      this.particles.emitEmote(this.physics.x, this.physics.y - 64, '扑!', prop.def.accentColor);
      host.scheduleJump(currentSurface, landX, now, true);
      return;
    }

    if (absDx > strikeDist) {
      this.physics.facing = dx > 0 ? 1 : -1;
      host.enter('chase-prop', Infinity, now, { priority: 2, force: true });
      const speedMult =
        this.approach === 'bipedal' ? 1.38 : this.approach === 'sprint' ? 1.25 : 0.92;
      const hitEdge = this.physics.walkStep(
        host.species.personality.chaseSpeed * speedMult,
        dt,
        currentSurface
      );
      if (this.approach === 'bipedal' && Math.random() < dt * 8) {
        this.particles.emitDust(this.physics.x, this.physics.y, 0.45);
      }
      if (hitEdge && absDx > strikeDist + 24) {
        host.enter('sit', 1400, now, { priority: 1, force: true });
      }
      return;
    }

    // Reached prop! Allow species hook to take over (e.g. dog fetch-prop!)
    this.physics.facing = dx >= 0 ? 1 : -1;
    if (host.species.behaviors?.hooks?.onPropReach) {
      const ctx = host.buildContext(dt, now, layout);
      if (host.species.behaviors.hooks.onPropReach(ctx, prop)) return;
    }

    if (prop.def.kind === 'treat') {
      this.nextEatBiteAt = now + 260;
      host.enter('eat-prop', 3000, now, { locked: true, priority: 3, force: true });
    } else {
      const crouchMs = prop.bats >= (prop.def.batsBeforeSwat ?? 2) ? 620 : 460;
      host.enter('crouch-prop', crouchMs, now, { locked: true, priority: 3, force: true });
      if (prop.bats === 0) {
        host.emitSpeciesEmote('curious', '#588976');
      }
    }
  }
}
