import { clamp, pickRandom, randomRange } from '../core/spring';
import type { AutonomousBehaviorSpec, PetPose } from '../types';
import { defineBehavior } from './registry';

/**
 * Built-in composable autonomous behaviors.
 * Every behavior reads `ctx.species.temperament` so different species automatically
 * express distinct personalities without duplicating state machine code.
 */

/** 1. Climb back up to an elevated platform if currently sitting on the bottom floor. */
export const climbPlatformBehavior = defineBehavior({
  id: 'climb-platform',
  label: '跳回踏板',
  activity: 'jump',
  weight(ctx) {
    if (!ctx.currentSurface.isViewportFloor || ctx.layout.platforms.length === 0) return 0;
    return 1.6 + ctx.species.temperament.playfulness * 0.8;
  },
  enter(ctx) {
    const target = pickRandom(ctx.layout.platforms);
    const destX = clamp(
      ctx.pos.x,
      target.left + 16,
      Math.max(target.left + 16, target.right - 16)
    );
    ctx.scheduleJump(target, destX);
  },
});

/** 2. Sudden 3AM Zoomies (突发神经跑酷): high-speed bipedal/sprint dashes + random hop + instant calm groom! */
export const zoomiesBehavior = defineBehavior({
  id: 'zoomies',
  label: '突发跑酷',
  activity: 'zoomies',
  weight(ctx) {
    const span = ctx.currentSurface.right - ctx.currentSurface.left;
    if (span < 160 || ctx.mood.energy < 0.35) return 0;
    return ctx.species.temperament.chaos * 0.72;
  },
  enter(ctx) {
    const duration = randomRange(2400, 3600);
    ctx.startActivity('zoomies', duration, { locked: true, priority: 3, force: true });
    ctx.state.bipedal = Math.random() < 0.55;
    ctx.state.nextDustAt = ctx.now;
    ctx.state.hopped = false;
    ctx.setFacing(Math.random() < 0.5 ? -1 : 1);
    ctx.impulseSquash(2.8);
    ctx.impulseHop(-170);
    ctx.emitEmote('zoomies', '#d96b43');
  },
  step(ctx, elapsed, duration) {
    const speed = ctx.species.personality.chaseSpeed * 2.05;
    const hitEdge = ctx.walkStep(speed);
    if (hitEdge) {
      ctx.setFacing(ctx.pos.facing === 1 ? -1 : 1);
      ctx.impulseSquash(1.8);
      ctx.emitDust(1.1);
    }
    if (ctx.now >= ((ctx.state.nextDustAt as number) || 0)) {
      ctx.state.nextDustAt = ctx.now + 140;
      ctx.emitDust(0.55);
    }
    if (!ctx.state.hopped && elapsed > duration * 0.48) {
      ctx.state.hopped = true;
      ctx.impulseHop(-230);
      ctx.impulseSquash(2.0);
    }
    if (elapsed >= duration - 40) {
      // Dead-stop brake into calm prideful grooming ("nothing happened")
      if (ctx.species.temperament.pride > 0.45) {
        ctx.emitRawEmote('…', '#6b7a72');
        ctx.endActivity('groom', 1700);
      } else {
        ctx.endActivity('sit', 1800);
      }
    }
  },
  resolveVisual(ctx) {
    if (ctx.state.bipedal) {
      const f = Math.floor(ctx.now / 70) % 2;
      return { pose: f === 0 ? 'bipedal1' : 'bipedal2' };
    }
    const idx = Math.floor(ctx.now / 58) % 4;
    const poses: readonly PetPose[] = ['walk1', 'walk2', 'walk3', 'walk4'];
    return { pose: poses[idx] };
  },
});

