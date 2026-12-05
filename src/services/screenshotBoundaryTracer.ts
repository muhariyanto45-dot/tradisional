export interface NormalizedPoint {
  x: number;
  y: number;
}

function perpendicularDistance(p: NormalizedPoint, a: NormalizedPoint, b: NormalizedPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function douglasPeucker(pts: NormalizedPoint[], eps: number): NormalizedPoint[] {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let maxIdx = 0;
  const start = pts[0];
  const end = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpendicularDistance(pts[i], start, end);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  if (maxDist > eps) {
    const left = douglasPeucker(pts.slice(0, maxIdx + 1), eps);
    const right = douglasPeucker(pts.slice(maxIdx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [start, end];
}

/**
 * Simplifies a closed or open polygon with Douglas-Peucker so jagged corners and curves stay crisp.
 */
export function simplifyPolygonDP(points: NormalizedPoint[], maxPoints = 92): NormalizedPoint[] {
  if (points.length <= maxPoints) return points;
  // Closed-ring split at farthest point from index 0
  let farIdx = 0;
  let farDist = -1;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i].x - points[0].x, points[i].y - points[0].y);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }
  const halfA = points.slice(0, farIdx + 1);
  const halfB = [...points.slice(farIdx), points[0]];

  let lo = 0.05;
  let hi = 12;
  let best = points;

  for (let iter = 0; iter < 14; iter++) {
    const mid = (lo + hi) * 0.5;
    const simA = douglasPeucker(halfA, mid);
    const simB = douglasPeucker(halfB, mid);
    const combined = [...simA.slice(0, -1), ...simB.slice(0, -1)];
    if (combined.length <= maxPoints && combined.length >= 10) {
      best = combined;
      hi = mid;
    } else if (combined.length > maxPoints) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  if (best.length > maxPoints) {
    const out: NormalizedPoint[] = [];
    const step = best.length / maxPoints;
    for (let i = 0; i < maxPoints; i++) {
      out.push(best[Math.min(best.length - 1, Math.floor(i * step))]);
    }
    return out;
  }
  return best;
}

function dilateMask(src: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const dst = new Uint8Array(w * h);
  const rSq = radius * radius;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!src[y * w + x]) continue;
      const minX = Math.max(0, x - radius);
      const maxX = Math.min(w - 1, x + radius);
      const minY = Math.max(0, y - radius);
      const maxY = Math.min(h - 1, y + radius);
      for (let ny = minY; ny <= maxY; ny++) {
        for (let nx = minX; nx <= maxX; nx++) {
          const dx = nx - x;
          const dy = ny - y;
          if (dx * dx + dy * dy <= rSq) {
            dst[ny * w + nx] = 1;
          }
        }
      }
    }
  }
  return dst;
}

function erodeMask(src: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const dst = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!src[y * w + x]) continue;
      let keep = true;
      for (let dy = -radius; dy <= radius && keep; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || !src[ny * w + nx]) {
            keep = false;
            break;
          }
        }
      }
      if (keep) dst[y * w + x] = 1;
    }
  }
  return dst;
}

function floodFillExterior(blocked: Uint8Array, w: number, h: number, extraCheck?: (idx: number) => boolean): Uint8Array {
  const ext = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const tryPush = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const idx = y * w + x;
    if (ext[idx] || blocked[idx]) return;
    if (extraCheck && !extraCheck(idx)) return;
    ext[idx] = 1;
    queue[tail++] = idx;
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
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx / w) | 0;
    tryPush(x - 1, y);
    tryPush(x + 1, y);
    tryPush(x, y - 1);
    tryPush(x, y + 1);
  }

  return ext;
}

/**
 * Moore-Neighbor contour tracing around the largest interior component.
 */
function traceLargestInteriorContour(interior: Uint8Array, w: number, h: number): Array<{ x: number; y: number }> {
  // Find largest connected component in interior
  const comp = new Int32Array(w * h);
  let bestLabel = 0;
  let bestCount = 0;
  let currentLabel = 0;
  const q = new Int32Array(w * h);

  for (let i = 0; i < w * h; i++) {
    if (!interior[i] || comp[i]) continue;
    currentLabel++;
    let head = 0;
    let tail = 0;
    comp[i] = currentLabel;
    q[tail++] = i;
    while (head < tail) {
      const idx = q[head++];
      const x = idx % w;
      const y = (idx / w) | 0;
      const neighbors = [
        x > 0 ? idx - 1 : -1,
        x + 1 < w ? idx + 1 : -1,
        y > 0 ? idx - w : -1,
        y + 1 < h ? idx + w : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && interior[n] && !comp[n]) {
          comp[n] = currentLabel;
          q[tail++] = n;
        }
      }
    }
    if (tail > bestCount) {
      bestCount = tail;
      bestLabel = currentLabel;
    }
  }

  if (!bestLabel || bestCount < (w * h) * 0.04) return [];

  // Find topmost-leftmost pixel of bestLabel
  let startX = -1;
  let startY = -1;
  for (let y = 0; y < h && startX === -1; y++) {
    for (let x = 0; x < w; x++) {
      if (comp[y * w + x] === bestLabel) {
        startX = x;
        startY = y;
        break;
      }
    }
  }
  if (startX === -1) return [];

  // Clockwise Moore neighbors starting from W (-1,0)
  const dirs = [
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
  ];

  const isInside = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < w && y < h && comp[y * w + x] === bestLabel;

  const contour: Array<{ x: number; y: number }> = [{ x: startX, y: startY }];
  let cx = startX;
  let cy = startY;
  let backDir = 0; // came from West
  const maxSteps = w * h * 2;

  for (let step = 0; step < maxSteps; step++) {
    let found = false;
    for (let k = 0; k < 8; k++) {
      const d = (backDir + k) % 8;
      const nx = cx + dirs[d][0];
      const ny = cy + dirs[d][1];
      if (isInside(nx, ny)) {
        if (nx === startX && ny === startY && contour.length > 12) {
          return contour;
        }
        contour.push({ x: nx, y: ny });
        cx = nx;
        cy = ny;
        // Backtrack to previous empty neighbor
        backDir = (d + 5) % 8;
        found = true;
        break;
      }
    }
    if (!found) break;
  }

  return contour;
}

