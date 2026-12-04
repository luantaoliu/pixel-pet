import { clamp, pickRandom, randomRange } from '../core/spring';
import type { AutonomousBehaviorSpec, PetPose } from '../types';
import { defineBehavior } from './registry';

/**
 * Built-in composable autonomous behaviors.
 * Every behavior reads `ctx.species.temperament` so different species automatically
 * express distinct personalities without duplicating state machine code.
 */

const WALK_CYCLE: readonly PetPose[] = ['walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6'];

/** 1. Climb back up to an elevated platform if currently sitting on the bottom floor. */
export const climbPlatformBehavior = defineBehavior({
  id: 'climb-platform',
  label: '跳回踏板',
  activity: 'jump',
  tempo: 'active',
  refractoryMs: 30_000,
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

/** 2. Sudden 3AM Zoomies (突发神经跑酷): crouch anticipation -> high-speed sprint + edge skid turn -> calm groom! */
export const zoomiesBehavior = defineBehavior({
  id: 'zoomies',
  label: '突发跑酷',
  activity: 'zoomies',
  tempo: 'active',
  relieves: { boredom: 0.85 },
  refractoryMs: 90_000,
  weight(ctx) {
    const span = ctx.currentSurface.right - ctx.currentSurface.left;
    if (span < 160 || ctx.mood.energy < 0.35) return 0;
    return ctx.species.temperament.chaos * 0.42;
  },
  enter(ctx) {
    const duration = randomRange(2700, 3900);
    ctx.startActivity('zoomies', duration, { locked: true, priority: 3, force: true });
    ctx.state.launched = false;
    ctx.state.skidUntil = 0;
    ctx.state.nextDustAt = ctx.now;
    ctx.state.hopped = false;
    ctx.setFacing(Math.random() < 0.5 ? -1 : 1);
    ctx.setSquashTarget(0.76);
    ctx.emitEmote('zoomies', '#d96b43');
  },
  step(ctx, elapsed, duration) {
    if (elapsed < 340) return;

    if (!ctx.state.launched) {
      ctx.state.launched = true;
      ctx.setSquashTarget(1);
      ctx.impulseSquash(3.0);
      ctx.impulseHop(-175);
      ctx.emitDust(1.0);
      ctx.playSound('boing', 0.65);
    }

    if (elapsed >= duration - 50) {
      ctx.emitDust(0.9);
      ctx.impulseSquash(-1.6);
      if (ctx.species.temperament.pride > 0.45) {
        ctx.emitRawEmote('…', '#6b7a72');
        ctx.endActivity('sit', 2400);
      } else {
        ctx.endActivity('sit', 1800);
      }
      return;
    }

    if (ctx.now < ((ctx.state.skidUntil as number) || 0)) {
      return;
    }

    const speed = ctx.species.personality.chaseSpeed * 2.1;
    const hitEdge = ctx.walkStep(speed);
    if (hitEdge) {
      ctx.setFacing(ctx.pos.facing === 1 ? -1 : 1);
      ctx.state.skidUntil = ctx.now + 110;
      ctx.impulseSquash(-2.2);
      ctx.emitDust(1.25);
      return;
    }
    if (ctx.now >= ((ctx.state.nextDustAt as number) || 0)) {
      ctx.state.nextDustAt = ctx.now + 125;
      ctx.emitDust(0.55);
    }
    if (!ctx.state.hopped && elapsed > duration * 0.5) {
      ctx.state.hopped = true;
      ctx.impulseHop(-235);
      ctx.impulseSquash(2.2);
    }
  },
  resolveVisual(ctx, elapsed) {
    if (elapsed < 340) {
      const freq = 38 - (elapsed / 340) * 16;
      return { pose: 'crouch', shakeX: Math.sin(ctx.now / Math.max(18, freq)) * 1.9 };
    }
    if (ctx.now < ((ctx.state.skidUntil as number) || 0)) {
      return { pose: 'crouch', shakeX: Math.sin(ctx.now / 18) * 1.6 };
    }
    const idx = Math.floor(ctx.now / (46 / ctx.speed)) % WALK_CYCLE.length;
    return { pose: WALK_CYCLE[idx] };
  },
});

/** 3. Phantom Bug Hunt (盯空气抓隐形虫): alert lock -> accelerating butt-wiggle -> lunge & swipe -> confused "?" */
export const phantomHuntBehavior = defineBehavior({
  id: 'phantom-hunt',
  label: '抓隐形虫',
  activity: 'phantom-hunt',
  tempo: 'active',
  relieves: { boredom: 0.45 },
  refractoryMs: 60_000,
  weight(ctx) {
    return ctx.species.temperament.chaos * ctx.species.temperament.playfulness * 0.55;
  },
  enter(ctx) {
    ctx.startActivity('phantom-hunt', 2400, { locked: false, priority: 2, force: true });
    ctx.state.stage = 0;
    const dir: -1 | 1 =
      ctx.pos.x - ctx.currentSurface.left > ctx.currentSurface.right - ctx.pos.x ? -1 : 1;
    ctx.setFacing(dir);
    ctx.impulseSquash(1.6);
    ctx.emitEmote('phantom', '#588976');
  },
  step(ctx, elapsed) {
    if (elapsed > 600 && ctx.state.stage === 0) {
      ctx.state.stage = 1;
      ctx.setSquashTarget(0.78);
    } else if (elapsed > 1360 && ctx.state.stage === 1) {
      ctx.state.stage = 2;
      ctx.setSquashTarget(1);
      ctx.lunge(ctx.species.personality.chaseSpeed * 2.4);
      ctx.impulseSquash(2.6);
      ctx.impulseHop(-175);
      ctx.emitDust(0.8);
      ctx.playSound('swat', 0.7);
      ctx.emitSlash(ctx.pos.x + ctx.pos.facing * 42, ctx.pos.y - 36);
    } else if (elapsed > 1820 && ctx.state.stage === 2) {
      ctx.state.stage = 3;
      ctx.impulseSquash(-0.8);
      ctx.emitRawEmote('?', '#588976');
    }
  },
  resolveVisual(ctx, elapsed) {
    const stage = (ctx.state.stage as number) ?? 0;
    if (stage === 0) return { pose: 'alert', breath: Math.sin(ctx.now / 260) * 0.015 };
    if (stage === 1) {
      const p = clamp((elapsed - 600) / 760, 0, 1);
      const period = 42 - p * 22;
      return { pose: 'crouch', shakeX: Math.sin(ctx.now / period) * (1.5 + p * 1.3) };
    }
    if (stage === 2) return { pose: 'swat' };
    return { pose: 'sit', breath: Math.sin(ctx.now / 520) * 0.016 };
  },
});

/** 4. Ledge Peek (边缘探头): leans cautiously over elevated platform edge; may recoil in surprise or slip! */
export const ledgePeekBehavior = defineBehavior({
  id: 'ledge-peek',
  label: '边缘探头',
  activity: 'ledge-peek',
  relieves: { boredom: 0.2 },
  refractoryMs: 60_000,
  weight(ctx) {
    if (ctx.currentSurface.isViewportFloor) return 0;
    if (ctx.currentSurface.right - ctx.currentSurface.left < 100) return 0;
    return 0.25 + ctx.species.temperament.chaos * 0.35;
  },
  enter(ctx) {
    ctx.startActivity('ledge-peek', 3400, { priority: 1, force: true });
    const goLeft = ctx.pos.x - ctx.currentSurface.left < ctx.currentSurface.right - ctx.pos.x;
    ctx.state.targetX = goLeft ? ctx.currentSurface.left + 4 : ctx.currentSurface.right - 4;
    ctx.state.edgeDir = goLeft ? -1 : 1;
    ctx.state.peeking = false;
    ctx.state.resolved = false;
    ctx.state.recoiling = false;
  },
  step(ctx, elapsed) {
    const targetX = ctx.state.targetX as number;
    if (!ctx.state.peeking) {
      const dx = targetX - ctx.pos.x;
      if (Math.abs(dx) > 8) {
        ctx.setFacing(dx > 0 ? 1 : -1);
        const hitEdge = ctx.walkStep(ctx.species.personality.walkSpeed);
        if (!hitEdge) return;
      }
      ctx.state.peeking = true;
      ctx.state.peekAt = elapsed;
      ctx.setFacing(ctx.state.edgeDir as -1 | 1);
      ctx.impulseSquash(-0.7);
      ctx.emitEmote('ledgePeek', '#588976');
    } else if (!ctx.state.resolved && elapsed - ((ctx.state.peekAt as number) || 0) > 1050) {
      ctx.state.resolved = true;
      const roll = Math.random();
      if (roll < ctx.species.temperament.chaos * 0.22) {
        ctx.emitEmote('startle', '#c4633e');
        ctx.launchFreefall((ctx.state.edgeDir as -1 | 1) * 95, -90);
        ctx.startActivity('fall', Infinity, { priority: 4, force: true });
      } else if (roll < 0.58) {
        ctx.state.recoiling = true;
        ctx.setFacing((ctx.state.edgeDir as -1 | 1) === 1 ? -1 : 1);
        ctx.lunge(ctx.species.personality.walkSpeed * 3);
        ctx.impulseHop(-135);
        ctx.impulseSquash(1.8);
        ctx.emitDust(0.6);
        ctx.emitRawEmote('好高!', '#588976');
      }
    }
  },
  resolveVisual(ctx) {
    if (!ctx.state.peeking) {
      const idx = Math.floor(ctx.now / (92 / ctx.speed)) % WALK_CYCLE.length;
      return { pose: WALK_CYCLE[idx] };
    }
    if (ctx.state.recoiling) {
      return { pose: 'alert', breath: Math.sin(ctx.now / 320) * 0.018 };
    }
    return {
      pose: 'peek',
      breath: Math.sin(ctx.now / 480) * 0.018,
      shakeX: Math.sin(ctx.now / 260) * 0.6,
    };
  },
});

/** 5. Sneaky Cursor Poke (偷袭静止光标): creeps toward stationary mouse nearby & gives a gentle tap! */
export const pokeCursorBehavior = defineBehavior({
  id: 'poke-cursor',
  label: '试探光标',
  activity: 'poke-cursor',
  tempo: 'active',
  relieves: { boredom: 0.3, social: 0.15 },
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
        const hitEdge = ctx.walkStep(ctx.species.personality.walkSpeed * 0.8);
        if (!hitEdge) return;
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
    const idx = Math.floor(ctx.now / (110 / ctx.speed)) % WALK_CYCLE.length;
    return { pose: WALK_CYCLE[idx] };
  },
});

/** 6. Nodding Off (小鸡啄米打瞌睡): slow drowsy head-bobs -> startled "没睡!" -> gives in and curls to sleep. */
export const nodOffBehavior = defineBehavior({
  id: 'nod-off',
  label: '打瞌睡',
  activity: 'nod-off',
  tempo: 'restful',
  weight(ctx) {
    const isLateNight = ctx.bodyClock !== null && (ctx.bodyClock >= 23 || ctx.bodyClock < 5);
    const tired = ctx.quietMs > 26000 || ctx.mood.energy < 0.35 || isLateNight;
    if (!tired) return 0;
    const sleepiness = clamp(1.5 - ctx.mood.energy * 1.1, 0.35, 1.2);
    return (0.7 + ctx.species.temperament.laziness * 1.1 + (isLateNight ? 1.1 : 0)) * sleepiness;
  },
  enter(ctx) {
    ctx.startActivity('nod-off', 5200, { priority: 1, force: true });
    ctx.state.firstBob = false;
    ctx.state.jerked = false;
    ctx.state.isLateNight = ctx.bodyClock !== null && (ctx.bodyClock >= 23 || ctx.bodyClock < 5);
  },
  step(ctx, elapsed, duration) {
    const p = clamp(elapsed / Math.max(1, duration), 0, 1);
    if (p < 0.28) {
      // 1st slow drowsy sink
      ctx.setSquashTarget(1 - (p / 0.28) * 0.1);
    } else if (p < 0.42) {
      // Mild sleepy catch, tries to hold head back up
      if (!ctx.state.firstBob) {
        ctx.state.firstBob = true;
        ctx.setSquashTarget(1);
        ctx.impulseSquash(0.7);
      }
    } else if (p < 0.7) {
      // 2nd deeper, heavier nod down
      const sinkP = (p - 0.42) / 0.28;
      ctx.setSquashTarget(1 - sinkP * 0.18);
    } else if (p < 0.86) {
      // Snaps awake briefly ("没睡!")
      if (!ctx.state.jerked) {
        ctx.state.jerked = true;
        ctx.setSquashTarget(1);
        ctx.impulseSquash(1.9);
        ctx.impulseHop(-95);
        ctx.emitEmote(ctx.state.isLateNight ? 'lateNight' : 'nodOff', '#588976');
      }
    } else if (p < 0.98) {
      // Gives in and slowly melts down toward sleep
      const meltP = (p - 0.86) / 0.12;
      ctx.setSquashTarget(1 - meltP * 0.1);
    } else {
      ctx.startActivity('sleep', randomRange(16000, 26000), { priority: 1, force: true });
    }
  },
  resolveVisual(ctx, elapsed, duration) {
    const p = clamp(elapsed / Math.max(1, duration), 0, 1);
    if (p < 0.1) return { pose: 'loaf', breath: Math.sin(ctx.now / 820) * 0.02 };
    if (p < 0.28) return { pose: 'dozy', breath: Math.sin(ctx.now / 900) * 0.026 };
    if (p < 0.42) return { pose: 'loaf', breath: Math.sin(ctx.now / 760) * 0.02 };
    if (p < 0.58) return { pose: 'dozy', breath: Math.sin(ctx.now / 960) * 0.028 };
    if (p < 0.7) return { pose: 'sleep', breath: Math.sin(ctx.now / 1000) * 0.03 };
    if (p < 0.85) return { pose: 'alert' };
    return { pose: 'dozy', breath: Math.sin(ctx.now / 950) * 0.028 };
  },
});

/** 7. High-affection Belly-Up Roll (翻肚皮 — 4-phase: tuck roll-in -> leisurely paw wiggle -> bliss lounge -> roll back up). */
export const bellyTrapBehavior = defineBehavior({
  id: 'belly-trap',
  label: '翻肚皮',
  activity: 'belly-trap',
  tempo: 'restful',
  relieves: { social: 0.2 },
  refractoryMs: 80_000,
  weight(ctx) {
    const threshold = 0.35 + ctx.species.temperament.aloofness * 0.35;
    if (ctx.mood.affection < threshold) return 0;
    return 0.35 + ctx.mood.affection * 0.35;
  },
  enter(ctx) {
    ctx.startActivity('belly-trap', randomRange(9000, 15000), { priority: 1, force: true });
    ctx.state.rolled = false;
    ctx.state.gotUp = false;
    ctx.setSquashTarget(0.84);
  },
  step(ctx, elapsed, duration) {
    const enterMs = Math.min(650, duration * 0.14);
    const exitMs = Math.min(700, duration * 0.14);
    if (elapsed >= enterMs && !ctx.state.rolled) {
      ctx.state.rolled = true;
      ctx.setSquashTarget(0.95);
      ctx.impulseSquash(-1.35);
      ctx.emitEmote('belly', '#e07569');
    } else if (elapsed >= duration - exitMs && !ctx.state.gotUp) {
      ctx.state.gotUp = true;
      ctx.setSquashTarget(1);
      ctx.impulseSquash(1.2);
    }
  },
  resolveVisual(ctx, elapsed, duration) {
    const enterMs = Math.min(650, duration * 0.14);
    const exitMs = Math.min(700, duration * 0.14);
    // 1. Roll-in anticipation
    if (elapsed < enterMs) {
      return { pose: 'loaf', shakeX: Math.sin((elapsed / Math.max(1, enterMs)) * Math.PI) * 1.4 };
    }
    // 4. Roll back to seated finish
    if (elapsed >= duration - exitMs) {
      return { pose: 'sit', breath: Math.sin(ctx.now / 520) * 0.018 };
    }
    // 2 & 3. Alternate unhurried 3-frame paw wiggle with cozy sprawled lounge
    const bodyElapsed = elapsed - enterMs;
    const cycleMs = 5600 / ctx.speed;
    const phase = (bodyElapsed % cycleMs) / cycleMs;
    if (phase < 0.55) {
      const seq: readonly PetPose[] = ['belly', 'belly2', 'belly', 'belly3'];
      const idx = Math.floor(bodyElapsed / (580 / ctx.speed)) % seq.length;
      return { pose: seq[idx], breath: Math.sin(ctx.now / 620) * 0.024 };
    }
    return { pose: 'belly3', breath: Math.sin(ctx.now / 740) * 0.028 };
  },
});

/** 8. Wander / Patrol (or hop between elevated platforms). */
export const wanderBehavior = defineBehavior({
  id: 'wander',
  label: '闲逛巡逻',
  activity: 'wander',
  tempo: 'active',
  relieves: { boredom: 0.12 },
  refractoryMs: 22_000,
  weight(ctx) {
    return 0.75 + (1 - ctx.species.temperament.laziness) * 0.6;
  },
  enter(ctx) {
    const otherPlatforms = ctx.layout.platforms.filter(s => s.id !== ctx.currentSurface.id);
    if (otherPlatforms.length > 0 && Math.random() < 0.2) {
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
      ctx.startActivity('sit', randomRange(5500, 9500), { force: true });
      return;
    }
    const dir: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
    const dist = randomRange(65, Math.min(240, span * 0.65));
    let dest = ctx.pos.x + dir * dist;
    if (dest < ctx.currentSurface.left || dest > ctx.currentSurface.right) {
      dest = clamp(ctx.pos.x - dir * dist, ctx.currentSurface.left, ctx.currentSurface.right);
    }
    ctx.startActivity('wander', 4600, { force: true });
    ctx.state.destX = dest;
  },
  step(ctx) {
    const dest = ctx.state.destX as number | undefined;
    if (dest == null) {
      ctx.endActivity('rest', randomRange(6000, 11000));
      return;
    }
    const dx = dest - ctx.pos.x;
    if (Math.abs(dx) < 6) {
      ctx.endActivity(Math.random() < 0.45 ? 'sit' : 'rest', randomRange(6000, 12000));
      return;
    }
    ctx.setFacing(dx > 0 ? 1 : -1);
    const hitEdge = ctx.walkStep(ctx.species.personality.walkSpeed);
    if (hitEdge) ctx.endActivity('sit', randomRange(5000, 9000));
  },
});

/** 9. Big Cozy Stretch (伸懒腰 — 3-phase: crouch prep -> deep stretch quiver -> satisfied rebound). */
export const stretchBehavior = defineBehavior({
  id: 'stretch',
  label: '伸懒腰',
  activity: 'stretch',
  refractoryMs: 70_000,
  weight(ctx) {
    const isMorning = ctx.bodyClock !== null && ctx.bodyClock >= 6 && ctx.bodyClock <= 10;
    return 0.35 + ctx.species.temperament.laziness * 0.3 + (isMorning ? 0.35 : 0);
  },
  enter(ctx) {
    ctx.startActivity('stretch', randomRange(2500, 3200), { force: true });
    ctx.state.rebounded = false;
  },
  step(ctx, elapsed, duration) {
    const p = clamp(elapsed / Math.max(1, duration), 0, 1);
    if (p < 0.2) {
      ctx.setSquashTarget(1 - (p / 0.2) * 0.16);
    } else if (p < 0.78) {
      const stretchP = (p - 0.2) / 0.58;
      ctx.setSquashTarget(0.84 - Math.sin(stretchP * Math.PI) * 0.14);
    } else if (!ctx.state.rebounded) {
      ctx.state.rebounded = true;
      ctx.setSquashTarget(1);
      ctx.impulseSquash(1.7);
      ctx.emitRawEmote('呼~', '#588976');
    }
  },
  resolveVisual(ctx, elapsed, duration) {
    const p = clamp(elapsed / Math.max(1, duration), 0, 1);
    if (p < 0.2) return { pose: 'crouch' };
    if (p < 0.78) {
      const atPeak = p > 0.42 && p < 0.66;
      return {
        pose: 'stretch',
        shakeX: atPeak ? Math.sin(ctx.now / 26) * 0.9 : 0,
      };
    }
    return { pose: 'happy', breath: Math.sin(ctx.now / 360) * 0.02 };
  },
});

/** 10b. Fluffy Shake-Off (甩毛打寒颤 — anticipation tuck -> 3-frame spiky rippling shiver + dust -> refreshed!). */
export const shakeOffBehavior = defineBehavior({
  id: 'shake-off',
  label: '甩毛抖身',
  activity: 'shake-off',
  relieves: { grooming: 0.2 },
  refractoryMs: 70_000,
  weight(ctx) {
    if (ctx.mood.energy < 0.25) return 0;
    return 0.28 + ctx.species.temperament.pride * 0.2;
  },
  enter(ctx) {
    ctx.startActivity('shake-off', 1420, { priority: 2, force: true });
    ctx.state.shook = false;
    ctx.state.burst2 = false;
    ctx.state.finished = false;
    ctx.setSquashTarget(0.84);
  },
  step(ctx, elapsed) {
    if (elapsed >= 220 && !ctx.state.shook) {
      ctx.state.shook = true;
      ctx.setSquashTarget(1.08);
      ctx.impulseSquash(1.2);
      ctx.emitDust(0.95);
    } else if (elapsed >= 640 && !ctx.state.burst2) {
      ctx.state.burst2 = true;
      ctx.impulseSquash(-0.9);
      ctx.emitDust(0.75);
    } else if (elapsed >= 1040 && !ctx.state.finished) {
      ctx.state.finished = true;
      ctx.setSquashTarget(1);
      ctx.impulseSquash(1.5);
      ctx.emitDust(0.45);
      ctx.emitRawEmote('✦ 抖抖~', '#e5a93c');
    }
  },
  resolveVisual(ctx, elapsed) {
    if (elapsed < 220) return { pose: 'crouch' };
    if (elapsed < 1040) {
      const p = clamp((elapsed - 220) / 820, 0, 1);
      // Taper shiver amplitude smoothly: ramp up fast -> peak bristly shiver -> settle down
      const envelope = Math.sin(p * Math.PI);
      const seq: readonly PetPose[] = ['shake1', 'shake2', 'shake3'];
      const frameMs = 54 / ctx.speed;
      return {
        pose: seq[Math.floor((elapsed - 220) / frameMs) % seq.length],
        shakeX: Math.sin(ctx.now / 14) * (1.8 + envelope * 1.9),
      };
    }
    return { pose: 'happy', breath: Math.sin(ctx.now / 300) * 0.02 };
  },
});

/** 10c. Hind-Leg Ear Scratch (后脚挠耳朵 — rapid 2-frame hind kick with unmistakable silhouette). */
export const scratchEarBehavior = defineBehavior({
  id: 'scratch-ear',
  label: '后脚挠耳',
  activity: 'scratch-ear',
  relieves: { grooming: 0.25 },
  refractoryMs: 60_000,
  weight(ctx) {
    return 0.3 + ctx.species.temperament.laziness * 0.25;
  },
  enter(ctx) {
    ctx.startActivity('scratch-ear', randomRange(1900, 2600), { priority: 1, force: true });
    ctx.state.nextTickAt = ctx.now + 240;
    ctx.emitRawEmote('挠挠~', '#588976');
  },
  step(ctx, elapsed, duration) {
    if (ctx.now >= ((ctx.state.nextTickAt as number) || 0) && elapsed < duration - 250) {
      ctx.state.nextTickAt = ctx.now + 280;
      ctx.impulseSquash(-0.45);
    }
  },
  resolveVisual(ctx, elapsed, duration) {
    const p = clamp(elapsed / Math.max(1, duration), 0, 1);
    if (p < 0.12) return { pose: 'sit' };
    if (p > 0.88) return { pose: 'happy', breath: Math.sin(ctx.now / 420) * 0.02 };
    const seq: readonly PetPose[] = ['scratch1', 'scratch3', 'scratch2', 'scratch3'];
    return {
      pose: seq[Math.floor(ctx.now / (115 / ctx.speed)) % seq.length],
      shakeX: Math.sin(ctx.now / 36) * 0.8,
    };
  },
});

/** 11. Attention Seeking (求关注 — aloof species "accidentally" sit nearby; clingy ones trot right over!). */
export const seekAttentionBehavior = defineBehavior({
  id: 'seek-attention',
  label: '求关注',
  activity: 'seek-attention',
  relieves: { social: 0.3 },
  weight(ctx) {
    if (ctx.quietMs < 14000 || ctx.pointer.x == null) return 0;
    // Aloof pets only seek attention once affection is warmed up, or subtly
    const warmth = 1 - ctx.species.temperament.aloofness * 0.6 + ctx.mood.affection * 0.7;
    return clamp(warmth * 0.55, 0.08, 0.9);
  },
  enter(ctx) {
    ctx.startActivity('seek-attention', 4200, { force: true });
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
      const hitEdge = ctx.walkStep(ctx.species.personality.walkSpeed);
      if (!hitEdge) return;
    }
    if (!ctx.state.arrived) {
      ctx.state.arrived = true;
      ctx.impulseSquash(1.3);
      ctx.emitEmote('attention', '#e07569');
    }
  },
  resolveVisual(ctx) {
    if (!ctx.state.arrived) {
      const idx = Math.floor(ctx.now / (115 / ctx.speed)) % WALK_CYCLE.length;
      return { pose: WALK_CYCLE[idx] };
    }
    return { pose: 'sit', breath: Math.sin(ctx.now / 650) * 0.018 };
  },
});

