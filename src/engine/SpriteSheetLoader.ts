import { BuildingStyle, PropType, RtsUnitRole } from '../types/game';

export type CharacterAnimState = 'idle' | 'walk' | 'harvest' | 'attack';
export type HeroSpriteKind = 'herbalist' | 'mage' | 'noble' | 'worker';

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const SHEET_URLS = {
  buildings: '/assets/aistudio/Gemini_Generated_Image_mvg4pymvg4pymvg4_b33d085e.jpg',
  pinesPalms: '/assets/aistudio/Gemini_Generated_Image_r9u5tur9u5tur9u5_a2325717.jpg',
  oakGrid: '/assets/aistudio/Gemini_Generated_Image_rem1l3rem1l3rem1_cee27e71.jpg',
  mixedTrees: '/assets/aistudio/Gemini_Generated_Image_3kr7ya3kr7ya3kr7_47a1e357.jpg',
  herbalist: '/assets/aistudio/Gemini_Generated_Image_o2cw1ho2cw1ho2cw_ca1224e2.jpg',
  mage: '/assets/aistudio/Gemini_Generated_Image_lw7p64lw7p64lw7p_3c9a458f.jpg',
  worker: '/assets/aistudio/Gemini_Generated_Image_ya23vjya23vjya23_34045a22.jpg',
  noble: '/assets/aistudio/Gemini_Generated_Image_5ohlw5ohlw5ohlw5_b158c424.jpg',
  vendor: '/assets/aistudio/Gemini_Generated_Image_uq4989uq4989uq49_ba08082c.jpg',
} as const;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
}

function getImageDataFromImage(img: HTMLImageElement): ImageData {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height);
}

function sampleBgColor(data: Uint8ClampedArray, w: number, h: number): [number, number, number] {
  const samples: Array<[number, number]> = [
    [2, 2],
    [w - 3, 2],
    [2, h - 3],
    [w - 3, h - 3],
    [Math.floor(w * 0.5), 2],
    [2, Math.floor(h * 0.5)],
  ];
  let rs = 0;
  let gs = 0;
  let bs = 0;
  let count = 0;
  for (const [sx, sy] of samples) {
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
    const i = (sy * w + sx) * 4;
    rs += data[i];
    gs += data[i + 1];
    bs += data[i + 2];
    count++;
  }
  return count > 0 ? [Math.round(rs / count), Math.round(gs / count), Math.round(bs / count)] : [148, 150, 152];
}

function isNeutralBgOrShadow(
  r: number,
  g: number,
  b: number,
  bg: [number, number, number],
  stripDarkShadowOvals: boolean
): boolean {
  const maxc = Math.max(r, g, b);
  const minc = Math.min(r, g, b);
  const chroma = maxc - minc;
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const bgLuma = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2];

  const dist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
  if (dist <= 26 && chroma <= 18) return true;

  if (stripDarkShadowOvals) {
    // Ground shadow ovals on sheets are neutral flat grey (~92..172) outside dark #2D1B18 outlines
    if (chroma <= 18 && luma >= 90 && luma <= 176) return true;
  } else {
    // Buildings have warm grey stones & cobbles: stay tight around neutral canvas grey
    if (chroma <= 15 && Math.abs(luma - bgLuma) <= 30) return true;
  }
  return false;
}

/**
 * Slices a regularly gridded or row-aligned sprite sheet into rows of bounding boxes.
 */
