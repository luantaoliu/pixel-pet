import type {
  BuiltinPetPose,
  EyeAnchor,
  EyeState,
  PetPalette,
  PetPose,
  PetPoseTraits,
  PetSkinDefinition,
  PetSpeciesDefinition,
  PixelGrid,
  TailAnchor,
} from '../types';
import type { SpineShape } from './spine-rig';
import type { TailRaster } from './tail-rig';

/** Extra logical pixels around the sprite grid so a swinging tail is never clipped. */
export const SPRITE_PAD = { x: 7, top: 6, bottom: 4 } as const;

export interface PixelLayer {
  grid: PixelGrid;
  x: number;
  y: number;
  recolor?: Readonly<Record<string, string>>;
  flipY?: boolean;
}

/**
 * What to draw when a species (or skin) has no frame for a built-in pose. Chains are followed
 * until a frame turns up and all of them end at `stand` — the only pose a species must draw.
 * So a brand-new animal works from its first frame and simply gets more expressive as poses are added.
 */
export const POSE_FALLBACK: Readonly<Record<Exclude<BuiltinPetPose, 'stand'>, PetPose>> = {
  loaf: 'sit',
  sit: 'stand',
  blink: 'stand',
  walk1: 'stand',
  walk2: 'walk1',
  walk3: 'walk1',
  walk4: 'walk2',
  sleep: 'loaf',
  dozy: 'loaf',
  alert: 'stand',
  happy: 'stand',
  angry: 'alert',
  held1: 'alert',
  held2: 'held1',
  jump: 'alert',
  land: 'crouch',
  crouch: 'loaf',
  swat: 'alert',
  groom: 'sit',
  stretch: 'crouch',
  eat: 'crouch',
  walk5: 'walk2',
  walk6: 'walk4',
  dizzy: 'land',
  belly: 'happy',
  belly2: 'happy',
  belly3: 'dozy',
  groom2: 'groom',
  groom3: 'groom',
  sitSway: 'sit',
  sitSway2: 'sit',
  sitSway3: 'sit',
  loafSway: 'loaf',
  loafSway2: 'loaf',
  loafSway3: 'loaf',
  scratch1: 'groom',
  scratch2: 'sit',
  scratch3: 'groom',
  shake1: 'angry',
  shake2: 'stand',
  shake3: 'angry',
  sneeze1: 'sit',
  sneeze2: 'angry',
  sneeze3: 'crouch',
  curl1: 'sleep',
  curl2: 'dozy',
  curl3: 'sleep',
  knead1: 'crouch',
  knead2: 'loaf',
  knead3: 'crouch',
  knead4: 'loaf',
  pounce: 'jump',
  run1: 'walk1',
  run2: 'walk3',
  run3: 'walk4',
  run4: 'walk2',
  bipedal1: 'walk1',
  bipedal2: 'walk3',
  sulk: 'sit',
  peek: 'crouch',
  yawn1: 'sit',
  yawn2: 'happy',
  sunbathe1: 'sleep',
  sunbathe2: 'dozy',
  sunbathe3: 'sleep',
  sunbathe4: 'dozy',
  boxPeek: 'crouch',
};

/** @deprecated Use `POSE_FALLBACK` (it now also covers the core poses). */
export const EXTENDED_POSE_FALLBACK = POSE_FALLBACK;

/**
 * The pose that will actually be drawn for `pose`: itself when a frame exists, otherwise the
 * first available one along its fallback chain (a species' own `poses[...].fallback` first,
 * then the built-in table), and `stand` when nothing else is left.
 */
export function resolveAvailablePose(
  frames: Partial<Record<PetPose, PixelGrid>>,
  pose: PetPose,
  poseTraits?: Readonly<Record<string, PetPoseTraits>>
): PetPose {
  let current = pose;
  for (let hop = 0; hop < 8; hop++) {
    if (frames[current]) return current;
    const next: PetPose | undefined =
      poseTraits?.[current]?.fallback ?? (POSE_FALLBACK as Readonly<Record<string, PetPose>>)[current];
    if (!next || next === current) break;
    current = next;
  }
  return 'stand';
}

export function composeGrid(
  width: number,
  height: number,
  layers: ReadonlyArray<PixelLayer | null | undefined>
): PixelGrid {
  const buffer: string[][] = Array.from({ length: height }, () => Array<string>(width).fill('.'));

  for (const layer of layers) {
    if (!layer) continue;
    const { grid, x: ox, y: oy, recolor, flipY } = layer;
    for (let ry = 0; ry < grid.length; ry++) {
      const row = flipY ? grid[grid.length - 1 - ry] : grid[ry];
      const ty = oy + ry;
      if (ty < 0 || ty >= height) continue;
      for (let rx = 0; rx < row.length; rx++) {
        let ch = row[rx];
        if (ch === '.' || ch === ' ') continue;
        if (recolor && recolor[ch]) ch = recolor[ch];
        const tx = ox + rx;
        if (tx >= 0 && tx < width) {
          buffer[ty][tx] = ch;
        }
      }
    }
  }

  return buffer.map(row => row.join(''));
}

