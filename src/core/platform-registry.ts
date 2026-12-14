import { addFence } from './fences';
import type { PlatformConfig, PlatformInput, PlatformOptions, PlatformSurface, WorldLayout } from '../types';

interface RegisteredPlatform {
  id: string;
  element: HTMLElement;
  label: string;
  enabled: boolean;
}

type LayoutListener = () => void;

export const VIEWPORT_FLOOR_ID = '__pixel_pet_floor__';

let nextPlatformId = 1;

/**
 * Instantiable platform registry supporting:
 * 1. Programmatic registration via addPlatform(el | selector) / removePlatform(el | selector)
 * 2. CSS selector auto-discovery (platforms: ['.card', '.panel'])
 * 3. Raw HTML attribute discovery ([data-pet-platform])
 * 4. [data-pet-ignore] / ignoreSelector exclusions
 * 5. Both global viewport stages and local container stages
 */
function isElement(value: unknown): value is HTMLElement {
  return typeof value === 'object' && value !== null && 'getBoundingClientRect' in value;
}

class RegionBucket {
  selectors: string[] = [];
  elements = new Map<HTMLElement, string | undefined>();
  configs = new Map<PlatformConfig, string | undefined>();

  set(input?: PlatformOptions): void {
    this.selectors = [];
    this.elements.clear();
    this.configs.clear();
    const items: readonly PlatformInput[] = input == null ? [] : Array.isArray(input) ? input : [input];
    for (const item of items) {
      if (item) this.add(item);
    }
  }

  add(target: PlatformInput, label?: string): boolean {
    if (typeof target === 'string') {
      const items = target.split(',').map(s => s.trim()).filter(Boolean);
      let changed = false;
      for (const sel of items) {
        if (!this.selectors.includes(sel)) {
          this.selectors.push(sel);
          changed = true;
        }
      }
      return changed;
    }
    if (isElement(target)) {
      const next = label;
      if (this.elements.has(target) && this.elements.get(target) === next) return false;
      this.elements.set(target, next);
      return true;
    }
    if (target.element) {
      const next = label ?? target.label;
      if (this.elements.has(target.element) && this.elements.get(target.element) === next) return false;
      this.elements.set(target.element, next);
      return true;
    }
    this.configs.set(target, label ?? target.label);
    return true;
  }

  remove(target: PlatformInput): boolean {
    if (typeof target === 'string') {
      const keys = new Set(target.split(',').map(s => s.trim()).filter(Boolean));
      let changed = false;
      const next = this.selectors.filter(s => !keys.has(s));
      if (next.length !== this.selectors.length) {
        this.selectors = next;
        changed = true;
      }
      for (const config of [...this.configs.keys()]) {
        if (config.selector && keys.has(config.selector)) {
          this.configs.delete(config);
          changed = true;
        } else if (config.id && keys.has(config.id)) {
          this.configs.delete(config);
          changed = true;
        }
      }
      return changed;
    }
    if (isElement(target)) return this.elements.delete(target);
    if (target.element) return this.elements.delete(target.element);
    if (this.configs.delete(target)) return true;
    if (target.id) {
      for (const config of [...this.configs.keys()]) {
        if (config.id === target.id) {
          this.configs.delete(config);
          return true;
        }
      }
    }
    return false;
  }

  hasAny(): boolean {
    return this.selectors.length > 0 || this.elements.size > 0 || this.configs.size > 0;
  }

  allSelectors(): string[] {
    const out = [...this.selectors];
    for (const config of this.configs.keys()) {
      if (config.selector) out.push(config.selector);
    }
    return out;
  }
}

export class PlatformRegistry {
  private entries = new Map<HTMLElement, RegisteredPlatform>();
  private elementIds = new WeakMap<HTMLElement, string>();
  private listeners = new Set<LayoutListener>();
  private platformBucket = new RegionBucket();
  private fenceBucket = new RegionBucket();
  private ignoreSelector = '[data-pet-ignore]';
  private rootEl: HTMLElement | null = null;

