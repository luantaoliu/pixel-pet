<p align="center">
  <img src="./assets/icon.svg" alt="pixel-pet icon" width="76" />
</p>

<h1 align="center">pixel-pet</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/pixel-pet"><img src="https://img.shields.io/npm/v/pixel-pet?color=276749&style=flat-square" alt="npm version" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/luantaoliu/pixel-pet?color=2c4338&style=flat-square" alt="license" /></a>
  <img src="https://img.shields.io/badge/dependencies-0-348660?style=flat-square" alt="zero dependency" />
  <a href="https://pixel-pet-xi.vercel.app"><img src="https://img.shields.io/badge/playground-online-348660?style=flat-square" alt="live playground" /></a>
</p>

<p align="center">
  <a href="./README.md">English</a> | 简体中文
</p>

<p align="center">
  在任意网页里养一只会走、会跳、会爬 DOM 卡片、会钻纸箱也会呼噜的像素小宠物。<br />
  <strong>零外部依赖</strong> · 原生 <strong>JS / Vue 3 / React</strong> 通用。
</p>

<p align="center">
  <strong><a href="https://pixel-pet-xi.vercel.app">打开在线试玩 →</a></strong>
</p>

```sh
npm i pixel-pet
```

<p align="center">
  <img src="./assets/banner.png" alt="pixel-pet banner" width="840" />
</p>

## 效果演示

<p align="center">
  <img src="./assets/demo.gif" alt="pixel-pet live demo" width="840" />
</p>

## 快速开始

### 原生 JS

```ts
import { createPet } from 'pixel-pet';

const pet = createPet();
// 卸载时调用 pet.destroy()
```

### Vue 3（建议用 `pixel-pet/vue` 的 `usePet`）

自动随组件挂载、`<keep-alive>` 激活/失活与卸载创建和销毁宠物，无需手写生命周期：

```vue
<script setup lang="ts">
import { usePet } from 'pixel-pet/vue';

const pet = usePet({ petId: 'main-cat', skin: 'tuxedo', platforms: ['.card'] });
// 绑定容器 ref 时传工厂函数：usePet(() => ({ container: pageRef.value }))
</script>

<template>
  <button @click="pet?.react('celebrate')">庆祝</button>
</template>
```

### React（建议用 `pixel-pet/react` 的 `usePet`）

自动处理挂载与卸载清理（兼容 React 18+ StrictMode）：

```tsx
import { usePet } from 'pixel-pet/react';

export function App() {
  const petRef = usePet({ petId: 'main-cat', skin: 'tuxedo', platforms: ['.card'] });
  return <button onClick={() => petRef.current?.react('celebrate')}>庆祝</button>;
}
```

## 物种、毛色与道具

<p align="center">
  <img src="./assets/atlas.png" alt="内置猫咪毛色与互动道具一览" width="840" />
</p>

- **猫（`cat`，默认内置）**：`tuxedo`（默认奶牛猫）· `orange` · `calico` · `siamese-seal` · `black` · `silver` · `ragdoll`
- **狗（`dog`，按需引入 `pixel-pet/species/dog`）**：`golden`（默认）· `tricolor` · `cream`
- **互动道具（`PetProp`）**：`Wand`（逗猫棒）· `Yarn`（毛线球）· `Paper`（纸团）· `Fish`（小鱼干）· `Box`（纸箱）· `Cup`（水杯）

```ts
import { createPet } from 'pixel-pet';
import { dog } from 'pixel-pet/species/dog';

// 调两次即可同屏养多只，会自动错开站位并相遇互动
createPet({ species: 'cat', skin: 'tuxedo' });
createPet({ species: dog, skin: 'tricolor', sound: true });
```

## 踏板与互动控制

默认在屏幕底部活动，也可让宠物踩在页面卡片顶部（自动感知 DOM 增删、滚动与缩放）：

```html
<section data-pet-platform="卡片">...</section>
<section data-pet-ignore>不让宠物踩</section>
```

```ts
import { createPet, PetProp } from 'pixel-pet';

const pet = createPet({ platforms: ['.card'] });

pet.dropProp(PetProp.Fish);       // 扔道具：Wand / Yarn / Paper / Fish / Box / Cup（不传则随机）
pet.react('celebrate');           // 业务联动：'happy' | 'curious' | 'startle' | 'typing' | 'celebrate'
pet.triggerBehavior('curl-ball'); // 手动触发动作：groom / head-bunt / knead / yawn / sunbathe / curl-ball 等
pet.addPlatform('.dialog');       // 运行时动态增删踏板（addPlatform / removePlatform / setPlatforms）
pet.setSkin('ragdoll');           // 切换毛色；setSound(true, 0.3) 开关音效
```

