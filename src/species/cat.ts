import { defineBehavior } from '../behaviors/registry';
import { clamp, randomRange } from '../core/spring';
import type { PetPose, PetSpeciesDefinition } from '../types';
import { catSkins, tuxedoCatSkin } from './cat-skins';
import { felineBodyLanguage, felineEthogram, felineVoice } from './feline';
import { createEmotes, definePet } from './registry';

/** Activities the cat brings along (on top of the shared built-in ones). */
export type CatActivity = 'knead' | 'groom' | 'head-bunt' | 'hungry-meow' | 'chatter';

/** Cat-exclusive cozy behavior: unhurried 4-phase alternating front-paw kneading ("踩奶") with soft purrs. */
export const kneadBehavior = defineBehavior({
  id: 'knead',
  label: '踩奶',
  activity: 'knead',
  tags: ['delighted', 'eyes-ahead'],
  relieves: { social: 0.15 },
  refractoryMs: 80_000,
  leadsTo: { 'curl-ball': 3 },
  weight(ctx) {
    if (ctx.mood.affection < 0.25) return 0;
    return 0.32 + ctx.mood.affection * 0.45;
  },
  enter(ctx) {
    ctx.startActivity('knead', randomRange(7500, 12000), { priority: 1, force: true });
    ctx.state.nextBeatAt = ctx.now + 760;
    ctx.state.beats = 0;
    ctx.emitRawEmote('踩踩~', '#e07569');
  },
  step(ctx, elapsed, duration) {
    const enterMs = 450;
    const exitMs = 550;
    if (elapsed < enterMs || elapsed >= duration - exitMs) return;
    const pressPeriod = 760 / ctx.speed;
    if (ctx.now >= ((ctx.state.nextBeatAt as number) || 0)) {
      ctx.state.nextBeatAt = ctx.now + pressPeriod;
      const beats = ((ctx.state.beats as number) || 0) + 1;
      ctx.state.beats = beats;
      ctx.impulseSquash(-0.55);
      if (beats % 3 === 0) {
        ctx.emitRawEmote('♥', '#e07569');
      }
    }
  },
  resolveVisual(ctx, elapsed, duration) {
    const enterMs = Math.min(450, duration * 0.12);
    const exitMs = Math.min(550, duration * 0.12);
    if (elapsed < enterMs) {
      return { pose: 'loaf', breath: Math.sin(ctx.now / 620) * 0.018 };
    }
    if (elapsed >= duration - exitMs) {
      return { pose: 'dozy', breath: Math.sin(ctx.now / 680) * 0.02 };
    }
    const seq: readonly ('knead1' | 'knead2' | 'knead3' | 'knead4')[] = [
      'knead1',
      'knead2',
      'knead3',
      'knead4',
    ];
    const frameMs = 380 / ctx.speed;
    const idx = Math.floor((elapsed - enterMs) / frameMs) % seq.length;
    return {
      pose: seq[idx],
      breath: Math.sin(ctx.now / 680) * 0.022,
    };
  },
});

/**
 * Self-grooming ("舔毛洗脸"): the thing cats spend a third of their waking life on.
 * Driven by the grooming need (which jumps after meals, tumbles and being carried), and doubles as
 * the face-saving "I meant to do that" after a clumsy landing.
 * Rhythm: lick the paw -> wipe over cheek -> wipe past the ear, with little pauses to re-wet the paw.
 */
const GROOM_CYCLE: readonly PetPose[] = [
  'groom',
  'groom',
  'groom2',
  'groom3',
  'groom2',
  'groom3',
  'groom2',
  'groom',
];

export const groomBehavior = defineBehavior({
  id: 'groom',
  label: '舔毛洗脸',
  activity: 'groom',
  tags: ['eyes-ahead'],
  relieves: { grooming: 0.95 },
  refractoryMs: 60_000,
  leadsTo: { rest: 1.6, 'curl-ball': 1.5, sunbathe: 1.5 },
  weight(ctx) {
    return 0.16 + ctx.mood.grooming * 0.5;
  },
  enter(ctx) {
    ctx.startActivity('groom', randomRange(5200, 8400), { priority: 1, force: true });
    ctx.state.nextLickAt = ctx.now + 520;
    ctx.state.finished = false;
    ctx.emitEmote('groom', '#588976');
  },
  step(ctx, elapsed, duration) {
    if (elapsed >= duration - 520) {
      if (!ctx.state.finished) {
        ctx.state.finished = true;
        ctx.impulseSquash(0.6);
        ctx.slowBlink();
      }
      return;
    }
    if (elapsed > 450 && ctx.now >= ((ctx.state.nextLickAt as number) || 0)) {
      ctx.state.nextLickAt = ctx.now + 330 / ctx.speed;
      ctx.impulseSquash(-0.32);
      ctx.playSound('lick', 0.7);
    }
  },
  resolveVisual(ctx, elapsed, duration) {
    if (elapsed < 450 || elapsed >= duration - 520) {
      return { pose: 'sit', breath: Math.sin(ctx.now / 620) * 0.016 };
    }
    const idx = Math.floor((elapsed - 450) / (330 / ctx.speed)) % GROOM_CYCLE.length;
    return {
      pose: GROOM_CYCLE[idx],
      breath: Math.sin(ctx.now / 420) * 0.018,
      tail: { sway: 0.12, swayHz: 0.3 },
    };
  },
});