function sliceRowsAndCols(
  imgData: ImageData,
  opts: {
    minRowHeight: number;
    minColWidth: number;
    colGapBridge: number;
    rowGapBridge?: number;
  }
): Box[][] {
  const { width: w, height: h, data } = imgData;
  const bg = sampleBgColor(data, w, h);
  const rowGapBridge = opts.rowGapBridge ?? 4;

  // 1. Row foreground counts
  const rowHasFg = new Uint8Array(h);
  for (let y = 0; y < h; y++) {
    let fg = 0;
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const dist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (dist > 22 || chroma > 18) {
        fg++;
      }
    }
    if (fg >= 6) rowHasFg[y] = 1;
  }

  // Bridge tiny vertical gaps inside rows
  const rowBands: Array<[number, number]> = [];
  let inBand = false;
  let bandStart = 0;
  let gap = 0;
  for (let y = 0; y < h; y++) {
    if (rowHasFg[y]) {
      if (!inBand) {
        inBand = true;
        bandStart = y;
      }
      gap = 0;
    } else if (inBand) {
      gap++;
      if (gap > rowGapBridge) {
        const bandEnd = y - gap;
        if (bandEnd - bandStart + 1 >= opts.minRowHeight) {
          rowBands.push([bandStart, bandEnd]);
        }
        inBand = false;
      }
    }
  }
  if (inBand) {
    const bandEnd = h - 1;
    if (bandEnd - bandStart + 1 >= opts.minRowHeight) {
      rowBands.push([bandStart, bandEnd]);
    }
  }

  // 2. Column bands within each row
  const rows: Box[][] = [];
  for (const [y0, y1] of rowBands) {
    const colHasFg = new Uint8Array(w);
    for (let x = 0; x < w; x++) {
      let fg = 0;
      for (let y = y0; y <= y1; y += 2) {
        const i = (y * w + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const dist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        if (dist > 22 || chroma > 18) {
          fg++;
        }
      }
      if (fg >= 2) colHasFg[x] = 1;
    }

    const rowBoxes: Box[] = [];
    let cIn = false;
    let cStart = 0;
    let cGap = 0;
    for (let x = 0; x < w; x++) {
      if (colHasFg[x]) {
        if (!cIn) {
          cIn = true;
          cStart = x;
        }
        cGap = 0;
      } else if (cIn) {
        cGap++;
        if (cGap > opts.colGapBridge) {
          const cEnd = x - cGap;
          if (cEnd - cStart + 1 >= opts.minColWidth) {
            rowBoxes.push({ x0: cStart, y0, x1: cEnd, y1 });
          }
          cIn = false;
        }
      }
    }
    if (cIn) {
      const cEnd = w - 1;
      if (cEnd - cStart + 1 >= opts.minColWidth) {
        rowBoxes.push({ x0: cStart, y0, x1: cEnd, y1 });
      }
    }
    if (rowBoxes.length > 0) rows.push(rowBoxes);
  }

  return rows;
}

/**
 * Extracts staggered 2D sprites via downsampled 2x2 connected-components clustering.
 */