/** 3. Phantom Bug Hunt (盯空气抓隐形虫): stares at nothing -> wiggle -> swats empty air -> "?" */
export const phantomHuntBehavior = defineBehavior({
  id: 'phantom-hunt',
  label: '抓隐形虫',
  activity: 'phantom-hunt',
  weight(ctx) {
    return ctx.species.temperament.chaos * ctx.species.temperament.playfulness * 0.55;
  },
  enter(ctx) {
    ctx.startActivity('phantom-hunt', 2250, { locked: false, priority: 2, force: true });
    ctx.state.stage = 0;
    const dir: -1 | 1 =
      ctx.pos.x - ctx.currentSurface.left > ctx.currentSurface.right - ctx.pos.x ? -1 : 1;
    ctx.setFacing(dir);
    ctx.impulseSquash(1.6);
    ctx.emitEmote('phantom', '#588976');
  },
  step(ctx, elapsed) {
    if (elapsed > 650 && ctx.state.stage === 0) {
      ctx.state.stage = 1; // crouch & butt-wiggle
      ctx.setSquashTarget(0.8);
    } else if (elapsed > 1300 && ctx.state.stage === 1) {
      ctx.state.stage = 2; // swipe empty air!
      ctx.setSquashTarget(1);
      ctx.impulseSquash(2.4);
      ctx.impulseHop(-160);
      ctx.emitSlash(ctx.pos.x + ctx.pos.facing * 42, ctx.pos.y - 36);
    } else if (elapsed > 1750 && ctx.state.stage === 2) {
      ctx.state.stage = 3; // confused "?"
      ctx.emitRawEmote('?', '#588976');
    }
  },
  resolveVisual(ctx) {
    const stage = (ctx.state.stage as number) ?? 0;
    if (stage === 0) return { pose: 'alert' };
    if (stage === 1) return { pose: 'crouch', shakeX: Math.sin(ctx.now / 34) * 2.1 };
    if (stage === 2) return { pose: 'swat' };
    return { pose: 'sit' };
  },
});

/** 4. Ledge Peek (边缘探头): leans cautiously over elevated platform edge; chaotic pets may slip! */
export const ledgePeekBehavior = defineBehavior({
  id: 'ledge-peek',
  label: '边缘探头',
  activity: 'ledge-peek',
  weight(ctx) {
    if (ctx.currentSurface.isViewportFloor) return 0;
    if (ctx.currentSurface.right - ctx.currentSurface.left < 100) return 0;
    return 0.25 + ctx.species.temperament.chaos * 0.35;
  },
  enter(ctx) {
    ctx.startActivity('ledge-peek', 3200, { priority: 1, force: true });
    const goLeft = ctx.pos.x - ctx.currentSurface.left < ctx.currentSurface.right - ctx.pos.x;
    ctx.state.targetX = goLeft ? ctx.currentSurface.left + 4 : ctx.currentSurface.right - 4;
    ctx.state.edgeDir = goLeft ? -1 : 1;
    ctx.state.peeking = false;
    ctx.state.slipped = false;
  },
  step(ctx, elapsed) {
    const targetX = ctx.state.targetX as number;
    if (!ctx.state.peeking) {
      const dx = targetX - ctx.pos.x;
      if (Math.abs(dx) > 8) {
        ctx.setFacing(dx > 0 ? 1 : -1);
        ctx.walkStep(ctx.species.personality.walkSpeed);
        return;
      }
      ctx.state.peeking = true;
      ctx.state.peekAt = elapsed;
      ctx.setFacing(ctx.state.edgeDir as -1 | 1);
      ctx.emitEmote('ledgePeek', '#588976');
    } else if (
      !ctx.state.slipped &&
      elapsed - ((ctx.state.peekAt as number) || 0) > 1050 &&
      Math.random() < ctx.species.temperament.chaos * 0.24
    ) {
      // Hilarious clumsy slip off the ledge!
      ctx.state.slipped = true;
      ctx.emitEmote('startle', '#c4633e');
      ctx.launchFreefall((ctx.state.edgeDir as -1 | 1) * 95, -90);
      ctx.startActivity('fall', Infinity, { priority: 4, force: true });
    }
  },
  resolveVisual(ctx) {
    if (!ctx.state.peeking) {
      const idx = Math.floor(ctx.now / 105) % 4;
      const poses: readonly PetPose[] = ['walk1', 'walk2', 'walk3', 'walk4'];
      return { pose: poses[idx] };
    }
    return { pose: 'peek', breath: Math.sin(ctx.now / 520) * 0.015 };
  },
});

