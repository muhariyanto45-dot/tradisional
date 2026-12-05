import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import crypto from 'crypto';
import { rasterizeSemanticBlueprint } from './src/shared/mapRasterizer';
import {
  BuildingCategory,
  GroundingCitation,
  inferBuildingCategory,
  RemotePlayer,
  RtsUnit,
  SeasonType,
  SemanticMapBlueprint,
  SemanticMapBuilding,
  SemanticMapObject,
  SemanticMapPoint,
  SemanticMapRoad,
  SemanticMapZone,
  SemanticObjectKind,
  WeatherCondition,
  WorldBuilding,
  WorldData,
  WorldProp,
} from './src/types/game';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

interface ParsedGeminiError {
  statusCode: number;
  statusText: string;
  userMessage: string;
  retryDelayMs: number;
  isQuotaError: boolean;
  isKeyError: boolean;
}

function parseGeminiError(err: unknown): ParsedGeminiError {
  const rawMessage = err instanceof Error ? err.message : String(err || 'Unknown Gemini API error');
  const statusProp = (err as { status?: number })?.status;

  let statusCode = typeof statusProp === 'number' && statusProp >= 400 ? statusProp : 502;
  let statusText = '';
  let detailMessage = rawMessage;
  let retryDelayMs = 1500;

  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: {
          code?: number;
          message?: string;
          status?: string;
          details?: Array<{ retryDelay?: string }>;
        };
      };
      if (parsed.error) {
        if (typeof parsed.error.code === 'number') statusCode = parsed.error.code;
        if (parsed.error.status) statusText = parsed.error.status;
        if (parsed.error.message) detailMessage = parsed.error.message;
        const retryEntry = parsed.error.details?.find((d) => typeof d.retryDelay === 'string');
        if (retryEntry?.retryDelay) {
          const secs = Number.parseFloat(retryEntry.retryDelay.replace('s', ''));
          if (Number.isFinite(secs) && secs > 0) {
            retryDelayMs = Math.min(4500, Math.max(1000, Math.round(secs * 1000)));
          }
        }
      }
    } catch {
      // Fall back to string matching below
    }
  }

  const upper = `${rawMessage} ${statusText}`.toUpperCase();
  const isQuotaError =
    statusCode === 429 || upper.includes('RESOURCE_EXHAUSTED') || upper.includes('QUOTA');
  const isKeyError =
    statusCode === 403 ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('GEMINI_API_KEY');

  if (isQuotaError) {
    return {
      statusCode: 429,
      statusText: statusText || 'RESOURCE_EXHAUSTED',
      userMessage:
        'Gemini API quota or rate limit exceeded. Wait a few seconds and retry, attach a billing-enabled API key in Settings > Secrets, or choose an instant preset below.',
      retryDelayMs,
      isQuotaError: true,
      isKeyError: false,
    };
  }

  if (isKeyError) {
    return {
      statusCode: rawMessage.includes('GEMINI_API_KEY') ? 500 : statusCode === 400 ? 400 : 403,
      statusText: statusText || 'PERMISSION_DENIED',
      userMessage:
        'Gemini API key is missing or lacks permission. Please verify your API key in the Settings > Secrets panel.',
      retryDelayMs: 0,
      isQuotaError: false,
      isKeyError: true,
    };
  }

  if (statusCode === 404 || upper.includes('NOT_FOUND')) {
    return {
      statusCode: 404,
      statusText: statusText || 'NOT_FOUND',
      userMessage: 'Requested Gemini model was unavailable. Please try again.',
      retryDelayMs: 0,
      isQuotaError: false,
      isKeyError: false,
    };
  }

  return {
    statusCode,
    statusText: statusText || 'UPSTREAM_ERROR',
    userMessage: detailMessage.slice(0, 260) || 'Map conversion failed.',
    retryDelayMs: 0,
    isQuotaError: false,
    isKeyError: false,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeParseJsonObject<T>(rawText: string | undefined): T {
  const cleaned = (rawText ?? '{}')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned || '{}') as T;
}

interface CachedBlueprintEntry {
  blueprint: SemanticMapBlueprint;
  citations: GroundingCitation[];
  createdAt: number;
}

const blueprintCache = new Map<string, CachedBlueprintEntry>();
const BLUEPRINT_CACHE_MAX = 40;
const BLUEPRINT_CACHE_TTL_MS = 1000 * 60 * 30;

function getCachedBlueprint(key: string): CachedBlueprintEntry | null {
  const entry = blueprintCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > BLUEPRINT_CACHE_TTL_MS) {
    blueprintCache.delete(key);
    return null;
  }
  return entry;
}

function setCachedBlueprint(key: string, entry: CachedBlueprintEntry): void {
  if (blueprintCache.size >= BLUEPRINT_CACHE_MAX) {
    const oldestKey = blueprintCache.keys().next().value;
    if (oldestKey) blueprintCache.delete(oldestKey);
  }
  blueprintCache.set(key, entry);
}

async function generateContentWithResilience(
  ai: GoogleGenAI,
  opts: {
    contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'];
    config?: Record<string, unknown>;
    preferLite?: boolean;
  }
) {
  const attempts: Array<{ model: string; thinkingLevel: ThinkingLevel }> = opts.preferLite
    ? [
        { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
        { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
      ]
    : [
        { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
        { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
        { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
      ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const { model, thinkingLevel } = attempts[i];
    try {
      return await ai.models.generateContent({
        model,
        contents: opts.contents,
        config: {
          ...(opts.config ?? {}),
          thinkingConfig: { thinkingLevel },
        },
      });
    } catch (err) {
      lastError = err;
      const parsed = parseGeminiError(err);
      const isTransient = parsed.isQuotaError || parsed.statusCode >= 500 || parsed.statusCode === 404;
      if (!isTransient || i === attempts.length - 1) {
        throw err;
      }
      await sleep(parsed.isQuotaError ? Math.min(2500, parsed.retryDelayMs || 1400) : 700);
    }
  }
  throw lastError;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const POINT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    x: { type: Type.NUMBER },
    y: { type: Type.NUMBER },
  },
  required: ['x', 'y'],
};

const SEMANTIC_BLUEPRINT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING, description: 'Short evocative pixel-world name for this place.' },
    originLabel: { type: Type.STRING, description: 'Human-readable real-world location label.' },
    biome: {
      type: Type.STRING,
      description: 'One of: temperate, coastal, urban, desert, alpine, tropical',
    },
    suggestedWeather: {
      type: Type.STRING,
      description: 'One of: clear, overcast, rain, storm, fog, snow',
    },
    treeDensity: { type: Type.NUMBER, description: 'Tree coverage 0 to 100 matching visible greenery.' },
    exteriorMode: {
      type: Type.STRING,
      description: 'Optional border behavior outside outerBoundary: open_countryside, coast_and_mountains, island_ocean, or mountain_valley',
    },
    bayAnchor: {
      ...POINT_SCHEMA,
      description: 'Optional 0..100 anchor point toward open sea/bay water if coastal.',
    },
    spawnHint: {
      ...POINT_SCHEMA,
      description: 'Optional 0..100 starting spawn coordinate near primary landmark or district center.',
    },
    outerBoundary: {
      type: Type.ARRAY,
      description: '10..36 vertex polygon tracing the real-world administrative city/district/regency, island, or coastline silhouette (0..100). Never use a simple rectangle unless the city actually is square.',
      items: POINT_SCHEMA,
    },
    roads: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          x1: { type: Type.NUMBER },
          y1: { type: Type.NUMBER },
          x2: { type: Type.NUMBER },
          y2: { type: Type.NUMBER },
          waypoints: {
            type: Type.ARRAY,
            description: '2..12 smooth polyline vertices tracing curved avenues, highways, or village lanes.',
            items: POINT_SCHEMA,
          },
          kind: { type: Type.STRING, description: 'highway, street, alley, or bridge' },
          trafficDensity: { type: Type.STRING, description: 'low, medium, or high' },
          name: { type: Type.STRING, description: 'Road or street name if visible.' },
        },
        required: ['x1', 'y1', 'x2', 'y2', 'kind'],
      },
    },
    zones: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          x: { type: Type.NUMBER },
          y: { type: Type.NUMBER },
          w: { type: Type.NUMBER },
          h: { type: Type.NUMBER },
          polygon: {
            type: Type.ARRAY,
            description: 'Optional 4..24 vertex polygon tracing irregular forests, farmland, rice_paddy (sawah), orchard, sports_field, pond, parks, rivers, lakes, or districts.',
            items: POINT_SCHEMA,
          },
          kind: {
            type: Type.STRING,
            description: 'water, pond, park, plaza, sand, cliff, urban_district, forest, farmland, rice_paddy, orchard, sports_field, housing_district, market_district, public_district, or worship_district',
          },
          label: { type: Type.STRING, description: 'Readable zone label such as Hutan Kota, Sawah Terasering, Ladang Tani, Lapangan Bola, Kebun Buah, Kompleks Perumahan, Pasar Rakyat.' },
        },
        required: ['x', 'y', 'w', 'h', 'kind'],
      },
    },
    buildings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          x: { type: Type.NUMBER },
          y: { type: Type.NUMBER },
          w: { type: Type.NUMBER },
          h: { type: Type.NUMBER },
          stories: { type: Type.INTEGER },
          style: {
            type: Type.STRING,
            description: 'apartment, house, commercial, civic, tower, or warehouse',
          },
          category: {
            type: Type.STRING,
            description: 'housing, market, public, worship, or industry',
          },
          label: { type: Type.STRING },
        },
        required: ['x', 'y', 'w', 'h', 'stories', 'style', 'label'],
      },
    },
    objects: {
      type: Type.ARRAY,
      description: 'Distinct non-building landmarks and outdoor objects visible on the map.',
      items: {
        type: Type.OBJECT,
        properties: {
          x: { type: Type.NUMBER },
          y: { type: Type.NUMBER },
          kind: {
            type: Type.STRING,
            description: 'bridge, pond, sports_field, monument, rice_hut, orchard, pier, market_stall, fountain, or park_bench',
          },
          label: { type: Type.STRING },
        },
        required: ['x', 'y', 'kind', 'label'],
      },
    },
    elevationHills: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          x: { type: Type.NUMBER },
          y: { type: Type.NUMBER },
          radius: { type: Type.NUMBER },
          level: { type: Type.INTEGER },
        },
        required: ['x', 'y', 'radius', 'level'],
      },
    },
  },
  required: [
    'name',
    'originLabel',
    'biome',
    'suggestedWeather',
    'treeDensity',
    'roads',
    'zones',
    'buildings',
    'elevationHills',
  ],
};