function sliceConnectedComponents(imgData: ImageData, minAreaPx: number): Box[] {
  const { width: w, height: h, data } = imgData;
  const bg = sampleBgColor(data, w, h);
  const sw = Math.ceil(w / 2);
  const sh = Math.ceil(h / 2);
  const fg = new Uint8Array(sw * sh);

  for (let sy = 0; sy < sh; sy++) {
    const y = Math.min(h - 1, sy * 2);
    for (let sx = 0; sx < sw; sx++) {
      const x = Math.min(w - 1, sx * 2);
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (!isNeutralBgOrShadow(r, g, b, bg, true)) {
        fg[sy * sw + sx] = 1;
      }
    }
  }

  // Dilate 1 cell (2px) so tiny detached leaf clusters join parent canopy
  const dil = new Uint8Array(sw * sh);
  for (let sy = 0; sy < sh; sy++) {
    for (let sx = 0; sx < sw; sx++) {
      if (!fg[sy * sw + sx]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = sx + dx;
          const ny = sy + dy;
          if (nx >= 0 && ny >= 0 && nx < sw && ny < sh) {
            dil[ny * sw + nx] = 1;
          }
        }
      }
    }
  }

  const visited = new Uint8Array(sw * sh);
  const queue = new Int32Array(sw * sh);
  const boxes: Array<Box & { area: number }> = [];

  for (let sy = 0; sy < sh; sy++) {
    for (let sx = 0; sx < sw; sx++) {
      const start = sy * sw + sx;
      if (!dil[start] || visited[start]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = sx;
      let maxX = sx;
      let minY = sy;
      let maxY = sy;
      let area = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % sw;
        const cy = (cur / sw) | 0;
        area++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < sw ? cur + 1 : -1,
          cy > 0 ? cur - sw : -1,
          cy + 1 < sh ? cur + sw : -1,
        ];
        for (const n of neighbors) {
          if (n >= 0 && dil[n] && !visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      if (area * 4 >= minAreaPx) {
        boxes.push({
          x0: Math.max(0, minX * 2),
          y0: Math.max(0, minY * 2),
          x1: Math.min(w - 1, maxX * 2 + 1),
          y1: Math.min(h - 1, maxY * 2 + 1),
          area: area * 4,
        });
      }
    }
  }

  // Sort roughly top-to-bottom, then left-to-right
  boxes.sort((a, b) => {
    const rowDiff = Math.floor(a.y0 / 120) - Math.floor(b.y0 / 120);
    return rowDiff !== 0 ? rowDiff : a.x0 - b.x0;
  });
  return boxes;
}

/**
 * Extracts a single sprite cell with BFS flood-fill from perimeter (preserving interior stones/greys)
 * and strips neutral background + flat ground shadow ovals + 1px anti-halo edge fringe.
 */
function extractCleanSprite(
  imgData: ImageData,
  box: Box,
  stripDarkShadowOvals: boolean
): HTMLCanvasElement {
  const pad = 2;
  const sx0 = Math.max(0, box.x0 - pad);
  const sy0 = Math.max(0, box.y0 - pad);
  const sx1 = Math.min(imgData.width - 1, box.x1 + pad);
  const sy1 = Math.min(imgData.height - 1, box.y1 + pad);
  const w = sx1 - sx0 + 1;
  const h = sy1 - sy0 + 1;

  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const srcStart = ((sy0 + y) * imgData.width + sx0) * 4;
    const dstStart = y * w * 4;
    out.set(imgData.data.subarray(srcStart, srcStart + w * 4), dstStart);
  }

  const bg = sampleBgColor(out, w, h);
  const cleared = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const tryPush = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const idx = y * w + x;
    if (cleared[idx]) return;
    const p = idx * 4;
    if (isNeutralBgOrShadow(out[p], out[p + 1], out[p + 2], bg, stripDarkShadowOvals)) {
      cleared[idx] = 1;
      out[p + 3] = 0;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    tryPush(x, 0);
    tryPush(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    tryPush(0, y);
    tryPush(w - 1, y);
  }

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % w;
    const cy = (cur / w) | 0;
    tryPush(cx - 1, cy);
    tryPush(cx + 1, cy);
    tryPush(cx, cy - 1);
    tryPush(cx, cy + 1);
  }

  // 1px JPEG anti-halo cleanup along transparent silhouette borders
  const bgLuma = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (cleared[idx]) continue;
      const touchesCleared =
        cleared[idx - 1] || cleared[idx + 1] || cleared[idx - w] || cleared[idx + w];
      if (!touchesCleared) continue;
      const p = idx * 4;
      const r = out[p];
      const g = out[p + 1];
      const b = out[p + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (chroma <= 20 && Math.abs(luma - bgLuma) <= 38) {
        out[p + 3] = 0;
      }
    }
  }

  // Tightly crop opaque pixels
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (out[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    const empty = document.createElement('canvas');
    empty.width = 1;
    empty.height = 1;
    return empty;
  }

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = w;
  fullCanvas.height = h;
  fullCanvas.getContext('2d')!.putImageData(new ImageData(out, w, h), 0, 0);

  const cropped = document.createElement('canvas');
  cropped.width = cw;
  cropped.height = ch;
  cropped.getContext('2d')!.drawImage(fullCanvas, minX, minY, cw, ch, 0, 0, cw, ch);
  return cropped;
}

