import { defineBehavior } from '../behaviors/registry';
import { clamp, randomRange } from '../core/spring';
import { composeGrid, type PixelLayer } from '../render/pixel-composer';
import { createQuadrupedKit, type QuadrupedHeadSet } from '../render/quadruped-kit';
import type {
  EyeAnchor,
  PetPalette,
  PetPose,
  PetSkinDefinition,
  PetSpeciesDefinition,
  PixelGrid,
  PropHandle,
} from '../types';
import { createEmotes, definePet, defineSkin } from './registry';

/**
 * Second built-in species: Dog.
 * Supports 3 orthogonal coat skins ('golden', 'tricolor', 'cream') with genuinely
 * dog-specific silhouettes (short stubby legs, sploot loaf, play-bow crouch/stretch,
 * panting walk, ear-scratch groom, droopy-ear sulk, nose-boop nudge) and unique
 * gameplay (fetching toys to cursor, 3-tap happy-spin, tail-chase, instant belly).
 */
interface DogHeadSet extends QuadrupedHeadSet {
  /** Open attentive eyes + happy pink panting tongue! */
  pant: PixelGrid;
  /** Droopy floppy puppy ears for sleep / sulk. */
  flop: PixelGrid;
  /** Barking face with open mouth. */
  bark: PixelGrid;
}

function makeDogHead(pupilColor = '#261d19', eyeToken = 'e'): DogHeadSet {
  const e = eyeToken;
  return {
    open: [
      '.ooo.....ooo.',
      'opllo...ollpo',
      'olploo.oolplo',
      'oolllcccllloo',
      'ollllcccllllo',
      'olllccccccllo',
      'occccceccccco',
      '.occccecccco.',
      '..occccccco..',
      '...ooooooo...',
    ],
    pant: [
      '.ooo.....ooo.',
      'opllo...ollpo',
      'olploo.oolplo',
      'oolllcccllloo',
      'ollllcccllllo',
      'olllccccccllo',
      'occccceccccco',
      '.occcpepccco.',
      '..occcppcco..',
      '...ooooooo...',
    ],
    alert: [
      'ooo.......ooo',
      'opllo...ollpo',
      'olploo.oolplo',
      'oolllcccllloo',
      'ollllcccllllo',
      'olllccccccllo',
      'occccceccccco',
      '.occcpepccco.',
      '..occcppcco..',
      '...ooooooo...',
    ],
    blink: [
      '.ooo.....ooo.',
      'opllo...ollpo',
      'olploo.oolplo',
      'oolllcccllloo',
      'ollllcccllllo',
      `oll${e}${e}ccc${e}${e}llo`,
      'occccceccccco',
      '.occccecccco.',
      '..occccccco..',
      '...ooooooo...',
    ],
    happy: [
      '.ooo.....ooo.',
      'opllo...ollpo',
      'olploo.oolplo',
      'oolllcccllloo',
      `oll${e}lccll${e}llo`,
      `ol${e}l${e}ccc${e}l${e}lo`,
      'occccceccccco',
      '.occcpepccco.',
      '..occcppcco..',
      '...ooooooo...',
    ],
    dozy: [
      '.ooo.....ooo.',
      'opllo...ollpo',
      'olploo.oolplo',
      'oolllcccllloo',
      'ollllcccllllo',
      `oll${e}${e}ccc${e}${e}llo`,
      'occccceccccco',
      '.occccecccco.',
      '..occccccco..',
      '...ooooooo...',
    ],
    sleep: [
      '.............',
      '..ooo...ooo..',
      'oollooooolloo',
      'oplllccclllpo',
      'oolllcccllloo',
      `oll${e}${e}ccc${e}${e}llo`,
      'occccceccccco',
      '.occccecccco.',
      '..occccccco..',
      '...ooooooo...',
    ],
    flop: [
      '.............',
      '..ooooooooo..',
      'oolllcccllloo',
      'oplllccclllpo',
      'oolllcccllloo',
      'olllccccccllo',
      'occccceccccco',
      '.occccecccco.',
      '..occccccco..',
      '...ooooooo...',
    ],
    angry: [
      '.............',
      'ooo.......ooo',
      'oplloo.oollpo',
      'oolllcccllloo',
      `oll${e}lccll${e}llo`,
      `oll${e}${e}ccc${e}${e}llo`,
      'occccceccccco',
      '.occcpepccco.',
      '..occcppcco..',
      '...ooooooo...',
    ],
    bark: [
      'ooo.......ooo',
      'opllo...ollpo',
      'olploo.oolplo',
      'oolllcccllloo',
      `oll${e}lccll${e}llo`,
      `oll${e}${e}ccc${e}${e}llo`,
      'occccceccccco',
      '.occeeppecco.',
      '..occeeecco..',
      '...ooooooo...',
    ],
    dizzy: [
      '.ooo.....ooo.',
      'opllo...ollpo',
      'olploo.oolplo',
      'oolllcccllloo',
      `ol${e}l${e}ccc${e}l${e}lo`,
      `oll${e}lccll${e}llo`,
      'occccceccccco',
      '.occcpepccco.',
      '..occcppcco..',
      '...ooooooo...',
    ],
    eyeAnchors: [
      { x: 3, y: 4.5, width: 1.8, height: 1.8, pupilColor, sparkleColor: '#ffffff' },
      { x: 8, y: 4.5, width: 1.8, height: 1.8, pupilColor, sparkleColor: '#ffffff' },
    ],
  };
}