/** 10d. Big Cat Yawn (打大哈欠 — 5-phase: sit -> open wide -> peak quiver + breath -> close -> sleepy blink). */
export const yawnBehavior = defineBehavior({
  id: 'yawn',
  label: '打大哈欠',
  activity: 'yawn',
  tempo: 'restful',
  refractoryMs: 75_000,
  weight(ctx) {
    const isSleepyHour = ctx.bodyClock !== null && (ctx.bodyClock >= 22 || ctx.bodyClock <= 9);
    return 0.28 + ctx.species.temperament.laziness * 0.35 + (isSleepyHour ? 0.22 : 0);
  },
  enter(ctx) {
    ctx.startActivity('yawn', randomRange(3600, 4400), { priority: 1, force: true });
    ctx.state.peaked = false;
    ctx.state.closed = false;
  },
  step(ctx, elapsed, duration) {
    const p = clamp(elapsed / Math.max(1, duration), 0, 1);
    if (p < 0.14) {
      ctx.setSquashTarget(0.96);
    } else if (p < 0.3) {
      const openP = (p - 0.14) / 0.16;
      ctx.setSquashTarget(0.96 + openP * 0.14);
    } else if (p < 0.68) {
      ctx.setSquashTarget(1.1);
      if (!ctx.state.peaked) {
        ctx.state.peaked = true;
        ctx.impulseSquash(0.6);
        ctx.playSound('yawn');
        ctx.emitRawEmote('哈——欠', '#7b8c82');
      }
    } else if (p < 0.84) {
      ctx.setSquashTarget(0.94);
    } else if (!ctx.state.closed) {
      ctx.state.closed = true;
      ctx.setSquashTarget(1);
      ctx.impulseSquash(0.7);
    }
  },
  resolveVisual(ctx, elapsed, duration) {
    const p = clamp(elapsed / Math.max(1, duration), 0, 1);
    if (p < 0.14) return { pose: 'sit', breath: Math.sin(ctx.now / 520) * 0.015 };
    if (p < 0.3) return { pose: 'yawn1' };
    if (p < 0.68) {
      const atPeak = p > 0.38 && p < 0.62;
      return {
        pose: 'yawn2',
        shakeX: atPeak ? Math.sin(ctx.now / 32) * 0.75 : 0,
      };
    }
    if (p < 0.84) return { pose: 'yawn1' };
    return { pose: 'dozy', breath: Math.sin(ctx.now / 650) * 0.022 };
  },
});

