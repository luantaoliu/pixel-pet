# pixel-pet

[![npm version](https://img.shields.io/npm/v/pixel-pet?color=276749&style=flat-square)](https://www.npmjs.com/package/pixel-pet)
[![license](https://img.shields.io/github/license/luantaoliu/pixel-pet?color=2c4338&style=flat-square)](./LICENSE)
[![zero dependency](https://img.shields.io/badge/dependencies-0-348660?style=flat-square)](https://www.npmjs.com/package/pixel-pet)

在任意网页里养一只会走、会跳、会互动的像素小宠物。**零外部依赖，原生 JS / Vue / React / 博客通用。**

<p align="center">
  <img src="https://raw.githubusercontent.com/luantaoliu/pixel-pet/main/assets/demo.gif" alt="pixel-pet live demo" width="840" />
</p>

它会自己踩在页面卡片顶部散步、打盹、跑酷，定时掉出小玩具玩耍，你也可以随时撸它、拎起来甩、右键扔道具，甚至在表单提交成功时让它放彩纸一起庆祝。

## 安装

```bash
pnpm add pixel-pet
# 或
npm install pixel-pet
```

## 快速开始

引入 `createPet`，一行代码即可在页面养一只奶牛猫：

```ts
import { createPet } from 'pixel-pet';

const pet = createPet();
```

## 选择物种与毛色

- **小猫（`cat`，默认内置）**：高冷傲娇；突发跑酷；拍飞道具
  - 可选毛色（`skin`）：`tuxedo`（奶牛猫，默认）、`orange`（橘猫）、`calico`（三花）、`siamese-seal`（海豹重点暹罗）、`black`（黑猫）、`silver`（银渐层）、`ragdoll`（布偶）
- **小狗（`dog`，按需引入）**：社牛粘人；叼球邀功；追尾转圈
  - 可选毛色（`skin`）：`golden`（经典黄白，默认）、`tricolor`（三色黑背）、`cream`（奶油浅金）

```ts
import { createPet } from 'pixel-pet';
import { dog } from 'pixel-pet/species/dog';

// 养一只橘猫
createPet({ species: 'cat', skin: 'orange' });

// 或者养一只小狗并开启 8-bit 音效
createPet({ species: dog, skin: 'tricolor', sound: true });
```

## 多只宠物同屏互动

调两次 `createPet()` 就能同时养两只，它们会自动错开站位；在同一块踏板上靠近时还会互相嗅嗅打招呼，或者高冷地一巴掌拍走对方：

```ts
import { createPet } from 'pixel-pet';
import { dog } from 'pixel-pet/species/dog';

const cat = createPet({ species: 'cat', skin: 'tuxedo', platforms: ['.card'] });
const puppy = createPet({ species: dog, skin: 'golden', platforms: ['.card'] });
```

## 让宠物踩在你的页面卡片上（支持动态增减）

默认情况下宠物在屏幕底部活动。如果你想让它踩在页面里的卡片、导航栏或弹窗顶上，以下方式都会**自动感知 DOM 动态变化**（卡片出现、消失、缩放、滚动都会自动适配）：

### 方式一：给元素加 HTML 属性（最推荐）

```html
<!-- 加上属性即成为踏板，去掉属性宠物会自动悬空掉下去 -->
<section data-pet-platform="主卡片">...</section>

<!-- 不想被踩的区域 -->
<section data-pet-ignore>...</section>
```

### 方式二：初始化时传 CSS 选择器

```ts
const pet = createPet({
  platforms: ['.card', '.panel'],
});
```

### 方式三：运行时用方法动态增删（同时支持类名和 DOM 元素）

```ts
// 传类名 / 选择器
pet.addPlatform('.dialog');
pet.removePlatform('.dialog');

// 传具体 DOM 元素（第二个参数 label 可选）
const el = document.querySelector('#special-box') as HTMLElement;
pet.addPlatform(el, '特殊区域');
pet.removePlatform(el);

// 整体替换选择器规则（传空数组清空）
pet.setPlatforms(['.card', '.dialog']);
```

## 扔道具 & 联动业务事件

通过导出的 `PetProp` 枚举，可以直接给宠物扔道具或喂零食：

```ts
import { createPet, PetProp } from 'pixel-pet';

const pet = createPet();

// 主动扔道具 / 喂小鱼干
pet.dropProp(PetProp.Wand);  // 小木棒
pet.dropProp(PetProp.Yarn);  // 毛线球
pet.dropProp(PetProp.Paper); // 小纸团
pet.dropProp(PetProp.Fish);  // 小鱼干

// 例如表单提交成功 / 订单核销成功时放彩纸庆祝
pet.react('celebrate');

// 切换毛色或开关音效
pet.setSkin('ragdoll');
pet.setSound(true, 0.3);

// 离开页面或组件卸载时销毁
pet.destroy();
```

## 在 Vue / React 中使用

### Vue 3

```vue
<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { createPet, type PetController } from 'pixel-pet';

let pet: PetController | null = null;

onMounted(() => {
  pet = createPet({ species: 'cat', skin: 'tuxedo', platforms: ['.card'] });
});

onBeforeUnmount(() => pet?.destroy());
</script>
```

### React

```tsx
import { useEffect, useRef } from 'react';
import { createPet, type PetController } from 'pixel-pet';

export function App() {
  const petRef = useRef<PetController | null>(null);

  useEffect(() => {
    const pet = createPet({ species: 'cat', skin: 'tuxedo', platforms: ['.card'] });
    petRef.current = pet;
    return () => pet.destroy();
  }, []);

  return <button onClick={() => petRef.current?.react('celebrate')}>庆祝</button>;
}
```

## 可以怎么和它玩？

- **拖动逗猫棒**：在猫够得着的地方轻轻移动，它会追过去、蹲下再拍。把玩具停住几秒，它会转去做别的事，再晃动又能引起注意。
- **观察体力**：追逐和挥爪会消耗精力。玩累后猫会打盹，睡醒又会玩。试玩页把鼠标停在顶部动作名称上，可以看到精力、道具吸引力和继续自由活动的分数。

- **慢划它的背**：撸毛呼噜（小狗会直接翻肚皮求摸）
- **按住拎起来甩**：拎起后颈变成软绵绵的液体猫，随惯性钟摆摆荡，松手后 Q 弹落地
- **连续狂戳**：小猫会炸毛冷战，轻撸或喂小鱼干才会原谅你；小狗会开心转圈
- **右键宠物**（开启 `contextMenu: true` 时）：打开快捷菜单，随时扔小木棒、毛线球、小纸团或喂小鱼干
- **页面里打字**：它会转头看你、轻抖耳朵

## 配置参数（`createPet(options)`）

| 参数 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `petId` | `string` | 可选 | 刷新后恢复所在踏板、相对位置、朝向、好感、剩余睡眠和精力。精力在离开期间恢复，多只宠物分别设置 ID |
| `species` | `'cat' \| PetSpeciesDefinition` | `'cat'` | 宠物物种，小狗通过 `pixel-pet/species/dog` 引入 |
| `skin` | `string` | 物种默认毛色 | 宠物毛色 |
| `platforms` | `string \| string[]` | `undefined` | 自动识别为踏板的 CSS 选择器 |
| `ignore` | `string` | `'[data-pet-ignore]'` | 排除不让宠物踩踏的选择器 |
| `container` | `HTMLElement \| string` | `document.body` | 挂载容器；传具体元素则限制在该容器内活动 |
| `initialX` | `number` | 右侧边缘 | 初始水平位置（多宠同屏时未传会自动错开） |
| `sound` | `boolean` | `false` | 是否开启 8-bit 像素音效 |
| `volume` | `number` | `0.32` | 音效音量（`0` ~ `1`） |
| `propDrop` | `{ enabled?: boolean; interval?: [number, number] }` | 自动掉落 | 定时随机掉落道具的配置 |
| `circadian` | `boolean` | `true` | 昼夜作息（深夜爱打盹，清晨爱伸懒腰） |
| `contextMenu` | `boolean` | `false` | 是否允许右键宠物弹出快捷扔道具菜单 |
| `watchTyping` | `boolean` | `true` | 在输入框打字时是否做出反应 |
| `speed` | `number` | `1` | 整体动作与行为节奏倍率（`0.25` ~ `3`）；`< 1` 整体偏慵懒，同时会放慢移动与帧率 |
| `durations` | `Partial<Record<PetActivity, number \| [number, number]>>` | `undefined` | 单独指定某个动作持续时长（ms），如 `{ sunbathe: [30000, 45000] }`，不影响移动与帧率，优先级高于 `speed` |
| `decisionInterval` | `[number, number]` | `[8500, 16000]` | 自主切换下一个行为的间隔区间（ms） |
| `zIndex` | `number` | `40` | 宠物图层层级 |
| `onSpeciesChange` | `(speciesId: string) => void` | `undefined` | 物种切换回调 |
| `onSkinChange` | `(skinId: string) => void` | `undefined` | 毛色切换回调 |
| `onPropLand` | `(propId: string) => void` | `undefined` | 道具落地回调 |
| `onPropRemoved` | `(propId: string, reason: 'swatted' \| 'eaten') => void` | `undefined` | 道具离场回调 |

### 控制方法（`createPet()` 返回值）

- `dropProp(propId?, x?)`：扔出指定道具（推荐传入 `PetProp.Wand` / `PetProp.Yarn` / `PetProp.Paper` / `PetProp.Fish`，不传则随机）
- `react(signal, targetX?)`：触发即时反应（`'happy'` / `'curious'` / `'startle'` / `'typing'` / `'celebrate'`）
- `setSpecies(species, skinId?)` / `setSkin(skinId)` / `listSkins()`：切换或查询物种与毛色
- `setSound(enabled, volume?)`：开关音效与调节音量
- `addPlatform(target, label?)` / `removePlatform(target)` / `setPlatforms(selectors?)`：动态增删或替换踏板（支持类名或 DOM 元素）
- `walk()` / `jump()` / `sleep()` / `home()` / `triggerBehavior(id)`：手动控制动作
- `getState()`：获取当前状态快照
- `destroy()`：销毁实例并清理所有事件与 DOM

## License

[MIT](./LICENSE) © 2026 luantao