function sanitizeBlueprint(
  raw: Partial<SemanticMapBlueprint>,
  fallbackLabel: string,
  defaultSource: 'osm' | 'geojson' | 'vision' | 'places' = 'vision'
): SemanticMapBlueprint {
  const validBiomes = ['temperate', 'coastal', 'urban', 'desert', 'alpine', 'tropical'] as const;
  const validWeather = ['clear', 'overcast', 'rain', 'storm', 'fog', 'snow'] as const;
  const validRoadKinds = ['highway', 'street', 'alley', 'bridge'] as const;
  const validTraffic = ['low', 'medium', 'high'] as const;
  const validZoneKinds = [
    'water',
    'pond',
    'park',
    'plaza',
    'sand',
    'cliff',
    'urban_district',
    'forest',
    'farmland',
    'rice_paddy',
    'orchard',
    'sports_field',
    'housing_district',
    'market_district',
    'public_district',
    'worship_district',
  ] as const;
  const validStyles = ['apartment', 'house', 'commercial', 'civic', 'tower', 'warehouse'] as const;
  const validCats = ['housing', 'market', 'public', 'worship', 'industry'] as const;
  const validExtModes = ['open_countryside', 'coast_and_mountains', 'island_ocean', 'mountain_valley'] as const;
  const validObjKinds: SemanticObjectKind[] = [
    'bridge',
    'pond',
    'sports_field',
    'monument',
    'rice_hut',
    'orchard',
    'pier',
    'market_stall',
    'fountain',
    'park_bench',
  ];

  const clamp100 = (n: unknown, def = 50) => {
    const num = typeof n === 'number' && Number.isFinite(n) ? n : def;
    return Math.max(0, Math.min(100, num));
  };

  const sanitizePoly = (pts: unknown, maxLen: number) =>
    Array.isArray(pts) && pts.length >= 3
      ? pts.slice(0, maxLen).map((p: { x?: unknown; y?: unknown }) => ({
          x: clamp100(p?.x, 50),
          y: clamp100(p?.y, 50),
        }))
      : undefined;

  return {
    name: String(raw.name || fallbackLabel || 'Converted Pixel Map').slice(0, 72),
    originLabel: String(raw.originLabel || fallbackLabel || 'Real World Region').slice(0, 110),
    sourceMode: raw.sourceMode,
    biome: validBiomes.includes(raw.biome as (typeof validBiomes)[number])
      ? (raw.biome as SemanticMapBlueprint['biome'])
      : 'urban',
    suggestedWeather: validWeather.includes(raw.suggestedWeather as (typeof validWeather)[number])
      ? (raw.suggestedWeather as WeatherCondition)
      : 'clear',
    treeDensity: clamp100(raw.treeDensity, 36),
    exteriorMode: validExtModes.includes(raw.exteriorMode as (typeof validExtModes)[number])
      ? raw.exteriorMode
      : 'open_countryside',
    bayAnchor:
      raw.bayAnchor && typeof raw.bayAnchor === 'object'
        ? { x: clamp100(raw.bayAnchor.x, 80), y: clamp100(raw.bayAnchor.y, 60) }
        : undefined,
    spawnHint:
      raw.spawnHint && typeof raw.spawnHint === 'object'
        ? { x: clamp100(raw.spawnHint.x, 50), y: clamp100(raw.spawnHint.y, 50) }
        : undefined,
    outerBoundary: sanitizePoly(raw.outerBoundary, 140),
    roads: (Array.isArray(raw.roads) ? raw.roads : []).slice(0, 48).map((r) => ({
      x1: clamp100(r.x1, 10),
      y1: clamp100(r.y1, 50),
      x2: clamp100(r.x2, 90),
      y2: clamp100(r.y2, 50),
      waypoints:
        Array.isArray(r.waypoints) && r.waypoints.length >= 2
          ? r.waypoints.slice(0, 14).map((p) => ({ x: clamp100(p?.x, 50), y: clamp100(p?.y, 50) }))
          : undefined,
      kind: validRoadKinds.includes(r.kind as (typeof validRoadKinds)[number])
        ? r.kind
        : 'street',
      trafficDensity: validTraffic.includes(r.trafficDensity as (typeof validTraffic)[number])
        ? r.trafficDensity
        : r.kind === 'highway'
        ? 'high'
        : r.kind === 'street'
        ? 'medium'
        : 'low',
      name: typeof r.name === 'string' ? r.name.slice(0, 48) : undefined,
      source: r.source || defaultSource,
    })),
    zones: (Array.isArray(raw.zones) ? raw.zones : []).slice(0, 34).map((z) => ({
      x: clamp100(z.x, 10),
      y: clamp100(z.y, 10),
      w: Math.max(3, Math.min(95, clamp100(z.w, 15))),
      h: Math.max(3, Math.min(95, clamp100(z.h, 15))),
      polygon: sanitizePoly(z.polygon, 28),
      kind: validZoneKinds.includes(z.kind as (typeof validZoneKinds)[number])
        ? z.kind
        : 'park',
      label: typeof z.label === 'string' ? z.label.slice(0, 40) : undefined,
      source: z.source || defaultSource,
    })),
    buildings: (Array.isArray(raw.buildings) ? raw.buildings : []).slice(0, 64).map((b, idx) => ({
      x: clamp100(b.x, 20),
      y: clamp100(b.y, 20),
      w: Math.max(3, Math.min(22, clamp100(b.w, 6))),
      h: Math.max(3, Math.min(22, clamp100(b.h, 6))),
      stories: Math.max(1, Math.min(4, Math.round(Number(b.stories) || 2))),
      style: validStyles.includes(b.style as (typeof validStyles)[number])
        ? b.style
        : 'commercial',
      category: validCats.includes(b.category as (typeof validCats)[number]) ? b.category : undefined,
      label: String(b.label || `Building ${idx + 1}`).slice(0, 48),
      source: b.source || defaultSource,
    })),
    objects: (Array.isArray(raw.objects) ? raw.objects : []).slice(0, 42).map((o, idx) => ({
      x: clamp100(o.x, 50),
      y: clamp100(o.y, 50),
      kind: validObjKinds.includes(o.kind) ? o.kind : 'monument',
      label: String(o.label || `Object ${idx + 1}`).slice(0, 44),
      source: o.source || defaultSource,
    })),
    elevationHills: (Array.isArray(raw.elevationHills) ? raw.elevationHills : [])
      .slice(0, 12)
      .map((h) => ({
        x: clamp100(h.x, 50),
        y: clamp100(h.y, 50),
        radius: Math.max(5, Math.min(35, clamp100(h.radius, 12))),
        level: Math.max(1, Math.min(3, Math.round(Number(h.level) || 1))),
      })),
  };
}

interface OsmGeoResult {
  resolvedName?: string;
  centerLat?: number;
  centerLng?: number;
  outerBoundary?: SemanticMapPoint[];
  projectPoint: (lo: number, la: number) => SemanticMapPoint;
  roads: SemanticMapRoad[];
  zones: SemanticMapZone[];
  buildings: SemanticMapBuilding[];
  objects: SemanticMapObject[];
  summaryText: string;
}

function coordPerpDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function dpCoords(pts: Array<[number, number]>, eps: number): Array<[number, number]> {
  if (pts.length <= 2) return pts;
  let maxD = 0;
  let idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = coordPerpDist(pts[i], pts[0], pts[pts.length - 1]);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > eps) {
    const l = dpCoords(pts.slice(0, idx + 1), eps);
    const r = dpCoords(pts.slice(idx), eps);
    return [...l.slice(0, -1), ...r];
  }
  return [pts[0], pts[pts.length - 1]];
}