/** 10e. Sunbathe Pancake Melt (晒太阳摊猫饼 — cozy 26~40s pancake melt with fixed entry/exit, interruptible anytime). */
export const sunbatheBehavior = defineBehavior({
  id: 'sunbathe',
  label: '晒猫饼',
  activity: 'sunbathe',
  tempo: 'restful',
  refractoryMs: 120_000,
  weight(ctx) {
    const isSunnyHour = ctx.hour !== null && ctx.hour >= 9 && ctx.hour <= 16;
    return 0.25 + ctx.species.temperament.laziness * 0.4 + (isSunnyHour ? 0.3 : 0);
  },
  enter(ctx) {
    ctx.startActivity('sunbathe', randomRange(26000, 40000), { priority: 1, force: true });
    ctx.state.nextSparkleAt = ctx.now + 1100;
    ctx.state.woke = false;
  },
  step(ctx, elapsed, duration) {
    const enterMs = Math.min(650, duration * 0.14);
    const exitMs = Math.min(800, duration * 0.14);
    if (elapsed < enterMs) {
      ctx.setSquashTarget(1 - (elapsed / Math.max(1, enterMs)) * 0.14);
    } else if (elapsed < duration - exitMs) {
      ctx.setSquashTarget(0.86);
      if (ctx.now >= ((ctx.state.nextSparkleAt as number) || 0)) {
        ctx.state.nextSparkleAt = ctx.now + randomRange(5500, 9500) / ctx.speed;
        ctx.emitRawEmote('☀ ✦', '#e5a93c');
      }
    } else if (!ctx.state.woke) {
      ctx.state.woke = true;
      ctx.setSquashTarget(1);
      ctx.impulseSquash(0.8);
    }
  },
  resolveVisual(ctx, elapsed, duration) {
    const enterMs = Math.min(650, duration * 0.14);
    const exitMs = Math.min(800, duration * 0.14);
    if (elapsed < enterMs) return { pose: 'loaf', breath: Math.sin(ctx.now / 650) * 0.02 };
    if (elapsed < duration - exitMs) {
      // Mostly peaceful melted pancake, with a slow 4-stage lazy tail wave (low -> curl -> mid -> sway -> mid -> curl -> low)
      const bodyElapsed = elapsed - enterMs;
      const cycleMs = 6000 / ctx.speed;
      const phase = (bodyElapsed % cycleMs) / cycleMs;
      let pose: PetPose = 'sunbathe1';
      if (phase >= 0.56 && phase < 0.63) pose = 'sunbathe3';
      else if (phase >= 0.63 && phase < 0.71) pose = 'sunbathe2';
      else if (phase >= 0.71 && phase < 0.8) pose = 'sunbathe4';
      else if (phase >= 0.8 && phase < 0.88) pose = 'sunbathe2';
      else if (phase >= 0.88 && phase < 0.95) pose = 'sunbathe3';
      return {
        pose,
        breath: Math.sin(ctx.now / 1050) * 0.032,
      };
    }
    if (elapsed < duration - exitMs * 0.4) {
      return { pose: 'dozy', breath: Math.sin(ctx.now / 680) * 0.02 };
    }
    return { pose: 'loaf', breath: Math.sin(ctx.now / 650) * 0.018 };
  },
});

