import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  MapCameraChangedEvent,
  MapMouseEvent,
  Pin,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  ArrowLeft,
  Check,
  FileUp,
  Globe,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { buildPresetWorld, PRESET_LOCATIONS } from '../data/presets';
import { ParsedGeoJsonBundle, parseGeoJsonToBundle } from '../services/geojsonParser';
import {
  extractBoundaryFromScreenshotDataUrl,
  NormalizedPoint,
} from '../services/screenshotBoundaryTracer';
import {
  TileType,
  WorldData,
  WorldFeatureEntry,
  WorldFeatureGroup,
} from '../types/game';

interface MapConverterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onWorldReady: (world: WorldData) => void;
}

type ConverterTab = 'interactive' | 'screenshot' | 'link' | 'geojson';

interface NearbyPlaceDetail {
  name: string;
  primaryType?: string;
  lat?: number;
  lng?: number;
}

interface MapBoundsSnapshot {
  south: number;
  west: number;
  north: number;
  east: number;
  zoom: number;
}

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

const PREVIEW_TILE_COLORS: Record<number, string> = {
  [TileType.GRASS]: '#5c7c48',
  [TileType.ROAD_ASPHALT]: '#3e4550',
  [TileType.ROAD_COBBLE]: '#908578',
  [TileType.SIDEWALK]: '#b8afa3',
  [TileType.DIRT]: '#b6976a',
  [TileType.SAND]: '#d6be8a',
  [TileType.WATER_SHALLOW]: '#4c8fa6',
  [TileType.WATER_DEEP]: '#2a5f78',
  [TileType.PARK_GRASS]: '#729856',
  [TileType.PLAZA]: '#aca295',
  [TileType.FOREST_FLOOR]: '#365430',
  [TileType.CLIFF]: '#645448',
  [TileType.FARMLAND]: '#85613d',
  [TileType.RICE_PADDY]: '#478b68',
};

const BUILDING_CATEGORY_HEX: Record<string, string> = {
  housing: '#f59e0b',
  market: '#fb7185',
  public: '#38bdf8',
  worship: '#c084fc',
  industry: '#a3e635',
};

interface PlacePredictionLike {
  placeId?: string;
  text: { text: string };
  toPlace: () => {
    fetchFields: (opts: { fields: string[] }) => Promise<void>;
    displayName?: string;
    formattedAddress?: string;
    location?: { lat: () => number; lng: () => number };
  };
}

interface AutocompleteSuggestionLike {
  placePrediction?: PlacePredictionLike;
}

function useAutocompleteSuggestions(inputString: string) {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<unknown>(null);
  const lastKeyRef = useRef<string | null>(null);
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestionLike[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const trimmed = inputString.trim();

  useEffect(() => {
    if (!placesLib || !trimmed) {
      setSuggestions([]);
      setIsLoading(false);
      return;
    }
    const key = trimmed;
    if (lastKeyRef.current === key) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      lastKeyRef.current = key;
      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib as unknown as {
        AutocompleteSessionToken: new () => unknown;
        AutocompleteSuggestion: {
          fetchAutocompleteSuggestions: (req: {
            input: string;
            sessionToken: unknown;
          }) => Promise<{ suggestions: AutocompleteSuggestionLike[] }>;
        };
      };
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }
      setIsLoading(true);
      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (!cancelled) {
            setSuggestions(res.suggestions || []);
            setIsLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSuggestions([]);
            setIsLoading(false);
          }
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, trimmed]);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastKeyRef.current = null;
    setSuggestions([]);
  }, []);

  return { placesLib, suggestions, isLoading, resetSession };
}

interface InteractiveMapPickerProps {
  selectedPos: { lat: number; lng: number };
  locationLabel: string;
  onSelectPos: (pos: { lat: number; lng: number }, label?: string) => void;
  onBoundsChange: (bounds: MapBoundsSnapshot) => void;
  onNearbyPlaces: (places: string[], detailed: NearbyPlaceDetail[]) => void;
}

