import { registerBuiltins } from './builtins';
import { ensureStylesInjected } from './inject-style';
import { PetBrain } from './core/brain';
import { ParticleSystem } from './core/particle-system';
import { globalPetHub, PetHub } from './core/pet-hub';
import { contain, layoutFor, resolveOverlap } from './core/fences';
import { PetPhysics } from './core/physics';
import { capturePosition, restorePosition, type PetPosition } from './core/pet-position';
import { PlatformRegistry } from './core/platform-registry';
import { PropManager, type ActiveProp } from './core/prop-manager';
import { SoundEngine } from './core/sound';
import { clamp } from './core/spring';
import { listPropDefinitions } from './props/registry';
import {
  compileSpeciesSprites,
  drawPetPose,
  prerenderGrid,
  resolveSpine,
  resolveTailAnchor,
  SPRITE_PAD,
  type CompiledSpeciesSprites,
} from './render/pixel-composer';
import { postureLevel, type PostureLevel } from './render/posture';
import { SpineRig } from './render/spine-rig';
import { TailRig, type TailRaster } from './render/tail-rig';
import { renderPixelHeartsMarkup } from './render/pixel-hearts';
import {
  listSkinsForSpecies,
  resolveSkinForSpecies,
  resolveSpeciesAndSkin,
} from './species/registry';
import type {
  PlatformInput,
  PlatformOptions,
  PetController,
  PetOptions,
  PetPose,
  PetPropId,
  PetReactionSignal,
  PetSkinDefinition,
  PetSnapshot,
  PetSpeciesDefinition,
  PropDefinition,
  WorldLayout,
} from './types';

const localHubMap = new WeakMap<HTMLElement, PetHub>();

function getHubForContainer(localStage: HTMLElement | null): PetHub {
  if (!localStage) return globalPetHub;
  let hub = localHubMap.get(localStage);
  if (!hub) {
    hub = new PetHub();
    localHubMap.set(localStage, hub);
  }
  return hub;
}

function resolveContainer(container?: HTMLElement | string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  if (!container) return null;
  if (typeof container === 'string') {
    const found = document.querySelector<HTMLElement>(container);
    return found && found !== document.body ? found : null;
  }
  return container === document.body ? null : container;
}

interface PetDragState {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  lastX: number;
  lastY: number;
  lastTime: number;
  vx: number;
  vy: number;
  moved: boolean;
}

interface PropDragState {
  uid: number;
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  lastTime: number;
  vx: number;
  vy: number;
  moved: boolean;
}

/** Tracks live instances by explicit `petId` so HMR / repeated mounts replace instead of stacking duplicate pets. */
const activePetsById = new Map<string, PetController>();

/**
 * 创建并挂载一只像素宠物到页面上（框架无关，原生 JS / Vue / React 均可直接使用）。
 * 多次调用 `createPet()` 即可同屏养多只宠物，它们会自动互相感知并触发双宠互动。
 * 若传入相同 `petId`，会自动销毁旧的同 ID 实例避免重复叠加。
 */