export class SpriteSheetLoader {
  private ready = false;
  private loading = false;

  // Buildings & Plaza Structures
  private buildingsByKey = new Map<string, HTMLCanvasElement>();
  private publicWell: HTMLCanvasElement | null = null;
  private marketStall: HTMLCanvasElement | null = null;

  // Trees & Flora
  private pineTrees: HTMLCanvasElement[] = [];
  private palmTrees: HTMLCanvasElement[] = [];
  private oakTrees: HTMLCanvasElement[] = [];
  private fruitTrees: HTMLCanvasElement[] = [];
  private saplingTrees: HTMLCanvasElement[] = [];
  private thornTrees: HTMLCanvasElement[] = [];
  private bareTrees: HTMLCanvasElement[] = [];
  private bushes: HTMLCanvasElement[] = [];

  // Animated Characters [idle, walk, harvest, attack]
  private characterAnims = new Map<HeroSpriteKind, HTMLCanvasElement[][]>();
  private vendorFrames: HTMLCanvasElement[] = [];
  private hitFlashCache = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

  constructor(private onLoaded?: () => void) {
    this.startLoading();
  }

  public isReady(): boolean {
    return this.ready;
  }

  public startLoading(): void {
    if (this.loading || this.ready) return;
    this.loading = true;
    void this.loadAll();
  }

