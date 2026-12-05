import { sharedPixelAtlas } from './PixelSpriteAtlas';
import { CharacterAnimState, sharedSpriteLoader } from './SpriteSheetLoader';
import { getCustomAssetCanvas, getCustomCharacterFrame } from '../services/customAssetService';
import {
  AmbientNpc,
  BuildingCategory,
  EnemyUnit,
  HeroState,
  inferBuildingCategory,
  PlayMode,
  RemotePlayer,
  RtsUnit,
  SandboxBrush,
  SeasonType,
  TileType,
  WeatherCondition,
  WorldBuilding,
  WorldData,
  WorldProp,
  WorldZoneLabel,
} from '../types/game';

export const TILE_SIZE = 32;
const CHUNK_TILES = 24;
const OUTLINE = '#483730';

export function getBrushTileRadius(brushSize: 1 | 2 | 3 | 4): number {
  switch (brushSize) {
    case 1:
      return 0.65;
    case 2:
      return 1.15;
    case 3:
      return 1.75;
    case 4:
      return 2.5;
    default:
      return 1.15;
  }
}

export function computeOrganicBrushSample(
  world: WorldData,
  wx: number,
  wy: number,
  baseRadiusPx: number,
  excludeTileSet?: Set<number>
): { sx: number; sy: number; radiusPx: number } {
  let steerX = 0;
  let steerY = 0;
  let minObsDist = 9999;
  const senseRadius = TILE_SIZE * 3.1;

  for (const p of world.props) {
    if (
      p.type !== 'tree_oak' &&
      p.type !== 'tree_pine' &&
      p.type !== 'tree_palm' &&
      p.type !== 'thorn_tree' &&
      p.type !== 'rock' &&
      p.type !== 'iron_ore'
    ) {
      continue;
    }
    const px = (p.x + 0.5) * TILE_SIZE;
    const py = (p.y + 0.5) * TILE_SIZE;
    const dx = wx - px;
    const dy = wy - py;
    const d = Math.hypot(dx, dy);
    if (d < minObsDist) minObsDist = d;
    if (d > 1 && d < TILE_SIZE * 2.2) {
      const push = ((TILE_SIZE * 2.2 - d) / (TILE_SIZE * 2.2)) * (TILE_SIZE * 0.42);
      steerX += (dx / d) * push;
      steerY += (dy / d) * push;
    }
  }

  // Clamp obstacle weaving deflection so manual brush still follows user intent closely
  const steerMag = Math.hypot(steerX, steerY);
  if (steerMag > TILE_SIZE * 0.48) {
    steerX = (steerX / steerMag) * (TILE_SIZE * 0.48);
    steerY = (steerY / steerMag) * (TILE_SIZE * 0.48);
  }

  const narrowFactor =
    minObsDist < senseRadius ? 0.72 + 0.28 * Math.max(0, Math.min(1, (minObsDist - TILE_SIZE * 0.9) / (senseRadius - TILE_SIZE * 0.9))) : 1.0;

  // Detect existing road intersections & building entrances to widen smoothly
  let nearExistingRoad = 0;
  const ctxTile = Math.floor(wx / TILE_SIZE);
  const ctyTile = Math.floor(wy / TILE_SIZE);
  for (let oy = -2; oy <= 2; oy++) {
    for (let ox = -2; ox <= 2; ox++) {
      const tx = ctxTile + ox;
      const ty = ctyTile + oy;
      if (tx < 0 || ty < 0 || tx >= world.width || ty >= world.height) continue;
      const idx = ty * world.width + tx;
      if (excludeTileSet?.has(idx)) continue;
      const t = world.tiles[idx];
      if (isRoadSurface(t)) {
        nearExistingRoad++;
      }
    }
  }

  let nearDoor = false;
  for (const b of world.buildings) {
    const doorX = (b.x + b.w / 2) * TILE_SIZE;
    const doorY = (b.y + b.h + 1) * TILE_SIZE;
    if (Math.hypot(wx - doorX, wy - doorY) < TILE_SIZE * 2.6) {
      nearDoor = true;
      break;
    }
  }

  const flareFactor = nearDoor || nearExistingRoad >= 3 ? 1.24 : 1.0;
  const radiusPx = Math.max(13, baseRadiusPx * narrowFactor * flareFactor);

  return { sx: wx + steerX, sy: wy + steerY, radiusPx };
}

export type MicroFloraKind = 'tuft' | 'wildflower' | 'clover' | 'weed' | 'pebble';

export interface MicroFloraItem {
  offsetX: number;
  offsetY: number;
  kind: MicroFloraKind;
  variant: number;
  phase: number;
  colorIdx: number;
}

export interface AmbientFish {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  speed: number;
  targetTimer: number;
  size: 1 | 2;
  tint: number;
  phase: number;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'spark' | 'rain' | 'snow' | 'splash' | 'dust' | 'firefly' | 'leaf' | 'breeze';
}

export interface RenderInputState {
  world: WorldData;
  hero: HeroState;
  remotePlayers: RemotePlayer[];
  units: RtsUnit[];
  enemies: EnemyUnit[];
  npcs?: AmbientNpc[];
  particles: Particle[];
  microFlora?: Map<number, MicroFloraItem[]>;
  fish?: AmbientFish[];
  cameraX: number;
  cameraY: number;
  zoom: number;
  shakeX: number;
  shakeY: number;
  lightningFlash: number;
  elapsed: number;
  playMode: PlayMode;
  dragBox: { x1: number; y1: number; x2: number; y2: number } | null;
  hoverTile: { tx: number; ty: number } | null;
  hoverWorld?: { x: number; y: number } | null;
  pendingBuild: { w: number; h: number; valid: boolean; label: string } | null;
  sandboxBrush: SandboxBrush | null;
  showZoneLabels?: boolean;
  highlightedFeature?: { x: number; y: number; w?: number; h?: number; name: string } | null;
}

const CATEGORY_BADGE: Record<BuildingCategory, { color: string; tag: string }> = {
  housing: { color: '#F59E0B', tag: 'RMH' },
  market: { color: '#FB7185', tag: 'PSR' },
  public: { color: '#38BDF8', tag: 'UMM' },
  worship: { color: '#C084FC', tag: 'IBD' },
  industry: { color: '#A3E635', tag: 'IND' },
};

const ZONE_BADGE_COLOR: Record<WorldZoneLabel['kind'], string> = {
  forest: '#4ADE80',
  farmland: '#FBBF24',
  rice_paddy: '#34D399',
  park: '#A3E635',
  orchard: '#FB923C',
  sports: '#2DD4BF',
  water: '#38BDF8',
  housing: '#FDBA74',
  market: '#FDA4AF',
  public: '#7DD3FC',
  worship: '#D8B4FE',
};

const TILE_COLORS: Record<TileType, [string, string]> = {
  [TileType.GRASS]: ['#76935E', '#708C58'],
  [TileType.ROAD_ASPHALT]: ['#586069', '#4B525B'],
  [TileType.ROAD_COBBLE]: ['#A59A8E', '#94887C'],
  [TileType.SIDEWALK]: ['#C8BFB3', '#BDB4A8'],
  [TileType.DIRT]: ['#DFC496', '#D7BA8B'],
  [TileType.SAND]: ['#E6CE9C', '#DFC692'],
  [TileType.WATER_SHALLOW]: ['#5A97A8', '#538E9F'],
  [TileType.WATER_DEEP]: ['#3E7587', '#386C7E'],
  [TileType.PARK_GRASS]: ['#88A66A', '#809E63'],
  [TileType.PLAZA]: ['#C7BEB2', '#B8AFA4'],
  [TileType.FOREST_FLOOR]: ['#5A7648', '#526C41'],
  [TileType.CLIFF]: ['#786557', '#5E4E43'],
  [TileType.FARMLAND]: ['#8E6844', '#815E3C'],
  [TileType.RICE_PADDY]: ['#589A78', '#4F8D6D'],
};

const TERRAIN_LAYER_RANK: Record<number, number> = {
  [TileType.WATER_DEEP]: 0,
  [TileType.WATER_SHALLOW]: 1,
  [TileType.SAND]: 2,
  [TileType.GRASS]: 3,
  [TileType.FARMLAND]: 4,
  [TileType.RICE_PADDY]: 5,
  [TileType.PARK_GRASS]: 6,
  [TileType.FOREST_FLOOR]: 7,
  [TileType.DIRT]: 8,
  [TileType.ROAD_COBBLE]: 9,
  [TileType.SIDEWALK]: 10,
  [TileType.PLAZA]: 11,
  [TileType.ROAD_ASPHALT]: 12,
  [TileType.CLIFF]: 13,
};

function isGrassyTile(t: number): boolean {
  return t === TileType.GRASS || t === TileType.PARK_GRASS || t === TileType.FOREST_FLOOR;
}

function isWaterTile(t: number): boolean {
  return t === TileType.WATER_SHALLOW || t === TileType.WATER_DEEP;
}

function isRoadSurface(t: number): boolean {
  return (
    t === TileType.ROAD_ASPHALT ||
    t === TileType.ROAD_COBBLE ||
    t === TileType.SIDEWALK ||
    t === TileType.DIRT ||
    t === TileType.PLAZA
  );
}

function isNonRoadNeighbor(t: number): boolean {
  return t !== -1 && !isRoadSurface(t);
}

function noise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = tileHash(ix, iy);
  const b = tileHash(ix + 1, iy);
  const c = tileHash(ix, iy + 1);
  const d = tileHash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbmWave2D(wx: number, wy: number): number {
  const n1 = noise2D(wx * 1.45, wy * 1.45) - 0.5;
  const n2 = (noise2D(wx * 3.1 + 11.3, wy * 3.1 + 5.7) - 0.5) * 0.5;
  const s = Math.sin(wx * 2.35 + wy * 1.75) * 0.22;
  return (n1 + n2) * 0.9 + s;
}