/**
 * Head bunt ("蹭蹭"): once it trusts you, the cat trots over and rubs its cheek against the cursor,
 * tail straight up and quivering. Scent-marking you as family is the highest feline compliment.
 */
export const headBuntBehavior = defineBehavior({
  id: 'head-bunt',
  label: '蹭蹭',
  activity: 'head-bunt',
  tags: ['delighted', 'watch-cursor'],
  relieves: { social: 0.6 },
  refractoryMs: 55_000,
  leadsTo: { knead: 1.8, 'belly-trap': 1.4 },
  weight(ctx) {
    if (ctx.pointer.x == null || ctx.pointer.y == null || ctx.mood.annoyed > 0.2) return 0;
    if (ctx.mood.affection < 0.3 + ctx.species.temperament.aloofness * 0.25) return 0;
    if (Math.abs(ctx.pointer.x - ctx.pos.x) > 320 || Math.abs(ctx.pointer.y - ctx.pos.y) > 170) return 0;
    return 0.2 + ctx.mood.affection * 0.4 + ctx.mood.social * 0.35;
  },
  enter(ctx) {
    ctx.startActivity('head-bunt', 6200, { priority: 2, force: true });
    const pointerX = ctx.pointer.x ?? ctx.pos.x;
    const side = pointerX >= ctx.pos.x ? 1 : -1;
    // Stop so the cheek (not the middle of the body) meets the hand
    ctx.state.targetX = clamp(pointerX - side * 32, ctx.currentSurface.left, ctx.currentSurface.right);
    ctx.state.side = side;
    ctx.state.startPointerX = pointerX;
    ctx.state.arrivedAt = -1;
    ctx.state.rubs = 0;
    ctx.state.nextRubAt = 0;
  },
  step(ctx, elapsed) {
    const arrivedAt = ctx.state.arrivedAt as number;
    if (arrivedAt < 0) {
      // The hand left before we got there: stop and look mildly offended
      if (ctx.pointer.x != null && Math.abs(ctx.pointer.x - (ctx.state.startPointerX as number)) > 110) {
        ctx.emitRawEmote('?', '#6b7a72');
        ctx.endActivity('sit', 2600);
        return;
      }
      const dx = (ctx.state.targetX as number) - ctx.pos.x;
      if (Math.abs(dx) > 8) {
        ctx.setFacing(dx > 0 ? 1 : -1);
        if (!ctx.walkStep(ctx.species.personality.walkSpeed * 1.15)) return;
      }
      ctx.state.arrivedAt = elapsed;
      ctx.setFacing(ctx.state.side as -1 | 1);
      ctx.playSound('trill', 0.9);
      ctx.emitEmote('bunt', '#e07569');
      ctx.adjustAffection(0.05, 'social');
      return;
    }

    const rubbing = elapsed - arrivedAt;
    if (rubbing > 2500) {
      ctx.slowBlink();
      ctx.endActivity('sit', 3200);
      return;
    }
    if (ctx.now >= ((ctx.state.nextRubAt as number) || 0)) {
      ctx.state.nextRubAt = ctx.now + 560 / ctx.speed;
      const rubs = ((ctx.state.rubs as number) || 0) + 1;
      ctx.state.rubs = rubs;
      ctx.impulseSquash(0.55);
      ctx.lunge(22);
    }
  },
  resolveVisual(ctx, elapsed) {
    const arrivedAt = ctx.state.arrivedAt as number;
    if (arrivedAt < 0) return { pose: 'walk1', tail: { shape: 'mid', quiver: 0.5 } };
    return {
      pose: 'happy',
      breath: Math.sin(ctx.now / 340) * 0.024,
      // Slow lean-in / lean-out of the cheek rub
      shakeX: Math.sin((elapsed - arrivedAt) / 180) * 1.7,
      tail: { shape: 'mid', quiver: 1, sway: 0.1 },
    };
  },
});

