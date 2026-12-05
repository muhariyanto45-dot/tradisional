import {
  BiomeType,
  BuildingStyle,
  inferBuildingCategory,
  PropType,
  SemanticMapBlueprint,
  SemanticObjectKind,
  TileType,
  WorldBuilding,
  WorldData,
  WorldFeatureEntry,
  WorldProp,
  WorldRecognitionSummary,
  WorldTrafficRoute,
  WorldZoneLabel,
} from '../types/game';

/**
 * Computes pixel grid dimensions from scaleRatio (2 = 1:2 ultra-detail, 50 = 1:50 district).
 * Capped safely at 160x160 tiles so 1:2 micro-scale remains 60fps and compact for sync/storage.
 */
export function getGridDimensionsForScale(scaleRatio: number): { width: number; height: number } {
  const clamped = Math.max(2, Math.min(50, Math.round(scaleRatio)));
  if (clamped <= 3) return { width: 160, height: 160 }; // 1:2 - 1:3 micro-scale
  if (clamped <= 6) return { width: 144, height: 144 }; // 1:4 - 1:6 neighborhood block
  if (clamped <= 15) return { width: 128, height: 128 }; // 1:10 - 1:15 quarter
  return { width: 112, height: 112 }; // 1:20 - 1:50 broad district
}

function hashCoord(x: number, y: number, seed = 1337): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

const STYLE_PALETTE: Record<BuildingStyle, { roof: string; wall: string }> = {
  apartment: { roof: '#8E3E41', wall: '#E6D6BE' },
  house: { roof: '#AC3D3B', wall: '#EEDEC7' },
  commercial: { roof: '#3E6E5D', wall: '#EDE2CC' },
  civic: { roof: '#3D5275', wall: '#EFE9DC' },
  tower: { roof: '#463E76', wall: '#C7C1B8' },
  warehouse: { roof: '#7E5438', wall: '#D4C3AB' },
  outpost: { roof: '#B44D36', wall: '#EDE0CB' },
  lumber_mill: { roof: '#8F4E2E', wall: '#E2D0B6' },
  quarry: { roof: '#5A6170', wall: '#C8C3BA' },
  forge: { roof: '#4A386B', wall: '#9A948C' },
  barracks: { roof: '#9E2E32', wall: '#EBE2D2' },
  watchtower: { roof: '#B86A2E', wall: '#C9C2B6' },
  beacon: { roof: '#2E789E', wall: '#EAE5DA' },
};

function baseTileForBiome(biome: BiomeType, rng: number): TileType {
  switch (biome) {
    case 'desert':
      return rng < 0.72 ? TileType.SAND : TileType.DIRT;
    case 'urban':
      return rng < 0.25 ? TileType.PLAZA : rng < 0.75 ? TileType.GRASS : TileType.PARK_GRASS;
    case 'coastal':
      return rng < 0.22 ? TileType.SAND : TileType.GRASS;
    case 'alpine':
      return rng < 0.45 ? TileType.FOREST_FLOOR : TileType.GRASS;
    case 'tropical':
      return rng < 0.55 ? TileType.PARK_GRASS : TileType.GRASS;
    default:
      return rng < 0.28 ? TileType.PARK_GRASS : TileType.GRASS;
  }
}

function pointInPolygon(px: number, py: number, poly: Array<{ x: number; y: number }>): boolean {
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

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function distanceToPolygonEdge(px: number, py: number, poly: Array<{ x: number; y: number }>): number {
  let minD = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const d = distToSegment(px, py, poly[j].x, poly[j].y, poly[i].x, poly[i].y);
    if (d < minD) minD = d;
  }
  return minD;
}

interface ObstaclePoint {
  x: number;
  y: number;
  radius: number;
  kind: 'tree_oak' | 'tree_pine' | 'tree_palm' | 'thorn_tree' | 'rock';
}

interface BuildingFootprint {
  bx: number;
  by: number;
  bw: number;
  bh: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Evaluates a smooth Catmull-Rom curve across control points so roads flow organically.
 */
function expandSmoothWaypoints(scaled: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> {
  if (scaled.length <= 1) return scaled;
  if (scaled.length === 2) {
    const segLen = Math.hypot(scaled[1].x - scaled[0].x, scaled[1].y - scaled[0].y);
    const subSteps = Math.max(4, Math.min(24, Math.round(segLen / 2)));
    const out: Array<{ x: number; y: number }> = [];
    for (let s = 0; s <= subSteps; s++) {
      const t = s / subSteps;
      out.push({
        x: scaled[0].x + (scaled[1].x - scaled[0].x) * t,
        y: scaled[0].y + (scaled[1].y - scaled[0].y) * t,
      });
    }
    return out;
  }

  const out: Array<{ x: number; y: number }> = [scaled[0]];
  for (let i = 0; i < scaled.length - 1; i++) {
    const p0 = scaled[Math.max(0, i - 1)];
    const p1 = scaled[i];
    const p2 = scaled[i + 1];
    const p3 = scaled[Math.min(scaled.length - 1, i + 2)];
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const subSteps = Math.max(4, Math.min(20, Math.round(segLen / 2)));

    for (let s = 1; s <= subSteps; s++) {
      const t = s / subSteps;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push({ x, y });
    }
  }
  return out;
}

/**
 * Generates organic meandering intermediate control points that weave around trees and buildings,
 * avoiding rigid 90-degree straight lines.
 */
function buildOrganicControlPoints(
  pts: Array<{ x: number; y: number }>,
  obstacles: ObstaclePoint[],
  buildings: BuildingFootprint[],
  width: number,
  height: number,
  meanderAmp: number,
  seed: number
): Array<{ x: number; y: number }> {
  if (pts.length < 2) return pts;

  // Subdivide long spans so even 2-point roads weave organically
  const dense: Array<{ x: number; y: number }> = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const pieces = Math.max(1, Math.min(6, Math.floor(len / 9)));
    const nx = len > 0.01 ? -(b.y - a.y) / len : 0;
    const ny = len > 0.01 ? (b.x - a.x) / len : 0;

    for (let k = 1; k < pieces; k++) {
      const t = k / pieces;
      const bx = a.x + (b.x - a.x) * t;
      const by = a.y + (b.y - a.y) * t;
      const env = Math.sin(t * Math.PI); // zero shift at endpoints so intersections meet cleanly
      const phase = (hashCoord(i * 17 + k, seed, 607) - 0.5) * 2;
      const wave = Math.sin(t * Math.PI * 2 + seed * 0.7) * 0.65 + phase * 0.45;
      dense.push({
        x: clamp(bx + nx * wave * meanderAmp * env, 2, width - 3),
        y: clamp(by + ny * wave * meanderAmp * env, 2, height - 3),
      });
    }
    dense.push(b);
  }

  // Gently deflect intermediate points away from landmark trees, boulders, and building footprints
  for (let i = 1; i < dense.length - 1; i++) {
    let cx = dense[i].x;
    let cy = dense[i].y;

    for (const obs of obstacles) {
      const dx = cx - obs.x;
      const dy = cy - obs.y;
      const d = Math.hypot(dx, dy);
      const avoidR = obs.radius + 2.4;
      if (d > 0.05 && d < avoidR) {
        const push = ((avoidR - d) / avoidR) * 1.65;
        cx += (dx / d) * push;
        cy += (dy / d) * push;
      }
    }

    for (const b of buildings) {
      const centerBx = b.bx + b.bw / 2;
      const centerBy = b.by + b.bh / 2;
      const pad = 1.6;
      if (
        cx >= b.bx - pad &&
        cx <= b.bx + b.bw + pad &&
        cy >= b.by - pad &&
        cy <= b.by + b.bh + pad
      ) {
        const dx = cx - centerBx;
        const dy = cy - centerBy;
        const d = Math.hypot(dx, dy) || 1;
        cx += (dx / d) * 2.5;
        cy += (dy / d) * 2.5;
      }
    }

    dense[i].x = clamp(cx, 2, width - 3);
    dense[i].y = clamp(cy, 2, height - 3);
  }

  return dense;
}

/**
 * Stamps a smooth circular disc at (cx, cy) with fractional radius.
 */
function stampSmoothDisc(cx: number, cy: number, radius: number, cb: (tx: number, ty: number) => void): void {
  const rCeil = Math.ceil(radius);
  const rSq = radius * radius;
  const minX = Math.floor(cx - rCeil);
  const maxX = Math.ceil(cx + rCeil);
  const minY = Math.floor(cy - rCeil);
  const maxY = Math.ceil(cy + rCeil);
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const ox = tx + 0.5 - cx;
      const oy = ty + 0.5 - cy;
      if (ox * ox + oy * oy <= rSq) {
        cb(tx, ty);
      }
    }
  }
}

