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
  English | <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  Drop a lifelike pixel pet companion onto any webpage — walks, leaps onto DOM cards, chases toys, naps in cardboard boxes, and purrs with synthesized 8-bit audio.<br />
  <strong>Zero external dependencies</strong> · Works with <strong>Vanilla JS / Vue 3 / React</strong>.
</p>

<p align="center">
  <strong><a href="https://pixel-pet-xi.vercel.app">Try the Live Playground →</a></strong>
</p>

```sh
npm i pixel-pet
```

<p align="center">
  <img src="./assets/banner.png" alt="pixel-pet banner" width="840" />
</p>

## Live Demo

<p align="center">
  <img src="./assets/demo.gif" alt="pixel-pet live demo" width="840" />
</p>

## Quick Start

### Vanilla JS

```ts
import { createPet } from 'pixel-pet';

const pet = createPet();
// Call pet.destroy() when unmounting
```

### Vue 3 (`pixel-pet/vue`)

`usePet` automatically manages mount, `<keep-alive>` pause/resume, and unmount lifecycles:

```vue
<script setup lang="ts">
import { usePet } from 'pixel-pet/vue';

const pet = usePet({ petId: 'main-cat', skin: 'tuxedo', platforms: ['.card'] });
// Pass a factory when binding a container ref: usePet(() => ({ container: pageRef.value }))
</script>

<template>
  <button @click="pet?.react('celebrate')">Celebrate</button>
</template>
```

### React (`pixel-pet/react`)

Handles mount/unmount cleanly (React 18+ StrictMode safe):

```tsx
import { usePet } from 'pixel-pet/react';

export function App() {
  const petRef = usePet({ petId: 'main-cat', skin: 'tuxedo', platforms: ['.card'] });
  return <button onClick={() => petRef.current?.react('celebrate')}>Celebrate</button>;
}
```

## Species, Skins & Props

<p align="center">
  <img src="./assets/atlas.png" alt="Built-in cat skins and interactive props" width="840" />
</p>

- **Cat (`cat`, built-in default)**: `tuxedo` *(default)* · `orange` · `calico` · `siamese-seal` · `black` · `silver` · `ragdoll`
- **Dog (`dog`, optional tree-shakable import `pixel-pet/species/dog`)**: `golden` *(default)* · `tricolor` · `cream`
- **Props (`PetProp`)**: `Wand` · `Yarn` · `Paper` · `Fish` · `Box` · `Cup`

```ts
import { createPet } from 'pixel-pet';
import { dog } from 'pixel-pet/species/dog';

// Call createPet multiple times to raise several pets together — they greet and interact
createPet({ species: 'cat', skin: 'tuxedo' });
createPet({ species: dog, skin: 'tricolor', sound: true });
```

## Platforms & Interactive Controls

By default pets roam along the bottom of the viewport. Mark any DOM element as a platform and pets will climb, perch, nap, and knock cups off its edges (automatically tracks DOM mutations, scrolling, and resizing):

```html
<section data-pet-platform="Card">...</section>
<section data-pet-ignore>Keep pets off this area</section>
```

```ts
import { createPet, PetProp } from 'pixel-pet';

const pet = createPet({ platforms: ['.card'] });

pet.dropProp(PetProp.Fish);       // Drop a prop: Wand / Yarn / Paper / Fish / Box / Cup (omit for random)
pet.react('celebrate');           // App event reactions: 'happy' | 'curious' | 'startle' | 'typing' | 'celebrate'
pet.triggerBehavior('curl-ball'); // Trigger behaviors: groom / head-bunt / knead / yawn / sunbathe / curl-ball ...
pet.addPlatform('.dialog');       // Dynamically manage platforms (addPlatform / removePlatform / setPlatforms)
pet.setSkin('ragdoll');           // Switch coat color; setSound(true, 0.3) toggles 8-bit audio
```

> **Interactive tips**: Stroke slowly to pet and hear purring · press and hold to pick up a dangling liquid cat · poke repeatedly to ruffle its fur and trigger a sulk (win it back with petting or dried fish) · enable `contextMenu: true` for a right-click prop menu.

## Lifelike Brain & Procedural Body

Instead of picking animations on a random timer, each pet runs a continuous internal state machine and expresses its mood through posture, tail physics, and eyes.

- **Needs-driven brain**: Hunger, boredom, grooming, and social needs rise over time and are relieved only by matching actions (eating dried fish, playing, grooming, petting). Decisions combine base weights, urgency, novelty decay, natural behavior chains (wake → stretch/yawn, eat → groom, knead → curl sleep, stumble → dignity groom), and circadian rhythm.
- **Procedural tail & spine**: An 8-segment spring chain blends hand-drawn tail poses with physical momentum (slow sway when relaxed, twitching tip when focused, wide lashing before getting annoyed, bottle-brush puff when startled). The back contour breathes, ripples while walking, arches under your cursor when petted, and lifts at the rump.
- **Live eyes & real-displacement gaits**: 2D eye tracking, light/arousal-driven pupil dilation, procedural blinks and slow-blinks; walking frames advance by actual pixel displacement (zero foot-sliding), switching to a 4-beat gallop during sprints.
- **Earned affection**: Hearts grow fastest when you meet a real need at the right time (feeding when hungry, playing when bored). Spamming the same interaction has diminishing returns.
- **Zero-asset 8-bit Web Audio**: Every meow, purr loop, footstep, yawn, sneeze, jump "brrp", and warning growl is synthesized in real time with stereo panning matched to screen position.

