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
pet.triggerBehavior('curl-ball'); // 手动触发动作：knead / shake-off / sneeze / yawn / sunbathe / curl-ball 等
pet.addPlatform('.dialog');       // 运行时动态增删踏板（removePlatform / setPlatforms）
pet.setSkin('ragdoll');           // 切换毛色；setSound(true, 0.3) 开关音效
```

> 玩法小提示：慢划撸毛呼噜、按住拎起变成液体猫、连戳会炸毛冷战（撸毛或喂小鱼干哄好）、开启 `contextMenu: true` 可右键快捷扔道具。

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
| `zIndex` | `1000` | 图层层级 |

完整返回方法：`walk()`、`jump()`、`sleep()`、`home()`、`triggerBehavior(id)`、`dropProp(propId?, x?)`、`react(signal, targetX?)`、`setSpecies(species, skinId?)`、`setSkin(skinId)`、`listSkins()`、`setSound(enabled, volume?)`、`setSpeed(speed)`、`addPlatform(target, label?)`、`removePlatform(target)`、`setPlatforms(selectors?)`、`getState()`、`destroy()`。

## License

[MIT](./LICENSE) © 2026 luantao
