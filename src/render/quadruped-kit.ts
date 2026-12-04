import type {
  BuiltinPetPose,
  EyeAnchor,
  PetPalette,
  PetPose,
  PetSpriteRig,
  PixelGrid,
  TailAnchor,
  TailShape,
} from '../types';
import type { PixelLayer } from './pixel-composer';
import { createRigRecorder } from './rig-recorder';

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
  /** Normal curved upright tail (8x10, leaning right). */
  up: PixelGrid;
  /** Optional centered upright intermediate tail (8x10, defaults to `up`). */
  mid?: PixelGrid;
  /** Swaying tail variant (8x10, leaning left). */
  sway: PixelGrid;
  /** Optional sweeping right-curl tail variant (8x10, defaults to `up`). */
  curl?: PixelGrid;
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
  frames: Record<BuiltinPetPose, PixelGrid>;
  eyeAnchors: Partial<Record<PetPose, readonly EyeAnchor[]>>;
  /** Tail-less frames + tail anchors + color ramp for the procedural spring-chain tail. */
  rig: PetSpriteRig;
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
    'occccccrrrrrro.',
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
    '..ooooo.....',
    '.olllllo....',
    '.ollmlllo...',
    '.olllllllo..',
    '.ollmlllllo.',
    '.olllllllro.',
    '.ollclllrroo',
    '.olccclrrrro',
    '.occcclrrro.',
    '..oooooooo..',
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
    '.ooooooooooooo.',
    '...............',
  ],
  stretch: [
    '........ooooooo.',
    '.......olllmlllo',
    '.....ooolllllllo',
    '...oolllmllllrro',
    '.oolllllllllrrro',
    'occcclllllllrrro',
    'ooccccccccllrrro',
    '.oooooooooooooo.',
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
const LEG_REACH: PixelGrid = ['..oo', '.olo', 'oco.', 'ooo.'];
const LEG_FWD: PixelGrid = ['.olo', 'olo.', 'oco.', 'ooo.'];
const LEG_BACK: PixelGrid = ['olo.', '.olo', '.oco', '.ooo'];
const LEG_LIFT: PixelGrid = ['olo', 'oco', 'ooo'];
const LEG_LIFT_FWD: PixelGrid = ['.olo', 'oco.', 'ooo.'];
const LEG_LIFT_BACK: PixelGrid = ['olo.', '.oco', '.ooo'];
const LEG_SIT_FRONT: PixelGrid = ['olo', 'olo', 'olo', 'oco', 'ooo'];
const LEG_HANG_LONG: PixelGrid = ['olo', 'olo', 'olo', 'oco', 'ooo'];
const LEG_JUMP_F: PixelGrid = ['..oo', '.olo', 'oco.', 'ooo.'];
const LEG_JUMP_B: PixelGrid = ['oo..', 'olo.', '.oco', '.ooo'];
const PAW_SWAT: PixelGrid = ['.ooo..', 'ocpco.', 'occco.', '.oloo.', '..oo..'];
const ARM_GROOM_LICK: PixelGrid = ['.oo...', 'ocpo..', '.oloo.', '..oloo', '...oo.'];
const ARM_GROOM_CHEEK: PixelGrid = ['.oo....', 'ocpo...', '.oloo..', '..oloo.', '...oloo'];
const ARM_GROOM_HIGH: PixelGrid = ['.oo.....', 'ocpo....', '.oloo...', '..oloo..', '...oloo.', '....oo..'];
const PAW_UP: PixelGrid = ['.oo.', 'ocpo', 'olo.', '.oo.'];
const LEG_KNEAD_LIFT: PixelGrid = ['.olo', 'ocpo', '.oo.'];
const LEG_KNEAD_SPLAY: PixelGrid = ['..olo', '.olo.', 'ocpco', 'ooooo'];
const TAIL_DROOP: PixelGrid = ['ooo...', '.ollo.', '..olmo', '..ollo', '..olco', '...oo.'];
const ARM_FLAIL_A: PixelGrid = ['.ooo.', 'occlo', '.ooo.'];
const ARM_FLAIL_B: PixelGrid = ['..oo.', '.oclo', 'ocoo.'];
const SPLAT_PAW_F: PixelGrid = ['.ooo', 'occo', 'oooo'];
const SPLAT_PAW_B: PixelGrid = ['ooo.', 'oclo', 'oooo'];

// Spiky bristled shiver bodies (17x7) for shake-off ("刺刺的打寒颤感"): fur tufts ripple down the spine across 3 frames!
const BODY_SHAKE_1: PixelGrid = [
  '...o...o...o.....',
  '..olooooloooolo..',
  '.ollllmlllmllllo.',
  'oolllllllllllrmoo',
  '.ollllllllllrrro.',
  '.occccccrrrrrrro.',
  '..ooo.ooooo.ooo..',
];
const BODY_SHAKE_2: PixelGrid = [
  '.....o...o...o...',
  '..oooloooolooolo.',
  'oollllmlllmlllloo',
  '.olllllllllllrmo.',
  'oollllllllllrrroo',
  '.occccccrrrrrro..',
  '...ooooooooooo...',
];
const BODY_SHAKE_3: PixelGrid = [
  '..o....o....o....',
  '.olooooolooooloo.',
  '.ollllmlllmllllo.',
  'oolllllllllllrmoo',
  '.ollllllllllrrroo',
  '..occcccrrrrrro..',
  '..ooooooooooooo..',
];
// Cozy cinnamon-roll fur-ball body (18x9) for curl-ball ("蜷成毛球")
const BODY_CURL_BALL: PixelGrid = [
  '....oooooooooo....',
  '..oolllmlllmlloo..',
  '.ollllmlllmlllllo.',
  'olllllllllllllrrmo',
  'ollllllllllllrrrro',
  'olllccclllllrrrrro',
  '.occcccclllrrrrro.',
  '..occccccrrrrrro..',
  '...oooooooooooo...',
];
// Cozy single-tail wrap hugging the front of the curled fur-ball (3 gentle tip-curl phases)
const CURL_TAIL_1: PixelGrid = ['.ooooooo.', 'occllmllo', '.ooooooo.'];
const CURL_TAIL_2: PixelGrid = ['.oo......', 'ocoooooo.', 'oollmlloo', '.ooooooo.'];
const CURL_TAIL_3: PixelGrid = ['..oooooo.', 'occllmllo', '.ooooooo.'];

// Connected cheek bristle tufts (15x4, placed at x=1, y=8 touching head edges x=2 and x=14)
const HEAD_BRISTLE_1: PixelGrid = [
  'o.............o',
  '...............',
  'o.............o',
  '...............',
];
const HEAD_BRISTLE_2: PixelGrid = [
  '...............',
  'o.............o',
  '...............',
  'o.............o',
];

const FAR_RECOLOR: Readonly<Record<string, string>> = { l: 'f', c: 'r' };

/** Root (attachment point) of a hand-drawn tail grid placed at (x, y), in logical pixel-edge coordinates. */
function tailRootFor(shape: TailShape, x: number, y: number): TailAnchor {
  if (shape === 'low') return { x: x + 0.5, y: y + 2.5, shape };
  if (shape === 'droop') return { x: x + 1.5, y: y + 0.5, shape };
  // Upright 8x10 tails grow from their bottom-left corner; never start below the ground line
  return { x: x + 1.5, y: Math.min(y + 8.5, H - 1.5), shape };
}

/** Reads the base-to-tip fill tokens off a hand-drawn upright tail so the procedural tail keeps its rings & tip. */
function sampleTailRamp(tail: PixelGrid): string[] {
  const ramp: string[] = [];
  for (let row = tail.length - 1; row >= 0; row--) {
    const fill = tail[row].replace(/[.o ]/g, '');
    if (fill) ramp.push(fill[fill.length - 1]);
  }
  return ramp.length ? ramp : ['l'];
}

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
  const { head } = input;
  const tails = {
    up: input.tails.up,
    mid: input.tails.mid ?? input.tails.up,
    sway: input.tails.sway,
    curl: input.tails.curl ?? input.tails.up,
    low: input.tails.low,
    puff: input.tails.puff,
  };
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

  // Every pose is composed from layers. Composing through a rig recorder also yields, per frame:
  //  - which layer was the tail  -> a tail-less twin + anchor for the procedural tail
  //  - where the torso's back contour is exposed -> a flexible strip for the procedural spine
  //  - where an unobstructed, upright head sits -> pixel patches for ear flicks
  const earRow = head.open[0];
  const earMid = Math.floor(earRow.length / 2);
  const recorder = createRigRecorder({
    tails: new Map<PixelGrid, TailShape>([
      [TAIL_DROOP, 'droop'],
      [tails.puff, 'puff'],
      [tails.low, 'low'],
      [tails.curl, 'curl'],
      [tails.mid, 'mid'],
      [tails.sway, 'sway'],
      [tails.up, 'up'],
    ]),
    tailRoot: tailRootFor,
    flexBodies: [bodies.stand, bodies.loaf, bodies.sit, bodies.sleep, bodies.angry],
    ears: {
      // Heads that keep the ears upright; an alert head's top row shows them swivelled outward
      heads: [head.open, head.blink, head.happy, head.dozy, head.sleep, head.dizzy].filter(
        (grid): grid is PixelGrid => !!grid && grid[0] === earRow
      ),
      rest: earRow,
      front: head.alert[0].slice(0, earMid) + earRow.slice(earMid),
      back: earRow.slice(0, earMid + 1) + head.alert[0].slice(earMid + 1),
    },
  });
  const composeGrid = recorder.compose;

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

  // Smooth 6-frame feline walk cycle (facing left):
  // Each paw traces a continuous 6-phase loop while the tail flows through a 4-stage sine wave
  // (sway -> mid -> up -> curl -> up -> mid) synced with the stride!
  const walk1 = makeStand({
    frontNear: LEG_REACH,
    fnDx: -2,
    frontFar: LEG_BACK,
    backNear: LEG_BACK,
    bnDx: 1,
    backFar: LEG_LIFT_FWD,
    bfDx: -1,
    tail: tails.sway,
    tailY: 3,
  });
  const walk2 = makeStand({
    bodyY: 7,
    headY: 3,
    frontNear: LEG_FWD,
    fnDx: -1,
    frontFar: LEG_LIFT_FWD,
    ffDx: -1,
    backNear: LEG_LIFT_BACK,
    bnDx: 1,
    backFar: LEG_REACH,
    bfDx: -2,
    tail: tails.mid,
    tailY: 2,
  });
  const walk3 = makeStand({
    frontNear: LEG_STAND,
    frontFar: LEG_REACH,
    ffDx: -2,
    backNear: LEG_LIFT_FWD,
    bnDx: -1,
    backFar: LEG_STAND,
    tail: tails.up,
    tailY: 3,
  });
  const walk4 = makeStand({
    frontNear: LEG_BACK,
    fnDx: 1,
    frontFar: LEG_FWD,
    ffDx: -1,
    backNear: LEG_REACH,
    bnDx: -2,
    backFar: LEG_BACK,
    tail: tails.curl,
    tailY: 3,
  });
  const walk5 = makeStand({
    bodyY: 7,
    headY: 3,
    frontNear: LEG_LIFT_BACK,
    fnDx: 1,
    frontFar: LEG_STAND,
    backNear: LEG_STAND,
    backFar: LEG_LIFT_BACK,
    tail: tails.up,
    tailY: 2,
  });
  const walk6 = makeStand({
    frontNear: LEG_LIFT_FWD,
    fnDx: -1,
    frontFar: LEG_BACK,
    backNear: LEG_BACK,
    backFar: LEG_LIFT_FWD,
    bfDx: -1,
    tail: tails.mid,
    tailY: 3,
  });

  // 4-frame gallop for sprints (zoomies): flight with all legs flung out -> front paws plant ->
  // gather with hind paws swinging under -> hind legs drive off. The procedural spine arches the
  // back in the gather and flattens it in flight.
  const run1 = makeStand({
    bodyY: 7,
    headY: 3,
    frontNear: LEG_REACH,
    fnDx: -3,
    fnDy: -1,
    frontFar: LEG_REACH,
    ffDx: -2,
    ffDy: -1,
    backNear: LEG_JUMP_B,
    bnDx: 2,
    bnDy: -1,
    backFar: LEG_JUMP_B,
    bfDx: 2,
    bfDy: -1,
    tail: tails.curl,
    tailY: 3,
  });
  const run2 = makeStand({
    bodyY: 8,
    headY: 5,
    frontNear: LEG_FWD,
    fnDx: -1,
    frontFar: LEG_STAND,
    backNear: LEG_LIFT_FWD,
    bnDx: -2,
    backFar: LEG_LIFT_FWD,
    bfDx: -3,
    tail: tails.up,
    tailY: 3,
  });
  const run3 = makeStand({
    bodyY: 7,
    headY: 4,
    frontNear: LEG_BACK,
    fnDx: 1,
    frontFar: LEG_BACK,
    backNear: LEG_FWD,
    bnDx: -3,
    backFar: LEG_REACH,
    bfDx: -3,
    tail: tails.mid,
    tailY: 2,
  });
  const run4 = makeStand({
    bodyY: 7,
    headY: 3,
    frontNear: LEG_LIFT_FWD,
    fnDx: -2,
    fnDy: -1,
    frontFar: LEG_LIFT_FWD,
    ffDx: -1,
    ffDy: -1,
    backNear: LEG_BACK,
    bnDx: 1,
    backFar: LEG_STAND,
    bfDx: 1,
    tail: tails.curl,
    tailY: 3,
  });

  const sit = composeGrid(W, H, [
    { grid: tails.low, x: 22, y: 13 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 12, 13, false),
    { grid: head.open, x: 5, y: 2 },
  ]);

  const groom = composeGrid(W, H, [
    { grid: tails.low, x: 22, y: 13 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 12, 13, true),
    { grid: head.happy, x: 5, y: 2 },
    { grid: ARM_GROOM_LICK, x: 7, y: 9 },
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

  // Scruff-held poses (one-way transition, NEVER 2-frame ping-pong):
  // held1 = brief initial surprise tuck; held2 = limp resigned liquid-cat vertical dangle
  const held1 = composeGrid(W, H, [
    { grid: tails.low, x: 24, y: 9 },
    leg(LEG_LIFT, 14, 13, true),
    leg(LEG_STAND, 22, 13, true),
    { grid: bodies.stand, x: 11, y: 7 },
    leg(LEG_LIFT, 11, 13, false),
    leg(LEG_STAND, 19, 13, false),
    { grid: head.alert, x: 2, y: 3 },
  ]);
  const held2 = composeGrid(W, H, [
    { grid: TAIL_DROOP, x: 24, y: 9 },
    leg(LEG_HANG_LONG, 14, 13, true),
    leg(LEG_HANG_LONG, 22, 13, true),
    { grid: bodies.stand, x: 11, y: 7 },
    leg(LEG_HANG_LONG, 11, 13, false),
    leg(LEG_HANG_LONG, 19, 13, false),
    { grid: head.dozy, x: 2, y: 4 },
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
    { grid: bodies.stand, x: 11, y: 9 },
    leg(LEG_FWD, 11, 14, false),
    leg(LEG_BACK, 19, 14, false),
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
    { grid: SPLAT_PAW_F, x: 0, y: 15 },
    { grid: bodies.stretch, x: 10, y: 8 },
    leg(LEG_STAND, 22, 14, true),
    leg(LEG_STAND, 19, 14, false),
    { grid: head.dozy, x: 2, y: 8 },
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

  // 2nd frame for belly-up roll: playful alternating paw wiggle + mid tail lift
  const belly2 = composeGrid(W, H, [
    { grid: tails.curl, x: 24, y: 10 },
    leg(PAW_UP, 14, 9, true),
    leg(PAW_UP, 21, 7, true),
    { grid: bodies.belly, x: 12, y: 11 },
    leg(PAW_UP, 13, 7, false),
    leg(PAW_UP, 21, 9, false),
    { grid: head.happy, x: 2, y: 9, flipY: true },
  ]);

  // 3rd frame for belly-up roll: relaxed sprawled lounge with blissfully half-closed eyes + gently swaying tail
  const belly3 = composeGrid(W, H, [
    { grid: tails.mid, x: 24, y: 10 },
    leg(PAW_UP, 14, 10, true),
    leg(PAW_UP, 22, 9, true),
    { grid: bodies.belly, x: 12, y: 11 },
    leg(PAW_UP, 11, 10, false),
    leg(PAW_UP, 20, 10, false),
    { grid: head.dozy, x: 2, y: 9, flipY: true },
  ]);

  // 2nd frame for grooming: connected forearm sweeps up along outer cheek (never covering eyes!) + half-swept tail
  const groom2 = composeGrid(W, H, [
    { grid: tails.curl, x: 22, y: 8 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 12, 13, true),
    { grid: head.dozy, x: 5, y: 3 },
    { grid: ARM_GROOM_CHEEK, x: 5, y: 8 },
  ]);

  // 3rd frame for grooming: forearm reaches up beside outer temple/ear (silhouette clearly extends past cheek!) + high arched tail
  const groom3 = composeGrid(W, H, [
    { grid: tails.mid, x: 22, y: 7 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 12, 13, true),
    { grid: head.happy, x: 5, y: 3 },
    { grid: ARM_GROOM_HIGH, x: 3, y: 6 },
  ]);

  // Multi-stage idle tail-wave variants for sit (low -> curl -> up -> mid -> sway) & loaf (sway -> mid -> up -> curl)
  const sitSway = composeGrid(W, H, [
    { grid: tails.curl, x: 22, y: 8 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 12, 13, false),
    { grid: head.open, x: 5, y: 2 },
  ]);
  const sitSway2 = composeGrid(W, H, [
    { grid: tails.up, x: 22, y: 8 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 12, 13, false),
    { grid: head.open, x: 5, y: 2 },
  ]);
  const sitSway3 = composeGrid(W, H, [
    { grid: tails.mid, x: 22, y: 8 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 12, 13, false),
    { grid: head.open, x: 5, y: 2 },
  ]);

  const loafSway = composeGrid(W, H, [
    { grid: tails.sway, x: 24, y: 5 },
    { grid: bodies.loaf, x: 12, y: 9 },
    { grid: head.open, x: 2, y: 7 },
  ]);
  const loafSway2 = composeGrid(W, H, [
    { grid: tails.mid, x: 24, y: 5 },
    { grid: bodies.loaf, x: 12, y: 9 },
    { grid: head.open, x: 2, y: 7 },
  ]);
  const loafSway3 = composeGrid(W, H, [
    { grid: tails.curl, x: 24, y: 5 },
    { grid: bodies.loaf, x: 12, y: 9 },
    { grid: head.open, x: 2, y: 7 },
  ]);

  // Hind-leg ear scratch 3-frame cycle: progressive high/mid/low kick + 3-stage tail wiggle
  const scratch1 = composeGrid(W, H, [
    { grid: tails.low, x: 22, y: 13 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 12, 13, false),
    { grid: head.happy, x: 4, y: 3 },
    { grid: PAW_UP, x: 13, y: 6 },
  ]);
  const scratch2 = composeGrid(W, H, [
    { grid: tails.curl, x: 22, y: 9 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 12, 13, false),
    { grid: head.blink, x: 4, y: 4 },
    { grid: PAW_UP, x: 13, y: 8 },
  ]);
  const scratch3 = composeGrid(W, H, [
    { grid: tails.up, x: 22, y: 8 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 12, 13, false),
    { grid: head.dozy, x: 4, y: 3 },
    { grid: PAW_UP, x: 13, y: 7 },
  ]);

  // 3-frame spiky shiver / shake-off ("甩毛打寒颤"): rippling spiky coat + puffed whipping tail + bristled squeezed-eye head!
  const shake1 = composeGrid(W, H, [
    { grid: tails.puff, x: 24, y: 2 },
    leg(LEG_FWD, 13, 14, true),
    leg(LEG_BACK, 22, 14, true),
    { grid: BODY_SHAKE_1, x: 10, y: 8 },
    leg(LEG_FWD, 10, 14, false),
    leg(LEG_BACK, 19, 14, false),
    { grid: head.blink, x: 2, y: 5 },
    { grid: HEAD_BRISTLE_1, x: 1, y: 8 },
  ]);
  const shake2 = composeGrid(W, H, [
    { grid: tails.puff, x: 24, y: 4 },
    leg(LEG_STAND, 14, 14, true),
    leg(LEG_STAND, 22, 14, true),
    { grid: BODY_SHAKE_2, x: 10, y: 8 },
    leg(LEG_STAND, 11, 14, false),
    leg(LEG_STAND, 19, 14, false),
    { grid: head.dozy, x: 2, y: 6 },
    { grid: HEAD_BRISTLE_2, x: 1, y: 9 },
  ]);
  const shake3 = composeGrid(W, H, [
    { grid: tails.puff, x: 24, y: 1 },
    leg(LEG_FWD, 13, 14, true),
    leg(LEG_BACK, 22, 14, true),
    { grid: BODY_SHAKE_3, x: 10, y: 7 },
    leg(LEG_FWD, 10, 14, false),
    leg(LEG_BACK, 19, 14, false),
    { grid: head.angry, x: 2, y: 5 },
    { grid: HEAD_BRISTLE_1, x: 1, y: 8 },
  ]);

  // 3-frame Big Cat Sneeze ("打喷嚏"): inhale scrunch -> deep inhale flattened ears -> explosive ACHOO recoil!
  const SNEEZE_MOUTH: PixelGrid = ['.oo.', 'oppo', '.oo.'];
  const sneeze1 = composeGrid(W, H, [
    { grid: tails.curl, x: 22, y: 8 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 12, 13, false),
    { grid: head.dozy, x: 5, y: 2 },
  ]);
  const sneeze2 = composeGrid(W, H, [
    { grid: tails.mid, x: 22, y: 6 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 12, 13, false),
    { grid: head.angry, x: 6, y: 1 },
  ]);
  const sneeze3 = composeGrid(W, H, [
    { grid: tails.puff, x: 24, y: 2 },
    leg(LEG_FWD, 12, 14, true),
    leg(LEG_BACK, 22, 14, true),
    { grid: bodies.stand, x: 11, y: 9 },
    leg(LEG_FWD, 9, 14, false),
    leg(LEG_BACK, 19, 14, false),
    { grid: head.angry, x: 1, y: 7 },
    { grid: SNEEZE_MOUTH, x: 5, y: 13 },
  ]);

  // 3-frame Cozy Fur-Ball Curl ("蜷成毛球 / 甜甜圈猫"): single tail tucked snugly under nose with gentle tip curl!
  const curl1 = composeGrid(W, H, [
    { grid: BODY_CURL_BALL, x: 9, y: 9 },
    { grid: head.sleep, x: 6, y: 8 },
    { grid: CURL_TAIL_1, x: 10, y: 15 },
  ]);
  const curl2 = composeGrid(W, H, [
    { grid: BODY_CURL_BALL, x: 9, y: 9 },
    { grid: head.dozy, x: 6, y: 8 },
    { grid: CURL_TAIL_2, x: 9, y: 14 },
  ]);
  const curl3 = composeGrid(W, H, [
    { grid: BODY_CURL_BALL, x: 9, y: 9 },
    { grid: head.sleep, x: 7, y: 8 },
    { grid: CURL_TAIL_3, x: 11, y: 15 },
  ]);

  // Cat kneading ("踩奶 / making biscuits"): 4-frame natural quadruped cat stance
  // Both front paws take turns curling 2px up in air -> reaching forward & splaying 3px toes wide open on the ground
  // paired with 1px downward body/head dip and 3-stage smooth tail wave!
  const knead1 = makeStand({
    headGrid: head.dozy,
    bodyY: 8,
    headY: 4,
    frontNear: LEG_KNEAD_LIFT,
    fnDx: -2,
    fnDy: -1,
    frontFar: LEG_STAND,
    ffDx: -1,
    backNear: LEG_STAND,
    backFar: LEG_STAND,
    tail: tails.sway,
    tailY: 3,
  });
  const knead2 = makeStand({
    headGrid: head.happy,
    bodyY: 9,
    headY: 5,
    frontNear: LEG_KNEAD_SPLAY,
    fnDx: -4,
    frontFar: LEG_STAND,
    backNear: LEG_STAND,
    backFar: LEG_STAND,
    tail: tails.mid,
    tailY: 4,
  });
  const knead3 = makeStand({
    headGrid: head.dozy,
    bodyY: 8,
    headY: 4,
    frontNear: LEG_STAND,
    fnDx: 1,
    frontFar: LEG_KNEAD_LIFT,
    ffDx: -5,
    ffDy: -1,
    backNear: LEG_STAND,
    backFar: LEG_STAND,
    tail: tails.up,
    tailY: 3,
  });
  const knead4 = makeStand({
    headGrid: head.dozy,
    bodyY: 9,
    headY: 5,
    frontNear: LEG_STAND,
    fnDx: 1,
    frontFar: LEG_KNEAD_SPLAY,
    ffDx: -6,
    backNear: LEG_STAND,
    backFar: LEG_STAND,
    tail: tails.mid,
    tailY: 4,
  });

  // Big Cat Yawn (打大哈欠): firmly grounded seated body + tightly attached head + progressive tail rise (low -> curl -> up)
  const YAWN_MOUTH_SMALL: PixelGrid = ['.oo.', 'oppo', '.oo.'];
  const YAWN_MOUTH_WIDE: PixelGrid = ['.ooo.', 'opppo', 'opppo', '.ooo.'];
  const yawn1 = composeGrid(W, H, [
    { grid: tails.curl, x: 22, y: 8 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 12, 13, false),
    { grid: head.dozy, x: 5, y: 2 },
    { grid: YAWN_MOUTH_SMALL, x: 9, y: 9 },
  ]);
  const yawn2 = composeGrid(W, H, [
    { grid: tails.up, x: 22, y: 5 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 12, 13, false),
    { grid: head.happy, x: 5, y: 1 },
    { grid: YAWN_MOUTH_WIDE, x: 9, y: 7 },
  ]);

  // Sunbathe Pancake Melt (晒太阳摊猫饼): 4-stage lazy tail wave (low -> curl -> mid -> sway)
  const sunbathe1 = composeGrid(W, H, [
    { grid: tails.low, x: 24, y: 13 },
    { grid: SPLAT_PAW_F, x: 0, y: 15 },
    { grid: SPLAT_PAW_B, x: 24, y: 15 },
    { grid: bodies.sleep, x: 11, y: 12 },
    { grid: head.sleep, x: 2, y: 9 },
  ]);
  const sunbathe2 = composeGrid(W, H, [
    { grid: tails.mid, x: 24, y: 9 },
    { grid: SPLAT_PAW_F, x: 0, y: 15 },
    { grid: SPLAT_PAW_B, x: 24, y: 15 },
    { grid: bodies.sleep, x: 11, y: 12 },
    { grid: head.dozy, x: 2, y: 9 },
  ]);
  const sunbathe3 = composeGrid(W, H, [
    { grid: tails.curl, x: 24, y: 9 },
    { grid: SPLAT_PAW_F, x: 0, y: 15 },
    { grid: SPLAT_PAW_B, x: 24, y: 15 },
    { grid: bodies.sleep, x: 11, y: 12 },
    { grid: head.sleep, x: 2, y: 9 },
  ]);
  const sunbathe4 = composeGrid(W, H, [
    { grid: tails.sway, x: 24, y: 9 },
    { grid: SPLAT_PAW_F, x: 0, y: 15 },
    { grid: SPLAT_PAW_B, x: 24, y: 15 },
    { grid: bodies.sleep, x: 11, y: 12 },
    { grid: head.dozy, x: 2, y: 9 },
  ]);

  // Peeking out from inside a cardboard box (钻纸箱露头)
  const PAW_BOX: PixelGrid = ['.oo.', 'ocpo', 'olco', '.oo.'];
  const boxPeek = composeGrid(W, H, [
    { grid: head.open, x: 9, y: 2 },
    { grid: PAW_BOX, x: 6, y: 9 },
    { grid: PAW_BOX, x: 21, y: 9 },
  ]);

  const pounce = composeGrid(W, H, [
    { grid: tails.low, x: 24, y: 7 },
    leg(LEG_JUMP_F, 10, 11, true),
    leg(LEG_JUMP_B, 23, 11, true),
    { grid: bodies.stand, x: 11, y: 6 },
    leg(LEG_JUMP_F, 7, 11, false),
    leg(LEG_JUMP_B, 20, 12, false),
    { grid: head.alert, x: 2, y: 3 },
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
    { grid: tails.low, x: 22, y: 13 },
    { grid: bodies.sit, x: 11, y: 8 },
    leg(LEG_SIT_FRONT, 14, 13, true),
    leg(LEG_SIT_FRONT, 12, 13, false),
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
    walk5,
    walk6,
    run1,
    run2,
    run3,
    run4,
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
    belly2,
    belly3,
    groom2,
    groom3,
    sitSway,
    sitSway2,
    sitSway3,
    loafSway,
    loafSway2,
    loafSway3,
    scratch1,
    scratch2,
    scratch3,
    shake1,
    shake2,
    shake3,
    sneeze1,
    sneeze2,
    sneeze3,
    curl1,
    curl2,
    curl3,
    knead1,
    knead2,
    knead3,
    knead4,
    pounce,
    bipedal1,
    bipedal2,
    sulk,
    peek,
    yawn1,
    yawn2,
    sunbathe1,
    sunbathe2,
    sunbathe3,
    sunbathe4,
    boxPeek,
  };

  // Closed-eye line token comes straight from the hand-drawn blink head (procedural eyelids reuse it)
  const lidTokens = head.eyeAnchors.map(a => {
    const row = Math.round(a.y + 0.5);
    const col = Math.round(a.x);
    const closed = head.blink[row]?.[col];
    return closed && closed !== '.' && closed !== head.open[row]?.[col] ? closed : undefined;
  });
  const sharedLidToken = lidTokens.find(Boolean);
  const baseAnchors: EyeAnchor[] = head.eyeAnchors.map((a, i) => ({
    ...a,
    lidToken: a.lidToken ?? lidTokens[i] ?? sharedLidToken,
  }));
  const heldAnchors = baseAnchors.map(a => ({ ...a, width: 2, height: 2, sparkleColor: undefined }));
  const downAnchors = baseAnchors.map(a => ({ ...a, y: a.y + 0.7 }));

  const eyeAnchors: Partial<Record<PetPose, readonly EyeAnchor[]>> = {
    loaf: shiftAnchors(baseAnchors, 2, 7),
    loafSway: shiftAnchors(baseAnchors, 2, 7),
    loafSway2: shiftAnchors(baseAnchors, 2, 7),
    loafSway3: shiftAnchors(baseAnchors, 2, 7),
    stand: shiftAnchors(baseAnchors, 2, 4),
    walk1: shiftAnchors(baseAnchors, 2, 4),
    walk2: shiftAnchors(baseAnchors, 2, 3),
    walk3: shiftAnchors(baseAnchors, 2, 4),
    walk4: shiftAnchors(baseAnchors, 2, 4),
    walk5: shiftAnchors(baseAnchors, 2, 3),
    walk6: shiftAnchors(baseAnchors, 2, 4),
    run1: shiftAnchors(baseAnchors, 2, 3),
    run2: shiftAnchors(baseAnchors, 2, 5),
    run3: shiftAnchors(baseAnchors, 2, 4),
    run4: shiftAnchors(baseAnchors, 2, 3),
    sit: shiftAnchors(baseAnchors, 5, 2),
    sitSway: shiftAnchors(baseAnchors, 5, 2),
    sitSway2: shiftAnchors(baseAnchors, 5, 2),
    sitSway3: shiftAnchors(baseAnchors, 5, 2),
    alert: shiftAnchors(baseAnchors, 2, 3),
    held1: shiftAnchors(heldAnchors, 2, 3),
    jump: shiftAnchors(baseAnchors, 2, 2),
    crouch: shiftAnchors(baseAnchors, 2, 7),
    swat: shiftAnchors(baseAnchors, 4, 3),
    pounce: shiftAnchors(baseAnchors, 2, 3),
    bipedal1: shiftAnchors(heldAnchors, 6, 0),
    bipedal2: shiftAnchors(heldAnchors, 6, 0),
    peek: shiftAnchors(downAnchors, 0, 7),
    boxPeek: shiftAnchors(baseAnchors, 9, 2),
  };

  const ramp = sampleTailRamp(tails.up);

  return {
    grid: { width: W, height: H },
    footBaseline: H,
    frames,
    eyeAnchors,
    rig: {
      ...recorder.build(frames),
      tail: { length: ramp.length + 2, ramp, outline: 'o' },
    },
  };
}

export function hasQuadrupedPalette(palette: PetPalette): string[] {
  const required = ['o', 'l', 'm', 'r', 'f', 'c', 'p', 'e', 'w'];
  return required.filter(token => !palette[token]);
}