const DOG_W = 32;
const DOG_H = 18;
const DOG_FAR_RECOLOR: Readonly<Record<string, string>> = { c: 'r', l: 'f' };

const DOG_LONG_BODY: PixelGrid = [
  '..oooooooooooo..',
  '.olllmmmmmmlllo.',
  'olllmmmmmmmmlllo',
  'occllllllllllrro',
  'occcclllllllrrro',
  '.occccccccrrrro.',
  '..oooooooooooo..',
];

const DOG_SPLOOT_BODY: PixelGrid = [
  '..oooooooooooo..',
  '.olllmmmmmmlllo.',
  'olllmmmmmmmmlllo',
  'occllllllllllrro',
  'occcclllllllrrro',
  'occcccccccccrrro',
  '.oooooooooooooo.',
];

const DOG_SIT_BODY: PixelGrid = [
  '...oooooo...',
  '..ollllllo..',
  '.occllmmloo.',
  '.occllmmmro.',
  'occcllmmmrro',
  'occcclllrrro',
  'occcclllrrro',
  'occcccllrrro',
  '.oooooooooo.',
];

const DOG_PLAYBOW_BODY: PixelGrid = [
  '........oooooo..',
  '.......olmmmmlo.',
  '......olmmmmmlro',
  '....oolllllllrro',
  '..oolllllllllrro',
  '.occccllllllrro.',
  'occccccclllooo..',
  '.oooooooooo.....',
];

const DOG_BELLY_BODY: PixelGrid = [
  '..oooooooooooo..',
  '.occcccccccccco.',
  'occccccccccccllo',
  'olccccccccmmlllo',
  'olllllmmmmmllrro',
  '.orrrrrrrrrrrro.',
  '..oooooooooooo..',
];

// Stubby 3px-tall dog drumstick legs (facing left)
const STUB_STAND: PixelGrid = ['oco', 'oco', 'ooo'];
const STUB_FWD: PixelGrid = ['.oco', 'oco.', 'ooo.'];
const STUB_BACK: PixelGrid = ['oco.', '.oco', '.ooo'];
const STUB_LIFT: PixelGrid = ['oco', 'ooo'];
const STUB_UP: PixelGrid = ['.oo.', 'ocpo', 'oco.', '.oo.'];

// Sploot drumsticks (front paws tucked forward + back drumsticks kicked straight behind!)
const SPLOOT_FRONT: PixelGrid = ['.ooo', 'occo', 'oooo'];
const SPLOOT_HIND: PixelGrid = ['.ooo.', 'olcco', 'ocpco', 'ooooo'];
const PLAYBOW_FRONT: PixelGrid = ['.oooo', 'occco', 'ooooo'];
const SCRATCH_HIND: PixelGrid = ['.oo.', 'ocpo', 'olo.', 'oco.', '.oo.'];

