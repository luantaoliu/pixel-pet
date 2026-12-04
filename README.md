# pixel-pet

[![npm version](https://img.shields.io/npm/v/pixel-pet?color=276749&style=flat-square)](https://www.npmjs.com/package/pixel-pet)
[![license](https://img.shields.io/github/license/luantaoliu/pixel-pet?color=2c4338&style=flat-square)](./LICENSE)
[![zero dependency](https://img.shields.io/badge/dependencies-0-348660?style=flat-square)](https://www.npmjs.com/package/pixel-pet)

在任意网页里养一只会走、会跳、会互动的像素小宠物。**零外部依赖，原生 JS / Vue / React 通用** · [在线试玩](https://pixel-pet-xi.vercel.app)

<p align="center">
  <img src="https://raw.githubusercontent.com/luantaoliu/pixel-pet/main/assets/demo.gif" alt="pixel-pet live demo" width="840" />
</p>

## 安装

```bash
pnpm add pixel-pet
# 或 npm install pixel-pet
```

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

## 物种、毛色与多宠同屏

- **猫（`cat`，默认内置）**：`tuxedo`（默认）/ `orange` / `calico` / `siamese-seal` / `black` / `silver` / `ragdoll`
- **狗（`dog`，按需引入 `pixel-pet/species/dog`）**：`golden`（默认）/ `tricolor` / `cream`

```ts
import { createPet } from 'pixel-pet';
import { dog } from 'pixel-pet/species/dog';

// 调两次即可同屏养多只，会自动错开站位并相遇互动
createPet({ species: 'cat', skin: 'orange' });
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

pet.dropProp(PetProp.Fish);       // 扔道具：Wand / Yarn / Paper / Fish / Box / Cup
pet.react('celebrate');           // 业务联动：'happy' | 'curious' | 'startle' | 'typing' | 'celebrate'
pet.triggerBehavior('curl-ball'); // 手动触发动作：groom / head-bunt / hungry-meow / knead / shake-off / sneeze / yawn / sunbathe / curl-ball 等
pet.addPlatform('.dialog');       // 运行时动态增删踏板（removePlatform / setPlatforms）
pet.setSkin('ragdoll');           // 切换毛色；setSound(true, 0.3) 开关音效
```

> 玩法小提示：慢划撸毛呼噜、按住拎起变成液体猫、连戳会炸毛冷战（撸毛或喂小鱼干哄好）、开启 `contextMenu: true` 可右键快捷扔道具。

## 像真猫一样：需求驱动的大脑 + 程序化的身体

小猫不再「定时掷骰子」挑动作，而是有一套会随时间变化的内在状态，并把情绪写在尾巴和眼睛上。

**大脑（做什么）**

- **内在需求**：饥饿、无聊、想理毛、想陪伴四项需求随时间上涨，只有对应的行为能降下来（吃小鱼干 / 玩耍 / 舔毛 / 撸毛蹭蹭）；另有几秒内涨落的「兴奋度」。
- **效用选择**：每次决策 = 行为基础权重 × 需求紧迫度 × 新鲜感（刚做过的会腻）× 行为链（睡醒→伸懒腰/打哈欠、吃完→舔毛、踩奶→蜷睡、摔跤→强行理毛挽尊）× 昼夜节律（晨昏最活跃、凌晨最困）。
- **注意力**：附近持续晃动的光标会吸引它转眼去看，看久了会腻；光标停在脸旁不动，它会回你一个「慢眨眼」。
- **新行为**：`groom` 舔毛洗脸、`head-bunt` 竖尾巴走过来蹭光标、`hungry-meow` 饿了坐下喵喵讨食、`chatter` 对够不着的光标咔咔叫，以及睡梦中的抽动、跑酷后的喘气。

**身体（怎么动）**

- **程序化尾巴**：尾巴是一条 8 段弹簧链，在手绘尾巴造型之间平滑过渡，并随身体运动产生拖尾与甩动；放松时慢摆、专注时只抖尾尖、被戳烦了大幅甩尾（发怒前的预警）、开心时竖直颤抖、受惊炸成瓶刷、被拎起时自然下垂。
- **眼睛**：视线二维平滑追踪；瞳孔在放松时是细缝、狩猎/受惊/夜间放大；眨眼、慢眨眼、犯困半眯都由程序化眼睑完成。
- **步态**：起步加速、停步滑行，走路帧按**实际位移**推进（不再原地滑步），转身有翻面过渡。

```ts
const pet = createPet({ metabolism: 1 }); // 需求累积速度倍率，0 关闭需求系统

const { mood, thought, attention } = pet.getState();
mood.hunger;   // 0 刚吃饱 .. 1 饿坏了（同理 boredom / grooming / social / arousal / energy）
thought;       // 上一次自主决策：选了什么、前几名候选及其占比、当时最紧迫的需求
attention;     // 当前在看什么：'cursor' | 'prop' | 'peer' | 'typing' | 'point' | 'none'
```

> 自定义行为可在 `defineBehavior` 中声明 `relieves`（满足哪项需求）、`tempo`（`'active'` / `'restful'`）、`leadsTo`（之后更容易接什么）、`refractoryMs`（多久不想重复），并在 `resolveVisual` 里返回 `tail` 覆盖尾巴肢体语言。
>
> 没有任何食物来源（未开启自动掉落、也从未喂过）时，饥饿不会涨到讨食线以上，小猫不会对着喂不了它的页面一直叫。

## 常用配置（`createPet` / `usePet`）

| 参数 | 默认值 | 说明 |
|---|---|---|
| `petId` | 可选 | 刷新恢复位置/好感/精力；**同 ID 重复创建会自动销毁旧实例防叠加** |
| `species` / `skin` | `'cat'` / 默认毛色 | 物种与毛色 |
| `platforms` / `ignore` | `undefined` / `'[data-pet-ignore]'` | 踏板与排除区域选择器 |
| `container` / `autoDestroy` | `document.body` / `true` | 挂载容器；容器移出 DOM 自动销毁（`<keep-alive>` 设 `false` 可暂停并在恢复时续播） |
| `sound` / `volume` | `false` / `0.32` | 8-bit 音效开关与音量 |
| `contextMenu` / `watchTyping` | `false` / `true` | 右键菜单 / 打字互动 |
| `propDrop` | 自动掉落 | `{ enabled?: boolean; interval?: [number, number] }` |
| `speed` / `durations` | `1` / `undefined` | 整体节奏倍率（`0.25~3`）/ 单独覆盖某动作时长（ms） |
| `metabolism` | `1` | 饥饿/无聊/理毛/社交需求的累积速度倍率（`0` 关闭需求系统） |
| `proceduralTail` | `true` | 程序化弹簧尾巴（关闭后回退为逐帧尾巴） |
| `reducedMotion` | `'auto'` | `'auto'` 跟随系统「减少动态效果」（开启时宠物静止）/ `'always'` 始终静止 / `'never'` 始终播放 |
| `zIndex` | `1000` | 图层层级 |

完整返回方法：`walk()`、`jump()`、`sleep()`、`home()`、`triggerBehavior(id)`、`dropProp(propId?, x?)`、`react(signal, targetX?)`、`setSpecies(species, skinId?)`、`setSkin(skinId)`、`listSkins()`、`setSound(enabled, volume?)`、`setSpeed(speed)`、`setReducedMotion(mode)`、`addPlatform(target, label?)`、`removePlatform(target)`、`setPlatforms(selectors?)`、`getState()`、`destroy()`。

## License

[MIT](./LICENSE) © 2026 luantao