export function prerenderGrid(grid: PixelGrid, palette: PetPalette): HTMLCanvasElement {
  const height = grid.length;
  const width = grid[0]?.length ?? 0;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  for (let y = 0; y < height; y++) {
    const row = grid[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.' || ch === ' ') continue;
      const color = palette[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return canvas;
}

export interface CompiledTailRig {
  /** Tail-less twins of the frames whose tail is simulated. */
  bodyCanvases: Partial<Record<PetPose, HTMLCanvasElement>>;
  anchors: Partial<Record<PetPose, TailAnchor>>;
  length: number;
  /** Base-to-tip fill colors. */
  rampColors: string[];
  outlineColor: string;
}

/** A pose's flexible back contour with palette tokens resolved to colors. */
export interface CompiledSpine extends SpineShape {
  edgeColors: string[];
  fillColors: string[];
}

export type EarFlick = 'front' | 'back' | 'both';

type ColoredEdit = readonly [x: number, y: number, color: string | null];

export interface CompiledSpeciesSprites {
  species: PetSpeciesDefinition;
  skinId: string | null;
  skinName: string;
  palette: PetPalette;
  frames: Partial<Record<PetPose, PixelGrid>>;
  eyeAnchors?: Partial<Record<PetPose, readonly EyeAnchor[]>>;
  canvases: Partial<Record<PetPose, HTMLCanvasElement>>;
  /** Present when the skin/species ships a procedural tail rig. */
  tail: CompiledTailRig | null;
  /** Flexible back contours per pose (procedural spine). */
  spines: Partial<Record<PetPose, CompiledSpine>>;
  /** Ear-flick pixel patches per pose. */
  ears: Partial<Record<PetPose, { front: ColoredEdit[]; back: ColoredEdit[] }>>;
}

/** Compiles all defined poses for a species + optional skin override into cached offscreen canvases. */
export function compileSpeciesSprites(
  species: PetSpeciesDefinition,
  skin?: PetSkinDefinition | null
): CompiledSpeciesSprites {
  const palette = skin?.palette ?? species.palette;
  const frames = skin?.frames ?? species.frames;
  const eyeAnchors = skin?.eyeAnchors ?? species.eyeAnchors;
  const rig = skin ? skin.rig : species.rig;

  const canvases: Partial<Record<PetPose, HTMLCanvasElement>> = {};
  for (const pose of Object.keys(frames) as PetPose[]) {
    const grid = frames[pose];
    if (grid) {
      canvases[pose] = prerenderGrid(grid, palette);
    }
  }

  let tail: CompiledTailRig | null = null;
  const tailSpec = rig?.tail;
  if (rig && tailSpec && tailSpec.ramp.length > 0) {
    const bodyCanvases: Partial<Record<PetPose, HTMLCanvasElement>> = {};
    for (const pose of Object.keys(rig.bodyFrames) as PetPose[]) {
      const grid = rig.bodyFrames[pose];
      if (grid && rig.tailAnchors[pose]) bodyCanvases[pose] = prerenderGrid(grid, palette);
    }
    const fallback = palette.l ?? palette[tailSpec.ramp[0]] ?? '#888888';
    tail = {
      bodyCanvases,
      anchors: rig.tailAnchors,
      length: tailSpec.length,
      rampColors: tailSpec.ramp.map(token => palette[token] ?? fallback),
      outlineColor: palette[tailSpec.outline] ?? '#222222',
    };
  }

  const spines: CompiledSpeciesSprites['spines'] = {};
  const ears: CompiledSpeciesSprites['ears'] = {};
  if (rig) {
    const outline = palette[tailSpec?.outline ?? 'o'] ?? '#222222';
    for (const pose of Object.keys(rig.spines ?? {}) as PetPose[]) {
      const strip = rig.spines![pose]!;
      spines[pose] = {
        x: strip.x,
        top: strip.top,
        canLower: strip.canLower,
        edgeColors: strip.edge.map(token => palette[token] ?? outline),
        fillColors: strip.fill.map(token => palette[token] ?? outline),
      };
    }
    for (const pose of Object.keys(rig.ears ?? {}) as PetPose[]) {
      const patch = rig.ears![pose]!;
      const colored = (edits: ReadonlyArray<readonly [number, number, string | null]>): ColoredEdit[] =>
        edits.map(([x, y, token]) => [x, y, token ? palette[token] ?? outline : null] as const);
      ears[pose] = { front: colored(patch.front), back: colored(patch.back) };
    }
  }

  return {
    species,
    skinId: skin?.id ?? null,
    skinName: skin?.name ?? species.name,
    palette,
    frames,
    eyeAnchors,
    canvases,
    tail,
    spines,
    ears,
  };
}

const OPEN_EYES: EyeState = Object.freeze({ lookX: 0, lookY: 0, dilation: 0.4, lid: 0 });

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return 0;
  return (0.2126 * parseInt(m[1], 16) + 0.7152 * parseInt(m[2], 16) + 0.0722 * parseInt(m[3], 16)) / 255;
}

export interface DrawPetOptions {
  /** Continuous eye state (gaze, pupil dilation, eyelids). A bare number is treated as legacy horizontal gaze. */
  eyes?: EyeState | number;
  /** Rasterized procedural tail for this frame (drawn beneath the tail-less body). */
  tail?: TailRaster | null;
  /** Whole-pixel lift per back column from the procedural spine (see `resolveSpine`). */
  spine?: readonly number[] | null;
  /** Swivel an ear tip outward for this frame. */
  ears?: EarFlick | null;
}

/**
 * The flexible back contour usable for `pose` right now, or null.
 * (Only when the tail is not baked into the frame, since a baked tail may sit right on that contour.)
 */
export function resolveSpine(
  compiled: CompiledSpeciesSprites,
  requestedPose: PetPose,
  proceduralTail: boolean
): CompiledSpine | null {
  const pose = resolveAvailablePose(compiled.frames, requestedPose, compiled.species.poses);
  const strip = compiled.spines[pose];
  if (!strip) return null;
  const hasBakedTail = !!compiled.tail?.anchors[pose] && !proceduralTail;
  return hasBakedTail ? null : strip;
}

let scratch: HTMLCanvasElement | null = null;

/** Copies `src` into a logical-size scratch canvas and applies the per-pixel body edits (spine, ears). */
function composeBody(
  src: HTMLCanvasElement,
  spine: CompiledSpine | undefined,
  offsets: readonly number[] | null | undefined,
  earEdits: ReadonlyArray<ColoredEdit> | null
): HTMLCanvasElement {
  if (!scratch) scratch = document.createElement('canvas');
  if (scratch.width !== src.width || scratch.height !== src.height) {
    scratch.width = src.width;
    scratch.height = src.height;
  }
  const ctx = scratch.getContext('2d');
  if (!ctx) return src;
  ctx.clearRect(0, 0, scratch.width, scratch.height);
  ctx.drawImage(src, 0, 0);

  if (spine && offsets) {
    for (let i = 0; i < spine.top.length; i++) {
      const lift = offsets[i] ?? 0;
      if (lift === 0) continue;
      const x = spine.x + i;
      const top = spine.top[i];
      if (lift > 0) {
        // Back rises: outline moves up, the fur under it stretches to fill the gap
        ctx.fillStyle = spine.fillColors[i];
        ctx.fillRect(x, top - lift + 1, 1, lift);
        ctx.fillStyle = spine.edgeColors[i];
        ctx.fillRect(x, top - lift, 1, 1);
      } else {
        // Back dips: outline drops onto the row of fur beneath it
        ctx.clearRect(x, top, 1, -lift);
        ctx.fillStyle = spine.edgeColors[i];
        ctx.fillRect(x, top - lift, 1, 1);
      }
    }
  }

  if (earEdits) {
    for (const [x, y, color] of earEdits) {
      if (color) {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 1, 1);
      } else {
        ctx.clearRect(x, y, 1, 1);
      }
    }
  }
  return scratch;
}

/** True when `pose` can be drawn with the procedural tail (tail-less frame + anchor available). */
export function resolveTailAnchor(compiled: CompiledSpeciesSprites, requestedPose: PetPose): TailAnchor | null {
  if (!compiled.tail) return null;
  const pose = resolveAvailablePose(compiled.frames, requestedPose, compiled.species.poses);
  return compiled.tail.bodyCanvases[pose] ? compiled.tail.anchors[pose] ?? null : null;
}

function drawEyes(
  ctx: CanvasRenderingContext2D,
  compiled: CompiledSpeciesSprites,
  anchors: readonly EyeAnchor[],
  eyes: EyeState,
  ps: number
): void {
  const shiftX = Math.max(-0.5, Math.min(0.5, eyes.lookX * 0.45));
  const shiftY = Math.max(-0.3, Math.min(0.3, eyes.lookY * 0.3));
  const dilation = Math.max(0, Math.min(1, eyes.dilation));
  const lid = Math.max(0, Math.min(1, eyes.lid));

  for (const eye of anchors) {
    const baseW = (eye.width ?? 2) * ps;
    const baseH = (eye.height ?? 1.5) * ps;
    const hasIris = !!eye.slitColor || luminance(eye.pupilColor) > 0.3;
    // Dark-eyed coats have no visible iris: the whole eye swells slightly instead
    const grow = hasIris ? 1 : 0.92 + 0.2 * dilation;
    const w = Math.round(baseW * grow);
    const h = Math.round(baseH * grow);
    const ex = Math.round((eye.x + shiftX) * ps - (w - baseW) / 2);
    const ey = Math.round((eye.y + shiftY) * ps - (h - baseH) / 2);

    if (lid >= 0.86) {
      // Closed: a single contented line, reusing the hand-drawn blink color
      ctx.fillStyle = (eye.lidToken && compiled.palette[eye.lidToken]) || eye.pupilColor;
      const lineH = Math.max(1, Math.round(ps * 0.5));
      ctx.fillRect(ex, ey + h - lineH - Math.round(ps * 0.25), w, lineH);
      continue;
    }

    const cut = Math.round(h * lid);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ex, ey + cut, w, h - cut);
    ctx.clip();

    ctx.fillStyle = eye.pupilColor;
    ctx.fillRect(ex, ey, w, h);

    if (hasIris) {
      const pw = Math.max(2, Math.round(w * (0.26 + 0.62 * dilation)));
      const ph = Math.round(h * (0.86 + 0.14 * dilation));
      const px = Math.round(ex + (w - pw) / 2 + shiftX * ps * 0.35);
      const py = ey + Math.round((h - ph) / 2);
      ctx.fillStyle = eye.slitColor ?? '#15110e';
      ctx.fillRect(Math.max(ex, Math.min(ex + w - pw, px)), py, pw, ph);
    }

    if (eye.sparkleColor) {
      ctx.fillStyle = eye.sparkleColor;
      ctx.fillRect(
        Math.round(ex + (shiftX > 0 ? w - ps * 0.75 : 0)),
        ey,
        Math.max(1, Math.round(ps * 0.75)),
        Math.max(1, Math.round(ps * 0.6))
      );
    }
    ctx.restore();
  }
}

