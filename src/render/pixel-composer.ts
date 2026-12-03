import type {
  CorePetPose,
  EyeAnchor,
  ExtendedPetPose,
  PetPalette,
  PetPose,
  PetSkinDefinition,
  PetSpeciesDefinition,
  PixelGrid,
} from '../types';

export interface PixelLayer {
  grid: PixelGrid;
  x: number;
  y: number;
  recolor?: Readonly<Record<string, string>>;
  flipY?: boolean;
}

export const EXTENDED_POSE_FALLBACK: Readonly<Record<ExtendedPetPose, CorePetPose>> = {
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

export function resolveAvailablePose(
  frames: Partial<Record<PetPose, PixelGrid>>,
  pose: PetPose
): PetPose {
  if (frames[pose]) return pose;
  if (pose in EXTENDED_POSE_FALLBACK) {
    return EXTENDED_POSE_FALLBACK[pose as ExtendedPetPose];
  }
  return 'loaf';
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

export interface CompiledSpeciesSprites {
  species: PetSpeciesDefinition;
  skinId: string | null;
  skinName: string;
  frames: Partial<Record<PetPose, PixelGrid>>;
  eyeAnchors?: Partial<Record<PetPose, readonly EyeAnchor[]>>;
  canvases: Partial<Record<PetPose, HTMLCanvasElement>>;
}

/** Compiles all defined poses for a species + optional skin override into cached offscreen canvases. */
export function compileSpeciesSprites(
  species: PetSpeciesDefinition,
  skin?: PetSkinDefinition | null
): CompiledSpeciesSprites {
  const palette = skin?.palette ?? species.palette;
  const frames = skin?.frames ?? species.frames;
  const eyeAnchors = skin?.eyeAnchors ?? species.eyeAnchors;

  const canvases: Partial<Record<PetPose, HTMLCanvasElement>> = {};
  for (const pose of Object.keys(frames) as PetPose[]) {
    const grid = frames[pose];
    if (grid) {
      canvases[pose] = prerenderGrid(grid, palette);
    }
  }

  return {
    species,
    skinId: skin?.id ?? null,
    skinName: skin?.name ?? species.name,
    frames,
    eyeAnchors,
    canvases,
  };
}

export function drawPetPose(
  ctx: CanvasRenderingContext2D,
  compiled: CompiledSpeciesSprites,
  requestedPose: PetPose,
  lookOffset: number
): void {
  const { species, frames, eyeAnchors, canvases } = compiled;
  const pose = resolveAvailablePose(frames, requestedPose);
  const src = canvases[pose] ?? canvases.loaf;
  if (!src) return;
  const ps = species.pixelSize;

  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.drawImage(src, 0, 0, species.grid.width * ps, species.grid.height * ps);

  const anchors: readonly EyeAnchor[] | undefined = eyeAnchors?.[pose];
  if (anchors && anchors.length > 0) {
    const shiftX = Math.max(-0.5, Math.min(0.5, lookOffset * 0.45));
    for (const eye of anchors) {
      const w = (eye.width ?? 2) * ps;
      const h = (eye.height ?? 1.5) * ps;
      const ex = (eye.x + shiftX) * ps;
      const ey = eye.y * ps;
      ctx.fillStyle = eye.pupilColor;
      ctx.fillRect(Math.round(ex), Math.round(ey), Math.round(w), Math.round(h));
      if (eye.sparkleColor) {
        ctx.fillStyle = eye.sparkleColor;
        ctx.fillRect(
          Math.round(ex + (shiftX > 0 ? w - ps * 0.75 : 0)),
          Math.round(ey),
          Math.max(1, Math.round(ps * 0.75)),
          Math.max(1, Math.round(ps * 0.6))
        );
      }
    }
  }
}