function simplifyCoordsDP(ring: Array<[number, number]>, maxPoints = 96): Array<[number, number]> {
  if (ring.length <= maxPoints) return ring;
  let farIdx = 0;
  let farD = -1;
  for (let i = 1; i < ring.length; i++) {
    const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
    if (d > farD) {
      farD = d;
      farIdx = i;
    }
  }
  const halfA = ring.slice(0, farIdx + 1);
  const halfB = [...ring.slice(farIdx), ring[0]];
  let lo = 1e-6;
  let hi = 0.05;
  let best = ring;
  for (let iter = 0; iter < 14; iter++) {
    const mid = (lo + hi) * 0.5;
    const simA = dpCoords(halfA, mid);
    const simB = dpCoords(halfB, mid);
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
  if (best.length <= maxPoints) return best;
  const out: Array<[number, number]> = [];
  const step = best.length / maxPoints;
  for (let i = 0; i < maxPoints; i++) {
    out.push(best[Math.min(best.length - 1, Math.floor(i * step))]);
  }
  return out;
}

function stitchOverpassWays(ways: Array<Array<[number, number]>>): Array<[number, number]> | null {
  const pool = ways.filter((w) => w.length >= 2).map((w) => [...w]);
  if (pool.length === 0) return null;
  const ring = [...pool.shift()!];

  while (pool.length > 0) {
    const head = ring[0];
    const tail = ring[ring.length - 1];
    if (Math.hypot(head[0] - tail[0], head[1] - tail[1]) < 1e-5 && pool.length > 1) {
      break;
    }
    let bestIdx = -1;
    let bestDist = Infinity;
    let reverse = false;
    let prepend = false;

    for (let i = 0; i < pool.length; i++) {
      const seg = pool[i];
      const sHead = seg[0];
      const sTail = seg[seg.length - 1];
      const dTailHead = Math.hypot(tail[0] - sHead[0], tail[1] - sHead[1]);
      const dTailTail = Math.hypot(tail[0] - sTail[0], tail[1] - sTail[1]);
      const dHeadTail = Math.hypot(head[0] - sTail[0], head[1] - sTail[1]);
      const dHeadHead = Math.hypot(head[0] - sHead[0], head[1] - sHead[1]);

      if (dTailHead < bestDist) {
        bestDist = dTailHead;
        bestIdx = i;
        reverse = false;
        prepend = false;
      }
      if (dTailTail < bestDist) {
        bestDist = dTailTail;
        bestIdx = i;
        reverse = true;
        prepend = false;
      }
      if (dHeadTail < bestDist) {
        bestDist = dHeadTail;
        bestIdx = i;
        reverse = false;
        prepend = true;
      }
      if (dHeadHead < bestDist) {
        bestDist = dHeadHead;
        bestIdx = i;
        reverse = true;
        prepend = true;
      }
    }

    if (bestIdx === -1 || bestDist > 0.05) break;
    const chosen = pool.splice(bestIdx, 1)[0];
    if (reverse) chosen.reverse();
    if (prepend) {
      ring.unshift(...chosen.slice(0, -1));
    } else {
      ring.push(...chosen.slice(1));
    }
  }

  return ring.length >= 6 ? ring : null;
}

function projectRingAndBbox(
  ringLngLat: Array<[number, number]>,
  maxPoints = 96
): {
  bbox: [number, number, number, number];
  centerLat: number;
  centerLng: number;
  outerBoundary: SemanticMapPoint[];
  projectPoint: (lo: number, la: number) => SemanticMapPoint;
} {
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lo, la] of ringLngLat) {
    if (lo < minLng) minLng = lo;
    if (lo > maxLng) maxLng = lo;
    if (la < minLat) minLat = la;
    if (la > maxLat) maxLat = la;
  }
  const south = minLat;
  const west = minLng;
  const north = maxLat;
  const east = maxLng;
  const midLat = (south + north) * 0.5;
  const cosLat = Math.max(0.25, Math.cos((midLat * Math.PI) / 180));
  const spanLng = Math.max(1e-5, (east - west) * cosLat);
  const spanLat = Math.max(1e-5, north - south);
  const maxSpan = Math.max(spanLng, spanLat);
  const padMargin = 8;
  const drawSpan = 100 - padMargin * 2;
  const offsetX = padMargin + ((maxSpan - spanLng) / (2 * maxSpan)) * drawSpan;
  const offsetY = padMargin + ((maxSpan - spanLat) / (2 * maxSpan)) * drawSpan;

  const projectPoint = (lo: number, la: number): SemanticMapPoint => ({
    x: Math.round(Math.max(2, Math.min(98, offsetX + (((lo - west) * cosLat) / maxSpan) * drawSpan)) * 10) / 10,
    y: Math.round(Math.max(2, Math.min(98, offsetY + ((north - la) / maxSpan) * drawSpan)) * 10) / 10,
  });

  const outerBoundary = simplifyCoordsDP(ringLngLat, maxPoints).map(([lo, la]) =>
    projectPoint(lo, la)
  );
  return {
    bbox: [south, west, north, east],
    centerLat: midLat,
    centerLng: (west + east) * 0.5,
    outerBoundary,
    projectPoint,
  };
}

function simplifyRing(ring: Array<[number, number]>, maxPoints = 32): Array<[number, number]> {
  return simplifyCoordsDP(ring, maxPoints);
}

function inferOsmBuildingDetails(tags: Record<string, string>, fallbackIdx: number): {
  category: BuildingCategory;
  style: SemanticMapBuilding['style'];
  label: string;
  stories: number;
  priority: number;
} {
  const bTag = (tags.building || '').toLowerCase();
  const amTag = (tags.amenity || '').toLowerCase();
  const shTag = (tags.shop || '').toLowerCase();
  const name = (tags.name || tags['name:id'] || '').trim();
  const combined = `${name} ${bTag} ${amTag} ${shTag}`.toLowerCase();

  let category: BuildingCategory = inferBuildingCategory({ name: combined });
  if (amTag === 'place_of_worship' || bTag === 'mosque' || bTag === 'church' || bTag === 'temple') {
    category = 'worship';
  } else if (
    shTag ||
    amTag === 'marketplace' ||
    amTag === 'restaurant' ||
    amTag === 'cafe' ||
    bTag === 'commercial' ||
    bTag === 'retail' ||
    bTag === 'kiosk'
  ) {
    category = 'market';
  } else if (
    amTag === 'school' ||
    amTag === 'kindergarten' ||
    amTag === 'college' ||
    amTag === 'hospital' ||
    amTag === 'clinic' ||
    amTag === 'townhall' ||
    amTag === 'community_centre' ||
    amTag === 'police' ||
    amTag === 'post_office' ||
    bTag === 'school' ||
    bTag === 'civic' ||
    bTag === 'public'
  ) {
    category = 'public';
  } else if (
    amTag === 'fuel' ||
    bTag === 'warehouse' ||
    bTag === 'industrial' ||
    bTag === 'barn' ||
    bTag === 'shed'
  ) {
    category = 'industry';
  } else if (bTag === 'house' || bTag === 'residential' || bTag === 'apartments' || bTag === 'yes') {
    if (!name && !amTag && !shTag) category = 'housing';
  }

  let style: SemanticMapBuilding['style'] = 'house';
  if (category === 'worship' || category === 'public') style = 'civic';
  else if (category === 'market') style = 'commercial';
  else if (category === 'industry') style = 'warehouse';
  else if (bTag === 'apartments') style = 'apartment';

  const defaultLabel =
    amTag === 'place_of_worship'
      ? 'Tempat Ibadah'
      : amTag === 'school'
      ? 'Sekolah'
      : amTag === 'marketplace'
      ? 'Pasar'
      : amTag === 'clinic' || amTag === 'hospital'
      ? 'Klinik / Puskesmas'
      : amTag === 'townhall' || amTag === 'community_centre'
      ? 'Balai Desa'
      : shTag
      ? `Toko ${shTag.replace(/_/g, ' ')}`
      : category === 'housing'
      ? `Rumah Warga ${fallbackIdx + 1}`
      : `Bangunan ${fallbackIdx + 1}`;

  const priority =
    category === 'worship' || category === 'public'
      ? 4
      : category === 'market'
      ? 3
      : name
      ? 2
      : 1;

  return {
    category,
    style,
    label: (name || defaultLabel).slice(0, 44),
    stories: Math.max(1, Math.min(4, Math.round(Number(tags['building:levels']) || (category === 'housing' ? 1 : 2)))),
    priority,
  };
}