export function createPet(options: PetOptions = {}): PetController {
  registerBuiltins();
  ensureStylesInjected();

  if (options.petId) {
    activePetsById.get(options.petId)?.destroy();
  }

  const initialResolved = resolveSpeciesAndSkin(options.species ?? 'cat', options.skin);
  if (!initialResolved) {
    throw new Error('[pixel-pet] 未找到指定物种，请传入有效物种 ID 或物种定义对象。');
  }

  let activeSpecies: PetSpeciesDefinition = initialResolved.species;
  let activeSkin: PetSkinDefinition | null = initialResolved.skin;
  let destroyed = false;
  let controller: PetController | null = null;

  const localStage = resolveContainer(options.container);
  const isLocalMode = !!localStage;
  const petHub = getHubForContainer(localStage);
  const registry = new PlatformRegistry();
  if (localStage) {
    if (typeof window !== 'undefined') {
      const computedPos = window.getComputedStyle(localStage).position;
      if (computedPos === 'static') localStage.style.position = 'relative';
    }
    registry.setRoot(localStage);
  }
  if (options.fences) registry.setFences(options.fences);
  if (options.platforms || options.ignore) {
    registry.setSelectors(options.platforms, options.ignore);
  }

  const contextMenuEnabled = options.contextMenu ?? false;
  const watchTypingEnabled = options.watchTyping ?? true;
  const autoDestroy = options.autoDestroy ?? true;
  const zIndex = options.zIndex ?? 1000;

  const getDisplayName = (): string => activeSkin?.name ?? activeSpecies.name;
  const getCanvasWidth = (): number => activeSpecies.grid.width * activeSpecies.pixelSize;
  const getCanvasHeight = (): number => activeSpecies.grid.height * activeSpecies.pixelSize;
  const getFootOffsetPx = (): number => activeSpecies.footBaseline * activeSpecies.pixelSize;

  const hasDom = typeof document !== 'undefined' && typeof window !== 'undefined';

  // ---------------------------------------------------------------------------
  // Core simulation instances
  // ---------------------------------------------------------------------------

  const physics = new PetPhysics();
  const particles = new ParticleSystem();
  const propManager = new PropManager(options.propDrop);
  const soundEngine = new SoundEngine(options.sound ?? false, options.volume ?? 0.32);

  let compiledSprites: CompiledSpeciesSprites | null = hasDom
    ? compileSpeciesSprites(activeSpecies, activeSkin)
    : null;
  physics.configureBounce(
    activeSpecies.personality.bounce.stiffness,
    activeSpecies.personality.bounce.damping
  );
  const brain = new PetBrain(activeSpecies, physics, propManager, particles, {
    sound: soundEngine,
    circadian: options.circadian ?? true,
    pounceCursor: options.pounceCursor ?? true,
    speed: options.speed,
    durations: options.durations,
    decisionInterval: options.decisionInterval,
    metabolism: options.metabolism,
    bondRate: options.bondRate,
  });

  // Procedural spring-chain tail (only for skins/species that ship a rig)
  const proceduralTailEnabled = options.proceduralTail ?? true;
  let tailRig: TailRig | null = null;
  function rebuildTailRig(): void {
    const rig = proceduralTailEnabled ? compiledSprites?.tail : null;
    tailRig = rig ? new TailRig(rig.length, rig.rampColors.length) : null;
  }
  rebuildTailRig();
  // Procedural back (breathing, gait flex, landing give, rising to a stroking hand)
  const spineRig = new SpineRig();
  let lastBodyX: number | null = null;
  let lastBodyY = 0;
  let lastHopY = 0;
  let lastVelY = 0;
  let lastFootfall = 0;
  let lastPosture: PostureLevel | null = null;
  let flipAnim: number | null = null;

  let savedPosition: PetPosition | undefined;
  let sleepRemaining = 0;
  const currentPath = hasDom ? window.location.pathname : '';
  const sessionKey = hasDom && options.petId ? `pixel-pet:session:${options.petId}` : null;
  if (sessionKey) {
    try {
      const saved = JSON.parse(localStorage.getItem(sessionKey) ?? 'null');
      if (saved && Number.isFinite(saved.energy) && saved.energy >= 0 && saved.energy <= 1 &&
        Number.isFinite(saved.savedAt) && saved.savedAt > 0) {
        brain.mood.energy = saved.energy;
        const awayMs = Math.max(0, Date.now() - saved.savedAt);
        brain.recoverEnergy(awayMs);
        if (!saved.path || saved.path === currentPath) {
          savedPosition = saved.position;
        }
        if (Number.isFinite(saved.affection)) brain.mood.affection = clamp(saved.affection, 0, 1);
        if (saved.drives && typeof saved.drives === 'object') {
          for (const name of ['hunger', 'boredom', 'grooming', 'social'] as const) {
            const level = saved.drives[name];
            if (Number.isFinite(level)) brain.mood[name] = clamp(level, 0, 1);
          }
          brain.drives.everFed = saved.drives.fed === true;
          brain.drives.evolveOffline(awayMs);
        }
        if (Number.isFinite(saved.sleepUntil)) sleepRemaining = clamp(saved.sleepUntil - Date.now(), 0, 16000);
      }
    } catch { /* Storage may be unavailable in embedded pages. */ }
  }

  function saveSession(): void {
    if (!sessionKey) return;
    const savedAt = hiddenAt ?? Date.now();
    try {
      const remaining = brain.activity === 'sleep' ? Math.max(0, brain.slotUntil - performance.now()) : 0;
      localStorage.setItem(sessionKey, JSON.stringify({
        savedAt,
        path: currentPath,
        energy: brain.mood.energy,
        affection: brain.mood.affection,
        drives: {
          hunger: brain.mood.hunger,
          boredom: brain.mood.boredom,
          grooming: brain.mood.grooming,
          social: brain.mood.social,
          fed: brain.drives.everFed,
        },
        sleepUntil: Date.now() + remaining,
        position: capturePosition(physics, getLayout()),
      }));
    } catch { /* The pet can still play in memory. */ }
  }

  const propUrlCache = new Map<string, string>();
  const propEls = new Map<number, HTMLDivElement>();

  let rafId = 0;
  let lastFrameTime = 0;
  let hiddenAt: number | null = null;
  let layoutDirty = true;
  let cachedLayout: WorldLayout | null = null;
  let lastDrawnKey = '';
  let reducedMotion = false;
  let motionPreference: 'auto' | 'always' | 'never' = options.reducedMotion ?? 'auto';
  let mediaQuery: MediaQueryList | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let mutationObserver: MutationObserver | null = null;
  let detachObserver: MutationObserver | null = null;
  let containerWasConnected = !!(localStage && localStage.isConnected);
  let mutationSyncQueued = false;
  let unsubscribePlatforms: (() => void) | null = null;
  let peerHandle: { id: string; unregister: () => void } | null = null;

  let petDrag: PetDragState | null = null;
  let propDrag: PropDragState | null = null;
  let suppressNextClick = false;
  let menuOpen = false;
  let menuEl: HTMLDivElement | null = null;

  // ---------------------------------------------------------------------------
  // Build stage DOM (only in browser environment)
  // ---------------------------------------------------------------------------

  let stageEl: HTMLDivElement | null = null;
  let fxCanvas: HTMLCanvasElement | null = null;
  let fxCtx: CanvasRenderingContext2D | null = null;
  let petEl: HTMLButtonElement | null = null;
  let shadowEl: HTMLDivElement | null = null;
  let bodyEl: HTMLDivElement | null = null;
  let spriteCanvas: HTMLCanvasElement | null = null;
  let spriteCtx: CanvasRenderingContext2D | null = null;

  function applyCanvasDimensions(): void {
    const w = getCanvasWidth();
    const h = getCanvasHeight();
    if (petEl) {
      petEl.style.width = `${w}px`;
      petEl.style.height = `${h}px`;
      petEl.setAttribute('aria-label', `${getDisplayName()}，可点击、撸毛、拖动，右键扔道具`);
    }
    // The ground shadow is as wide as the species' body
    if (shadowEl) shadowEl.style.width = `${brain.metrics.shadowWidth}px`;
    if (spriteCanvas) {
      // The canvas overhangs the hit box so a swinging tail is never clipped
      const ps = activeSpecies.pixelSize;
      const padX = SPRITE_PAD.x * ps;
      const padTop = SPRITE_PAD.top * ps;
      const fullW = w + padX * 2;
      const fullH = h + padTop + SPRITE_PAD.bottom * ps;
      spriteCanvas.width = fullW;
      spriteCanvas.height = fullH;
      spriteCanvas.style.position = 'absolute';
      spriteCanvas.style.left = `${-padX}px`;
      spriteCanvas.style.top = `${-padTop}px`;
      spriteCanvas.style.width = `${fullW}px`;
      spriteCanvas.style.height = `${fullH}px`;
    }
  }

  function toStageCoords(clientX: number, clientY: number): { x: number; y: number } {
    if (localStage && localStage.isConnected) {
      const rect = localStage.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top };
    }
    return { x: clientX, y: clientY };
  }

  function getPropSpriteUrl(def: PropDefinition): string {
    const cached = propUrlCache.get(def.id);
    if (cached) return cached;
    const offscreen = prerenderGrid(def.grid, def.palette);
    const url = offscreen.toDataURL('image/png');
    propUrlCache.set(def.id, url);
    return url;
  }

  function getWorld(): WorldLayout {
    if (!cachedLayout || layoutDirty) {
      cachedLayout = registry.measure(getCanvasWidth() / 2, getCanvasHeight());
      if (cachedLayout.fences) {
        if (!petDrag?.moved && physics.mode !== 'arc') {
          const previousY = physics.y;
          resolveOverlap(cachedLayout, physics, getCanvasWidth() / 2, cachedLayout.bodyHeight!);
          if (physics.y !== previousY && physics.mode === 'ground') physics.launchFreefall();
        }
        for (const prop of propManager.props) {
          if (prop.phase === 'dragged' || prop.phase === 'carried') continue;
          const before = prop.y;
          resolveOverlap(cachedLayout, prop, prop.width / 2, prop.height);
          if (before !== prop.y && prop.phase === 'grounded') prop.phase = 'falling';
        }
      }
      layoutDirty = false;
    }
    return cachedLayout;
  }

  function getLayout(): WorldLayout {
    const world = getWorld();
    return layoutFor(world, physics.x, physics.y, world.bodyHeight ?? getCanvasHeight(), physics.arcTargetSurfaceId);
  }

  function markLayoutDirty(): void {
    layoutDirty = true;
  }

  function syncResizeObserver(): void {
    if (!resizeObserver) return;
    resizeObserver.disconnect();
    if (localStage) resizeObserver.observe(localStage);
    for (const el of registry.getObservedElements()) {
      resizeObserver.observe(el);
    }
  }

  function resizeFxCanvas(): void {
    if (!fxCanvas || typeof window === 'undefined') return;
    const layout = getLayout();
    const w = Math.max(1, Math.round(layout.viewportWidth));
    const h = Math.max(1, Math.round(layout.viewportHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    fxCanvas.width = Math.round(w * dpr);
    fxCanvas.height = Math.round(h * dpr);
    fxCanvas.style.width = `${w}px`;
    fxCanvas.style.height = `${h}px`;
    fxCtx = fxCanvas.getContext('2d');
    if (fxCtx) fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // Context menu helpers
  // ---------------------------------------------------------------------------

  function closeMenu(): void {
    menuOpen = false;
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
  }

  function openMenu(clientX: number, clientY: number): void {
    if (!contextMenuEnabled || !stageEl) return;
    closeMenu();

    const menuW = 188;
    const menuH = 128;
    const x = clamp(clientX, 12, Math.max(12, window.innerWidth - menuW - 12));
    const y = clamp(clientY - menuH - 8, 12, Math.max(12, window.innerHeight - menuH - 12));

    const el = document.createElement('div');
    el.className = 'pp-menu';
    el.setAttribute('role', 'menu');
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;

    const profile = document.createElement('div');
    profile.className = 'pp-profile';
    const title = document.createElement('strong');
    title.textContent = getDisplayName();
    profile.appendChild(title);
    const hearts = document.createElement('span');
    hearts.className = 'pp-hearts';
    hearts.innerHTML = renderPixelHeartsMarkup(brain.mood.affection);
    profile.appendChild(hearts);
    el.appendChild(profile);

    const sep = document.createElement('div');
    sep.className = 'pp-menu-sep';
    el.appendChild(sep);

    const grid = document.createElement('div');
    grid.className = 'pp-menu-grid';
    for (const p of listPropDefinitions()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pp-menu-btn';
      btn.setAttribute('role', 'menuitem');
      btn.textContent = `${p.kind === 'treat' ? '喂' : '扔'}${p.name}`;
      btn.addEventListener('click', () => dropProp(p.id));
      grid.appendChild(btn);
    }
    el.appendChild(grid);

    stageEl.appendChild(el);
    menuEl = el;
    menuOpen = true;
  }

  // ---------------------------------------------------------------------------
  // Rendering helpers
  // ---------------------------------------------------------------------------

  function drawStatusVfx(now: number): void {
    if (!fxCtx) return;
    const act = brain.activity;
    // Effects sit where this species' head / nose actually is
    const metrics = brain.metrics;
    const halfWidth = getCanvasWidth() / 2;
    const headX = physics.x + physics.facing * (metrics.head.x - 4);
    const headY = physics.y - getCanvasHeight() + 14;

    if (act === 'sleep') {
      // Cozy breathing sleep bubble near nose
      const r = 3.2 + (Math.sin(now / 1050) * 0.5 + 0.5) * 4.2;
      const bx = physics.x + physics.facing * metrics.restNose.x;
      const by = physics.y - metrics.restNose.y;
      fxCtx.save();
      fxCtx.fillStyle = 'rgba(186, 224, 245, 0.58)';
      fxCtx.strokeStyle = 'rgba(92, 134, 168, 0.72)';
      fxCtx.lineWidth = 1.5;
      fxCtx.beginPath();
      fxCtx.arc(bx, by, r, 0, Math.PI * 2);
      fxCtx.fill();
      fxCtx.stroke();
      fxCtx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      fxCtx.fillRect(bx - r * 0.4, by - r * 0.45, 2, 2);
      fxCtx.restore();
    } else if (act === 'dizzy' || act === 'bonk') {
      // Orbiting pixel stars above head
      fxCtx.save();
      for (let i = 0; i < 3; i++) {
        const angle = now / 260 + (i * Math.PI * 2) / 3;
        const sx = physics.x + Math.cos(angle) * 20;
        const sy = headY - 6 + Math.sin(angle) * 5.5;
        fxCtx.fillStyle = i % 2 === 0 ? '#f4c542' : '#ffe478';
        fxCtx.fillRect(Math.round(sx) - 1, Math.round(sy) - 3, 2, 6);
        fxCtx.fillRect(Math.round(sx) - 3, Math.round(sy) - 1, 6, 2);
      }
      fxCtx.restore();
    } else if (act === 'angry') {
      // Pulsing pixel anger vein mark
      const pulse = 1 + Math.sin(now / 90) * 0.14;
      fxCtx.save();
      fxCtx.translate(headX - physics.facing * 10, headY - 8);
      fxCtx.scale(pulse, pulse);
      fxCtx.fillStyle = '#d9483b';
      fxCtx.fillRect(-5, -5, 4, 2);
      fxCtx.fillRect(-5, -5, 2, 4);
      fxCtx.fillRect(1, -5, 4, 2);
      fxCtx.fillRect(3, -5, 2, 4);
      fxCtx.fillRect(-5, 3, 4, 2);
      fxCtx.fillRect(-5, 1, 2, 4);
      fxCtx.fillRect(1, 3, 4, 2);
      fxCtx.fillRect(3, 1, 2, 4);
      fxCtx.restore();
    } else if (act === 'shake-off') {
      // Crisp flickering pixel shiver/vibration lines around the body while shaking off!
      const elapsed = now - brain.slotStartedAt;
      if (elapsed >= 220 && elapsed < 1040) {
        const phase = Math.floor(now / 58) % 3;
        const cx = Math.round(physics.x);
        const cy = Math.round(physics.y - getCanvasHeight() * 0.45);
        fxCtx.save();
        fxCtx.fillStyle = 'rgba(72, 86, 78, 0.72)';
        // Left & right spiky pixel vibration ticks `((` `))` that flicker in 3 phases
        const leftX = cx - (halfWidth - 10) - (phase === 1 ? 3 : 0);
        const rightX = cx + (halfWidth - 12) + (phase === 2 ? 3 : 0);
        const yOff = (phase - 1) * 3;
        // Left shiver zig-zag
        fxCtx.fillRect(leftX, cy - 12 + yOff, 3, 3);
        fxCtx.fillRect(leftX - 3, cy - 7 + yOff, 3, 5);
        fxCtx.fillRect(leftX, cy + 0 + yOff, 3, 3);
        // Right shiver zig-zag
        fxCtx.fillRect(rightX, cy - 10 - yOff, 3, 3);
        fxCtx.fillRect(rightX + 3, cy - 5 - yOff, 3, 5);
        fxCtx.fillRect(rightX, cy + 2 - yOff, 3, 3);
        // Top spiky fur flicker ticks above back
        fxCtx.fillStyle = 'rgba(98, 114, 104, 0.65)';
        fxCtx.fillRect(cx - 12 + phase * 6, cy - 28, 3, 5);
        fxCtx.fillRect(cx + 8 - phase * 5, cy - 30, 3, 5);
        fxCtx.restore();
      }
    } else if (act === 'sneeze') {
      // Crisp pixel sneeze-puff spray bursting out in front of the snout on ACHOO!
      const elapsed = now - brain.slotStartedAt;
      if (elapsed >= 1800 && elapsed < 2480) {
        const p = clamp((elapsed - 1800) / 680, 0, 1);
        const dir = physics.facing;
        const ox = Math.round(physics.x + dir * (metrics.restNose.x + 6 + p * 26));
        const oy = Math.round(physics.y - (metrics.restNose.y + 6) + p * 4);
        fxCtx.save();
        fxCtx.globalAlpha = 1 - p * 0.85;
        fxCtx.fillStyle = '#d4e9f7';
        // 3 radial pixel spray streaks + puffs
        fxCtx.fillRect(ox, oy - 8 - Math.round(p * 6), 5, 3);
        fxCtx.fillRect(ox + dir * 6, oy, 7, 3);
        fxCtx.fillRect(ox + dir * 2, oy + 7 + Math.round(p * 5), 5, 3);
        fxCtx.fillStyle = '#ffffff';
        fxCtx.fillRect(ox + dir * 12, oy - 5 - Math.round(p * 4), 3, 3);
        fxCtx.fillRect(ox + dir * 14, oy + 5 + Math.round(p * 4), 3, 3);
        fxCtx.restore();
      }
    } else if (act === 'sulk') {
      // Tiny moody pixel gloom cloud above head
      const bob = Math.sin(now / 420) * 1.5;
      const cx = Math.round(physics.x + physics.facing * 8);
      const cy = Math.round(headY - 12 + bob);
      fxCtx.save();
      fxCtx.fillStyle = 'rgba(104, 118, 126, 0.78)';
      fxCtx.fillRect(cx - 8, cy, 16, 6);
      fxCtx.fillRect(cx - 5, cy - 3, 10, 4);
      fxCtx.fillStyle = 'rgba(148, 164, 174, 0.65)';
      fxCtx.fillRect(cx - 4, cy + 8, 2, 3);
      fxCtx.fillRect(cx + 2, cy + 8, 2, 3);
      fxCtx.restore();
    }
  }

  function drawFxOverlay(now: number): void {
    if (!fxCtx || !fxCanvas) return;
    const layout = getLayout();
    fxCtx.clearRect(0, 0, layout.viewportWidth, layout.viewportHeight);

    drawStatusVfx(now);

    for (const p of particles.particles) {
      fxCtx.save();
      fxCtx.globalAlpha = clamp(p.opacity, 0, 1);
      fxCtx.translate(p.x, p.y);
      if (p.rotation) fxCtx.rotate((p.rotation * Math.PI) / 180);
      fxCtx.scale(p.flipX ? -p.scale : p.scale, p.scale);

      if (p.kind === 'emote' && p.text) {
        fxCtx.font = '700 13px ui-monospace, "PingFang SC", Menlo, sans-serif';
        fxCtx.textAlign = 'center';
        fxCtx.textBaseline = 'middle';
        fxCtx.lineWidth = 3;
        fxCtx.strokeStyle = 'rgba(255, 254, 250, 0.92)';
        fxCtx.strokeText(p.text, 0, 0);
        fxCtx.fillStyle = p.color;
        fxCtx.fillText(p.text, 0, 0);
      } else if (p.kind === 'dust') {
        fxCtx.fillStyle = p.color;
        fxCtx.beginPath();
        fxCtx.arc(0, 0, p.size * 0.5, 0, Math.PI * 2);
        fxCtx.fill();
      } else if (p.kind === 'crumb' || p.kind === 'confetti') {
        fxCtx.fillStyle = p.color;
        const w = p.kind === 'confetti' ? p.size * 1.4 : p.size;
        fxCtx.fillRect(-w * 0.5, -p.size * 0.5, w, p.size);
      } else if (p.kind === 'slash') {
        const u = p.size;
        const claws: ReadonlyArray<readonly [number, number]> = [
          [-4, -5], [-3, -4], [-2, -3], [-1, -2], [0, -1],
          [-5, -2], [-4, -1], [-3, 0], [-2, 1], [-1, 2], [0, 3], [1, 4],
          [-3, 3], [-2, 4], [-1, 5], [0, 6],
        ];
        fxCtx.fillStyle = '#4e352c';
        for (const [gx, gy] of claws) fxCtx.fillRect(gx * u + 1, gy * u + 1, u, u);
        fxCtx.fillStyle = p.color;
        for (const [gx, gy] of claws) fxCtx.fillRect(gx * u, gy * u, u, u);
        fxCtx.fillStyle = '#fffdf7';
        const star: ReadonlyArray<readonly [number, number]> = [
          [2, -3], [2, -2], [2, -1], [1, -2], [3, -2],
        ];
        for (const [gx, gy] of star) fxCtx.fillRect(gx * u, gy * u, u, u);
      }
      fxCtx.restore();
    }
  }

  function createPropElement(p: ActiveProp): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'pp-prop';
    el.title = `${p.def.name}（可点击或拖动逗它）`;

    const img = document.createElement('img');
    img.src = getPropSpriteUrl(p.def);
    img.alt = p.def.name;
    img.draggable = false;
    el.appendChild(img);

    el.addEventListener('pointerdown', e => onPropPointerDown(p.uid, e));
    el.addEventListener('pointermove', onPropPointerMove);
    el.addEventListener('pointerup', onPropPointerUp);
    el.addEventListener('pointercancel', onPropPointerUp);

    return el;
  }

  function syncPropView(): void {
    if (!stageEl) return;
    const list = propManager.props;
    const activeUids = new Set<number>();

    for (const p of list) {
      activeUids.add(p.uid);
      let el = propEls.get(p.uid);
      if (!el) {
        el = createPropElement(p);
        propEls.set(p.uid, el);
        if (petEl) {
          stageEl.insertBefore(el, petEl);
        } else {
          stageEl.appendChild(el);
        }
      }
      const draggable = !!p.def.draggable && p.phase !== 'swatted' && p.phase !== 'carried';
      el.classList.toggle('is-draggable', draggable);
      el.style.zIndex = p.def.kind === 'shelter' ? '2' : '';
      el.style.width = `${p.width}px`;
      el.style.height = `${p.height}px`;
      el.style.transform = `translate3d(${Math.round(p.x - p.width / 2)}px, ${Math.round(p.y - p.height)}px, 0) rotate(${p.rotation.toFixed(1)}deg) scale(${p.scale})`;
    }

    for (const [uid, el] of propEls) {
      if (!activeUids.has(uid)) {
        el.remove();
        propEls.delete(uid);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Main animation loop
  // ---------------------------------------------------------------------------

  function tick(now: number): void {
    if (destroyed) return;

    // Auto-handle container unmount or <keep-alive> detachment cleanly
    if (localStage) {
      if (localStage.isConnected) {
        containerWasConnected = true;
      } else if (containerWasConnected) {
        if (autoDestroy) {
          destroy();
          return;
        }
        // Paused while detached (e.g. Vue <keep-alive>); resume automatically once re-attached
        lastFrameTime = 0;
        rafId = requestAnimationFrame(tick);
        return;
      }
    } else if (autoDestroy && stageEl && !stageEl.isConnected) {
      destroy();
      return;
    }

    rafId = requestAnimationFrame(tick);

    const dt = lastFrameTime ? clamp((now - lastFrameTime) / 1000, 0, 0.033) : 0.016;
    lastFrameTime = now;

    if (document.hidden) return;

    const layout = petDrag?.moved ? getWorld() : getLayout();
    if (layout.roomId && !petDrag?.moved) contain(physics, layout);

    const { footingLost } = physics.reconcileWithLayout(layout);
    if (footingLost) brain.onFootingLost(now);

    const canAutoDrop = !reducedMotion && !petDrag && !propDrag;
    propManager.step(dt, now, getLayout(), canAutoDrop, {
      onLand(prop, surface, impact) {
        if (impact > 180) {
          particles.emitDust(prop.x, surface.y, clamp(impact / 600, 0.4, 1.2));
          brain.onNoise(prop.x, now);
        }
        options.onPropLand?.(prop.def.id);
      },
      onShatter(prop) {
        particles.emitCrumbs(prop.x, prop.y - 8, '#6ec4eb');
        particles.emitCrumbs(prop.x, prop.y - 8, '#fffdf8');
        particles.emitDust(prop.x, prop.y, 1.3);
        particles.emitEmote(prop.x, prop.y - 44, '哗啦!', '#58a8d8');
        soundEngine.play('crunch', 1.1);
      },
      onRemoved(prop, reason) {
        options.onPropRemoved?.(prop.def.id, reason);
      },
    }, getWorld());

    if (!reducedMotion) {
      const startX = physics.x, startY = physics.y;
      brain.step(dt, now, layout);
      const landing = physics.step(dt, layout, startX, startY);
      if (landing) brain.onLand(landing, now, layout);

      if (peerHandle && petHub.peerCount > 1 && !brain.isBusyForSocial) {
        const encounter = petHub.checkEncounter(
          peerHandle.id,
          now,
          activeSpecies.temperament.aloofness
        );
        if (encounter) {
          brain.onPeerEncounter(encounter.peer, encounter.kind, now);
        }
      }
    } else if (physics.mode !== 'ground') {
      physics.perch(layout.platforms[layout.platforms.length - 1] ?? layout.floor, physics.x);
    }

    particles.step(dt);
    drawFxOverlay(now);
    syncPropView();

    // Sound follows the pet: stereo position, the purr loop, and a soft pat for every footfall
    if (soundEngine.enabled) {
      soundEngine.pan = clamp((physics.x / Math.max(1, layout.viewportWidth)) * 2 - 1, -1, 1) * 0.8;
      soundEngine.setPurr(reducedMotion ? 0 : brain.purrLevel);
      if (!reducedMotion && physics.mode === 'ground' && physics.groundSpeed > 8) {
        const footfall = Math.floor(physics.stridePhase * 4);
        if (footfall !== lastFootfall) {
          lastFootfall = footfall;
          soundEngine.play('step', clamp(physics.groundSpeed / 130, 0.3, 1.3));
        }
      }
    }

    const visual = brain.resolveVisual(now);
    const { pose, breath, shakeX } = visual;
    const scaleY = reducedMotion ? 1 : clamp(physics.squash.value + breath, 0.52, 1.48);
    const scaleX = reducedMotion ? 1 : 1 / Math.sqrt(Math.max(0.45, scaleY));
    const tiltDeg = reducedMotion ? 0 : physics.tilt.value;
    const hopY = reducedMotion ? 0 : Math.min(0, physics.hop.value * 0.08);

    // Turning around is a quick paper-flip instead of an instant mirror
    const targetFlip = physics.facing > 0 ? -1 : 1;
    if (flipAnim === null || reducedMotion) flipAnim = targetFlip;
    flipAnim += (targetFlip - flipAnim) * (1 - Math.exp(-dt * 26));
    if (Math.abs(targetFlip - flipAnim) < 0.03) flipAnim = targetFlip;
    const flipX = Math.abs(flipAnim) < 0.16 ? 0.16 * (flipAnim < 0 ? -1 : 1) : flipAnim;

    // Lying down / getting up settles with a soft plop instead of an instant pose swap
    const posture = postureLevel(pose, activeSpecies.poses);
    if (lastPosture !== null && posture !== lastPosture && physics.mode === 'ground' && !reducedMotion) {
      physics.squash.impulse(posture < lastPosture ? -0.95 : 0.85);
    }
    lastPosture = posture;

    // Real body motion drives the procedural parts (back first: the tail root rides on the rump)
    const unit = activeSpecies.pixelSize;
    const stepDt = Math.max(dt, 1 / 240);
    const velX = lastBodyX === null ? 0 : (physics.x - lastBodyX) / stepDt;
    const velY = lastBodyX === null ? 0 : (physics.y - lastBodyY + (hopY - lastHopY)) / stepDt;
    let spineOffsets: number[] | null = null;
    let spineKey = '';
    const spineStrip =
      compiledSprites && !reducedMotion ? resolveSpine(compiledSprites, pose, !!tailRig) : null;
    if (!reducedMotion) spineRig.step(dt, visual.spine, (velY - lastVelY) / unit);
    if (spineStrip) {
      const warp = spineRig.warp(spineStrip);
      spineOffsets = warp.offsets;
      spineKey = warp.key;
    }
    lastVelY = velY;

    // Procedural tail: fed with the body's real motion so it trails, whips and settles on its own
    let tailRaster: TailRaster | null = null;
    if (tailRig && compiledSprites && !reducedMotion) {
      const anchor = resolveTailAnchor(compiledSprites, pose);
      if (anchor) {
        const ps = unit;
        // The tail root rides up and down with the rump
        let rumpLift = 0;
        if (spineStrip && spineOffsets) {
          const col = Math.max(0, Math.min(spineStrip.top.length - 1, Math.floor(anchor.x) - spineStrip.x));
          if (anchor.y - spineStrip.top[col] <= 3) rumpLift = spineOffsets[col];
        }
        tailRig.step(dt, {
          rootX: anchor.x,
          rootY: anchor.y - rumpLift,
          shape: anchor.shape,
          intent: visual.tail,
          velX: (-physics.facing * velX) / ps,
          velY: velY / ps,
          grounded: physics.mode === 'ground',
          groundY: activeSpecies.grid.height,
          tilt: ((tiltDeg * Math.PI) / 180) * (physics.facing > 0 ? -1 : 1),
        });
        tailRaster = tailRig.rasterize();
      }
    }
    lastBodyX = physics.x;
    lastBodyY = physics.y;
    lastHopY = hopY;

    if (petEl) {
      const px = Math.round(physics.x - getCanvasWidth() / 2);
      const py = Math.round(physics.y - getFootOffsetPx());
      petEl.style.transform = `translate3d(${px}px, ${py}px, 0)`;
      petEl.dataset.activity = brain.activity;
      petEl.dataset.pose = pose;
    }

    if (bodyEl) {
      // Pivot switching: hang from scruff (top) when held, plant on feet (bottom) otherwise
      bodyEl.style.transformOrigin = physics.mode === 'held' ? '50% 15%' : '50% 100%';
      bodyEl.style.transform = `translate3d(${shakeX.toFixed(1)}px, ${hopY.toFixed(1)}px, 0) rotate(${tiltDeg.toFixed(2)}deg) scale(${(scaleX * flipX).toFixed(3)}, ${scaleY.toFixed(3)})`;
    }

    if (shadowEl) {
      const alt = physics.getAltitude(layout);
      const ratio = clamp(alt / 180, 0, 1);
      const shadowScale = (1 - ratio * 0.65) * clamp(scaleX, 0.75, 1.35);
      shadowEl.style.transform = `translate3d(-50%, ${Math.round(alt)}px, 0) scale(${shadowScale.toFixed(3)}, 1)`;
      shadowEl.style.opacity = String(
        clamp((1 - ratio * 0.75) * (physics.mode === 'held' ? 0.45 : 0.85), 0.1, 0.9)
      );
    }

    // Redraw only when something visible changed (pose, eye pixels, or tail pixels)
    const eyes = reducedMotion
      ? { lookX: brain.gaze, lookY: 0, dilation: 0.4, lid: 0 }
      : { ...brain.eyes, lid: Math.max(brain.eyes.lid, visual.lid) };
    const ps = activeSpecies.pixelSize;
    const eyeKey = `${Math.round(eyes.lookX * 0.45 * ps)},${Math.round(eyes.lookY * 0.3 * ps)},${Math.round(eyes.dilation * 2 * ps)},${Math.round(eyes.lid * 2 * ps)}`;
    const ears = reducedMotion ? null : visual.ears;
    const drawKey = `${activeSpecies.id}:${activeSkin?.id ?? ''}:${pose}:${eyeKey}:${spineKey}:${ears ?? ''}:${tailRaster?.key ?? ''}`;
    if (drawKey !== lastDrawnKey && spriteCtx && compiledSprites) {
      lastDrawnKey = drawKey;
      drawPetPose(spriteCtx, compiledSprites, pose, { eyes, tail: tailRaster, spine: spineOffsets, ears });
    }
  }

  // ---------------------------------------------------------------------------
  // Pointer & keyboard handlers
  // ---------------------------------------------------------------------------

  function onPetPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !petEl) return;
    closeMenu();
    petEl.setPointerCapture(event.pointerId);
    suppressNextClick = false;
    petDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: physics.x,
      originY: physics.y,
      lastX: event.clientX,
      lastY: event.clientY,
      lastTime: performance.now(),
      vx: 0,
      vy: 0,
      moved: false,
    };
  }

  function onPetPointerMove(event: PointerEvent): void {
    const now = performance.now();

    if (!petDrag) {
      if (event.pointerType === 'mouse') {
        const pt = toStageCoords(event.clientX, event.clientY);
        brain.onHoverMove(pt.x, now, getLayout());
        // Where along the body the hand is (sprite space: 0 = nose side), so the back can rise to meet it
        if (petEl) {
          const rect = petEl.getBoundingClientRect();
          const along = (event.clientX - rect.left) / Math.max(1, rect.width);
          const facingRight = physics.facing > 0;
          brain.onStroke((facingRight ? 1 - along : along) * activeSpecies.grid.width, now);
        }
      }
      return;
    }

    if (petDrag.pointerId !== event.pointerId) return;
    const dx = event.clientX - petDrag.startX;
    const dy = event.clientY - petDrag.startY;
    if (!petDrag.moved && Math.hypot(dx, dy) < 5) return;

    if (!petDrag.moved) {
      petDrag.moved = true;
      brain.onDragStart(now);
    }

    const dtSec = Math.max(0.012, (now - petDrag.lastTime) / 1000);
    petDrag.vx = petDrag.vx * 0.4 + ((event.clientX - petDrag.lastX) / dtSec) * 0.6;
    petDrag.vy = petDrag.vy * 0.4 + ((event.clientY - petDrag.lastY) / dtSec) * 0.6;
    petDrag.lastX = event.clientX;
    petDrag.lastY = event.clientY;
    petDrag.lastTime = now;

    const layout = getWorld();
    physics.x = clamp(petDrag.originX + dx, layout.minX, layout.maxX);
    physics.y = clamp(petDrag.originY + dy, layout.minY, layout.floor.y);
    brain.onDragMove(petDrag.vx, petDrag.vy);
  }

  function onPetPointerUp(event: PointerEvent): void {
    if (!petDrag || petDrag.pointerId !== event.pointerId) return;
    const released = petDrag;
    petDrag = null;
    const now = performance.now();
    const cancelled = event.type !== 'pointerup';
    suppressNextClick = released.moved || cancelled;
    if (!released.moved) return;

    const world = getWorld();
    if (world.fences) resolveOverlap(world, physics, getCanvasWidth() / 2, world.bodyHeight!);
    const fresh = !cancelled && now - released.lastTime < 90;
    brain.onDragEnd(fresh ? released.vx * 0.65 : 0, fresh ? released.vy * 0.65 : 0, now);
  }

  function onPetPointerEnter(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || petDrag) return;
    brain.onHoverEnter(performance.now());
  }

  function onPetPointerLeave(): void {
    brain.onHoverLeave();
    brain.onStroke(null, performance.now());
  }

  function onPetClick(event: MouseEvent): void {
    if (suppressNextClick && event.detail !== 0) {
      suppressNextClick = false;
      return;
    }
    suppressNextClick = false;
    closeMenu();
    brain.onTap(performance.now(), getLayout());
  }

  function onPetContextMenu(event: MouseEvent): void {
    if (!contextMenuEnabled) return;
    event.preventDefault();
    openMenu(event.clientX, event.clientY);
  }

  function onPetKeyDown(event: KeyboardEvent): void {
    if (petDrag) return;
    const layout = getLayout();
    const now = performance.now();

    if (event.key === 'Home') {
      event.preventDefault();
      home();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const current = layout.allSurfaces.find(s => s.id === physics.groundedSurfaceId) ?? layout.floor;
      const dir: -1 | 1 = event.key === 'ArrowLeft' ? -1 : 1;
      physics.facing = dir;
      const start = physics.x;
      physics.perch(current, physics.x + dir * 24);
      if (layout.fences) physics.step(0, layout, start, physics.y);
      physics.squash.impulse(0.9);
    } else if (event.key === 'ArrowUp' || event.key === ' ') {
      event.preventDefault();
      brain.commandJump(layout, now);
    } else if (event.key === 'Escape') {
      closeMenu();
    }
  }

  function onPropPointerDown(uid: number, event: PointerEvent): void {
    if (event.button !== 0) return;
    const prop = propManager.props.find(p => p.uid === uid);
    if (!prop || prop.phase === 'swatted' || prop.phase === 'consumed' || prop.phase === 'carried') return;
    (event.currentTarget as HTMLElement | null)?.setPointerCapture(event.pointerId);

    if (prop.def.draggable) propManager.dragTo(prop, prop.x, prop.y, performance.now());
    propDrag = {
      uid,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      lastTime: performance.now(),
      vx: 0,
      vy: 0,
      moved: false,
    };
  }

  function onPropPointerMove(event: PointerEvent): void {
    if (!propDrag || propDrag.pointerId !== event.pointerId) return;
    const prop = propManager.props.find(p => p.uid === propDrag!.uid);
    if (!prop) {
      propDrag = null;
      return;
    }
    const dx = event.clientX - propDrag.startX;
    const dy = event.clientY - propDrag.startY;
    if (!propDrag.moved && Math.hypot(dx, dy) < 4) return;
    if (!prop.def.draggable) return;

    const now = performance.now();
    const dtSec = Math.max(0.012, (now - propDrag.lastTime) / 1000);
    propDrag.moved = true;
    propDrag.vx = propDrag.vx * 0.4 + ((event.clientX - propDrag.lastX) / dtSec) * 0.6;
    propDrag.vy = propDrag.vy * 0.4 + ((event.clientY - propDrag.lastY) / dtSec) * 0.6;
    propDrag.lastX = event.clientX;
    propDrag.lastY = event.clientY;
    propDrag.lastTime = now;

    const layout = getWorld();
    const pt = toStageCoords(event.clientX, event.clientY);
    propManager.dragTo(prop, clamp(pt.x, 16, layout.viewportWidth - 16),
      clamp(pt.y + prop.height * 0.4, 24, layout.viewportHeight), now);
    prop.rotation = clamp(-propDrag.vx * 0.04, -35, 35);
  }

  function onPropPointerUp(event: PointerEvent): void {
    if (!propDrag || propDrag.pointerId !== event.pointerId) return;
    const drag = propDrag;
    propDrag = null;
    const prop = propManager.props.find(p => p.uid === drag.uid);
    if (!prop) return;

    if (!drag.moved) {
      if (brain.onShelterPoke(prop.uid, performance.now())) return;
      const pt = toStageCoords(event.clientX, event.clientY);
      propManager.poke(prop, pt.x);
      return;
    }
    const world = getWorld();
    if (world.fences && event.type === 'pointerup') {
      resolveOverlap(world, prop, prop.width / 2, prop.height);
    }
    const fresh = performance.now() - drag.lastTime < 90;
    prop.phase = 'falling';
    prop.vx = fresh ? clamp(drag.vx * 0.55, -620, 620) : 0;
    prop.vy = fresh ? clamp(drag.vy * 0.55, -620, 620) : 0;
    prop.angularVelocity = clamp(prop.vx * 0.7, -360, 360);
  }

  // ---------------------------------------------------------------------------
  // Global document event listeners
  // ---------------------------------------------------------------------------

  function onWindowPointerMove(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || propDrag) return;
    const pt = toStageCoords(event.clientX, event.clientY);
    brain.onPointerTrack(pt.x, pt.y, performance.now());
  }

  function onWindowPointerDown(event: PointerEvent): void {
    if (!menuOpen) return;
    if (menuEl && menuEl.contains(event.target as Node)) return;
    closeMenu();
  }

  function onDocumentInput(event: Event): void {
    if (!watchTypingEnabled) return;
    const target = event.target as HTMLElement | null;
    if (!target || !(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    const rect = target.getBoundingClientRect();
    const pt = toStageCoords(rect.left + rect.width / 2, rect.top);
    brain.react('typing', pt.x, performance.now());
  }

  function onWindowResize(): void {
    markLayoutDirty();
    resizeFxCanvas();
  }

  function onWindowScroll(): void {
    markLayoutDirty();
  }

  function onVisibilityChange(): void {
    const now = performance.now();
    if (document.hidden) {
      hiddenAt = Date.now();
      saveSession();
      lastFrameTime = 0;
    } else {
      lastFrameTime = 0;
      markLayoutDirty();
      if (hiddenAt !== null) {
        const awayMs = Date.now() - hiddenAt;
        hiddenAt = null;
        brain.onReturnFromBackground(awayMs, now);
      }
    }
  }

  function onReducedMotionChange(): void {
    reducedMotion =
      motionPreference === 'always' || (motionPreference === 'auto' && !!mediaQuery?.matches);
  }

  function setReducedMotion(mode: 'auto' | 'always' | 'never'): void {
    motionPreference = mode;
    onReducedMotionChange();
    lastFrameTime = 0;
  }

  // ---------------------------------------------------------------------------
  // Public Controller API
  // ---------------------------------------------------------------------------

  function walk(): void {
    closeMenu();
    brain.commandWalk(getLayout(), performance.now());
  }

  function jump(): void {
    closeMenu();
    brain.commandJump(getLayout(), performance.now());
  }

  function home(): void {
    closeMenu();
    const layout = getLayout();
    const target = layout.platforms[layout.platforms.length - 1] ?? layout.floor;
    physics.facing = -1;
    physics.perch(target, target.right - 24);
    physics.squash.impulse(1.8);
  }

  function sleep(): void {
    closeMenu();
    brain.commandSleep(performance.now());
  }

  function triggerBehavior(behaviorId: string): boolean {
    closeMenu();
    return brain.triggerBehavior(behaviorId, getLayout(), performance.now());
  }

  function dropProp(propId?: PetPropId, x?: number): void {
    closeMenu();
    const gift = propManager.spawn(getLayout(), propId, x);
    // Given by the host/user rather than by the timed drop: it bonds like a real present
    if (gift) gift.fromUser = true;
  }

  function setSpecies(speciesInput: string | PetSpeciesDefinition, skinId?: string): void {
    const resolved = resolveSpeciesAndSkin(speciesInput, skinId);
    if (!resolved) return;
    closeMenu();
    activeSpecies = resolved.species;
    activeSkin = resolved.skin;
    compiledSprites = hasDom ? compileSpeciesSprites(resolved.species, resolved.skin) : null;
    rebuildTailRig();
    // A different animal: new proportions, voice and rhythm before anything is measured or drawn
    brain.setSpecies(resolved.species);
    spineRig.reset();
    lastPosture = null;
    markLayoutDirty();
    applyCanvasDimensions();
    lastDrawnKey = '';
    options.onSpeciesChange?.(resolved.species.id);
    if (resolved.skin) options.onSkinChange?.(resolved.skin.id);
  }

  function setSkin(skinId: string): boolean {
    const found = resolveSkinForSpecies(activeSpecies, skinId);
    if (!found) return false;
    activeSkin = found;
    compiledSprites = hasDom ? compileSpeciesSprites(activeSpecies, found) : null;
    rebuildTailRig();
    applyCanvasDimensions();
    lastDrawnKey = '';
    physics.squash.impulse(1.6);
    options.onSkinChange?.(found.id);
    return true;
  }

  function listSkins(): string[] {
    return listSkinsForSpecies(activeSpecies).map(s => s.id);
  }

  function setSound(enabled: boolean, volume?: number): void {
    soundEngine.configure(enabled, volume);
  }

  function react(signal: PetReactionSignal, targetX?: number): void {
    brain.react(signal, targetX, performance.now());
  }

  function addPlatform(target: PlatformInput, label?: string): void {
    registry.addPlatform(target, label);
  }

  function removePlatform(target: PlatformInput): void {
    registry.removePlatform(target);
  }

  function setPlatforms(selectors?: PlatformOptions, ignoreSelector?: string): void {
    registry.setSelectors(selectors, ignoreSelector);
  }

  function addFence(target: PlatformInput, label?: string): void {
    registry.addFence(target, label);
  }

  function removeFence(target: PlatformInput): void {
    registry.removeFence(target);
  }

  function setFences(fences?: PlatformOptions): void {
    registry.setFences(fences);
  }

  function getState(): PetSnapshot {
    const layout = getLayout();
    const surface = layout.allSurfaces.find(s => s.id === physics.groundedSurfaceId);
    const { pose } = brain.resolveVisual(performance.now());
    return {
      speciesId: activeSpecies.id,
      speciesName: activeSpecies.name,
      skinId: activeSkin?.id ?? null,
      skinName: getDisplayName(),
      activity: brain.activity,
      pose,
      x: physics.x,
      y: physics.y,
      facing: physics.facing,
      insideFence: !!layout.roomId,
      surfaceLabel: surface?.label ?? '空中',
      mood: { ...brain.mood },
      propScores: brain.propScores,
      activeProps: propManager.props.length,
      soundEnabled: soundEngine.enabled,
      reducedMotion,
      thought: brain.thought,
      attention: brain.attention,
    };
  }

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    saveSession();
    if (hasDom) {
      cancelAnimationFrame(rafId);
      closeMenu();
      for (const el of propEls.values()) el.remove();
      propEls.clear();
      stageEl?.remove();
      stageEl = null;
      mediaQuery?.removeEventListener('change', onReducedMotionChange);
      window.removeEventListener('pagehide', saveSession);
      window.removeEventListener('resize', onWindowResize);
      window.removeEventListener('scroll', onWindowScroll, true);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerdown', onWindowPointerDown);
      document.removeEventListener('input', onDocumentInput);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    peerHandle?.unregister();
    resizeObserver?.disconnect();
    mutationObserver?.disconnect();
    detachObserver?.disconnect();
    unsubscribePlatforms?.();
    soundEngine.destroy();
    particles.clear();
    propManager.clear();
    if (options.petId && controller && activePetsById.get(options.petId) === controller) {
      activePetsById.delete(options.petId);
    }
  }

  // ---------------------------------------------------------------------------
  // Mount to DOM & start loop
  // ---------------------------------------------------------------------------

  if (hasDom) {
    stageEl = document.createElement('div');
    stageEl.className = isLocalMode ? 'pp-stage is-local' : 'pp-stage';
    stageEl.style.zIndex = String(zIndex);

    fxCanvas = document.createElement('canvas');
    fxCanvas.className = 'pp-fx-canvas';
    fxCanvas.setAttribute('aria-hidden', 'true');
    stageEl.appendChild(fxCanvas);

    petEl = document.createElement('button');
    petEl.type = 'button';
    petEl.className = 'pp-pet';
    petEl.style.zIndex = '1';

    shadowEl = document.createElement('div');
    shadowEl.className = 'pp-shadow';
    shadowEl.setAttribute('aria-hidden', 'true');
    petEl.appendChild(shadowEl);

    bodyEl = document.createElement('div');
    bodyEl.className = 'pp-body';
    spriteCanvas = document.createElement('canvas');
    spriteCanvas.setAttribute('aria-hidden', 'true');
    bodyEl.appendChild(spriteCanvas);
    petEl.appendChild(bodyEl);

    stageEl.appendChild(petEl);
    (localStage ?? document.body).appendChild(stageEl);

    applyCanvasDimensions();
    spriteCtx = spriteCanvas.getContext('2d');
    resizeFxCanvas();

    petEl.addEventListener('pointerdown', onPetPointerDown);
    petEl.addEventListener('pointermove', onPetPointerMove);
    petEl.addEventListener('pointerup', onPetPointerUp);
    petEl.addEventListener('pointercancel', onPetPointerUp);
    petEl.addEventListener('lostpointercapture', onPetPointerUp);
    petEl.addEventListener('pointerenter', onPetPointerEnter);
    petEl.addEventListener('pointerleave', onPetPointerLeave);
    petEl.addEventListener('click', onPetClick);
    petEl.addEventListener('contextmenu', onPetContextMenu);
    petEl.addEventListener('keydown', onPetKeyDown);

    mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    onReducedMotionChange();
    mediaQuery.addEventListener('change', onReducedMotionChange);

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        markLayoutDirty();
        if (isLocalMode) resizeFxCanvas();
      });
    }

    if (typeof MutationObserver !== 'undefined') {
      const observeRoot = localStage ?? document.body;
      mutationObserver = new MutationObserver(mutations => {
        let relevant = false;
        for (const m of mutations) {
          const target = m.target as Node | null;
          if (stageEl && target && stageEl.contains(target)) continue;
          if (
            target instanceof HTMLElement &&
            (target.classList.contains('pp-stage') || target.closest('.pp-stage'))
          ) {
            continue;
          }
          relevant = true;
          break;
        }
        if (!relevant || mutationSyncQueued) return;
        mutationSyncQueued = true;
        queueMicrotask(() => {
          mutationSyncQueued = false;
          if (destroyed) return;
          markLayoutDirty();
          syncResizeObserver();
        });
      });
      mutationObserver.observe(observeRoot, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-pet-platform', 'data-pet-ignore', 'class', 'style'],
      });

      if (isLocalMode && autoDestroy && document.body) {
        detachObserver = new MutationObserver(() => {
          if (!localStage) return;
          if (localStage.isConnected) {
            containerWasConnected = true;
          } else if (containerWasConnected) {
            destroy();
          }
        });
        detachObserver.observe(document.body, { childList: true, subtree: true });
      }
    }

    syncResizeObserver();

    window.addEventListener('pagehide', saveSession);
    window.addEventListener('resize', onWindowResize, { passive: true });
    window.addEventListener('scroll', onWindowScroll, { passive: true, capture: true });
    window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
    window.addEventListener('pointerdown', onWindowPointerDown, { passive: true });
    document.addEventListener('input', onDocumentInput, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  unsubscribePlatforms = registry.subscribe(() => {
    markLayoutDirty();
    syncResizeObserver();
  });

  // Initial perch (auto-offset when multiple pets share the same stage)
  const world = getWorld();
  const restoreLayout = savedPosition && world.fences
    ? layoutFor(world, savedPosition.x * world.viewportWidth, savedPosition.y * world.viewportHeight, world.bodyHeight!)
    : world;
  const initialSurface = restoreLayout.platforms[restoreLayout.platforms.length - 1] ?? restoreLayout.floor;
  const autoX = clamp(
    initialSurface.right - 28 - petHub.peerCount * 110,
    initialSurface.left,
    initialSurface.right
  );
  physics.facing = -1;
  physics.perch(initialSurface, options.initialX ?? autoX);
  restorePosition(physics, restoreLayout, savedPosition);
  if (world.fences) {
    const before = physics.y;
    resolveOverlap(world, physics, getCanvasWidth() / 2, world.bodyHeight!);
    if (before !== physics.y) physics.launchFreefall();
  }
  if (sleepRemaining > 0 && physics.mode === 'ground') {
    brain.enter('sleep', sleepRemaining, performance.now(), { priority: 1, force: true });
  }

  peerHandle = petHub.register(
    () => ({
      id: peerHandle?.id ?? '',
      speciesId: activeSpecies.id,
      x: physics.x,
      y: physics.y,
      surfaceId: physics.groundedSurfaceId,
      busy: brain.isBusyForSocial,
    }),
    (other, kind, now) => {
      brain.onPeerEncounter(other, kind, now);
    }
  );

  if (hasDom) {
    rafId = requestAnimationFrame(tick);
  }

  controller = {
    walk,
    jump,
    home,
    sleep,
    triggerBehavior,
    dropProp,
    setSpecies,
    setSkin,
    listSkins,
    setSound,
    setSpeed: speed => brain.setSpeed(speed),
    setReducedMotion,
    react,
    addPlatform,
    removePlatform,
    setPlatforms,
    addFence,
    removeFence,
    setFences,
    getState,
    destroy,
  };

  if (options.petId) {
    activePetsById.set(options.petId, controller);
  }

  return controller;
}
