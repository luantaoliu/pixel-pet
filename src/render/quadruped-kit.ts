import type { EyeAnchor, PetPalette, PetPose, PixelGrid } from '../types';
import { composeGrid, type PixelLayer } from './pixel-composer';

/**
 * Reusable chibi quadruped sprite kit (32x18 logical grid, facing left).
 * Automatically generates all 29 poses (22 core + 7 expressive extended poses)
 * from a compact head/tail/palette definition.
 */
export interface QuadrupedHeadSet {
  /** Base attentive head without pupils (dynamic eye tracking draws them). */
  open: PixelGrid;
  /** Closed eyes (blink / calm). */
  blink: PixelGrid;
  /** Happy smiling ^ ^ eyes. */
  happy: PixelGrid;
  /** Half-lidded drowsy / bliss eyes. */
  dozy: PixelGrid;
  /** Wide alert / surprised head (e.g. startled / held / pounce / bipedal). */
  alert: PixelGrid;
  /** Angry furrowed brows + flattened ears. */
  angry: PixelGrid;
  /** Sleeping peaceful head. */
  sleep: PixelGrid;
  /** Optional dizzy X_X head after a high fall splat (defaults to blink). */
  dizzy?: PixelGrid;
  /** Eye anchor positions relative to head top-left (x, y). */
  eyeAnchors: readonly EyeAnchor[];
}

export interface QuadrupedTailSet {
  /** Normal curved upright tail (8x10). */
  up: PixelGrid;
  /** Swaying tail variant (8x10). */
  sway: PixelGrid;
  /** Low curled tail for sitting / sleeping (8x5). */
  low: PixelGrid;
  /** Puffed bottle-brush tail for angry pose (8x10). */
  puff: PixelGrid;
}

export interface QuadrupedBodyOverrides {
  stand?: PixelGrid;
  loaf?: PixelGrid;
  sit?: PixelGrid;
  sleep?: PixelGrid;
  angry?: PixelGrid;
  stretch?: PixelGrid;
  belly?: PixelGrid;
}

export interface QuadrupedKitInput {
  head: QuadrupedHeadSet;
  tails: QuadrupedTailSet;
  bodies?: QuadrupedBodyOverrides;
  /** Optional coat remapping for legs (e.g. dark pointed socks on Siamese cats). */
  legRecolor?: {
    near?: Readonly<Record<string, string>>;
    far?: Readonly<Record<string, string>>;
  };
}

export interface QuadrupedKitOutput {
  grid: { width: number; height: number };
  footBaseline: number;
  frames: Record<PetPose, PixelGrid>;
  eyeAnchors: Partial<Record<PetPose, readonly EyeAnchor[]>>;
}

const W = 32;
const H = 18;

const DEFAULT_BODIES: Required<QuadrupedBodyOverrides> = {
  stand: [
    '..ooooooooooo..',
    '.olllmlllmlllo.',
    'ollllmlllmllllo',
    'olllllllllllrmo',
    'ollllllllllrrro',
    '.occcccrrrrrro.',
    '..ooooooooooo..',
  ],
  loaf: [
    '..ooooooooooo..',
    '.olllmlllmlllo.',
    'ollllmlllmllllo',
    'olllllllllllrmo',
    'ollllllllllrrro',
    'olllllllllrrrro',
    'orrrrrrrrrrrrro',
    '.occooocccoooo.',
    '..ooooooooooo..',
  ],
  sit: [
    '...oooooo...',
    '..ollllllo..',
    '.ollmlllllo.',
    '.ollllllllo.',
    'ollmllllllro',
    'olllllllrrro',
    'olllllllrrro',
    'olclllllrrro',
    'occccllrrrro',
    'oooooooooooo',
  ],
  sleep: [
    '..ooooooooooo..',
    '.olllmlllmlllo.',
    'ollllmlllmllllo',
    'ollllllllllrrro',
    'orrrrrrrrrrrrro',
    '.ooooooooooooo.',
    '...............',
  ],
  angry: [
    '...ooooooooo...',
    '..olllmllmllo..',
    '.olllmlllmlllo.',
    'ollllmllllmlllo',
    'olllllllllllrro',
    'olllrrrrrrrlrro',
    '.oo.ooooooo.oo.',
    '...............',
  ],
  stretch: [
    '........ooooooo.',
    '.......olllmlllo',
    '.....ooolllllllo',
    '...oolllmllllrro',
    '.oolllllllllrrro',
    'occcclllllllrrro',
    'ooooooooooooooo.',
    '................',
  ],
  belly: [
    '..ooooooooooo..',
    '.occccccccccco.',
    'occcccccccclllo',
    'olccccccccmlllo',
    'olllllmllllrrro',
    '.orrrrrrrrrrro.',
    '..ooooooooooo..',
  ],
};

