import { roomAt, sweep } from './fences';
import { getPropDefinition } from '../props/registry';
import type { PlatformSurface, PropDefinition, PropDropConfig, WorldLayout } from '../types';
import { clamp, pickRandom, randomRange } from './spring';

export type PropPhase = 'falling' | 'grounded' | 'dragged' | 'carried' | 'swatted' | 'consumed';

export interface ActiveProp {
  uid: number;
  unreachable?: boolean;
  def: PropDefinition;
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  rotation: number;
  angularVelocity: number;
  phase: PropPhase;
  surfaceId: string | null;
  /** Playful bats already performed by the pet on this toy. */
  bats: number;
  /** Last deliberate movement of a held prop, in stage coordinates. */
  dragMotion?: { x: number; y: number; at: number };
  /** Remaining bites for treats. */
  bitesLeft: number;
  /** Scale factor (shrinks bite by bite when eaten). */
  scale: number;
  /** Spawn timestamp (ms). */
  createdAt: number;
  /** Subtle bounce flag for initial landing dust. */
  hasLandedOnce: boolean;
  /** True once an edge-push prop (e.g. cup) has been pushed off an elevated platform. */
  pushedOffEdge?: boolean;
  /** True when the user gave or handled this prop (a gift counts for more than a timed drop). */
  fromUser?: boolean;
}

export interface PropEvents {
  onLand?: (prop: ActiveProp, surface: PlatformSurface, impact: number) => void;
  onShatter?: (prop: ActiveProp) => void;
  onRemoved?: (prop: ActiveProp, reason: 'swatted' | 'eaten') => void;
}

const DEFAULT_POOL = ['wand', 'yarn', 'paper', 'fish', 'box', 'cup'];
let nextPropUid = 1;

/**
 * Manages timed prop drops, shared platform landing physics, user dragging/teasing,
 * and single-use physical exits (paw-swatted off-screen or eaten with crumbs).
 */
export class PropManager {
  props: ActiveProp[] = [];
  /** 0..1 chance that the next timed drop is a treat (set by a hungry pet: begging works!). */
  treatBias = 0;
  private nextDropAt = 0;
  private config: Required<PropDropConfig> = {
    enabled: true,
    interval: [24000, 44000],
    pool: DEFAULT_POOL,
    maxActive: 1,
    maxTotal: 12,
  };

  constructor(config?: PropDropConfig) {
    this.configure(config);
  }

  configure(config?: PropDropConfig): void {
    this.config = {
      enabled: config?.enabled ?? true,
      interval: config?.interval ?? [24000, 44000],
      pool: config?.pool?.length ? config.pool : DEFAULT_POOL,
      maxActive: config?.maxActive ?? 1,
      maxTotal: config?.maxTotal ?? 12,
    };
    this.scheduleNext(performance.now(), true);
  }

  /** Schedules the next automatic prop drop. First drop arrives a bit sooner so it feels alive. */
  scheduleNext(now: number, initial = false): void {
    const [minMs, maxMs] = this.config.interval;
    const delay = initial ? randomRange(Math.min(11000, minMs), Math.min(18000, maxMs)) : randomRange(minMs, maxMs);
    this.nextDropAt = now + delay;
  }

  /** Treat ids in the timed-drop pool (empty when drops are off or the pool has nothing edible). */
  private poolTreats(): string[] {
    if (!this.config.enabled) return [];
    return this.config.pool.filter(id => getPropDefinition(id)?.kind === 'treat');
  }

  /** True when food can turn up without the host app doing anything. */
  get offersTreats(): boolean {
    return this.poolTreats().length > 0;
  }

  /** Spawns a prop above the viewport so it falls onto the same platforms the pet uses. */
  spawn(layout: WorldLayout, propId?: string, explicitX?: number): ActiveProp | null {
    let chosenId = propId ?? pickRandom(this.config.pool);
    if (propId == null && this.treatBias > 0 && Math.random() < this.treatBias) {
      const treats = this.poolTreats();
      if (treats.length > 0) chosenId = pickRandom(treats);
    }
    const def = getPropDefinition(chosenId);
    if (!def) return null;

    // Limit simultaneous interactive (non-exiting) props
    const activeCount = this.props.filter(p => p.phase !== 'swatted' && p.phase !== 'consumed').length;
    if (activeCount >= Math.max(this.config.maxActive, this.config.maxTotal)) {
      return null;
    }

    const width = (def.grid[0]?.length ?? 10) * def.pixelSize;
    const height = def.grid.length * def.pixelSize;

    // Choose a drop X aligned over an elevated platform when available, otherwise viewport floor
    let dropX = explicitX;
    if (dropX == null) {
      const targetSurface = layout.platforms.length > 0
        ? pickRandom(layout.platforms)
        : layout.floor;
      const pad = Math.min(48, (targetSurface.right - targetSurface.left) * 0.2);
      dropX = randomRange(targetSurface.left + pad, Math.max(targetSurface.left + pad, targetSurface.right - pad));
    }

    const prop: ActiveProp = {
      uid: nextPropUid++,
      def,
      x: clamp(dropX, layout.minX, layout.maxX),
      y: layout.roomId ? layout.minY : -height - 8,
      vx: randomRange(-28, 28),
      vy: 40,
      width,
      height,
      rotation: randomRange(-25, 25),
      angularVelocity: randomRange(-110, 110),
      phase: 'falling',
      surfaceId: null,
      bats: 0,
      bitesLeft: def.kind === 'treat' ? 3 : 0,
      scale: 1,
      createdAt: performance.now(),
      hasLandedOnce: false,
    };

    this.props.push(prop);
    return prop;
  }

