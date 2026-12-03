import { defineBehavior } from '../behaviors/registry';
import { randomRange } from '../core/spring';
import type { PetSpeciesDefinition } from '../types';
import { catSkins, tuxedoCatSkin } from './cat-skins';
import { createEmotes, definePet } from './registry';

/** Cat-exclusive cozy behavior: unhurried 4-phase alternating front-paw kneading ("踩奶") with soft purrs. */
export const kneadBehavior = defineBehavior({
  id: 'knead',
  label: '踩奶',
  activity: 'knead',
  weight(ctx) {
    if (ctx.mood.affection < 0.25) return 0;
    return 0.32 + ctx.mood.affection * 0.45;
  },
  enter(ctx) {
    ctx.startActivity('knead', randomRange(7500, 12000), { priority: 1, force: true });
    ctx.state.nextBeatAt = ctx.now + 760;
    ctx.state.beats = 0;
    ctx.playSound('purr', 0.55);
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
        ctx.playSound('purr', 0.48);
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
  personality: {
    walkSpeed: 44,
    chaseSpeed: 84,
    jumpSpeed: 480,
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
    }),
  },
  behaviors: {
    extra: [kneadBehavior],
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
          ctx.adjustAffection(0.06);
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
