import { extractCharacterSheet4Rows } from '../engine/SpriteSheetLoader';
import {
  BuildingCategory,
  CharacterActionState,
  CharacterBehaviorRule,
  CustomAssetItem,
  CustomCharacterRole,
} from '../types/game';

const DB_NAME = 'terrapixel_custom_assets_db';
const STORE_NAME = 'assets';
const DB_VERSION = 1;

let assetsCache: CustomAssetItem[] = [];
const spriteCanvasCache = new Map<string, HTMLCanvasElement>();
const customCharacterFramesCache = new Map<string, HTMLCanvasElement[][]>();
const listeners = new Set<(items: CustomAssetItem[]) => void>();
let initialized = false;

function notify(): void {
  const snapshot = [...assetsCache];
  for (const cb of listeners) cb(snapshot);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open custom assets DB'));
  });
}

function sliceCanvasTo4Rows(canvas: HTMLCanvasElement, removeBg: boolean): HTMLCanvasElement[][] {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [[canvas], [canvas], [canvas], [canvas]];
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return extractCharacterSheet4Rows(imgData, removeBg);
}

function cacheCanvasFromDataUrl(item: CustomAssetItem): void {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width || 32;
    c.height = img.naturalHeight || img.height || 32;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0);
      spriteCanvasCache.set(item.id, c);
      if (item.kind === 'character') {
        customCharacterFramesCache.set(item.id, sliceCanvasTo4Rows(c, item.removeBg));
      }
      notify();
    }
  };
  img.src = item.dataUrl;
}

export async function loadCustomAssets(): Promise<CustomAssetItem[]> {
  if (initialized) return [...assetsCache];
  initialized = true;
  try {
    const db = await openDb();
    const rows = await new Promise<CustomAssetItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as CustomAssetItem[]) || []);
      req.onerror = () => reject(req.error);
    });
    rows.sort((a, b) => b.createdAt - a.createdAt);
    assetsCache = rows;
    for (const item of rows) {
      cacheCanvasFromDataUrl(item);
    }
    notify();
    return [...assetsCache];
  } catch {
    return [...assetsCache];
  }
}

export function listCustomAssets(): CustomAssetItem[] {
  return [...assetsCache];
}

export function getCustomAssetById(id?: string): CustomAssetItem | undefined {
  if (!id) return undefined;
  return assetsCache.find((a) => a.id === id);
}

export function getCustomAssetCanvas(id?: string): HTMLCanvasElement | null {
  if (!id) return null;
  return spriteCanvasCache.get(id) || null;
}

export function getCustomCharacterRows(id?: string): HTMLCanvasElement[][] | null {
  if (!id) return null;
  return customCharacterFramesCache.get(id) || null;
}

export function getCustomCharacterFrame(
  id: string | undefined,
  anim: CharacterActionState,
  elapsed: number,
  seed = 0
): HTMLCanvasElement | null {
  if (!id) return null;
  const rows = customCharacterFramesCache.get(id);
  if (!rows || rows.length === 0) {
    return spriteCanvasCache.get(id) || null;
  }
  const rowIdx = anim === 'idle' ? 0 : anim === 'walk' ? 1 : anim === 'work' ? 2 : 3;
  const frames = rows[Math.min(rowIdx, rows.length - 1)] || rows[0];
  if (!frames || frames.length === 0) return spriteCanvasCache.get(id) || null;
  const fps = anim === 'attack' ? 10 : anim === 'walk' ? 8 : anim === 'work' ? 7 : 4;
  const fIdx = Math.floor(elapsed * fps + seed) % frames.length;
  return frames[fIdx] || frames[0];
}

export function subscribeCustomAssets(cb: (items: CustomAssetItem[]) => void): () => void {
  listeners.add(cb);
  cb([...assetsCache]);
  return () => {
    listeners.delete(cb);
  };
}

export async function addCustomAsset(
  item: CustomAssetItem,
  canvas?: HTMLCanvasElement,
  characterRows?: HTMLCanvasElement[][]
): Promise<void> {
  assetsCache = [item, ...assetsCache.filter((x) => x.id !== item.id)];
  if (canvas) {
    spriteCanvasCache.set(item.id, canvas);
    if (item.kind === 'character') {
      customCharacterFramesCache.set(item.id, characterRows || sliceCanvasTo4Rows(canvas, item.removeBg));
    }
  } else {
    cacheCanvasFromDataUrl(item);
  }
  notify();
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // keep in-memory cache even if IndexedDB quota fails
  }
}

export async function deleteCustomAsset(id: string): Promise<void> {
  assetsCache = assetsCache.filter((x) => x.id !== id);
  spriteCanvasCache.delete(id);
  customCharacterFramesCache.delete(id);
  notify();
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage errors
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = src;
  });
}

function scaleSheetCanvas(img: HTMLImageElement, maxDim: number): HTMLCanvasElement {
  const srcW = img.naturalWidth || img.width || 64;
  const srcH = img.naturalHeight || img.height || 64;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(16, Math.round(srcW * scale));
  const h = Math.max(16, Math.round(srcH * scale));
  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const ctx = work.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = scale >= 0.75 ? false : true;
  ctx.drawImage(img, 0, 0, w, h);
  return work;
}