  /** Playful cat tap: rolls/hops the prop along the platform without flying off-screen yet. */
  bat(prop: ActiveProp, direction: -1 | 1): void {
    if (prop.phase === 'swatted' || prop.phase === 'consumed') return;
    prop.phase = 'falling';
    prop.surfaceId = null;
    prop.bats += 1;
    prop.vx = direction * randomRange(165, 245);
    prop.vy = -randomRange(160, 230);
    prop.angularVelocity = direction * randomRange(260, 420) * prop.def.physics.spinFactor;
  }

  /** Slow deliberate paw nudge along a platform (used for edge-push props like cups). */
  nudge(prop: ActiveProp, direction: -1 | 1, speed = 155): void {
    if (prop.phase === 'swatted' || prop.phase === 'consumed') return;
    prop.bats += 1;
    prop.vx = direction * speed;
    prop.rotation = direction * 6;
  }

  /** Cleanly consumes/removes a prop (e.g. collapsed cardboard box or shattered cup). */
  consume(prop: ActiveProp): void {
    if (prop.phase === 'consumed') return;
    prop.scale = 0;
    prop.phase = 'consumed';
  }

  /**
   * Signature cat paw attack! Launches the prop spinning out of the viewport
   * so it physically leaves the screen instead of magically disappearing.
   */
  swatOffScreen(prop: ActiveProp, direction: -1 | 1, viewportWidth = 1280): void {
    if (prop.phase === 'swatted' || prop.phase === 'consumed') return;
    prop.phase = 'swatted';
    prop.surfaceId = null;
    const distToEdge = direction > 0 ? viewportWidth - prop.x : prop.x;
    const launchVx = clamp(distToEdge * 1.15 + 220, 720, 1180);
    prop.vx = direction * launchVx;
    prop.vy = -randomRange(380, 490);
    prop.angularVelocity = direction * randomRange(720, 1080) * prop.def.physics.spinFactor;
  }

  /** Takes one bite out of a treat. Returns true once completely eaten. */
  takeBite(prop: ActiveProp): boolean {
    if (prop.def.kind !== 'treat' || prop.phase === 'consumed') return true;
    prop.bitesLeft = Math.max(0, prop.bitesLeft - 1);
    prop.scale = prop.bitesLeft === 2 ? 0.78 : prop.bitesLeft === 1 ? 0.54 : 0;
    if (prop.bitesLeft <= 0) {
      prop.phase = 'consumed';
      return true;
    }
    return false;
  }

  /** User pokes a prop directly to bounce it and attract the pet. */
  poke(prop: ActiveProp, awayFromX?: number): void {
    if (prop.phase === 'swatted' || prop.phase === 'consumed') return;
    prop.fromUser = true;
    const dir = awayFromX != null && Math.abs(prop.x - awayFromX) > 2
      ? (prop.x >= awayFromX ? 1 : -1)
      : (Math.random() < 0.5 ? -1 : 1);
    prop.phase = 'falling';
    prop.surfaceId = null;
    prop.vx = dir * randomRange(110, 180);
    prop.vy = -randomRange(200, 270);
    prop.angularVelocity = dir * 320;
  }

  /** Marks a prop as carried in the pet's mouth (used by fetch-loving pets like dogs!). */
  carry(prop: ActiveProp): void {
    if (prop.phase === 'swatted' || prop.phase === 'consumed') return;
    prop.phase = 'carried';
    prop.surfaceId = null;
    prop.vx = 0;
    prop.vy = 0;
    prop.angularVelocity = 0;
  }

  /** Releases a carried prop gently in front of the user. */
  releaseCarried(prop: ActiveProp, vx: number, vy: number): void {
    if (prop.phase !== 'carried') return;
    prop.phase = 'falling';
    prop.surfaceId = null;
    prop.vx = vx;
    prop.vy = vy;
    prop.angularVelocity = vx * 1.4;
  }