  private getStableElementId(element: HTMLElement): string {
    let id = this.elementIds.get(element);
    if (!id) {
      id = `el-${nextPlatformId++}`;
      this.elementIds.set(element, id);
    }
    return id;
  }

  /** Binds this registry to a local container element (null = global viewport). */
  setRoot(root: HTMLElement | null): void {
    this.rootEl = root;
    this.notify();
  }

  /** Replace declarative platforms without touching fences or registered elements. */
  setSelectors(input?: PlatformOptions, ignoreSelector?: string): void {
    this.platformBucket.set(input);
    if (ignoreSelector !== undefined) {
      this.ignoreSelector = ignoreSelector.trim()
        ? `[data-pet-ignore], ${ignoreSelector.trim()}`
        : '[data-pet-ignore]';
    }
    this.notify();
  }

  /** Replace rectangular fences without touching normal platforms. */
  setFences(input?: PlatformOptions): void {
    this.fenceBucket.set(input);
    this.notify();
  }

  /** Adds a platform by CSS selector, HTMLElement, or coordinate rect. */
  addPlatform(target: PlatformInput, label?: string): void {
    if (isElement(target)) {
      this.register(target, label ?? '', true);
      return;
    }
    if (typeof target !== 'string' && target.element) {
      this.register(target.element, label ?? target.label ?? '', true);
      return;
    }
    if (this.platformBucket.add(target, label)) this.notify();
  }

  /** Removes a platform by CSS selector, HTMLElement, config object, or rect id. */
  removePlatform(target: PlatformInput): void {
    if (isElement(target)) {
      this.unregister(target);
      if (this.platformBucket.remove(target)) this.notify();
      return;
    }
    if (typeof target !== 'string' && target.element) {
      this.unregister(target.element);
      if (this.platformBucket.remove(target)) this.notify();
      return;
    }
    if (this.platformBucket.remove(target)) this.notify();
  }

  /** Adds a fence by CSS selector, HTMLElement, or coordinate rect. */
  addFence(target: PlatformInput, label?: string): void {
    if (this.fenceBucket.add(target, label)) this.notify();
  }

  /** Removes a fence by CSS selector, HTMLElement, config object, or rect id. */
  removeFence(target: PlatformInput): void {
    if (this.fenceBucket.remove(target)) this.notify();
  }

  hasSelectors(): boolean {
    return this.platformBucket.hasAny();
  }

  getSelectors(): readonly string[] {
    return this.platformBucket.selectors;
  }

  register(element: HTMLElement, label: string, enabled = true): void {
    const existing = this.entries.get(element);
    if (existing) {
      existing.label = label;
      existing.enabled = enabled;
    } else {
      this.entries.set(element, {
        id: `platform-${nextPlatformId++}`,
        element,
        label,
        enabled,
      });
    }
    element.dataset.petPlatform = enabled ? label || 'platform' : '';
    this.notify();
  }

  update(element: HTMLElement, label: string, enabled = true): void {
    const entry = this.entries.get(element);
    if (!entry) {
      this.register(element, label, enabled);
      return;
    }
    if (entry.label === label && entry.enabled === enabled) return;
    entry.label = label;
    entry.enabled = enabled;
    element.dataset.petPlatform = enabled ? label || 'platform' : '';
    this.notify();
  }

  unregister(element: HTMLElement): void {
    if (!this.entries.delete(element)) return;
    delete element.dataset.petPlatform;
    this.notify();
  }

