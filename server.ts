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
  GroundingCitation,
  RemotePlayer,
  RtsUnit,
  SeasonType,
  SemanticMapBlueprint,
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
      description: 'Optional border behavior outside outerBoundary: coast_and_mountains, island_ocean, or mountain_valley',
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
      description: 'Optional 8..28 vertex polygon tracing the real-world region, island, prefecture, or coastline silhouette (0..100).',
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
            description: 'Optional 2..10 smooth polyline vertices tracing curved avenues, coastlines, or mountain roads.',
            items: POINT_SCHEMA,
          },
          kind: { type: Type.STRING, description: 'highway, street, alley, or bridge' },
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
            description: 'Optional 4..20 vertex polygon tracing irregular parks, lakes, rivers, wards, or districts.',
            items: POINT_SCHEMA,
          },
          kind: { type: Type.STRING, description: 'water, park, plaza, sand, cliff, urban_district, or forest' },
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
          label: { type: Type.STRING },
        },
        required: ['x', 'y', 'w', 'h', 'stories', 'style', 'label'],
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

function sanitizeBlueprint(raw: Partial<SemanticMapBlueprint>, fallbackLabel: string): SemanticMapBlueprint {
  const validBiomes = ['temperate', 'coastal', 'urban', 'desert', 'alpine', 'tropical'] as const;
  const validWeather = ['clear', 'overcast', 'rain', 'storm', 'fog', 'snow'] as const;
  const validRoadKinds = ['highway', 'street', 'alley', 'bridge'] as const;
  const validZoneKinds = ['water', 'park', 'plaza', 'sand', 'cliff', 'urban_district', 'forest'] as const;
  const validStyles = ['apartment', 'house', 'commercial', 'civic', 'tower', 'warehouse'] as const;
  const validExtModes = ['coast_and_mountains', 'island_ocean', 'mountain_valley'] as const;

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
    biome: validBiomes.includes(raw.biome as (typeof validBiomes)[number])
      ? (raw.biome as SemanticMapBlueprint['biome'])
      : 'urban',
    suggestedWeather: validWeather.includes(raw.suggestedWeather as (typeof validWeather)[number])
      ? (raw.suggestedWeather as WeatherCondition)
      : 'clear',
    treeDensity: clamp100(raw.treeDensity, 32),
    exteriorMode: validExtModes.includes(raw.exteriorMode as (typeof validExtModes)[number])
      ? raw.exteriorMode
      : undefined,
    bayAnchor:
      raw.bayAnchor && typeof raw.bayAnchor === 'object'
        ? { x: clamp100(raw.bayAnchor.x, 80), y: clamp100(raw.bayAnchor.y, 60) }
        : undefined,
    spawnHint:
      raw.spawnHint && typeof raw.spawnHint === 'object'
        ? { x: clamp100(raw.spawnHint.x, 50), y: clamp100(raw.spawnHint.y, 50) }
        : undefined,
    outerBoundary: sanitizePoly(raw.outerBoundary, 36),
    roads: (Array.isArray(raw.roads) ? raw.roads : []).slice(0, 32).map((r) => ({
      x1: clamp100(r.x1, 10),
      y1: clamp100(r.y1, 50),
      x2: clamp100(r.x2, 90),
      y2: clamp100(r.y2, 50),
      waypoints:
        Array.isArray(r.waypoints) && r.waypoints.length >= 2
          ? r.waypoints.slice(0, 12).map((p) => ({ x: clamp100(p?.x, 50), y: clamp100(p?.y, 50) }))
          : undefined,
      kind: validRoadKinds.includes(r.kind as (typeof validRoadKinds)[number])
        ? r.kind
        : 'street',
    })),
    zones: (Array.isArray(raw.zones) ? raw.zones : []).slice(0, 20).map((z) => ({
      x: clamp100(z.x, 10),
      y: clamp100(z.y, 10),
      w: Math.max(3, Math.min(95, clamp100(z.w, 15))),
      h: Math.max(3, Math.min(95, clamp100(z.h, 15))),
      polygon: sanitizePoly(z.polygon, 28),
      kind: validZoneKinds.includes(z.kind as (typeof validZoneKinds)[number])
        ? z.kind
        : 'park',
    })),
    buildings: (Array.isArray(raw.buildings) ? raw.buildings : []).slice(0, 40).map((b, idx) => ({
      x: clamp100(b.x, 20),
      y: clamp100(b.y, 20),
      w: Math.max(3, Math.min(22, clamp100(b.w, 8))),
      h: Math.max(3, Math.min(22, clamp100(b.h, 8))),
      stories: Math.max(1, Math.min(4, Math.round(Number(b.stories) || 2))),
      style: validStyles.includes(b.style as (typeof validStyles)[number])
        ? b.style
        : 'commercial',
      label: String(b.label || `Building ${idx + 1}`).slice(0, 48),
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
        queryOrUrl,
        lat,
        lng,
        locationName,
        nearbyPlaces,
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

        const imageHash = crypto.createHash('sha256').update(cleanBase64).digest('hex').slice(0, 20);
        const cacheKey = `screenshot:${imageHash}:${String(locationName || '').trim()}`;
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
        const promptText = `Analyze this Google Maps / satellite / street map / regional boundary screenshot carefully.
Convert the visible geography into an organic, non-boxy normalized 0..100 coordinate layout for a 16-bit pixel-art open-world RPG & RTS map at 1:${safeScale} scale.
Rules:
- If the image shows a prefecture, island, city boundary, or coastline silhouette, trace its real irregular outline in outerBoundary (10..28 vertices) and set exteriorMode ('coast_and_mountains', 'island_ocean', or 'mountain_valley') plus bayAnchor if coastal.
- Trace EVERY major road, curved avenue, highway, river bridge, and street using smooth waypoints arrays (2..8 vertices per curved road) in normalized 0..100 coordinates.
- Trace water bodies (bays, rivers, canals, coastlines, lakes), green parks/forests, and highlighted wards/districts using irregular polygon arrays on zones (never force square boxes when shapes curve!).
- Set spawnHint near the main landmark, crossing, or highlighted district.
- Place building footprints matching visible building blocks or district landmarks, with stories (1-4), style, and meaningful labels.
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
        const blueprint = sanitizeBlueprint(parsed, String(locationName || 'Screenshot Region'));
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

      const cleanNearby = Array.isArray(nearbyPlaces)
        ? nearbyPlaces.map((p) => String(p).trim()).filter(Boolean).slice(0, 10)
        : [];

      const cacheKey = `geo:${resolvedLat !== undefined ? resolvedLat.toFixed(4) : ''},${
        resolvedLng !== undefined ? resolvedLng.toFixed(4) : ''
      }:${placeHint.toLowerCase()}:${cleanNearby.join('|')}`;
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

      // Use Google Maps grounding when needed (skip extra round-trip if live Google Maps Places data was already supplied from the interactive picker)
      const shouldRunGrounding = mode === 'link' || cleanNearby.length === 0;
      if (shouldRunGrounding) {
        try {
          const groundingPrompt = `Summarize the real-world geography, main street grid directions, nearby landmarks, parks, waterways, coastal edges, and building density around: "${placeHint}"${
            resolvedLat !== undefined && resolvedLng !== undefined
              ? ` (coordinates ${resolvedLat.toFixed(5)}, ${resolvedLng.toFixed(5)})`
              : ''
          }. Keep it concise and focus on spatial layout (N/S/E/W roads, plazas, rivers, parks, named buildings).`;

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
          // If optional grounding enrichment hits a transient 429 rate limit, proceed with direct single-call Gemini synthesis
          console.warn('Google Maps grounding step skipped due to upstream limit:', parsedGroundingErr.statusText);
        }
      }

      // Structured 0..100 SemanticMapBlueprint synthesis (with automatic 429 retry + lite fallback)
      const synthesisPrompt = `Convert this real-world location into an authentic, organic 0..100 normalized pixel-map blueprint at 1:${safeScale} scale (avoid boxy square grids—use curved waypoints and polygon zones matching real geography!).
Target Location: ${placeHint || 'Real World Region'}
${resolvedLat !== undefined && resolvedLng !== undefined ? `Coordinates: ${resolvedLat.toFixed(5)}, ${resolvedLng.toFixed(5)}` : ''}
${cleanNearby.length > 0 ? `Nearby real-world places from Google Maps: ${cleanNearby.join(', ')}` : ''}
${groundedText ? `\nGrounded Geographic Context:\n${groundedText}` : ''}

Produce:
- outerBoundary polygon if this location has a recognizable coastline, island, river bend, or district/city boundary (plus exteriorMode and bayAnchor).
- curved roads with waypoints (4-10 roads/streets/bridges matching real diagonal & curving street geometry).
- authentic polygon zones (parks, rivers/canals/coastlines, plazas, urban_district, forest).
- 8-18 distinct named building footprints, biome, climate weather, elevationHills, spawnHint, and realistic treeDensity.`;

      const blueprintRes = await generateContentWithResilience(ai, {
        contents: synthesisPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: SEMANTIC_BLUEPRINT_SCHEMA,
        },
      });

      const parsedBp = safeParseJsonObject<Partial<SemanticMapBlueprint>>(blueprintRes.text);
      const blueprint = sanitizeBlueprint(parsedBp, placeHint || 'Real World Region');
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
            room.world.tiles[idx] = Math.max(0, Math.min(11, Math.floor(msg.tileType)));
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