/** Hunger has a voice: sits down facing you and meows until the dried fish shows up. */
export const hungryMeowBehavior = defineBehavior({
  id: 'hungry-meow',
  label: '喵喵讨食',
  activity: 'hungry-meow',
  tags: ['watch-cursor'],
  refractoryMs: 38_000,
  weight(ctx) {
    if (ctx.mood.hunger < 0.6 || ctx.mood.annoyed > 0.3) return 0;
    return 0.5 + (ctx.mood.hunger - 0.6) * 5;
  },
  enter(ctx) {
    ctx.startActivity('hungry-meow', 3600, { priority: 1, force: true });
    if (ctx.pointer.x != null && Math.abs(ctx.pointer.x - ctx.pos.x) > 20) {
      ctx.setFacing(ctx.pointer.x > ctx.pos.x ? 1 : -1);
    }
    ctx.state.meows = 0;
    ctx.state.nextMeowAt = ctx.now + 380;
    ctx.state.mouthUntil = 0;
  },
  step(ctx) {
    const meows = (ctx.state.meows as number) || 0;
    const wanted = ctx.mood.hunger > 0.85 ? 3 : 2;
    if (meows < wanted && ctx.now >= ((ctx.state.nextMeowAt as number) || 0)) {
      ctx.state.meows = meows + 1;
      ctx.state.nextMeowAt = ctx.now + 1050;
      ctx.state.mouthUntil = ctx.now + 430;
      ctx.playSound('meow', 0.75 + ctx.mood.hunger * 0.45);
      ctx.emitEmote('hungry', '#d69049');
      ctx.impulseSquash(1.1);
    }
  },
  resolveVisual(ctx) {
    if (ctx.now < ((ctx.state.mouthUntil as number) || 0)) return { pose: 'yawn1' };
    return { pose: 'sit', breath: Math.sin(ctx.now / 560) * 0.018 };
  },
});

/**
 * Chattering ("咔咔咔"): the frustrated jaw-click cats make at prey they can see but cannot reach —
 * here, a cursor fluttering well above their head.
 */
export const chatterBehavior = defineBehavior({
  id: 'chatter',
  label: '对空咔咔',
  activity: 'chatter',
  tags: ['play', 'hunting', 'thrill', 'watch-cursor'],
  tempo: 'active',
  relieves: { boredom: 0.2 },
  refractoryMs: 70_000,
  weight(ctx) {
    if (ctx.pointer.x == null || ctx.pointer.y == null || ctx.pointer.idleMs > 2500) return 0;
    if (ctx.pos.y - ctx.pointer.y < 150 || Math.abs(ctx.pointer.x - ctx.pos.x) > 380) return 0;
    return 0.5 + ctx.species.temperament.playfulness * 0.5 + ctx.mood.boredom * 0.4;
  },
  enter(ctx) {
    ctx.startActivity('chatter', 2700, { priority: 2, force: true });
    if (ctx.pointer.x != null && Math.abs(ctx.pointer.x - ctx.pos.x) > 20) {
      ctx.setFacing(ctx.pointer.x > ctx.pos.x ? 1 : -1);
    }
    ctx.state.nextClickAt = ctx.now + 320;
    ctx.state.said = false;
    ctx.excite(0.4);
  },
  step(ctx, elapsed) {
    const inBurst = (elapsed > 320 && elapsed < 1000) || (elapsed > 1500 && elapsed < 2200);
    if (inBurst && ctx.now >= ((ctx.state.nextClickAt as number) || 0)) {
      ctx.state.nextClickAt = ctx.now + 120;
      ctx.playSound('chirp', 0.6);
      if (!ctx.state.said) {
        ctx.state.said = true;
        ctx.emitEmote('chatter', '#588976');
      }
    }
  },
  resolveVisual(ctx, elapsed) {
    const inBurst = (elapsed > 320 && elapsed < 1000) || (elapsed > 1500 && elapsed < 2200);
    return {
      pose: 'sit',
      shakeX: inBurst ? Math.sin(ctx.now / 20) * 0.7 : 0,
      breath: Math.sin(ctx.now / 300) * 0.012,
      tail: { twitch: 1, sway: 0 },
    };
  },
});

/**
 * Built-in Cat species with decoupled multi-coat skin support!
 * Defaults to the tuxedo cat ("奶牛猫") skin while supporting 8 built-in coats
 * via `<VPet species="cat" skin="tuxedo | orange | calico | siamese-seal | black | silver | ragdoll" />`.
 */
