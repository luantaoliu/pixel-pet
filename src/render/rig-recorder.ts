import type { EarFlickPatch, PetPose, PetSpriteRig, PixelGrid, SpineStrip, TailAnchor, TailShape } from '../types';
import { composeGrid, type PixelLayer } from './pixel-composer';

/**
 * Derives the procedural rig from the way frames are put together.
 *
 * Sprite kits build every pose out of layers (tail, legs, torso, head). Compose them through a
 * recorder instead of `composeGrid` and it works out, per frame and with no extra authoring:
 *   - which layer was the tail          -> a tail-less twin + the anchor of the simulated tail
 *   - where the torso's back is exposed -> the flexible strip of the procedural back
 *   - where an unobstructed head sits   -> the pixel patches of an ear flick
 *
 * Nothing here is specific to a body plan: a kit for a round little rodent passes its own torso
 * and head grids (and simply no tails), and gets a breathing back and twitching ears for free.
 */
export interface RigRecorderConfig {
  /** Hand-drawn tail grids and the resting shape each stands for: a layer drawn with one is "the tail". */
  tails?: ReadonlyMap<PixelGrid, TailShape>;
  /** Where a tail grid placed at (x, y) attaches to the body, in logical pixel-edge coordinates. */
  tailRoot?: (shape: TailShape, x: number, y: number) => TailAnchor;
  /** Torso grids whose top contour may flex (breathing, gait, arching). */
  flexBodies?: Iterable<PixelGrid>;
  /**
   * Ear flicks: the head grids they apply to (all sharing `rest` as their top row), and that row
   * redrawn with the front / back ear tip swivelled outward.
   */
  ears?: { heads: Iterable<PixelGrid>; rest: string; front: string; back: string };
}

export type RecordedRig = Required<Pick<PetSpriteRig, 'bodyFrames' | 'tailAnchors' | 'spines' | 'ears'>>;

export interface RigRecorder {
  /** Composes layers into a frame and remembers how it was built. Drop-in for `composeGrid`. */
  compose(width: number, height: number, layers: ReadonlyArray<PixelLayer | null | undefined>): PixelGrid;
  /** Rig parts for the named frames (those that were composed through this recorder). */
  build(frames: Readonly<Record<string, PixelGrid>>): RecordedRig;
}

type Layers = ReadonlyArray<PixelLayer | null | undefined>;

interface FrameRecord {
  body: PixelGrid;
  anchor: TailAnchor | null;
  spine: SpineStrip | null;
  ears: EarFlickPatch | null;
}

/** Shortest back worth flexing, in columns. */
const MIN_SPINE_COLUMNS = 4;

export function createRigRecorder(config: RigRecorderConfig): RigRecorder {
  const tails = config.tails ?? new Map<PixelGrid, TailShape>();
  const tailRoot = config.tailRoot ?? ((shape, x, y) => ({ x: x + 0.5, y: y + 0.5, shape }));
  const flexBodies = new Set<PixelGrid>(config.flexBodies ?? []);
  const earHeads = new Set<PixelGrid>(config.ears?.heads ?? []);
  const earRows = config.ears;

  const findSpine = (bodyFrame: PixelGrid, layers: Layers): SpineStrip | null => {
    const layer = layers.find(l => !!l && flexBodies.has(l.grid));
    if (!layer) return null;
    const grid = layer.grid;
    const firstRow = (rows: PixelGrid, col: number) => rows.findIndex(row => (row[col] ?? '.') !== '.');
    const columns: Array<{ x: number; top: number; edge: string; fill: string; canLower: boolean } | null> = [];
    for (let c = 0; c < grid[0].length; c++) {
      const r0 = firstRow(grid, c);
      const x = layer.x + c;
      const y = layer.y + r0;
      const own = (dr: number) => {
        const token = grid[r0 + dr]?.[c] ?? '.';
        return token !== '.' && bodyFrame[y + dr]?.[x] === token ? token : null;
      };
      // Free = the torso's own outline is the topmost pixel in this column, with its own fur beneath
      if (r0 < 0 || firstRow(bodyFrame, x) !== y || !own(0) || !own(1)) {
        columns.push(null);
        continue;
      }
      columns.push({ x, top: y, edge: own(0)!, fill: own(1)!, canLower: !!own(2) && !!own(3) });
    }
    // Longest unbroken run of free columns is the back
    let best: [number, number] = [0, 0];
    for (let i = 0; i < columns.length; ) {
      if (!columns[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j < columns.length && columns[j]) j++;
      if (j - i > best[1] - best[0]) best = [i, j];
      i = j;
    }
    const run = columns.slice(best[0], best[1]) as Array<NonNullable<(typeof columns)[number]>>;
    if (run.length < MIN_SPINE_COLUMNS) return null;
    return {
      x: run[0].x,
      top: run.map(col => col.top),
      edge: run.map(col => col.edge),
      fill: run.map(col => col.fill),
      canLower: run.map(col => col.canLower),
    };
  };

  const findEarFlick = (bodyFrame: PixelGrid, layers: Layers): EarFlickPatch | null => {
    if (!earRows) return null;
    const layer = layers.find(l => !!l && earHeads.has(l.grid) && !l.flipY);
    if (!layer || layer.y < 0) return null;
    const rest = earRows.rest;
    const edits = (row: string) => {
      const list: Array<readonly [number, number, string | null]> = [];
      for (let c = 0; c < rest.length; c++) {
        if (row[c] === rest[c]) continue;
        const x = layer.x + c;
        // Only touch pixels that still show the head's own ear row (nothing drawn over them)
        if ((bodyFrame[layer.y]?.[x] ?? '.') !== rest[c]) return [];
        list.push([x, layer.y, row[c] === '.' ? null : row[c]]);
      }
      return list;
    };
    const front = edits(earRows.front);
    const back = edits(earRows.back);
    return front.length || back.length ? { front, back } : null;
  };

  const records = new Map<PixelGrid, FrameRecord>();

  return {
    compose(width, height, layers) {
      const full = composeGrid(width, height, layers);
      const tailLayer = layers.find(layer => !!layer && tails.has(layer.grid));
      const body = tailLayer ? composeGrid(width, height, layers.filter(layer => layer !== tailLayer)) : full;
      records.set(full, {
        body,
        anchor: tailLayer ? tailRoot(tails.get(tailLayer.grid)!, tailLayer.x, tailLayer.y) : null,
        spine: findSpine(body, layers),
        ears: findEarFlick(body, layers),
      });
      return full;
    },

    build(frames) {
      const rig: RecordedRig = { bodyFrames: {}, tailAnchors: {}, spines: {}, ears: {} };
      for (const pose of Object.keys(frames) as PetPose[]) {
        const record = records.get(frames[pose]);
        if (!record) continue;
        if (record.anchor) {
          rig.bodyFrames[pose] = record.body;
          rig.tailAnchors[pose] = record.anchor;
        }
        if (record.spine) rig.spines[pose] = record.spine;
        if (record.ears) rig.ears[pose] = record.ears;
      }
      return rig;
    },
  };
}