// Reusable leg & paw shapes (facing left)
const LEG_STAND: PixelGrid = ['olo', 'olo', 'oco', 'ooo'];
const LEG_FWD: PixelGrid = ['.olo', 'olo.', 'oco.', 'ooo.'];
const LEG_BACK: PixelGrid = ['olo.', '.olo', '.oco', '.ooo'];
const LEG_LIFT: PixelGrid = ['olo', 'oco', 'ooo'];
const LEG_SIT_FRONT: PixelGrid = ['olo', 'olo', 'olo', 'oco', 'ooo'];
const LEG_DANGLE_L: PixelGrid = ['.olo', 'olo.', 'oco.', 'ooo.'];
const LEG_DANGLE_R: PixelGrid = ['olo.', '.olo', '.oco', '.ooo'];
const LEG_JUMP_F: PixelGrid = ['..oo', '.olo', 'oco.', 'ooo.'];
const LEG_JUMP_B: PixelGrid = ['oo..', 'olo.', '.oco', '.ooo'];
const PAW_SWAT: PixelGrid = ['.ooo..', 'ocpco.', 'occco.', '.oloo.', '..oo..'];
const PAW_GROOM: PixelGrid = ['.oo.', 'ocpo', 'olco', '.oo.'];
const PAW_UP: PixelGrid = ['.oo.', 'ocpo', 'olo.', '.oo.'];
const ARM_FLAIL_A: PixelGrid = ['.ooo.', 'occlo', '.ooo.'];
const ARM_FLAIL_B: PixelGrid = ['..oo.', '.oclo', 'ocoo.'];
const SPLAT_PAW_F: PixelGrid = ['.ooo', 'occo', 'oooo'];
const SPLAT_PAW_B: PixelGrid = ['ooo.', 'oclo', 'oooo'];

const FAR_RECOLOR: Readonly<Record<string, string>> = { l: 'f', c: 'r' };

function shiftAnchors(
  anchors: readonly EyeAnchor[],
  ox: number,
  oy: number
): EyeAnchor[] {
  return anchors.map(a => ({ ...a, x: a.x + ox, y: a.y + oy }));
}

/**
 * Generates all 29 poses and dynamic eye anchors from a compact quadruped definition.
 */
