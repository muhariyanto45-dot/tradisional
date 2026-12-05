import { BuildingStyle, PropType, RtsUnitRole } from '../types/game';

export type CharacterAnimState = 'idle' | 'walk' | 'harvest' | 'attack';
export type HeroSpriteKind = 'herbalist' | 'mage' | 'noble' | 'worker';

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface BuildingSpriteEntry {
  key: string;
  styles: BuildingStyle[];
  isMarket?: boolean;
}

interface BuildingSheetSpec {
  id: string;
  url: string;
  hasCaption: boolean;
  quads: [BuildingSpriteEntry, BuildingSpriteEntry, BuildingSpriteEntry, BuildingSpriteEntry]; // TL, TR, BL, BR
}

const BUILDING_SHEETS: BuildingSheetSpec[] = [
  {
    id: 'civic_1',
    url: '/assets/aistudio/Gemini_Generated_Image_kxdz02kxdz02kxdz_ea0cda13.jpg',
    hasCaption: false,
    quads: [
      { key: 'rumah_gadang_smoke', styles: ['apartment', 'house', 'commercial'] },
      { key: 'pendopo_joglo_tables', styles: ['civic', 'commercial'] },
      { key: 'masjid_nusantara', styles: ['civic', 'tower', 'beacon'] },
      { key: 'pasar_pavilion', styles: ['commercial'], isMarket: true },
    ],
  },
  {
    id: 'civic_2',
    url: '/assets/aistudio/Gemini_Generated_Image_5qucfj5qucfj5quc_05412d28.jpg',
    hasCaption: false,
    quads: [
      { key: 'rumah_gadang_hearth', styles: ['apartment', 'house', 'forge'] },
      { key: 'pendopo_gamelan', styles: ['civic', 'outpost'] },
      { key: 'gereja_desa', styles: ['civic', 'tower'] },
      { key: 'warung_jamu_kopi', styles: ['commercial'], isMarket: true },
    ],
  },
  {
    id: 'archipelago_1',
    url: '/assets/aistudio/Gemini_Generated_Image_7sfqnk7sfqnk7sfq_f8809925.jpg',
    hasCaption: false,
    quads: [
      { key: 'tongkonan_loom', styles: ['house', 'lumber_mill'] },
      { key: 'bale_banjar_pura', styles: ['civic', 'outpost'] },
      { key: 'lumbung_single', styles: ['warehouse', 'lumber_mill'] },
      { key: 'rumah_panggung_net', styles: ['house', 'warehouse', 'commercial'] },
    ],
  },
  {
    id: 'archipelago_2',
    url: '/assets/aistudio/Gemini_Generated_Image_8vzieb8vzieb8vzi_dcff08e2.jpg',
    hasCaption: false,
    quads: [
      { key: 'rumah_bolon_carved', styles: ['house', 'outpost'] },
      { key: 'joglo_ukiran', styles: ['civic', 'house'] },
      { key: 'rumah_meru_canal', styles: ['apartment', 'civic'] },
      { key: 'pendopo_well', styles: ['civic', 'commercial'] },
    ],
  },
  {
    id: 'archipelago_3',
    url: '/assets/aistudio/Gemini_Generated_Image_jslj2cjslj2cjslj_6c0cd7b4.jpg',
    hasCaption: false,
    quads: [
      { key: 'tongkonan_classic', styles: ['house', 'apartment'] },
      { key: 'pura_kulkul', styles: ['beacon', 'civic'] },
      { key: 'lumbung_cluster', styles: ['warehouse', 'quarry'] },
      { key: 'joglo_classic', styles: ['house', 'commercial'] },
    ],
  },
  {
    id: 'archipelago_4',
    url: '/assets/aistudio/Gemini_Generated_Image_boktilboktilbokt_a1dba28e.jpg',
    hasCaption: false,
    quads: [
      { key: 'tongkonan_annex', styles: ['apartment', 'warehouse'] },
      { key: 'istana_panggung', styles: ['outpost', 'civic', 'barracks'] },
      { key: 'betang_dayak_people', styles: ['apartment', 'barracks'] },
      { key: 'bale_tani_tools', styles: ['house', 'forge', 'lumber_mill'] },
    ],
  },
  {
    id: 'archipelago_5',
    url: '/assets/aistudio/Gemini_Generated_Image_idek4midek4midek_f18b4415.jpg',
    hasCaption: false,
    quads: [
      { key: 'tongkonan_dark', styles: ['house', 'tower'] },
      { key: 'bale_padmasana', styles: ['beacon', 'civic'] },
      { key: 'lumbung_trio_mortar', styles: ['warehouse', 'quarry'] },
      { key: 'rumah_nelayan_canoe', styles: ['house', 'outpost'] },
    ],
  },
  {
    id: 'archipelago_6',
    url: '/assets/aistudio/Gemini_Generated_Image_8h1k808h1k808h1k_8fe3f9ae.jpg',
    hasCaption: false,
    quads: [
      { key: 'bolon_spirit_roof', styles: ['barracks', 'outpost'] },
      { key: 'gadang_four_horn', styles: ['apartment', 'civic'] },
      { key: 'lumbung_trio_sheaf', styles: ['warehouse'] },
      { key: 'rumah_nelayan_traps', styles: ['lumber_mill', 'warehouse'] },
    ],
  },
  {
    id: 'archipelago_7',
    url: '/assets/aistudio/Gemini_Generated_Image_y0904sy0904sy090_8a232e4b.jpg',
    hasCaption: false,
    quads: [
      { key: 'bolon_dark_stilts', styles: ['barracks', 'quarry'] },
      { key: 'pura_meru_tier', styles: ['tower', 'watchtower', 'beacon'] },
      { key: 'rumah_air_tier', styles: ['apartment', 'civic'] },
      { key: 'betang_shields', styles: ['barracks', 'outpost'] },
    ],
  },
  {
    id: 'bali_jawa',
    url: '/assets/aistudio/Gemini_Generated_Image_1kb1t81kb1t81kb1_4fbf01cf.jpg',
    hasCaption: true,
    quads: [
      { key: 'bale_bali', styles: ['civic', 'house'] },
      { key: 'joglo_jawa', styles: ['house', 'commercial'] },
      { key: 'limas_jawa', styles: ['house', 'apartment'] },
      { key: 'lumbung_bali', styles: ['warehouse', 'lumber_mill'] },
    ],
  },
  {
    id: 'sumatra',
    url: '/assets/aistudio/Gemini_Generated_Image_7e056u7e056u7e05_c0539b16.jpg',
    hasCaption: true,
    quads: [
      { key: 'gadang_minang', styles: ['apartment', 'civic'] },
      { key: 'bolon_batak', styles: ['house', 'outpost'] },
      { key: 'rumoh_aceh', styles: ['house', 'lumber_mill'] },
      { key: 'limas_palembang', styles: ['apartment', 'civic'] },
    ],
  },
  {
    id: 'sulawesi',
    url: '/assets/aistudio/Gemini_Generated_Image_n0oqf1n0oqf1n0oq_6aa6f1f7.jpg',
    hasCaption: true,
    quads: [
      { key: 'tongkonan_toraja', styles: ['tower', 'watchtower'] },
      { key: 'walewangko_minahasa', styles: ['house', 'apartment'] },
      { key: 'panggung_bugis', styles: ['house', 'commercial'] },
      { key: 'souraja_kaili', styles: ['forge', 'barracks'] },
    ],
  },
  {
    id: 'kalimantan',
    url: '/assets/aistudio/Gemini_Generated_Image_ffk3ewffk3ewffk3_c660869d.jpg',
    hasCaption: true,
    quads: [
      { key: 'betang_ngaju', styles: ['apartment', 'barracks'] },
      { key: 'bubungan_tinggi_banjar', styles: ['tower', 'civic', 'watchtower'] },
      { key: 'uma_aru_kenyah', styles: ['barracks', 'outpost'] },
      { key: 'melayu_sambas', styles: ['house', 'commercial'] },
    ],
  },
  {
    id: 'papua',
    url: '/assets/aistudio/Gemini_Generated_Image_ml8b33ml8b33ml8b_921b6450.jpg',
    hasCaption: true,
    quads: [
      { key: 'honai_dani', styles: ['house', 'quarry'] },
      { key: 'rumah_pohon_korowai', styles: ['watchtower', 'beacon', 'lumber_mill'] },
      { key: 'jew_asmat', styles: ['barracks', 'outpost'] },
      { key: 'kankarub_biak', styles: ['house', 'warehouse'] },
    ],
  },
  {
    id: 'nusatenggara',
    url: '/assets/aistudio/Gemini_Generated_Image_z3okuaz3okuaz3ok_adf6055c.jpg',
    hasCaption: true,
    quads: [
      { key: 'sasak_bale_tani', styles: ['house', 'lumber_mill'] },
      { key: 'dalam_loka_sumbawa', styles: ['civic', 'apartment'] },
      { key: 'mbaru_niang_flores', styles: ['tower', 'house', 'forge'] },
      { key: 'ume_kebubu_timor', styles: ['house', 'forge', 'quarry'] },
    ],
  },
];