export const catSpecies: PetSpeciesDefinition = definePet({
  id: 'cat',
  name: '奶牛猫',
  defaultSkin: 'tuxedo',
  skins: catSkins,
  profile: {
    summary: '高冷傲娇，但随时可能原地发神经',
    bio: '这是一只总爱霸占卡片顶部的工位小猫，性格高冷傲娇又带点突发神经——平时假装不屑理你，桌边有东西必一巴掌拍下屏幕，偶尔还会毫无征兆地半夜跑酷或对空气出拳，摔跤后死要面子，一定会淡定舔爪假装无事发生。',
    traits: ['高冷傲娇', '突发神经', '手贱拍桌', '死要面子'],
  },
  temperament: {
    aloofness: 0.78,
    chaos: 0.76,
    playfulness: 0.85,
    laziness: 0.62,
    pride: 0.92,
  },
  grid: { width: 32, height: 18 },
  pixelSize: 4,
  footBaseline: 18,
  palette: tuxedoCatSkin.palette,
  frames: tuxedoCatSkin.frames,
  eyeAnchors: tuxedoCatSkin.eyeAnchors,
  rig: tuxedoCatSkin.rig,
  personality: {
    walkSpeed: 44,
    chaseSpeed: 84,
    jumpSpeed: 480,
    gallopSpeed: 112,
    bounce: { stiffness: 310, damping: 12 },
    annoyanceThreshold: 6,
    swatToysOffLedge: true,
    emotes: createEmotes({
      greet: ['♥', '喵~', '瞥一眼'],
      purr: ['呼噜…', 'HP+1', '♥'],
      curious: ['?', '盯…'],
      startle: ['?!', '炸毛!'],
      angry: ['炸毛!', '哈气!', '#!'],
      sulk: ['冷战中', '无视…', '哼'],
      forgive: ['消气', '好感+1', '♥'],
      swat: ['喵拳!', '拍飞!', '暴击!'],
      eat: ['嚼嚼', '干饭!', '饱食+1'],
      sleep: ['z', 'Z'],
      nodOff: ['困意+1', '点头…'],
      lateNight: ['深夜模式', '困意+1', 'Zzz'],
      celebrate: ['CLEAR!', '★', '完美!'],
      peerGreet: ['嗅嗅', '打量…'],
      peerSwat: ['喵拳!', '驱逐!'],
      attention: ['喵?', '蹭蹭', '凝视…'],
      zoomies: ['暴走!', '疾走!', '加速!'],
      phantom: ['虚空索敌', '锁定!', '?'],
      safeLand: ['稳!', '猫步落地'],
      crashLand: ['啪叽!', '眩晕…', 'HP-1'],
      saveFace: ['装作无事', '强行理毛'],
      welcomeBack: ['盯…', '已上线'],
      bonk: ['咚!', '暴击?!', '怒!'],
      belly: ['露肚皮'],
      bellyTrap: ['反击!', '喵拳!'],
      ledgePeek: ['探头…', '俯瞰…'],
      pokeCursor: ['试探', '戳!'],
      hungry: ['饿了喵', '开饭?', '罐罐呢'],
      groom: ['舔舔', '洗脸中'],
      bunt: ['蹭蹭', '♥', '盖章认领'],
      slowBlink: ['眨…', '♥'],
      chatter: ['咔咔咔', '够不着…'],
      dream: ['…', '喵呜…', '梦见小鱼干'],
      dozing: ['呼噜…', '别吵…'],
    }),
  },
  // What makes it a cat rather than "an animal" (see feline.ts): tail and back semantics, purring,
  // the slow blink, its calls, and the grooming-centred daily flow.
  bodyLanguage: felineBodyLanguage,
  voice: felineVoice,
  ethogram: felineEthogram,
  rhythm: 'crepuscular',
  routines: { saveFace: 'groom' },
  behaviors: {
    extra: [kneadBehavior, groomBehavior, headBuntBehavior, hungryMeowBehavior, chatterBehavior],
    propApproaches: ['walk', 'pounce', 'sprint'],
    hooks: {
      onTap(ctx, recentTapCount) {
        if (ctx.state.__activity === 'belly-trap') {
          if (recentTapCount >= 2 && ctx.mood.affection < 0.75) {
            ctx.impulseSquash(2.0);
            ctx.emitSlash(ctx.pos.x + ctx.pos.facing * 26, ctx.pos.y - 34);
            ctx.playSound('swat');
            ctx.emitEmote('bellyTrap', '#c4633e');
            ctx.startActivity('sulk', 2400, { locked: false, priority: 2, force: true });
            return true;
          }
          ctx.impulseSquash(-1.2);
          ctx.playSound('purr');
          ctx.adjustAffection(0.06, 'social');
          ctx.emitRawEmote('♥♥', '#e07569');
          return true;
        }

        if (
          ctx.mood.affection < 0.48 &&
          recentTapCount === 1 &&
          Math.random() < ctx.species.temperament.aloofness * 0.32
        ) {
          ctx.setFacing(ctx.pos.facing === 1 ? -1 : 1);
          ctx.impulseSquash(1.2);
          ctx.emitEmote('sulk', '#6b7a72');
          ctx.startActivity('sulk', 2200, { locked: false, priority: 2, force: true });
          return true;
        }
        return false;
      },
    },
  },
});