export function createQuadrupedKit(input: QuadrupedKitInput): QuadrupedKitOutput {
  const { head, tails } = input;
  const nearLegRecolor = input.legRecolor?.near;
  const farLegRecolor = input.legRecolor?.far ?? FAR_RECOLOR;
  const leg = (grid: PixelGrid, x: number, y: number, far = false): PixelLayer => {
    const recolor = far ? farLegRecolor : nearLegRecolor;
    return recolor ? { grid, x, y, recolor } : { grid, x, y };
  };
  const bodies: Required<QuadrupedBodyOverrides> = {
    stand: input.bodies?.stand ?? DEFAULT_BODIES.stand,
    loaf: input.bodies?.loaf ?? DEFAULT_BODIES.loaf,
    sit: input.bodies?.sit ?? DEFAULT_BODIES.sit,
    sleep: input.bodies?.sleep ?? DEFAULT_BODIES.sleep,
    angry: input.bodies?.angry ?? DEFAULT_BODIES.angry,
    stretch: input.bodies?.stretch ?? DEFAULT_BODIES.stretch,
    belly: input.bodies?.belly ?? DEFAULT_BODIES.belly,
  };

  const makeStand = (opts: {
    headGrid?: PixelGrid;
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
    const by = opts.bodyY ?? 8;
    const hy = opts.headY ?? 4;
    const ly = 14;
    return composeGrid(W, H, [
      { grid: opts.tail ?? tails.up, x: 24, y: opts.tailY ?? (by - 5) },
      leg(opts.frontFar ?? LEG_STAND, 14 + (opts.ffDx ?? 0), ly + (opts.ffDy ?? 0), true),
      leg(opts.backFar ?? LEG_STAND, 22 + (opts.bfDx ?? 0), ly + (opts.bfDy ?? 0), true),
      { grid: bodies.stand, x: 11, y: by },
      leg(opts.frontNear ?? LEG_STAND, 11 + (opts.fnDx ?? 0), ly + (opts.fnDy ?? 0), false),
      leg(opts.backNear ?? LEG_STAND, 19 + (opts.bnDx ?? 0), ly + (opts.bnDy ?? 0), false),
      { grid: opts.headGrid ?? head.open, x: 2, y: hy },
    ]);
  };

  // --- Core 22 poses ---
  const loaf = composeGrid(W, H, [
    { grid: tails.up, x: 24, y: 5 },
    { grid: bodies.loaf, x: 12, y: 9 },
    { grid: head.open, x: 2, y: 7 },
  ]);

  const stand = makeStand();
  const blink = makeStand({ headGrid: head.blink });
  const dozy = composeGrid(W, H, [
    { grid: tails.sway, x: 24, y: 5 },
    { grid: bodies.loaf, x: 12, y: 9 },
    { grid: head.dozy, x: 2, y: 7 },
  ]);
  const alert = makeStand({ headGrid: head.alert, headY: 3, tail: tails.up, tailY: 2 });
  const happy = makeStand({ headGrid: head.happy, headY: 3, tail: tails.sway, tailY: 2 });

  // Biomechanically forward walk cycle (facing left):
  // Planted feet push ground rightward (FWD -> STAND -> BACK), lifted feet swing leftward in air (BACK -> LIFT -> FWD).
  const walk1 = makeStand({
    frontNear: LEG_FWD,
    fnDx: -1,
    backFar: LEG_FWD,
    bfDx: -1,
    frontFar: LEG_BACK,
    backNear: LEG_BACK,
    tail: tails.up,
  });
  const walk2 = makeStand({
    bodyY: 7,
    headY: 3,
    // frontNear + backFar stay planted (pushing back), while frontFar + backNear lift & swing forward!
    frontFar: LEG_LIFT,
    backNear: LEG_LIFT,
    tail: tails.sway,
    tailY: 2,
  });
  const walk3 = makeStand({
    frontNear: LEG_BACK,
    backFar: LEG_BACK,
    frontFar: LEG_FWD,
    ffDx: -1,
    backNear: LEG_FWD,
    bnDx: -1,
    tail: tails.sway,
  });
  const walk4 = makeStand({
    bodyY: 7,
    headY: 3,
    // frontFar + backNear stay planted (pushing back), while frontNear + backFar lift & swing forward!
    frontNear: LEG_LIFT,
    backFar: LEG_LIFT,
    tail: tails.up,
    tailY: 2,
  });

  const sit = composeGrid(W, H, [
    { grid: tails.low, x: 23, y: 13 },
    { grid: bodies.sit, x: 12, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 11, 13, false),
    { grid: head.open, x: 5, y: 1 },
  ]);

  const groom = composeGrid(W, H, [
    { grid: tails.low, x: 23, y: 13 },
    { grid: bodies.sit, x: 12, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    { grid: head.happy, x: 5, y: 2 },
    { grid: PAW_GROOM, x: 8, y: 9 },
  ]);

  const sleep = composeGrid(W, H, [
    { grid: tails.low, x: 24, y: 13 },
    { grid: bodies.sleep, x: 12, y: 12 },
    { grid: head.sleep, x: 3, y: 8 },
  ]);

  const angry = composeGrid(W, H, [
    { grid: tails.puff, x: 24, y: 2 },
    leg(LEG_STAND, 14, 14, true),
    leg(LEG_STAND, 22, 14, true),
    { grid: bodies.angry, x: 11, y: 7 },
    leg(LEG_STAND, 11, 14, false),
    leg(LEG_STAND, 19, 14, false),
    { grid: head.angry, x: 2, y: 5 },
  ]);

  const held1 = composeGrid(W, H, [
    { grid: tails.sway, x: 24, y: 4 },
    leg(LEG_DANGLE_R, 14, 13, true),
    leg(LEG_DANGLE_L, 21, 13, true),
    { grid: bodies.stand, x: 11, y: 7 },
    leg(LEG_DANGLE_L, 10, 13, false),
    leg(LEG_DANGLE_R, 19, 13, false),
    { grid: head.alert, x: 2, y: 3 },
  ]);
  const held2 = composeGrid(W, H, [
    { grid: tails.up, x: 24, y: 4 },
    leg(LEG_DANGLE_L, 13, 13, true),
    leg(LEG_DANGLE_R, 22, 13, true),
    { grid: bodies.stand, x: 11, y: 7 },
    leg(LEG_DANGLE_R, 11, 13, false),
    leg(LEG_DANGLE_L, 18, 13, false),
    { grid: head.alert, x: 2, y: 3 },
  ]);

  const jump = composeGrid(W, H, [
    { grid: tails.sway, x: 24, y: 4 },
    leg(LEG_JUMP_F, 12, 12, true),
    leg(LEG_JUMP_B, 22, 12, true),
    { grid: bodies.stand, x: 11, y: 6 },
    leg(LEG_JUMP_F, 9, 12, false),
    leg(LEG_JUMP_B, 20, 12, false),
    { grid: head.alert, x: 2, y: 2 },
  ]);

  const land = composeGrid(W, H, [
    { grid: tails.low, x: 24, y: 12 },
    leg(LEG_FWD, 13, 14, true),
    leg(LEG_BACK, 22, 14, true),
    { grid: bodies.stand, x: 11, y: 9 },
    leg(LEG_FWD, 10, 14, false),
    leg(LEG_BACK, 19, 14, false),
    { grid: head.blink, x: 2, y: 6 },
  ]);

  const crouch = composeGrid(W, H, [
    { grid: tails.low, x: 24, y: 12 },
    leg(LEG_BACK, 22, 14, true),
    { grid: bodies.stand, x: 12, y: 9 },
    leg(LEG_FWD, 10, 14, false),
    leg(LEG_BACK, 20, 14, false),
    { grid: head.alert, x: 2, y: 7 },
  ]);

  const swat = composeGrid(W, H, [
    { grid: tails.up, x: 24, y: 2 },
    leg(LEG_STAND, 15, 14, true),
    leg(LEG_STAND, 22, 14, true),
    { grid: bodies.stand, x: 12, y: 8 },
    leg(LEG_BACK, 20, 14, false),
    { grid: head.alert, x: 4, y: 3 },
    { grid: PAW_SWAT, x: 0, y: 9 },
  ]);

  const stretch = composeGrid(W, H, [
    { grid: tails.up, x: 24, y: 2 },
    leg(LEG_STAND, 22, 14, true),
    { grid: bodies.stretch, x: 10, y: 8 },
    leg(LEG_STAND, 19, 14, false),
    { grid: head.dozy, x: 2, y: 7 },
  ]);

  const eat = composeGrid(W, H, [
    { grid: tails.sway, x: 24, y: 4 },
    leg(LEG_STAND, 15, 14, true),
    leg(LEG_STAND, 22, 14, true),
    { grid: bodies.stand, x: 12, y: 9 },
    leg(LEG_STAND, 12, 14, false),
    leg(LEG_STAND, 19, 14, false),
    { grid: head.happy, x: 2, y: 8 },
  ]);

  // --- 7 New Expressive Extended Poses ---

  const dizzy = composeGrid(W, H, [
    { grid: tails.low, x: 24, y: 13 },
    { grid: SPLAT_PAW_F, x: 0, y: 15 },
    { grid: SPLAT_PAW_B, x: 24, y: 15 },
    { grid: bodies.sleep, x: 12, y: 12 },
    { grid: head.dizzy ?? head.blink, x: 3, y: 8 },
  ]);

  const belly = composeGrid(W, H, [
    { grid: tails.low, x: 24, y: 13 },
    leg(PAW_UP, 15, 8, true),
    leg(PAW_UP, 22, 8, true),
    { grid: bodies.belly, x: 12, y: 11 },
    leg(PAW_UP, 12, 9, false),
    leg(PAW_UP, 20, 9, false),
    { grid: head.happy, x: 2, y: 9, flipY: true },
  ]);

  const pounce = composeGrid(W, H, [
    { grid: tails.up, x: 24, y: 3 },
    leg(LEG_JUMP_B, 23, 10, true),
    { grid: bodies.stand, x: 11, y: 6 },
    leg(LEG_JUMP_B, 21, 11, false),
    { grid: head.alert, x: 3, y: 3 },
    { grid: PAW_SWAT, x: 0, y: 10 },
  ]);

  const bipedal1 = composeGrid(W, H, [
    { grid: tails.up, x: 21, y: 5 },
    leg(LEG_BACK, 16, 14, true),
    { grid: bodies.sit, x: 11, y: 6 },
    leg(LEG_FWD, 11, 14, false),
    { grid: ARM_FLAIL_A, x: 7, y: 10 },
    { grid: head.alert, x: 6, y: 0 },
  ]);
  const bipedal2 = composeGrid(W, H, [
    { grid: tails.sway, x: 21, y: 4 },
    leg(LEG_FWD, 15, 14, true),
    { grid: bodies.sit, x: 11, y: 5 },
    leg(LEG_BACK, 12, 14, false),
    { grid: ARM_FLAIL_B, x: 7, y: 9 },
    { grid: head.alert, x: 6, y: 0 },
  ]);

  const sulk = composeGrid(W, H, [
    { grid: tails.low, x: 23, y: 13 },
    { grid: bodies.sit, x: 12, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 11, 13, false),
    { grid: head.angry, x: 5, y: 2 },
  ]);

  const peek = composeGrid(W, H, [
    { grid: tails.up, x: 23, y: 3 },
    leg(LEG_STAND, 14, 14, true),
    leg(LEG_BACK, 21, 14, true),
    { grid: bodies.stand, x: 10, y: 9 },
    leg(LEG_STAND, 11, 14, false),
    leg(LEG_BACK, 18, 14, false),
    { grid: head.alert, x: 0, y: 7 },
  ]);

  const frames: Record<PetPose, PixelGrid> = {
    loaf,
    stand,
    blink,
    walk1,
    walk2,
    walk3,
    walk4,
    sit,
    sleep,
    dozy,
    alert,
    happy,
    angry,
    held1,
    held2,
    jump,
    land,
    crouch,
    swat,
    groom,
    stretch,
    eat,
    dizzy,
    belly,
    pounce,
    bipedal1,
    bipedal2,
    sulk,
    peek,
  };

  const heldAnchors = head.eyeAnchors.map(a => ({ ...a, width: 2, height: 2, sparkleColor: undefined }));
  const downAnchors = head.eyeAnchors.map(a => ({ ...a, y: a.y + 0.7 }));

  const eyeAnchors: Partial<Record<PetPose, readonly EyeAnchor[]>> = {
    loaf: shiftAnchors(head.eyeAnchors, 2, 7),
    stand: shiftAnchors(head.eyeAnchors, 2, 4),
    walk1: shiftAnchors(head.eyeAnchors, 2, 4),
    walk2: shiftAnchors(head.eyeAnchors, 2, 3),
    walk3: shiftAnchors(head.eyeAnchors, 2, 4),
    walk4: shiftAnchors(head.eyeAnchors, 2, 3),
    sit: shiftAnchors(head.eyeAnchors, 5, 1),
    alert: shiftAnchors(head.eyeAnchors, 2, 3),
    held1: shiftAnchors(heldAnchors, 2, 3),
    held2: shiftAnchors(heldAnchors, 2, 3),
    jump: shiftAnchors(head.eyeAnchors, 2, 2),
    crouch: shiftAnchors(head.eyeAnchors, 2, 7),
    swat: shiftAnchors(head.eyeAnchors, 4, 3),
    pounce: shiftAnchors(head.eyeAnchors, 3, 3),
    bipedal1: shiftAnchors(heldAnchors, 6, 0),
    bipedal2: shiftAnchors(heldAnchors, 6, 0),
    peek: shiftAnchors(downAnchors, 0, 7),
  };

  return {
    grid: { width: W, height: H },
    footBaseline: H,
    frames,
    eyeAnchors,
  };
}

export function hasQuadrupedPalette(palette: PetPalette): string[] {
  const required = ['o', 'l', 'm', 'r', 'f', 'c', 'p', 'e', 'w'];
  return required.filter(token => !palette[token]);
}