  dragTo(prop: ActiveProp, x: number, y: number, now: number): void {
    prop.fromUser = true;
    const motion = prop.dragMotion;
    if (prop.phase !== 'dragged' || !motion || Math.hypot(x - motion.x, y - motion.y) >= 8) {
      prop.dragMotion = { x, y, at: now };
    }
    prop.phase = 'dragged';
    prop.surfaceId = null;
    prop.x = x;
    prop.y = y;
  }

  /** Detects if a fast-falling prop just bonked the pet on the head! */
  /** A falling prop about to land on the pet's head (`headTop` px above the feet, within `halfWidth`). */
  findHeadBonk(petX: number, petY: number, headTop = 46, halfWidth = 34): ActiveProp | null {
    for (const prop of this.props) {
      if (prop.unreachable || prop.phase !== 'falling' || prop.vy < 180) continue;
      const dx = Math.abs(prop.x - petX);
      const dy = prop.y - (petY - headTop);
      if (dx < halfWidth && dy > -18 && dy < 22) {
        return prop;
      }
    }
    return null;
  }

  /** Advances scheduled drops and prop physics each animation frame. */
  step(dt: number, now: number, petLayout: WorldLayout, canAutoDrop: boolean, events?: PropEvents,
    world = petLayout): void {
    // Timed automatic prop drops
    if (this.config.enabled && canAutoDrop) {
      const liveProps = this.props.filter(p =>
        (!world.fences || roomAt(world, p.x, p.y, p.height)?.id === petLayout.roomId) &&
        p.phase !== 'swatted' && p.phase !== 'consumed');
      if (liveProps.length < this.config.maxActive && now >= this.nextDropAt) {
        this.spawn(petLayout);
        this.scheduleNext(now, false);
      }
    }

    for (let i = this.props.length - 1; i >= 0; i--) {
      const prop = this.props[i];

      if (prop.phase === 'consumed') {
        this.props.splice(i, 1);
        events?.onRemoved?.(prop, 'eaten');
        continue;
      }

      const room = world.fences ? roomAt(world, prop.x, prop.y, prop.height) : undefined;
      const layout = room?.interior ?? world;
      prop.unreachable = !!world.fences && prop.phase !== 'carried' && room?.id !== petLayout.roomId;
      if (prop.phase === 'dragged' || prop.phase === 'carried') {
        if (prop.phase === 'dragged') prop.rotation *= Math.pow(0.08, dt);
        continue;
      }

      const startX = prop.x, startY = prop.y;
      if (prop.phase === 'swatted') {
        // Flies cleanly off-screen ignoring platform collisions
        prop.vy += prop.def.physics.gravity * 0.92 * dt;
        prop.x += prop.vx * dt;
        prop.y += prop.vy * dt;
        prop.rotation += prop.angularVelocity * dt;

        const offX = prop.x < -120 || prop.x > layout.viewportWidth + 120;
        const offY = prop.y > layout.viewportHeight + 140;
        const exited = room
          ? prop.x < room.left || prop.x > room.right || prop.y < room.top || prop.y > room.bottom
          : world.fences && sweep(world.fences, startX, startY, prop.x, prop.y, prop.width / 2, prop.height, world.viewportWidth);
        if (offX || offY || exited) {
          this.props.splice(i, 1);
          events?.onRemoved?.(prop, 'swatted');
        }
        continue;
      }

      if (room) {
        prop.x = clamp(prop.x, room.left + prop.width / 2, room.right - prop.width / 2);
        prop.y = clamp(prop.y, room.top + prop.height, room.bottom);
      }

      // Reconcile grounded prop with moving/disappearing platforms
      if (prop.phase === 'grounded') {
        const surface = layout.allSurfaces.find(s => s.id === prop.surfaceId);
        if (!surface || prop.x < surface.left - 16 || prop.x > surface.right + 16) {
          prop.phase = 'falling';
          prop.surfaceId = null;
        } else {
          prop.y = surface.y;
          prop.vx *= Math.exp(-prop.def.physics.friction * dt);
          if (Math.abs(prop.vx) > 4) {
            prop.x += prop.vx * dt;
            prop.rotation += (prop.vx * 0.45 * prop.def.physics.spinFactor) * dt;
            // If batted or nudged off an elevated platform edge, fall off naturally!
            if (!surface.isViewportFloor && (prop.x < surface.left - 14 || prop.x > surface.right + 14)) {
              prop.phase = 'falling';
              prop.surfaceId = null;
              if (prop.def.kind === 'edge-push') {
                prop.pushedOffEdge = true;
                prop.angularVelocity = Math.sign(prop.vx || 1) * 280;
              }
            } else if (surface.isViewportFloor) {
              if (prop.x < layout.minX || prop.x > layout.maxX) {
                prop.x = clamp(prop.x, layout.minX, layout.maxX);
                prop.vx *= -0.5;
              }
            }
          } else {
            prop.vx = 0;
            if (prop.def.kind === 'shelter' || prop.def.kind === 'edge-push') {
              prop.rotation *= Math.pow(0.05, dt);
            }
          }
          if (layout.fences) this.collide(prop, layout, startX, startY);
          continue;
        }
      }

      // Falling / bouncing physics
      const prevY = prop.y;
      prop.vy += prop.def.physics.gravity * dt;
      prop.x += prop.vx * dt;
      prop.y += prop.vy * dt;
      prop.rotation += prop.angularVelocity * dt;

      // Soft viewport edge bounce while still in play
      if (prop.x < 24) {
        prop.x = 24;
        prop.vx = Math.abs(prop.vx) * 0.55;
      } else if (prop.x > layout.viewportWidth - 24) {
        prop.x = layout.viewportWidth - 24;
        prop.vx = -Math.abs(prop.vx) * 0.55;
      }

      let roof: PlatformSurface | undefined;
      if (room) {
        const x = clamp(prop.x, room.left + prop.width / 2, room.right - prop.width / 2);
        if (x !== prop.x) prop.vx *= -0.55;
        prop.x = x;
        if (prop.y < room.top + prop.height) {
          prop.y = room.top + prop.height;
          prop.vy = Math.abs(prop.vy) * 0.55;
        }
      } else if (layout.fences) {
        roof = this.collide(prop, layout, startX, startY);
      }

      // Check platform contact on descent
      if (prop.vy > 0) {
        const hit = roof ?? this.findSurfaceForProp(layout, prop.x, prevY, prop.y);
        if (hit) {
          const impact = prop.vy;
          prop.y = hit.y;
          if (!prop.hasLandedOnce) {
            prop.hasLandedOnce = true;
            events?.onLand?.(prop, hit, impact);
          }

          if (prop.pushedOffEdge && impact > 180) {
            prop.phase = 'consumed';
            events?.onShatter?.(prop);
            continue;
          }

          if (impact > 165) {
            prop.vy = -impact * prop.def.physics.bounciness;
            prop.vx *= 0.8;
            prop.angularVelocity *= 0.65;
          } else {
            prop.vy = 0;
            prop.angularVelocity = 0;
            if (prop.def.kind === 'shelter' || prop.def.kind === 'edge-push') {
              prop.rotation = 0;
            }
            prop.phase = 'grounded';
            prop.surfaceId = hit.id;
          }
        } else if (prop.y >= layout.floor.y) {
          const impact = prop.vy;
          prop.y = layout.floor.y;
          if (prop.pushedOffEdge) {
            prop.phase = 'consumed';
            events?.onShatter?.(prop);
            continue;
          }
          if (!prop.hasLandedOnce) {
            prop.hasLandedOnce = true;
            events?.onLand?.(prop, layout.floor, impact);
          }
          prop.vy = 0;
          prop.angularVelocity = 0;
          if (prop.def.kind === 'shelter' || prop.def.kind === 'edge-push') {
            prop.rotation = 0;
          }
          prop.phase = 'grounded';
          prop.surfaceId = layout.floor.id;
        }
      }
    }
  }