function hexToRgb(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return [120, 140, 100];
  return [
    parseInt(cleaned.slice(0, 2), 16),
    parseInt(cleaned.slice(2, 4), 16),
    parseInt(cleaned.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

function mixHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

function themeHex(hex: string, tile: number, season: SeasonType, isWet: boolean): string {
  let out = hex;
  if (season === 'summer') {
    if (isGrassyTile(tile)) out = mixHex(out, '#9BB55E', 0.16);
    else if (tile === TileType.RICE_PADDY) out = mixHex(out, '#7CB564', 0.18);
    else if (tile === TileType.SAND || tile === TileType.DIRT || tile === TileType.FARMLAND) {
      out = mixHex(out, '#F1D494', 0.12);
    }
  } else if (season === 'autumn') {
    if (tile === TileType.GRASS) out = mixHex(out, '#A78B46', 0.44);
    else if (tile === TileType.PARK_GRASS) out = mixHex(out, '#BE9B4E', 0.46);
    else if (tile === TileType.FOREST_FLOOR) out = mixHex(out, '#87623D', 0.5);
    else if (tile === TileType.RICE_PADDY) out = mixHex(out, '#D8A948', 0.54);
    else if (tile === TileType.FARMLAND) out = mixHex(out, '#A67A4B', 0.25);
    else if (tile === TileType.DIRT) out = mixHex(out, '#C79B68', 0.18);
    else if (tile === TileType.SAND) out = mixHex(out, '#D8B986', 0.12);
  } else if (season === 'winter') {
    if (tile === TileType.GRASS) out = mixHex(out, '#CBD8D1', 0.56);
    else if (tile === TileType.PARK_GRASS) out = mixHex(out, '#DAE6DF', 0.62);
    else if (tile === TileType.FOREST_FLOOR) out = mixHex(out, '#9AB0A8', 0.52);
    else if (tile === TileType.RICE_PADDY) out = mixHex(out, '#9FC6CE', 0.56);
    else if (tile === TileType.FARMLAND) out = mixHex(out, '#B8AEA5', 0.46);
    else if (tile === TileType.DIRT) out = mixHex(out, '#C9BEB2', 0.36);
    else if (tile === TileType.SAND) out = mixHex(out, '#DDD7CD', 0.44);
    else if (tile === TileType.CLIFF) out = mixHex(out, '#A6B1B9', 0.25);
    else if (isRoadSurface(tile)) out = mixHex(out, '#B8C4CC', 0.14);
  }
  if (isWet && !isWaterTile(tile)) {
    out = mixHex(out, '#333C42', 0.16);
  }
  return out;
}

function getSurroundColors(
  neighborTile: number,
  fallbackTile: number,
  season: SeasonType = 'spring',
  isWet = false
): { fill: string; edge: string; blade: string; isGrass: boolean } {
  const t = neighborTile !== -1 ? neighborTile : fallbackTile;
  let base = { fill: '#76935E', edge: '#627D4B', blade: '#88A66A', isGrass: true };
  if (t === TileType.SAND) base = { fill: '#E6CE9C', edge: '#C8AE7E', blade: '#D8BD8B', isGrass: false };
  else if (t === TileType.WATER_SHALLOW) base = { fill: '#5A97A8', edge: '#C8AE7E', blade: '#88C0CE', isGrass: false };
  else if (t === TileType.WATER_DEEP) base = { fill: '#3E7587', edge: '#5A97A8', blade: '#88C0CE', isGrass: false };
  else if (t === TileType.CLIFF) base = { fill: '#786557', edge: '#5E4E43', blade: '#8D796A', isGrass: false };
  else if (t === TileType.PARK_GRASS) base = { fill: '#88A66A', edge: '#739157', blade: '#9DBA7E', isGrass: true };
  else if (t === TileType.FOREST_FLOOR) base = { fill: '#5A7648', edge: '#4B643B', blade: '#6E8D59', isGrass: true };
  else if (t === TileType.FARMLAND) base = { fill: '#8E6844', edge: '#6E4E31', blade: '#A27B52', isGrass: false };
  else if (t === TileType.RICE_PADDY) base = { fill: '#589A78', edge: '#467D61', blade: '#76B88D', isGrass: true };

  return {
    fill: themeHex(base.fill, t, season, isWet),
    edge: themeHex(base.edge, t, season, isWet),
    blade: themeHex(base.blade, t, season, isWet),
    isGrass: base.isGrass,
  };
}

const COBBLE_LAYOUTS: Array<Array<[number, number, number, number]>> = [
  [
    [1, 1, 9, 7],
    [11, 1, 6, 5],
    [18, 1, 12, 7],
    [10, 7, 7, 6],
    [1, 9, 8, 8],
    [18, 9, 8, 7],
    [27, 9, 4, 6],
    [10, 14, 11, 8],
    [22, 16, 9, 7],
    [1, 18, 8, 6],
    [1, 25, 6, 6],
    [8, 23, 10, 8],
    [19, 24, 7, 7],
    [27, 24, 4, 7],
  ],
  [
    [1, 1, 11, 6],
    [13, 1, 8, 7],
    [22, 1, 9, 5],
    [1, 8, 7, 7],
    [9, 9, 9, 6],
    [19, 8, 12, 8],
    [1, 16, 10, 7],
    [12, 16, 6, 5],
    [19, 17, 7, 7],
    [27, 17, 4, 6],
    [12, 22, 9, 9],
    [1, 24, 10, 7],
    [22, 25, 9, 6],
  ],
  [
    [1, 1, 7, 6],
    [9, 1, 11, 7],
    [21, 1, 10, 6],
    [1, 8, 9, 8],
    [11, 9, 7, 5],
    [19, 8, 12, 7],
    [11, 15, 10, 7],
    [22, 16, 9, 8],
    [1, 17, 9, 6],
    [1, 24, 8, 7],
    [10, 23, 7, 8],
    [18, 24, 13, 7],
  ],
  [
    [1, 1, 10, 7],
    [12, 1, 9, 6],
    [22, 1, 9, 8],
    [1, 9, 6, 5],
    [8, 8, 11, 8],
    [20, 10, 11, 7],
    [1, 15, 8, 8],
    [10, 17, 9, 6],
    [20, 18, 6, 6],
    [27, 18, 4, 5],
    [1, 24, 11, 7],
    [13, 24, 8, 7],
    [22, 25, 9, 6],
  ],
];

const BAYER_4X4: number[][] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/**
 * Canonical 47-tile Blob / Wang lookup table (cardinal-gated 8-bit neighbor masks -> 0..46 IDs).
 */
const BLOB_47_ID_MAP: Map<number, number> = (() => {
  const map = new Map<number, number>();
  let nextId = 0;
  for (let mask = 0; mask < 256; mask++) {
    const n = (mask & 1) !== 0;
    const e = (mask & 2) !== 0;
    const s = (mask & 4) !== 0;
    const w = (mask & 8) !== 0;
    const ne = (mask & 16) !== 0;
    const se = (mask & 32) !== 0;
    const sw = (mask & 64) !== 0;
    const nw = (mask & 128) !== 0;
    if (ne && !(n && e)) continue;
    if (se && !(s && e)) continue;
    if (sw && !(s && w)) continue;
    if (nw && !(n && w)) continue;
    map.set(mask, nextId++);
  }
  return map;
})();

function computeBlobMask(
  up: number,
  right: number,
  down: number,
  left: number,
  ur: number,
  dr: number,
  dl: number,
  ul: number,
  isSame: (t: number) => boolean
): { rawMask: number; blobId: number } {
  const n = isSame(up);
  const e = isSame(right);
  const s = isSame(down);
  const w = isSame(left);
  const ne = n && e && isSame(ur);
  const se = s && e && isSame(dr);
  const sw = s && w && isSame(dl);
  const nw = n && w && isSame(ul);
  const rawMask =
    (n ? 1 : 0) |
    (e ? 2 : 0) |
    (s ? 4 : 0) |
    (w ? 8 : 0) |
    (ne ? 16 : 0) |
    (se ? 32 : 0) |
    (sw ? 64 : 0) |
    (nw ? 128 : 0);
  return { rawMask, blobId: BLOB_47_ID_MAP.get(rawMask) ?? 0 };
}

function tileHash(x: number, y: number): number {
  let n = (x * 73856093) ^ (y * 19349663);
  n = (n << 13) ^ n;
  return ((n * (n * n * 15731 + 789221) + 1376312589) & 0x7fffffff) / 0x7fffffff;
}

function shadeHex(hex: string, factor: number): string {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return hex;
  const r = Math.max(0, Math.min(255, Math.round(parseInt(cleaned.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(cleaned.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(cleaned.slice(4, 6), 16) * factor)));
  return `rgb(${r},${g},${b})`;
}

export class PixelRenderer {
  private atlas = sharedPixelAtlas;
  private sprites = sharedSpriteLoader;
  private chunkCanvases = new Map<string, HTMLCanvasElement>();
  private dirtyChunks = new Set<string>();
  private worldId = '';
  private remoteMotion = new Map<string, { x: number; y: number; movingUntil: number }>();
  private plazaCenters: Map<number, { cx: number; cy: number }> | null = null;
  private fogCanvas: HTMLCanvasElement | null = null;

  public resetCache(worldId: string, season: SeasonType = 'spring', isWet = false): void {
    const cacheKey = `${worldId}|${season}|${isWet ? 'wet' : 'dry'}`;
    if (this.worldId !== cacheKey) {
      this.worldId = cacheKey;
      this.chunkCanvases.clear();
      this.dirtyChunks.clear();
      this.plazaCenters = null;
    }
  }

  public invalidateTile(tx: number, ty: number): void {
    this.plazaCenters = null;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const cx = Math.floor((tx + ox) / CHUNK_TILES);
        const cy = Math.floor((ty + oy) / CHUNK_TILES);
        if (cx >= 0 && cy >= 0) {
          this.dirtyChunks.add(`${cx}_${cy}`);
        }
      }
    }
  }

  public invalidateAll(): void {
    this.chunkCanvases.clear();
    this.dirtyChunks.clear();
    this.plazaCenters = null;
  }

  private getTileAt(world: WorldData, tx: number, ty: number): number {
    if (tx < 0 || ty < 0 || tx >= world.width || ty >= world.height) return -1;
    return world.tiles[ty * world.width + tx] ?? TileType.GRASS;
  }

  private isDeepWaterCore(world: WorldData, tx: number, ty: number): boolean {
    if (this.getTileAt(world, tx, ty) !== TileType.WATER_DEEP) return false;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (ox === 0 && oy === 0) continue;
        const n = this.getTileAt(world, tx + ox, ty + oy);
        if (n !== -1 && !isWaterTile(n)) return false;
      }
    }
    return true;
  }

  private getPlazaHubMap(world: WorldData): Map<number, { cx: number; cy: number }> {
    if (this.plazaCenters) return this.plazaCenters;
    const map = new Map<number, { cx: number; cy: number }>();
    const w = world.width;
    const h = world.height;
    const visited = new Uint8Array(w * h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const startIdx = y * w + x;
        if (visited[startIdx] || world.tiles[startIdx] !== TileType.PLAZA) continue;

        const queue: number[] = [startIdx];
        visited[startIdx] = 1;
        let head = 0;
        let sumX = 0;
        let sumY = 0;
        while (head < queue.length) {
          const cur = queue[head++];
          const cx = cur % w;
          const cy = Math.floor(cur / w);
          sumX += cx + 0.5;
          sumY += cy + 0.5;

          const neighbors = [
            cx > 0 ? cur - 1 : -1,
            cx < w - 1 ? cur + 1 : -1,
            cy > 0 ? cur - w : -1,
            cy < h - 1 ? cur + w : -1,
          ];
          for (const nIdx of neighbors) {
            if (nIdx >= 0 && !visited[nIdx] && world.tiles[nIdx] === TileType.PLAZA) {
              visited[nIdx] = 1;
              queue.push(nIdx);
            }
          }
        }

        if (queue.length <= 260) {
          const hub = { cx: (sumX / queue.length) * TILE_SIZE, cy: (sumY / queue.length) * TILE_SIZE };
          for (const idx of queue) map.set(idx, hub);
        } else {
          // Sub-hubs spaced cleanly across large urban plazas
          const cellBuckets = new Map<string, { sx: number; sy: number; count: number }>();
          for (const idx of queue) {
            const tx = idx % w;
            const ty = Math.floor(idx / w);
            const key = `${Math.floor(tx / 12)}_${Math.floor(ty / 12)}`;
            const entry = cellBuckets.get(key) ?? { sx: 0, sy: 0, count: 0 };
            entry.sx += tx + 0.5;
            entry.sy += ty + 0.5;
            entry.count++;
            cellBuckets.set(key, entry);
          }
          const hubs = Array.from(cellBuckets.values()).map((b) => ({
            cx: (b.sx / b.count) * TILE_SIZE,
            cy: (b.sy / b.count) * TILE_SIZE,
          }));
          for (const idx of queue) {
            const tx = ((idx % w) + 0.5) * TILE_SIZE;
            const ty = (Math.floor(idx / w) + 0.5) * TILE_SIZE;
            let best = hubs[0];
            let bestD = Infinity;
            for (const hub of hubs) {
              const d = (hub.cx - tx) * (hub.cx - tx) + (hub.cy - ty) * (hub.cy - ty);
              if (d < bestD) {
                bestD = d;
                best = hub;
              }
            }
            map.set(idx, best);
          }
        }
      }
    }
    this.plazaCenters = map;
    return map;
  }

  private sampleCourtyardRing(
    wxPx: number,
    wyPx: number,
    hubX: number,
    hubY: number
  ): { isJoint: boolean; toneIdx: number } {
    const dx = wxPx - hubX;
    const dy = wyPx - hubY;
    const r = Math.hypot(dx, dy);
    if (r < 5.5) {
      return { isJoint: r >= 4.2, toneIdx: 0 };
    }
    const ringW = 9;
    const ringIdx = Math.floor(r / ringW);
    const ringLocal = r - ringIdx * ringW;
    const ringMidR = ringIdx * ringW + ringW * 0.5;
    const blocks = Math.max(8, Math.round((2 * Math.PI * ringMidR) / 11));
    const ang = (Math.atan2(dy, dx) + Math.PI * 2) % (Math.PI * 2);
    const angScaled = (ang / (Math.PI * 2)) * blocks + (ringIdx % 2) * 0.5;
    const blockIdx = Math.floor(angScaled);
    const arcPx = (angScaled - blockIdx) * ((2 * Math.PI * ringMidR) / blocks);
    const isJoint = ringLocal < 1.15 || arcPx < 1.15;
    const toneIdx = Math.abs(ringIdx * 31 + blockIdx * 17) % 3;
    return { isJoint, toneIdx };
  }

  private computeBlobSDF(
    u: number,
    v: number,
    nBit: boolean,
    eBit: boolean,
    sBit: boolean,
    wBit: boolean,
    neBit: boolean,
    seBit: boolean,
    swBit: boolean,
    nwBit: boolean,
    outerR = 0.42,
    filletR = 0.24
  ): number {
    let d = 1.0;
    if (!nBit) d = Math.min(d, v);
    if (!sBit) d = Math.min(d, 1 - v);
    if (!wBit) d = Math.min(d, u);
    if (!eBit) d = Math.min(d, 1 - u);

    if (!nBit && !wBit && u < outerR && v < outerR) {
      d = Math.min(d, outerR - Math.hypot(outerR - u, outerR - v));
    }
    if (!nBit && !eBit && u > 1 - outerR && v < outerR) {
      d = Math.min(d, outerR - Math.hypot(u - (1 - outerR), outerR - v));
    }
    if (!sBit && !wBit && u < outerR && v > 1 - outerR) {
      d = Math.min(d, outerR - Math.hypot(outerR - u, v - (1 - outerR)));
    }
    if (!sBit && !eBit && u > 1 - outerR && v > 1 - outerR) {
      d = Math.min(d, outerR - Math.hypot(u - (1 - outerR), v - (1 - outerR)));
    }

    if (nBit && wBit && !nwBit) d = Math.min(d, Math.hypot(u, v) - (filletR - 0.11));
    if (nBit && eBit && !neBit) d = Math.min(d, Math.hypot(1 - u, v) - (filletR - 0.11));
    if (sBit && wBit && !swBit) d = Math.min(d, Math.hypot(u, 1 - v) - (filletR - 0.11));
    if (sBit && eBit && !seBit) d = Math.min(d, Math.hypot(1 - u, 1 - v) - (filletR - 0.11));
    return d;
  }

  private getOrBuildChunk(world: WorldData, cx: number, cy: number): HTMLCanvasElement {
    const key = `${cx}_${cy}`;
    const season: SeasonType = world.season || 'spring';
    const isWet = world.weather === 'rain' || world.weather === 'storm';
    const T = (hex: string, tileId: number) => themeHex(hex, tileId, season, isWet);

    let canvas = this.chunkCanvases.get(key);
    if (!canvas || this.dirtyChunks.has(key)) {
      this.dirtyChunks.delete(key);
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.width = CHUNK_TILES * TILE_SIZE;
        canvas.height = CHUNK_TILES * TILE_SIZE;
        this.chunkCanvases.set(key, canvas);
      }
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const startX = cx * CHUNK_TILES;
      const startY = cy * CHUNK_TILES;
      let plazaHubs: Map<number, { cx: number; cy: number }> | null = null;

      for (let ly = 0; ly < CHUNK_TILES; ly++) {
        const ty = startY + ly;
        if (ty >= world.height) break;
        for (let lx = 0; lx < CHUNK_TILES; lx++) {
          const tx = startX + lx;
          if (tx >= world.width) break;

          const idx = ty * world.width + tx;
          const tile = (world.tiles[idx] ?? TileType.GRASS) as TileType;
          const elev = world.elevation[idx] ?? 0;
          const px = lx * TILE_SIZE;
          const py = ly * TILE_SIZE;
          const [rawC1, rawC2] = TILE_COLORS[tile] || TILE_COLORS[TileType.GRASS];
          const c1 = T(rawC1, tile);
          const c2 = T(rawC2, tile);
          const rng = tileHash(tx, ty);
          const rngB = tileHash(tx * 7 + 3, ty * 11 + 5);

          const up = this.getTileAt(world, tx, ty - 1);
          const down = this.getTileAt(world, tx, ty + 1);
          const left = this.getTileAt(world, tx - 1, ty);
          const right = this.getTileAt(world, tx + 1, ty);
          const ul = this.getTileAt(world, tx - 1, ty - 1);
          const ur = this.getTileAt(world, tx + 1, ty - 1);
          const dl = this.getTileAt(world, tx - 1, ty + 1);
          const dr = this.getTileAt(world, tx + 1, ty + 1);

          // 1. Base surface fill (Deep Water respects 8-neighbor shallow boundary)
          if (tile === TileType.WATER_DEEP && !this.isDeepWaterCore(world, tx, ty)) {
            ctx.fillStyle = rng > 0.5 ? TILE_COLORS[TileType.WATER_SHALLOW][0] : TILE_COLORS[TileType.WATER_SHALLOW][1];
          } else {
            ctx.fillStyle = rng > 0.45 ? c1 : c2;
          }
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

          // 2. Handcrafted Material Textures
          if (isGrassyTile(tile)) {
            const nShadeDark = T(
              tile === TileType.PARK_GRASS ? '#7B995E' : tile === TileType.FOREST_FLOOR ? '#4D683D' : '#6A8753',
              tile
            );
            const nShadeLight = T(
              tile === TileType.PARK_GRASS ? '#94B275' : tile === TileType.FOREST_FLOOR ? '#658452' : '#82A069',
              tile
            );
            const nx1 = 3 + Math.floor(rng * 12);
            const ny1 = 4 + Math.floor(rngB * 12);
            const nx2 = 17 + Math.floor(rngB * 11);
            const ny2 = 16 + Math.floor(rng * 11);
            ctx.fillStyle = nShadeDark;
            ctx.fillRect(px + nx1, py + ny1, 2, 1);
            ctx.fillRect(px + nx2 + 2, py + ny2, 1, 1);
            ctx.fillStyle = nShadeLight;
            ctx.fillRect(px + nx2, py + ny1 + 3, 2, 1);

            // Winter snow dusting / Autumn fallen leaf flecks on grass base
            if (season === 'winter' && rng > 0.42) {
              ctx.fillStyle = '#E6F0F2';
              ctx.fillRect(px + nx1, py + ny2, 3, 1);
              ctx.fillRect(px + nx2, py + ny1, 2, 2);
            } else if (season === 'autumn' && tile === TileType.FOREST_FLOOR && rng > 0.5) {
              ctx.fillStyle = rngB > 0.5 ? '#C86D3B' : '#D99B43';
              ctx.fillRect(px + nx1 + 1, py + ny1 + 2, 2, 1);
              ctx.fillRect(px + nx2 - 1, py + ny2 - 1, 2, 2);
            }

            // 20% Textured Tiles: 2-3 tiny V-shaped or 2px slanted grass blades
            if (rng >= 0.7 && rng < 0.9) {
              const bladeDark = T(
                tile === TileType.PARK_GRASS ? '#6E8C53' : tile === TileType.FOREST_FLOOR ? '#445C36' : '#5F7B49',
                tile
              );
              const bladeLight = T(
                tile === TileType.PARK_GRASS ? '#A2BF82' : tile === TileType.FOREST_FLOOR ? '#71915C' : '#90AD75',
                tile
              );
              const bx1 = 5 + Math.floor(rngB * 10);
              const by1 = 7 + Math.floor(rng * 9);
              ctx.fillStyle = bladeDark;
              ctx.fillRect(px + bx1, py + by1, 1, 1);
              ctx.fillRect(px + bx1 + 2, py + by1, 1, 1);
              ctx.fillRect(px + bx1 + 1, py + by1 + 1, 1, 1);
              ctx.fillStyle = bladeLight;
              ctx.fillRect(px + bx1 + 1, py + by1 - 1, 1, 1);

              const bx2 = 19 + Math.floor(rng * 8);
              const by2 = 19 + Math.floor(rngB * 8);
              ctx.fillStyle = bladeDark;
              ctx.fillRect(px + bx2, py + by2, 1, 1);
              ctx.fillRect(px + bx2 + 1, py + by2 + 1, 1, 1);
              ctx.fillStyle = bladeLight;
              ctx.fillRect(px + bx2 + 2, py + by2 - 1, 1, 2);

              ctx.fillStyle = bladeDark;
              ctx.fillRect(px + 9, py + 22, 1, 1);
              ctx.fillRect(px + 11, py + 22, 1, 1);
              ctx.fillRect(px + 10, py + 23, 1, 1);
            } else if (rng >= 0.9 && season !== 'winter') {
              // 10% Wildflower Tiles (dormant in winter, vibrant in summer, warm in autumn)
              const flowerPalette =
                season === 'autumn'
                  ? ['#E09F3E', '#D1603D', '#EFE2B8']
                  : season === 'summer'
                  ? ['#FFF8DF', '#F4C95D', '#F294A5']
                  : ['#F4F1DE', '#E9C46A', '#E5989B'];
              const fx1 = 6 + Math.floor(rngB * 10);
              const fy1 = 8 + Math.floor(rng * 8);
              ctx.fillStyle = T('#567143', tile);
              ctx.fillRect(px + fx1, py + fy1 + 2, 2, 1);
              ctx.fillStyle = flowerPalette[Math.floor(rngB * 3) % 3];
              ctx.fillRect(px + fx1, py + fy1, 2, 2);

              if (tile === TileType.PARK_GRASS) {
                const fx2 = 19 + Math.floor(rng * 8);
                const fy2 = 18 + Math.floor(rngB * 8);
                ctx.fillStyle = T('#567143', tile);
                ctx.fillRect(px + fx2, py + fy2 + 2, 2, 1);
                ctx.fillStyle = flowerPalette[(Math.floor(rngB * 3) + 1) % 3];
                ctx.fillRect(px + fx2, py + fy2, 2, 2);

                const fx3 = 12 + Math.floor(rngB * 8);
                const fy3 = 23 + Math.floor(rng * 4);
                ctx.fillStyle = flowerPalette[(Math.floor(rngB * 3) + 2) % 3];
                ctx.fillRect(px + fx3, py + fy3, 2, 1);
              }
            }

            // Universal Wavy Layered Boundary for Park Meadow, Forest Floor, and Grass-on-Sand corners
            if (tile === TileType.PARK_GRASS || tile === TileType.FOREST_FLOOR) {
              const { rawMask } = computeBlobMask(up, right, down, left, ur, dr, dl, ul, (t) =>
                t === -1 ||
                t === tile ||
                isRoadSurface(t) ||
                isWaterTile(t) ||
                t === TileType.CLIFF ||
                (tile === TileType.PARK_GRASS && t === TileType.FOREST_FLOOR)
              );
              if (rawMask !== 255) {
                const nBit = (rawMask & 1) !== 0;
                const eBit = (rawMask & 2) !== 0;
                const sBit = (rawMask & 4) !== 0;
                const wBit = (rawMask & 8) !== 0;
                const neBit = (rawMask & 16) !== 0;
                const seBit = (rawMask & 32) !== 0;
                const swBit = (rawMask & 64) !== 0;
                const nwBit = (rawMask & 128) !== 0;
                const fallbackLower =
                  [up, right, down, left, ul, ur, dl, dr].find(
                    (n) => n !== -1 && n !== tile && (TERRAIN_LAYER_RANK[n] ?? 0) < (TERRAIN_LAYER_RANK[tile] ?? 0)
                  ) ?? TileType.GRASS;

                for (let ly2 = 0; ly2 < TILE_SIZE; ly2 += 2) {
                  const v = (ly2 + 1) / TILE_SIZE;
                  const wy = ty + v;
                  for (let lx2 = 0; lx2 < TILE_SIZE; lx2 += 2) {
                    const u = (lx2 + 1) / TILE_SIZE;
                    const wx = tx + u;
                    const d = this.computeBlobSDF(u, v, nBit, eBit, sBit, wBit, neBit, seBit, swBit, nwBit, 0.44, 0.24);
                    if (d > 0.36) continue;
                    const sd = d + fbmWave2D(wx, wy) * 0.09;
                    let refN = fallbackLower;
                    if (v < 0.5 && u < 0.5) refN = !nBit ? up : !wBit ? left : !nwBit ? ul : fallbackLower;
                    else if (v < 0.5 && u >= 0.5) refN = !nBit ? up : !eBit ? right : !neBit ? ur : fallbackLower;
                    else if (v >= 0.5 && u < 0.5) refN = !sBit ? down : !wBit ? left : !swBit ? dl : fallbackLower;
                    else refN = !sBit ? down : !eBit ? right : !seBit ? dr : fallbackLower;
                    if (refN === -1 || refN === tile || (TERRAIN_LAYER_RANK[refN] ?? 0) >= (TERRAIN_LAYER_RANK[tile] ?? 0)) {
                      refN = fallbackLower;
                    }
                    const col = getSurroundColors(refN, fallbackLower, season, isWet);
                    if (sd < 0.1) {
                      ctx.fillStyle = col.fill;
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    } else if (sd < 0.26) {
                      const bayer = BAYER_4X4[(ly2 >> 1) & 3][(lx2 >> 1) & 3] / 16;
                      if ((sd - 0.1) / 0.16 < bayer) {
                        ctx.fillStyle = sd < 0.17 ? col.fill : col.edge;
                        ctx.fillRect(px + lx2, py + ly2, 2, 2);
                      }
                    }
                  }
                }
              }
            } else if (tile === TileType.GRASS) {
              // Round convex corners & gentle waves when Grass islands jut into Sand
              const hasSand =
                up === TileType.SAND || down === TileType.SAND || left === TileType.SAND || right === TileType.SAND;
              if (hasSand) {
                const nB = up !== TileType.SAND;
                const eB = right !== TileType.SAND;
                const sB = down !== TileType.SAND;
                const wB = left !== TileType.SAND;
                const sandCol = getSurroundColors(TileType.SAND, TileType.SAND, season, isWet);
                for (let ly2 = 0; ly2 < TILE_SIZE; ly2 += 2) {
                  const v = (ly2 + 1) / TILE_SIZE;
                  const wy = ty + v;
                  for (let lx2 = 0; lx2 < TILE_SIZE; lx2 += 2) {
                    const u = (lx2 + 1) / TILE_SIZE;
                    const wx = tx + u;
                    const isCornerZone =
                      (!nB && !wB && u < 0.42 && v < 0.42) ||
                      (!nB && !eB && u > 0.58 && v < 0.42) ||
                      (!sB && !wB && u < 0.42 && v > 0.58) ||
                      (!sB && !eB && u > 0.58 && v > 0.58);
                    const d = this.computeBlobSDF(u, v, nB, eB, sB, wB, true, true, true, true, 0.4, 0.2);
                    if (d > 0.24) continue;
                    const wave = fbmWave2D(wx, wy) * 0.08;
                    const thresh = isCornerZone ? 0.14 : 0.05;
                    if (d + wave < thresh) {
                      ctx.fillStyle = sandCol.fill;
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    }
                  }
                }
              }
            }
          } else if (tile === TileType.DIRT) {
            if (rng > 0.48) {
              ctx.fillStyle = T('#C9AA79', tile);
              ctx.fillRect(px + 6 + Math.floor(rngB * 10), py + 9 + Math.floor(rng * 8), 3, 2);
              ctx.fillRect(px + 20, py + 21, 2, 2);
            }
            if (rng < 0.35) {
              ctx.fillStyle = T('#EAD4AA', tile);
              ctx.fillRect(px + 12 + Math.floor(rng * 8), py + 15, 2, 2);
            }
            if (up !== -1 && !isRoadSurface(up)) {
              ctx.fillStyle = T('#B59462', tile);
              ctx.fillRect(px, py + 5, TILE_SIZE, 2);
            }
          } else if (tile === TileType.ROAD_COBBLE) {
            ctx.fillStyle = T('#6E6359', tile);
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            const layout = COBBLE_LAYOUTS[Math.abs(tx * 3 + ty * 7) % COBBLE_LAYOUTS.length];
            const stoneShades = ['#A59A8E', '#94887C', '#9D9286'].map((h) => T(h, tile));
            for (let i = 0; i < layout.length; i++) {
              const [sx, sy, sw, sh] = layout[i];
              const stoneTone = stoneShades[Math.floor(tileHash(tx * 17 + i, ty * 19) * stoneShades.length) % stoneShades.length];
              ctx.fillStyle = stoneTone;
              ctx.fillRect(px + sx + 1, py + sy, Math.max(1, sw - 2), sh);
              ctx.fillRect(px + sx, py + sy + 1, sw, Math.max(1, sh - 2));
              ctx.fillStyle = T('#B8AEA2', tile);
              ctx.fillRect(px + sx + 1, py + sy, Math.max(1, sw - 2), 1);
              ctx.fillStyle = T('#7E7267', tile);
              ctx.fillRect(px + sx + 1, py + sy + sh - 1, Math.max(1, sw - 2), 1);
            }
            if (isGrassyTile(up) || up === TileType.DIRT) {
              ctx.fillStyle = up === TileType.DIRT ? T('#C9AA79', TileType.DIRT) : T('#6A8753', up);
              ctx.fillRect(px + 10, py + 1, 2, 3);
              ctx.fillRect(px + 21, py + 2, 2, 2);
            }
            if (isGrassyTile(down) || down === TileType.DIRT) {
              ctx.fillStyle = down === TileType.DIRT ? T('#C9AA79', TileType.DIRT) : T('#6A8753', down);
              ctx.fillRect(px + 7, py + 27, 2, 3);
              ctx.fillRect(px + 24, py + 26, 2, 3);
            }
            if (isGrassyTile(left) || left === TileType.DIRT) {
              ctx.fillStyle = left === TileType.DIRT ? T('#C9AA79', TileType.DIRT) : T('#6A8753', left);
              ctx.fillRect(px + 1, py + 14, 3, 2);
            }
            if (isGrassyTile(right) || right === TileType.DIRT) {
              ctx.fillStyle = right === TileType.DIRT ? T('#C9AA79', TileType.DIRT) : T('#6A8753', right);
              ctx.fillRect(px + 28, py + 15, 3, 2);
            }
          } else if (tile === TileType.PLAZA) {
            if (!plazaHubs) plazaHubs = this.getPlazaHubMap(world);
            const hub = plazaHubs.get(idx) ?? { cx: (tx + 0.5) * TILE_SIZE, cy: (ty + 0.5) * TILE_SIZE };
            const stoneTones = ['#C7BEB2', '#C0B7AC', '#B8AFA4'].map((h) => T(h, tile));
            const jointCol = T('#7A7066', tile);
            const hiCol = T('#DCD4C9', tile);
            const loCol = T('#978D82', tile);
            for (let sy = 0; sy < TILE_SIZE; sy++) {
              const wyPx = ty * TILE_SIZE + sy + 0.5;
              for (let sx = 0; sx < TILE_SIZE; sx++) {
                const wxPx = tx * TILE_SIZE + sx + 0.5;
                const cur = this.sampleCourtyardRing(wxPx, wyPx, hub.cx, hub.cy);
                if (cur.isJoint) {
                  ctx.fillStyle = jointCol;
                } else {
                  const above = this.sampleCourtyardRing(wxPx, wyPx - 1, hub.cx, hub.cy);
                  const below = this.sampleCourtyardRing(wxPx, wyPx + 1, hub.cx, hub.cy);
                  if (above.isJoint) ctx.fillStyle = hiCol;
                  else if (below.isJoint) ctx.fillStyle = loCol;
                  else ctx.fillStyle = stoneTones[cur.toneIdx];
                }
                ctx.fillRect(px + sx, py + sy, 1, 1);
              }
            }
          } else if (tile === TileType.ROAD_ASPHALT) {
            const slabColors = ['#586069', '#4B525B'].map((h) => T(h, tile));
            ctx.fillStyle = slabColors[Math.floor(tileHash(tx * 2, ty * 2) * 2) % 2];
            ctx.fillRect(px, py, 16, 16);
            ctx.fillStyle = slabColors[Math.floor(tileHash(tx * 2 + 1, ty * 2) * 2) % 2];
            ctx.fillRect(px + 16, py, 16, 16);

            ctx.fillStyle = slabColors[Math.floor(tileHash(tx * 2, ty * 2 + 1) * 2) % 2];
            ctx.fillRect(px, py + 16, 8, 16);
            ctx.fillStyle = slabColors[Math.floor(tileHash(tx * 2 + 1, ty * 2 + 1) * 2) % 2];
            ctx.fillRect(px + 8, py + 16, 16, 16);
            ctx.fillStyle = slabColors[Math.floor(tileHash(tx * 2 + 2, ty * 2 + 1) * 2) % 2];
            ctx.fillRect(px + 24, py + 16, 8, 16);

            ctx.fillStyle = T('#3B4148', tile);
            ctx.fillRect(px, py + 15, TILE_SIZE, 1);
            ctx.fillRect(px, py + 31, TILE_SIZE, 1);
            ctx.fillRect(px + 15, py, 1, 15);
            ctx.fillRect(px + 7, py + 16, 1, 15);
            ctx.fillRect(px + 23, py + 16, 1, 15);
            ctx.fillStyle = T('#68717C', tile);
            ctx.fillRect(px + 1, py + 1, 13, 1);
            ctx.fillRect(px + 17, py + 1, 13, 1);
            ctx.fillRect(px + 9, py + 17, 13, 1);

            if (rng >= 0.8) {
              ctx.fillStyle = T('#363C42', tile);
              ctx.fillRect(px + 5, py + 6, 2, 1);
              ctx.fillRect(px + 7, py + 7, 2, 1);
              ctx.fillRect(px + 8, py + 8, 1, 2);
            }
            if (rngB > 0.62 && season !== 'winter') {
              ctx.fillStyle = T('#5F7B4E', TileType.GRASS);
              ctx.fillRect(px + 14, py + 14, 2, 2);
              ctx.fillStyle = T('#76935E', TileType.GRASS);
              ctx.fillRect(px + 15, py + 14, 1, 1);
              if (rngB > 0.82) {
                ctx.fillStyle = T('#5F7B4E', TileType.GRASS);
                ctx.fillRect(px + 23, py + 29, 2, 2);
              }
            }
          } else if (tile === TileType.SIDEWALK) {
            ctx.fillStyle = T('#C8BFB3', tile);
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            for (let row = 0; row < TILE_SIZE; row += 6) {
              const offset = ((row / 6) % 2) * 5;
              ctx.fillStyle = T('#DED6CA', tile);
              ctx.fillRect(px, py + row, TILE_SIZE, 1);
              ctx.fillStyle = T('#BDB4A8', tile);
              ctx.fillRect(px, py + row + 3, TILE_SIZE, 2);
              ctx.fillStyle = T('#7D746A', tile);
              ctx.fillRect(px, py + row + 5, TILE_SIZE, 1);
              for (let jx = offset; jx < TILE_SIZE; jx += 10) {
                ctx.fillRect(px + jx, py + row, 1, 6);
              }
            }
          } else if (tile === TileType.SAND) {
            // Warm sand grain
            if (rng > 0.52) {
              ctx.fillStyle = T('#F2DFB8', tile);
              ctx.fillRect(px + 6 + Math.floor(rngB * 12), py + 9 + Math.floor(rng * 10), 2, 1);
            }
            if (rng < 0.35) {
              ctx.fillStyle = T('#D5BA86', tile);
              ctx.fillRect(px + 14, py + 19, 4, 1);
            }
            // Wet sand (or frosted rim in winter) along water-facing edges
            if (
              isWaterTile(up) ||
              isWaterTile(down) ||
              isWaterTile(left) ||
              isWaterTile(right) ||
              isWaterTile(ul) ||
              isWaterTile(ur) ||
              isWaterTile(dl) ||
              isWaterTile(dr)
            ) {
              for (let sy = 0; sy < TILE_SIZE; sy += 2) {
                for (let sx = 0; sx < TILE_SIZE; sx += 2) {
                  const wd = Math.min(
                    isWaterTile(up) ? sy : 99,
                    isWaterTile(down) ? TILE_SIZE - 2 - sy : 99,
                    isWaterTile(left) ? sx : 99,
                    isWaterTile(right) ? TILE_SIZE - 2 - sx : 99,
                    isWaterTile(ul) ? Math.hypot(sx, sy) : 99,
                    isWaterTile(ur) ? Math.hypot(TILE_SIZE - 2 - sx, sy) : 99,
                    isWaterTile(dl) ? Math.hypot(sx, TILE_SIZE - 2 - sy) : 99,
                    isWaterTile(dr) ? Math.hypot(TILE_SIZE - 2 - sx, TILE_SIZE - 2 - sy) : 99
                  );
                  const wave = fbmWave2D(tx + sx / TILE_SIZE, ty + sy / TILE_SIZE) * 2.8;
                  if (wd + wave <= 4.4) {
                    ctx.fillStyle =
                      season === 'winter'
                        ? wd <= 1.5
                          ? '#CBE6EF'
                          : '#BFD0D4'
                        : wd <= 1.5
                        ? T('#B89E6E', tile)
                        : T('#C8AE7E', tile);
                    ctx.fillRect(px + sx, py + sy, 2, 2);
                  }
                }
              }
            }
            // Universal 47-tile Blob + wavy 2D noise border where Sand meets land terrains (Grass, Park, Forest, Cliff)
            const { rawMask } = computeBlobMask(up, right, down, left, ur, dr, dl, ul, (t) =>
              t === -1 || t === TileType.SAND || isWaterTile(t) || isRoadSurface(t)
            );
            if (rawMask !== 255) {
              const nBit = (rawMask & 1) !== 0;
              const eBit = (rawMask & 2) !== 0;
              const sBit = (rawMask & 4) !== 0;
              const wBit = (rawMask & 8) !== 0;
              const neBit = (rawMask & 16) !== 0;
              const seBit = (rawMask & 32) !== 0;
              const swBit = (rawMask & 64) !== 0;
              const nwBit = (rawMask & 128) !== 0;
              const fallbackLand =
                [up, right, down, left, ul, ur, dl, dr].find(
                  (n) => n !== -1 && n !== TileType.SAND && !isWaterTile(n) && !isRoadSurface(n)
                ) ?? TileType.GRASS;

              for (let ly2 = 0; ly2 < TILE_SIZE; ly2 += 2) {
                const v = (ly2 + 1) / TILE_SIZE;
                const wy = ty + v;
                for (let lx2 = 0; lx2 < TILE_SIZE; lx2 += 2) {
                  const u = (lx2 + 1) / TILE_SIZE;
                  const wx = tx + u;
                  const d = this.computeBlobSDF(u, v, nBit, eBit, sBit, wBit, neBit, seBit, swBit, nwBit, 0.44, 0.24);
                  if (d > 0.38) continue;
                  const sd = d + fbmWave2D(wx, wy) * 0.095;
                  let refN = fallbackLand;
                  if (v < 0.5 && u < 0.5) refN = !nBit ? up : !wBit ? left : !nwBit ? ul : fallbackLand;
                  else if (v < 0.5 && u >= 0.5) refN = !nBit ? up : !eBit ? right : !neBit ? ur : fallbackLand;
                  else if (v >= 0.5 && u < 0.5) refN = !sBit ? down : !wBit ? left : !swBit ? dl : fallbackLand;
                  else refN = !sBit ? down : !eBit ? right : !seBit ? dr : fallbackLand;
                  if (refN === -1 || refN === TileType.SAND || isWaterTile(refN) || isRoadSurface(refN)) {
                    refN = fallbackLand;
                  }
                  const col = getSurroundColors(refN, fallbackLand, season, isWet);
                  if (sd < 0.11) {
                    ctx.fillStyle = col.fill;
                    ctx.fillRect(px + lx2, py + ly2, 2, 2);
                  } else if (sd < 0.23) {
                    const tNorm = (sd - 0.11) / 0.12;
                    const bayer = BAYER_4X4[(ly2 >> 1) & 3][(lx2 >> 1) & 3] / 16;
                    if (tNorm < 0.34 && bayer > 0.22) {
                      ctx.fillStyle = col.fill;
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    } else if (tNorm < bayer * 0.8 + 0.15) {
                      ctx.fillStyle = col.edge;
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    }
                  } else if (col.isGrass && sd < 0.34) {
                    const spike = Math.sin(wx * 21.0 + Math.sin(wy * 13.0) * 1.4) * 0.5 + 0.5;
                    if (spike > 0.6 && sd < 0.21 + (spike - 0.6) * 0.32) {
                      ctx.fillStyle = spike > 0.82 ? col.blade : col.edge;
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    }
                  }
                }
              }
            }
          } else if (tile === TileType.CLIFF) {
            ctx.fillStyle = T('#5E4E43', tile);
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

            ctx.fillStyle = T('#786557', tile);
            ctx.fillRect(px, py + 4, TILE_SIZE, 11);
            ctx.fillRect(px + 2, py + 17, TILE_SIZE - 4, 8);
            ctx.fillStyle = season === 'winter' ? '#DCE8EE' : T('#8C7868', tile);
            ctx.fillRect(px + 2 + (tx % 2) * 2, py + 6, 13, 2);
            ctx.fillRect(px + 18, py + 17, 10, 2);

            ctx.fillStyle = T('#473A31', tile);
            ctx.fillRect(px, py + 15, TILE_SIZE, 2);
            ctx.fillRect(px, py + 25, TILE_SIZE, 2);
            const crackX = 6 + ((tx * 7 + ty * 3) % 14);
            ctx.fillRect(px + crackX, py + 8, 1, 2);
            ctx.fillRect(px + crackX + 1, py + 10, 1, 2);
            ctx.fillRect(px + crackX + 2, py + 12, 1, 3);
            ctx.fillRect(px + crackX + 10, py + 18, 1, 2);
            ctx.fillRect(px + crackX + 11, py + 20, 1, 3);

            if (up !== TileType.CLIFF && up !== -1) {
              const turfColor =
                season === 'winter'
                  ? '#DAE6E9'
                  : up === TileType.PARK_GRASS
                  ? T('#88A66A', up)
                  : up === TileType.SAND
                  ? T('#E6CE9C', up)
                  : T('#76935E', TileType.GRASS);
              const turfEdge =
                season === 'winter'
                  ? '#B7C8CF'
                  : up === TileType.PARK_GRASS
                  ? T('#708E54', up)
                  : up === TileType.SAND
                  ? T('#C8AE7E', up)
                  : T('#5E7948', TileType.GRASS);
              ctx.fillStyle = turfColor;
              ctx.fillRect(px, py, TILE_SIZE, 4);
              for (let ox = 0; ox < TILE_SIZE; ox += 4) {
                const hang = ((tx * 5 + ox) % 3) + 1;
                ctx.fillStyle = turfEdge;
                ctx.fillRect(px + ox, py + 4, 3, hang);
                ctx.fillStyle = '#483730';
                ctx.fillRect(px + ox, py + 4 + hang, 4, 2);
              }
            }

            if (elev >= 3 || season === 'winter') {
              ctx.fillStyle = '#DCE3EC';
              ctx.fillRect(px + 5, py + 3, 18, 2);
            }
            if (down !== TileType.CLIFF) {
              ctx.fillStyle = '#483730';
              ctx.fillRect(px, py + TILE_SIZE - 2, TILE_SIZE, 2);
            }

            // Organic wavy rounded corners around Cliff perimeter
            const { rawMask: cliffMask } = computeBlobMask(up, right, down, left, ur, dr, dl, ul, (t) =>
              t === -1 || t === TileType.CLIFF
            );
            if (cliffMask !== 255) {
              const nBit = (cliffMask & 1) !== 0;
              const eBit = (cliffMask & 2) !== 0;
              const sBit = (cliffMask & 4) !== 0;
              const wBit = (cliffMask & 8) !== 0;
              const neBit = (cliffMask & 16) !== 0;
              const seBit = (cliffMask & 32) !== 0;
              const swBit = (cliffMask & 64) !== 0;
              const nwBit = (cliffMask & 128) !== 0;
              const fallbackSurround = [up, right, down, left, ul, ur, dl, dr].find((n) => n !== -1 && n !== TileType.CLIFF) ?? TileType.GRASS;

              for (let ly2 = 0; ly2 < TILE_SIZE; ly2 += 2) {
                const v = (ly2 + 1) / TILE_SIZE;
                const wy = ty + v;
                for (let lx2 = 0; lx2 < TILE_SIZE; lx2 += 2) {
                  const u = (lx2 + 1) / TILE_SIZE;
                  const wx = tx + u;
                  const d = this.computeBlobSDF(u, v, nBit, eBit, sBit, wBit, neBit, seBit, swBit, nwBit, 0.36, 0.2);
                  if (d > 0.22) continue;
                  const sd = d + fbmWave2D(wx, wy) * 0.065;
                  let refN = fallbackSurround;
                  if (v < 0.5 && u < 0.5) refN = !nBit ? up : !wBit ? left : !nwBit ? ul : fallbackSurround;
                  else if (v < 0.5 && u >= 0.5) refN = !nBit ? up : !eBit ? right : !neBit ? ur : fallbackSurround;
                  else if (v >= 0.5 && u < 0.5) refN = !sBit ? down : !wBit ? left : !swBit ? dl : fallbackSurround;
                  else refN = !sBit ? down : !eBit ? right : !seBit ? dr : fallbackSurround;
                  if (refN === -1 || refN === TileType.CLIFF) refN = fallbackSurround;
                  const col = getSurroundColors(refN, fallbackSurround, season, isWet);
                  if (sd < 0.075) {
                    ctx.fillStyle = col.fill;
                    ctx.fillRect(px + lx2, py + ly2, 2, 2);
                  } else if (sd < 0.125) {
                    ctx.fillStyle = '#483730';
                    ctx.fillRect(px + lx2, py + ly2, 2, 2);
                  }
                }
              }
            }
          } else if (tile === TileType.FARMLAND) {
            // Tilled earth furrows + cozy row crops (Ladang / Kebun)
            const ridgeDark = T('#735133', tile);
            const ridgeLight = T('#A67C53', tile);
            for (let row = 2; row < TILE_SIZE - 2; row += 6) {
              ctx.fillStyle = ridgeDark;
              ctx.fillRect(px + 2, py + row, TILE_SIZE - 4, 2);
              ctx.fillStyle = ridgeLight;
              ctx.fillRect(px + 2, py + row + 2, TILE_SIZE - 4, 2);
              if (season !== 'winter') {
                const cropCol =
                  season === 'autumn'
                    ? rngB > 0.5
                      ? '#D99B43'
                      : '#789A54'
                    : rngB > 0.55
                    ? '#6EA24D'
                    : '#83B85B';
                const blossomCol = rng > 0.72 ? '#F4C95D' : '#E07A5F';
                for (let cx2 = 4 + ((tx * 3 + row) % 4); cx2 < TILE_SIZE - 5; cx2 += 6) {
                  ctx.fillStyle = T('#4D7239', tile);
                  ctx.fillRect(px + cx2, py + row + 1, 3, 2);
                  ctx.fillStyle = cropCol;
                  ctx.fillRect(px + cx2, py + row - 1, 3, 2);
                  if ((cx2 + row + tx) % 12 === 0 && rng > 0.45) {
                    ctx.fillStyle = blossomCol;
                    ctx.fillRect(px + cx2 + 1, py + row - 1, 1, 1);
                  }
                }
              } else {
                ctx.fillStyle = '#DCE6E9';
                ctx.fillRect(px + 3, py + row + 2, TILE_SIZE - 6, 1);
              }
            }
            // Organic wavy edges where Farmland meets non-farmland
            const { rawMask } = computeBlobMask(up, right, down, left, ur, dr, dl, ul, (t) =>
              t === -1 || t === TileType.FARMLAND || isRoadSurface(t)
            );
            if (rawMask !== 255) {
              const nB = (rawMask & 1) !== 0;
              const eB = (rawMask & 2) !== 0;
              const sB = (rawMask & 4) !== 0;
              const wB = (rawMask & 8) !== 0;
              const neB = (rawMask & 16) !== 0;
              const seB = (rawMask & 32) !== 0;
              const swB = (rawMask & 64) !== 0;
              const nwB = (rawMask & 128) !== 0;
              const fallbackN =
                [up, right, down, left, ul, ur, dl, dr].find((n) => n !== -1 && n !== TileType.FARMLAND && !isRoadSurface(n)) ??
                TileType.GRASS;
              for (let ly2 = 0; ly2 < TILE_SIZE; ly2 += 2) {
                const v = (ly2 + 1) / TILE_SIZE;
                const wy = ty + v;
                for (let lx2 = 0; lx2 < TILE_SIZE; lx2 += 2) {
                  const u = (lx2 + 1) / TILE_SIZE;
                  const wx = tx + u;
                  const d = this.computeBlobSDF(u, v, nB, eB, sB, wB, neB, seB, swB, nwB, 0.36, 0.2);
                  if (d > 0.28) continue;
                  const sd = d + fbmWave2D(wx, wy) * 0.08;
                  const col = getSurroundColors(fallbackN, fallbackN, season, isWet);
                  if (sd < 0.09) {
                    ctx.fillStyle = col.fill;
                    ctx.fillRect(px + lx2, py + ly2, 2, 2);
                  } else if (sd < 0.16) {
                    ctx.fillStyle = col.edge;
                    ctx.fillRect(px + lx2, py + ly2, 2, 2);
                  }
                }
              }
            }
          } else if (tile === TileType.RICE_PADDY) {
            // Irrigated Terraced Rice Paddy (Sawah) with galengan earthen bunds & bright rice shoots
            const waterTone = season === 'winter' ? '#9EC0C8' : '#4F8B8D';
            const glintTone = season === 'winter' ? '#D6EAEE' : '#74B2AF';
            ctx.fillStyle = waterTone;
            ctx.fillRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);
            ctx.fillStyle = glintTone;
            ctx.fillRect(px + 5 + ((tx * 3) % 8), py + 6, 7, 1);
            ctx.fillRect(px + 14, py + 20, 8, 1);

            // Galengan earthen bunds on terraced borders
            const bundFill = T('#758C59', TileType.GRASS);
            const bundShadow = T('#586B43', TileType.GRASS);
            if (up !== TileType.RICE_PADDY) {
              ctx.fillStyle = bundFill;
              ctx.fillRect(px, py, TILE_SIZE, 3);
              ctx.fillStyle = bundShadow;
              ctx.fillRect(px, py + 3, TILE_SIZE, 1);
            }
            if (left !== TileType.RICE_PADDY) {
              ctx.fillStyle = bundFill;
              ctx.fillRect(px, py, 3, TILE_SIZE);
            }
            if (down !== TileType.RICE_PADDY || (ty % 3 === 2)) {
              ctx.fillStyle = bundShadow;
              ctx.fillRect(px, py + TILE_SIZE - 2, TILE_SIZE, 2);
            }
            if (right !== TileType.RICE_PADDY || (tx % 4 === 3)) {
              ctx.fillStyle = bundShadow;
              ctx.fillRect(px + TILE_SIZE - 2, py, 2, TILE_SIZE);
            }

            // Tufted rice paddy seedlings / golden stalks
            const stalkBase = season === 'autumn' ? '#B9842E' : season === 'winter' ? '#8CA49A' : '#4E8C54';
            const stalkTip = season === 'autumn' ? '#F2C14E' : season === 'winter' ? '#C4D6CE' : '#80C46B';
            for (let sy = 6; sy < TILE_SIZE - 5; sy += 6) {
              for (let sx = 5 + ((sy / 6) % 2) * 3; sx < TILE_SIZE - 4; sx += 7) {
                ctx.fillStyle = stalkBase;
                ctx.fillRect(px + sx, py + sy, 2, 2);
                ctx.fillStyle = stalkTip;
                ctx.fillRect(px + sx - 1, py + sy - 2, 1, 2);
                ctx.fillRect(px + sx + 1, py + sy - 2, 1, 2);
              }
            }
          }

          // 3. Universal 47-Tile Blob + Wavy Noise Auto-Tiling & Auto Stone Curbs for Roads & Plazas
          if (isRoadSurface(tile)) {
            const { rawMask, blobId } = computeBlobMask(up, right, down, left, ur, dr, dl, ul, (t) =>
              t === -1 || isRoadSurface(t)
            );
            const hasStoneCurb =
              tile === TileType.ROAD_ASPHALT || tile === TileType.PLAZA || tile === TileType.SIDEWALK;

            if (tile === TileType.DIRT) {
              const isStone = (t: number) => t === TileType.PLAZA || t === TileType.ROAD_COBBLE;
              if (isStone(up) || isStone(down) || isStone(left) || isStone(right)) {
                for (let sy = 0; sy < TILE_SIZE; sy += 2) {
                  for (let sx = 0; sx < TILE_SIZE; sx += 2) {
                    const edgeD = Math.min(
                      isStone(up) ? sy : 99,
                      isStone(down) ? TILE_SIZE - 2 - sy : 99,
                      isStone(left) ? sx : 99,
                      isStone(right) ? TILE_SIZE - 2 - sx : 99
                    );
                    if (edgeD <= 5 && ((sx + sy) & 2) === 0 && tileHash(tx * 16 + sx, ty * 16 + sy) > edgeD * 0.16) {
                      ctx.fillStyle = edgeD <= 2 ? T('#B8AFA4', TileType.PLAZA) : T('#C9AA79', TileType.DIRT);
                      ctx.fillRect(px + sx, py + sy, 2, 2);
                    }
                  }
                }
              }
            }

            if (rawMask !== 255) {
              const nBit = (rawMask & 1) !== 0;
              const eBit = (rawMask & 2) !== 0;
              const sBit = (rawMask & 4) !== 0;
              const wBit = (rawMask & 8) !== 0;
              const neBit = (rawMask & 16) !== 0;
              const seBit = (rawMask & 32) !== 0;
              const swBit = (rawMask & 64) !== 0;
              const nwBit = (rawMask & 128) !== 0;
              const isIsolated = blobId === 0;
              const outerR = isIsolated ? 0.46 : 0.42;
              const filletR = 0.24;

              const fallbackNatural = [up, right, down, left, ul, ur, dl, dr].find(isNonRoadNeighbor) ?? TileType.GRASS;

              for (let ly2 = 0; ly2 < TILE_SIZE; ly2 += 2) {
                const v = (ly2 + 1) / TILE_SIZE;
                const wy = ty + v;
                for (let lx2 = 0; lx2 < TILE_SIZE; lx2 += 2) {
                  const u = (lx2 + 1) / TILE_SIZE;
                  const wx = tx + u;
                  const d = this.computeBlobSDF(u, v, nBit, eBit, sBit, wBit, neBit, seBit, swBit, nwBit, outerR, filletR);
                  if (d > 0.42) continue;

                  const wobble = hasStoneCurb
                    ? fbmWave2D(wx, wy) * 0.028
                    : fbmWave2D(wx, wy) * 0.092;
                  const sd = d + wobble;

                  let refNeighbor = fallbackNatural;
                  if (v < 0.5 && u < 0.5) {
                    refNeighbor = !nBit ? up : !wBit ? left : !nwBit ? ul : fallbackNatural;
                  } else if (v < 0.5 && u >= 0.5) {
                    refNeighbor = !nBit ? up : !eBit ? right : !neBit ? ur : fallbackNatural;
                  } else if (v >= 0.5 && u < 0.5) {
                    refNeighbor = !sBit ? down : !wBit ? left : !swBit ? dl : fallbackNatural;
                  } else {
                    refNeighbor = !sBit ? down : !eBit ? right : !seBit ? dr : fallbackNatural;
                  }
                  if (!isNonRoadNeighbor(refNeighbor)) refNeighbor = fallbackNatural;
                  const col = getSurroundColors(refNeighbor, fallbackNatural, season, isWet);

                  if (hasStoneCurb) {
                    if (sd < 0.09) {
                      ctx.fillStyle = col.fill;
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    } else if (sd < 0.13) {
                      ctx.fillStyle = col.fill;
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                      ctx.fillStyle = 'rgba(42, 34, 28, 0.32)';
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    } else if (sd < 0.27) {
                      const curbCoord =
                        (!nBit || !sBit) && eBit && wBit
                          ? wx * 3.2
                          : (!eBit || !wBit) && nBit && sBit
                          ? wy * 3.2
                          : wx * 3.2 + wy * 2.1;
                      const segPos = curbCoord - Math.floor(curbCoord);
                      if (segPos < 0.14 || sd > 0.245) {
                        ctx.fillStyle = T('#7D746A', TileType.SIDEWALK);
                      } else if (sd < 0.165) {
                        ctx.fillStyle = T('#DED6CA', TileType.SIDEWALK);
                      } else {
                        ctx.fillStyle = Math.floor(curbCoord) % 2 === 0 ? T('#C8BFB3', TileType.SIDEWALK) : T('#BDB4A8', TileType.SIDEWALK);
                      }
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    }
                  } else {
                    if (sd < 0.11) {
                      ctx.fillStyle = col.fill;
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    } else if (sd < 0.21) {
                      const tNorm = (sd - 0.11) / 0.1;
                      const bayer = BAYER_4X4[(ly2 >> 1) & 3][(lx2 >> 1) & 3] / 16;
                      if (tNorm < 0.32 && bayer > 0.25) {
                        ctx.fillStyle = col.fill;
                        ctx.fillRect(px + lx2, py + ly2, 2, 2);
                      } else if (tNorm < bayer * 0.85 + 0.14) {
                        ctx.fillStyle = col.edge;
                        ctx.fillRect(px + lx2, py + ly2, 2, 2);
                      }
                    } else if (tile === TileType.DIRT && sd < 0.27 && ((!nBit && v < 0.45) || (!wBit && u < 0.35 && v < 0.55))) {
                      ctx.fillStyle = T('#B08F5C', TileType.DIRT);
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    } else if (col.isGrass && sd < 0.36) {
                      const spike = Math.sin(wx * 23.0 + Math.sin(wy * 15.0) * 1.4) * 0.5 + 0.5;
                      if (spike > 0.62 && sd < 0.19 + (spike - 0.62) * 0.44) {
                        ctx.fillStyle = spike > 0.82 ? col.blade : col.edge;
                        ctx.fillRect(px + lx2, py + ly2, 2, 2);
                      } else if (tile === TileType.DIRT && sd < 0.27 && tileHash(tx * 16 + (lx2 >> 1), ty * 16 + (ly2 >> 1)) > 0.8) {
                        ctx.fillStyle = T('#C9AA79', TileType.DIRT);
                        ctx.fillRect(px + lx2, py + ly2, 2, 2);
                      }
                    }
                  }
                }
              }
            }
          }

          // 4. Deep Water 8-Neighbor Curved Depth Transition (with 2D wavy contour)
          if (tile === TileType.WATER_DEEP && this.isDeepWaterCore(world, tx, ty)) {
            const { rawMask: deepMask } = computeBlobMask(
              this.isDeepWaterCore(world, tx, ty - 1) ? 1 : 0,
              this.isDeepWaterCore(world, tx + 1, ty) ? 1 : 0,
              this.isDeepWaterCore(world, tx, ty + 1) ? 1 : 0,
              this.isDeepWaterCore(world, tx - 1, ty) ? 1 : 0,
              this.isDeepWaterCore(world, tx + 1, ty - 1) ? 1 : 0,
              this.isDeepWaterCore(world, tx + 1, ty + 1) ? 1 : 0,
              this.isDeepWaterCore(world, tx - 1, ty + 1) ? 1 : 0,
              this.isDeepWaterCore(world, tx - 1, ty - 1) ? 1 : 0,
              (v) => v === 1
            );
            if (deepMask !== 255) {
              const nB = (deepMask & 1) !== 0;
              const eB = (deepMask & 2) !== 0;
              const sB = (deepMask & 4) !== 0;
              const wB = (deepMask & 8) !== 0;
              const neB = (deepMask & 16) !== 0;
              const seB = (deepMask & 32) !== 0;
              const swB = (deepMask & 64) !== 0;
              const nwB = (deepMask & 128) !== 0;

              for (let ly2 = 0; ly2 < TILE_SIZE; ly2 += 2) {
                const v = (ly2 + 1) / TILE_SIZE;
                const wy = ty + v;
                for (let lx2 = 0; lx2 < TILE_SIZE; lx2 += 2) {
                  const u = (lx2 + 1) / TILE_SIZE;
                  const wx = tx + u;
                  const d = this.computeBlobSDF(u, v, nB, eB, sB, wB, neB, seB, swB, nwB, 0.42, 0.24);
                  if (d > 0.38) continue;
                  const sd = d + fbmWave2D(wx, wy) * 0.085;
                  if (sd < 0.14) {
                    ctx.fillStyle = '#5A97A8';
                    ctx.fillRect(px + lx2, py + ly2, 2, 2);
                  } else if (sd < 0.28) {
                    const bayer = BAYER_4X4[(ly2 >> 1) & 3][(lx2 >> 1) & 3] / 16;
                    if ((sd - 0.14) / 0.14 < bayer) {
                      ctx.fillStyle = '#4B8697';
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    }
                  }
                }
              }
            }
          }

          // 5. Cozy 47-tile Blob Curved Shoreline Foam & Wet Sand Rim (or Winter Frozen Ice Edges)
          if (isWaterTile(tile)) {
            const { rawMask } = computeBlobMask(up, right, down, left, ur, dr, dl, ul, (t) =>
              t === -1 || isWaterTile(t)
            );
            if (rawMask !== 255) {
              const nBit = (rawMask & 1) !== 0;
              const eBit = (rawMask & 2) !== 0;
              const sBit = (rawMask & 4) !== 0;
              const wBit = (rawMask & 8) !== 0;
              const neBit = (rawMask & 16) !== 0;
              const seBit = (rawMask & 32) !== 0;
              const swBit = (rawMask & 64) !== 0;
              const nwBit = (rawMask & 128) !== 0;

              for (let ly2 = 0; ly2 < TILE_SIZE; ly2 += 2) {
                const v = (ly2 + 1) / TILE_SIZE;
                const wy = ty + v;
                for (let lx2 = 0; lx2 < TILE_SIZE; lx2 += 2) {
                  const u = (lx2 + 1) / TILE_SIZE;
                  const wx = tx + u;
                  const d = this.computeBlobSDF(u, v, nBit, eBit, sBit, wBit, neBit, seBit, swBit, nwBit, 0.42, 0.24);
                  if (d > 0.36) continue;
                  const sd = d + fbmWave2D(wx, wy) * 0.09;

                  if (season === 'winter') {
                    // Frozen shallow shoreline ice crust with crystalline fracture pixels
                    if (sd < 0.09) {
                      ctx.fillStyle = '#B8C8CE';
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    } else if (sd < 0.22) {
                      const crack = Math.sin(wx * 13.0 - wy * 9.0) + Math.cos(wx * 7.0 + wy * 11.0);
                      ctx.fillStyle = crack > 1.25 ? '#96BFD0' : sd < 0.15 ? '#E6F4F9' : '#CBE6EF';
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    } else if (sd < 0.28 && ((lx2 + ly2) & 2) === 0) {
                      ctx.fillStyle = '#9BC7D8';
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    }
                  } else {
                    if (sd < 0.1) {
                      ctx.fillStyle = T('#C8AE7E', TileType.SAND);
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    } else if (sd < 0.17) {
                      const foamBreak = Math.sin(wx * 6.2 + wy * 4.4);
                      ctx.fillStyle = foamBreak > 0.15 ? '#F3EFE2' : '#CDE9F0';
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    } else if (sd < 0.24 && ((lx2 + ly2) & 2) === 0) {
                      ctx.fillStyle = '#88C0CE';
                      ctx.fillRect(px + lx2, py + ly2, 2, 2);
                    }
                  }
                }
              }
            }
          }

          // 6. Ground drop shadow (3-4px) cast directly beneath a Cliff Rock base
          if (tile !== TileType.CLIFF && up === TileType.CLIFF) {
            ctx.fillStyle = 'rgba(42, 31, 25, 0.34)';
            ctx.fillRect(px, py, TILE_SIZE, 2);
            ctx.fillStyle = 'rgba(42, 31, 25, 0.16)';
            ctx.fillRect(px, py + 2, TILE_SIZE, 2);
          }

          // 7. Elevation step highlight & cliff drop edge
          if (elev > 0) {
            ctx.fillStyle = `rgba(255, 250, 235, ${elev * 0.045})`;
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
            const southElev = ty < world.height - 1 ? world.elevation[(ty + 1) * world.width + tx] : 0;
            if (southElev < elev) {
              ctx.fillStyle = T('#5E4E43', TileType.CLIFF);
              ctx.fillRect(px, py + TILE_SIZE - 5, TILE_SIZE, 4);
              ctx.fillStyle = OUTLINE;
              ctx.fillRect(px, py + TILE_SIZE - 1, TILE_SIZE, 1);
            }
          }
        }
      }
    }
    return canvas;
  }

  private drawAmbientFish(
    ctx: CanvasRenderingContext2D,
    fish: AmbientFish[],
    season: SeasonType,
    elapsed: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number
  ): void {
    if (!fish.length) return;
    const isWinter = season === 'winter';
    ctx.save();
    ctx.globalAlpha = isWinter ? 0.28 : 0.56;
    for (const f of fish) {
      if (f.x < minX || f.x > maxX || f.y < minY || f.y > maxY) continue;
      const fx = Math.round(f.x);
      const fy = Math.round(f.y);
      const dirX = Math.cos(f.heading) >= 0 ? 1 : -1;
      const dirY = Math.abs(Math.sin(f.heading)) > 0.55 ? (Math.sin(f.heading) > 0 ? 1 : -1) : 0;
      const tailWag = Math.floor(elapsed * (isWinter ? 3 : 6) + f.phase) % 2 === 0 ? 0 : 1;

      const bodyColor = f.tint === 0 ? '#2A5666' : f.tint === 1 ? '#326374' : '#3C6A75';
      const glintColor = '#7FB6C6';

      ctx.fillStyle = bodyColor;
      if (f.size === 1) {
        // 4px minnow silhouette
        ctx.fillRect(fx - 1, fy, 3, 2);
        ctx.fillRect(fx - dirX * 2, fy + (tailWag ? 1 : 0), 1, 1);
        ctx.fillStyle = glintColor;
        ctx.fillRect(fx, fy, 1, 1);
      } else {
        // 6px pond carp/trout silhouette
        ctx.fillRect(fx - 2, fy - 1, 4, 2);
        ctx.fillRect(fx + dirX * 2, fy + dirY, 1, 1);
        ctx.fillRect(fx - dirX * 3, fy - 1 + tailWag, 1, 2);
        ctx.fillStyle = glintColor;
        ctx.fillRect(fx - 1, fy - 1, 2, 1);
      }
    }
    ctx.restore();
  }

  private drawMicroFloraTile(
    ctx: CanvasRenderingContext2D,
    tx: number,
    ty: number,
    items: MicroFloraItem[],
    season: SeasonType,
    weather: WeatherCondition,
    elapsed: number
  ): void {
    const baseX = tx * TILE_SIZE;
    const baseY = ty * TILE_SIZE;

    const windSpeed =
      weather === 'storm' ? 5.4 : weather === 'windy' ? 4.4 : weather === 'rain' ? 3.5 : weather === 'snow' ? 2.5 : 1.9;
    const windAmp =
      weather === 'storm'
        ? 2.2
        : weather === 'windy'
        ? 2.0
        : weather === 'rain'
        ? 1.5
        : season === 'summer'
        ? 0.9
        : 1.15;

    for (const item of items) {
      if (item.kind === 'wildflower' && season === 'winter') continue;

      const bx = baseX + item.offsetX;
      const by = baseY + item.offsetY;
      const gust = Math.sin(elapsed * windSpeed - bx * 0.045 - by * 0.02 + item.phase);
      const sway = Math.round(gust * windAmp);

      if (item.kind === 'pebble') {
        ctx.fillStyle = season === 'winter' ? '#A4AFB4' : item.colorIdx % 2 === 0 ? '#9D9387' : '#B5AA9C';
        ctx.fillRect(bx, by, 2, 1);
        if (item.variant % 2 === 0) {
          ctx.fillStyle = '#7E7469';
          ctx.fillRect(bx, by + 1, 2, 1);
        }
        continue;
      }

      const stemCol =
        season === 'autumn'
          ? '#8B7B3F'
          : season === 'winter'
          ? '#8EA39B'
          : season === 'summer'
          ? '#65844A'
          : '#5C7947';
      const tipCol =
        season === 'autumn'
          ? '#B89B50'
          : season === 'winter'
          ? '#C8D6CF'
          : season === 'summer'
          ? '#93B266'
          : '#86A569';

      if (item.kind === 'tuft') {
        ctx.fillStyle = stemCol;
        ctx.fillRect(bx, by, 1, 2);
        ctx.fillRect(bx + 2, by, 1, 2);
        ctx.fillStyle = tipCol;
        ctx.fillRect(bx + sway, by - 2, 1, 2);
        ctx.fillRect(bx + 2 + sway, by - 1, 1, 1);
      } else if (item.kind === 'clover') {
        ctx.fillStyle = stemCol;
        ctx.fillRect(bx, by, 3, 1);
        ctx.fillStyle = tipCol;
        ctx.fillRect(bx + Math.round(sway * 0.5), by - 1, 1, 1);
        ctx.fillRect(bx + 2 + Math.round(sway * 0.5), by - 1, 1, 1);
      } else if (item.kind === 'weed') {
        ctx.fillStyle = stemCol;
        ctx.fillRect(bx, by - 1, 1, 2);
        ctx.fillStyle = tipCol;
        ctx.fillRect(bx - 1 + sway, by - 3, 1, 2);
        ctx.fillRect(bx + 1 + sway, by - 3, 1, 2);
        ctx.fillRect(bx + sway, by - 4, 1, 2);
      } else if (item.kind === 'wildflower') {
        const flowerPalette =
          season === 'autumn'
            ? ['#E09F3E', '#D1603D', '#EFE2B8']
            : season === 'summer'
            ? ['#FFF8DF', '#F6C94E', '#F294A5']
            : ['#F4F1DE', '#E9C46A', '#E5989B'];
        ctx.fillStyle = stemCol;
        ctx.fillRect(bx, by - 1, 1, 2);
        ctx.fillStyle = flowerPalette[item.colorIdx % flowerPalette.length];
        ctx.fillRect(bx + sway, by - 3, 2, 2);
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D, viewW: number, viewH: number, state: RenderInputState): void {
    const { world, cameraX, cameraY, zoom, shakeX, shakeY, elapsed } = state;
    const season: SeasonType = world.season || 'spring';
    const isWet = world.weather === 'rain' || world.weather === 'storm';
    this.resetCache(world.id, season, isWet);

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = season === 'winter' ? '#1E2A2D' : '#1B2B24';
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.save();
    ctx.translate(Math.round(viewW / 2 + shakeX), Math.round(viewH / 2 + shakeY));
    ctx.scale(zoom, zoom);
    ctx.translate(Math.round(-cameraX), Math.round(-cameraY));

    const halfW = viewW / (2 * zoom) + TILE_SIZE * 2;
    const halfH = viewH / (2 * zoom) + TILE_SIZE * 2;
    const minTileX = Math.max(0, Math.floor((cameraX - halfW) / TILE_SIZE));
    const maxTileX = Math.min(world.width - 1, Math.ceil((cameraX + halfW) / TILE_SIZE));
    const minTileY = Math.max(0, Math.floor((cameraY - halfH) / TILE_SIZE));
    const maxTileY = Math.min(world.height - 1, Math.ceil((cameraY + halfH) / TILE_SIZE));

    const minChunkX = Math.floor(minTileX / CHUNK_TILES);
    const maxChunkX = Math.floor(maxTileX / CHUNK_TILES);
    const minChunkY = Math.floor(minTileY / CHUNK_TILES);
    const maxChunkY = Math.floor(maxTileY / CHUNK_TILES);

    // 1. Draw cached auto-tiled terrain chunks
    for (let cy = minChunkY; cy <= maxChunkY; cy++) {
      for (let cx = minChunkX; cx <= maxChunkX; cx++) {
        const chunkCanvas = this.getOrBuildChunk(world, cx, cy);
        ctx.drawImage(chunkCanvas, cx * CHUNK_TILES * TILE_SIZE, cy * CHUNK_TILES * TILE_SIZE);
      }
    }

    // 1b. Living Water Ecology: Ambient swimming fish silhouettes beneath surface
    if (state.fish && state.fish.length > 0) {
      this.drawAmbientFish(
        ctx,
        state.fish,
        season,
        elapsed,
        minTileX * TILE_SIZE,
        (maxTileX + 1) * TILE_SIZE,
        minTileY * TILE_SIZE,
        (maxTileY + 1) * TILE_SIZE
      );
    }

    // 2. Curved Water Ripple Animation, Rain Puddles & Summer Heat Shimmer
    const rippleFrameDur = season === 'winter' ? 0.78 : season === 'summer' ? 0.58 : 0.45;
    const baseWaterFrame = Math.floor(elapsed / rippleFrameDur) % 4;
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      for (let tx = minTileX; tx <= maxTileX; tx++) {
        const tile = world.tiles[ty * world.width + tx];
        if (isWaterTile(tile)) {
          const h = tileHash(tx, ty);
          if (h > 0.68) {
            const up = this.getTileAt(world, tx, ty - 1);
            const down = this.getTileAt(world, tx, ty + 1);
            const left = this.getTileAt(world, tx - 1, ty);
            const right = this.getTileAt(world, tx + 1, ty);
            if (!isWaterTile(up) || !isWaterTile(down) || !isWaterTile(left) || !isWaterTile(right)) {
              continue;
            }
            const frame = (baseWaterFrame + ((tx * 3 + ty * 5) & 3)) & 3;
            const rx = tx * TILE_SIZE + 8 + ((tx * 5) % 6);
            const ry = ty * TILE_SIZE + 12 + ((ty * 7) % 8);
            ctx.fillStyle =
              season === 'winter'
                ? 'rgba(214, 236, 245, 0.45)'
                : tile === TileType.WATER_DEEP
                ? 'rgba(136, 192, 206, 0.52)'
                : 'rgba(136, 192, 206, 0.78)';
            if (frame === 0) {
              ctx.fillRect(rx + 3, ry + 1, 4, 1);
              ctx.fillRect(rx + 2, ry + 2, 2, 1);
              ctx.fillRect(rx + 6, ry + 2, 2, 1);
            } else if (frame === 1) {
              ctx.fillRect(rx + 2, ry, 7, 1);
              ctx.fillRect(rx, ry + 1, 3, 1);
              ctx.fillRect(rx + 8, ry + 1, 3, 1);
              ctx.fillStyle = 'rgba(243, 239, 226, 0.35)';
              ctx.fillRect(rx + 4, ry, 3, 1);
            } else if (frame === 2) {
              ctx.fillRect(rx + 1, ry - 1, 9, 1);
              ctx.fillRect(rx - 1, ry, 2, 1);
              ctx.fillRect(rx + 10, ry, 2, 1);
              ctx.fillRect(rx + 3, ry + 3, 5, 1);
            } else {
              ctx.fillStyle = 'rgba(136, 192, 206, 0.42)';
              ctx.fillRect(rx, ry, 3, 1);
              ctx.fillRect(rx + 8, ry, 3, 1);
            }
          }
        } else if (
          isWet &&
          (tile === TileType.ROAD_ASPHALT || tile === TileType.PLAZA || tile === TileType.ROAD_COBBLE || tile === TileType.DIRT) &&
          tileHash(tx, ty) > 0.74
        ) {
          const px = tx * TILE_SIZE + 6 + ((tx * 3) % 6);
          const py = ty * TILE_SIZE + 8 + ((ty * 5) % 8);
          ctx.fillStyle = tile === TileType.DIRT ? 'rgba(116, 154, 168, 0.34)' : 'rgba(136, 192, 206, 0.28)';
          ctx.fillRect(px + 2, py, 8, 5);
          ctx.fillRect(px, py + 1, 12, 3);
          ctx.fillStyle = 'rgba(224, 244, 250, 0.36)';
          ctx.fillRect(px + 3, py + 1, 4, 1);
        } else if (
          season === 'summer' &&
          world.weather === 'clear' &&
          world.timeOfDay >= 10 &&
          world.timeOfDay <= 16 &&
          (tile === TileType.SAND || tile === TileType.DIRT || tile === TileType.PLAZA) &&
          tileHash(tx, ty) > 0.86
        ) {
          const sx = tx * TILE_SIZE + Math.round(10 + Math.sin(elapsed * 2.2 + tx) * 3);
          const sy = ty * TILE_SIZE + Math.round(14 + Math.cos(elapsed * 3.1 + ty) * 2);
          ctx.fillStyle = 'rgba(255, 244, 208, 0.16)';
          ctx.fillRect(sx, sy, 8, 1);
        }
      }
    }

    // 2b. Procedural Ground Micro-Flora with synchronized wind sway (strictly small plants, no trees)
    if (state.microFlora) {
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        for (let tx = minTileX; tx <= maxTileX; tx++) {
          const items = state.microFlora.get(ty * world.width + tx);
          if (items && items.length > 0) {
            this.drawMicroFloraTile(ctx, tx, ty, items, season, world.weather, elapsed);
          }
        }
      }
    }

    // 2c. Ground-level subtle boundary shadow before Y-sorted entities (crisp glowing dashed border draws over fog below)
    if (world.administrativeBoundary && world.administrativeBoundary.length >= 3) {
      ctx.save();
      ctx.beginPath();
      world.administrativeBoundary.forEach((pt, idx) => {
        const wx = pt.x * TILE_SIZE;
        const wy = pt.y * TILE_SIZE;
        if (idx === 0) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      });
      ctx.closePath();
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(15, 10, 8, 0.42)';
      ctx.setLineDash([12, 7]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    const sunShift = Math.cos((world.timeOfDay / 24) * Math.PI * 2) * 8;
    const isNight = world.timeOfDay < 6.5 || world.timeOfDay > 18.5;
    const isDusk = (world.timeOfDay >= 17 && world.timeOfDay <= 19.5) || (world.timeOfDay >= 5.5 && world.timeOfDay <= 7.5);

    // 3. Collect & Y-sort ground-flat props first (stepping stones & wildflowers), then vertical entities
    type DrawItem = { sortY: number; draw: () => void };
    const drawList: DrawItem[] = [];

    for (const p of world.props) {
      if (p.x < minTileX - 2 || p.x > maxTileX + 2 || p.y < minTileY - 2 || p.y > maxTileY + 3) {
        continue;
      }
      if (p.type === 'stepping_stone' || p.type === 'wildflower') {
        if (p.type === 'wildflower' && season === 'winter') continue;
        this.drawProp(ctx, p, sunShift, elapsed, world.weather, season);
      } else {
        drawList.push({
          sortY: (p.y + 0.88) * TILE_SIZE,
          draw: () => this.drawProp(ctx, p, sunShift, elapsed, world.weather, season),
        });
      }
    }

    for (const b of world.buildings) {
      if (b.x + b.w < minTileX - 3 || b.x > maxTileX + 3 || b.y + b.h < minTileY - 3 || b.y > maxTileY + 4) {
        continue;
      }
      drawList.push({
        sortY: (b.y + b.h) * TILE_SIZE,
        draw: () => this.drawBuilding(ctx, b, sunShift, isNight || isDusk, elapsed),
      });
    }

    if (state.npcs && state.npcs.length > 0) {
      const minPxX = (minTileX - 2) * TILE_SIZE;
      const maxPxX = (maxTileX + 2) * TILE_SIZE;
      const minPxY = (minTileY - 2) * TILE_SIZE;
      const maxPxY = (maxTileY + 2) * TILE_SIZE;
      for (const npc of state.npcs) {
        if (npc.x < minPxX || npc.x > maxPxX || npc.y < minPxY || npc.y > maxPxY) continue;
        drawList.push({
          sortY: npc.y + 8,
          draw: () => this.drawAmbientNpc(ctx, npc, elapsed, isNight || isDusk),
        });
      }
    }

    for (const u of state.units) {
      drawList.push({
        sortY: u.y + 8,
        draw: () => this.drawRtsUnit(ctx, u, elapsed),
      });
    }

    for (const e of state.enemies) {
      drawList.push({
        sortY: e.y + 8,
        draw: () => this.drawEnemy(ctx, e, elapsed),
      });
    }

    for (const rp of state.remotePlayers) {
      const prev = this.remoteMotion.get(rp.id);
      const now = performance.now();
      let moving = false;
      if (prev) {
        const moved = Math.hypot(rp.x - prev.x, rp.y - prev.y) > 0.35;
        const movingUntil = moved ? now + 180 : prev.movingUntil;
        moving = now < movingUntil;
        this.remoteMotion.set(rp.id, { x: rp.x, y: rp.y, movingUntil });
      } else {
        this.remoteMotion.set(rp.id, { x: rp.x, y: rp.y, movingUntil: 0 });
      }
      drawList.push({
        sortY: rp.y + 8,
        draw: () =>
          this.drawCharacter(ctx, rp.x, rp.y, rp.facing, rp.color, rp.swingTimer, 0, rp.name, false, moving, elapsed),
      });
    }

    const heroMoving = Math.hypot(state.hero.vx, state.hero.vy) > 4;
    drawList.push({
      sortY: state.hero.y + 8,
      draw: () =>
        this.drawCharacter(
          ctx,
          state.hero.x,
          state.hero.y,
          state.hero.facing,
          state.hero.color,
          state.hero.swingTimer,
          state.hero.hitFlash,
          state.hero.name,
          true,
          heroMoving,
          elapsed
        ),
    });

    drawList.sort((a, b) => a.sortY - b.sortY);
    for (const item of drawList) {
      item.draw();
    }

    // 3b. Readable Land-Use & District Map Cartography Labels
    if (state.showZoneLabels !== false && world.zoneLabels && world.zoneLabels.length > 0) {
      ctx.save();
      ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
      for (const zl of world.zoneLabels) {
        if (zl.x < minTileX - 4 || zl.x > maxTileX + 4 || zl.y < minTileY - 4 || zl.y > maxTileY + 4) continue;
        const zx = Math.round(zl.x * TILE_SIZE);
        const zy = Math.round(zl.y * TILE_SIZE);
        const accent = ZONE_BADGE_COLOR[zl.kind] || '#E2E8F0';
        const tw = ctx.measureText(zl.name).width;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.fillRect(zx - Math.round(tw / 2) - 8, zy - 7, tw + 16, 15);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1;
        ctx.strokeRect(zx - Math.round(tw / 2) - 7.5, zy - 6.5, tw + 15, 14);
        ctx.fillStyle = accent;
        ctx.fillRect(zx - Math.round(tw / 2) - 4, zy - 2, 4, 4);
        ctx.fillStyle = '#F8FAFC';
        ctx.fillText(zl.name, zx - Math.round(tw / 2) + 3, zy + 4);
      }
      ctx.restore();
    }

    // 4. Particles (world space, integer-snapped to pixel grid)
    for (const pt of state.particles) {
      if (!pt.active) continue;
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      if (pt.kind === 'rain') {
        ctx.fillRect(Math.round(pt.x), Math.round(pt.y), 1, 7);
      } else if (pt.kind === 'splash') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(pt.x - 3), Math.round(pt.y - 2), 6, 3);
      } else if (pt.kind === 'leaf') {
        const px = Math.round(pt.x);
        const py = Math.round(pt.y);
        ctx.fillRect(px, py, 3, 2);
        ctx.fillRect(px + 1, py - 1, 1, 1);
      } else if (pt.kind === 'breeze') {
        ctx.fillRect(Math.round(pt.x), Math.round(pt.y), Math.max(4, pt.size), 1);
      } else {
        ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
      }
    }
    ctx.globalAlpha = 1;

    // 5. Soft Drifting Mist Borders around outer cliffs & deep sea perimeter
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      for (let tx = minTileX; tx <= maxTileX; tx++) {
        const idx = ty * world.width + tx;
        const tile = world.tiles[idx];
        const elev = world.elevation[idx] ?? 0;
        const isEdgeBand = tx < 6 || ty < 6 || tx >= world.width - 6 || ty >= world.height - 6;
        const isMountainMist = tile === TileType.CLIFF && elev >= 2;
        if ((isMountainMist || (isEdgeBand && isWaterTile(tile))) && ((tx * 7 + ty * 13) & 7) === 0) {
          const driftX = Math.sin(elapsed * 0.55 + tx * 0.4 + ty * 0.25) * 18;
          const mx = Math.round(tx * TILE_SIZE + driftX);
          const my = Math.round(ty * TILE_SIZE + 8);
          ctx.fillStyle = 'rgba(241, 245, 249, 0.16)';
          ctx.beginPath();
          ctx.ellipse(mx + 16, my, 38, 13, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(226, 232, 240, 0.11)';
          ctx.beginPath();
          ctx.ellipse(mx - 6, my + 6, 26, 9, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 6. Build / Sandbox hover preview
    if (state.hoverTile || state.hoverWorld) {
      const tx = state.hoverTile ? state.hoverTile.tx : Math.floor((state.hoverWorld?.x ?? 0) / TILE_SIZE);
      const ty = state.hoverTile ? state.hoverTile.ty : Math.floor((state.hoverWorld?.y ?? 0) / TILE_SIZE);
      if (tx >= 0 && ty >= 0 && tx < world.width && ty < world.height) {
        if (state.pendingBuild) {
          ctx.fillStyle = state.pendingBuild.valid ? 'rgba(16, 185, 129, 0.28)' : 'rgba(239, 68, 68, 0.32)';
          ctx.strokeStyle = state.pendingBuild.valid ? '#10B981' : '#EF4444';
          ctx.lineWidth = 2;
          ctx.fillRect(tx * TILE_SIZE, ty * TILE_SIZE, state.pendingBuild.w * TILE_SIZE, state.pendingBuild.h * TILE_SIZE);
          ctx.strokeRect(tx * TILE_SIZE, ty * TILE_SIZE, state.pendingBuild.w * TILE_SIZE, state.pendingBuild.h * TILE_SIZE);
        } else if (state.playMode === 'sandbox' && state.sandboxBrush) {
          const br = state.sandboxBrush;
          const isBrushTool = br.category === 'terrain' || br.category === 'erase';
          if (isBrushTool && br.brushShape !== 'square') {
            const rawCx = state.hoverWorld ? state.hoverWorld.x : (tx + 0.5) * TILE_SIZE;
            const rawCy = state.hoverWorld ? state.hoverWorld.y : (ty + 0.5) * TILE_SIZE;
            const baseRadiusPx = getBrushTileRadius(br.brushSize) * TILE_SIZE;
            const sample =
              br.category === 'terrain' && br.organicFlow !== false
                ? computeOrganicBrushSample(world, rawCx, rawCy, baseRadiusPx)
                : { sx: rawCx, sy: rawCy, radiusPx: baseRadiusPx };
            ctx.fillStyle = br.category === 'erase' ? 'rgba(239, 68, 68, 0.16)' : 'rgba(245, 158, 11, 0.14)';
            ctx.strokeStyle = br.category === 'erase' ? '#EF4444' : '#F59E0B';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(sample.sx, sample.sy, sample.radiusPx, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = br.category === 'erase' ? '#FCA5A5' : '#FDE68A';
            ctx.beginPath();
            ctx.arc(sample.sx, sample.sy, 2.5, 0, Math.PI * 2);
            ctx.fill();
          } else {
            const bw =
              br.category === 'building' || (br.category === 'assets' && br.customAssetKind === 'building')
                ? br.buildingW
                : br.category === 'prop' || br.category === 'assets'
                ? 1
                : br.brushSize;
            const bh =
              br.category === 'building' || (br.category === 'assets' && br.customAssetKind === 'building')
                ? br.buildingH
                : br.category === 'prop' || br.category === 'assets'
                ? 1
                : br.brushSize;
            ctx.strokeStyle = br.category === 'erase' ? '#EF4444' : '#F59E0B';
            ctx.lineWidth = 2;
            ctx.strokeRect(tx * TILE_SIZE, ty * TILE_SIZE, bw * TILE_SIZE, bh * TILE_SIZE);
          }
        }
      }
    }

    // 6. RTS Drag-Select Box
    if (state.dragBox) {
      const rx = Math.min(state.dragBox.x1, state.dragBox.x2);
      const ry = Math.min(state.dragBox.y1, state.dragBox.y2);
      const rw = Math.abs(state.dragBox.x2 - state.dragBox.x1);
      const rh = Math.abs(state.dragBox.y2 - state.dragBox.y1);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.5;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
    }

    // 6b. Map Object Inspector Focus Reticle
    if (state.highlightedFeature) {
      const hf = state.highlightedFeature;
      const bw = Math.max(2, hf.w ?? 2) * TILE_SIZE;
      const bh = Math.max(2, hf.h ?? 2) * TILE_SIZE;
      const cx = (hf.x + 0.5) * TILE_SIZE;
      const cy = (hf.y + 0.5) * TILE_SIZE;
      const pulse = 1 + Math.sin(elapsed * 6.5) * 0.14;
      const rx = cx - (bw * pulse) * 0.5;
      const ry = cy - (bh * pulse) * 0.5;
      const rw = bw * pulse;
      const rh = bh * pulse;

      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(rx, ry, rw, rh);

      // Corner ticks
      const tick = 8;
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(rx - 3, ry + tick);
      ctx.lineTo(rx - 3, ry - 3);
      ctx.lineTo(rx + tick, ry - 3);
      ctx.moveTo(rx + rw - tick, ry - 3);
      ctx.lineTo(rx + rw + 3, ry - 3);
      ctx.lineTo(rx + rw + 3, ry + tick);
      ctx.moveTo(rx - 3, ry + rh - tick);
      ctx.lineTo(rx - 3, ry + rh + 3);
      ctx.lineTo(rx + tick, ry + rh + 3);
      ctx.moveTo(rx + rw - tick, ry + rh + 3);
      ctx.lineTo(rx + rw + 3, ry + rh + 3);
      ctx.lineTo(rx + rw + 3, ry + rh - tick);
      ctx.stroke();

      ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
      const tw = ctx.measureText(hf.name).width;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.fillRect(cx - tw / 2 - 10, ry - 26, tw + 20, 20);
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.25;
      ctx.strokeRect(cx - tw / 2 - 9.5, ry - 25.5, tw + 19, 19);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(hf.name, cx - tw / 2, ry - 12);
      ctx.restore();
    }

    // 7. HD-2D Point-Light Glows (night/dusk/fog/storm)
    const darkness = this.computeDarkness(world.timeOfDay, world.weather);
    if (darkness > 0.05) {
      ctx.fillStyle =
        world.weather === 'storm'
          ? `rgba(14, 22, 42, ${Math.min(0.65, darkness + 0.14)})`
          : isDusk
          ? `rgba(74, 38, 48, ${darkness * 0.72})`
          : `rgba(12, 18, 36, ${darkness})`;
      ctx.fillRect(
        minTileX * TILE_SIZE - 64,
        minTileY * TILE_SIZE - 64,
        (maxTileX - minTileX + 6) * TILE_SIZE,
        (maxTileY - minTileY + 6) * TILE_SIZE
      );

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      this.drawLightHalo(ctx, state.hero.x, state.hero.y, 92, 'rgba(251, 191, 36, 0.28)');

      for (const p of world.props) {
        if (p.x < minTileX - 4 || p.x > maxTileX + 4 || p.y < minTileY - 4 || p.y > maxTileY + 4) continue;
        if (p.type === 'streetlamp' || p.type === 'campfire' || p.type === 'crystal_node') {
          const lx = (p.x + 0.5) * TILE_SIZE;
          const ly = (p.y + 0.35) * TILE_SIZE;
          const flicker = p.type === 'campfire' ? Math.sin(elapsed * 9 + p.x) * 6 : 0;
          const color =
            p.type === 'crystal_node'
              ? 'rgba(56, 189, 248, 0.26)'
              : p.type === 'campfire'
              ? 'rgba(251, 146, 60, 0.36)'
              : 'rgba(253, 224, 71, 0.28)';
          this.drawLightHalo(ctx, lx, ly, (p.type === 'campfire' ? 102 : 84) + flicker, color);
        }
      }

      for (const b of world.buildings) {
        const cx = (b.x + b.w / 2) * TILE_SIZE;
        const cy = (b.y + b.h - 0.3) * TILE_SIZE;
        if (b.style === 'beacon' || b.style === 'outpost' || b.style === 'forge') {
          this.drawLightHalo(
            ctx,
            cx,
            cy,
            118,
            b.style === 'beacon' ? 'rgba(56, 189, 248, 0.34)' : 'rgba(245, 158, 11, 0.24)'
          );
        } else {
          this.drawLightHalo(ctx, cx, cy, 74, 'rgba(253, 224, 71, 0.16)');
        }
      }
      ctx.restore();
    }

    // 7b. Warm flickering Hero torchlight halo when exploring dark misty outskirts
    const heroFlicker = Math.sin(elapsed * 9.5) * 4 + Math.cos(elapsed * 14.3) * 2.5;
    if (world.administrativeBoundary && world.administrativeBoundary.length >= 3) {
      const heroTileX = state.hero.x / TILE_SIZE;
      const heroTileY = state.hero.y / TILE_SIZE;
      const nearOrOutside = !this.isPointInBoundary(heroTileX, heroTileY, world.administrativeBoundary);
      if (nearOrOutside || darkness > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        this.drawLightHalo(ctx, state.hero.x, state.hero.y, 128 + heroFlicker, 'rgba(251, 191, 36, 0.24)');
        ctx.restore();
      }

      // Drifting dark-slate mist wisps outside the administrative boundary
      for (let ty = minTileY; ty <= maxTileY; ty += 2) {
        for (let tx = minTileX; tx <= maxTileX; tx += 2) {
          if (((tx * 11 + ty * 17) & 7) !== 0) continue;
          if (this.isPointInBoundary(tx + 0.5, ty + 0.5, world.administrativeBoundary)) continue;
          const driftX = Math.sin(elapsed * 0.45 + tx * 0.35 + ty * 0.2) * 20;
          const mx = Math.round(tx * TILE_SIZE + driftX);
          const my = Math.round(ty * TILE_SIZE + 10);
          ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
          ctx.beginPath();
          ctx.ellipse(mx + 14, my, 42, 14, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();

    // 7c. Exterior Dark Fog Mask with Torchlight Cutouts & Glowing Dashed Administrative Border
    if (world.administrativeBoundary && world.administrativeBoundary.length >= 3) {
      const fogW = Math.max(1, Math.ceil(viewW));
      const fogH = Math.max(1, Math.ceil(viewH));
      if (!this.fogCanvas) {
        this.fogCanvas = document.createElement('canvas');
      }
      if (this.fogCanvas.width !== fogW || this.fogCanvas.height !== fogH) {
        this.fogCanvas.width = fogW;
        this.fogCanvas.height = fogH;
      }
      const fogCtx = this.fogCanvas.getContext('2d');
      if (fogCtx) {
        fogCtx.setTransform(1, 0, 0, 1, 0, 0);
        fogCtx.clearRect(0, 0, fogW, fogH);

        fogCtx.save();
        fogCtx.translate(Math.round(viewW / 2 + shakeX), Math.round(viewH / 2 + shakeY));
        fogCtx.scale(zoom, zoom);
        fogCtx.translate(Math.round(-cameraX), Math.round(-cameraY));

        // Fill exterior dark misty fog outside the irregular polygon
        fogCtx.beginPath();
        fogCtx.rect(-2048, -2048, world.width * TILE_SIZE + 4096, world.height * TILE_SIZE + 4096);
        for (let i = 0; i < world.administrativeBoundary.length; i++) {
          const bx = world.administrativeBoundary[i].x * TILE_SIZE;
          const by = world.administrativeBoundary[i].y * TILE_SIZE;
          if (i === 0) fogCtx.moveTo(bx, by);
          else fogCtx.lineTo(bx, by);
        }
        fogCtx.closePath();
        fogCtx.fillStyle = 'rgba(7, 11, 22, 0.88)';
        fogCtx.fill('evenodd');

        // Soft mist rim along outer boundary edge
        fogCtx.strokeStyle = 'rgba(10, 15, 28, 0.42)';
        fogCtx.lineWidth = 18;
        fogCtx.lineJoin = 'round';
        fogCtx.beginPath();
        world.administrativeBoundary.forEach((pt, idx) => {
          const bx = pt.x * TILE_SIZE;
          const by = pt.y * TILE_SIZE;
          if (idx === 0) fogCtx.moveTo(bx, by);
          else fogCtx.lineTo(bx, by);
        });
        fogCtx.closePath();
        fogCtx.stroke();

        // Punch smooth radial torchlight visibility cutouts
        fogCtx.globalCompositeOperation = 'destination-out';
        const punchTorch = (wx: number, wy: number, radius: number) => {
          const grad = fogCtx.createRadialGradient(wx, wy, radius * 0.18, wx, wy, radius);
          grad.addColorStop(0, 'rgba(0,0,0,1)');
          grad.addColorStop(0.55, 'rgba(0,0,0,0.85)');
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          fogCtx.fillStyle = grad;
          fogCtx.beginPath();
          fogCtx.arc(wx, wy, radius, 0, Math.PI * 2);
          fogCtx.fill();
        };

        punchTorch(state.hero.x, state.hero.y, 165 + heroFlicker);

        for (const u of state.units) {
          if (u.role === 'scout') {
            punchTorch(u.x, u.y, 88 + Math.sin(elapsed * 7 + u.x) * 3);
          }
        }
        if (state.npcs) {
          for (const npc of state.npcs) {
            if (npc.carryTorchInFog) {
              punchTorch(npc.x, npc.y, 78 + Math.sin(elapsed * 8 + npc.seed) * 3);
            }
          }
        }
        for (const p of world.props) {
          if (p.type === 'campfire') {
            punchTorch((p.x + 0.5) * TILE_SIZE, (p.y + 0.5) * TILE_SIZE, 112 + Math.sin(elapsed * 10 + p.x) * 4);
          } else if (p.type === 'streetlamp') {
            punchTorch((p.x + 0.5) * TILE_SIZE, (p.y + 0.5) * TILE_SIZE, 82);
          }
        }
        fogCtx.restore();

        ctx.drawImage(this.fogCanvas, 0, 0);
      }

      // Draw crisp glowing dashed administrative border on top of fog edge
      ctx.save();
      ctx.translate(Math.round(viewW / 2 + shakeX), Math.round(viewH / 2 + shakeY));
      ctx.scale(zoom, zoom);
      ctx.translate(Math.round(-cameraX), Math.round(-cameraY));
      ctx.beginPath();
      world.administrativeBoundary.forEach((pt, idx) => {
        const bx = pt.x * TILE_SIZE;
        const by = pt.y * TILE_SIZE;
        if (idx === 0) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
      });
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.setLineDash([12, 7]);
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(15, 10, 8, 0.72)';
      ctx.stroke();
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.45)';
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#FBBF24';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 8. Screen-Space Seasonal Atmosphere, Fog & Lightning Flash overlays
    if (season === 'summer' && !isNight && !isDusk) {
      ctx.fillStyle = 'rgba(253, 224, 130, 0.06)';
      ctx.fillRect(0, 0, viewW, viewH);
    } else if (season === 'autumn' && !isNight) {
      ctx.fillStyle = 'rgba(232, 168, 92, 0.06)';
      ctx.fillRect(0, 0, viewW, viewH);
    } else if (season === 'winter') {
      ctx.fillStyle = 'rgba(205, 228, 244, 0.08)';
      ctx.fillRect(0, 0, viewW, viewH);
    }

    if (world.weather === 'fog') {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.20)';
      ctx.fillRect(0, 0, viewW, viewH);
    } else if (world.weather === 'overcast') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
      ctx.fillRect(0, 0, viewW, viewH);
    }
    if (state.lightningFlash > 0) {
      ctx.fillStyle = `rgba(224, 242, 254, ${state.lightningFlash * 0.55})`;
      ctx.fillRect(0, 0, viewW, viewH);
    }
  }

  private isPointInBoundary(px: number, py: number, poly: Array<{ x: number; y: number }>): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x;
      const yi = poly[i].y;
      const xj = poly[j].x;
      const yj = poly[j].y;
      const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  private computeDarkness(timeOfDay: number, weather: WeatherCondition): number {
    let dark = 0;
    if (timeOfDay < 6) dark = 0.48;
    else if (timeOfDay < 8) dark = 0.48 * (1 - (timeOfDay - 6) / 2);
    else if (timeOfDay > 19.5) dark = 0.48;
    else if (timeOfDay > 17) dark = 0.48 * ((timeOfDay - 17) / 2.5);
    if (weather === 'storm') dark = Math.max(dark, 0.32);
    else if (weather === 'rain') dark = Math.max(dark, 0.15);
    return Math.min(0.58, dark);
  }

  private drawLightHalo(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  /**
   * Renders sliced Nusantara isometric buildings when loaded, with procedural fallback.
   */
  private drawBuilding(
    ctx: CanvasRenderingContext2D,
    b: WorldBuilding,
    sunShift: number,
    litWindows: boolean,
    elapsed: number
  ): void {
    const px = b.x * TILE_SIZE;
    const py = b.y * TILE_SIZE;
    const pw = b.w * TILE_SIZE;
    const ph = b.h * TILE_SIZE;

    const customSprite = b.customAssetId ? getCustomAssetCanvas(b.customAssetId) : null;
    const sheetBuilding = customSprite || this.sprites.getBuildingSprite(b.style, b.x * 31 + b.y * 17);
    if (sheetBuilding && sheetBuilding.width > 16) {
      // Soft warm ground footprint shadow
      ctx.fillStyle = 'rgba(42, 31, 25, 0.24)';
      ctx.beginPath();
      ctx.ellipse(Math.round(px + pw / 2 + sunShift * 0.28), py + ph - 2, Math.round(pw * 0.54), Math.round(ph * 0.28), 0, 0, Math.PI * 2);
      ctx.fill();

      const aspect = sheetBuilding.height / sheetBuilding.width;
      const targetW = customSprite ? Math.round(pw + 14) : Math.round(aspect > 1.12 ? pw + 18 : pw + 28);
      const targetH = Math.round(targetW * aspect);
      const drawX = Math.round(px + pw / 2 - targetW / 2);
      const drawY = Math.round(py + ph - targetH + 6);

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sheetBuilding, drawX, drawY, targetW, targetH);
      ctx.restore();

      // Subtle warm evening lantern / window glow
      if (litWindows) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        this.drawLightHalo(ctx, px + pw / 2, py + ph - Math.round(targetH * 0.28), Math.round(pw * 0.45), 'rgba(253, 224, 71, 0.16)');
        ctx.restore();
      }

      // Gentle puffing pixel chimney smoke for cozy houses & inns
      if (!customSprite && (b.style === 'house' || b.style === 'outpost' || b.style === 'warehouse' || b.style === 'commercial')) {
        const chX = Math.round(px + pw * 0.65);
        const chY = drawY + 6;
        const smokeOffset = (elapsed * 11 + b.x) % 14;
        ctx.fillStyle = 'rgba(255, 248, 240, 0.5)';
        ctx.fillRect(Math.round(chX + Math.sin(elapsed * 2 + b.x) * 2.5), Math.round(chY - smokeOffset), 4, 4);
      }

      this.drawBuildingNameplate(ctx, b, px + pw / 2, drawY - 12);
      return;
    }

    const wallH = Math.min(ph - 4, 18 + b.heightLevels * 7);
    const roofH = Math.max(20, Math.round(ph * 0.62));
    const wallTop = py + ph - wallH;
    const roofTop = wallTop - Math.round(roofH * 0.65);

    // 1. Directional ground cast shadow
    ctx.fillStyle = 'rgba(42, 31, 25, 0.24)';
    ctx.fillRect(px + Math.round(sunShift * 0.5) + 4, py + 7, pw, ph);

    // 2. Stone foundation plinth + front timber-framed plaster facade
    ctx.fillStyle = b.wallColor;
    ctx.fillRect(px, wallTop, pw, wallH);
    ctx.fillStyle = '#91877C';
    ctx.fillRect(px, py + ph - 5, pw, 5);
    ctx.fillStyle = shadeHex(b.wallColor, 0.84);
    ctx.fillRect(px, wallTop, pw, 3); // eave shadow

    // Oak half-timber vertical pillars & horizontal beam
    ctx.fillStyle = '#6D412A';
    ctx.fillRect(px + 2, wallTop, 3, wallH - 4);
    ctx.fillRect(px + pw - 5, wallTop, 3, wallH - 4);
    ctx.fillRect(px + 2, wallTop + Math.round(wallH * 0.45), pw - 4, 3);
    if (pw >= 80) {
      const midBeam = Math.round(px + pw / 2 - 1);
      ctx.fillRect(midBeam, wallTop, 3, Math.round(wallH * 0.45));
    }

    // Facade outline
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, wallTop + 0.5, pw - 1, wallH - 1);

    // 3. Arched studded oak door + stone doorstep
    const doorW = 12;
    const doorH = 16;
    const doorX = Math.round(px + pw / 2 - doorW / 2);
    const doorY = py + ph - doorH - 2;
    ctx.fillStyle = '#9C9084';
    ctx.fillRect(doorX - 2, py + ph - 2, doorW + 4, 4);
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(doorX - 1, doorY - 1, doorW + 2, doorH + 1);
    ctx.fillStyle = '#7D472A';
    ctx.fillRect(doorX, doorY, doorW, doorH);
    ctx.fillStyle = '#9A5A37';
    ctx.fillRect(doorX + 2, doorY + 2, doorW - 4, doorH - 3);
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(doorX + 5, doorY + 1, 1, doorH - 2);
    ctx.fillStyle = '#F5C451'; // brass door handle
    ctx.fillRect(doorX + doorW - 4, doorY + 8, 2, 2);

    // 4. Framed cottage windows with wooden shutters & flower boxes
    const winY = py + ph - 16;
    const winPositions: number[] = [];
    if (pw >= 64) {
      winPositions.push(px + 10, px + pw - 20);
    } else if (pw >= 48) {
      winPositions.push(px + 7);
    }
    for (const wx of winPositions) {
      if (Math.abs(wx - doorX) < 12) continue;
      // Window frame & glass
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(wx - 1, winY - 1, 12, 10);
      ctx.fillStyle = litWindows ? '#FDE047' : '#3C4E63';
      ctx.fillRect(wx, winY, 10, 8);
      ctx.fillStyle = '#6D412A';
      ctx.fillRect(wx + 4, winY, 2, 8);
      ctx.fillRect(wx, winY + 3, 10, 2);
      // Window flower box
      ctx.fillStyle = '#7C4B30';
      ctx.fillRect(wx - 1, winY + 9, 12, 3);
      ctx.fillStyle = '#5E9E52';
      ctx.fillRect(wx, winY + 7, 10, 2);
      ctx.fillStyle = '#F472B6';
      ctx.fillRect(wx + 1, winY + 7, 2, 2);
      ctx.fillStyle = '#FEF08A';
      ctx.fillRect(wx + 6, winY + 7, 2, 2);
    }

    // 5. Overhanging gabled/shingled roof
    const overhang = 4;
    const rx = px - overhang;
    const rw = pw + overhang * 2;
    const roofBottom = wallTop + 3;
    const baseRoof = b.roofColor;
    const darkRoof = shadeHex(baseRoof, 0.78);
    const lightRoof = shadeHex(baseRoof, 1.18);

    // Chimney & gentle puffing pixel smoke for warm cottages/forges
    if (b.style === 'house' || b.style === 'forge' || b.style === 'outpost' || b.style === 'commercial') {
      const chX = px + pw - 16;
      const chY = roofTop - 7;
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(chX - 1, chY - 1, 10, 14);
      ctx.fillStyle = '#8F5946';
      ctx.fillRect(chX, chY, 8, 12);
      ctx.fillStyle = '#B87B64';
      ctx.fillRect(chX - 1, chY, 10, 3);
      const smokeOffset = (elapsed * 12 + b.x) % 14;
      ctx.fillStyle = 'rgba(255, 248, 240, 0.55)';
      ctx.fillRect(Math.round(chX + 2 + Math.sin(elapsed * 2 + b.x) * 2), Math.round(chY - 4 - smokeOffset), 4, 4);
    }

    // Main sloped roof trapezoid body
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(rx - 1, roofTop - 1, rw + 2, roofBottom - roofTop + 2);
    ctx.fillStyle = baseRoof;
    ctx.fillRect(rx, roofTop, rw, roofBottom - roofTop);

    // Shingle horizontal courses & ridge highlight
    for (let sy = roofTop + 4; sy < roofBottom - 2; sy += 5) {
      ctx.fillStyle = darkRoof;
      ctx.fillRect(rx, sy, rw, 1);
      for (let sx = rx + (sy % 10 === 0 ? 4 : 0); sx < rx + rw - 3; sx += 8) {
        ctx.fillRect(sx, sy - 4, 1, 4);
      }
    }
    ctx.fillStyle = lightRoof;
    ctx.fillRect(rx + 2, roofTop + 1, rw - 4, 3);
    ctx.fillStyle = darkRoof;
    ctx.fillRect(rx, roofBottom - 3, rw, 3);

    // Center triangular attic gable above doorway (signature Little Witch cottage look!)
    const gableW = Math.min(pw - 6, 36);
    const gx = Math.round(px + pw / 2 - gableW / 2);
    const gablePeakY = roofTop - 8;
    const gableRows = 14;
    for (let r = 0; r < gableRows; r++) {
      const span = Math.max(4, Math.round(((r + 1) / gableRows) * gableW));
      const rowX = Math.round(px + pw / 2 - span / 2);
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(rowX - 2, gablePeakY + r, span + 4, 1);
      ctx.fillStyle = lightRoof;
      ctx.fillRect(rowX - 1, gablePeakY + r, span + 2, 1);
      if (r >= 4 && span > 8) {
        ctx.fillStyle = b.wallColor;
        ctx.fillRect(rowX + 2, gablePeakY + r, span - 4, 1);
      }
    }
    // Attic emblem / round dormer window
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(gx + Math.round(gableW / 2 - 4), gablePeakY + 7, 8, 6);
    ctx.fillStyle = litWindows ? '#FDE047' : '#D9B98B';
    ctx.fillRect(gx + Math.round(gableW / 2 - 3), gablePeakY + 8, 6, 4);

    // 6. Hanging shop signboard or RTS banner on left wall
    if (b.style === 'commercial' || b.style === 'civic' || b.style === 'outpost' || b.style === 'barracks') {
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(px - 8, wallTop + 6, 9, 2);
      ctx.fillRect(px - 9, wallTop + 8, 8, 8);
      ctx.fillStyle = b.style === 'commercial' ? '#E6B86A' : b.style === 'barracks' ? '#DC2626' : '#38BDF8';
      ctx.fillRect(px - 8, wallTop + 9, 6, 6);
    }

    // Special RTS beacon/watchtower crystal spire
    if (b.style === 'beacon' || b.style === 'watchtower' || b.style === 'outpost') {
      const pulse = 0.72 + 0.28 * Math.sin(elapsed * 4);
      ctx.fillStyle =
        b.style === 'beacon' ? `rgba(56, 189, 248, ${pulse})` : `rgba(251, 191, 36, ${pulse})`;
      ctx.fillRect(Math.round(px + pw / 2 - 3), gablePeakY - 4, 6, 6);
    }

    // 7. Compact storybook wood nameplate with category color badge above gable
    this.drawBuildingNameplate(ctx, b, px + pw / 2, gablePeakY - 14);
  }

  private drawBuildingNameplate(ctx: CanvasRenderingContext2D, b: WorldBuilding, centerX: number, topY: number): void {
    const cat = inferBuildingCategory(b);
    const badge = CATEGORY_BADGE[cat];
    const label = b.name || badge.tag;
    ctx.font = '600 9px "Plus Jakarta Sans", sans-serif';
    const tw = ctx.measureText(label).width;
    const tagW = 22;
    const totalW = Math.round(tw + tagW + 10);
    const lx = Math.round(centerX - totalW / 2);
    const ly = Math.round(topY);
    ctx.fillStyle = 'rgba(22, 18, 20, 0.86)';
    ctx.fillRect(lx, ly, totalW, 13);
    ctx.strokeStyle = badge.color;
    ctx.lineWidth = 1;
    ctx.strokeRect(lx + 0.5, ly + 0.5, totalW - 1, 12);
    ctx.fillStyle = badge.color;
    ctx.fillRect(lx + 1, ly + 1, tagW, 11);
    ctx.font = '700 7px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#0F172A';
    ctx.fillText(badge.tag, lx + 3, ly + 9);
    ctx.font = '600 9px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#FEF3C7';
    ctx.fillText(label, lx + tagW + 5, ly + 9);
  }

  private drawSpriteScaled(
    ctx: CanvasRenderingContext2D,
    sprite: HTMLCanvasElement,
    anchorX: number,
    anchorY: number,
    targetH: number,
    flipX = false,
    tilt = 0
  ): void {
    const targetW = Math.max(4, Math.round(targetH * (sprite.width / sprite.height)));
    const ax = Math.round(anchorX);
    const ay = Math.round(anchorY);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(ax, ay);
    if (tilt !== 0) ctx.rotate(tilt);
    if (flipX) ctx.scale(-1, 1);
    ctx.drawImage(sprite, Math.round(-targetW / 2), -targetH, targetW, targetH);
    ctx.restore();
  }

  private drawProp(
    ctx: CanvasRenderingContext2D,
    p: WorldProp,
    sunShift: number,
    elapsed: number,
    weather: WeatherCondition,
    season: SeasonType = 'spring'
  ): void {
    const cx = Math.round((p.x + 0.5) * TILE_SIZE);
    const cy = Math.round((p.y + 0.5) * TILE_SIZE);
    const seed = Math.abs(p.x * 37 + p.y * 19);

    if (p.type === 'custom_prop') {
      const customCanvas = getCustomAssetCanvas(p.customAssetId);
      ctx.fillStyle = 'rgba(42, 31, 25, 0.24)';
      ctx.beginPath();
      ctx.ellipse(cx + 1, cy + 8, 12, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      if (customCanvas) {
        this.drawSpriteScaled(ctx, customCanvas, cx, cy + 12, 40);
      } else {
        const fallback = this.atlas.getPropSprite('crate', 0);
        ctx.drawImage(fallback, cx - 13, cy - 12);
      }
      return;
    }

    if (p.type === 'tree_oak' || p.type === 'tree_pine' || p.type === 'tree_palm' || p.type === 'thorn_tree') {
      const windMult = weather === 'storm' ? 2.2 : weather === 'windy' ? 1.9 : weather === 'rain' ? 1.4 : 1.0;
      const swayTilt = Math.sin(elapsed * 1.6 * windMult + p.x * 0.65 + p.y * 0.3) * (0.018 * windMult);
      ctx.fillStyle = 'rgba(42, 31, 25, 0.24)';
      ctx.beginPath();
      ctx.ellipse(Math.round(cx + sunShift * 0.3 + 2), cy + 10, 16, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      const sheetTree = this.sprites.getTreeSprite(p.type, seed, weather === 'snow' || season === 'winter');
      if (sheetTree && sheetTree.width > 12) {
        const treeH = p.type === 'tree_pine' ? 74 : p.type === 'tree_palm' ? 72 : p.type === 'thorn_tree' ? 60 : 68;
        this.drawSpriteScaled(ctx, sheetTree, cx, cy + 12, treeH, seed % 2 === 1, swayTilt);
        return;
      }

      const fallbackType = p.type === 'thorn_tree' ? 'tree_oak' : p.type;
      const sprite = this.atlas.getTreeSprite(fallbackType);
      ctx.drawImage(
        sprite,
        Math.round(cx - sprite.width / 2 + Math.sin(elapsed * 1.8 + p.x) * 0.6),
        Math.round(cy - sprite.height + 11)
      );
      return;
    }

    if (p.type === 'market_stall') {
      ctx.fillStyle = 'rgba(42, 31, 25, 0.24)';
      ctx.beginPath();
      ctx.ellipse(cx + 2, cy + 10, 26, 9, 0, 0, Math.PI * 2);
      ctx.fill();

      const stall = this.sprites.getMarketStallSprite(seed);
      if (stall && stall.width > 16) {
        this.drawSpriteScaled(ctx, stall, cx, cy + 13, 56);
        return;
      }
      const crateFallback = this.atlas.getPropSprite('crate', 0);
      ctx.drawImage(crateFallback, cx - 13, cy - 12);
      return;
    }

    if (p.type === 'vendor_counter') {
      ctx.fillStyle = 'rgba(42, 31, 25, 0.24)';
      ctx.beginPath();
      ctx.ellipse(cx + 1, cy + 10, 20, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      const vendor = this.sprites.getVendorFrame(elapsed, p.x * 3 + p.y);
      if (vendor && vendor.width > 16) {
        this.drawSpriteScaled(ctx, vendor, cx, cy + 13, 48, p.x % 2 === 1);
        return;
      }
      const benchFallback = this.atlas.getPropSprite('bench', 0);
      ctx.drawImage(benchFallback, cx - 16, cy - 10);
      return;
    }

    if (p.type === 'campfire') {
      ctx.fillStyle = 'rgba(42, 31, 25, 0.26)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 6, 10, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = OUTLINE;
      ctx.fillRect(cx - 8, cy + 1, 16, 7);
      ctx.fillStyle = '#8C847B';
      ctx.fillRect(cx - 7, cy + 2, 14, 5);
      ctx.fillStyle = '#6B3E26';
      ctx.fillRect(cx - 5, cy - 1, 10, 4);

      const flame = Math.sin(elapsed * 13 + p.x) * 2;
      ctx.fillStyle = '#EA580C';
      ctx.fillRect(cx - 5, Math.round(cy - 8 - flame * 0.4), 10, 9);
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(cx - 3, Math.round(cy - 6 - flame * 0.7), 6, 6);
      ctx.fillStyle = '#FEF9C3';
      ctx.fillRect(cx - 1, Math.round(cy - 4 - flame * 0.6), 2, 3);
      return;
    }

    if (p.type === 'wildflower' || p.type === 'stepping_stone') {
      const variant = Math.abs(p.x * 7 + p.y * 13) % 3;
      const sprite = this.atlas.getPropSprite(p.type, variant);
      const sway = p.type === 'wildflower' ? Math.sin(elapsed * 2.2 + p.x) * 0.6 : 0;
      ctx.drawImage(sprite, Math.round(cx - sprite.width / 2 + sway), Math.round(cy - sprite.height / 2));
      return;
    }

    if (p.type === 'fountain') {
      ctx.fillStyle = 'rgba(42, 31, 25, 0.24)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 9, 18, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      const well = this.sprites.getWellSprite();
      if (well && well.width > 16) {
        this.drawSpriteScaled(ctx, well, cx, cy + 12, 48);
        return;
      }

      const sprite = this.atlas.getPropSprite('fountain', 0);
      ctx.drawImage(sprite, cx - 18, cy - 22);
      const ripple = Math.sin(elapsed * 5 + p.x);
      if (ripple > 0) {
        ctx.fillStyle = '#E0F2FE';
        ctx.fillRect(cx - 3, cy - 17, 2, 2);
        ctx.fillRect(cx + 2, cy - 16, 2, 2);
      }
      return;
    }

    if (p.type === 'streetlamp') {
      ctx.fillStyle = 'rgba(32, 20, 18, 0.25)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 8, 6, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      const sprite = this.atlas.getPropSprite('streetlamp', 0);
      ctx.drawImage(sprite, cx - 11, cy - 26);
      return;
    }

    if (p.type === 'bush') {
      ctx.fillStyle = 'rgba(32, 20, 18, 0.22)';
      ctx.beginPath();
      ctx.ellipse(cx + 1, cy + 7, 11, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      const sheetBush = this.sprites.getBushSprite(seed);
      if (sheetBush && sheetBush.width > 10) {
        const swayTilt = Math.sin(elapsed * 2.1 + p.x) * 0.025;
        this.drawSpriteScaled(ctx, sheetBush, cx, cy + 10, 26, seed % 2 === 1, swayTilt);
        return;
      }
    }

    if (
      p.type === 'bridge_deck' ||
      p.type === 'pond_basin' ||
      p.type === 'sports_field' ||
      p.type === 'pier_dock'
    ) {
      const sprite = this.atlas.getPropSprite(p.type, 0);
      ctx.drawImage(sprite, Math.round(cx - sprite.width / 2), Math.round(cy - sprite.height / 2));
      return;
    }

    if (p.type === 'monument' || p.type === 'rice_hut' || p.type === 'orchard_tree') {
      ctx.fillStyle = 'rgba(42, 31, 25, 0.25)';
      ctx.beginPath();
      ctx.ellipse(cx + 1, cy + 9, 13, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      const sprite = this.atlas.getPropSprite(p.type, 0);
      const sway = p.type === 'orchard_tree' ? Math.sin(elapsed * 1.7 + p.x) * 0.5 : 0;
      ctx.drawImage(sprite, Math.round(cx - sprite.width / 2 + sway), Math.round(cy - sprite.height + 12));
      return;
    }

    // fence, barrel, crate, bench, rock, iron_ore, crystal_node, or fallback bush
    ctx.fillStyle = 'rgba(42, 31, 25, 0.24)';
    ctx.beginPath();
    ctx.ellipse(cx + 1, cy + 7, 10, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    const sprite = this.atlas.getPropSprite(p.type, 0);
    const sway = p.type === 'bush' ? Math.sin(elapsed * 2.1 + p.x) * 0.6 : 0;
    ctx.drawImage(sprite, Math.round(cx - sprite.width / 2 + sway), Math.round(cy - sprite.height + 10));
  }

  private drawCharacter(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    facing: 'down' | 'up' | 'left' | 'right',
    color: string,
    swingTimer: number,
    hitFlash: number,
    label: string,
    isLocalHero: boolean,
    isMoving: boolean,
    elapsed: number
  ): void {
    const px = Math.round(x);
    const py = Math.round(y);
    const stepFrame: 0 | 1 | 2 = isMoving ? (Math.floor(elapsed * 8) % 2 === 0 ? 1 : 2) : 0;
    const idleBob = isMoving ? 0 : Math.round(Math.sin(elapsed * 3.2) * 0.8);

    // Warm ground shadow
    ctx.fillStyle = 'rgba(42, 31, 25, 0.28)';
    ctx.beginPath();
    ctx.ellipse(px, py + 7, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    const anim: CharacterAnimState =
      swingTimer > 0.1 ? 'attack' : swingTimer > 0 ? 'harvest' : isMoving ? 'walk' : 'idle';
    const sheetChar = this.sprites.getCharacterFrame(
      isLocalHero ? 'herbalist' : 'noble',
      anim,
      elapsed,
      isLocalHero ? 0 : label.length,
      hitFlash > 0
    );

    if (sheetChar && sheetChar.width > 12) {
      this.drawSpriteScaled(ctx, sheetChar, px, py + 9 + idleBob, 42, facing === 'left');
    } else {
      const cloak = isLocalHero ? '#2F6F5E' : color;
      const sprite = this.atlas.getHeroSprite(facing, stepFrame, cloak, hitFlash > 0);
      ctx.drawImage(sprite, px - 14, py - 24 + idleBob);
    }

    // Subtle enchanted swing arc with golden sparkles
    if (swingTimer > 0) {
      const angleBase =
        facing === 'right' ? 0 : facing === 'down' ? Math.PI / 2 : facing === 'left' ? Math.PI : -Math.PI / 2;
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.78)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px, py - 10, 21, angleBase - 0.85, angleBase + 0.85);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py - 10, 18, angleBase - 0.65, angleBase + 0.65);
      ctx.stroke();

      ctx.fillStyle = '#FFFBEB';
      ctx.fillRect(Math.round(px + Math.cos(angleBase) * 21), Math.round(py - 10 + Math.sin(angleBase) * 21), 3, 3);
    }

    if (!isLocalHero || label) {
      ctx.font = '600 9px "Plus Jakarta Sans", sans-serif';
      const w = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(34, 22, 20, 0.78)';
      ctx.fillRect(Math.round(px - w / 2 - 4), py - 44 + idleBob, w + 8, 11);
      ctx.fillStyle = isLocalHero ? '#FDE68A' : '#E2E8F0';
      ctx.fillText(label, Math.round(px - w / 2), py - 36 + idleBob);
    }
  }

  private drawRtsUnit(ctx: CanvasRenderingContext2D, u: RtsUnit, elapsed: number): void {
    const px = Math.round(u.x);
    const py = Math.round(u.y);
    const moving = Math.hypot(u.targetX - u.x, u.targetY - u.y) > 4;
    const stepFrame: 0 | 1 | 2 = moving ? (Math.floor(elapsed * 8 + u.x) % 2 === 0 ? 1 : 2) : 0;

    if (u.selected) {
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(px, py + 7, 11, 5, 0, 0, Math.PI * 2);
      ctx.stroke();

      if (u.order !== 'idle') {
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.48)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(u.targetX, u.targetY);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    ctx.fillStyle = 'rgba(42, 31, 25, 0.28)';
    ctx.beginPath();
    ctx.ellipse(px, py + 6, 8, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const anim: CharacterAnimState =
      u.order === 'harvest' && !moving
        ? 'attack'
        : u.order === 'attack' && !moving
        ? 'attack'
        : moving
        ? 'walk'
        : 'idle';
    const sheetUnit = this.sprites.getRtsUnitFrame(u.role, anim, elapsed, u.x * 0.1, u.hitFlash > 0);
    if (sheetUnit && sheetUnit.width > 12) {
      const flipLeft = u.targetX < u.x - 1;
      this.drawSpriteScaled(ctx, sheetUnit, px, py + 8, 39, flipLeft);
      return;
    }

    const sprite = this.atlas.getRtsUnitSprite(u.role, stepFrame, u.hitFlash > 0);
    ctx.drawImage(sprite, px - 12, py - 19);
  }

  private drawEnemy(ctx: CanvasRenderingContext2D, e: EnemyUnit, elapsed: number): void {
    const px = Math.round(e.x);
    const py = Math.round(e.y);

    if (e.windupTimer > 0) {
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py - 2, 17 + Math.sin(elapsed * 20) * 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(42, 31, 25, 0.28)';
    ctx.beginPath();
    ctx.ellipse(px, py + 6, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    const frame: 0 | 1 = Math.floor(elapsed * 4 + e.patrolOriginX) % 2 === 0 ? 0 : 1;
    const sprite = this.atlas.getEnemySprite(e.kind, frame, e.hitFlash > 0);
    ctx.drawImage(sprite, px - 13, py - 17);

    if (e.hp < e.maxHp) {
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(px - 10, py - 21, 20, 4);
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(px - 9, py - 20, Math.round(18 * (e.hp / e.maxHp)), 2);
    }
  }

  private drawAmbientNpc(ctx: CanvasRenderingContext2D, npc: AmbientNpc, elapsed: number, litLantern: boolean): void {
    const px = Math.round(npc.x);
    const py = Math.round(npc.y);
    const flipLeft = npc.facing === 'left';

    if (npc.role === 'cart') {
      // Wooden trading cart moving along city/village streets
      ctx.fillStyle = 'rgba(42, 31, 25, 0.28)';
      ctx.beginPath();
      ctx.ellipse(px, py + 7, 15, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      const bounce = npc.state === 'walk' ? Math.round(Math.abs(Math.sin(elapsed * 8 + npc.seed)) * 1.2) : 0;
      const bodyColor = npc.cartColor || '#B4693E';

      // Cart body
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(px - 12, py - 9 - bounce, 24, 12);
      ctx.fillStyle = bodyColor;
      ctx.fillRect(px - 11, py - 8 - bounce, 22, 10);
      ctx.fillStyle = '#D99B52';
      ctx.fillRect(px - 10, py - 11 - bounce, 14, 4);
      ctx.fillStyle = '#86A569';
      ctx.fillRect(px - 8, py - 12 - bounce, 6, 3);
      ctx.fillStyle = '#E6CE9C';
      ctx.fillRect(px + 2, py - 10 - bounce, 6, 3);

      // Spoked wheels
      const wheelSpin = Math.floor(elapsed * 7 + npc.seed) % 2;
      for (const wx of [px - 7, px + 7]) {
        ctx.fillStyle = OUTLINE;
        ctx.fillRect(wx - 3, py + 1, 6, 6);
        ctx.fillStyle = '#8B5E3C';
        ctx.fillRect(wx - 2, py + 2, 4, 4);
        ctx.fillStyle = '#DFC496';
        ctx.fillRect(wx - (wheelSpin ? 1 : 0), py + 3, 2, 2);
      }

      if (litLantern) {
        ctx.fillStyle = '#FDE047';
        ctx.fillRect(px + (flipLeft ? -12 : 10), py - 8 - bounce, 2, 3);
      }

      // Driver/merchant walking beside cart
      const driverX = px + (flipLeft ? -16 : 16);
      const driverSprite = this.sprites.getCharacterFrame(npc.spriteKind, npc.state === 'walk' ? 'walk' : 'idle', elapsed, npc.seed);
      if (driverSprite && driverSprite.width > 10) {
        this.drawSpriteScaled(ctx, driverSprite, driverX, py + 8, 34, flipLeft);
      } else {
        const fallback = this.atlas.getRtsUnitSprite('worker', npc.state === 'walk' ? 1 : 0, false);
        ctx.drawImage(fallback, driverX - 11, py - 18);
      }
      return;
    }

    // Custom uploaded 4-row character NPC
    if (npc.customAssetId) {
      const bob = npc.state === 'idle' ? Math.round(Math.sin(elapsed * 2.6 + npc.seed) * 0.7) : 0;
      ctx.fillStyle = 'rgba(42, 31, 25, 0.25)';
      ctx.beginPath();
      ctx.ellipse(px, py + 6, 8, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();

      const customFrame = getCustomCharacterFrame(npc.customAssetId, npc.state, elapsed, npc.seed);
      if (customFrame && customFrame.width > 8) {
        this.drawSpriteScaled(ctx, customFrame, px, py + 8 + bob, 36, flipLeft);
      } else {
        const fallback = this.atlas.getRtsUnitSprite(npc.role === 'guard' ? 'knight' : 'worker', 0, false);
        ctx.drawImage(fallback, px - 12, py - 19 + bob);
      }

      if (npc.state === 'attack') {
        const dirAngle = flipLeft ? Math.PI : 0;
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py - 10, 16, dirAngle - 0.7, dirAngle + 0.7);
        ctx.stroke();
      }

      if (npc.carryTorchInFog) {
        const tx = px + (flipLeft ? -9 : 9);
        const ty = py - 11 + bob;
        ctx.fillStyle = '#F97316';
        ctx.fillRect(tx - 1, ty - 1, 3, 3);
        ctx.fillStyle = '#FEF08A';
        ctx.fillRect(tx, ty - 2, 2, 2);
      }

      if (npc.customLabel) {
        ctx.font = '600 8px "Plus Jakarta Sans", sans-serif';
        const w = ctx.measureText(npc.customLabel).width;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.fillRect(Math.round(px - w / 2 - 3), py - 39 + bob, w + 6, 10);
        ctx.fillStyle = '#FDE68A';
        ctx.fillText(npc.customLabel, Math.round(px - w / 2), py - 31 + bob);
      }
      return;
    }

    // Living Villagers (farmer, merchant, citizen, worshipper, traveler)
    const bob = npc.state === 'idle' ? Math.round(Math.sin(elapsed * 2.6 + npc.seed) * 0.7) : 0;
    ctx.fillStyle = 'rgba(42, 31, 25, 0.25)';
    ctx.beginPath();
    ctx.ellipse(px, py + 6, 8, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const anim: CharacterAnimState =
      npc.state === 'work'
        ? 'harvest'
        : npc.state === 'attack'
        ? 'attack'
        : npc.state === 'walk'
        ? 'walk'
        : 'idle';
    const sprite = this.sprites.getCharacterFrame(npc.spriteKind, anim, elapsed, npc.seed);
    if (sprite && sprite.width > 10) {
      this.drawSpriteScaled(ctx, sprite, px, py + 8 + bob, 35, flipLeft);
    } else {
      const step: 0 | 1 | 2 = npc.state === 'walk' ? (Math.floor(elapsed * 7 + npc.seed) % 2 === 0 ? 1 : 2) : 0;
      const roleFallback = npc.role === 'farmer' ? 'worker' : npc.role === 'merchant' ? 'archer' : 'scout';
      const fallback = this.atlas.getRtsUnitSprite(roleFallback, step, false);
      ctx.drawImage(fallback, px - 12, py - 19 + bob);
    }

    // Subtle work/role accent pixel (straw hat brim for farmer, market satchel for merchant, lantern at night)
    if (npc.role === 'farmer') {
      ctx.fillStyle = '#E9C46A';
      ctx.fillRect(px - 6, py - 24 + bob, 12, 2);
    } else if (npc.role === 'merchant') {
      ctx.fillStyle = '#E07A5F';
      ctx.fillRect(px + (flipLeft ? 3 : -6), py - 9 + bob, 4, 4);
    } else if (npc.role === 'worshipper') {
      ctx.fillStyle = '#D8B4FE';
      ctx.fillRect(px - 2, py - 25 + bob, 4, 2);
    }
    if (litLantern && npc.state === 'walk') {
      ctx.fillStyle = '#FEF08A';
      ctx.fillRect(px + (flipLeft ? -7 : 6), py - 8, 2, 2);
    }
  }
}