> **玩法小提示**：慢划撸毛呼噜 · 按住拎起变成液体猫 · 连戳会炸毛冷战（撸毛或喂小鱼干哄好）· 开启 `contextMenu: true` 可右键快捷扔道具。

## 像真猫一样：需求驱动的大脑 + 程序化的身体

小猫不再「定时掷骰子」挑动作，而是有一套会随时间变化的内在状态，并把情绪写在尾巴、脊背和眼睛上。

- **需求驱动大脑**：饥饿、无聊、想理毛、想陪伴四项需求随时间上涨，只有对应的行为能降下来（吃小鱼干 / 玩耍 / 舔毛 / 撸毛蹭蹭）。每次决策综合基础权重、需求紧迫度、新鲜感衰减、自然行为链（睡醒→伸懒腰/打哈欠、吃完→舔毛、踩奶→蜷睡、摔跤→强行理毛挽尊）以及昼夜节律。
- **程序化尾巴与脊背**：尾巴是一条 8 段弹簧链，在手绘尾巴造型之间平滑过渡并带有物理惯性（放松时慢摆、专注抖尾尖、烦躁大幅甩尾、受惊炸成瓶刷）；后背轮廓逐列做整像素起伏，呼吸起伏、走路波动、顺着摸背还会拱起来。
- **灵动眼睛与真实步态**：二维视线追踪、瞳孔随兴奋/环境缩放、程序化眨眼与慢眨眼；走路帧按**实际位移**推进（绝不原地滑步），冲刺自动切 4 拍奔跑步态。
- **真实好感度**：爱心不是靠连点刷出来的——饿的时候喂、无聊的时候陪玩、想被摸的时候摸才涨得快，反复刷同一互动收益递减，撸过头还会被嫌弃。
- **零素材 8-bit 合成音效**：每一声喵叫、呼噜循环、脚步、哈欠、喷嚏、跳上踏板时的 "brrp" 与低吼全部实时合成，并随小猫在屏幕上的位置做左右声像。

```ts
const pet = createPet({ metabolism: 1 }); // 需求累积速度倍率，0 关闭需求系统

const { mood, thought, attention } = pet.getState();
mood.hunger; // 0 刚吃饱 .. 1 饿坏了（同理 boredom / grooming / social / arousal / energy）
thought;     // 上一次自主决策：选了什么、前几名候选及其占比、当时最紧迫的需求
attention;   // 当前在看什么：'cursor' | 'prop' | 'peer' | 'typing' | 'point' | 'none'
```

## 常用配置（`createPet` / `usePet`）

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `petId` | 可选 | 刷新恢复位置/好感/精力；**同 ID 重复创建会自动销毁旧实例防叠加** |
| `species` / `skin` | `'cat'` / `'tuxedo'` | 物种与毛色 |
| `platforms` / `ignore` | `undefined` / `'[data-pet-ignore]'` | 踏板配置（选择器、DOM 元素或坐标矩形）与排除选择器 |
| `fences` | `undefined` | 双向围栏配置（选择器、DOM 元素或坐标矩形） |
| `container` / `autoDestroy` | `document.body` / `true` | 挂载容器；容器移出 DOM 自动销毁（`<keep-alive>` 设 `false` 可暂停并在恢复时续播） |
| `sound` / `volume` | `false` / `0.32` | 8-bit 音效开关与音量 |
| `contextMenu` / `watchTyping` | `false` / `true` | 右键菜单 / 打字互动 |
| `propDrop` | 自动掉落 | `{ enabled?: boolean; interval?: [number, number] }` |
| `speed` / `durations` | `1` / `undefined` | 整体节奏倍率（`0.25~3`）/ 单独覆盖某动作时长（ms） |
| `metabolism` / `bondRate` | `1` / `1` | 需求累积速度倍率 / 好感度增长速度倍率（`0` 关闭） |
| `proceduralTail` | `true` | 程序化弹簧尾巴（关闭后回退为逐帧尾巴） |
| `reducedMotion` | `'auto'` | `'auto'` 跟随系统「减少动态效果」/ `'always'` 始终静止 / `'never'` 始终播放 |
| `zIndex` | `1000` | 图层层级 |