/**
 * Extracts an administrative polygon boundary from an uploaded Google Maps screenshot or cutout image.
 * Supports:
 * 1. White/transparent cutout region screenshots
 * 2. Red-orange dashed Google Maps administrative boundary overlays
 */
export async function extractBoundaryFromScreenshotDataUrl(
  dataUrl: string
): Promise<NormalizedPoint[] | undefined> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 280;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(48, Math.round(img.width * scale));
        const h = Math.max(48, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);

        // Check 1: White / transparent cutout exterior
        const cornerIdx = [
          0,
          (w - 1) * 4,
          ((h - 1) * w) * 4,
          ((h - 1) * w + (w - 1)) * 4,
        ];
        let whiteCorners = 0;
        for (const ci of cornerIdx) {
          const r = data[ci];
          const g = data[ci + 1];
          const b = data[ci + 2];
          const a = data[ci + 3];
          if (a < 40 || (r > 236 && g > 236 && b > 236)) {
            whiteCorners++;
          }
        }

        let interiorMask: Uint8Array | null = null;

        if (whiteCorners >= 3) {
          const isBgPixel = (idx: number) => {
            const p = idx * 4;
            const a = data[p + 3];
            return a < 40 || (data[p] > 234 && data[p + 1] > 234 && data[p + 2] > 234);
          };
          const blocked = new Uint8Array(w * h);
          const ext = floodFillExterior(blocked, w, h, isBgPixel);
          const cand = new Uint8Array(w * h);
          let count = 0;
          for (let i = 0; i < w * h; i++) {
            if (!ext[i] && !isBgPixel(i)) {
              cand[i] = 1;
              count++;
            }
          }
          if (count > w * h * 0.06 && count < w * h * 0.92) {
            interiorMask = cand;
          }
        }

        // Check 2: Red-orange, crimson, or magenta dashed Google Maps / GIS border line
        if (!interiorMask) {
          const borderMask = new Uint8Array(w * h);
          let borderCount = 0;
          for (let i = 0; i < w * h; i++) {
            const p = i * 4;
            const r = data[p];
            const g = data[p + 1];
            const b = data[p + 2];
            const a = data[p + 3];
            const isRedOrange = a > 120 && r > 148 && r - g > 34 && r - b > 44;
            const isCrimsonPink = a > 120 && r > 155 && b > 95 && r - g > 48 && b - g > 22;
            if (isRedOrange || isCrimsonPink) {
              borderMask[i] = 1;
              borderCount++;
            }
          }

          if (borderCount >= 22) {
            // Morphological closing bridges white dash gaps between border dashes
            const dilated = dilateMask(borderMask, w, h, 5);
            const closedBorder = erodeMask(dilated, w, h, 3);
            const ext = floodFillExterior(closedBorder, w, h);
            const cand = new Uint8Array(w * h);
            let insideCount = 0;
            for (let i = 0; i < w * h; i++) {
              if (!ext[i]) {
                cand[i] = 1;
                insideCount++;
              }
            }
            if (insideCount > w * h * 0.07 && insideCount < w * h * 0.9) {
              interiorMask = cand;
            }
          }
        }

        if (!interiorMask) {
          resolve(undefined);
          return;
        }

        const contour = traceLargestInteriorContour(interiorMask, w, h);
        if (contour.length < 16) {
          resolve(undefined);
          return;
        }

        const normalized: NormalizedPoint[] = contour.map((pt) => ({
          x: Math.round(Math.max(1, Math.min(99, (pt.x / (w - 1)) * 100)) * 10) / 10,
          y: Math.round(Math.max(1, Math.min(99, (pt.y / (h - 1)) * 100)) * 10) / 10,
        }));

        const simplified = simplifyPolygonDP(normalized, 88);
        if (simplified.length < 8) {
          resolve(undefined);
          return;
        }
        resolve(simplified);
      } catch {
        resolve(undefined);
      }
    };
    img.onerror = () => resolve(undefined);
    img.src = dataUrl;
  });
}