const DOG_TAILS = {
  up: ['........', '........', '........', '........', '..ooo...', '.occco..', 'olccco..', 'olllo...', 'ooo.....', '........'],
  mid: ['........', '........', '........', '..ooo...', '.occco..', '.olccco.', 'olllo...', 'ooo.....', '........', '........'],
  sway: ['........', '........', '........', '...ooo..', '..occco.', '.olccco.', 'olllo...', 'ooo.....', '........', '........'],
  curl: ['........', '........', '........', '........', '...ooo..', '..occco.', '.olccco.', 'olllo...', 'ooo.....', '........'],
  low: ['........', '..ooo...', '.olcco..', '..ooo...', '........'],
  puff: ['........', '........', '........', '........', '..oooo..', '.occcco.', 'olcccco.', 'ollllo..', 'oooo....', '........'],
};

function shiftDogAnchors(anchors: readonly EyeAnchor[], ox: number, oy: number): EyeAnchor[] {
  return anchors.map(a => ({ ...a, x: a.x + ox, y: a.y + oy }));
}

function buildDogSkin(id: string, name: string, palette: PetPalette, pupilColor = '#261d19'): PetSkinDefinition {
  const head = makeDogHead(pupilColor);
  const k = createQuadrupedKit({
    head,
    bodies: {
      stand: DOG_LONG_BODY,
      loaf: DOG_SPLOOT_BODY,
      sit: DOG_SIT_BODY,
      belly: DOG_BELLY_BODY,
    },
    tails: DOG_TAILS,
  });

  const stub = (grid: PixelGrid, x: number, y: number, far = false): PixelLayer =>
    far ? { grid, x, y, recolor: DOG_FAR_RECOLOR } : { grid, x, y };

  const makeDogStand = (opts: {
    headGrid?: PixelGrid;
    headX?: number;
    headY?: number;
    bodyY?: number;
    tail?: PixelGrid;
    tailY?: number;
    frontNear?: PixelGrid;
    frontFar?: PixelGrid;
    backNear?: PixelGrid;
    backFar?: PixelGrid;
    fnDx?: number;
    ffDx?: number;
    bnDx?: number;
    bfDx?: number;
    fnDy?: number;
    ffDy?: number;
    bnDy?: number;
    bfDy?: number;
  } = {}): PixelGrid => {
    const by = opts.bodyY ?? 9;
    const hy = opts.headY ?? 5;
    const ly = 15;
    return composeGrid(DOG_W, DOG_H, [
      { grid: opts.tail ?? DOG_TAILS.up, x: 25, y: opts.tailY ?? (by - 4) },
      stub(opts.frontFar ?? STUB_STAND, 14 + (opts.ffDx ?? 0), ly + (opts.ffDy ?? 0), true),
      stub(opts.backFar ?? STUB_STAND, 23 + (opts.bfDx ?? 0), ly + (opts.bfDy ?? 0), true),
      { grid: DOG_LONG_BODY, x: 11, y: by },
      stub(opts.frontNear ?? STUB_STAND, 11 + (opts.fnDx ?? 0), ly + (opts.fnDy ?? 0), false),
      stub(opts.backNear ?? STUB_STAND, 20 + (opts.bnDx ?? 0), ly + (opts.bnDy ?? 0), false),
      { grid: opts.headGrid ?? head.open, x: opts.headX ?? 2, y: hy },
    ]);
  };

  // Dog-specific silhouette overrides (automatically shared by all 3 Dog skins!)
  const customFrames: Partial<Record<PetPose, PixelGrid>> = {
    // Low-rider short-legged stand / blink / alert / happy
    stand: makeDogStand({ headGrid: head.open }),
    blink: makeDogStand({ headGrid: head.blink }),
    alert: makeDogStand({ headGrid: head.alert, headY: 4, tail: DOG_TAILS.sway, tailY: 3 }),
    happy: makeDogStand({ headGrid: head.happy, bodyY: 8, headY: 4, tail: DOG_TAILS.sway, tailY: 3 }),

    // Smooth 6-frame stubby-leg Dog trot (panting smile + wagging nub tail!)
    walk1: makeDogStand({
      headGrid: head.pant,
      frontNear: STUB_FWD,
      fnDx: -1,
      backFar: STUB_LIFT,
      bfDx: -1,
      frontFar: STUB_BACK,
      backNear: STUB_BACK,
      tail: DOG_TAILS.up,
    }),
    walk2: makeDogStand({
      headGrid: head.pant,
      bodyY: 8,
      headY: 4,
      frontNear: STUB_STAND,
      frontFar: STUB_LIFT,
      backNear: STUB_LIFT,
      backFar: STUB_FWD,
      bfDx: -1,
      tail: DOG_TAILS.up,
      tailY: 3,
    }),
    walk3: makeDogStand({
      headGrid: head.pant,
      frontNear: STUB_BACK,
      frontFar: STUB_FWD,
      ffDx: -1,
      backNear: STUB_LIFT,
      bnDx: -1,
      backFar: STUB_STAND,
      tail: DOG_TAILS.sway,
    }),
    walk4: makeDogStand({
      headGrid: head.pant,
      frontNear: STUB_BACK,
      frontFar: STUB_STAND,
      backNear: STUB_FWD,
      bnDx: -1,
      backFar: STUB_BACK,
      tail: DOG_TAILS.sway,
    }),
    walk5: makeDogStand({
      headGrid: head.pant,
      bodyY: 8,
      headY: 4,
      frontNear: STUB_LIFT,
      frontFar: STUB_BACK,
      backNear: STUB_STAND,
      backFar: STUB_LIFT,
      tail: DOG_TAILS.sway,
      tailY: 3,
    }),
    walk6: makeDogStand({
      headGrid: head.pant,
      frontNear: STUB_LIFT,
      fnDx: -1,
      frontFar: STUB_LIFT,
      backNear: STUB_BACK,
      backFar: STUB_FWD,
      bfDx: -1,
      tail: DOG_TAILS.up,
    }),

    // Signature Dog Sploot! Hind drumsticks kicked flat behind the fluffy peach butt
    loaf: composeGrid(DOG_W, DOG_H, [
      { grid: DOG_TAILS.up, x: 24, y: 7 },
      { grid: SPLOOT_HIND, x: 25, y: 14 },
      { grid: SPLOOT_FRONT, x: 7, y: 15 },
      { grid: DOG_SPLOOT_BODY, x: 10, y: 11 },
      { grid: head.open, x: 1, y: 8 },
    ]),
    dozy: composeGrid(DOG_W, DOG_H, [
      { grid: DOG_TAILS.low, x: 24, y: 12 },
      { grid: SPLOOT_HIND, x: 25, y: 14 },
      { grid: SPLOOT_FRONT, x: 7, y: 15 },
      { grid: DOG_SPLOOT_BODY, x: 10, y: 11 },
      { grid: head.dozy, x: 1, y: 8 },
    ]),
    sleep: composeGrid(DOG_W, DOG_H, [
      { grid: DOG_TAILS.low, x: 25, y: 13 },
      { grid: SPLOOT_HIND, x: 25, y: 14 },
      { grid: SPLOOT_FRONT, x: 7, y: 15 },
      { grid: DOG_SPLOOT_BODY, x: 10, y: 11 },
      { grid: head.sleep, x: 2, y: 9 },
    ]),

    // Classic Dog Play-Bow: chest down low, peach butt high in the air!
    crouch: composeGrid(DOG_W, DOG_H, [
      { grid: DOG_TAILS.sway, x: 24, y: 5 },
      stub(STUB_STAND, 23, 15, true),
      { grid: PLAYBOW_FRONT, x: 6, y: 15 },
      { grid: DOG_PLAYBOW_BODY, x: 10, y: 8 },
      stub(STUB_STAND, 20, 15, false),
      { grid: head.pant, x: 1, y: 8 },
    ]),
    stretch: composeGrid(DOG_W, DOG_H, [
      { grid: DOG_TAILS.up, x: 24, y: 5 },
      stub(STUB_STAND, 23, 15, true),
      { grid: PLAYBOW_FRONT, x: 6, y: 15 },
      { grid: DOG_PLAYBOW_BODY, x: 10, y: 8 },
      stub(STUB_STAND, 20, 15, false),
      { grid: head.happy, x: 1, y: 8 },
    ]),
    pounce: composeGrid(DOG_W, DOG_H, [
      { grid: DOG_TAILS.sway, x: 23, y: 3 },
      stub(STUB_BACK, 22, 14, true),
      { grid: PLAYBOW_FRONT, x: 4, y: 13 },
      { grid: DOG_PLAYBOW_BODY, x: 9, y: 6 },
      stub(STUB_BACK, 19, 14, false),
      { grid: head.alert, x: 0, y: 5 },
    ]),

    // Doggy Sit & Droopy-Ear Puppy Sulk
    sit: composeGrid(DOG_W, DOG_H, [
      { grid: DOG_TAILS.low, x: 23, y: 13 },
      { grid: DOG_SIT_BODY, x: 12, y: 9 },
      stub(STUB_STAND, 14, 15, true),
      stub(STUB_STAND, 11, 15, false),
      { grid: head.pant, x: 5, y: 2 },
    ]),
    sulk: composeGrid(DOG_W, DOG_H, [
      { grid: DOG_TAILS.low, x: 23, y: 13 },
      { grid: DOG_SIT_BODY, x: 12, y: 9 },
      stub(STUB_STAND, 14, 15, true),
      stub(STUB_STAND, 11, 15, false),
      { grid: head.flop, x: 5, y: 3 },
    ]),

    // Doggy Ear-Scratch (lifts hind stubby leg behind ear instead of cat paw-lick!)
    groom: composeGrid(DOG_W, DOG_H, [
      { grid: DOG_TAILS.low, x: 23, y: 13 },
      { grid: DOG_SIT_BODY, x: 12, y: 9 },
      stub(STUB_STAND, 14, 15, true),
      { grid: head.happy, x: 4, y: 3 },
      { grid: SCRATCH_HIND, x: 11, y: 11 },
    ]),

    // Nose Boop / Enthusiastic Nudge (instead of cat claw swat!)
    swat: makeDogStand({
      headGrid: head.alert,
      headX: 1,
      headY: 6,
      bodyY: 9,
      frontNear: STUB_FWD,
      backNear: STUB_BACK,
      tail: DOG_TAILS.sway,
      tailY: 5,
    }),

    // Wide-legged Dog Barking Stance (instead of cat arched back!)
    angry: makeDogStand({
      headGrid: head.bark,
      headX: 1,
      headY: 6,
      bodyY: 9,
      frontNear: STUB_FWD,
      fnDx: -1,
      frontFar: STUB_FWD,
      ffDx: -1,
      backNear: STUB_BACK,
      backFar: STUB_BACK,
      tail: DOG_TAILS.puff,
      tailY: 3,
    }),

    // Stubby-paw Belly Rub (always smiling!)
    belly: composeGrid(DOG_W, DOG_H, [
      { grid: DOG_TAILS.low, x: 25, y: 13 },
      stub(STUB_UP, 15, 8, true),
      stub(STUB_UP, 22, 8, true),
      { grid: DOG_BELLY_BODY, x: 11, y: 11 },
      stub(STUB_UP, 12, 9, false),
      stub(STUB_UP, 20, 9, false),
      { grid: head.happy, x: 1, y: 9, flipY: true },
    ]),

    // Happy munching with stubby legs
    eat: makeDogStand({
      headGrid: head.happy,
      headX: 1,
      headY: 8,
      bodyY: 10,
      tail: DOG_TAILS.sway,
      tailY: 4,
    }),

    // Peek over edge with stubby legs
    peek: makeDogStand({
      headGrid: head.open,
      headX: 0,
      headY: 7,
      bodyY: 10,
      backNear: STUB_BACK,
      backFar: STUB_BACK,
      tail: DOG_TAILS.up,
      tailY: 4,
    }),
  };

  const downAnchors = head.eyeAnchors.map(a => ({ ...a, y: a.y + 0.7 }));
  const customEyeAnchors: Partial<Record<PetPose, readonly EyeAnchor[]>> = {
    ...k.eyeAnchors,
    stand: shiftDogAnchors(head.eyeAnchors, 2, 5),
    alert: shiftDogAnchors(head.eyeAnchors, 2, 4),
    walk1: shiftDogAnchors(head.eyeAnchors, 2, 5),
    walk2: shiftDogAnchors(head.eyeAnchors, 2, 4),
    walk3: shiftDogAnchors(head.eyeAnchors, 2, 5),
    walk4: shiftDogAnchors(head.eyeAnchors, 2, 5),
    walk5: shiftDogAnchors(head.eyeAnchors, 2, 4),
    walk6: shiftDogAnchors(head.eyeAnchors, 2, 5),
    loaf: shiftDogAnchors(head.eyeAnchors, 1, 8),
    crouch: shiftDogAnchors(head.eyeAnchors, 1, 8),
    pounce: shiftDogAnchors(head.eyeAnchors, 0, 5),
    sit: shiftDogAnchors(head.eyeAnchors, 5, 2),
    sulk: shiftDogAnchors(head.eyeAnchors, 5, 3),
    swat: shiftDogAnchors(head.eyeAnchors, 1, 6),
    peek: shiftDogAnchors(downAnchors, 0, 7),
  };

  return defineSkin({
    id,
    name,
    palette,
    frames: { ...k.frames, ...customFrames } as Record<PetPose, PixelGrid>,
    eyeAnchors: customEyeAnchors,
  });
}