async function fetchRealOsmAdministrativeAndTerrain(
  placeHint: string,
  lat?: number,
  lng?: number,
  options?: {
    overrideBbox?: [number, number, number, number]; // [south, west, north, east]
    overrideProjectPoint?: (lo: number, la: number) => SemanticMapPoint;
  }
): Promise<OsmGeoResult | null> {
  const cleanHint = placeHint.replace(/Custom Map Pin/gi, '').trim();
  if (!cleanHint && (lat === undefined || lng === undefined) && !options?.overrideBbox) return null;

  let outerRingLngLat: Array<[number, number]> | null = null;
  let resolvedName = cleanHint;
  let centerLat = lat;
  let centerLng = lng;
  let bbox: [number, number, number, number] | null = options?.overrideBbox ?? null; // [south, west, north, east]

  // Only query Nominatim / Overpass boundary relation when we don't already have an explicit override projection (like GeoJSON)
  if (!options?.overrideProjectPoint) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3200);
      let url = '';
      if (cleanHint && !/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(cleanHint)) {
        url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
          cleanHint
        )}&format=jsonv2&polygon_geojson=1&addressdetails=1&limit=5`;
      } else if (lat !== undefined && lng !== undefined) {
        url = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&zoom=13&format=jsonv2&polygon_geojson=1`;
      }

      if (url) {
        const resp = await fetch(url, {
          signal: controller.signal,
          headers: { 'User-Agent': 'TerraPixel-Cartography/1.0' },
        });
        clearTimeout(timer);
        if (resp.ok) {
          const json = await resp.json();
          const candidates: Array<{
            display_name?: string;
            lat?: string;
            lon?: string;
            boundingbox?: [string, string, string, string];
            class?: string;
            geojson?: { type?: string; coordinates?: unknown };
          }> = Array.isArray(json) ? json : [json];

          const best =
            candidates.find(
              (c) =>
                c.class === 'boundary' &&
                c.geojson &&
                (c.geojson.type === 'Polygon' || c.geojson.type === 'MultiPolygon')
            ) ||
            candidates.find(
              (c) =>
                c.geojson && (c.geojson.type === 'Polygon' || c.geojson.type === 'MultiPolygon')
            ) ||
            candidates[0];

          if (best) {
            if (best.display_name) resolvedName = best.display_name.split(',').slice(0, 2).join(',').trim();
            if (centerLat === undefined && best.lat) centerLat = Number(best.lat);
            if (centerLng === undefined && best.lon) centerLng = Number(best.lon);
            if (!bbox && Array.isArray(best.boundingbox) && best.boundingbox.length === 4) {
              bbox = [
                Number(best.boundingbox[0]),
                Number(best.boundingbox[2]),
                Number(best.boundingbox[1]),
                Number(best.boundingbox[3]),
              ];
            }
            if (best.geojson?.type === 'Polygon' && Array.isArray(best.geojson.coordinates)) {
              const firstRing = best.geojson.coordinates[0] as Array<[number, number]>;
              if (Array.isArray(firstRing) && firstRing.length >= 4) {
                outerRingLngLat = firstRing;
              }
            } else if (best.geojson?.type === 'MultiPolygon' && Array.isArray(best.geojson.coordinates)) {
              const polys = best.geojson.coordinates as Array<Array<Array<[number, number]>>>;
              let largest: Array<[number, number]> | null = null;
              for (const poly of polys) {
                if (poly[0] && (!largest || poly[0].length > largest.length)) {
                  largest = poly[0];
                }
              }
              if (largest && largest.length >= 4) outerRingLngLat = largest;
            }
          }
        }
      }
    } catch {
      // Graceful skip if Nominatim times out or unreachable
    }

    // Fallback Overpass relation lookup when Nominatim returned a point/node without boundary polygon
    if (!outerRingLngLat && centerLat !== undefined && centerLng !== undefined) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3200);
        const relQl = `[out:json][timeout:4];is_in(${centerLat.toFixed(5)},${centerLng.toFixed(5)})->.a;rel(pivot.a)["boundary"="administrative"]["admin_level"~"^(6|7|8|9|10)$"];out geom 5;`;
        const relRes = await fetch('https://overpass-api.de/api/interpreter', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(relQl)}`,
        });
        clearTimeout(timer);
        if (relRes.ok) {
          const relJson = (await relRes.json()) as {
            elements?: Array<{
              type: string;
              tags?: Record<string, string>;
              members?: Array<{
                type: string;
                role?: string;
                geometry?: Array<{ lat: number; lon: number }>;
              }>;
            }>;
          };
          const rels = (relJson.elements || []).filter((e) => e.type === 'relation' && Array.isArray(e.members));
          rels.sort((a, b) => Number(b.tags?.admin_level || 0) - Number(a.tags?.admin_level || 0));
          for (const rel of rels) {
            const outerWays = (rel.members || [])
              .filter((m) => m.type === 'way' && m.role === 'outer' && Array.isArray(m.geometry) && m.geometry.length >= 2)
              .map((m) => m.geometry!.map((g) => [g.lon, g.lat] as [number, number]));
            const stitched = stitchOverpassWays(outerWays);
            if (stitched && stitched.length >= 6) {
              outerRingLngLat = stitched;
              if (!resolvedName && rel.tags?.name) resolvedName = rel.tags.name;
              break;
            }
          }
        }
      } catch {
        // Optional Overpass boundary fallback timed out
      }
    }
  }

  // Fallback bbox around center coordinate if polygon had no bbox
  if (!bbox && centerLat !== undefined && centerLng !== undefined) {
    bbox = [centerLat - 0.012, centerLng - 0.012, centerLat + 0.012, centerLng + 0.012];
  }
  if (!bbox) return null;

  let [south, west, north, east] = bbox;
  if (!options?.overrideBbox && north - south > 0.25 && centerLat !== undefined && centerLng !== undefined) {
    south = centerLat - 0.05;
    north = centerLat + 0.05;
    west = centerLng - 0.05;
    east = centerLng + 0.05;
  }

  if (!options?.overrideProjectPoint && outerRingLngLat && outerRingLngLat.length >= 4) {
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lo, la] of outerRingLngLat) {
      if (lo < minLng) minLng = lo;
      if (lo > maxLng) maxLng = lo;
      if (la < minLat) minLat = la;
      if (la > maxLat) maxLat = la;
    }
    bbox = [minLat, minLng, maxLat, maxLng];
    [south, west, north, east] = bbox;
  }

  const midLat = (south + north) * 0.5;
  const cosLat = Math.max(0.25, Math.cos((midLat * Math.PI) / 180));
  const spanLng = Math.max(1e-5, (east - west) * cosLat);
  const spanLat = Math.max(1e-5, north - south);
  const maxSpan = Math.max(spanLng, spanLat);
  const padMargin = 8;
  const drawSpan = 100 - padMargin * 2;
  const offsetX = padMargin + ((maxSpan - spanLng) / (2 * maxSpan)) * drawSpan;
  const offsetY = padMargin + ((maxSpan - spanLat) / (2 * maxSpan)) * drawSpan;

  const projectPoint =
    options?.overrideProjectPoint ??
    ((lo: number, la: number): SemanticMapPoint => ({
      x: Math.round(Math.max(2, Math.min(98, offsetX + (((lo - west) * cosLat) / maxSpan) * drawSpan)) * 10) / 10,
      y: Math.round(Math.max(2, Math.min(98, offsetY + ((north - la) / maxSpan) * drawSpan)) * 10) / 10,
    }));

  const outerBoundary =
    !options?.overrideProjectPoint && outerRingLngLat
      ? simplifyCoordsDP(outerRingLngLat, 96).map(([lo, la]) => projectPoint(lo, la))
      : undefined;

  const roads: SemanticMapRoad[] = [];
  const zones: SemanticMapZone[] = [];
  const rawBuildings: Array<SemanticMapBuilding & { _prio: number }> = [];
  const objects: SemanticMapObject[] = [];

  // Expanded Overpass query capturing real building footprints, shops, leisure fields, bridges, crops & POIs
  try {
    const qLatSpan = Math.min(0.055, Math.max(0.004, (north - south) * 0.55));
    const qLngSpan = Math.min(0.055, Math.max(0.004, (east - west) * 0.55));
    const qCenterLat = centerLat ?? midLat;
    const qCenterLng = centerLng ?? (west + east) * 0.5;
    const qBbox = `${(qCenterLat - qLatSpan).toFixed(5)},${(qCenterLng - qLngSpan).toFixed(5)},${(
      qCenterLat + qLatSpan
    ).toFixed(5)},${(qCenterLng + qLngSpan).toFixed(5)}`;

    const overpassQl = `[out:json][timeout:6];(way["highway"~"motorway|trunk|primary|secondary|tertiary|residential|unclassified|track"](${qBbox});way["waterway"~"river|canal|stream"](${qBbox});way["landuse"~"forest|farmland|orchard|meadow|residential|commercial|retail|industrial"](${qBbox});way["natural"~"wood|water|wetland"](${qBbox});way["leisure"~"park|pitch|garden|stadium|playground"](${qBbox});way["building"](${qBbox});way["amenity"](${qBbox});node["amenity"~"place_of_worship|marketplace|school|kindergarten|college|hospital|clinic|townhall|community_centre|police|post_office|fuel"](${qBbox});node["shop"](${qBbox});node["historic"~"monument|memorial"](${qBbox});node["man_made"~"pier|tower|water_tower|bridge"](${qBbox}););out geom 260;`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5200);
    const ovRes = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(overpassQl)}`,
    });
    clearTimeout(timer);

    if (ovRes.ok) {
      const ovJson = (await ovRes.json()) as {
        elements?: Array<{
          type: string;
          lat?: number;
          lon?: number;
          tags?: Record<string, string>;
          geometry?: Array<{ lat: number; lon: number }>;
        }>;
      };

      for (const el of ovJson.elements || []) {
        const tags = el.tags || {};
        if (el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length >= 2) {
          const pts = simplifyRing(
            el.geometry.map((g) => [g.lon, g.lat] as [number, number]),
            12
          ).map(([lo, la]) => projectPoint(lo, la));

          let minX = 100;
          let maxX = 0;
          let minY = 100;
          let maxY = 0;
          for (const p of pts) {
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
          }

          if ((tags.building || (tags.amenity && !tags.landuse && !tags.leisure)) && rawBuildings.length < 96) {
            const info = inferOsmBuildingDetails(tags, rawBuildings.length);
            const bw = Math.max(3, Math.min(12, maxX - minX));
            const bh = Math.max(3, Math.min(12, maxY - minY));
            rawBuildings.push({
              x: Math.max(2, Math.min(95, minX)),
              y: Math.max(2, Math.min(95, minY)),
              w: bw,
              h: bh,
              stories: info.stories,
              style: info.style,
              category: info.category,
              label: info.label,
              source: 'osm',
              _prio: info.priority,
            });
          } else if (tags.highway && roads.length < 28) {
            const hw = tags.highway;
            const isBridge = tags.bridge === 'yes' || tags.bridge === 'viaduct';
            const kind: SemanticMapRoad['kind'] = isBridge
              ? 'bridge'
              : hw === 'motorway' || hw === 'trunk' || hw === 'primary'
              ? 'highway'
              : hw === 'secondary' || hw === 'tertiary'
              ? 'street'
              : 'alley';
            const trafficDensity: SemanticMapRoad['trafficDensity'] =
              kind === 'highway' ? 'high' : kind === 'street' ? 'medium' : 'low';
            roads.push({
              x1: pts[0].x,
              y1: pts[0].y,
              x2: pts[pts.length - 1].x,
              y2: pts[pts.length - 1].y,
              waypoints: pts,
              kind,
              trafficDensity,
              name: tags.name ? tags.name.slice(0, 44) : undefined,
              source: 'osm',
            });
            if (isBridge && objects.length < 28) {
              const mid = pts[Math.floor(pts.length / 2)];
              objects.push({
                x: mid.x,
                y: mid.y,
                kind: 'bridge',
                label: tags.name ? `Jembatan ${tags.name}` : 'Jembatan',
                source: 'osm',
              });
            }
          } else if ((tags.landuse || tags.natural || tags.waterway || tags.leisure) && zones.length < 22 && pts.length >= 2) {
            const lu = tags.landuse || tags.natural || tags.leisure || tags.waterway || '';
            const lowerName = (tags.name || '').toLowerCase();
            let kind: SemanticMapZone['kind'] = 'park';
            if (tags.water === 'pond' || tags.water === 'reservoir' || /(kolam|embung|pond)/.test(lowerName)) {
              kind = 'pond';
            } else if (lu === 'water' || lu === 'river' || lu === 'canal' || lu === 'stream' || lu === 'wetland') {
              kind = 'water';
            } else if (lu === 'forest' || lu === 'wood') {
              kind = 'forest';
            } else if (lu === 'orchard') {
              kind = 'orchard';
            } else if (lu === 'farmland') {
              kind = /(sawah|padi|rice)/.test(lowerName) || tags.crop === 'rice' ? 'rice_paddy' : 'farmland';
            } else if (lu === 'pitch' || lu === 'stadium' || lu === 'playground') {
              kind = 'sports_field';
            } else if (lu === 'residential') {
              kind = 'housing_district';
            } else if (lu === 'commercial' || lu === 'retail') {
              kind = 'market_district';
            }

            if (pts.length >= 3) {
              zones.push({
                x: minX,
                y: minY,
                w: Math.max(4, maxX - minX),
                h: Math.max(4, maxY - minY),
                polygon: pts.length >= 4 ? pts : undefined,
                kind,
                label: tags.name ? tags.name.slice(0, 36) : undefined,
                source: 'osm',
              });
            }

            if ((kind === 'pond' || kind === 'sports_field' || kind === 'orchard') && objects.length < 28) {
              objects.push({
                x: (minX + maxX) * 0.5,
                y: (minY + maxY) * 0.5,
                kind,
                label: tags.name || (kind === 'pond' ? 'Kolam / Embung' : kind === 'sports_field' ? 'Lapangan' : 'Kebun Buah'),
                source: 'osm',
              });
            }
          }
        } else if (el.type === 'node' && el.lat !== undefined && el.lon !== undefined) {
          const p = projectPoint(el.lon, el.lat);
          if ((tags.historic || tags.man_made) && objects.length < 28) {
            const kind: SemanticObjectKind =
              tags.man_made === 'pier'
                ? 'pier'
                : tags.man_made === 'bridge'
                ? 'bridge'
                : 'monument';
            objects.push({
              x: p.x,
              y: p.y,
              kind,
              label: (tags.name || tags.historic || tags.man_made || 'Landmark').slice(0, 36),
              source: 'osm',
            });
          } else if ((tags.amenity || tags.shop) && rawBuildings.length < 96) {
            const info = inferOsmBuildingDetails(tags, rawBuildings.length);
            rawBuildings.push({
              x: Math.max(4, Math.min(90, p.x - 2.5)),
              y: Math.max(4, Math.min(90, p.y - 2.5)),
              w: 5,
              h: 5,
              stories: info.stories,
              style: info.style,
              category: info.category,
              label: info.label,
              source: 'osm',
              _prio: info.priority + 1,
            });
          }
        }
      }
    }
  } catch {
    // Overpass optional enrichment timed out; outerBoundary + Gemini still succeeds cleanly
  }

  rawBuildings.sort((a, b) => b._prio - a._prio);
  const buildings: SemanticMapBuilding[] = rawBuildings.slice(0, 48).map(({ _prio: _ignored, ...b }) => b);

  const summaryText = [
    outerBoundary ? `Real OSM administrative polygon captured (${outerBoundary.length} vertices).` : '',
    roads.length ? `${roads.length} real OSM roads captured.` : '',
    zones.length ? `${zones.length} real OSM land-use/water/sports zones captured.` : '',
    buildings.length ? `${buildings.length} real OSM building footprints & POIs captured.` : '',
    objects.length ? `${objects.length} real OSM bridges/monuments/fields/ponds captured.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    resolvedName,
    centerLat,
    centerLng,
    outerBoundary,
    projectPoint,
    roads,
    zones,
    buildings,
    objects,
    summaryText,
  };
}

function parseGoogleMapsInput(inputText: string): {
  lat?: number;
  lng?: number;
  placeHint: string;
  isAllowedUrl: boolean;
} {
  const trimmed = inputText.trim();
  const coordMatch = trimmed.match(/(-?\d{1,2}\.\d+)\s*[,\s]\s*(-?\d{1,3}\.\d+)/);

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      const allowed =
        host === 'google.com' ||
        host.endsWith('.google.com') ||
        host === 'goo.gl' ||
        host === 'maps.app.goo.gl';

      if (!allowed) {
        return { placeHint: trimmed, isAllowedUrl: false };
      }

      const atMatch = parsed.href.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
      const dMatch = parsed.href.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
      const qParam = parsed.searchParams.get('q') || parsed.searchParams.get('query') || '';
      const pathParts = parsed.pathname.split('/place/')[1]?.split('/')[0] || '';
      const decodedHint = decodeURIComponent((qParam || pathParts || trimmed).replace(/\+/g, ' '));

      if (dMatch) {
        return {
          lat: Number(dMatch[1]),
          lng: Number(dMatch[2]),
          placeHint: decodedHint,
          isAllowedUrl: true,
        };
      }
      if (atMatch) {
        return {
          lat: Number(atMatch[1]),
          lng: Number(atMatch[2]),
          placeHint: decodedHint,
          isAllowedUrl: true,
        };
      }
      if (coordMatch) {
        return {
          lat: Number(coordMatch[1]),
          lng: Number(coordMatch[2]),
          placeHint: decodedHint,
          isAllowedUrl: true,
        };
      }
      return { placeHint: decodedHint, isAllowedUrl: true };
    } catch {
      return { placeHint: trimmed, isAllowedUrl: false };
    }
  }

  if (coordMatch) {
    return {
      lat: Number(coordMatch[1]),
      lng: Number(coordMatch[2]),
      placeHint: trimmed,
      isAllowedUrl: true,
    };
  }

  return { placeHint: trimmed, isAllowedUrl: true };
}

// ---------- Authoritative WebSocket Multiplayer Rooms ----------

interface RoomState {
  code: string;
  hostId: string;
  world: WorldData;
  players: Map<string, { player: RemotePlayer; ws: WebSocket }>;
  units: RtsUnit[];
  createdAt: number;
}

const rooms = new Map<string, RoomState>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function broadcastToRoom(room: RoomState, payload: unknown, excludeClientId?: string) {
  const serialized = JSON.stringify(payload);
  for (const [cid, entry] of room.players.entries()) {
    if (cid === excludeClientId) continue;
    if (entry.ws.readyState === WebSocket.OPEN) {
      entry.ws.send(serialized);
    }
  }
}

function makeBboxProjector(bbox: [number, number, number, number]): (lo: number, la: number) => SemanticMapPoint {
  const [south, west, north, east] = bbox;
  const midLat = (south + north) * 0.5;
  const cosLat = Math.max(0.25, Math.cos((midLat * Math.PI) / 180));
  const spanLng = Math.max(1e-5, (east - west) * cosLat);
  const spanLat = Math.max(1e-5, north - south);
  const maxSpan = Math.max(spanLng, spanLat);
  const padMargin = 8;
  const drawSpan = 100 - padMargin * 2;
  const offsetX = padMargin + ((maxSpan - spanLng) / (2 * maxSpan)) * drawSpan;
  const offsetY = padMargin + ((maxSpan - spanLat) / (2 * maxSpan)) * drawSpan;
  return (lo: number, la: number): SemanticMapPoint => ({
    x: Math.round(Math.max(2, Math.min(98, offsetX + (((lo - west) * cosLat) / maxSpan) * drawSpan)) * 10) / 10,
    y: Math.round(Math.max(2, Math.min(98, offsetY + ((north - la) / maxSpan) * drawSpan)) * 10) / 10,
  });
}

function mergeDeduplicatedBuildings(
  lists: SemanticMapBuilding[][],
  maxCount = 60
): SemanticMapBuilding[] {
  const out: SemanticMapBuilding[] = [];
  for (const list of lists) {
    for (const b of list) {
      if (out.length >= maxCount) break;
      const cx = b.x + b.w * 0.5;
      const cy = b.y + b.h * 0.5;
      const normLabel = b.label.toLowerCase().trim();
      const dup = out.some((e) => {
        const ex = e.x + e.w * 0.5;
        const ey = e.y + e.h * 0.5;
        const close = Math.hypot(cx - ex, cy - ey) < 2.6;
        const sameName = normLabel.length > 3 && e.label.toLowerCase().trim() === normLabel;
        return close || sameName;
      });
      if (!dup) out.push(b);
    }
  }
  return out;
}

function mergeDeduplicatedObjects(
  lists: SemanticMapObject[][],
  maxCount = 36
): SemanticMapObject[] {
  const out: SemanticMapObject[] = [];
  for (const list of lists) {
    for (const obj of list) {
      if (out.length >= maxCount) break;
      const dup = out.some(
        (e) =>
          e.kind === obj.kind &&
          Math.hypot(e.x - obj.x, e.y - obj.y) < 3.2
      );
      if (!dup) out.push(obj);
    }
  }
  return out;
}

function convertDetailedPlaceToFeature(
  place: { name: string; primaryType?: string; lat?: number; lng?: number },
  projectFn: (lo: number, la: number) => SemanticMapPoint,
  idx: number
): { building?: SemanticMapBuilding; object?: SemanticMapObject } {
  const pt =
    typeof place.lat === 'number' && typeof place.lng === 'number'
      ? projectFn(place.lng, place.lat)
      : { x: 24 + ((idx * 17) % 52), y: 24 + ((idx * 23) % 52) };
  const pType = (place.primaryType || '').toLowerCase();
  const label = place.name.trim().slice(0, 44);
  if (!label) return {};

  if (pType.includes('park') || pType.includes('garden') || pType.includes('campground')) {
    return {
      object: {
        x: pt.x,
        y: pt.y,
        kind: pType.includes('playground') ? 'sports_field' : 'orchard',
        label,
        source: 'places',
      },
    };
  }
  if (pType.includes('monument') || pType.includes('landmark') || pType.includes('tourist_attraction')) {
    return {
      object: {
        x: pt.x,
        y: pt.y,
        kind: 'monument',
        label,
        source: 'places',
      },
    };
  }

  const category = inferBuildingCategory({ name: `${label} ${pType}` });
  const style: SemanticMapBuilding['style'] =
    category === 'worship' || category === 'public'
      ? 'civic'
      : category === 'market'
      ? 'commercial'
      : category === 'industry'
      ? 'warehouse'
      : 'house';
  return {
    building: {
      x: Math.max(4, Math.min(90, pt.x - 2.5)),
      y: Math.max(4, Math.min(90, pt.y - 2.5)),
      w: 5,
      h: 5,
      stories: category === 'housing' ? 1 : 2,
      style,
      category,
      label,
      source: 'places',
    },
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '14mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'TerraPixel', rooms: rooms.size });
  });

  app.post('/api/maps/convert', async (req, res) => {
    try {
      const {
        mode,
        imageBase64,
        mimeType,
        tracedBoundary,
        outerRingLngLat,
        embeddedRoads,
        embeddedZones,
        embeddedBuildings,
        embeddedObjects,
        queryOrUrl,
        lat,
        lng,
        mapBounds,
        locationName,
        nearbyPlaces,
        nearbyPlacesDetailed,
        scaleRatio = 4,
      } = req.body ?? {};

      const safeScale = Math.max(2, Math.min(50, Math.round(Number(scaleRatio) || 4)));

      if (mode === 'screenshot') {
        if (typeof imageBase64 !== 'string' || imageBase64.length < 100) {
          res.status(400).json({ error: 'Please upload a valid map screenshot image.' });
          return;
        }
        const allowedMimes = ['image/png', 'image/jpeg', 'image/webp'];
        const safeMime = allowedMimes.includes(mimeType) ? mimeType : 'image/png';
        const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');

        if (cleanBase64.length > 12_000_000) {
          res.status(413).json({ error: 'Screenshot file is too large (max ~8MB).' });
          return;
        }

        const sanitizedClientBoundary: SemanticMapPoint[] | undefined =
          Array.isArray(tracedBoundary) && tracedBoundary.length >= 8
            ? tracedBoundary.slice(0, 120).map((pt: { x?: unknown; y?: unknown }) => ({
                x: Math.max(1, Math.min(99, Number(pt?.x) || 50)),
                y: Math.max(1, Math.min(99, Number(pt?.y) || 50)),
              }))
            : undefined;

        const imageHash = crypto.createHash('sha256').update(cleanBase64).digest('hex').slice(0, 20);
        const cacheKey = `screenshot:v2:${imageHash}:${String(locationName || '').trim()}:${
          sanitizedClientBoundary?.length || 0
        }`;
        const cached = getCachedBlueprint(cacheKey);
        if (cached) {
          const world = rasterizeSemanticBlueprint(cached.blueprint, {
            id: `world_${Date.now()}`,
            lat: Number.isFinite(Number(lat)) ? Number(lat) : 0,
            lng: Number.isFinite(Number(lng)) ? Number(lng) : 0,
            scaleRatio: safeScale,
            citations: cached.citations,
          });
          res.json({ world });
          return;
        }

        const ai = getGeminiClient();
        const promptText = `Analyze this Google Maps / satellite / street map / regional boundary screenshot with deep cartographic detail.
Extract EVERY visible geographic feature into normalized 0..100 coordinates for a 16-bit pixel-art open-world RPG & RTS map at 1:${safeScale} scale.
Rules:
- Trace the exact real administrative border / dashed crimson/red-orange/pink outline / island silhouette in outerBoundary (16..90 vertices) and set exteriorMode to 'open_countryside' (unless clearly an island/coastline). Never round or simplify an irregular administrative boundary into an oval or rectangle.
- Trace EVERY major road, curved avenue, highway, village lane, and bridge using smooth waypoints arrays (2..12 vertices per curved road), including road names if readable!
- Classify ALL visible land-use & green zones using irregular polygon arrays on zones: 'forest' (Hutan/Kebun Lebat), 'farmland' (Ladang), 'rice_paddy' (Sawah/Terassering), 'orchard' (Kebun Buah), 'sports_field' (Lapangan Bola/Alun-Alun), 'park' (Taman), 'water' (Sungai/Danau), 'pond' (Kolam/Embung), and district clusters ('housing_district', 'market_district', 'public_district', 'worship_district').
- Extract up to 40 distinct visible building footprints or village clusters categorized accurately into 'housing' (Rumah/Perumahan), 'market' (Pasar/Toko/Warung), 'public' (Sekolah/Balai/Klinik/Puskesmas/Kantor), 'worship' (Masjid/Mushola/Gereja/Pura), or 'industry' (Gudang/Pabrik/Penggilingan), with readable labels.
- Extract visible outdoor non-building objects in objects[]: 'bridge' (Jembatan), 'pond' (Kolam/Embung), 'sports_field' (Lapangan), 'monument' (Tugu/Monumen/Gapura), 'rice_hut' (Gubuk Sawah), 'orchard' (Pohon Buah/Kebun), 'pier' (Dermaga), 'market_stall' (Lapak Pasar), 'fountain' (Air Mancur).
- Set spawnHint near the main landmark, village hall, crossing, or central cluster.
${
  sanitizedClientBoundary
    ? `Client boundary contour already extracted with ${sanitizedClientBoundary.length} vertices; align roads, zones, buildings, and objects inside that exact region.`
    : ''
}
${locationName ? `Location hint: ${String(locationName).slice(0, 100)}` : ''}`;

        const response = await generateContentWithResilience(ai, {
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: safeMime,
                  data: cleanBase64,
                },
              },
              { text: promptText },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema: SEMANTIC_BLUEPRINT_SCHEMA,
          },
        });

        const parsed = safeParseJsonObject<Partial<SemanticMapBlueprint>>(response.text);
        const blueprint = sanitizeBlueprint(parsed, String(locationName || 'Screenshot Region'), 'vision');
        blueprint.sourceMode = 'screenshot';
        if (sanitizedClientBoundary && sanitizedClientBoundary.length >= 8) {
          blueprint.outerBoundary = sanitizedClientBoundary;
          if (!blueprint.exteriorMode) blueprint.exteriorMode = 'open_countryside';
        }
        setCachedBlueprint(cacheKey, { blueprint, citations: [], createdAt: Date.now() });

        const world = rasterizeSemanticBlueprint(blueprint, {
          id: `world_${Date.now()}`,
          lat: Number.isFinite(Number(lat)) ? Number(lat) : 0,
          lng: Number.isFinite(Number(lng)) ? Number(lng) : 0,
          scaleRatio: safeScale,
        });

        res.json({ world });
        return;
      }

      if (mode === 'geojson') {
        if (!Array.isArray(outerRingLngLat) || outerRingLngLat.length < 4) {
          res.status(400).json({ error: 'Please upload a valid GeoJSON Polygon.' });
          return;
        }
        const cleanRing: Array<[number, number]> = outerRingLngLat
          .filter(
            (pt: unknown) =>
              Array.isArray(pt) && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))
          )
          .map((pt: [unknown, unknown]) => [Number(pt[0]), Number(pt[1])]);

        if (cleanRing.length < 4) {
          res.status(400).json({ error: 'GeoJSON boundary coordinates were invalid.' });
          return;
        }

        const projected = projectRingAndBbox(cleanRing, 104);
        const areaLabel = String(locationName || 'GeoJSON Territory').trim();
        const geoEmbedCount =
          (Array.isArray(embeddedRoads) ? embeddedRoads.length : 0) +
          (Array.isArray(embeddedZones) ? embeddedZones.length : 0) +
          (Array.isArray(embeddedBuildings) ? embeddedBuildings.length : 0) +
          (Array.isArray(embeddedObjects) ? embeddedObjects.length : 0);

        const cacheKey = `geojson:v2:${projected.centerLat.toFixed(4)},${projected.centerLng.toFixed(4)}:${cleanRing.length}:${geoEmbedCount}:${areaLabel.toLowerCase()}`;
        const cached = getCachedBlueprint(cacheKey);
        if (cached) {
          const world = rasterizeSemanticBlueprint(cached.blueprint, {
            id: `world_${Date.now()}`,
            lat: projected.centerLat,
            lng: projected.centerLng,
            scaleRatio: safeScale,
            citations: cached.citations,
          });
          res.json({ world });
          return;
        }

        const ai = getGeminiClient();
        // Use the EXACT GeoJSON bounding box + projection so OSM features align 1:1 inside the GeoJSON polygon
        const osmData = await fetchRealOsmAdministrativeAndTerrain(
          areaLabel,
          projected.centerLat,
          projected.centerLng,
          {
            overrideBbox: projected.bbox,
            overrideProjectPoint: projected.projectPoint,
          }
        );

        const clientRoads: SemanticMapRoad[] = Array.isArray(embeddedRoads)
          ? embeddedRoads.slice(0, 24)
          : [];
        const clientZones: SemanticMapZone[] = Array.isArray(embeddedZones)
          ? embeddedZones.slice(0, 20)
          : [];
        const clientBuildings: SemanticMapBuilding[] = Array.isArray(embeddedBuildings)
          ? embeddedBuildings.slice(0, 40)
          : [];
        const clientObjects: SemanticMapObject[] = Array.isArray(embeddedObjects)
          ? embeddedObjects.slice(0, 28)
          : [];

        const geoSynthesisPrompt = `Create an authentic 0..100 normalized pixel-map blueprint at 1:${safeScale} scale inside the exact provided GeoJSON administrative territory "${areaLabel}" (center ${projected.centerLat.toFixed(5)}, ${projected.centerLng.toFixed(5)}).
CRITICAL RULES:
1. Keep exteriorMode = 'open_countryside' so areas outside the administrative polygon remain open, misty countryside.
2. Provide curved roads with trafficDensity ('high', 'medium', 'low'), green & water zones ('forest', 'farmland', 'rice_paddy', 'orchard', 'sports_field', 'pond', 'park', 'water'), and distinct district zones ('housing_district', 'market_district', 'public_district', 'worship_district').
3. Categorize all buildings ('housing', 'market', 'public', 'worship', 'industry') with Indonesian/local labels matching the territory, and populate objects[] ('bridge', 'pond', 'sports_field', 'monument', 'rice_hut', 'orchard', 'pier').
${
  geoEmbedCount > 0
    ? `Embedded GeoJSON layers already include ${clientRoads.length} roads, ${clientZones.length} zones, ${clientBuildings.length} buildings, ${clientObjects.length} objects.`
    : ''
}
${osmData?.summaryText ? `Aligned OSM Geometry Context: ${osmData.summaryText}` : ''}`;

        const bpRes = await generateContentWithResilience(ai, {
          contents: geoSynthesisPrompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: SEMANTIC_BLUEPRINT_SCHEMA,
          },
        });

        const parsedBp = safeParseJsonObject<Partial<SemanticMapBlueprint>>(bpRes.text);
        const blueprint = sanitizeBlueprint(parsedBp, areaLabel, 'vision');
        blueprint.sourceMode = 'geojson';
        blueprint.outerBoundary = projected.outerBoundary;
        blueprint.exteriorMode = 'open_countryside';

        blueprint.roads = [
          ...clientRoads,
          ...(osmData?.roads ?? []),
          ...blueprint.roads.slice(0, 8),
        ].slice(0, 44);

        blueprint.zones = [
          ...clientZones,
          ...(osmData?.zones ?? []),
          ...blueprint.zones.slice(0, 10),
        ].slice(0, 32);

        blueprint.buildings = mergeDeduplicatedBuildings(
          [clientBuildings, osmData?.buildings ?? [], blueprint.buildings],
          60
        );

        blueprint.objects = mergeDeduplicatedObjects(
          [clientObjects, osmData?.objects ?? [], blueprint.objects ?? []],
          34
        );

        setCachedBlueprint(cacheKey, { blueprint, citations: [], createdAt: Date.now() });
        const world = rasterizeSemanticBlueprint(blueprint, {
          id: `world_${Date.now()}`,
          lat: projected.centerLat,
          lng: projected.centerLng,
          scaleRatio: safeScale,
        });
        res.json({ world });
        return;
      }

      // Mode: link or interactive Google Maps selector
      let resolvedLat = Number.isFinite(Number(lat)) ? Number(lat) : undefined;
      let resolvedLng = Number.isFinite(Number(lng)) ? Number(lng) : undefined;
      let placeHint = String(locationName || queryOrUrl || '').trim();

      if (mode === 'link') {
        const rawLinkInput = String(queryOrUrl || '').trim();
        if (!rawLinkInput) {
          res.status(400).json({ error: 'Please paste a Google Maps URL, coordinates, or place name.' });
          return;
        }
        const parsedInput = parseGoogleMapsInput(rawLinkInput);
        if (!parsedInput.isAllowedUrl) {
          res.status(400).json({
            error: 'Please enter a valid Google Maps link (google.com/maps, maps.app.goo.gl), coordinates, or place name.',
          });
          return;
        }
        if (parsedInput.lat !== undefined && parsedInput.lng !== undefined) {
          resolvedLat = parsedInput.lat;
          resolvedLng = parsedInput.lng;
        }
        placeHint = String(locationName || parsedInput.placeHint || rawLinkInput).trim();
      }

      const validBounds: [number, number, number, number] | undefined =
        mapBounds &&
        Number.isFinite(Number(mapBounds.south)) &&
        Number.isFinite(Number(mapBounds.west)) &&
        Number.isFinite(Number(mapBounds.north)) &&
        Number.isFinite(Number(mapBounds.east)) &&
        Number(mapBounds.north) > Number(mapBounds.south) &&
        Number(mapBounds.east) > Number(mapBounds.west)
          ? [
              Number(mapBounds.south),
              Number(mapBounds.west),
              Number(mapBounds.north),
              Number(mapBounds.east),
            ]
          : undefined;

      const detailedPlaces: Array<{ name: string; primaryType?: string; lat?: number; lng?: number }> =
        Array.isArray(nearbyPlacesDetailed)
          ? nearbyPlacesDetailed
              .filter((p) => p && typeof p.name === 'string' && p.name.trim())
              .slice(0, 18)
              .map((p) => ({
                name: String(p.name).trim(),
                primaryType: typeof p.primaryType === 'string' ? p.primaryType : undefined,
                lat: Number.isFinite(Number(p.lat)) ? Number(p.lat) : undefined,
                lng: Number.isFinite(Number(p.lng)) ? Number(p.lng) : undefined,
              }))
          : [];

      const cleanNearby = Array.isArray(nearbyPlaces)
        ? nearbyPlaces.map((p) => String(p).trim()).filter(Boolean).slice(0, 14)
        : detailedPlaces.map((p) => p.name).slice(0, 14);

      const boundsKey = validBounds
        ? validBounds.map((v) => v.toFixed(4)).join(',')
        : '';

      const cacheKey = `geo:v2:${resolvedLat !== undefined ? resolvedLat.toFixed(4) : ''},${
        resolvedLng !== undefined ? resolvedLng.toFixed(4) : ''
      }:${boundsKey}:${placeHint.toLowerCase()}:${cleanNearby.join('|')}`;
      const cached = getCachedBlueprint(cacheKey);
      if (cached) {
        const world = rasterizeSemanticBlueprint(cached.blueprint, {
          id: `world_${Date.now()}`,
          lat: resolvedLat ?? 0,
          lng: resolvedLng ?? 0,
          scaleRatio: safeScale,
          citations: cached.citations,
        });
        res.json({ world });
        return;
      }

      const ai = getGeminiClient();
      let groundedText = '';
      const citations: GroundingCitation[] = [];

      // Fetch real OSM administrative polygon + road/landuse/POI/object geometry in parallel with optional Maps grounding
      const osmPromise = fetchRealOsmAdministrativeAndTerrain(placeHint, resolvedLat, resolvedLng, {
        overrideBbox: mode === 'interactive' ? validBounds : undefined,
      });

      const shouldRunGrounding = mode === 'link' || (cleanNearby.length === 0 && detailedPlaces.length === 0);
      const groundingPromise = shouldRunGrounding
        ? (async () => {
            try {
              const groundingPrompt = `Summarize the real-world administrative borders, main road arteries & traffic corridors, green zones (forests, farmland, rice paddies/sawah, orchards, parks, sports fields), waterways & ponds, bridges/monuments, and key buildings (housing, markets, schools, clinics, mosques/churches/temples) around: "${placeHint}"${
                resolvedLat !== undefined && resolvedLng !== undefined
                  ? ` (coordinates ${resolvedLat.toFixed(5)}, ${resolvedLng.toFixed(5)})`
                  : ''
              }. Focus on non-boxy geographic shape and real building/landmark distribution.`;

              const groundingConfig: Record<string, unknown> = {
                tools: [{ googleMaps: {} }],
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              };
              if (resolvedLat !== undefined && resolvedLng !== undefined) {
                groundingConfig.toolConfig = {
                  retrievalConfig: {
                    latLng: {
                      latitude: resolvedLat,
                      longitude: resolvedLng,
                    },
                  },
                };
              }

              const groundingRes = await ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: groundingPrompt,
                config: groundingConfig,
              });

              groundedText = groundingRes.text || '';
              const chunks = groundingRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
              for (const ch of chunks) {
                if (ch.maps?.uri) {
                  citations.push({
                    title: ch.maps.title || 'Google Maps Place',
                    uri: ch.maps.uri,
                  });
                }
              }
            } catch (groundingErr) {
              const parsedGroundingErr = parseGeminiError(groundingErr);
              if (parsedGroundingErr.isKeyError) {
                throw groundingErr;
              }
              console.warn('Google Maps grounding step skipped due to upstream limit:', parsedGroundingErr.statusText);
            }
          })()
        : Promise.resolve();

      const [osmData] = await Promise.all([osmPromise, groundingPromise]);
      if (osmData?.centerLat !== undefined && resolvedLat === undefined) resolvedLat = osmData.centerLat;
      if (osmData?.centerLng !== undefined && resolvedLng === undefined) resolvedLng = osmData.centerLng;

      // Project detailed Google Places directly into the same coordinate frame
      const fallbackBox: [number, number, number, number] = validBounds ?? [
        (resolvedLat ?? 0) - 0.012,
        (resolvedLng ?? 0) - 0.012,
        (resolvedLat ?? 0) + 0.012,
        (resolvedLng ?? 0) + 0.012,
      ];
      const placeProjector = osmData?.projectPoint ?? makeBboxProjector(fallbackBox);
      const placesBuildings: SemanticMapBuilding[] = [];
      const placesObjects: SemanticMapObject[] = [];
      detailedPlaces.forEach((dp, idx) => {
        const mapped = convertDetailedPlaceToFeature(dp, placeProjector, idx);
        if (mapped.building) placesBuildings.push(mapped.building);
        if (mapped.object) placesObjects.push(mapped.object);
      });

      const synthesisPrompt = `Convert this real-world administrative city/district/region into an authentic, organic 0..100 normalized pixel-map blueprint at 1:${safeScale} scale.
CRITICAL RULES:
1. NEVER make a plain square/boxy grid! Always provide an irregular outerBoundary polygon (12..36 vertices) tracing the real administrative city/kecamatan/desa/island border, and set exteriorMode ('open_countryside' for inland cities/villages so players can freely explore beyond borders, or 'coast_and_mountains'/'island_ocean' for coastal cities).
2. Classify green, sports, and water land clearly using zones with kind: 'forest' (Hutan), 'farmland' (Ladang), 'rice_paddy' (Sawah), 'orchard' (Kebun Buah), 'sports_field' (Lapangan Bola), 'park' (Taman), 'pond' (Kolam/Embung), 'water' (Sungai/Danau), plus distinct district zones ('housing_district', 'market_district', 'public_district', 'worship_district') and readable labels!
3. Every road must have smooth curved waypoints, optional road name, AND trafficDensity ('high' for highways/arteries, 'medium' for main streets, 'low' for village lanes).
4. Categorize EVERY building clearly with category: 'housing' (Perumahan), 'market' (Pasar/Warung/Niaga), 'public' (Balai/Sekolah/Klinik/Fasilitas Umum), 'worship' (Masjid/Gereja/Pura/Vihara), or 'industry' (Lumbung/Gudang/Mill).
5. Populate objects[] for bridges ('bridge'), ponds ('pond'), sports fields ('sports_field'), monuments ('monument'), rice huts ('rice_hut'), orchard groves ('orchard'), piers ('pier'), market stalls ('market_stall').

Target Location: ${osmData?.resolvedName || placeHint || 'Real World Region'}
${resolvedLat !== undefined && resolvedLng !== undefined ? `Coordinates: ${resolvedLat.toFixed(5)}, ${resolvedLng.toFixed(5)}` : ''}
${cleanNearby.length > 0 ? `Nearby real-world places from Google Maps: ${cleanNearby.join(', ')}` : ''}
${osmData?.summaryText ? `OSM Real Geometry Status: ${osmData.summaryText}` : ''}
${groundedText ? `\nGrounded Geographic Context:\n${groundedText}` : ''}`;

      const blueprintRes = await generateContentWithResilience(ai, {
        contents: synthesisPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: SEMANTIC_BLUEPRINT_SCHEMA,
        },
      });

      const parsedBp = safeParseJsonObject<Partial<SemanticMapBlueprint>>(blueprintRes.text);
      const blueprint = sanitizeBlueprint(
        parsedBp,
        osmData?.resolvedName || placeHint || 'Real World Region',
        'vision'
      );
      blueprint.sourceMode = mode === 'interactive' ? 'interactive' : 'link';

      // Anchor authentic OSM administrative boundary, real roads, real land-use zones, Google Places POIs & outdoor objects
      if (osmData) {
        if (osmData.outerBoundary && osmData.outerBoundary.length >= 6) {
          blueprint.outerBoundary = osmData.outerBoundary;
          if (!blueprint.exteriorMode) blueprint.exteriorMode = 'open_countryside';
        }
        if (osmData.roads.length >= 2) {
          blueprint.roads = [...osmData.roads.slice(0, 32), ...blueprint.roads.slice(0, 8)].slice(0, 44);
        }
        if (osmData.zones.length > 0) {
          blueprint.zones = [...osmData.zones.slice(0, 22), ...blueprint.zones.slice(0, 10)].slice(0, 32);
        }
      }

      blueprint.buildings = mergeDeduplicatedBuildings(
        [placesBuildings, osmData?.buildings ?? [], blueprint.buildings],
        60
      );
      blueprint.objects = mergeDeduplicatedObjects(
        [placesObjects, osmData?.objects ?? [], blueprint.objects ?? []],
        34
      );

      const trimmedCitations = citations.slice(0, 8);
      setCachedBlueprint(cacheKey, {
        blueprint,
        citations: trimmedCitations,
        createdAt: Date.now(),
      });

      const world = rasterizeSemanticBlueprint(blueprint, {
        id: `world_${Date.now()}`,
        lat: resolvedLat ?? 0,
        lng: resolvedLng ?? 0,
        scaleRatio: safeScale,
        citations: trimmedCitations,
      });

      res.json({ world });
    } catch (err: unknown) {
      console.error('Map conversion failed:', err);
      const parsed = parseGeminiError(err);
      res.status(parsed.statusCode).json({
        error: parsed.userMessage,
        code: parsed.statusCode,
        isQuotaError: parsed.isQuotaError,
        isKeyError: parsed.isKeyError,
      });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let joinedRoomCode: string | null = null;
    let clientId: string | null = null;

    ws.on('message', (rawBuf) => {
      try {
        const rawStr = rawBuf.toString('utf8');
        if (rawStr.length > 2_000_000) return;
        const msg = JSON.parse(rawStr);
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'room:create') {
          const cid = String(msg.clientId || `p_${Date.now()}`).slice(0, 48);
          const name = String(msg.playerName || 'Commander').slice(0, 28);
          const color = String(msg.color || '#F59E0B').slice(0, 16);
          const world = msg.world as WorldData;
          if (!world || !Array.isArray(world.tiles)) return;

          const code = generateRoomCode();
          const player: RemotePlayer = {
            id: cid,
            name,
            x: (world.spawnX + 0.5) * 32,
            y: (world.spawnY + 0.5) * 32,
            facing: 'down',
            color,
            swingTimer: 0,
            lastSeen: Date.now(),
          };
          const room: RoomState = {
            code,
            hostId: cid,
            world,
            players: new Map([[cid, { player, ws }]]),
            units: Array.isArray(msg.units) ? msg.units.slice(0, 60) : [],
            createdAt: Date.now(),
          };
          rooms.set(code, room);
          joinedRoomCode = code;
          clientId = cid;

          ws.send(
            JSON.stringify({
              type: 'room:joined',
              code,
              clientId: cid,
              world: room.world,
              players: Array.from(room.players.values()).map((e) => e.player),
              units: room.units,
            })
          );
          return;
        }

        if (msg.type === 'room:join') {
          const code = String(msg.code || '').trim().toUpperCase();
          const room = rooms.get(code);
          if (!room) {
            ws.send(JSON.stringify({ type: 'room:error', error: `Room ${code} not found.` }));
            return;
          }
          const cid = String(msg.clientId || `p_${Date.now()}`).slice(0, 48);
          const name = String(msg.playerName || 'Explorer').slice(0, 28);
          const color = String(msg.color || '#38BDF8').slice(0, 16);
          const player: RemotePlayer = {
            id: cid,
            name,
            x: (room.world.spawnX + 0.5) * 32,
            y: (room.world.spawnY + 0.5) * 32,
            facing: 'down',
            color,
            swingTimer: 0,
            lastSeen: Date.now(),
          };
          room.players.set(cid, { player, ws });
          joinedRoomCode = code;
          clientId = cid;

          ws.send(
            JSON.stringify({
              type: 'room:joined',
              code,
              clientId: cid,
              world: room.world,
              players: Array.from(room.players.values()).map((e) => e.player),
              units: room.units,
            })
          );
          broadcastToRoom(room, { type: 'player:joined', player }, cid);
          return;
        }

        if (!joinedRoomCode || !clientId) return;
        const room = rooms.get(joinedRoomCode);
        if (!room) return;

        if (msg.type === 'hero:move') {
          const entry = room.players.get(clientId);
          if (!entry) return;
          entry.player.x = Number(msg.x) || entry.player.x;
          entry.player.y = Number(msg.y) || entry.player.y;
          entry.player.facing = msg.facing || entry.player.facing;
          entry.player.swingTimer = Number(msg.swingTimer) || 0;
          entry.player.lastSeen = Date.now();
          broadcastToRoom(
            room,
            {
              type: 'hero:moved',
              id: clientId,
              x: entry.player.x,
              y: entry.player.y,
              facing: entry.player.facing,
              swingTimer: entry.player.swingTimer,
            },
            clientId
          );
          return;
        }

        if (msg.type === 'tile:paint') {
          const tx = Math.floor(Number(msg.tx));
          const ty = Math.floor(Number(msg.ty));
          if (tx < 0 || ty < 0 || tx >= room.world.width || ty >= room.world.height) return;
          const idx = ty * room.world.width + tx;
          if (typeof msg.tileType === 'number') {
            room.world.tiles[idx] = Math.max(0, Math.min(13, Math.floor(msg.tileType)));
          }
          if (typeof msg.elevation === 'number') {
            room.world.elevation[idx] = Math.max(0, Math.min(3, Math.floor(msg.elevation)));
          }
          broadcastToRoom(room, {
            type: 'tile:painted',
            tx,
            ty,
            tileType: room.world.tiles[idx],
            elevation: room.world.elevation[idx],
          }, clientId);
          return;
        }

        if (msg.type === 'structure:place') {
          const b = msg.building as WorldBuilding;
          if (!b || !b.id) return;
          if (!room.world.buildings.some((existing) => existing.id === b.id)) {
            room.world.buildings.push(b);
            broadcastToRoom(room, { type: 'structure:placed', building: b }, clientId);
          }
          return;
        }

        if (msg.type === 'prop:place') {
          const p = msg.prop as WorldProp;
          if (!p || !p.id) return;
          if (!room.world.props.some((existing) => existing.id === p.id)) {
            room.world.props.push(p);
            broadcastToRoom(room, { type: 'prop:placed', prop: p }, clientId);
          }
          return;
        }

        if (msg.type === 'prop:remove') {
          const propId = String(msg.propId || '');
          const beforeLen = room.world.props.length;
          room.world.props = room.world.props.filter((p) => p.id !== propId);
          if (room.world.props.length !== beforeLen) {
            broadcastToRoom(room, { type: 'prop:removed', propId }, clientId);
          }
          return;
        }

        if (msg.type === 'weather:set') {
          const validWeather: WeatherCondition[] = ['clear', 'windy', 'overcast', 'rain', 'storm', 'fog', 'snow'];
          if (validWeather.includes(msg.weather)) {
            room.world.weather = msg.weather;
            broadcastToRoom(room, { type: 'weather:updated', weather: msg.weather }, clientId);
          }
          return;
        }

        if (msg.type === 'season:set') {
          const validSeasons: SeasonType[] = ['spring', 'summer', 'autumn', 'winter'];
          if (validSeasons.includes(msg.season)) {
            room.world.season = msg.season;
            broadcastToRoom(room, { type: 'season:updated', season: msg.season }, clientId);
          }
          return;
        }

        if (msg.type === 'time:set') {
          const t = Number(msg.timeOfDay);
          if (Number.isFinite(t)) {
            room.world.timeOfDay = ((t % 24) + 24) % 24;
            broadcastToRoom(room, { type: 'time:updated', timeOfDay: room.world.timeOfDay }, clientId);
          }
          return;
        }

        if (msg.type === 'chat:send') {
          const entry = room.players.get(clientId);
          const text = String(msg.text || '').trim().slice(0, 180);
          if (!entry || !text) return;
          broadcastToRoom(room, {
            type: 'chat:message',
            id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            senderId: clientId,
            senderName: entry.player.name,
            color: entry.player.color,
            text,
            timestamp: Date.now(),
          });
        }
      } catch {
        // Ignore malformed WebSocket frames
      }
    });

    ws.on('close', () => {
      if (joinedRoomCode && clientId) {
        const room = rooms.get(joinedRoomCode);
        if (room) {
          room.players.delete(clientId);
          broadcastToRoom(room, { type: 'player:left', id: clientId });
          if (room.players.size === 0) {
            rooms.delete(joinedRoomCode);
          }
        }
      }
    });
  });

  // Authoritative server clock tick for multiplayer rooms
  setInterval(() => {
    for (const room of rooms.values()) {
      room.world.timeOfDay = (room.world.timeOfDay + 0.025) % 24;
      broadcastToRoom(room, {
        type: 'time:updated',
        timeOfDay: room.world.timeOfDay,
      });
    }
  }, 4000);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TerraPixel server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