  private collide(prop: ActiveProp, layout: WorldLayout, x: number, y: number): PlatformSurface | undefined {
    const hit = sweep(layout.fences!, x, y, prop.x, prop.y, prop.width / 2, prop.height, layout.viewportWidth);
    if (!hit) return;
    prop.x = hit.x;
    prop.y = hit.y;
    if (hit.face === 'top') return hit.fence.roof;
    if (hit.face === 'bottom') prop.vy = Math.abs(prop.vy) * 0.5;
    else {
      const direction = hit.face === 'left' ? -1 : 1;
      prop.vx = direction * Math.max(35, Math.abs(prop.vx) * 0.55);
      if (hit.y < hit.fence.top + prop.width / 2) {
        prop.vx = direction * Math.max(120, Math.abs(prop.vx));
        prop.vy = Math.min(30, prop.vy);
      }
    }
  }

  private findSurfaceForProp(
    layout: WorldLayout,
    atX: number,
    startY: number,
    endY: number
  ): PlatformSurface | undefined {
    for (const surface of layout.allSurfaces) {
      if (layout.fences?.some(f => f.roof === surface)) continue;
      if (atX >= surface.left - 12 && atX <= surface.right + 12) {
        if (surface.y >= startY - 2 && surface.y <= endY + 1) {
          return surface;
        }
      }
    }
    return undefined;
  }

  clear(): void {
    this.props.length = 0;
  }
}