export const dogGoldenSkin = buildDogSkin('golden', '经典黄白', {
  o: '#3c291f',
  l: '#e39a4b',
  m: '#c97b32',
  r: '#b86c29',
  f: '#a25c22',
  c: '#fff7eb',
  p: '#ef868b',
  e: '#261d19',
  w: '#ffffff',
});

export const dogTricolorSkin = buildDogSkin('tricolor', '三色黑背', {
  o: '#1c1a1d',
  l: '#d9934c',
  m: '#2f3038', // iconic tricolor black saddle!
  r: '#25262e',
  f: '#8f5a2b',
  c: '#fff9f0',
  p: '#ef868b',
  e: '#1c1a1d',
  w: '#ffffff',
});

export const dogCreamSkin = buildDogSkin('cream', '奶油浅金', {
  o: '#4d3a2c',
  l: '#f1cda0',
  m: '#ddb07a',
  r: '#caa06c',
  f: '#b68c5a',
  c: '#fffdf7',
  p: '#f0979b',
  e: '#30231b',
  w: '#ffffff',
});

export const dogSkins: Readonly<Record<string, PetSkinDefinition>> = Object.freeze({
  golden: dogGoldenSkin,
  tricolor: dogTricolorSkin,
  cream: dogCreamSkin,
});

