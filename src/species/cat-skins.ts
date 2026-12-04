import { createQuadrupedKit, type QuadrupedBodyOverrides, type QuadrupedHeadSet, type QuadrupedTailSet } from '../render/quadruped-kit';
import type { PetPalette, PetSkinDefinition } from '../types';
import { defineSkin } from './registry';

// 4-stage smooth tail wave: sway (left) -> mid (center) -> up (right) -> curl (low-right sweep)
const BASE_TAIL_SWAY = ['.ooo....', 'occlo...', '.ollo...', '..olmo..', '..ollo..', '.olmo...', '.ollo...', 'ollo....', 'ooo.....', '........'];
const BASE_TAIL_MID = ['...ooo..', '..olcco.', '..ollo..', '..olmo..', '..ollo..', '.olmo...', '.ollo...', 'ollo....', 'ooo.....', '........'];
const BASE_TAIL_UP = ['....ooo.', '...olcco', '...ollo.', '..olmo..', '..ollo..', '.olmo...', '.ollo...', 'ollo....', 'ooo.....', '........'];
const BASE_TAIL_CURL = ['........', '.....ooo', '....olco', '...olmo.', '..ollo..', '..olmo..', '.ollo...', 'ollo....', 'ooo.....', '........'];
const BASE_TAIL_LOW = ['........', '.oooooo.', 'ollmllco', '.oooooo.', '........'];
const BASE_TAIL_PUFF = ['..ooooo.', '.ollmcco', 'olllmlco', 'olmlmllo', 'ollmlmo.', '.olmlo..', '.olmo...', 'ollo....', 'ooo.....', '........'];
const BASE_TAILS: QuadrupedTailSet = {
  up: BASE_TAIL_UP,
  mid: BASE_TAIL_MID,
  sway: BASE_TAIL_SWAY,
  curl: BASE_TAIL_CURL,
  low: BASE_TAIL_LOW,
  puff: BASE_TAIL_PUFF,
};

function makeTabbyHead(pupilColor: string, sparkleColor = '#fff8e3', eyeToken = 'e'): QuadrupedHeadSet {
  const open = [
    '..oo.....oo..',
    '.oplo...olpo.',
    '.olploooolpo.',
    'oollmlllmlloo',
    'olllllllllllo',
    'olllllllllllo',
    'olclllplllclo',
    '.occccecccco.',
    '..occccccco..',
    '...ooooooo...',
  ];
  const e = eyeToken;
  return {
    open,
    alert: ['.oo.......oo.', ...open.slice(1)],
    blink: [...open.slice(0, 5), `oll${e}${e}${e}ll${e}${e}llo`.slice(0, 13), ...open.slice(6)],
    happy: [...open.slice(0, 4), `oll${e}lllll${e}llo`, `ol${e}l${e}lll${e}l${e}lo`, open[6], '.occccpcccco.', ...open.slice(8)],
    dozy: [...open.slice(0, 5), `oll${e}${e}lll${e}${e}llo`, ...open.slice(6)],
    sleep: [...open.slice(0, 5), `oll${e}${e}lll${e}${e}llo`, ...open.slice(6)],
    angry: ['.............', 'oo.........oo', 'opllooooollpo', open[3], `oll${e}lllll${e}llo`, `oll${e}${e}lll${e}${e}llo`, ...open.slice(6)],
    dizzy: [...open.slice(0, 4), `ol${e}l${e}lll${e}l${e}lo`, `oll${e}lllll${e}llo`, ...open.slice(6)],
    eyeAnchors: [
      { x: 3, y: 4.5, width: 1.8, height: 1.8, pupilColor, sparkleColor },
      { x: 8, y: 4.5, width: 1.8, height: 1.8, pupilColor, sparkleColor },
    ],
  };
}