/**
 * Draws one pose into a canvas padded by `SPRITE_PAD` logical pixels
 * (procedural tail underneath, then the body, then live eyes on top).
 */
export function drawPetPose(
  ctx: CanvasRenderingContext2D,
  compiled: CompiledSpeciesSprites,
  requestedPose: PetPose,
  options: DrawPetOptions | number = {}
): void {
  const { species, frames, eyeAnchors, canvases } = compiled;
  const opts: DrawPetOptions = typeof options === 'number' ? { eyes: options } : options;
  const pose = resolveAvailablePose(frames, requestedPose, species.poses);
  const ps = species.pixelSize;
  const tailRig = compiled.tail;
  const useTail = !!(opts.tail && tailRig && tailRig.bodyCanvases[pose] && tailRig.anchors[pose]);
  const baseSrc = (useTail ? tailRig!.bodyCanvases[pose] : canvases[pose]) ?? canvases.stand;
  if (!baseSrc) return;

  // Per-pixel body edits happen at logical resolution, before the body covers the tail
  const spine = opts.spine?.some(lift => lift !== 0) ? compiled.spines[pose] : undefined;
  const earPatch = opts.ears ? compiled.ears[pose] : undefined;
  const earEdits = earPatch
    ? opts.ears === 'both'
      ? [...earPatch.front, ...earPatch.back]
      : earPatch[opts.ears as 'front' | 'back']
    : null;
  const src = spine || earEdits?.length ? composeBody(baseSrc, spine, opts.spine, earEdits) : baseSrc;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.translate(SPRITE_PAD.x * ps, SPRITE_PAD.top * ps);

  if (useTail) {
    const { fill, outline } = opts.tail!;
    ctx.fillStyle = tailRig!.outlineColor;
    for (let i = 0; i < outline.length; i += 2) {
      ctx.fillRect(outline[i] * ps, outline[i + 1] * ps, ps, ps);
    }
    const ramp = tailRig!.rampColors;
    for (let i = 0; i < fill.length; i += 3) {
      ctx.fillStyle = ramp[fill[i + 2]] ?? ramp[0];
      ctx.fillRect(fill[i] * ps, fill[i + 1] * ps, ps, ps);
    }
  }

  ctx.drawImage(src, 0, 0, species.grid.width * ps, species.grid.height * ps);

  const anchors: readonly EyeAnchor[] | undefined = eyeAnchors?.[pose];
  if (anchors && anchors.length > 0) {
    const eyes: EyeState =
      typeof opts.eyes === 'number' ? { ...OPEN_EYES, lookX: opts.eyes } : opts.eyes ?? OPEN_EYES;
    drawEyes(ctx, compiled, anchors, eyes, ps);
  }
}