/** 10f. Big Cat Sneeze (打喷嚏 — unhurried 4-phase: slow inhale scrunch -> deep held breath quiver -> explosive ACHOO lunge -> sheepish sniffle). */
export const sneezeBehavior = defineBehavior({
  id: 'sneeze',
  label: '打喷嚏',
  activity: 'sneeze',
  refractoryMs: 150_000,
  weight(ctx) {
    return 0.22 + ctx.species.temperament.chaos * 0.22;
  },
  enter(ctx) {
    ctx.startActivity('sneeze', 3600, { priority: 2, force: true });
    ctx.state.inhale2 = false;
    ctx.state.sneezed = false;
    ctx.state.recovered = false;
    ctx.setSquashTarget(1.08);
    ctx.emitRawEmote('啊…', '#6b7a72');
  },
  step(ctx, elapsed) {
    if (elapsed >= 900 && !ctx.state.inhale2) {
      ctx.state.inhale2 = true;
      ctx.setSquashTarget(1.16);
      ctx.emitRawEmote('啊…啊…', '#6b7a72');
    } else if (elapsed >= 1800 && !ctx.state.sneezed) {
      ctx.state.sneezed = true;
      ctx.setSquashTarget(0.84);
      ctx.impulseSquash(-2.2);
      ctx.impulseHop(-165);
      ctx.emitDust(1.0);
      ctx.playSound('sneeze');
      ctx.emitRawEmote('阿嚏!', '#d96b43');
    } else if (elapsed >= 2600 && !ctx.state.recovered) {
      ctx.state.recovered = true;
      ctx.setSquashTarget(1);
      ctx.impulseSquash(0.7);
      ctx.emitRawEmote('吸溜…', '#588976');
    }
  },
  resolveVisual(ctx, elapsed) {
    if (elapsed < 900) {
      return { pose: 'sneeze1', shakeX: Math.sin(ctx.now / 54) * 0.5 };
    }
    if (elapsed < 1800) {
      return { pose: 'sneeze2', shakeX: Math.sin(ctx.now / 32) * 1.15 };
    }
    if (elapsed < 2600) {
      return { pose: 'sneeze3', shakeX: Math.sin(ctx.now / 26) * 1.0 };
    }
    return { pose: 'sit', breath: Math.sin(ctx.now / 520) * 0.016 };
  },
});