// Fix symmetric blink row helper (3,4 and 8,9)
function tabbyHead(pupilColor: string, sparkleColor = '#fff8e3', eyeToken = 'e'): QuadrupedHeadSet {
  const h = makeTabbyHead(pupilColor, sparkleColor, eyeToken);
  const blinkRow = `oll${eyeToken}${eyeToken}lll${eyeToken}${eyeToken}llo`;
  return { ...h, blink: [...h.open.slice(0, 5), blinkRow, ...h.open.slice(6)] };
}

function buildCatSkin(
  id: string,
  name: string,
  palette: PetPalette,
  head: QuadrupedHeadSet,
  tails: QuadrupedTailSet = BASE_TAILS,
  bodies?: QuadrupedBodyOverrides,
  legRecolor?: { near?: Readonly<Record<string, string>>; far?: Readonly<Record<string, string>> }
): PetSkinDefinition {
  const kit = createQuadrupedKit({ head, tails, bodies, legRecolor });
  return defineSkin({ id, name, palette, frames: kit.frames, eyeAnchors: kit.eyeAnchors, rig: kit.rig });
}

// ---------------------------------------------------------------------------
// 1. 奶牛猫 (Tuxedo — default main cat!)
// ---------------------------------------------------------------------------

const TUX_OPEN = [
  '..oo.....oo..',
  '.oplo...olpo.',
  '.olploooolpo.',
  'oollllllllloo',
  'ollllcllllllo',
  'olllccclllllo',
  'olccccpcccclo',
  '.occccecccco.',
  '..occccccco..',
  '...ooooooo...',
];

export const tuxedoCatSkin: PetSkinDefinition = buildCatSkin(
  'tuxedo',
  '奶牛猫',
  {
    o: '#16161c',
    l: '#353740',
    m: '#272932',
    r: '#282a32',
    f: '#1e2027',
    c: '#fbf8f1',
    p: '#ee9aa0',
    e: '#1c1816',
    y: '#f2be42',
    w: '#ffffff',
  },
  {
    open: TUX_OPEN,
    alert: ['.oo.......oo.', ...TUX_OPEN.slice(1)],
    blink: [...TUX_OPEN.slice(0, 5), 'ollyycccyyllo', ...TUX_OPEN.slice(6)],
    happy: [...TUX_OPEN.slice(0, 4), 'ollylclllyllo', 'oylylccclylyo', TUX_OPEN[6], '.occccpcccco.', ...TUX_OPEN.slice(8)],
    dozy: [...TUX_OPEN.slice(0, 5), 'ollyycccyyllo', ...TUX_OPEN.slice(6)],
    sleep: [...TUX_OPEN.slice(0, 5), 'ollyycccyyllo', ...TUX_OPEN.slice(6)],
    angry: ['.............', 'oo.........oo', 'opllooooollpo', TUX_OPEN[3], 'ollylclllyllo', 'ollyycccyyllo', ...TUX_OPEN.slice(6)],
    dizzy: [...TUX_OPEN.slice(0, 4), 'oylylccclylyo', 'ollylclllyllo', ...TUX_OPEN.slice(6)],
    eyeAnchors: [
      { x: 3, y: 4.5, width: 1.8, height: 1.8, pupilColor: '#e8a832', sparkleColor: '#ffffff' },
      { x: 8, y: 4.5, width: 1.8, height: 1.8, pupilColor: '#e8a832', sparkleColor: '#ffffff' },
    ],
  },
  BASE_TAILS,
  {
    stand: ['..ooooooooooo..', '.olllllllllllo.', 'olllllllllllllo', 'olllllllllllrmo', 'occlllllllllrro', 'occcccccccrrro.', '..ooooooooooo..'],
    loaf: ['..ooooooooooo..', '.olllllllllllo.', 'olllllllllllllo', 'olllllllllllrmo', 'occlllllllllrro', 'occclllllllrrro', 'occcccccccrrrro', '.occooocccoooo.', '..ooooooooooo..'],
    sit: ['..ooooo.....', '.olllllo....', '.ollllllo...', '.occlllllo..', '.occccllllo.', '.occcclllro.', '.occccllrroo', '.occcclrrrro', '.occcclrrro.', '..oooooooo..'],
    sleep: ['..ooooooooooo..', '.olllllllllllo.', 'olllllllllllllo', 'occlllllllllrro', 'occcccccccrrrro', '.ooooooooooooo.', '...............'],
    angry: ['...ooooooooo...', '..olllllllllo..', '.olllllllllllo.', 'olllllllllllllo', 'occlllllllllrro', 'occcrrrrrrrrrro', '.ooooooooooooo.', '...............'],
    stretch: ['........ooooooo.', '.......olllllllo', '.....ooolllllllo', '...oollllllllrro', '.oolllllllllrrro', 'occcccccccclrrro', 'ooccccccccclrrro', '.oooooooooooooo.'],
  }
);