/** 5. Sneaky Cursor Poke (偷袭静止光标): creeps toward stationary mouse nearby & gives a gentle tap! */
export const pokeCursorBehavior = defineBehavior({
  id: 'poke-cursor',
  label: '试探光标',
  activity: 'poke-cursor',
  weight(ctx) {
    if (ctx.pointer.x == null || ctx.pointer.y == null) return 0;
    if (ctx.pointer.idleMs < 3500) return 0;
    const dx = Math.abs(ctx.pointer.x - ctx.pos.x);
    const dy = Math.abs(ctx.pointer.y - ctx.pos.y);
    if (dx > 240 || dy > 150) return 0;
    return 0.45 + ctx.species.temperament.playfulness * 0.45;
  },
  enter(ctx) {
    ctx.startActivity('poke-cursor', 2800, { priority: 2, force: true });
    ctx.state.targetX = clamp(
      ctx.pointer.x ?? ctx.pos.x,
      ctx.currentSurface.left,
      ctx.currentSurface.right
    );
    ctx.state.poked = false;
    ctx.state.startPointerX = ctx.pointer.x;
    ctx.state.startPointerY = ctx.pointer.y;
  },
  step(ctx) {
    // If user suddenly moves the mouse while pet is sneaking up -> startled hop back!
    if (
      ctx.pointer.x != null &&
      ctx.state.startPointerX != null &&
      Math.hypot(
        ctx.pointer.x - (ctx.state.startPointerX as number),
        (ctx.pointer.y ?? 0) - ((ctx.state.startPointerY as number) ?? 0)
      ) > 28
    ) {
      ctx.impulseHop(-200);
      ctx.impulseSquash(2.4);
      ctx.emitEmote('startle', '#c4633e');
      ctx.startActivity('startle', 560, { locked: true, priority: 3, force: true });
      return;
    }

    const targetX = ctx.state.targetX as number;
    const dx = targetX - ctx.pos.x;
    if (!ctx.state.poked) {
      if (Math.abs(dx) > 42) {
        ctx.setFacing(dx > 0 ? 1 : -1);
        ctx.walkStep(ctx.species.personality.walkSpeed * 0.8);
        return;
      }
      ctx.state.poked = true;
      ctx.setFacing(dx >= 0 ? 1 : -1);
      ctx.impulseSquash(1.5);
      ctx.emitEmote('pokeCursor', '#588976');
      ctx.emitSlash(ctx.pos.x + ctx.pos.facing * 36, ctx.pos.y - 34);
    }
  },
  resolveVisual(ctx) {
    if (ctx.state.poked) return { pose: 'swat' };
    const idx = Math.floor(ctx.now / 130) % 4;
    const poses: readonly PetPose[] = ['walk1', 'walk2', 'walk3', 'walk4'];
    return { pose: poses[idx] };
  },
});

/** 6. Nodding Off (小鸡啄米打瞌睡): head-bobs drowsily -> snaps awake "没睡!" -> curls into sleep! */
export const nodOffBehavior = defineBehavior({
  id: 'nod-off',
  label: '打瞌睡',
  activity: 'nod-off',
  weight(ctx) {
    const isLateNight = ctx.hour !== null && (ctx.hour >= 23 || ctx.hour < 5);
    const tired = ctx.quietMs > 26000 || ctx.mood.energy < 0.35 || isLateNight;
    if (!tired) return 0;
    return 0.7 + ctx.species.temperament.laziness * 1.1 + (isLateNight ? 1.1 : 0);
  },
  enter(ctx) {
    ctx.startActivity('nod-off', 2600, { priority: 1, force: true });
    ctx.state.jerked = false;
    ctx.state.isLateNight = ctx.hour !== null && (ctx.hour >= 23 || ctx.hour < 5);
  },
  step(ctx, elapsed, duration) {
    if (elapsed < 1250) {
      ctx.setSquashTarget(1 - (elapsed / 1250) * 0.12);
    } else if (!ctx.state.jerked) {
      ctx.state.jerked = true;
      ctx.setSquashTarget(1);
      ctx.impulseSquash(2.0);
      ctx.emitEmote(ctx.state.isLateNight ? 'lateNight' : 'nodOff', '#588976');
    } else if (elapsed >= duration - 40) {
      ctx.startActivity('sleep', randomRange(9500, 16000), { priority: 1, force: true });
    }
  },
  resolveVisual(ctx, elapsed) {
    if (elapsed > 1250 && elapsed < 1650) return { pose: 'alert' };
    return { pose: 'dozy', breath: Math.sin(ctx.now / 700) * 0.025 };
  },
});