export type DogSkinId = keyof typeof dogSkins;

/** Dog-exclusive autonomous behavior: spins chasing its own fluffy nub tail until dizzy! */
const tailChaseBehavior = defineBehavior({
  id: 'tail-chase',
  label: '追尾巴转圈',
  activity: 'tail-chase',
  tags: ['play', 'eyes-ahead'],
  weight(ctx) {
    if (ctx.mood.energy < 0.4) return 0;
    return 0.52;
  },
  enter(ctx) {
    ctx.startActivity('tail-chase', 2600, { locked: false, priority: 2, force: true });
    ctx.state.nextFlipAt = ctx.now + 170;
    ctx.state.dizzyPhase = false;
    ctx.impulseHop(-150);
    ctx.emitRawEmote('追尾!', '#d97b3e');
  },
  step(ctx, elapsed) {
    if (elapsed < 1800) {
      if (ctx.now >= ((ctx.state.nextFlipAt as number) || 0)) {
        ctx.state.nextFlipAt = ctx.now + 150;
        ctx.setFacing(ctx.pos.facing === 1 ? -1 : 1);
        ctx.impulseSquash(1.4);
        ctx.emitDust(0.5);
      }
    } else if (!ctx.state.dizzyPhase) {
      ctx.state.dizzyPhase = true;
      ctx.impulseSquash(-1.8);
      ctx.emitRawEmote('眩晕…', '#d97b3e');
    }
  },
  resolveVisual(ctx, elapsed) {
    if (elapsed >= 1800) return { pose: 'dizzy' };
    const idx = Math.floor(ctx.now / 70) % 2;
    return { pose: idx === 0 ? 'walk1' : 'walk3' };
  },
});