// ---------------------------------------------------------------------------
// 2. 橘虎斑 (Orange Tabby)
// ---------------------------------------------------------------------------

export const orangeCatSkin: PetSkinDefinition = buildCatSkin(
  'orange',
  '小橘猫',
  {
    o: '#4e352c',
    l: '#e6a56b',
    m: '#bc754a',
    r: '#b46a44',
    f: '#a15d3c',
    c: '#fee3b8',
    p: '#ee9a88',
    e: '#342721',
    w: '#fff8e3',
  },
  tabbyHead('#342721', '#fff8e3')
);

// ---------------------------------------------------------------------------
// 3. 奶油三花猫 (Calico)
// ---------------------------------------------------------------------------

const CAL_OPEN = [
  '..oo.....oo..',
  '.opmo...obpo.',
  '.omploooobpo.',
  'oommmlllbbooo',
  'ommmlllllbbbo',
  'ommlllllllbbo',
  'olclllplllclo',
  '.occccecccco.',
  '..occccccco..',
  '...ooooooo...',
];

export const calicoCatSkin: PetSkinDefinition = buildCatSkin(
  'calico',
  '三花猫',
  {
    o: '#4a342b',
    l: '#faf3e6',
    m: '#e59250',
    b: '#634436',
    r: '#e3d5c0',
    f: '#cfc0aa',
    c: '#ffffff',
    p: '#ef9c96',
    e: '#2e221d',
    w: '#ffffff',
  },
  {
    open: CAL_OPEN,
    alert: ['.oo.......oo.', ...CAL_OPEN.slice(1)],
    blink: [...CAL_OPEN.slice(0, 5), 'omeeelleebblo', ...CAL_OPEN.slice(6)],
    happy: [...CAL_OPEN.slice(0, 4), 'ommelclllebbo', 'omelelllelebo', CAL_OPEN[6], '.occccpcccco.', ...CAL_OPEN.slice(8)],
    dozy: [...CAL_OPEN.slice(0, 5), 'omeeelleebblo', ...CAL_OPEN.slice(6)],
    sleep: [...CAL_OPEN.slice(0, 5), 'omeeelleebblo', ...CAL_OPEN.slice(6)],
    angry: ['.............', 'oo.........oo', 'opmmoooobbppo', CAL_OPEN[3], 'ommelclllebbo', 'omeeelleebblo', ...CAL_OPEN.slice(6)],
    dizzy: [...CAL_OPEN.slice(0, 4), 'omelelllelebo', 'ommelclllebbo', ...CAL_OPEN.slice(6)],
    eyeAnchors: [
      { x: 3, y: 4.5, width: 1.8, height: 1.8, pupilColor: '#2e221d', sparkleColor: '#ffffff' },
      { x: 8, y: 4.5, width: 1.8, height: 1.8, pupilColor: '#2e221d', sparkleColor: '#ffffff' },
    ],
  },
  {
    up: ['....ooo.', '...ombco', '...ombo.', '..ommo..', '..ollo..', '.obbo...', '.ollo...', 'ollo....', 'ooo.....', '........'],
    mid: ['...ooo..', '..ombco.', '..ombo..', '..ommo..', '..ollo..', '.obbo...', '.ollo...', 'ollo....', 'ooo.....', '........'],
    sway: ['.ooo....', 'ocbmo...', '.ombo...', '..ommo..', '..ollo..', '.obbo...', '.ollo...', 'ollo....', 'ooo.....', '........'],
    curl: ['........', '.....ooo', '....obco', '...ommo.', '..ollo..', '..obbo..', '.ollo...', 'ollo....', 'ooo.....', '........'],
    low: ['........', '.oooooo.', 'olmmbbco', '.oooooo.', '........'],
    puff: BASE_TAIL_PUFF,
  },
  {
    stand: ['..ooooooooooo..', '.olmmmllbblllo.', 'olmmmmllbbblllo', 'olmmllllbbllrmo', 'olllllllllllrro', 'occccccrrrrrro.', '..ooooooooooo..'],
    loaf: ['..ooooooooooo..', '.olmmmllbblllo.', 'olmmmmllbbblllo', 'olmmllllbbllrmo', 'olllllllllllrro', 'olllllllllrrrro', 'orrrrrrrrrrrrro', '.occooocccoooo.', '..ooooooooooo..'],
    sit: ['..ooooo.....', '.olllllo....', '.ommmlllo...', '.ommlllbbo..', '.olllllbbro.', '.olllllbrro.', '.ollcllrrroo', '.olccclrrrro', '.occcclrrro.', '..oooooooo..'],
  }
);