完整返回方法：`walk()`、`jump()`、`sleep()`、`home()`、`triggerBehavior(id)`、`dropProp(propId?, x?)`、`react(signal, targetX?)`、`setSpecies(species, skinId?)`、`setSkin(skinId)`、`listSkins()`、`setSound(enabled, volume?)`、`setSpeed(speed)`、`setReducedMotion(mode)`、`addPlatform(target, label?)`、`removePlatform(target)`、`setPlatforms(platforms?)`、`addFence(target, label?)`、`removeFence(target)`、`setFences(fences?)`、`getState()`、`destroy()`。

## 踏板和双向围栏

`platforms` 用于配置普通踏板（仅使用矩形上沿），`fences` 用于配置双向围栏（独立管理，互不干扰）。两者都支持传入单个选择器、DOM 元素、坐标矩形 `{ x, y, width, height, id?, label? }`（CSS 像素，原点为容器/视口左上角）或混合数组。

```ts
const pet = createPet({
  platforms: [
    '.card',
    { x: 80, y: 160, width: 220, height: 4 }
  ],
  fences: [
    '.terminal',
    { x: 360, y: 200, width: 260, height: 190, id: 'pen' }
  ]
});
pet.setFences([]); // 只关闭围栏，不影响普通踏板
```

框外的宠物可在围栏顶边行走，主动跳跃可穿过矩形，落地后仍在框外。手动拖入才会切换到框内活动范围，拖出即可恢复。玩具可以单独拖动，宠物不会追逐其他区域的玩具。用 `pet.getState().insideFence` 判断宠物是否在框内。

`setPlatforms` / `addPlatform` / `removePlatform` 与 `setFences` / `addFence` / `removeFence` 分别管理踏板和围栏。坐标矩形可传可选的 `id`，用于在移动/缩放后保持身份，并支持按 `id` 字符串直接移除。重叠或嵌套时只采用先匹配的围栏。

## 新增一种动物：物种契约

核心不认识任何具体动物。新物种**只要求一帧 `stand` 画面**，其余（姿势帧、步态、叫声配方、肢体语言、节律、行为衔接、尺寸度量）全部可选并自动回退默认实现。

<details>
<summary><strong>展开查看自定义物种示例（仓鼠）与契约速览</strong></summary>

| 你提供 | 不提供时 |
| --- | --- |
| `frames` | 只有 `stand` 必填；其他内置姿势沿回退链借用已有帧，最终落到 `stand` |
| `behaviors.extra` / `activities` | 只有通用行为（闲逛、睡觉、伸懒腰、打哈欠、玩道具…） |
| `voice` | 只有落地、脚步、咀嚼等通用音效，不会发出猫叫 |
| `bodyLanguage` | 尾巴只遵循物理（被拎起下垂、睡着松弛），不呼噜 |
| `rhythm` | `'crepuscular'` 晨昏活跃（也支持 `'diurnal'`、`'nocturnal'` 或自定义曲线） |
| `needs` | 饥饿 14 / 无聊 4 / 理毛 6 / 陪伴 7（分钟） |
| `ethogram` / `routines` | 通用衔接（睡醒 → 伸懒腰 / 打哈欠 等） |
| `metrics` / `gaits` / `poses` | 按画布尺寸等比推算；默认 `walk1..6` / `run1..4` |

```ts
import { auditSpecies, defineBehavior, definePet } from 'pixel-pet';

const wheelRun = defineBehavior({
  id: 'wheel-run',
  label: '跑轮',
  activity: 'wheel-run',
  tags: ['play', 'exertion', 'sprint'],
  relieves: { boredom: 0.9 },
  tempo: 'active',
  weight: ctx => 0.4 + ctx.mood.boredom,
  enter: ctx => ctx.startActivity('wheel-run', 4000, { force: true }),
  resolveVisual: (_ctx, elapsed) => ({ pose: Math.floor(elapsed / 90) % 2 ? 'wheel2' : 'wheel1' }),
});

const hamster = definePet({
  id: 'hamster',
  name: '仓鼠',
  frames: { stand, walk1, walk2, sleep, wheel1, wheel2 },
  gaits: { walk: ['walk1', 'walk2'] },
  behaviors: { extra: [wheelRun], disable: ['sunbathe'] },
  voice: {
    squeak: (s, vol) => s.tone({ type: 'triangle', from: 2400, to: 3100, duration: 0.06, gain: vol * 0.2 }),
    greet: 'squeak',
  },
  rhythm: 'nocturnal',
  needs: { hunger: 6 },
  routines: { wake: ['wheel-run'] },
});

auditSpecies(hamster).borrowed; // 查看还有哪些内置姿势在借用回退帧
```

</details>

## License

[MIT](./LICENSE) © 2026 luantao