```ts
const pet = createPet({ metabolism: 1 }); // Need accumulation speed (0 disables needs)

const { mood, thought, attention } = pet.getState();
mood.hunger; // 0 full .. 1 starving (also boredom / grooming / social / arousal / energy)
thought;     // Last autonomous decision: chosen behavior, top candidates, driving urge
attention;   // Current focus: 'cursor' | 'prop' | 'peer' | 'typing' | 'point' | 'none'
```

## Configuration Reference (`createPet` / `usePet`)

| Option | Default | Description |
| --- | --- | --- |
| `petId` | *optional* | Persists position, bond, and energy across reloads; re-creating with the same ID replaces the previous instance |
| `species` / `skin` | `'cat'` / `'tuxedo'` | Species definition and coat skin ID |
| `platforms` / `ignore` | `undefined` / `'[data-pet-ignore]'` | Climbable platforms (selectors, elements, or coordinate rects) and ignored selector |
| `fences` | `undefined` | Rectangular enclosures (selectors, elements, or coordinate rects) |
| `container` / `autoDestroy` | `document.body` / `true` | Mount target; auto-destroys when container leaves the DOM (set `false` for Vue `<keep-alive>`) |
| `sound` / `volume` | `false` / `0.32` | Synthesized 8-bit audio toggle and volume |
| `contextMenu` / `watchTyping` | `false` / `true` | Right-click prop menu / react to keyboard typing |
| `propDrop` | auto-enabled | `{ enabled?: boolean; interval?: [number, number] }` |
| `speed` / `durations` | `1` / `undefined` | Global speed multiplier (`0.25–3`) / per-behavior duration overrides (ms) |
| `metabolism` / `bondRate` | `1` / `1` | Need accumulation rate / affection growth rate (`0` disables) |
| `proceduralTail` | `true` | Spring-chain procedural tail (`false` falls back to frame-by-frame tail) |
| `reducedMotion` | `'auto'` | `'auto'` follows OS `prefers-reduced-motion` / `'always'` / `'never'` |
| `zIndex` | `1000` | CSS stacking layer |

Controller methods: `walk()`, `jump()`, `sleep()`, `home()`, `triggerBehavior(id)`, `dropProp(propId?, x?)`, `react(signal, targetX?)`, `setSpecies(species, skinId?)`, `setSkin(skinId)`, `listSkins()`, `setSound(enabled, volume?)`, `setSpeed(speed)`, `setReducedMotion(mode)`, `addPlatform(target, label?)`, `removePlatform(target)`, `setPlatforms(platforms?)`, `addFence(target, label?)`, `removeFence(target)`, `setFences(fences?)`, `getState()`, `destroy()`.

## Platforms and two-way fences

`platforms` defines walkable top edges; `fences` defines rectangular two-way enclosures. Both accept a CSS selector, an `HTMLElement`, a coordinate rectangle `{ x, y, width, height, id?, label? }` (CSS pixels from the container/viewport top-left), or a mixed array.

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
pet.setFences([]); // Disable fences without affecting platforms
```

Outside pets can walk on a fence's roof and jump through the rectangle without entering it. Drag a pet inside to confine it, or drag it out to release it. Toys can be moved independently and pets ignore toys in other areas. Check `pet.getState().insideFence` for membership.

Use `setPlatforms` / `addPlatform` / `removePlatform` and `setFences` / `addFence` / `removeFence` to manage platforms and fences independently. Coordinate rectangles can specify a unique `id` to preserve identity across resizes/moves and allow removal by `id` string. The first matching fence wins for overlapping or nested boxes.

## Custom Species (Species Contract)

The core engine is species-agnostic. Only a single `stand` pixel frame is required to define a brand-new animal — everything else (poses, gaits, voice recipes, body language, rhythm, ethogram, metrics) gracefully falls back to defaults.

<details>
<summary><strong>View custom species example (Hamster) & contract overview</strong></summary>

| Field | Fallback when omitted |
| --- | --- |
| `frames` | Only `stand` is required; missing poses fall back along a chain to `stand` |
| `behaviors.extra` / `activities` | Generic behaviors (wander, sleep, stretch, yawn, play with props…) |
| `voice` | Generic footsteps, landing, chewing sounds (no cat meows) |
| `bodyLanguage` | Physics-only tail (dangles when held, relaxes when asleep), no purring |
| `rhythm` | `'crepuscular'` (also supports `'diurnal'`, `'nocturnal'`, or custom curves) |
| `needs` | Hunger 14m / Boredom 4m / Grooming 6m / Social 7m |
| `ethogram` / `routines` | Generic transitions (wake → stretch / yawn, etc.) |
| `metrics` / `gaits` / `poses` | Derived proportionally from sprite size; default `walk1..6` / `run1..4` |

```ts
import { auditSpecies, defineBehavior, definePet } from 'pixel-pet';

const wheelRun = defineBehavior({
  id: 'wheel-run',
  label: 'Wheel Run',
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
  name: 'Hamster',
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

auditSpecies(hamster).borrowed; // Lists built-in poses still borrowing fallback frames
```

</details>

## License

[MIT](./LICENSE) © 2026 luantao