// ---------------------------------------------------------------------------
// 4. 正宗暹罗猫：海豹重点 (siamese-seal)
// ---------------------------------------------------------------------------

function makeSiameseSkin(
  id: string,
  name: string,
  palette: PetPalette,
  eyeColor: string
): PetSkinDefinition {
  const open = [
    '..oo.....oo..',
    '.opmo...ompo.',
    '.ompmoooompo.',
    'oommmmmmmmmmo',
    'olmmmmmmmmmmo',
    'olmmmmmmmmmmo',
    'olkmmpmmmmklo',
    '.olkmmemmklo.',
    '..olllllllo..',
    '...ooooooo...',
  ];
  const head: QuadrupedHeadSet = {
    open,
    alert: ['.oo.......oo.', ...open.slice(1)],
    blink: [...open.slice(0, 5), 'olmyymmmmymlo', ...open.slice(6)],
    happy: [...open.slice(0, 4), 'olmymmmmmym' + 'lo', 'olymymmmymylo', open[6], '.olkmpmmmklo.', ...open.slice(8)],
    dozy: [...open.slice(0, 5), 'olmyymmmmymlo', ...open.slice(6)],
    sleep: [...open.slice(0, 5), 'olmyymmmmymlo', ...open.slice(6)],
    angry: ['.............', 'oo.........oo', 'opmmooooommpo', open[3], 'olmymmmmmym' + 'lo', 'olmyymmmmymlo', ...open.slice(6)],
    dizzy: [...open.slice(0, 4), 'olymymmmymylo', 'olmymmmmmym' + 'lo', ...open.slice(6)],
    eyeAnchors: [
      { x: 3, y: 4.5, width: 1.8, height: 1.8, pupilColor: eyeColor, sparkleColor: '#ffffff' },
      { x: 8, y: 4.5, width: 1.8, height: 1.8, pupilColor: eyeColor, sparkleColor: '#ffffff' },
    ],
  };
  const tails: QuadrupedTailSet = {
    up: ['....ooo.', '...ommmo', '...ommo.', '..ommo..', '..ommo..', '.ommo...', '.okmo...', 'oklo....', 'ooo.....', '........'],
    mid: ['...ooo..', '..ommmo.', '..ommo..', '..ommo..', '..ommo..', '.ommo...', '.okmo...', 'oklo....', 'ooo.....', '........'],
    sway: ['.ooo....', 'ommmo...', '.ommo...', '..ommo..', '..ommo..', '.ommo...', '.okmo...', 'oklo....', 'ooo.....', '........'],
    curl: ['........', '.....ooo', '....ommo', '...ommo.', '..ommo..', '..ommo..', '.okmo...', 'oklo....', 'ooo.....', '........'],
    low: ['........', '.oooooo.', 'okmmmmmo', '.oooooo.', '........'],
    puff: ['..ooooo.', '.ommmmmo', 'ommmmmmo', 'ommmmmmo', 'ommmmmo.', '.omkmo..', '.okmo...', 'oklo....', 'ooo.....', '........'],
  };
  const bodies: QuadrupedBodyOverrides = {
    stand: ['..ooooooooooo..', '.olkkkkkkklllo.', 'ollkkkkkkkllllo', 'olllllllllllklo', 'ollllllllllkklo', 'occcccckkkkklo.', '..ooooooooooo..'],
    loaf: ['..ooooooooooo..', '.olkkkkkkklllo.', 'ollkkkkkkkllllo', 'olllllllllllklo', 'ollllllllllkklo', 'olllllllllkkklo', 'okkkkkkkkkkkklo', '.ommooommmmooo.', '..ooooooooooo..'],
    sit: ['..ooooo.....', '.olllllo....', '.olkllllo...', '.olllllllo..', '.olllllkklo.', '.olllllkklo.', '.ollcllkkloo', '.olccclkkklo', '.occcclkklo.', '..oooooooo..'],
    angry: ['...ooooooooo...', '..olkkkkklllo..', '.ollkkkkkklllo.', 'olllkkkkklllllo', 'olllllllllllklo', 'olllkkkkkkklklo', '.ooooooooooooo.', '...............'],
  };
  // Authentic dark coal-miner socks on all 4 legs!
  return buildCatSkin(id, name, palette, head, tails, bodies, {
    near: { l: 'm', c: 'm' },
    far: { l: 'f', c: 'f' },
  });
}