const SHEET_URLS = {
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

function sampleParchmentBg(data: Uint8ClampedArray, w: number, h: number): [number, number, number] {
  const samples: Array<[number, number]> = [
    [4, 4],
    [w - 5, 4],
    [4, h - 5],
    [w - 5, h - 5],
    [Math.floor(w * 0.5), 4],
    [Math.floor(w * 0.5), h - 5],
    [4, Math.floor(h * 0.5)],
    [w - 5, Math.floor(h * 0.5)],
  ];
  let rs = 0;
  let gs = 0;
  let bs = 0;
  let count = 0;
  for (const [sx, sy] of samples) {
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
    const i = (sy * w + sx) * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (luma >= 185 && chroma <= 32) {
      rs += r;
      gs += g;
      bs += b;
      count++;
    }
  }
  return count > 0 ? [Math.round(rs / count), Math.round(gs / count), Math.round(bs / count)] : [236, 230, 217];
}

function isParchmentBg(r: number, g: number, b: number, bg: [number, number, number]): boolean {
  const maxc = Math.max(r, g, b);
  const minc = Math.min(r, g, b);
  const chroma = maxc - minc;
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const dist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
  if (dist <= 40 && chroma <= 30 && luma >= 178) return true;
  if (chroma <= 22 && luma >= 190 && dist <= 52) return true;
  return false;
}

/**
 * Slices a 2x2 Nusantara building sheet cleanly into 4 sprites [TL, TR, BL, BR],
 * stripping warm parchment backgrounds and removing bottom text caption bands when present.
 */
function extractNusantaraSheet2x2(
  imgData: ImageData,
  hasCaption: boolean
): [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement] {
  const { width: w, height: h, data } = imgData;
  const bg = sampleParchmentBg(data, w, h);

  // 1. Find cleanest vertical split column between left and right columns
  let splitX = Math.floor(w * 0.5);
  let bestColScore = Infinity;
  const xMin = Math.floor(w * 0.45);
  const xMax = Math.ceil(w * 0.55);
  for (let x = xMin; x <= xMax; x++) {
    let fg = 0;
    for (let y = 4; y < h - 4; y += 2) {
      const i = (y * w + x) * 4;
      if (!isParchmentBg(data[i], data[i + 1], data[i + 2], bg)) fg++;
    }
    const score = fg * 1000 + Math.abs(x - w * 0.5);
    if (score < bestColScore) {
      bestColScore = score;
      splitX = x;
    }
  }

  // 2. Find cleanest horizontal split row below row-1 caption and above row-2 roofs
  let splitY = Math.floor(h * 0.5);
  let bestRowScore = Infinity;
  const yMin = Math.floor(h * 0.475);
  const yMax = Math.ceil(h * 0.535);
  for (let y = yMin; y <= yMax; y++) {
    let fg = 0;
    for (let x = 4; x < w - 4; x += 2) {
      const i = (y * w + x) * 4;
      if (!isParchmentBg(data[i], data[i + 1], data[i + 2], bg)) fg++;
    }
    const score = fg * 1000 + Math.abs(y - h * 0.495);
    if (score < bestRowScore) {
      bestRowScore = score;
      splitY = y;
    }
  }

  const extractQuad = (qx0: number, qy0: number, qx1: number, qy1: number): HTMLCanvasElement => {
    const qw = qx1 - qx0 + 1;
    const qh = qy1 - qy0 + 1;
    const out = new Uint8ClampedArray(qw * qh * 4);
    for (let y = 0; y < qh; y++) {
      const srcStart = ((qy0 + y) * w + qx0) * 4;
      out.set(data.subarray(srcStart, srcStart + qw * 4), y * qw * 4);
    }

    const cleared = new Uint8Array(qw * qh);
    const queue = new Int32Array(qw * qh);
    let head = 0;
    let tail = 0;

    const tryPush = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= qw || y >= qh) return;
      const idx = y * qw + x;
      if (cleared[idx]) return;
      const p = idx * 4;
      if (isParchmentBg(out[p], out[p + 1], out[p + 2], bg)) {
        cleared[idx] = 1;
        out[p + 3] = 0;
        queue[tail++] = idx;
      }
    };

    for (let x = 0; x < qw; x++) {
      tryPush(x, 0);
      tryPush(x, qh - 1);
    }
    for (let y = 0; y < qh; y++) {
      tryPush(0, y);
      tryPush(qw - 1, y);
    }

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % qw;
      const cy = (cur / qw) | 0;
      tryPush(cx - 1, cy);
      tryPush(cx + 1, cy);
      tryPush(cx, cy - 1);
      tryPush(cx, cy + 1);
    }

    // Clear enclosed bright parchment gaps between stilts / ladder rungs without touching shaded walls
    for (let i = 0; i < qw * qh; i++) {
      if (cleared[i]) continue;
      const p = i * 4;
      const r = out[p];
      const g = out[p + 1];
      const b = out[p + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const dist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
      if (dist <= 15 && chroma <= 12 && luma >= 226) {
        cleared[i] = 1;
        out[p + 3] = 0;
      }
    }

    // 1px JPEG anti-halo cleanup along transparent silhouette edges
    for (let y = 1; y < qh - 1; y++) {
      for (let x = 1; x < qw - 1; x++) {
        const idx = y * qw + x;
        if (cleared[idx]) continue;
        const touchesCleared =
          cleared[idx - 1] || cleared[idx + 1] || cleared[idx - qw] || cleared[idx + qw];
        if (!touchesCleared) continue;
        const p = idx * 4;
        const r = out[p];
        const g = out[p + 1];
        const b = out[p + 2];
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        const dist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
        if (chroma <= 28 && luma >= 172 && dist <= 48) {
          out[p + 3] = 0;
        }
      }
    }

    // Strip bottom text caption band when sheet includes labels beneath each building
    if (hasCaption) {
      const rowOpaque = new Uint16Array(qh);
      let bottomY = -1;
      for (let y = 0; y < qh; y++) {
        let count = 0;
        for (let x = 0; x < qw; x++) {
          if (out[(y * qw + x) * 4 + 3] > 20) count++;
        }
        rowOpaque[y] = count;
        if (count > 2) bottomY = y;
      }

      if (bottomY > Math.floor(qh * 0.55)) {
        const maxScanUp = Math.max(Math.floor(qh * 0.6), bottomY - 52);
        let emptyRun = 0;
        let cutY = -1;
        for (let y = bottomY; y >= maxScanUp; y--) {
          if (rowOpaque[y] <= 3) {
            emptyRun++;
            if (emptyRun >= 4 && bottomY - y <= 44) {
              cutY = y;
              break;
            }
          } else {
            emptyRun = 0;
          }
        }
        if (cutY > 0) {
          for (let y = cutY; y < qh; y++) {
            for (let x = 0; x < qw; x++) {
              out[(y * qw + x) * 4 + 3] = 0;
            }
          }
        }
      }
    }

    // Tightly crop opaque pixels
    let minX = qw;
    let maxX = -1;
    let minY = qh;
    let maxY = -1;
    for (let y = 0; y < qh; y++) {
      for (let x = 0; x < qw; x++) {
        if (out[(y * qw + x) * 4 + 3] > 20) {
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
    fullCanvas.width = qw;
    fullCanvas.height = qh;
    fullCanvas.getContext('2d')!.putImageData(new ImageData(out, qw, qh), 0, 0);

    const cropped = document.createElement('canvas');
    cropped.width = cw;
    cropped.height = ch;
    cropped.getContext('2d')!.drawImage(fullCanvas, minX, minY, cw, ch, 0, 0, cw, ch);
    return cropped;
  };

  return [
    extractQuad(0, 0, splitX - 1, splitY - 1),
    extractQuad(splitX, 0, w - 1, splitY - 1),
    extractQuad(0, splitY, splitX - 1, h - 1),
    extractQuad(splitX, splitY, w - 1, h - 1),
  ];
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
 * Slices a user-uploaded 4-row character sprite sheet (Row 1: Idle, Row 2: Walk, Row 3: Work, Row 4: Attack)
 * supporting both transparent PNGs and solid-background PNG/JPG/WebP sheets.
 */
export function extractCharacterSheet4Rows(imgData: ImageData, removeBg = true): HTMLCanvasElement[][] {
  const { width: w, height: h, data } = imgData;

  // Detect whether sheet already uses alpha transparency along edges
  let transparentBorderCount = 0;
  let totalBorderSamples = 0;
  for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 16))) {
    totalBorderSamples += 2;
    if (data[x * 4 + 3] < 40) transparentBorderCount++;
    if (data[((h - 1) * w + x) * 4 + 3] < 40) transparentBorderCount++;
  }
  const hasAlphaBg = transparentBorderCount >= Math.max(4, totalBorderSamples * 0.45);
  const bg = sampleBgColor(data, w, h);

  const isFgPixel = (p: number) => {
    const a = data[p + 3];
    if (a < 24) return false;
    if (hasAlphaBg) return true;
    if (!removeBg) return true;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const dist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    return dist > 24 || chroma > 18;
  };

  // Attempt automatic row/column detection first
  const rowHasFg = new Uint8Array(h);
  for (let y = 0; y < h; y++) {
    let fg = 0;
    for (let x = 0; x < w; x += 2) {
      if (isFgPixel((y * w + x) * 4)) fg++;
    }
    if (fg >= 3) rowHasFg[y] = 1;
  }

  const rowBands: Array<[number, number]> = [];
  let inBand = false;
  let bandStart = 0;
  let gap = 0;
  const minRowH = Math.max(10, Math.floor(h * 0.08));
  for (let y = 0; y < h; y++) {
    if (rowHasFg[y]) {
      if (!inBand) {
        inBand = true;
        bandStart = y;
      }
      gap = 0;
    } else if (inBand) {
      gap++;
      if (gap > 3) {
        const bandEnd = y - gap;
        if (bandEnd - bandStart + 1 >= minRowH) rowBands.push([bandStart, bandEnd]);
        inBand = false;
      }
    }
  }
  if (inBand && h - 1 - bandStart + 1 >= minRowH) {
    rowBands.push([bandStart, h - 1]);
  }

  // Fall back to exact 4 equal horizontal strips if fewer than 4 distinct bands were found
  const targetBands: Array<[number, number]> =
    rowBands.length >= 4
      ? rowBands.slice(0, 4)
      : [0, 1, 2, 3].map((r) => [Math.floor((r * h) / 4), Math.min(h - 1, Math.floor(((r + 1) * h) / 4) - 1)]);

  const sliceBand = (y0: number, y1: number): HTMLCanvasElement[] => {
    const colHasFg = new Uint8Array(w);
    for (let x = 0; x < w; x++) {
      let fg = 0;
      for (let y = y0; y <= y1; y += 1) {
        if (isFgPixel((y * w + x) * 4)) fg++;
      }
      if (fg >= 2) colHasFg[x] = 1;
    }

    const boxes: Box[] = [];
    let cIn = false;
    let cStart = 0;
    let cGap = 0;
    const minColW = Math.max(6, Math.floor(w * 0.03));
    const colGapBridge = Math.max(3, Math.floor(w * 0.015));
    for (let x = 0; x < w; x++) {
      if (colHasFg[x]) {
        if (!cIn) {
          cIn = true;
          cStart = x;
        }
        cGap = 0;
      } else if (cIn) {
        cGap++;
        if (cGap > colGapBridge) {
          const cEnd = x - cGap;
          if (cEnd - cStart + 1 >= minColW) boxes.push({ x0: cStart, y0, x1: cEnd, y1 });
          cIn = false;
        }
      }
    }
    if (cIn && w - 1 - cStart + 1 >= minColW) {
      boxes.push({ x0: cStart, y0, x1: w - 1, y1 });
    }

    if (boxes.length === 0) {
      boxes.push({ x0: 0, y0, x1: w - 1, y1 });
    }

    return boxes.map((box) => {
      if (hasAlphaBg || !removeBg) {
        const bw = Math.max(1, box.x1 - box.x0 + 1);
        const bh = Math.max(1, box.y1 - box.y0 + 1);
        const raw = document.createElement('canvas');
        raw.width = bw;
        raw.height = bh;
        const rCtx = raw.getContext('2d')!;
        const sub = new Uint8ClampedArray(bw * bh * 4);
        for (let y = 0; y < bh; y++) {
          const srcStart = ((box.y0 + y) * w + box.x0) * 4;
          sub.set(data.subarray(srcStart, srcStart + bw * 4), y * bw * 4);
        }
        rCtx.putImageData(new ImageData(sub, bw, bh), 0, 0);
        // Tight crop alpha
        let minX = bw, maxX = -1, minY = bh, maxY = -1;
        for (let y = 0; y < bh; y++) {
          for (let x = 0; x < bw; x++) {
            if (sub[(y * bw + x) * 4 + 3] > 20) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX < minX || maxY < minY) return raw;
        const cw = maxX - minX + 1;
        const ch = maxY - minY + 1;
        const cropped = document.createElement('canvas');
        cropped.width = cw;
        cropped.height = ch;
        cropped.getContext('2d')!.drawImage(raw, minX, minY, cw, ch, 0, 0, cw, ch);
        return cropped;
      }
      return extractCleanSprite(imgData, box, true);
    });
  };

  const rows = targetBands.map(([y0, y1]) => sliceBand(y0, y1));
  while (rows.length < 4) {
    rows.push(rows[0] || []);
  }
  return rows.slice(0, 4);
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

  // Buildings & Market Pavilions (Nusantara Isometric Collection)
  private buildingsByKey = new Map<string, HTMLCanvasElement>();
  private buildingsByStyle = new Map<BuildingStyle, HTMLCanvasElement[]>();
  private allBuildings: HTMLCanvasElement[] = [];
  private marketStalls: HTMLCanvasElement[] = [];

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
  private readyListeners = new Set<() => void>();

  constructor(private onLoaded?: () => void) {
    this.startLoading();
  }

  public isReady(): boolean {
    return this.ready;
  }

  public subscribeReady(cb: () => void): () => void {
    this.readyListeners.add(cb);
    if (this.ready) cb();
    return () => {
      this.readyListeners.delete(cb);
    };
  }

  public startLoading(): void {
    if (this.loading || this.ready) return;
    this.loading = true;
    void this.loadAll();
  }

  private async loadAll(): Promise<void> {
    try {
      const [
        pinePalmImg,
        oakGridImg,
        mixedTreesImg,
        herbalistImg,
        mageImg,
        workerImg,
        nobleImg,
        vendorImg,
        ...buildingResults
      ] = await Promise.all([
        loadImage(SHEET_URLS.pinesPalms),
        loadImage(SHEET_URLS.oakGrid),
        loadImage(SHEET_URLS.mixedTrees),
        loadImage(SHEET_URLS.herbalist),
        loadImage(SHEET_URLS.mage),
        loadImage(SHEET_URLS.worker),
        loadImage(SHEET_URLS.noble),
        loadImage(SHEET_URLS.vendor),
        ...BUILDING_SHEETS.map((spec) =>
          loadImage(spec.url)
            .then((img) => ({ spec, img }))
            .catch(() => null)
        ),
      ]);

      // 1. Nusantara Building Sheets (15 x 2x2 = 60 buildings)
      for (const item of buildingResults) {
        if (!item) continue;
        const { spec, img } = item;
        const bldData = getImageDataFromImage(img);
        const sprites = extractNusantaraSheet2x2(bldData, spec.hasCaption);
        spec.quads.forEach((entry, qIdx) => {
          const sprite = sprites[qIdx];
          if (!sprite || sprite.width < 24 || sprite.height < 24) return;
          this.buildingsByKey.set(entry.key, sprite);
          this.allBuildings.push(sprite);
          if (entry.isMarket) {
            this.marketStalls.push(sprite);
          }
          for (const st of entry.styles) {
            const list = this.buildingsByStyle.get(st);
            if (list) list.push(sprite);
            else this.buildingsByStyle.set(st, [sprite]);
          }
        });
      }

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
      for (const cb of this.readyListeners) cb();
    } catch {
      // Non-fatal: fallback procedural PixelSpriteAtlas remains active
      this.loading = false;
    }
  }

  public getBuildingSprite(style: BuildingStyle, variantSeed = 0): HTMLCanvasElement | null {
    if (!this.ready) return null;
    const pool = this.buildingsByStyle.get(style);
    if (pool && pool.length > 0) {
      return pool[Math.abs(variantSeed) % pool.length] || null;
    }
    if (this.allBuildings.length > 0) {
      return this.allBuildings[Math.abs(variantSeed) % this.allBuildings.length] || null;
    }
    return null;
  }

  public getWellSprite(): HTMLCanvasElement | null {
    return null;
  }

  public getMarketStallSprite(variantSeed = 0): HTMLCanvasElement | null {
    if (!this.ready || this.marketStalls.length === 0) return null;
    return this.marketStalls[Math.abs(variantSeed) % this.marketStalls.length] || null;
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

  public getBuildingByKey(key: string): HTMLCanvasElement | null {
    if (!this.ready) return null;
    return this.buildingsByKey.get(key) || null;
  }

  public getCharacterRows(kind: HeroSpriteKind): HTMLCanvasElement[][] {
    if (!this.ready) return [];
    return this.characterAnims.get(kind) || [];
  }

  public getVendorFrames(): HTMLCanvasElement[] {
    return this.ready ? this.vendorFrames : [];
  }

  public getPropSheetSprite(type: PropType, variant = 0): HTMLCanvasElement | null {
    if (!this.ready) return null;
    if (type === 'tree_oak' || type === 'tree_pine' || type === 'tree_palm' || type === 'thorn_tree') {
      return this.getTreeSprite(type, variant, false);
    }
    if (type === 'bush') return this.getBushSprite(variant);
    if (type === 'market_stall') return this.getMarketStallSprite(variant);
    if (type === 'vendor_counter') return this.vendorFrames[0] || null;
    return null;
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

export const sharedSpriteLoader = new SpriteSheetLoader();