const InteractiveMapPicker: React.FC<InteractiveMapPickerProps> = ({
  selectedPos,
  locationLabel,
  onSelectPos,
  onBoundsChange,
  onNearbyPlaces,
}) => {
  const [searchText, setSearchText] = useState('');
  const [mapZoom, setMapZoom] = useState<number>(16);
  const { placesLib, suggestions, resetSession } = useAutocompleteSuggestions(searchText);

  const onNearbyRef = useRef(onNearbyPlaces);
  onNearbyRef.current = onNearbyPlaces;
  const onBoundsRef = useRef(onBoundsChange);
  onBoundsRef.current = onBoundsChange;

  const posKey = `${selectedPos.lat.toFixed(4)},${selectedPos.lng.toFixed(4)}`;
  const searchRadius = Math.max(300, Math.min(2400, Math.round(450 * Math.pow(2, 16 - mapZoom))));

  useEffect(() => {
    if (!placesLib) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const PlaceCtor = (placesLib as unknown as {
          Place?: {
            searchNearby?: (req: Record<string, unknown>) => Promise<{
              places?: Array<{
                displayName?: string;
                primaryTypeDisplayName?: string;
                primaryType?: string;
                location?: { lat: (() => number) | number; lng: (() => number) | number };
              }>;
            }>;
          };
        }).Place;
        if (!PlaceCtor?.searchNearby) return;
        const [latNum, lngNum] = posKey.split(',').map(Number);
        const result = await PlaceCtor.searchNearby({
          fields: ['displayName', 'primaryTypeDisplayName', 'primaryType', 'location'],
          locationRestriction: {
            center: { lat: latNum, lng: lngNum },
            radius: searchRadius,
          },
          maxResultCount: 16,
        });
        if (cancelled) return;
        const names: string[] = [];
        const detailed: NearbyPlaceDetail[] = [];
        for (const p of result.places || []) {
          const name = (p.displayName || '').trim();
          if (!name) continue;
          const typeLabel = p.primaryTypeDisplayName ? ` (${p.primaryTypeDisplayName})` : '';
          names.push(`${name}${typeLabel}`);
          const pLat =
            typeof p.location?.lat === 'function'
              ? p.location.lat()
              : typeof p.location?.lat === 'number'
              ? p.location.lat
              : undefined;
          const pLng =
            typeof p.location?.lng === 'function'
              ? p.location.lng()
              : typeof p.location?.lng === 'number'
              ? p.location.lng
              : undefined;
          detailed.push({
            name,
            primaryType: p.primaryType || p.primaryTypeDisplayName,
            lat: pLat,
            lng: pLng,
          });
        }
        onNearbyRef.current(names, detailed);
      } catch {
        if (!cancelled) onNearbyRef.current([], []);
      }
    }, 500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, posKey, searchRadius]);

  const handleSuggestionClick = async (suggestion: AutocompleteSuggestionLike) => {
    if (!placesLib || !suggestion.placePrediction) return;
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location'],
      });
      if (place.location) {
        onSelectPos(
          { lat: place.location.lat(), lng: place.location.lng() },
          place.displayName || place.formattedAddress || searchText
        );
      }
      setSearchText('');
      resetSession();
    } catch (err) {
      console.error('Place fetch failed:', err);
    }
  };

  const handleMapClick = (ev: MapMouseEvent) => {
    if (ev.detail.latLng) {
      onSelectPos({ lat: ev.detail.latLng.lat, lng: ev.detail.latLng.lng }, 'Custom Map Pin');
    }
  };

  const handleCameraChanged = (ev: MapCameraChangedEvent) => {
    const b = ev.detail.bounds;
    const z = Math.round(ev.detail.zoom);
    setMapZoom(z);
    if (b) {
      onBoundsRef.current({
        south: b.south,
        west: b.west,
        north: b.north,
        east: b.east,
        zoom: z,
      });
    }
  };

  return (
    <div className="space-y-3">
      <div className="relative">
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 focus-within:border-amber-500">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search real-world city, landmark, or street..."
            className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
        </div>
        {suggestions.length > 0 && (
          <ul className="absolute left-0 right-0 top-full mt-1 z-30 bg-slate-900 border border-slate-700 rounded-lg max-h-48 overflow-y-auto shadow-xl">
            {suggestions.map((s) => {
              const pred = s.placePrediction;
              if (!pred) return null;
              return (
                <li key={pred.placeId || pred.text.text}>
                  <button
                    type="button"
                    onClick={() => void handleSuggestionClick(s)}
                    className="w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {pred.text.text}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="w-full h-72 rounded-lg overflow-hidden border border-slate-700 bg-slate-950 relative">
        <GoogleMap
          center={selectedPos}
          defaultZoom={16}
          mapId="DEMO_MAP_ID"
          gestureHandling="greedy"
          disableDefaultUI={false}
          onClick={handleMapClick}
          onCameraChanged={handleCameraChanged}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{ width: '100%', height: '100%' }}
        >
          <AdvancedMarker position={selectedPos}>
            <Pin background="#F59E0B" glyphColor="#0F172A" borderColor="#FFFBEB" />
          </AdvancedMarker>
        </GoogleMap>
      </div>

      <div className="flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums">
        <span className="truncate max-w-md">
          Target: {locationLabel || 'Custom Map Pin'} · Radius {searchRadius}m
        </span>
        <span>
          {selectedPos.lat.toFixed(5)}, {selectedPos.lng.toFixed(5)}
        </span>
      </div>
    </div>
  );
};

interface WorldPreviewCanvasProps {
  world: WorldData;
  focusedFeature: WorldFeatureEntry | null;
}

const WorldPreviewCanvas: React.FC<WorldPreviewCanvasProps> = ({ world, focusedFeature }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 240;
    canvas.width = size;
    canvas.height = size;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, size, size);

    const sx = size / world.width;
    const sy = size / world.height;

    for (let y = 0; y < world.height; y++) {
      for (let x = 0; x < world.width; x++) {
        const t = world.tiles[y * world.width + x];
        ctx.fillStyle = PREVIEW_TILE_COLORS[t] || '#5c7c48';
        ctx.fillRect(Math.floor(x * sx), Math.floor(y * sy), Math.ceil(sx), Math.ceil(sy));
      }
    }

    if (world.administrativeBoundary && world.administrativeBoundary.length >= 3) {
      ctx.save();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      world.administrativeBoundary.forEach((pt, idx) => {
        const px = pt.x * sx;
        const py = pt.y * sy;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    for (const b of world.buildings) {
      ctx.fillStyle = BUILDING_CATEGORY_HEX[b.category ?? 'housing'] || '#f59e0b';
      ctx.fillRect(
        Math.round(b.x * sx),
        Math.round(b.y * sy),
        Math.max(3, Math.round(b.w * sx)),
        Math.max(3, Math.round(b.h * sy))
      );
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.7;
      ctx.strokeRect(
        Math.round(b.x * sx),
        Math.round(b.y * sy),
        Math.max(3, Math.round(b.w * sx)),
        Math.max(3, Math.round(b.h * sy))
      );
    }

    if (focusedFeature) {
      const fx = focusedFeature.x * sx;
      const fy = focusedFeature.y * sy;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(fx, fy, 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(fx, fy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [world, focusedFeature]);

  return (
    <canvas
      ref={canvasRef}
      className="w-56 h-56 rounded-lg border border-slate-700 bg-slate-950 shrink-0"
    />
  );
};

export const MapConverterModal: React.FC<MapConverterModalProps> = ({
  isOpen,
  onClose,
  onWorldReady,
}) => {
  const [tab, setTab] = useState<ConverterTab>(MAPS_API_KEY ? 'interactive' : 'screenshot');
  const [scaleRatio, setScaleRatio] = useState<number>(4);
  const [selectedPos, setSelectedPos] = useState({ lat: 35.6595, lng: 139.7004 });
  const [locationName, setLocationName] = useState('Shibuya Crossing, Tokyo');
  const [mapBounds, setMapBounds] = useState<MapBoundsSnapshot | null>(null);
  const [nearbyPlaces, setNearbyPlaces] = useState<string[]>([]);
  const [nearbyPlacesDetailed, setNearbyPlacesDetailed] = useState<NearbyPlaceDetail[]>([]);
  const [linkInput, setLinkInput] = useState('');
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [screenshotMime, setScreenshotMime] = useState<string>('image/png');
  const [tracedBoundary, setTracedBoundary] = useState<NormalizedPoint[] | undefined>(undefined);
  const [tracingBoundary, setTracingBoundary] = useState(false);

  const [geojsonBundle, setGeojsonBundle] = useState<ParsedGeoJsonBundle | null>(null);
  const [geojsonFileName, setGeojsonFileName] = useState<string>('');

  const [reviewWorld, setReviewWorld] = useState<WorldData | null>(null);
  const [reviewFilter, setReviewFilter] = useState<'all' | WorldFeatureGroup>('all');
  const [reviewSearch, setReviewSearch] = useState('');
  const [focusedFeature, setFocusedFeature] = useState<WorldFeatureEntry | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isQuotaError, setIsQuotaError] = useState(false);

  const handleNearbyUpdate = useCallback((names: string[], detailed: NearbyPlaceDetail[]) => {
    setNearbyPlaces(names);
    setNearbyPlacesDetailed(detailed);
  }, []);

  const reviewFeatures = useMemo(() => {
    if (!reviewWorld?.recognition?.features) return [];
    const q = reviewSearch.trim().toLowerCase();
    return reviewWorld.recognition.features.filter((f) => {
      if (reviewFilter !== 'all' && f.group !== reviewFilter) return false;
      if (q && !f.name.toLowerCase().includes(q) && !f.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [reviewWorld, reviewFilter, reviewSearch]);

  if (!isOpen) return null;

  const scaleDescription =
    scaleRatio <= 3
      ? '1:2 – 1:3 Micro-Scale · 160×160 tiles · Individual buildings, sidewalks & streetlamps'
      : scaleRatio <= 8
      ? '1:4 – 1:8 Neighborhood · 144×144 tiles · City blocks, parks & avenues'
      : scaleRatio <= 20
      ? '1:10 – 1:20 Quarter · 128×128 tiles · Broad road network & plazas'
      : '1:25 – 1:50 District · 112×112 tiles · Regional highways & landmarks';

  const switchTab = (next: ConverterTab) => {
    setTab(next);
    setErrorMsg(null);
    setIsQuotaError(false);
  };

  const handleFileChange = (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrorMsg('Please upload a PNG, JPEG, or WebP map screenshot.');
      setIsQuotaError(false);
      return;
    }
    setErrorMsg(null);
    setIsQuotaError(false);
    setScreenshotMime(file.type);
    setTracedBoundary(undefined);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        setScreenshotPreview(dataUrl);
        setTracingBoundary(true);
        void extractBoundaryFromScreenshotDataUrl(dataUrl).then((poly) => {
          setTracedBoundary(poly);
          setTracingBoundary(false);
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleGeoJsonFile = (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setIsQuotaError(false);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}')) as unknown;
        const bundle = parseGeoJsonToBundle(parsed);
        if (!bundle) {
          setErrorMsg('File GeoJSON harus berisi Polygon atau MultiPolygon batas wilayah yang valid.');
          return;
        }
        setGeojsonBundle(bundle);
        setGeojsonFileName(file.name);
        if (bundle.locationName) {
          setLocationName(bundle.locationName);
        } else {
          setLocationName(file.name.replace(/\.(geo)?json$/i, ''));
        }
      } catch {
        setErrorMsg('Gagal membaca file GeoJSON. Pastikan format JSON valid.');
      }
    };
    reader.readAsText(file);
  };

  const handleConvert = async () => {
    setErrorMsg(null);
    setIsQuotaError(false);

    if (tab === 'link' && !linkInput.trim()) {
      setErrorMsg('Please paste a Google Maps URL, coordinates, or place name.');
      return;
    }
    if (tab === 'geojson' && !geojsonBundle) {
      setErrorMsg('Please upload a valid GeoJSON polygon file first.');
      return;
    }

    setLoading(true);
    try {
      const payload =
        tab === 'screenshot'
          ? {
              mode: 'screenshot',
              imageBase64: screenshotPreview,
              mimeType: screenshotMime,
              tracedBoundary,
              locationName: locationName || 'Uploaded Map Screenshot',
              scaleRatio,
            }
          : tab === 'geojson'
          ? {
              mode: 'geojson',
              outerRingLngLat: geojsonBundle!.outerRingLngLat,
              embeddedRoads: geojsonBundle!.embeddedRoads,
              embeddedZones: geojsonBundle!.embeddedZones,
              embeddedBuildings: geojsonBundle!.embeddedBuildings,
              embeddedObjects: geojsonBundle!.embeddedObjects,
              locationName: locationName || geojsonFileName || 'GeoJSON Territory',
              scaleRatio,
            }
          : tab === 'link'
          ? {
              mode: 'link',
              queryOrUrl: linkInput.trim(),
              locationName: locationName || undefined,
              scaleRatio,
            }
          : {
              mode: 'interactive',
              lat: selectedPos.lat,
              lng: selectedPos.lng,
              mapBounds: mapBounds || undefined,
              locationName,
              nearbyPlaces,
              nearbyPlacesDetailed,
              scaleRatio,
            };

      const res = await fetch('/api/maps/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const rawText = await res.text();
      let data: { world?: WorldData; error?: string; isQuotaError?: boolean } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = { error: rawText || 'Unexpected server response.' };
      }

      if (!res.ok || !data.world) {
        if (res.status === 429 || data.isQuotaError) {
          setIsQuotaError(true);
        }
        throw new Error(data.error || 'Failed to convert real-world map.');
      }

      setReviewWorld(data.world);
      setReviewFilter('all');
      setReviewSearch('');
      setFocusedFeature(null);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmEnterWorld = () => {
    if (!reviewWorld) return;
    onWorldReady(reviewWorld);
    setReviewWorld(null);
    onClose();
  };

  const counts = reviewWorld?.recognition?.counts;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="w-full max-w-3xl rounded-xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-display font-bold text-slate-100">
              {reviewWorld ? 'Review Objek & Tata Wilayah Peta' : 'Real-World Map Converter'}
            </h2>
            <p className="text-xs text-slate-400">
              {reviewWorld
                ? `${reviewWorld.name} · Skala 1:${reviewWorld.scaleRatio} · ${reviewWorld.width}×${reviewWorld.height} tile`
                : 'Convert any Google Maps region, screenshot, link, or GeoJSON into a playable 16-bit pixel world.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setReviewWorld(null);
              onClose();
            }}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close converter"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {reviewWorld ? (
          <div className="p-6 space-y-4 overflow-y-auto">
            <div className="flex flex-col md:flex-row gap-5">
              <div className="space-y-2 flex flex-col items-center md:items-start">
                <WorldPreviewCanvas world={reviewWorld} focusedFeature={focusedFeature} />
                <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                  Batas wilayah: {reviewWorld.recognition?.boundaryVertices ?? 0} titik ·{' '}
                  {reviewWorld.recognition?.sourceMode?.toUpperCase() || 'MAP'}
                </div>
              </div>

              <div className="flex-1 min-w-0 space-y-3">
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Bangunan</div>
                    <div className="text-base font-bold font-mono text-amber-400 tabular-nums">
                      {counts?.buildingsTotal ?? reviewWorld.buildings.length}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Zona Hijau</div>
                    <div className="text-base font-bold font-mono text-emerald-400 tabular-nums">
                      {counts?.greenZones ?? 0}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Jalan</div>
                    <div className="text-base font-bold font-mono text-slate-200 tabular-nums">
                      {counts?.roads ?? 0}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Objek</div>
                    <div className="text-base font-bold font-mono text-sky-400 tabular-nums">
                      {counts?.objects ?? 0}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Ibadah &amp; Umum</div>
                    <div className="text-base font-bold font-mono text-purple-300 tabular-nums">
                      {(counts?.worship ?? 0) + (counts?.public ?? 0)}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                  Perumahan {counts?.housing ?? 0} · Pasar {counts?.market ?? 0} · Umum {counts?.public ?? 0} · Ibadah {counts?.worship ?? 0} · Industri {counts?.industry ?? 0} · Perairan {counts?.waterZones ?? 0}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', 'Semua'],
                      ['building', 'Bangunan'],
                      ['zone', 'Kawasan'],
                      ['road', 'Jalan'],
                      ['object', 'Objek'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setReviewFilter(key)}
                      className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                        reviewFilter === key
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800">
                  <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={reviewSearch}
                    onChange={(e) => setReviewSearch(e.target.value)}
                    placeholder="Cari bangunan, kawasan, jalan, jembatan..."
                    className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                </div>

                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950 divide-y divide-slate-800/70">
                  {reviewFeatures.length === 0 ? (
                    <div className="p-3 text-xs text-slate-500 text-center">
                      Tidak ada fitur yang cocok dengan filter.
                    </div>
                  ) : (
                    reviewFeatures.map((feat) => {
                      const selected = focusedFeature?.id === feat.id;
                      return (
                        <button
                          key={feat.id}
                          type="button"
                          onClick={() => setFocusedFeature(feat)}
                          className={`w-full text-left px-3 py-1.5 flex items-center justify-between gap-3 text-xs transition-colors cursor-pointer ${
                            selected ? 'bg-sky-950/60 text-sky-200' : 'hover:bg-slate-900 text-slate-200'
                          }`}
                        >
                          <span className="truncate font-medium">{feat.name}</span>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0 tabular-nums">
                            {feat.category}
                            {feat.source ? ` · ${feat.source.toUpperCase()}` : ''} · {feat.x},{feat.y}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setReviewWorld(null)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Ubah Sumber Peta
              </button>
              <button
                type="button"
                onClick={handleConfirmEnterWorld}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                Masuk ke Dunia Pixel
              </button>
            </div>
          </div>
        ) : (
          <div className="p-6 space-y-5 overflow-y-auto">
            {/* Input Mode Tabs */}
            <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800">
              <button
                type="button"
                onClick={() => switchTab('interactive')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'interactive'
                    ? 'bg-slate-800 text-amber-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                Interactive Map
              </button>
              <button
                type="button"
                onClick={() => switchTab('screenshot')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'screenshot'
                    ? 'bg-slate-800 text-amber-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                Screenshot Trace
              </button>
              <button
                type="button"
                onClick={() => switchTab('link')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'link'
                    ? 'bg-slate-800 text-amber-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                Link / Name
              </button>
              <button
                type="button"
                onClick={() => switchTab('geojson')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'geojson'
                    ? 'bg-slate-800 text-amber-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <FileUp className="w-3.5 h-3.5 shrink-0" />
                GeoJSON Polygon
              </button>
            </div>

            {/* Tab Panels */}
            {tab === 'interactive' && (
              <div>
                {MAPS_API_KEY ? (
                  <APIProvider apiKey={MAPS_API_KEY} language="en" region="US">
                    <InteractiveMapPicker
                      selectedPos={selectedPos}
                      locationLabel={locationName}
                      onSelectPos={(pos, label) => {
                        setSelectedPos(pos);
                        if (label) setLocationName(label);
                      }}
                      onBoundsChange={setMapBounds}
                      onNearbyPlaces={handleNearbyUpdate}
                    />
                  </APIProvider>
                ) : (
                  <div className="p-6 rounded-lg border border-slate-700 bg-slate-950 text-sm text-slate-300">
                    Interactive Google Maps requires a configured Maps API key. Use Screenshot Upload or Link/Coordinates tabs, or load a preset world below.
                  </div>
                )}
              </div>
            )}

            {tab === 'screenshot' && (
              <div className="space-y-3">
                <label
                  className="relative flex flex-col items-center justify-center gap-2 h-52 rounded-lg border-2 border-dashed border-slate-700 hover:border-amber-500/70 bg-slate-950/70 cursor-pointer transition-colors p-4 text-center overflow-hidden"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleFileChange(e.dataTransfer.files[0]);
                  }}
                >
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleFileChange(e.target.files?.[0])}
                  />
                  {screenshotPreview ? (
                    <div className="relative h-44 flex items-center justify-center">
                      <img
                        src={screenshotPreview}
                        alt="Uploaded Google Maps screenshot"
                        className="max-h-44 rounded object-contain"
                      />
                      {tracedBoundary && tracedBoundary.length >= 6 && (
                        <svg
                          viewBox="0 0 100 100"
                          preserveAspectRatio="none"
                          className="absolute inset-0 w-full h-full pointer-events-none"
                        >
                          <polygon
                            points={tracedBoundary.map((p) => `${p.x},${p.y}`).join(' ')}
                            fill="rgba(249,115,22,0.12)"
                            stroke="#FBBF24"
                            strokeWidth="1.2"
                            strokeDasharray="3,2"
                          />
                        </svg>
                      )}
                    </div>
                  ) : (
                    <>
                      <ImageIcon className="w-8 h-8 text-amber-400" />
                      <span className="text-sm font-medium text-slate-200">
                        Drop a Google Maps screenshot or boundary cutout here
                      </span>
                      <span className="text-xs text-slate-500">
                        Detects dashed administrative borders, buildings, roads, fields &amp; landmarks automatically
                      </span>
                    </>
                  )}
                </label>

                {screenshotPreview && (
                  <div className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded bg-slate-950 border border-slate-800">
                    <span className={tracedBoundary ? 'text-amber-300 font-medium' : 'text-slate-400'}>
                      {tracingBoundary
                        ? 'Mendeteksi garis batas administratif...'
                        : tracedBoundary
                        ? `Batas administratif terdeteksi otomatis (${tracedBoundary.length} titik)`
                        : 'Tidak ada garis batas putus-putus terdeteksi · AI akan membaca bentuk area.'}
                    </span>
                  </div>
                )}

                <input
                  type="text"
                  value={locationName}
                  onChange={(e) => setLocationName(e.target.value)}
                  placeholder="Area label (e.g. Desa Pengkelak Mas)"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>
            )}

            {tab === 'link' && (
              <div className="space-y-3">
                <label className="block text-xs font-medium text-slate-300">
                  Administrative City / Village Name, Google Maps URL, or Coordinates
                </label>
                <input
                  type="text"
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  placeholder="e.g. Desa Pengkelak Mas, Kecamatan Sakra Barat, Kota Bandung, or https://maps.google.com/?q=..."
                  className="w-full px-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
                <p className="text-[11px] text-slate-400">
                  Fetches OSM/Overpass administrative boundary polygons, road networks, buildings, green zones, ponds, bridges &amp; landmarks.
                </p>
                <input
                  type="text"
                  value={locationName}
                  onChange={(e) => setLocationName(e.target.value)}
                  placeholder="Custom World Display Name (optional)"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>
            )}

            {tab === 'geojson' && (
              <div className="space-y-3">
                <label
                  className="flex flex-col items-center justify-center gap-2 h-48 rounded-lg border-2 border-dashed border-slate-700 hover:border-amber-500/70 bg-slate-950/70 cursor-pointer transition-colors p-4 text-center"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleGeoJsonFile(e.dataTransfer.files[0]);
                  }}
                >
                  <input
                    type="file"
                    accept=".geojson,.json,application/geo+json,application/json"
                    className="hidden"
                    onChange={(e) => handleGeoJsonFile(e.target.files?.[0])}
                  />
                  {geojsonBundle ? (
                    <div className="flex items-center gap-5">
                      <svg viewBox="0 0 100 100" className="w-32 h-32 rounded bg-slate-900 border border-slate-800 p-1 shrink-0">
                        <polygon
                          points={geojsonBundle.previewBoundary.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="rgba(34,197,94,0.18)"
                          stroke="#FBBF24"
                          strokeWidth="1.8"
                          strokeDasharray="4,2"
                        />
                        {geojsonBundle.embeddedRoads.map((rd, idx) => (
                          <polyline
                            key={`rd-${idx}`}
                            points={(rd.waypoints || [{ x: rd.x1, y: rd.y1 }, { x: rd.x2, y: rd.y2 }])
                              .map((p) => `${p.x},${p.y}`)
                              .join(' ')}
                            fill="none"
                            stroke="#94a3b8"
                            strokeWidth="1.2"
                          />
                        ))}
                        {geojsonBundle.embeddedBuildings.map((b, idx) => (
                          <rect
                            key={`bld-${idx}`}
                            x={b.x}
                            y={b.y}
                            width={Math.max(2, b.w)}
                            height={Math.max(2, b.h)}
                            fill="#f59e0b"
                          />
                        ))}
                        {geojsonBundle.embeddedObjects.map((o, idx) => (
                          <circle key={`obj-${idx}`} cx={o.x} cy={o.y} r="1.6" fill="#38bdf8" />
                        ))}
                      </svg>
                      <div className="text-left space-y-1">
                        <div className="text-xs font-semibold text-amber-300">{geojsonFileName}</div>
                        <div className="text-[11px] text-slate-300 font-mono tabular-nums">
                          {geojsonBundle.outerRingLngLat.length} titik batas ·{' '}
                          {geojsonBundle.embeddedBuildings.length} bangunan ·{' '}
                          {geojsonBundle.embeddedRoads.length} jalan ·{' '}
                          {geojsonBundle.embeddedZones.length} zona ·{' '}
                          {geojsonBundle.embeddedObjects.length} objek
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Akan diperkaya otomatis dengan data OSM sesuai kotak koordinat GeoJSON
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <FileUp className="w-8 h-8 text-amber-400" />
                      <span className="text-sm font-medium text-slate-200">
                        Drop file .geojson / .json batas wilayah desa atau kota
                      </span>
                      <span className="text-xs text-slate-500">
                        Membaca Polygon batas plus layer bangunan, jalan, sawah, sungai &amp; objek di dalamnya
                      </span>
                    </>
                  )}
                </label>
                <input
                  type="text"
                  value={locationName}
                  onChange={(e) => setLocationName(e.target.value)}
                  placeholder="Nama wilayah (otomatis terbaca dari properti GeoJSON jika tersedia)"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>
            )}

            {/* Scale Slider up to 1:2 */}
            <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Pixel World Scale Ratio
                </span>
                <span className="font-mono text-sm font-semibold text-amber-400 tabular-nums">
                  1 : {scaleRatio}
                </span>
              </div>
              <input
                type="range"
                min={2}
                max={50}
                step={1}
                value={scaleRatio}
                onChange={(e) => setScaleRatio(Number(e.target.value))}
                className="w-full accent-amber-500 cursor-pointer"
              />
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>1:2 (Max Detail)</span>
                <span>1:10</span>
                <span>1:25</span>
                <span>1:50 (District)</span>
              </div>
              <p className="text-xs text-slate-400">{scaleDescription}</p>
            </div>

            {errorMsg && (
              <div
                className={`px-3.5 py-2.5 rounded-lg border text-xs space-y-1 ${
                  isQuotaError
                    ? 'bg-amber-950/60 border-amber-600/70 text-amber-200'
                    : 'bg-red-950/60 border-red-700/70 text-red-200'
                }`}
              >
                <p className="font-semibold">
                  {isQuotaError ? 'Gemini API Rate Limit / Quota Reached' : 'Conversion Error'}
                </p>
                <p>{errorMsg}</p>
              </div>
            )}

            {/* Primary Convert Action */}
            <div className="flex items-center justify-between gap-4 pt-1">
              <button
                type="button"
                disabled={
                  loading ||
                  (tab === 'screenshot' && !screenshotPreview) ||
                  (tab === 'geojson' && !geojsonBundle)
                }
                onClick={() => void handleConvert()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Menganalisis Peta...
                  </>
                ) : (
                  <>
                    <Layers className="w-4 h-4" />
                    Analyze &amp; Preview Map
                  </>
                )}
              </button>
              <span className="text-xs text-slate-500">
                Review detected buildings, zones, roads &amp; objects before entering world
              </span>
            </div>

            {/* Instant Sample Real-World Presets */}
            <div className="pt-3 border-t border-slate-800 space-y-2.5">
              <div className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                Instant Real-World Presets (at selected 1:{scaleRatio} scale)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {PRESET_LOCATIONS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      onWorldReady(buildPresetWorld(preset.id, scaleRatio));
                      onClose();
                    }}
                    className="text-left p-3 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 transition-colors cursor-pointer space-y-1"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                      <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span className="truncate">{preset.label}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 line-clamp-2">{preset.subtitle}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