/** 10g. Cozy Fur-Ball Curl (蜷成毛球 — deep multi-minute 3~6 min cinnamon-roll nap; gently recovers energy & only sometimes wakes on disturbance). */
export const curlBallBehavior = defineBehavior({
  id: 'curl-ball',
  label: '蜷成毛球',
  activity: 'curl-ball',
  tempo: 'restful',
  refractoryMs: 120_000,
  weight(ctx) {
    const isCozyHour = ctx.bodyClock !== null && (ctx.bodyClock >= 20 || ctx.bodyClock <= 8);
    // A multi-minute deep nap is for when it is actually tired, not right after waking up
    const sleepiness = clamp(1.6 - ctx.mood.energy * 1.3, 0.25, 1.2);
    return (0.24 + ctx.species.temperament.laziness * 0.45 + (isCozyHour ? 0.28 : 0)) * sleepiness;
  },
  enter(ctx) {
    ctx.startActivity('curl-ball', randomRange(180_000, 360_000), { priority: 1, force: true });
    ctx.state.nextNoteAt = ctx.now + 2400;
    ctx.state.unrolled = false;
  },
  step(ctx, elapsed, duration) {
    const enterMs = Math.min(720, duration * 0.14);
    const exitMs = Math.min(850, duration * 0.14);
    if (elapsed < enterMs) {
      ctx.setSquashTarget(1 - (elapsed / Math.max(1, enterMs)) * 0.08);
    } else if (elapsed < duration - exitMs) {
      ctx.setSquashTarget(0.92);
      if (ctx.now >= ((ctx.state.nextNoteAt as number) || 0)) {
        ctx.state.nextNoteAt = ctx.now + randomRange(18_000, 32_000) / ctx.speed;
        ctx.emitRawEmote(Math.random() < 0.5 ? '呼噜…' : 'zzZ', '#7b8c82');
      }
    } else if (!ctx.state.unrolled) {
      ctx.state.unrolled = true;
      ctx.setSquashTarget(1);
      ctx.impulseSquash(0.75);
    }
  },
  resolveVisual(ctx, elapsed, duration) {
    const enterMs = Math.min(720, duration * 0.14);
    const exitMs = Math.min(850, duration * 0.14);
    if (elapsed < enterMs) return { pose: 'loaf', breath: Math.sin(ctx.now / 620) * 0.018 };
    if (elapsed < duration - exitMs) {
      const bodyElapsed = elapsed - enterMs;
      const cycleMs = 7800 / ctx.speed;
      const phase = (bodyElapsed % cycleMs) / cycleMs;
      let pose: PetPose = 'curl1';
      if (phase >= 0.42 && phase < 0.58) pose = 'curl2';
      else if (phase >= 0.72 && phase < 0.88) pose = 'curl3';
      return { pose, breath: Math.sin(ctx.now / 1200) * 0.036 };
    }
    return { pose: 'dozy', breath: Math.sin(ctx.now / 680) * 0.02 };
  },
});

/** 12. Sit & Rest defaults. */
export const sitBehavior = defineBehavior({
  id: 'sit',
  label: '端坐发呆',
  activity: 'sit',
  refractoryMs: 18_000,
  weight: () => 0.75,
  enter(ctx) {
    ctx.startActivity('sit', randomRange(10000, 18000), { force: true });
  },
});

export const restBehavior = defineBehavior({
  id: 'rest',
  label: '揣手趴着',
  activity: 'rest',
  tempo: 'restful',
  refractoryMs: 18_000,
  weight(ctx) {
    return 0.9 + ctx.species.temperament.laziness * 0.7;
  },
  enter(ctx) {
    ctx.startActivity('rest', randomRange(12000, 24000), { force: true });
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
  shakeOffBehavior,
  scratchEarBehavior,
  yawnBehavior,
  sunbatheBehavior,
  sneezeBehavior,
  curlBallBehavior,
  seekAttentionBehavior,
  sitBehavior,
  restBehavior,
];