/** 7. High-affection Belly-Up Roll (翻肚皮彩蛋 — high-aloofness species treat rapid taps as a bear-trap!). */
export const bellyTrapBehavior = defineBehavior({
  id: 'belly-trap',
  label: '翻肚皮',
  activity: 'belly-trap',
  weight(ctx) {
    const threshold = 0.35 + ctx.species.temperament.aloofness * 0.35;
    if (ctx.mood.affection < threshold) return 0;
    return 0.35 + ctx.mood.affection * 0.35;
  },
  enter(ctx) {
    ctx.startActivity('belly-trap', randomRange(4200, 6200), { priority: 1, force: true });
    ctx.impulseSquash(-1.5);
    ctx.emitEmote('belly', '#e07569');
  },
  resolveVisual(ctx) {
    return { pose: 'belly', breath: Math.sin(ctx.now / 520) * 0.025 };
  },
});

/** 8. Wander / Patrol (or hop between elevated platforms). */
export const wanderBehavior = defineBehavior({
  id: 'wander',
  label: '闲逛巡逻',
  activity: 'wander',
  weight(ctx) {
    return 0.75 + (1 - ctx.species.temperament.laziness) * 0.6;
  },
  enter(ctx) {
    const otherPlatforms = ctx.layout.platforms.filter(s => s.id !== ctx.currentSurface.id);
    if (otherPlatforms.length > 0 && Math.random() < 0.32) {
      const nextSurface = pickRandom(otherPlatforms);
      const destX = randomRange(
        nextSurface.left + 14,
        Math.max(nextSurface.left + 14, nextSurface.right - 14)
      );
      ctx.scheduleJump(nextSurface, destX);
      return;
    }

    const span = ctx.currentSurface.right - ctx.currentSurface.left;
    if (span < 48) {
      ctx.startActivity('sit', 2400, { force: true });
      return;
    }
    const dir: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
    const dist = randomRange(65, Math.min(240, span * 0.65));
    let dest = ctx.pos.x + dir * dist;
    if (dest < ctx.currentSurface.left || dest > ctx.currentSurface.right) {
      dest = clamp(ctx.pos.x - dir * dist, ctx.currentSurface.left, ctx.currentSurface.right);
    }
    ctx.state.destX = dest;
    ctx.startActivity('wander', 3800, { force: true });
  },
  step(ctx) {
    const dest = ctx.state.destX as number | undefined;
    if (dest == null) return;
    const dx = dest - ctx.pos.x;
    if (Math.abs(dx) < 6) {
      ctx.endActivity(Math.random() < 0.45 ? 'sit' : 'rest', randomRange(2600, 4800));
      return;
    }
    ctx.setFacing(dx > 0 ? 1 : -1);
    const hitEdge = ctx.walkStep(ctx.species.personality.walkSpeed);
    if (hitEdge) ctx.endActivity('sit', 2200);
  },
});

/** 9. Big Cozy Stretch (伸懒腰 — extra likely in the morning!). */
export const stretchBehavior = defineBehavior({
  id: 'stretch',
  label: '伸懒腰',
  activity: 'stretch',
  weight(ctx) {
    const isMorning = ctx.hour !== null && ctx.hour >= 6 && ctx.hour <= 10;
    return 0.35 + ctx.species.temperament.laziness * 0.3 + (isMorning ? 0.35 : 0);
  },
  enter(ctx) {
    ctx.startActivity('stretch', 1400, { force: true });
  },
  step(ctx, elapsed, duration) {
    const p = clamp(elapsed / Math.max(1, duration), 0, 1);
    ctx.setSquashTarget(1 - Math.sin(p * Math.PI) * 0.2);
  },
});

