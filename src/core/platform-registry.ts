import type { PlatformSurface, WorldLayout } from '../types';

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
export class PlatformRegistry {
  private entries = new Map<HTMLElement, RegisteredPlatform>();
  private elementIds = new WeakMap<HTMLElement, string>();
  private listeners = new Set<LayoutListener>();
  private selectors: string[] = [];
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

  /** Configures CSS selectors for zero-intrusion automatic platform discovery. */
  setSelectors(selectors: string | readonly string[] | undefined, ignoreSelector?: string): void {
    if (!selectors) {
      this.selectors = [];
    } else if (typeof selectors === 'string') {
      this.selectors = selectors
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    } else {
      this.selectors = selectors
        .flatMap(s => s.split(','))
        .map(s => s.trim())
        .filter(Boolean);
    }
    if (ignoreSelector !== undefined) {
      this.ignoreSelector = ignoreSelector.trim()
        ? `[data-pet-ignore], ${ignoreSelector.trim()}`
        : '[data-pet-ignore]';
    }
    this.notify();
  }

  /** Adds a platform by CSS selector (e.g. '.card') or concrete HTMLElement. */
  addPlatform(target: HTMLElement | string, label?: string): void {
    if (typeof target === 'string') {
      const items = target
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
      let changed = false;
      for (const sel of items) {
        if (!this.selectors.includes(sel)) {
          this.selectors.push(sel);
          changed = true;
        }
      }
      if (changed) this.notify();
      return;
    }
    this.register(target, label ?? '', true);
  }

  /** Removes a platform by CSS selector (e.g. '.card') or concrete HTMLElement. */
  removePlatform(target: HTMLElement | string): void {
    if (typeof target === 'string') {
      const toRemove = new Set(
        target
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
      );
      const next = this.selectors.filter(s => !toRemove.has(s));
      if (next.length !== this.selectors.length) {
        this.selectors = next;
        this.notify();
      }
      return;
    }
    this.unregister(target);
  }

  hasSelectors(): boolean {
    return this.selectors.length > 0;
  }

  getSelectors(): readonly string[] {
    return this.selectors;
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
    if (typeof document !== 'undefined') {
      const scopeRoot: ParentNode = this.rootEl ?? document;
      for (const sel of this.selectors) {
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

    const queryRoot: ParentNode | null =
      isLocal ? this.rootEl : typeof document !== 'undefined' ? document : null;

    if (queryRoot) {
      // 2. CSS selector auto-discovered platforms (<VPetProvider :platforms="[...]">)
      for (const sel of this.selectors) {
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

    platforms.sort((a, b) => a.y - b.y);

    const floor: PlatformSurface = {
      id: VIEWPORT_FLOOR_ID,
      label: isLocal ? '容器底部' : '屏幕底部',
      element: null,
      y: stageH,
      left: minX,
      right: maxX,
      isViewportFloor: true,
    };

    return {
      viewportWidth: stageW,
      viewportHeight: stageH,
      minX,
      maxX,
      minY,
      platforms,
      floor,
      allSurfaces: [...platforms, floor],
    };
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