export function rasterizeSemanticBlueprint(
  bp: SemanticMapBlueprint,
  options: {
    id: string;
    lat: number;
    lng: number;
    scaleRatio: number;
    citations?: WorldData['citations'];
  }
): WorldData {
  const scaleRatio = Math.max(2, Math.min(50, Math.round(options.scaleRatio)));
  const { width, height } = getGridDimensionsForScale(scaleRatio);
  const tiles = new Array<number>(width * height);
  const elevation = new Array<number>(width * height).fill(0);
  const exteriorMask = new Uint8Array(width * height);

  // 1. Base terrain & biome scatter
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      tiles[idx] = baseTileForBiome(bp.biome, hashCoord(x, y, 42));
    }
  }

  // 1b. Optional Outer Real-World Administrative Polygon Boundary (Non-boxy & Freely Explorable!)
  const hasBoundary = Array.isArray(bp.outerBoundary) && bp.outerBoundary.length >= 3;
  let administrativeBoundary: Array<{ x: number; y: number }> | undefined;
  if (hasBoundary && bp.outerBoundary) {
    const poly = bp.outerBoundary.map((p) => ({
      x: (p.x / 100) * width,
      y: (p.y / 100) * height,
    }));
    administrativeBoundary = poly;
    const bay = bp.bayAnchor
      ? { x: (bp.bayAnchor.x / 100) * width, y: (bp.bayAnchor.y / 100) * height }
      : { x: width * 0.78, y: height * 0.62 };
    const mode = bp.exteriorMode || 'open_countryside';

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const px = x + 0.5;
        const py = y + 0.5;
        const inside = pointInPolygon(px, py, poly);
        const edgeDist = distanceToPolygonEdge(px, py, poly);
        const wobble = (hashCoord(x, y, 701) - 0.5) * 1.3;

        if (!inside) {
          const isBaySide =
            mode === 'island_ocean' ||
            (mode === 'coast_and_mountains' &&
              (Math.hypot(px - bay.x, py - bay.y) < width * 0.34 ||
                (px > bay.x - width * 0.14 && py > bay.y - height * 0.16)));

          if (isBaySide) {
            exteriorMask[idx] = 1;
            tiles[idx] = edgeDist + wobble < 2.6 ? TileType.WATER_SHALLOW : TileType.WATER_DEEP;
            elevation[idx] = 0;
          } else if (mode === 'mountain_valley') {
            // Mountain valley outer ring: mostly traversable foothills & forest with distant ridge peaks
            if (edgeDist > 8 && hashCoord(x, y, 733) > 0.45) {
              exteriorMask[idx] = 1;
              tiles[idx] = TileType.CLIFF;
              elevation[idx] = 2;
            } else {
              tiles[idx] = hashCoord(x, y, 739) < 0.65 ? TileType.FOREST_FLOOR : TileType.GRASS;
              elevation[idx] = edgeDist > 4 ? 1 : 0;
            }
          } else {
            // open_countryside / inland administrative boundary: open rural countryside, woods & fields outside border so user can explore & customize freely!
            const rOut = hashCoord(x, y, 743);
            tiles[idx] =
              rOut < 0.44
                ? TileType.FOREST_FLOOR
                : rOut < 0.64
                ? TileType.FARMLAND
                : rOut < 0.78
                ? TileType.PARK_GRASS
                : TileType.GRASS;
            elevation[idx] = 0;
          }
        } else if (edgeDist < 2.2) {
          const isBayEdge =
            mode === 'island_ocean' ||
            (mode === 'coast_and_mountains' &&
              (Math.hypot(px - bay.x, py - bay.y) < width * 0.34 ||
                (px > bay.x - width * 0.14 && py > bay.y - height * 0.16)));
          if (isBayEdge && edgeDist + wobble < 1.65) {
            tiles[idx] = TileType.SAND;
          } else if (!isBayEdge && tiles[idx] === TileType.GRASS && hashCoord(x, y, 751) < 0.4) {
            tiles[idx] = TileType.PARK_GRASS;
          }
        }
      }
    }
  }

  // 2. Elevation hills
  for (const hill of bp.elevationHills || []) {
    const hx = Math.round((hill.x / 100) * (width - 1));
    const hy = Math.round((hill.y / 100) * (height - 1));
    const rad = Math.max(4, Math.round((hill.radius / 100) * width));
    const lvl = Math.max(1, Math.min(3, Math.round(hill.level)));
    for (let y = Math.max(0, hy - rad); y <= Math.min(height - 1, hy + rad); y++) {
      for (let x = Math.max(0, hx - rad); x <= Math.min(width - 1, hx + rad); x++) {
        const idx = y * width + x;
        if (exteriorMask[idx]) continue;
        const dist = Math.hypot(x - hx, y - hy);
        if (dist <= rad) {
          const falloff = Math.max(1, Math.round(lvl * (1 - dist / (rad + 1))));
          elevation[idx] = Math.max(elevation[idx], falloff);
          if (falloff >= 3) {
            tiles[idx] = TileType.CLIFF;
          }
        }
      }
    }
  }

  // 3. Semantic zones (arbitrary polygons OR softly-rounded superellipses)
  const plazaCenters: Array<{ x: number; y: number }> = [];
  const zoneLabels: WorldZoneLabel[] = [];
  for (const zone of bp.zones || []) {
    const applyZoneTile = (x: number, y: number, edgeDist: number) => {
      const idx = y * width + x;
      if (exteriorMask[idx] && zone.kind !== 'water') return;

      if (zone.kind === 'water') {
        tiles[idx] = edgeDist <= 1.8 ? TileType.WATER_SHALLOW : TileType.WATER_DEEP;
        elevation[idx] = 0;
      } else if (zone.kind === 'pond') {
        tiles[idx] = edgeDist <= 1.2 ? TileType.WATER_SHALLOW : TileType.WATER_DEEP;
        elevation[idx] = 0;
      } else if (zone.kind === 'park') {
        tiles[idx] = TileType.PARK_GRASS;
      } else if (zone.kind === 'orchard') {
        tiles[idx] = TileType.PARK_GRASS;
      } else if (zone.kind === 'sports_field') {
        tiles[idx] = edgeDist <= 1.15 ? TileType.PLAZA : TileType.PARK_GRASS;
      } else if (zone.kind === 'forest') {
        tiles[idx] = TileType.FOREST_FLOOR;
      } else if (zone.kind === 'farmland') {
        tiles[idx] = TileType.FARMLAND;
      } else if (zone.kind === 'rice_paddy') {
        tiles[idx] = TileType.RICE_PADDY;
      } else if (zone.kind === 'housing_district') {
        const r = hashCoord(x, y, 509);
        tiles[idx] = r < 0.45 ? TileType.PARK_GRASS : r < 0.8 ? TileType.GRASS : TileType.SIDEWALK;
      } else if (zone.kind === 'market_district') {
        const r = hashCoord(x, y, 521);
        tiles[idx] = r < 0.6 ? TileType.PLAZA : TileType.ROAD_COBBLE;
      } else if (zone.kind === 'public_district' || zone.kind === 'worship_district') {
        const r = hashCoord(x, y, 523);
        tiles[idx] = r < 0.58 ? TileType.PLAZA : TileType.PARK_GRASS;
      } else if (zone.kind === 'urban_district') {
        const r = hashCoord(x, y, 503);
        tiles[idx] = r < 0.52 ? TileType.SIDEWALK : r < 0.78 ? TileType.PLAZA : TileType.PARK_GRASS;
      } else if (zone.kind === 'plaza') {
        tiles[idx] = TileType.PLAZA;
      } else if (zone.kind === 'sand') {
        tiles[idx] = TileType.SAND;
      } else if (zone.kind === 'cliff') {
        tiles[idx] = TileType.CLIFF;
        elevation[idx] = Math.max(elevation[idx], 2);
      }
    };

    const recordZoneLabel = (cxTile: number, cyTile: number) => {
      const labelKindMap: Partial<Record<typeof zone.kind, WorldZoneLabel['kind']>> = {
        forest: 'forest',
        farmland: 'farmland',
        rice_paddy: 'rice_paddy',
        park: 'park',
        orchard: 'orchard',
        sports_field: 'sports',
        pond: 'water',
        water: zone.label ? 'water' : undefined,
        housing_district: 'housing',
        market_district: 'market',
        public_district: 'public',
        worship_district: 'worship',
        plaza: 'public',
      };
      const mapped = labelKindMap[zone.kind];
      if (!mapped) return;
      const defaultNameMap: Record<WorldZoneLabel['kind'], string> = {
        forest: 'Kawasan Hutan',
        farmland: 'Ladang Tani',
        rice_paddy: 'Area Sawah',
        park: 'Taman Hijau',
        orchard: 'Kebun Buah',
        sports: 'Lapangan Olahraga',
        water: zone.kind === 'pond' ? 'Kolam / Embung' : 'Perairan / Sungai',
        housing: 'Perumahan',
        market: 'Kawasan Pasar',
        public: 'Fasilitas Umum',
        worship: 'Area Ibadah',
      };
      zoneLabels.push({
        x: Math.round(clamp(cxTile, 3, width - 4)),
        y: Math.round(clamp(cyTile, 3, height - 4)),
        name: zone.label || defaultNameMap[mapped],
        kind: mapped,
      });
    };

    if (Array.isArray(zone.polygon) && zone.polygon.length >= 3) {
      const poly = zone.polygon.map((p) => ({
        x: (p.x / 100) * width,
        y: (p.y / 100) * height,
      }));
      let minX = width;
      let maxX = 0;
      let minY = height;
      let maxY = 0;
      let sumX = 0;
      let sumY = 0;
      for (const pt of poly) {
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
        sumX += pt.x;
        sumY += pt.y;
      }
      const centroidX = sumX / poly.length;
      const centroidY = sumY / poly.length;
      if (zone.kind === 'plaza' || zone.kind === 'market_district') {
        plazaCenters.push({ x: centroidX, y: centroidY });
      }
      recordZoneLabel(centroidX, centroidY);
      for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(height - 1, Math.ceil(maxY)); y++) {
        for (let x = Math.max(0, Math.floor(minX)); x <= Math.min(width - 1, Math.ceil(maxX)); x++) {
          const px = x + 0.5;
          const py = y + 0.5;
          if (pointInPolygon(px, py, poly)) {
            applyZoneTile(x, y, distanceToPolygonEdge(px, py, poly));
          }
        }
      }
      continue;
    }

    const zx = Math.max(0, Math.round((zone.x / 100) * width));
    const zy = Math.max(0, Math.round((zone.y / 100) * height));
    const zw = Math.max(2, Math.round((zone.w / 100) * width));
    const zh = Math.max(2, Math.round((zone.h / 100) * height));
    const cx = zx + zw / 2;
    const cy = zy + zh / 2;
    if (zone.kind === 'plaza' || zone.kind === 'market_district') {
      plazaCenters.push({ x: cx, y: cy });
    }
    recordZoneLabel(cx, cy);
    const cornerRadius = Math.min(zw, zh) * 0.34;

    for (let y = zy; y < Math.min(height, zy + zh); y++) {
      for (let x = zx; x < Math.min(width, zx + zw); x++) {
        const dx = Math.max(0, Math.abs(x + 0.5 - cx) - (zw / 2 - cornerRadius));
        const dy = Math.max(0, Math.abs(y + 0.5 - cy) - (zh / 2 - cornerRadius));
        if (dx * dx + dy * dy > cornerRadius * cornerRadius) continue;
        const edgeDist = Math.min(x - zx, y - zy, zx + zw - 1 - x, zy + zh - 1 - y);
        applyZoneTile(x, y, edgeDist);
      }
    }
  }

  // 3b. Pre-compute planned building footprints & landmark trees/boulders so paths weave around them
  const scaleFactor = scaleRatio <= 4 ? 1.35 : scaleRatio <= 12 ? 1.05 : 0.85;
  const plannedBuildings: BuildingFootprint[] = (bp.buildings || []).map((sb) => {
    const bw = Math.max(2, Math.min(11, Math.round((sb.w / 100) * width * scaleFactor)));
    const bh = Math.max(2, Math.min(11, Math.round((sb.h / 100) * height * scaleFactor)));
    const bx = Math.max(2, Math.min(width - bw - 2, Math.round((sb.x / 100) * width)));
    const by = Math.max(2, Math.min(height - bh - 2, Math.round((sb.y / 100) * height)));
    return { bx, by, bw, bh };
  });

  const spawnPx = bp.spawnHint ? (bp.spawnHint.x / 100) * (width - 1) : width / 2;
  const spawnPy = bp.spawnHint ? (bp.spawnHint.y / 100) * (height - 1) : height / 2;

  const plannedObstacles: ObstaclePoint[] = [];
  const groveStep = scaleRatio <= 6 ? 5 : 4;
  for (let gy = 4; gy < height - 4; gy += groveStep) {
    for (let gx = 4; gx < width - 4; gx += groveStep) {
      const tx = gx + Math.floor(hashCoord(gx, gy, 811) * (groveStep - 1));
      const ty = gy + Math.floor(hashCoord(gx, gy, 823) * (groveStep - 1));
      if (tx < 3 || ty < 3 || tx >= width - 3 || ty >= height - 3) continue;
      const idx = ty * width + tx;
      if (exteriorMask[idx]) continue;
      const t = tiles[idx];
      if (t !== TileType.GRASS && t !== TileType.PARK_GRASS && t !== TileType.FOREST_FLOOR) continue;
      if (Math.hypot(tx - spawnPx, ty - spawnPy) < 4) continue;

      const insideBuilding = plannedBuildings.some(
        (b) => tx >= b.bx - 2 && tx <= b.bx + b.bw + 2 && ty >= b.by - 2 && ty <= b.by + b.bh + 3
      );
      if (insideBuilding) continue;

      const r = hashCoord(tx, ty, 857);
      const densityThreshold =
        t === TileType.FOREST_FLOOR ? 0.55 : t === TileType.PARK_GRASS ? 0.42 : 0.28;
      if (r < densityThreshold * clamp((bp.treeDensity ?? 35) / 50, 0.45, 1.5)) {
        const kind: ObstaclePoint['kind'] =
          r < 0.04
            ? 'rock'
            : bp.biome === 'coastal' || bp.biome === 'tropical'
            ? 'tree_palm'
            : bp.biome === 'alpine' || t === TileType.FOREST_FLOOR
            ? 'tree_pine'
            : r > 0.22
            ? 'tree_pine'
            : 'tree_oak';
        plannedObstacles.push({
          x: tx + 0.5,
          y: ty + 0.5,
          radius: kind === 'rock' ? 1.1 : 1.45,
          kind,
        });
      }
    }
  }

  // 4. Organic Winding Roads with Dynamic Width (narrow near trees, wide at intersections & plazas)
  const detailBoost = scaleRatio <= 5 ? 1.05 : scaleRatio <= 15 ? 0.5 : 0;
  const intersectionHubs: Array<{ x: number; y: number }> = [...plazaCenters];
  const allEndpoints: Array<{ x: number; y: number }> = [];
  for (const r of bp.roads || []) {
    const pts =
      Array.isArray(r.waypoints) && r.waypoints.length >= 2
        ? r.waypoints
        : [
            { x: r.x1, y: r.y1 },
            { x: r.x2, y: r.y2 },
          ];
    for (const p of pts) {
      allEndpoints.push({
        x: (p.x / 100) * (width - 1),
        y: (p.y / 100) * (height - 1),
      });
    }
  }
  for (let i = 0; i < allEndpoints.length; i++) {
    for (let j = i + 1; j < allEndpoints.length; j++) {
      if (Math.hypot(allEndpoints[i].x - allEndpoints[j].x, allEndpoints[i].y - allEndpoints[j].y) < 5) {
        intersectionHubs.push({
          x: (allEndpoints[i].x + allEndpoints[j].x) * 0.5,
          y: (allEndpoints[i].y + allEndpoints[j].y) * 0.5,
        });
      }
    }
  }

  const roadSpinePoints: Array<{ x: number; y: number }> = [];

  const paintDynamicSpline = (
    smoothPts: Array<{ x: number; y: number }>,
    baseRadius: number,
    kind: 'highway' | 'street' | 'alley' | 'bridge',
    seed: number,
    addSidewalk: boolean
  ) => {
    let arcAccum = 0;
    for (let i = 0; i < smoothPts.length; i++) {
      const pt = smoothPts[i];
      if (i > 0) {
        arcAccum += Math.hypot(pt.x - smoothPts[i - 1].x, pt.y - smoothPts[i - 1].y);
      }
      roadSpinePoints.push(pt);

      // Tree/rock narrowing factor (0.72 .. 1.0)
      let minObsDist = 99;
      for (const obs of plannedObstacles) {
        const d = Math.hypot(pt.x - obs.x, pt.y - obs.y);
        if (d < minObsDist) minObsDist = d;
      }
      const treeTighten = minObsDist < 4.5 ? 0.72 + 0.28 * smoothstep(1.6, 4.5, minObsDist) : 1.0;

      // Intersection & plaza widening flare (+0 .. +0.85 tiles)
      let minHubDist = 99;
      for (const hub of intersectionHubs) {
        const d = Math.hypot(pt.x - hub.x, pt.y - hub.y);
        if (d < minHubDist) minHubDist = d;
      }
      const hubFlare = minHubDist < 6.0 ? (1 - smoothstep(0.5, 6.0, minHubDist)) * 0.78 : 0;

      // Subtle organic width breathing
      const breath = 1 + Math.sin(arcAccum * 0.45 + seed) * 0.11;
      const localRadius = clamp(baseRadius * treeTighten * breath + hubFlare, 0.72, baseRadius + 1.1);

      if (addSidewalk) {
        stampSmoothDisc(pt.x, pt.y, localRadius + 0.85, (tx, ty) => {
          if (tx >= 0 && tx < width && ty >= 0 && ty < height) {
            const idx = ty * width + tx;
            if (exteriorMask[idx]) return;
            const cur = tiles[idx];
            if (
              cur !== TileType.WATER_DEEP &&
              cur !== TileType.WATER_SHALLOW &&
              cur !== TileType.ROAD_ASPHALT &&
              cur !== TileType.ROAD_COBBLE
            ) {
              tiles[idx] = TileType.SIDEWALK;
            }
          }
        });
      }

      stampSmoothDisc(pt.x, pt.y, localRadius, (tx, ty) => {
        if (tx >= 0 && tx < width && ty >= 0 && ty < height) {
          const idx = ty * width + tx;
          if (exteriorMask[idx] && tiles[idx] === TileType.CLIFF) return;
          const isWater = tiles[idx] === TileType.WATER_DEEP || tiles[idx] === TileType.WATER_SHALLOW;
          if (isWater || kind === 'bridge') {
            tiles[idx] = TileType.ROAD_COBBLE;
          } else if (kind === 'alley') {
            tiles[idx] = TileType.DIRT;
          } else if (kind === 'street') {
            tiles[idx] = TileType.ROAD_COBBLE;
          } else {
            tiles[idx] = TileType.ROAD_ASPHALT;
          }
          elevation[idx] = 0;
        }
      });
    }
  };

  const trafficRoutes: WorldTrafficRoute[] = [];

  for (let rIdx = 0; rIdx < (bp.roads || []).length; rIdx++) {
    const road = bp.roads[rIdx];
    const baseRadius =
      road.kind === 'highway'
        ? 1.6 + detailBoost
        : road.kind === 'street'
        ? 1.15 + detailBoost * 0.45
        : 0.92;

    const rawPts = (
      Array.isArray(road.waypoints) && road.waypoints.length >= 2
        ? road.waypoints
        : [
            { x: road.x1, y: road.y1 },
            { x: road.x2, y: road.y2 },
          ]
    ).map((p) => ({
      x: (p.x / 100) * (width - 1),
      y: (p.y / 100) * (height - 1),
    }));

    const meanderAmp = road.kind === 'highway' ? 1.4 : road.kind === 'street' ? 2.2 : 2.9;
    const organicPts = buildOrganicControlPoints(
      rawPts,
      plannedObstacles,
      plannedBuildings,
      width,
      height,
      meanderAmp,
      rIdx + 1
    );
    const smoothPts = expandSmoothWaypoints(organicPts);
    paintDynamicSpline(smoothPts, baseRadius, road.kind, rIdx * 3.1, road.kind !== 'alley' && scaleRatio <= 12);

    if (smoothPts.length >= 2) {
      const sampled: Array<{ x: number; y: number }> = [];
      for (let i = 0; i < smoothPts.length; i += 2) {
        sampled.push({
          x: Math.round(smoothPts[i].x * 10) / 10,
          y: Math.round(smoothPts[i].y * 10) / 10,
        });
      }
      const last = smoothPts[smoothPts.length - 1];
      if (sampled[sampled.length - 1]?.x !== last.x || sampled[sampled.length - 1]?.y !== last.y) {
        sampled.push({ x: Math.round(last.x * 10) / 10, y: Math.round(last.y * 10) / 10 });
      }
      trafficRoutes.push({
        kind: road.kind,
        trafficDensity:
          road.trafficDensity ||
          (road.kind === 'highway' ? 'high' : road.kind === 'street' ? 'medium' : 'low'),
        name: road.name,
        points: sampled,
      });
    }
  }

  // Helper to check overlap with water/roads/exterior + spiral nudging so real buildings don't silently drop
  const occupied = new Uint8Array(width * height);
  const buildings: WorldBuilding[] = [];
  const buildingSources = new Map<string, WorldFeatureEntry['source']>();

  const canPlaceFootprint = (cx: number, cy: number, cw: number, ch: number): boolean => {
    if (cx < 2 || cy < 2 || cx + cw > width - 2 || cy + ch > height - 2) return false;
    for (let y = cy; y < cy + ch; y++) {
      for (let x = cx; x < cx + cw; x++) {
        const idx = y * width + x;
        const t = tiles[idx];
        if (
          occupied[idx] ||
          exteriorMask[idx] ||
          t === TileType.WATER_DEEP ||
          t === TileType.WATER_SHALLOW ||
          t === TileType.CLIFF ||
          t === TileType.ROAD_ASPHALT ||
          t === TileType.ROAD_COBBLE
        ) {
          return false;
        }
      }
    }
    return true;
  };

  const findNearestBuildingSlot = (
    targetX: number,
    targetY: number,
    initW: number,
    initH: number
  ): { bx: number; by: number; bw: number; bh: number } | null => {
    const sizeCandidates: Array<[number, number]> = [[initW, initH]];
    if (initW > 2 || initH > 2) {
      sizeCandidates.push([Math.max(2, initW - 1), Math.max(2, initH - 1)]);
    }
    for (const [cw, ch] of sizeCandidates) {
      const maxR = cw === initW ? 6 : 4;
      for (let r = 0; r <= maxR; r++) {
        if (r === 0) {
          if (canPlaceFootprint(targetX, targetY, cw, ch)) {
            return { bx: targetX, by: targetY, bw: cw, bh: ch };
          }
          continue;
        }
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const cx = targetX + dx;
            const cy = targetY + dy;
            if (canPlaceFootprint(cx, cy, cw, ch)) {
              return { bx: cx, by: cy, bw: cw, bh: ch };
            }
          }
        }
      }
    }
    return null;
  };

  for (let i = 0; i < (bp.buildings || []).length; i++) {
    const sb = bp.buildings[i];
    const planned = plannedBuildings[i];
    const slot = findNearestBuildingSlot(planned.bx, planned.by, planned.bw, planned.bh);
    if (!slot) continue;

    const { bx, by, bw, bh } = slot;
    for (let y = by; y < by + bh; y++) {
      for (let x = bx; x < bx + bw; x++) {
        occupied[y * width + x] = 1;
        tiles[y * width + x] = TileType.PLAZA;
      }
    }
    if (sb.style === 'house' || sb.style === 'civic' || sb.style === 'outpost' || sb.style === 'lumber_mill') {
      for (let y = Math.max(1, by - 1); y < Math.min(height - 1, by + bh + 2); y++) {
        for (let x = Math.max(1, bx - 1); x < Math.min(width - 1, bx + bw + 1); x++) {
          const idx = y * width + x;
          if (!occupied[idx] && tiles[idx] === TileType.PLAZA) {
            tiles[idx] = TileType.PARK_GRASS;
          }
        }
      }
    }

    const palette = STYLE_PALETTE[sb.style] || STYLE_PALETTE.commercial;
    const category = inferBuildingCategory({ category: sb.category, style: sb.style, name: sb.label });
    const bId = `bld_${i}_${bx}_${by}`;
    if (sb.source) buildingSources.set(bId, sb.source);
    buildings.push({
      id: bId,
      x: bx,
      y: by,
      w: bw,
      h: bh,
      heightLevels: Math.max(1, Math.min(4, Math.round(sb.stories || 2))),
      style: sb.style,
      category,
      name: sb.label || `Structure ${i + 1}`,
      roofColor: palette.roof,
      wallColor: palette.wall,
      hp: 240,
      maxHp: 240,
    });
  }

  // 4b. Connect every building doorway with organic meandering footpaths to nearest road/neighboring building
  const doorwayPoints: Array<{ x: number; y: number; bId: string }> = buildings.map((b) => ({
    x: b.x + b.w / 2,
    y: b.y + b.h + 1.5,
    bId: b.id,
  }));

  for (let i = 0; i < doorwayPoints.length; i++) {
    const door = doorwayPoints[i];
    // Add doorway as minor flare hub so paths widen softly at cottage entrances
    intersectionHubs.push({ x: door.x, y: door.y });

    // Connect doorway to nearest existing road spine point within 26 tiles
    let bestRoadPt: { x: number; y: number } | null = null;
    let bestDist = 26;
    for (let s = 0; s < roadSpinePoints.length; s += 2) {
      const rp = roadSpinePoints[s];
      const d = Math.hypot(rp.x - door.x, rp.y - door.y);
      if (d > 2.2 && d < bestDist) {
        bestDist = d;
        bestRoadPt = rp;
      }
    }

    if (bestRoadPt) {
      const connectorPts = buildOrganicControlPoints(
        [
          { x: door.x, y: door.y },
          { x: bestRoadPt.x, y: bestRoadPt.y },
        ],
        plannedObstacles,
        buildings.map((b) => ({ bx: b.x, by: b.y, bw: b.w, bh: b.h })),
        width,
        height,
        1.8,
        100 + i
      );
      const smoothConn = expandSmoothWaypoints(connectorPts);
      paintDynamicSpline(smoothConn, 0.88, 'alley', 50 + i, false);
    }

    // Also link nearby building pairs directly with a cozy curving path
    if (i + 1 < doorwayPoints.length) {
      const other = doorwayPoints[i + 1];
      const dDoor = Math.hypot(other.x - door.x, other.y - door.y);
      if (dDoor > 6 && dDoor < 32) {
        const pairPts = buildOrganicControlPoints(
          [
            { x: door.x, y: door.y },
            { x: other.x, y: other.y },
          ],
          plannedObstacles,
          buildings.map((b) => ({ bx: b.x, by: b.y, bw: b.w, bh: b.h })),
          width,
          height,
          2.4,
          200 + i
        );
        const smoothPair = expandSmoothWaypoints(pairPts);
        paintDynamicSpline(smoothPair, 0.82, 'alley', 80 + i, false);
      }
    }
  }

  // 5. Storybook Props: Landmark Obstacle Groves + Yard Stepping Stones, Fences, Barrels, Trees, Wildflowers
  const props: WorldProp[] = [];
  const canPlaceYardProp = (tx: number, ty: number): boolean => {
    if (tx < 2 || ty < 2 || tx >= width - 2 || ty >= height - 2) return false;
    const idx = ty * width + tx;
    if (occupied[idx] || exteriorMask[idx]) return false;
    const t = tiles[idx];
    return (
      t !== TileType.WATER_DEEP &&
      t !== TileType.WATER_SHALLOW &&
      t !== TileType.ROAD_ASPHALT &&
      t !== TileType.ROAD_COBBLE &&
      t !== TileType.DIRT &&
      t !== TileType.CLIFF
    );
  };

  // Plant landmark trees/boulders first right alongside the curved paths that wove around them
  for (let i = 0; i < plannedObstacles.length; i++) {
    const obs = plannedObstacles[i];
    const tx = Math.floor(obs.x);
    const ty = Math.floor(obs.y);
    if (!canPlaceYardProp(tx, ty)) continue;
    const idx = ty * width + tx;
    occupied[idx] = 1;
    props.push({
      id: `grove_${i}_${tx}_${ty}`,
      x: tx,
      y: ty,
      type: obs.kind,
      hp: obs.kind === 'rock' ? 55 : 45,
      maxHp: obs.kind === 'rock' ? 55 : 45,
      resourceYield: obs.kind === 'rock' ? { stone: 5 } : { wood: 5, food: 1 },
    });
  }

  for (const b of buildings) {
    const doorX = Math.floor(b.x + b.w / 2);
    const frontY = b.y + b.h;
    for (let step = 0; step < 2; step++) {
      const sy = frontY + step;
      if (sy >= 2 && sy < height - 2 && !occupied[sy * width + doorX] && !exteriorMask[sy * width + doorX]) {
        occupied[sy * width + doorX] = 1;
        props.push({
          id: `step_${b.id}_${step}`,
          x: doorX,
          y: sy,
          type: 'stepping_stone',
          hp: 40,
          maxHp: 40,
          resourceYield: { stone: 2 },
        });
      }
    }

    const crateX = b.x + b.w;
    const crateY = b.y + b.h - 1;
    if (canPlaceYardProp(crateX, crateY)) {
      occupied[crateY * width + crateX] = 1;
      props.push({
        id: `crate_${b.id}`,
        x: crateX,
        y: crateY,
        type: b.style === 'house' || b.style === 'commercial' ? 'barrel' : 'crate',
        hp: 35,
        maxHp: 35,
        resourceYield: { wood: 3, food: 2 },
      });
    }
    const leftSideX = b.x - 1;
    if (canPlaceYardProp(leftSideX, frontY - 1)) {
      occupied[(frontY - 1) * width + leftSideX] = 1;
      props.push({
        id: `side_${b.id}`,
        x: leftSideX,
        y: frontY - 1,
        type: b.style === 'warehouse' || b.style === 'commercial' ? 'crate' : 'barrel',
        hp: 35,
        maxHp: 35,
        resourceYield: { wood: 3, food: 1 },
      });
    }

    const fenceY = frontY + 1;
    for (let fx = b.x - 1; fx <= b.x + b.w; fx++) {
      if (Math.abs(fx - doorX) <= 1) continue;
      if (canPlaceYardProp(fx, fenceY) && hashCoord(fx, fenceY, 313) > 0.28) {
        occupied[fenceY * width + fx] = 1;
        props.push({
          id: `fence_${b.id}_${fx}`,
          x: fx,
          y: fenceY,
          type: 'fence',
          hp: 35,
          maxHp: 35,
          resourceYield: { wood: 2 },
        });
      }
    }
  }

  const treeChance = Math.max(0.03, Math.min(0.24, (bp.treeDensity ?? 35) / 280));

  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const idx = y * width + x;
      if (occupied[idx] || exteriorMask[idx]) continue;
      const t = tiles[idx];
      const rng = hashCoord(x, y, 991);

      if (t === TileType.SIDEWALK && x % 7 === 0 && y % 7 === 0) {
        occupied[idx] = 1;
        props.push({
          id: `lamp_${x}_${y}`,
          x,
          y,
          type: 'streetlamp',
          hp: 60,
          maxHp: 60,
          resourceYield: { iron: 2, crystal: 1 },
        });
        continue;
      }

      if (t === TileType.PLAZA && x % 11 === 0 && y % 11 === 0) {
        occupied[idx] = 1;
        const plazaProp =
          rng > 0.78
            ? 'fountain'
            : rng > 0.56
            ? 'market_stall'
            : rng > 0.36
            ? 'vendor_counter'
            : 'bench';
        props.push({
          id: `plaza_${x}_${y}`,
          x,
          y,
          type: plazaProp,
          hp: 65,
          maxHp: 65,
          resourceYield: { stone: 3, food: 2 },
        });
        continue;
      }

      if (t === TileType.PARK_GRASS || t === TileType.GRASS || t === TileType.FOREST_FLOOR) {
        const effectiveChance =
          t === TileType.FOREST_FLOOR
            ? treeChance * 1.45
            : t === TileType.PARK_GRASS
            ? treeChance * 1.15
            : treeChance;
        if (rng < effectiveChance) {
          occupied[idx] = 1;
          const treeType =
            bp.biome === 'coastal' || bp.biome === 'tropical'
              ? rng < effectiveChance * 0.65
                ? 'tree_palm'
                : 'tree_oak'
              : bp.biome === 'alpine' || t === TileType.FOREST_FLOOR
              ? rng < effectiveChance * 0.16
                ? 'thorn_tree'
                : 'tree_pine'
              : rng < effectiveChance * 0.38
              ? 'tree_pine'
              : rng < effectiveChance * 0.45
              ? 'thorn_tree'
              : 'tree_oak';
          props.push({
            id: `tree_${x}_${y}`,
            x,
            y,
            type: treeType,
            hp: 45,
            maxHp: 45,
            resourceYield: { wood: 5, food: 1 },
          });
        } else if (rng < effectiveChance + 0.018) {
          occupied[idx] = 1;
          const isOre = rng > effectiveChance + 0.012;
          const isCrystal = rng > effectiveChance + 0.0165;
          props.push({
            id: `node_${x}_${y}`,
            x,
            y,
            type: isCrystal ? 'crystal_node' : isOre ? 'iron_ore' : 'rock',
            hp: isCrystal ? 75 : 55,
            maxHp: isCrystal ? 75 : 55,
            resourceYield: isCrystal
              ? { crystal: 3, stone: 2 }
              : isOre
              ? { iron: 4, stone: 2 }
              : { stone: 5 },
          });
        } else if (rng < effectiveChance + 0.038) {
          occupied[idx] = 1;
          props.push({
            id: `bush_${x}_${y}`,
            x,
            y,
            type: 'bush',
            hp: 20,
            maxHp: 20,
            resourceYield: { wood: 1, food: 2 },
          });
        } else if (rng < effectiveChance + 0.1) {
          occupied[idx] = 1;
          props.push({
            id: `flower_${x}_${y}`,
            x,
            y,
            type: 'wildflower',
            hp: 10,
            maxHp: 10,
            resourceYield: { food: 1 },
          });
        }
      }
    }
  }

  // 5b. Place explicit real-world non-building objects & landmarks from bp.objects[]
  const placedObjects: Array<{
    id: string;
    name: string;
    kind: SemanticObjectKind;
    x: number;
    y: number;
    source?: WorldFeatureEntry['source'];
  }> = [];

  const objectKindToProp: Record<SemanticObjectKind, PropType> = {
    bridge: 'bridge_deck',
    pond: 'pond_basin',
    sports_field: 'sports_field',
    monument: 'monument',
    rice_hut: 'rice_hut',
    orchard: 'orchard_tree',
    pier: 'pier_dock',
    market_stall: 'market_stall',
    fountain: 'fountain',
    park_bench: 'bench',
  };

  const objectDefaultName: Record<SemanticObjectKind, string> = {
    bridge: 'Jembatan',
    pond: 'Kolam / Embung',
    sports_field: 'Lapangan Olahraga',
    monument: 'Tugu / Monumen',
    rice_hut: 'Gubuk Sawah',
    orchard: 'Kebun Buah',
    pier: 'Dermaga',
    market_stall: 'Lapak Pasar',
    fountain: 'Air Mancur',
    park_bench: 'Bangku Taman',
  };

  for (let oIdx = 0; oIdx < (bp.objects || []).length; oIdx++) {
    const obj = bp.objects![oIdx];
    const baseTx = Math.round(clamp((obj.x / 100) * (width - 1), 3, width - 4));
    const baseTy = Math.round(clamp((obj.y / 100) * (height - 1), 3, height - 4));
    const allowWater = obj.kind === 'bridge' || obj.kind === 'pier' || obj.kind === 'pond';

    let chosenX = -1;
    let chosenY = -1;
    spiralObj: for (let r = 0; r <= 4; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (r > 0 && Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const tx = baseTx + dx;
          const ty = baseTy + dy;
          if (tx < 2 || ty < 2 || tx >= width - 2 || ty >= height - 2) continue;
          const idx = ty * width + tx;
          if (occupied[idx] || exteriorMask[idx]) continue;
          const t = tiles[idx];
          if (!allowWater && (t === TileType.WATER_DEEP || t === TileType.WATER_SHALLOW || t === TileType.CLIFF)) {
            continue;
          }
          chosenX = tx;
          chosenY = ty;
          break spiralObj;
        }
      }
    }

    if (chosenX === -1) continue;
    const idx = chosenY * width + chosenX;
    occupied[idx] = 1;

    if (obj.kind === 'pond') {
      stampSmoothDisc(chosenX + 0.5, chosenY + 0.5, 1.8, (px, py) => {
        if (px >= 1 && py >= 1 && px < width - 1 && py < height - 1 && !occupied[py * width + px]) {
          tiles[py * width + px] = TileType.WATER_SHALLOW;
        }
      });
    } else if (obj.kind === 'bridge') {
      for (let dx = -1; dx <= 1; dx++) {
        const bx = clamp(chosenX + dx, 1, width - 2);
        tiles[chosenY * width + bx] = TileType.ROAD_COBBLE;
      }
    } else if (obj.kind === 'sports_field') {
      stampSmoothDisc(chosenX + 0.5, chosenY + 0.5, 2.2, (px, py) => {
        if (px >= 1 && py >= 1 && px < width - 1 && py < height - 1 && !occupied[py * width + px]) {
          tiles[py * width + px] = TileType.PARK_GRASS;
        }
      });
    }

    const propType = objectKindToProp[obj.kind] || 'monument';
    const propId = `obj_${oIdx}_${chosenX}_${chosenY}`;
    props.push({
      id: propId,
      x: chosenX,
      y: chosenY,
      type: propType,
      hp: 80,
      maxHp: 80,
      resourceYield: obj.kind === 'orchard' ? { food: 4, wood: 2 } : { stone: 3 },
    });

    placedObjects.push({
      id: propId,
      name: (obj.label || objectDefaultName[obj.kind] || 'Objek Peta').slice(0, 44),
      kind: obj.kind,
      x: chosenX,
      y: chosenY,
      source: obj.source,
    });
  }

  // Auto-accentuate rice paddy & orchard zones with scenic rice_huts / orchard_trees if sparse
  for (let zi = 0; zi < zoneLabels.length; zi++) {
    const zl = zoneLabels[zi];
    if (zl.kind !== 'rice_paddy' && zl.kind !== 'orchard') continue;
    const tx = clamp(zl.x + 1, 2, width - 3);
    const ty = clamp(zl.y + 1, 2, height - 3);
    const idx = ty * width + tx;
    if (!occupied[idx] && !exteriorMask[idx] && tiles[idx] !== TileType.WATER_DEEP) {
      occupied[idx] = 1;
      const objKind: SemanticObjectKind = zl.kind === 'rice_paddy' ? 'rice_hut' : 'orchard';
      const propId = `zone_obj_${zi}_${tx}_${ty}`;
      props.push({
        id: propId,
        x: tx,
        y: ty,
        type: objKind === 'rice_hut' ? 'rice_hut' : 'orchard_tree',
        hp: 65,
        maxHp: 65,
        resourceYield: { food: 3, wood: 2 },
      });
      placedObjects.push({
        id: propId,
        name: objKind === 'rice_hut' ? `Gubuk ${zl.name}` : `Pohon ${zl.name}`,
        kind: objKind,
        x: tx,
        y: ty,
      });
    }
  }

  // 6. Pick clean walkable spawn near spawnHint (e.g. Shibuya-ku) or center
  let spawnX = bp.spawnHint ? Math.round((bp.spawnHint.x / 100) * (width - 1)) : Math.floor(width / 2);
  let spawnY = bp.spawnHint ? Math.round((bp.spawnHint.y / 100) * (height - 1)) : Math.floor(height / 2);
  outer: for (let r = 0; r < 32; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = spawnX + dx;
        const ty = spawnY + dy;
        if (tx <= 2 || tx >= width - 3 || ty <= 2 || ty >= height - 3) continue;
        const idx = ty * width + tx;
        const t = tiles[idx];
        if (
          !occupied[idx] &&
          !exteriorMask[idx] &&
          t !== TileType.WATER_DEEP &&
          t !== TileType.WATER_SHALLOW &&
          t !== TileType.CLIFF
        ) {
          spawnX = tx;
          spawnY = ty;
          break outer;
        }
      }
    }
  }

  const fireIdx = spawnY * width + Math.min(width - 2, spawnX + 2);
  if (!occupied[fireIdx] && tiles[fireIdx] !== TileType.WATER_DEEP && tiles[fireIdx] !== TileType.CLIFF) {
    props.push({
      id: `starter_campfire`,
      x: Math.min(width - 2, spawnX + 2),
      y: spawnY,
      type: 'campfire',
      hp: 80,
      maxHp: 80,
    });
  }

  // 7. Build complete WorldRecognitionSummary manifest for Pre-Build Review & Map Object Inspector
  const featureEntries: WorldFeatureEntry[] = [];
  for (const b of buildings) {
    featureEntries.push({
      id: b.id,
      group: 'building',
      category: b.category || 'housing',
      name: b.name,
      x: Math.round(b.x + b.w * 0.5),
      y: Math.round(b.y + b.h * 0.5),
      w: b.w,
      h: b.h,
      source: buildingSources.get(b.id),
    });
  }
  zoneLabels.forEach((zl, idx) => {
    featureEntries.push({
      id: `zone_${idx}_${zl.x}_${zl.y}`,
      group: 'zone',
      category: zl.kind,
      name: zl.name,
      x: zl.x,
      y: zl.y,
    });
  });
  trafficRoutes.forEach((rt, idx) => {
    if (rt.points.length === 0) return;
    const mid = rt.points[Math.floor(rt.points.length / 2)];
    const fallbackRoadName =
      rt.kind === 'highway'
        ? `Jalan Utama ${idx + 1}`
        : rt.kind === 'bridge'
        ? `Jembatan ${idx + 1}`
        : rt.kind === 'street'
        ? `Jalan Lingkungan ${idx + 1}`
        : `Gang / Setapak ${idx + 1}`;
    featureEntries.push({
      id: `road_${idx}`,
      group: 'road',
      category: rt.kind,
      name: rt.name || fallbackRoadName,
      x: Math.round(mid.x),
      y: Math.round(mid.y),
    });
  });
  for (const po of placedObjects) {
    featureEntries.push({
      id: po.id,
      group: 'object',
      category: po.kind,
      name: po.name,
      x: po.x,
      y: po.y,
      source: po.source,
    });
  }

  const counts = {
    buildingsTotal: buildings.length,
    housing: buildings.filter((b) => b.category === 'housing').length,
    market: buildings.filter((b) => b.category === 'market').length,
    public: buildings.filter((b) => b.category === 'public').length,
    worship: buildings.filter((b) => b.category === 'worship').length,
    industry: buildings.filter((b) => b.category === 'industry').length,
    greenZones: zoneLabels.filter((z) =>
      ['forest', 'farmland', 'rice_paddy', 'park', 'orchard', 'sports'].includes(z.kind)
    ).length,
    waterZones: zoneLabels.filter((z) => z.kind === 'water').length,
    roads: trafficRoutes.length,
    objects: placedObjects.length,
  };

  const recognition: WorldRecognitionSummary = {
    sourceMode: bp.sourceMode || 'preset',
    hasBoundary: Boolean(administrativeBoundary && administrativeBoundary.length >= 3),
    boundaryVertices: administrativeBoundary?.length ?? 0,
    counts,
    features: featureEntries,
  };

  return {
    id: options.id,
    name: bp.name || 'Converted Real World',
    originLabel: bp.originLabel || 'Custom Coordinates',
    lat: options.lat,
    lng: options.lng,
    scaleRatio,
    width,
    height,
    biome: bp.biome || 'temperate',
    tiles,
    elevation,
    buildings,
    props,
    weather: bp.suggestedWeather || 'clear',
    timeOfDay: 15.5,
    spawnX,
    spawnY,
    citations: options.citations,
    administrativeBoundary,
    trafficRoutes,
    zoneLabels,
    recognition,
  };
}