export const dog: PetSpeciesDefinition = definePet({
  id: 'dog',
  name: '小狗',
  defaultSkin: 'golden',
  skins: dogSkins,
  profile: {
    summary: '社牛粘人精，捡到球会屁颠屁颠叼给你',
    bio: '这是一只精力溢出、腿短心大的小狗，性格阳光社牛又贪玩——见你就摇屁股贴贴，撸两下秒翻肚皮，扔个球它会欢天喜地叼到你光标脚边邀功，没事还会原地追自己的小短尾追到晕头转向。',
    traits: ['超级社牛', '叼球邀功', '秒翻肚皮', '追尾傻乐'],
  },
  temperament: {
    aloofness: 0.12,
    chaos: 0.48,
    playfulness: 0.95,
    laziness: 0.28,
    pride: 0.15,
  },
  grid: { width: 32, height: 18 },
  pixelSize: 4,
  footBaseline: 18,
  palette: dogGoldenSkin.palette,
  frames: dogGoldenSkin.frames,
  eyeAnchors: dogGoldenSkin.eyeAnchors,
  personality: {
    walkSpeed: 74,
    chaseSpeed: 136,
    jumpSpeed: 560,
    bounce: { stiffness: 360, damping: 11 },
    annoyanceThreshold: 12,
    swatToysOffLedge: true,
    emotes: createEmotes({
      greet: ['汪!', '摇尾!', '♥'],
      purr: ['摇尾+1', '吐舌♪', '♥♥'],
      curious: ['汪?', '嗅嗅'],
      startle: ['汪?!', '惊!'],
      angry: ['汪呜!', '警觉!', '#!'],
      sulk: ['耷耳…', '委屈…', '…'],
      forgive: ['满血!', '复活!', '♥♥'],
      swat: ['顶飞!', '全垒打!', '头槌!'],
      eat: ['吧唧', '炫饭!', '饱食+1'],
      sleep: ['z', 'Zzz'],
      nodOff: ['犯困…', '瘫软…'],
      lateNight: ['深夜模式', '瘫软…', 'Zzz'],
      celebrate: ['WIN!', '★', '撒花!'],
      peerGreet: ['嗅嗅', '摇尾!', '♥'],
      peerSwat: ['轻拱!', '汪!'],
      attention: ['摇尾!', '贴近…', '♥'],
      zoomies: ['冲刺!', '全速!', '狂奔!'],
      safeLand: ['稳!', '弹跳落地'],
      crashLand: ['啪叽!', '晕眩!', '咚!'],
      saveFace: ['原地起立', '无伤!'],
      welcomeBack: ['摇尾!', '发现目标!'],
      bonk: ['咚!', '命中!', '?!'],
      belly: ['翻肚皮!', '求挠!'],
      ledgePeek: ['张望…', '嗅嗅'],
      pokeCursor: ['拱!', '嗅嗅'],
      fetch: ['交货!', '掉落!'],
    }),
  },
  // An activity the dog enters from its interaction hooks: how the core should treat it and what it looks like
  activities: {
    'fetch-prop': { tags: ['play', 'moving'], visual: () => ({ pose: 'walk1' }) },
  },
  behaviors: {
    // Dogs don't do the cat phantom-bug stare; they chase their own nub tail instead!
    disable: ['phantom-hunt'],
    extra: [tailChaseBehavior],
    propApproaches: ['sprint', 'pounce'],
    hooks: {
      // Unique dog interaction #1: 3 rapid taps trigger excited happy-spin instead of annoyance!
      onTap(ctx, recentTapCount) {
        if (ctx.state.__activity === 'belly-trap') {
          // No bear-trap! Dogs LOVE belly taps!
          ctx.impulseSquash(-1.4);
          ctx.adjustAffection(0.08);
          ctx.emitRawEmote('♥♥', '#e07569');
          return true;
        }
        if (recentTapCount === 3) {
          ctx.startActivity('happy-spin', 1100, { locked: true, priority: 3, force: true });
          ctx.state.nextFlipAt = ctx.now + 140;
          ctx.impulseHop(-240);
          ctx.playSound('boing', 1.1);
          ctx.adjustAffection(0.08);
          ctx.emitRawEmote('旋风转!', '#e07569');
          return true;
        }
        return false;
      },

      // Unique dog interaction #2: petting makes the dog instantly roll over for belly rubs!
      onPet(ctx) {
        if (ctx.startActivity('belly-trap', 3600, { locked: false, priority: 2 })) {
          ctx.impulseSquash(-1.5);
          ctx.adjustAffection(0.14);
          ctx.emitEmote('belly', '#e07569');
          return true;
        }
        return false;
      },

      // Unique dog interaction #3: FETCH! Picks toys up and trots them back to your cursor!
      onPropReach(ctx, prop) {
        if (prop.def.kind !== 'toy') return false;
        // Play 2 rounds of fetch, then accidentally launch it off-screen in excitement!
        if (prop.bats >= 2) return false;

        ctx.carryProp(prop);
        const destX = clamp(
          ctx.pointer.x ?? (ctx.currentSurface.left + ctx.currentSurface.right) / 2,
          ctx.currentSurface.left + 20,
          Math.max(ctx.currentSurface.left + 20, ctx.currentSurface.right - 20)
        );
        const targetX = Math.abs(destX - ctx.pos.x) < 60
          ? clamp(ctx.pos.x + (ctx.pos.x > (ctx.currentSurface.left + ctx.currentSurface.right) / 2 ? -140 : 140), ctx.currentSurface.left + 20, ctx.currentSurface.right - 20)
          : destX;
        ctx.startActivity('fetch-prop', 3400, { locked: true, priority: 3, force: true });
        ctx.state.fetchProp = prop;
        ctx.state.fetchDestX = targetX;
        ctx.impulseHop(-160);
        ctx.playSound('boing');
        ctx.emitRawEmote('叼住!', '#e39a4b');
        return true;
      },

      onActivityStep(ctx, activity, elapsed) {
        if (activity === 'happy-spin') {
          if (ctx.now >= ((ctx.state.nextFlipAt as number) || 0)) {
            ctx.state.nextFlipAt = ctx.now + 130;
            ctx.setFacing(ctx.pos.facing === 1 ? -1 : 1);
            ctx.impulseHop(-120);
          }
          return true;
        }

        if (activity === 'fetch-prop') {
          const prop = ctx.state.fetchProp as PropHandle | undefined;
          const destX = (ctx.state.fetchDestX as number) ?? ctx.pos.x;
          if (!prop) {
            ctx.endActivity('sit', 1000);
            return true;
          }
          // Hold the toy right in front of the dog's mouth!
          prop.x = ctx.pos.x + ctx.pos.facing * 32;
          prop.y = ctx.pos.y - 26;
          prop.rotation = ctx.pos.facing * 14;

          const dx = destX - ctx.pos.x;
          if (Math.abs(dx) > 22 && elapsed < 2600) {
            ctx.setFacing(dx > 0 ? 1 : -1);
            const hitEdge = ctx.walkStep(ctx.species.personality.chaseSpeed * 0.92);
            if (!hitEdge) return true;
          }

          // Arrived near user's cursor -> tosses toy gently in front of you & begs for another throw!
          prop.bats += 1;
          ctx.releaseCarriedProp(prop, ctx.pos.facing * randomRange(110, 170), -210);
          ctx.impulseHop(-190);
          ctx.emitEmote('fetch', '#e39a4b');
          ctx.adjustAffection(0.08);
          ctx.endActivity('boing', 650);
          return true;
        }

        return false;
      },

      // Unique dog interaction #4: Goofy crash recovery (bounces up smiling instead of proud cat grooming!)
      onLand(ctx, landing) {
        if (!landing.final || landing.dropHeight <= 110) return false;
        ctx.emitDust(1.6);
        ctx.startActivity('dizzy', 800, { locked: false, priority: 2, force: true });
        ctx.emitEmote('crashLand', '#d97b3e');
        return true;
      },
    },
  },
});

export type DogPoseCheck = PetPose;