  private async loadAll(): Promise<void> {
    try {
      const [
        bldImg,
        pinePalmImg,
        oakGridImg,
        mixedTreesImg,
        herbalistImg,
        mageImg,
        workerImg,
        nobleImg,
        vendorImg,
      ] = await Promise.all([
        loadImage(SHEET_URLS.buildings),
        loadImage(SHEET_URLS.pinesPalms),
        loadImage(SHEET_URLS.oakGrid),
        loadImage(SHEET_URLS.mixedTrees),
        loadImage(SHEET_URLS.herbalist),
        loadImage(SHEET_URLS.mage),
        loadImage(SHEET_URLS.worker),
        loadImage(SHEET_URLS.noble),
        loadImage(SHEET_URLS.vendor),
      ]);

      // 1. Buildings (skip text label bands by requiring minRowHeight >= 65)
      const bldData = getImageDataFromImage(bldImg);
      const bldRows = sliceRowsAndCols(bldData, {
        minRowHeight: 65,
        minColWidth: 50,
        colGapBridge: 24,
        rowGapBridge: 6,
      });
      const bldKeys = [
        ['cottage', 'stone_house', 'townhouse'],
        ['workshop', 'apothecary', 'tavern'],
        ['market_stall', 'well', 'shed'],
      ];
      bldRows.forEach((row, rIdx) => {
        row.forEach((box, cIdx) => {
          const key = bldKeys[rIdx]?.[cIdx];
          if (!key) return;
          const sprite = extractCleanSprite(bldData, box, false);
          if (key === 'well') this.publicWell = sprite;
          else if (key === 'market_stall') this.marketStall = sprite;
          else this.buildingsByKey.set(key, sprite);
        });
      });

      // 2. Pines & Palms
      const ppData = getImageDataFromImage(pinePalmImg);
      const ppRows = sliceRowsAndCols(ppData, {
        minRowHeight: 90,
        minColWidth: 45,
        colGapBridge: 14,
      });
      if (ppRows[0]) {
        this.pineTrees = ppRows[0].map((b) => extractCleanSprite(ppData, b, true));
      }
      if (ppRows[1]) {
        this.palmTrees = ppRows[1].map((b) => extractCleanSprite(ppData, b, true));
      }

      // 3. Oak, Fruit, Bush, Sapling grid
      const oakData = getImageDataFromImage(oakGridImg);
      const oakRows = sliceRowsAndCols(oakData, {
        minRowHeight: 50,
        minColWidth: 40,
        colGapBridge: 12,
      });
      if (oakRows[0]) this.oakTrees.push(...oakRows[0].slice(0, 3).map((b) => extractCleanSprite(oakData, b, true)));
      if (oakRows[1]) this.fruitTrees.push(...oakRows[1].slice(0, 3).map((b) => extractCleanSprite(oakData, b, true)));
      if (oakRows[2]) this.bushes.push(...oakRows[2].slice(0, 4).map((b) => extractCleanSprite(oakData, b, true)));
      if (oakRows[3]) this.saplingTrees.push(...oakRows[3].slice(0, 3).map((b) => extractCleanSprite(oakData, b, true)));

      // 4. Mixed Trees (extract gnarled thorn-vine & bare trees via 2D components)
      const mixData = getImageDataFromImage(mixedTreesImg);
      const mixBoxes = sliceConnectedComponents(mixData, 2400);
      for (const box of mixBoxes) {
        const sprite = extractCleanSprite(mixData, box, true);
        const cx = (box.x0 + box.x1) / 2 / mixData.width;
        const cy = (box.y0 + box.y1) / 2 / mixData.height;
        if (cx > 0.45 && cx < 0.72 && cy > 0.35) {
          this.thornTrees.push(sprite);
        } else if (cx > 0.73 && cy > 0.56) {
          this.bareTrees.push(sprite);
        } else if (cy < 0.36 && cx > 0.6) {
          this.oakTrees.push(sprite);
        } else if (cx > 0.62 && cy > 0.4 && cy < 0.68 && sprite.height < 150) {
          this.bushes.push(sprite);
        }
      }

      // 5. Animated Characters (4 rows each)
      const parseChar = (img: HTMLImageElement, kind: HeroSpriteKind) => {
        const d = getImageDataFromImage(img);
        const rows = sliceRowsAndCols(d, {
          minRowHeight: 80,
          minColWidth: 38,
          colGapBridge: 12,
        });
        const animRows = rows.map((row) => row.map((b) => extractCleanSprite(d, b, true)));
        this.characterAnims.set(kind, animRows);
      };

      parseChar(herbalistImg, 'herbalist');
      parseChar(mageImg, 'mage');
      parseChar(workerImg, 'worker');
      parseChar(nobleImg, 'noble');

      // 6. Vendor Behind Herb Counter
      const vData = getImageDataFromImage(vendorImg);
      const vRows = sliceRowsAndCols(vData, {
        minRowHeight: 90,
        minColWidth: 70,
        colGapBridge: 14,
      });
      this.vendorFrames = vRows.flat().map((b) => extractCleanSprite(vData, b, true));

      this.ready = true;
      this.onLoaded?.();
    } catch {
      // Non-fatal: fallback procedural PixelSpriteAtlas remains active
      this.loading = false;
    }
  }

  public getBuildingSprite(style: BuildingStyle, variantSeed = 0): HTMLCanvasElement | null {
    if (!this.ready) return null;
    switch (style) {
      case 'house':
        return this.buildingsByKey.get(variantSeed % 3 === 0 ? 'stone_house' : 'cottage') || null;
      case 'apartment':
        return this.buildingsByKey.get(variantSeed % 2 === 0 ? 'stone_house' : 'townhouse') || null;
      case 'tower':
      case 'civic':
        return this.buildingsByKey.get('townhouse') || null;
      case 'commercial':
        return (
          this.buildingsByKey.get(variantSeed % 3 === 0 ? 'apothecary' : variantSeed % 3 === 1 ? 'tavern' : 'townhouse') ||
          null
        );
      case 'outpost':
      case 'barracks':
        return this.buildingsByKey.get('tavern') || null;
      case 'forge':
      case 'quarry':
      case 'warehouse':
        return this.buildingsByKey.get(variantSeed % 2 === 0 ? 'workshop' : 'shed') || null;
      case 'lumber_mill':
        return this.buildingsByKey.get(variantSeed % 2 === 0 ? 'shed' : 'workshop') || null;
      case 'beacon':
      case 'watchtower':
        return this.buildingsByKey.get('apothecary') || null;
      default:
        return this.buildingsByKey.get('cottage') || null;
    }
  }