/** 10. Grooming (舔爪理毛). */
export const groomBehavior = defineBehavior({
  id: 'groom',
  label: '舔爪理毛',
  activity: 'groom',
  weight(ctx) {
    return 0.25 + ctx.species.temperament.pride * 0.45;
  },
  enter(ctx) {
    ctx.startActivity('groom', 2000, { force: true });
  },
});

/** 11. Attention Seeking (求关注 — aloof species "accidentally" sit nearby; clingy ones trot right over!). */
export const seekAttentionBehavior = defineBehavior({
  id: 'seek-attention',
  label: '求关注',
  activity: 'seek-attention',
  weight(ctx) {
    if (ctx.quietMs < 14000 || ctx.pointer.x == null) return 0;
    // Aloof pets only seek attention once affection is warmed up, or subtly
    const warmth = 1 - ctx.species.temperament.aloofness * 0.6 + ctx.mood.affection * 0.7;
    return clamp(warmth * 0.55, 0.08, 0.9);
  },
  enter(ctx) {
    ctx.startActivity('seek-attention', 3200, { force: true });
    const rawTarget = clamp(ctx.pointer.x ?? ctx.pos.x, ctx.currentSurface.left, ctx.currentSurface.right);
    // Aloof cats keep a dignified ~55px buffer instead of crowding your pointer
    const offset = ctx.species.temperament.aloofness > 0.6 ? (rawTarget > ctx.pos.x ? -55 : 55) : 0;
    ctx.state.targetX = clamp(rawTarget + offset, ctx.currentSurface.left, ctx.currentSurface.right);
    ctx.state.arrived = false;
  },
  step(ctx) {
    const targetX = ctx.state.targetX as number;
    const dx = targetX - ctx.pos.x;
    if (!ctx.state.arrived && Math.abs(dx) > 14) {
      ctx.setFacing(dx > 0 ? 1 : -1);
      ctx.walkStep(ctx.species.personality.walkSpeed);
      return;
    }
    if (!ctx.state.arrived) {
      ctx.state.arrived = true;
      ctx.impulseSquash(1.3);
      ctx.emitEmote('attention', '#e07569');
    }
  },
  resolveVisual(ctx) {
    if (!ctx.state.arrived) {
      const idx = Math.floor(ctx.now / 100) % 4;
      const poses: readonly PetPose[] = ['walk1', 'walk2', 'walk3', 'walk4'];
      return { pose: poses[idx] };
    }
    return { pose: 'sit', breath: Math.sin(ctx.now / 650) * 0.018 };
  },
});

/** 12. Sit & Rest defaults. */
export const sitBehavior = defineBehavior({
  id: 'sit',
  label: '端坐发呆',
  activity: 'sit',
  weight: () => 0.45,
  enter(ctx) {
    ctx.startActivity('sit', randomRange(2800, 5200), { force: true });
  },
});

export const restBehavior = defineBehavior({
  id: 'rest',
  label: '揣手趴着',
  activity: 'rest',
  weight(ctx) {
    return 0.4 + ctx.species.temperament.laziness * 0.55;
  },
  enter(ctx) {
    ctx.startActivity('rest', randomRange(3200, 5800), { force: true });
  },
});

export const builtinBehaviors: readonly AutonomousBehaviorSpec[] = [
  climbPlatformBehavior,
  zoomiesBehavior,
  phantomHuntBehavior,
  ledgePeekBehavior,
  pokeCursorBehavior,
  nodOffBehavior,
  bellyTrapBehavior,
  wanderBehavior,
  stretchBehavior,
  groomBehavior,
  seekAttentionBehavior,
  sitBehavior,
  restBehavior,
];