export const siameseSealSkin: PetSkinDefinition = makeSiameseSkin(
  'siamese-seal',
  '海豹暹罗',
  {
    o: '#291d19',
    l: '#f4e8d3',
    k: '#cfb99f',
    m: '#503930',
    r: '#cfb99f',
    f: '#3b2922',
    c: '#fff8ec',
    p: '#7c574d',
    e: '#291d19',
    y: '#6bb8eb',
    w: '#ffffff',
  },
  '#235789'
);

// ---------------------------------------------------------------------------
// 5. 琥珀眼小黑猫 (Black Cat)
// ---------------------------------------------------------------------------

export const blackCatSkin: PetSkinDefinition = buildCatSkin(
  'black',
  '小黑猫',
  {
    o: '#141318',
    l: '#37353f',
    m: '#292730',
    r: '#24222a',
    f: '#1d1b22',
    c: '#4d4a57',
    p: '#c77f85',
    e: '#f2c144',
    w: '#fffbe6',
  },
  tabbyHead('#f2c144', '#fffbe6')
);

// ---------------------------------------------------------------------------
// 7. 美短银虎斑 (Silver Tabby)
// ---------------------------------------------------------------------------

export const silverCatSkin: PetSkinDefinition = buildCatSkin(
  'silver',
  '银虎斑',
  {
    o: '#2d343b',
    l: '#c6ccd2',
    m: '#69727c',
    r: '#98a1aa',
    f: '#7b848e',
    c: '#f4f6f7',
    p: '#e89ca4',
    e: '#252c31',
    w: '#ffffff',
  },
  tabbyHead('#245c46', '#ffffff')
);

// ---------------------------------------------------------------------------
// 8. 重点色布偶 (Ragdoll)
// ---------------------------------------------------------------------------

const RAG_OPEN = [
  '..oo.....oo..',
  '.opmo...ompo.',
  '.ompmoooompo.',
  'oommmlllmmmoo',
  'olmmlllllmmlo',
  'olmmllcllmmlo',
  'olclmmpmmlclo',
  '.occccecccco.',
  '..occccccco..',
  '...ooooooo...',
];