  public getWellSprite(): HTMLCanvasElement | null {
    return this.ready ? this.publicWell : null;
  }

  public getMarketStallSprite(): HTMLCanvasElement | null {
    return this.ready ? this.marketStall : null;
  }

  public getVendorFrame(elapsed: number, seed = 0): HTMLCanvasElement | null {
    if (!this.ready || this.vendorFrames.length === 0) return null;
    const idx = Math.floor(elapsed * 3.8 + seed) % this.vendorFrames.length;
    return this.vendorFrames[idx] || null;
  }

  public getTreeSprite(
    type: Extract<PropType, 'tree_oak' | 'tree_pine' | 'tree_palm' | 'thorn_tree'>,
    variantSeed: number,
    isSnowOrWinter = false
  ): HTMLCanvasElement | null {
    if (!this.ready) return null;
    const v = Math.abs(variantSeed);
    if (type === 'tree_pine') {
      return this.pineTrees.length ? this.pineTrees[v % this.pineTrees.length] : null;
    }
    if (type === 'tree_palm') {
      return this.palmTrees.length ? this.palmTrees[v % this.palmTrees.length] : null;
    }
    if (type === 'thorn_tree') {
      const pool = isSnowOrWinter && this.bareTrees.length ? this.bareTrees : this.thornTrees;
      return pool.length ? pool[v % pool.length] : this.oakTrees[0] || null;
    }
    if (isSnowOrWinter && this.bareTrees.length && v % 3 === 0) {
      return this.bareTrees[v % this.bareTrees.length];
    }
    const pool = [...this.oakTrees, ...this.fruitTrees, ...this.saplingTrees];
    return pool.length ? pool[v % pool.length] : null;
  }

  public getBushSprite(variantSeed: number): HTMLCanvasElement | null {
    if (!this.ready || this.bushes.length === 0) return null;
    return this.bushes[Math.abs(variantSeed) % this.bushes.length];
  }

  public getCharacterFrame(
    kind: HeroSpriteKind,
    anim: CharacterAnimState,
    elapsed: number,
    seed = 0,
    hitFlash = false
  ): HTMLCanvasElement | null {
    if (!this.ready) return null;
    const rows = this.characterAnims.get(kind);
    if (!rows || rows.length === 0) return null;

    const rowIdx =
      anim === 'idle' ? 0 : anim === 'walk' ? 1 : anim === 'harvest' ? 2 : Math.min(3, rows.length - 1);
    const frames = rows[Math.min(rowIdx, rows.length - 1)] || rows[0];
    if (!frames || frames.length === 0) return null;

    const fps = anim === 'attack' ? 11 : anim === 'walk' ? 9 : anim === 'harvest' ? 7 : 4;
    const fIdx = Math.floor(elapsed * fps + seed) % frames.length;
    const frame = frames[fIdx];
    if (!hitFlash) return frame;
    return this.getHitFlashSprite(frame);
  }

  public getRtsUnitFrame(
    role: RtsUnitRole,
    anim: CharacterAnimState,
    elapsed: number,
    seed = 0,
    hitFlash = false
  ): HTMLCanvasElement | null {
    const kind: HeroSpriteKind =
      role === 'worker'
        ? 'worker'
        : role === 'scout'
        ? 'noble'
        : role === 'knight'
        ? 'mage'
        : 'herbalist';
    return this.getCharacterFrame(kind, anim, elapsed, seed, hitFlash);
  }

  private getHitFlashSprite(src: HTMLCanvasElement): HTMLCanvasElement {
    const existing = this.hitFlashCache.get(src);
    if (existing) return existing;
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(src, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = 'rgba(255, 245, 245, 0.72)';
    ctx.fillRect(0, 0, c.width, c.height);
    this.hitFlashCache.set(src, c);
    return c;
  }
}