  subscribe(listener: LayoutListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  getObservedElements(): HTMLElement[] {
    const list = new Set<HTMLElement>();
    for (const entry of this.entries.values()) {
      if (entry.enabled && entry.element.isConnected) {
        list.add(entry.element);
      }
    }
    for (const el of [...this.platformBucket.elements.keys(), ...this.fenceBucket.elements.keys()]) {
      if (el.isConnected && !this.isIgnored(el)) list.add(el);
    }
    if (typeof document !== 'undefined') {
      const scopeRoot: ParentNode = this.rootEl ?? document;
      for (const sel of [...this.platformBucket.allSelectors(), ...this.fenceBucket.allSelectors()]) {
        try {
          scopeRoot.querySelectorAll<HTMLElement>(sel).forEach(el => {
            if (!this.isIgnored(el)) list.add(el);
          });
        } catch {
          // Ignore malformed user selector gracefully
        }
      }
      scopeRoot.querySelectorAll<HTMLElement>('[data-pet-platform]').forEach(el => {
        if (el.dataset.petPlatform?.trim() && !this.isIgnored(el)) {
          list.add(el);
        }
      });
    }
    return [...list];
  }

  /**
   * Measures all visible platforms in stage coordinates (viewport or local container)
   * and ALWAYS appends a fallback bottom floor so the pet lands naturally when no platforms exist.
   */
  measure(petHalfWidth: number, petHeight: number): WorldLayout {
    const isLocal = !!this.rootEl && this.rootEl.isConnected;
    const rootRect = isLocal ? this.rootEl!.getBoundingClientRect() : null;
    const originX = rootRect ? rootRect.left : 0;
    const originY = rootRect ? rootRect.top : 0;
    const stageW = rootRect ? rootRect.width : (typeof window !== 'undefined' ? window.innerWidth : 1024);
    const stageH = rootRect ? rootRect.height : (typeof window !== 'undefined' ? window.innerHeight : 768);

    const minX = Math.min(petHalfWidth, stageW / 2);
    const maxX = Math.max(minX, stageW - petHalfWidth);
    const minY = Math.max(petHeight * 0.6, 24);

    const platforms: PlatformSurface[] = [];
    const seen = new Set<HTMLElement>();

    const pushElement = (element: HTMLElement, id: string, label: string): void => {
      if (seen.has(element) || !element.isConnected) return;
      if (isLocal && !this.rootEl!.contains(element)) return;
      if (this.isIgnored(element)) return;
      seen.add(element);

      const rect = element.getBoundingClientRect();
      if (rect.width < 56 || rect.height < 8) return;

      const relTop = rect.top - originY;
      const relLeft = rect.left - originX;
      const relRight = rect.right - originX;

      if (relTop < 28 || relTop > stageH - 14) return;
      if (relRight <= minX || relLeft >= maxX) return;

      const inset = Math.min(34, Math.max(12, rect.width * 0.12));
      const left = Math.max(minX, relLeft + inset);
      const right = Math.min(maxX, relRight - inset);
      if (left > right) return;

      platforms.push({
        id,
        label: label || '平台',
        element,
        y: relTop,
        left,
        right,
        isViewportFloor: false,
      });
    };

    // 1. Explicitly registered platforms (v-pet-platform / <VPetPlatform>)
    for (const entry of this.entries.values()) {
      if (!entry.enabled) continue;
      pushElement(entry.element, entry.id, entry.label);
    }
    for (const [el, label] of this.platformBucket.elements) {
      pushElement(el, this.getStableElementId(el), label || el.dataset.petPlatform?.trim() || el.getAttribute('aria-label') || '平台');
    }

    const queryRoot: ParentNode | null =
      isLocal ? this.rootEl : typeof document !== 'undefined' ? document : null;

    if (queryRoot) {
      // 2. CSS selector auto-discovered platforms (<VPetProvider :platforms="[...]">)
      for (const sel of this.platformBucket.selectors) {
        try {
          queryRoot.querySelectorAll<HTMLElement>(sel).forEach(el => {
            const label = el.dataset.petPlatform?.trim() || el.getAttribute('aria-label') || sel;
            pushElement(el, this.getStableElementId(el), label);
          });
        } catch {
          // Ignore invalid selector
        }
      }

      // 3. Raw [data-pet-platform] HTML attribute fallback
      queryRoot.querySelectorAll<HTMLElement>('[data-pet-platform]').forEach(el => {
        const val = el.dataset.petPlatform?.trim();
        if (!val) return;
        pushElement(el, this.getStableElementId(el), val);
      });
    }

    const floor: PlatformSurface = {
      id: VIEWPORT_FLOOR_ID,
      label: isLocal ? '容器底部' : '屏幕底部',
      element: null,
      y: stageH,
      left: minX,
      right: maxX,
      isViewportFloor: true,
    };

    const world: WorldLayout = {
      viewportWidth: stageW,
      viewportHeight: stageH,
      minX,
      maxX,
      minY,
      platforms,
      floor,
      allSurfaces: [],
    };
    const addBox = (id: string, element: HTMLElement | null, label: string, left: number,
      top: number, width: number, height: number, fence: boolean) => {
      if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return;
      const right = left + width;
      const surface = {
        element, id, label, y: top, isViewportFloor: false,
        left: Math.max(minX, left), right: Math.min(maxX, right)
      };
      if (fence) addFence(world, surface, left, right, top + height, petHalfWidth, petHeight);
      else if (surface.left < surface.right && top >= 28 && top <= stageH - 14) platforms.push(surface);
    };
    const pushFenceElement = (el: HTMLElement, label?: string) => {
      if (el.isConnected === false || (isLocal && typeof this.rootEl!.contains === 'function' && !this.rootEl!.contains(el)) || this.isIgnored(el)) return;
      const rect = el.getBoundingClientRect();
      addBox(this.getStableElementId(el), el, label || el.getAttribute?.('aria-label') || '围栏',
        rect.left - originX, rect.top - originY, rect.right - rect.left, rect.bottom - rect.top, true);
    };
    const fromSelector = (selector: string, fence: boolean, label?: string) => {
      if (!queryRoot) return;
      let elements: NodeListOf<HTMLElement>;
      try { elements = queryRoot.querySelectorAll<HTMLElement>(selector); } catch { return; }
      for (const el of elements) {
        if (this.isIgnored(el)) continue;
        if (!fence) pushElement(el, this.getStableElementId(el), label || selector);
        else pushFenceElement(el, label);
      }
    };
    const applyConfigs = (bucket: RegionBucket, fence: boolean) => {
      const kind = fence ? 'fence' : 'platform';
      for (const [config, label] of bucket.configs) {
        if (config.selector !== undefined) fromSelector(config.selector, fence, label);
        else if (!config.element) {
          const { x, y, width, height } = config;
          const id = 'rect:' + (config.id || [kind, x, y, width, height].join(':'));
          addBox(id, null, label || (fence ? '围栏' : '平台'), x, y, width, height, fence);
        }
      }
    };
    applyConfigs(this.platformBucket, false);
    for (const [el, label] of this.fenceBucket.elements) pushFenceElement(el, label);
    for (const selector of this.fenceBucket.selectors) fromSelector(selector, true);
    applyConfigs(this.fenceBucket, true);
    if (world.fences) {
      // The sprite canvas includes headroom for ears and the animated tail.
      // Preserve full canvas bounds indoors, but use the walking body under a roof.
      world.bodyHeight = Math.ceil(petHeight * 0.85);
      for (const f of world.fences) {
        for (let i = platforms.length - 1; i >= 0; i--) {
          const p = platforms[i];
          if (p === f.roof) continue;
          if (p.element && p.element === f.roof.element) platforms.splice(i, 1);
          else if (p.y > f.top && p.y <= f.bottom && p.left >= f.left && p.right <= f.right) {
            platforms.splice(i, 1);
            if (p.y >= f.interior.minY && p.y < f.bottom) {
              const left = Math.max(p.left, f.interior.minX), right = Math.min(p.right, f.interior.maxX);
              if (left <= right) f.interior.platforms.push({ ...p, left, right });
            }
          }
        }
        f.interior.platforms.sort((a, b) => a.y - b.y);
        f.interior.allSurfaces = [...f.interior.platforms, f.interior.floor];
      }
    }
    platforms.sort((a, b) => a.y - b.y);
    world.allSurfaces = [...platforms, floor];
    return world;
  }

  private isIgnored(el: HTMLElement): boolean {
    try {
      return el.matches(this.ignoreSelector);
    } catch {
      return el.hasAttribute('data-pet-ignore');
    }
  }
}

/** Default global singleton registry used when <VPet /> is mounted outside a <VPetProvider>. */
export const platformRegistry = new PlatformRegistry();
