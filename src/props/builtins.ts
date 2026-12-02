import type { PropDefinition } from '../types';
import { defineProp } from './registry';

/** 小木棒：彩羽 + 小铃铛 + 木棍，支持拖拽逗宠 */
export const wandProp: PropDefinition = defineProp({
  id: 'wand',
  name: '小木棒',
  kind: 'toy',
  pixelSize: 3,
  batsBeforeSwat: 2,
  draggable: true,
  accentColor: '#e56b6f',
  physics: {
    gravity: 1350,
    bounciness: 0.42,
    friction: 4.5,
    spinFactor: 1.15,
  },
  palette: {
    o: '#422c24',
    s: '#c98e54', // bamboo stick
    d: '#9f6838', // stick shadow
    y: '#f5c754', // bell gold
    r: '#e86f68', // coral feather
    p: '#f4a29c', // light pink feather
    t: '#62a88c', // teal feather tip
    w: '#fff8ec', // string / highlight
  },
  grid: [
    '..........ooo.',
    '.........orpro',
    '........orrtto',
    '.......owrpto.',
    '......owoyoo..',
    '.....osoo.....',
    '....osdo......',
    '...osdo.......',
    '..osdo........',
    '.osdo.........',
    'osdo..........',
    'ooo...........',
  ],
});

/** 毛线球：滚动弹性好，猫猫轻拨两下后直接抽飞出屏 */
export const yarnBallProp: PropDefinition = defineProp({
  id: 'yarn',
  name: '毛线球',
  kind: 'toy',
  pixelSize: 3,
  batsBeforeSwat: 2,
  draggable: true,
  accentColor: '#588976',
  physics: {
    gravity: 1450,
    bounciness: 0.58,
    friction: 2.2,
    spinFactor: 1.8,
  },
  palette: {
    o: '#294037',
    m: '#588976',
    l: '#7fb39d',
    d: '#3e6656',
    h: '#b7decb',
  },
  grid: [
    '...oooo...',
    '..olhllo..',
    '.olmmlmdo.',
    'olmdmlmdmo',
    'omdmlmdmmo',
    'ommlmdmmdo',
    'odmmdmddo.',
    '.odddddoo.',
    '..ooooo.oo',
    '........oo',
  ],
});

/** 皱纸团：轻飘飘一拍就飞很远 */
export const paperBallProp: PropDefinition = defineProp({
  id: 'paper',
  name: '小纸团',
  kind: 'toy',
  pixelSize: 3,
  batsBeforeSwat: 1,
  draggable: true,
  accentColor: '#b7b1a3',
  physics: {
    gravity: 1150,
    bounciness: 0.52,
    friction: 3.1,
    spinFactor: 2.1,
  },
  palette: {
    o: '#6f6a5e',
    w: '#fffdf7',
    s: '#e5dfd1',
    d: '#c7c0b0',
  },
  grid: [
    '..ooo....',
    '.owwwoo..',
    'owswswwo.',
    'owsdswswo',
    'oswdsswdo',
    '.osdddsdo',
    '..ooosoo.',
    '....ooo..',
  ],
});

/** 小鱼干：一次性零食，猫猫跑过来啃光冒碎屑与爱心，提升好感度 */
export const driedFishProp: PropDefinition = defineProp({
  id: 'fish',
  name: '小鱼干',
  kind: 'treat',
  pixelSize: 3,
  draggable: true,
  accentColor: '#d69049',
  physics: {
    gravity: 1400,
    bounciness: 0.28,
    friction: 6.0,
    spinFactor: 0.9,
  },
  palette: {
    o: '#4b3326',
    b: '#d89b58',
    l: '#f2c785',
    d: '#a66d37',
    e: '#2c1e16',
    w: '#fff6e0',
  },
  grid: [
    '....ooooo....',
    '..oollllboo.o',
    '.olewllbbbdoo',
    'olllllbbbddbo',
    '.obbbbddddboo',
    '..oodddddoo.o',
    '....ooooo....',
  ],
});

export const builtinProps: readonly PropDefinition[] = [
  wandProp,
  yarnBallProp,
  paperBallProp,
  driedFishProp,
];