export const ragdollCatSkin: PetSkinDefinition = buildCatSkin(
  'ragdoll',
  '布偶猫',
  {
    o: '#4b3b34',
    l: '#f7efe2',
    m: '#7d6152',
    r: '#e0d1be',
    f: '#b79e8d',
    c: '#fffdf7',
    p: '#ebb0ad',
    e: '#3f2f28',
    w: '#ffffff',
  },
  {
    open: RAG_OPEN,
    alert: ['.oo.......oo.', ...RAG_OPEN.slice(1)],
    blink: [...RAG_OPEN.slice(0, 5), 'olmeeelleemlo', ...RAG_OPEN.slice(6)],
    happy: [...RAG_OPEN.slice(0, 4), 'olmelmlmlemmo', 'olelelllelelo', RAG_OPEN[6], '.occccpcccco.', ...RAG_OPEN.slice(8)],
    dozy: [...RAG_OPEN.slice(0, 5), 'olmeeelleemlo', ...RAG_OPEN.slice(6)],
    sleep: [...RAG_OPEN.slice(0, 5), 'olmeeelleemlo', ...RAG_OPEN.slice(6)],
    angry: ['.............', 'oo.........oo', 'opmmooooommpo', RAG_OPEN[3], 'olmelmlmlemmo', 'olmeeelleemlo', ...RAG_OPEN.slice(6)],
    dizzy: [...RAG_OPEN.slice(0, 4), 'olelelllelelo', 'olmelmlmlemmo', ...RAG_OPEN.slice(6)],
    eyeAnchors: [
      { x: 3, y: 4.5, width: 1.8, height: 1.8, pupilColor: '#274c77', sparkleColor: '#eef7ff' },
      { x: 8, y: 4.5, width: 1.8, height: 1.8, pupilColor: '#274c77', sparkleColor: '#eef7ff' },
    ],
  },
  {
    up: ['....ooo.', '...ommmo', '...ommo.', '..ommo..', '..ommo..', '.ommo...', '.olmo...', 'ollo....', 'ooo.....', '........'],
    mid: ['...ooo..', '..ommmo.', '..ommo..', '..ommo..', '..ommo..', '.ommo...', '.olmo...', 'ollo....', 'ooo.....', '........'],
    sway: ['.ooo....', 'ommmo...', '.ommo...', '..ommo..', '..ommo..', '.ommo...', '.olmo...', 'ollo....', 'ooo.....', '........'],
    curl: ['........', '.....ooo', '....ommo', '...ommo.', '..ommo..', '..ommo..', '.olmo...', 'ollo....', 'ooo.....', '........'],
    low: ['........', '.oooooo.', 'ommmmmmo', '.oooooo.', '........'],
    puff: BASE_TAIL_PUFF,
  },
  {
    stand: ['..ooooooooooo..', '.olllllllllllo.', 'olllllllllllllo', 'olllllllllllrro', 'ollllllllllrrro', 'occccccrrrrrro.', '..ooooooooooo..'],
    loaf: ['..ooooooooooo..', '.olllllllllllo.', 'olllllllllllllo', 'olllllllllllrro', 'ollllllllllrrro', 'olllllllllrrrro', 'orrrrrrrrrrrrro', '.ommooommmmooo.', '..ooooooooooo..'],
    sit: ['..ooooo.....', '.olllllo....', '.ollllllo...', '.olllllllo..', '.olllllllro.', '.ollllllrro.', '.ollcllrrroo', '.olccclrrrro', '.occcclrrro.', '..oooooooo..'],
  }
);

export const catSkins: Readonly<Record<string, PetSkinDefinition>> = Object.freeze({
  tuxedo: tuxedoCatSkin,
  orange: orangeCatSkin,
  calico: calicoCatSkin,
  'siamese-seal': siameseSealSkin,
  black: blackCatSkin,
  silver: silverCatSkin,
  ragdoll: ragdollCatSkin,
});

export type CatSkinId = keyof typeof catSkins;