function stripCornerBackgroundAndCrop(img: HTMLImageElement, removeBg: boolean): HTMLCanvasElement {
  const work = scaleSheetCanvas(img, 256);
  const w = work.width;
  const h = work.height;
  const ctx = work.getContext('2d', { willReadFrequently: true })!;

  if (!removeBg) {
    return work;
  }

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Check if image already has transparent border pixels; if mostly transparent on edges, only crop tightly
  let cornerTransparent = 0;
  const corners: Array<[number, number]> = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  let rs = 0;
  let gs = 0;
  let bs = 0;
  let opaqueCornerCount = 0;
  for (const [cx, cy] of corners) {
    const idx = (cy * w + cx) * 4;
    if (data[idx + 3] < 40) {
      cornerTransparent++;
    } else {
      rs += data[idx];
      gs += data[idx + 1];
      bs += data[idx + 2];
      opaqueCornerCount++;
    }
  }

  if (opaqueCornerCount > 0 && cornerTransparent < 3) {
    const bgR = Math.round(rs / opaqueCornerCount);
    const bgG = Math.round(gs / opaqueCornerCount);
    const bgB = Math.round(bs / opaqueCornerCount);
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;

    const isBgPixel = (p: number) => {
      const a = data[p + 3];
      if (a < 24) return true;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      return dist <= 42 || (chroma <= 24 && Math.abs((r + g + b) / 3 - (bgR + bgG + bgB) / 3) <= 34);
    };

    const push = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const idx = y * w + x;
      if (visited[idx]) return;
      const p = idx * 4;
      if (isBgPixel(p)) {
        visited[idx] = 1;
        data[p + 3] = 0;
        queue[tail++] = idx;
      }
    };

    for (let x = 0; x < w; x++) {
      push(x, 0);
      push(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
      push(0, y);
      push(w - 1, y);
    }

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % w;
      const cy = (cur / w) | 0;
      push(cx - 1, cy);
      push(cx + 1, cy);
      push(cx, cy - 1);
      push(cx, cy + 1);
    }
  }

  // Tightly crop opaque region
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return work;
  }

  ctx.putImageData(imgData, 0, 0);
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const cropped = document.createElement('canvas');
  cropped.width = cw;
  cropped.height = ch;
  const cctx = cropped.getContext('2d')!;
  cctx.imageSmoothingEnabled = false;
  cctx.drawImage(work, minX, minY, cw, ch, 0, 0, cw, ch);
  return cropped;
}

export async function previewCharacterSheetFile(
  file: File,
  removeBg: boolean
): Promise<{ canvas: HTMLCanvasElement; rows: HTMLCanvasElement[][] }> {
  const rawUrl = await readFileAsDataUrl(file);
  const img = await loadImg(rawUrl);
  const canvas = scaleSheetCanvas(img, 512);
  const rows = sliceCanvasTo4Rows(canvas, removeBg);
  return { canvas, rows };
}

export async function processImageFileToCustomAsset(
  file: File,
  opts: {
    name: string;
    kind: 'building' | 'prop' | 'character';
    buildingCategory: BuildingCategory;
    tileW: number;
    tileH: number;
    removeBg: boolean;
    characterRole?: CustomCharacterRole;
    characterActions?: CharacterBehaviorRule[];
    carryTorchInFog?: boolean;
  }
): Promise<{ item: CustomAssetItem; canvas: HTMLCanvasElement; characterRows?: HTMLCanvasElement[][] }> {
  const rawUrl = await readFileAsDataUrl(file);
  const img = await loadImg(rawUrl);

  const cleanName =
    opts.name.trim() ||
    file.name
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .slice(0, 32) ||
    'Custom Sprite';

  if (opts.kind === 'character') {
    const sheetCanvas = scaleSheetCanvas(img, 512);
    const characterRows = sliceCanvasTo4Rows(sheetCanvas, opts.removeBg);
    const item: CustomAssetItem = {
      id: `cchar_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: cleanName,
      kind: 'character',
      buildingCategory: opts.buildingCategory,
      tileW: 1,
      tileH: 1,
      dataUrl: sheetCanvas.toDataURL('image/png'),
      removeBg: opts.removeBg,
      characterRole: opts.characterRole || 'citizen',
      characterActions: opts.characterActions,
      carryTorchInFog: opts.carryTorchInFog,
      createdAt: Date.now(),
    };
    return { item, canvas: sheetCanvas, characterRows };
  }

  const processedCanvas = stripCornerBackgroundAndCrop(img, opts.removeBg);
  const item: CustomAssetItem = {
    id: `casset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    kind: opts.kind,
    buildingCategory: opts.buildingCategory,
    tileW: Math.max(1, Math.min(8, Math.round(opts.tileW))),
    tileH: Math.max(1, Math.min(8, Math.round(opts.tileH))),
    dataUrl: processedCanvas.toDataURL('image/png'),
    removeBg: opts.removeBg,
    createdAt: Date.now(),
  };

  return { item, canvas: processedCanvas };
}
