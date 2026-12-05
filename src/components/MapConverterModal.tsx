import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { FileUp, Globe, Image as ImageIcon, Link2, Loader2, MapPin, Search, Sparkles, X } from 'lucide-react';
import { buildPresetWorld, PRESET_LOCATIONS } from '../data/presets';
import {
  extractBoundaryFromScreenshotDataUrl,
  NormalizedPoint,
} from '../services/screenshotBoundaryTracer';
import { WorldData } from '../types/game';

interface MapConverterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onWorldReady: (world: WorldData) => void;
}

type ConverterTab = 'interactive' | 'screenshot' | 'link' | 'geojson';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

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
  onNearbyPlaces: (places: string[]) => void;
}

const InteractiveMapPicker: React.FC<InteractiveMapPickerProps> = ({
  selectedPos,
  locationLabel,
  onSelectPos,
  onNearbyPlaces,
}) => {
  const [searchText, setSearchText] = useState('');
  const { placesLib, suggestions, resetSession } = useAutocompleteSuggestions(searchText);

  useEffect(() => {
    if (!placesLib) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const PlaceCtor = (placesLib as unknown as {
          Place?: {
            searchNearby?: (req: Record<string, unknown>) => Promise<{
              places?: Array<{ displayName?: string; primaryTypeDisplayName?: string }>;
            }>;
          };
        }).Place;
        if (!PlaceCtor?.searchNearby) return;
        const result = await PlaceCtor.searchNearby({
          fields: ['displayName', 'primaryTypeDisplayName'],
          locationRestriction: {
            center: selectedPos,
            radius: 350,
          },
          maxResultCount: 8,
        });
        if (cancelled) return;
        const names = (result.places || [])
          .map((p) => {
            const name = p.displayName || '';
            const type = p.primaryTypeDisplayName ? ` (${p.primaryTypeDisplayName})` : '';
            return name ? `${name}${type}` : '';
          })
          .filter(Boolean);
        onNearbyPlaces(names);
      } catch {
        // Optional nearby place enrichment; safe to ignore if unavailable
        if (!cancelled) onNearbyPlaces([]);
      }
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, selectedPos, onNearbyPlaces]);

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
          Target: {locationLabel || 'Custom Map Pin'}
        </span>
        <span>
          {selectedPos.lat.toFixed(5)}, {selectedPos.lng.toFixed(5)}
        </span>
      </div>
    </div>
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
  const [nearbyPlaces, setNearbyPlaces] = useState<string[]>([]);
  const [linkInput, setLinkInput] = useState('');
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [screenshotMime, setScreenshotMime] = useState<string>('image/png');
  const [tracedBoundary, setTracedBoundary] = useState<NormalizedPoint[] | undefined>(undefined);
  const [tracingBoundary, setTracingBoundary] = useState(false);

  const [geojsonRingLngLat, setGeojsonRingLngLat] = useState<Array<[number, number]> | null>(null);
  const [geojsonPreviewPoly, setGeojsonPreviewPoly] = useState<NormalizedPoint[] | null>(null);
  const [geojsonFileName, setGeojsonFileName] = useState<string>('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isQuotaError, setIsQuotaError] = useState(false);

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
        const parsed = JSON.parse(String(reader.result || '{}')) as Record<string, unknown>;
        let geom: { type?: string; coordinates?: unknown } | null = null;
        let props: Record<string, unknown> = {};

        if (parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
          const feats = parsed.features as Array<{
            geometry?: { type?: string; coordinates?: unknown };
            properties?: Record<string, unknown>;
          }>;
          const match =
            feats.find(
              (f) => f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon'
            ) || feats[0];
          if (match?.geometry) {
            geom = match.geometry;
            props = match.properties || {};
          }
        } else if (parsed.type === 'Feature' && parsed.geometry) {
          geom = parsed.geometry as { type?: string; coordinates?: unknown };
          props = (parsed.properties as Record<string, unknown>) || {};
        } else if (parsed.type === 'Polygon' || parsed.type === 'MultiPolygon') {
          geom = parsed as { type?: string; coordinates?: unknown };
        }

        let ring: Array<[number, number]> | null = null;
        if (geom?.type === 'Polygon' && Array.isArray(geom.coordinates)) {
          const outer = geom.coordinates[0] as Array<[number, number]>;
          if (Array.isArray(outer) && outer.length >= 4) ring = outer;
        } else if (geom?.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
          const polys = geom.coordinates as Array<Array<Array<[number, number]>>>;
          for (const poly of polys) {
            if (poly[0] && (!ring || poly[0].length > ring.length)) {
              ring = poly[0];
            }
          }
        }

        if (!ring || ring.length < 4) {
          setErrorMsg('File GeoJSON harus berisi geometry Polygon atau MultiPolygon yang valid.');
          return;
        }

        const cleanRing: Array<[number, number]> = ring
          .filter((pt) => Array.isArray(pt) && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1])))
          .map((pt) => [Number(pt[0]), Number(pt[1])]);

        if (cleanRing.length < 4) {
          setErrorMsg('Koordinat Polygon di GeoJSON tidak valid.');
          return;
        }

        let minLng = Infinity;
        let maxLng = -Infinity;
        let minLat = Infinity;
        let maxLat = -Infinity;
        for (const [lo, la] of cleanRing) {
          if (lo < minLng) minLng = lo;
          if (lo > maxLng) maxLng = lo;
          if (la < minLat) minLat = la;
          if (la > maxLat) maxLat = la;
        }
        const midLat = (minLat + maxLat) * 0.5;
        const cosLat = Math.max(0.25, Math.cos((midLat * Math.PI) / 180));
        const spanLng = Math.max(1e-5, (maxLng - minLng) * cosLat);
        const spanLat = Math.max(1e-5, maxLat - minLat);
        const maxSpan = Math.max(spanLng, spanLat);
        const pad = 8;
        const drawSpan = 100 - pad * 2;
        const offsetX = pad + ((maxSpan - spanLng) / (2 * maxSpan)) * drawSpan;
        const offsetY = pad + ((maxSpan - spanLat) / (2 * maxSpan)) * drawSpan;

        const previewPts: NormalizedPoint[] = cleanRing.map(([lo, la]) => ({
          x: Math.round((offsetX + (((lo - minLng) * cosLat) / maxSpan) * drawSpan) * 10) / 10,
          y: Math.round((offsetY + ((maxLat - la) / maxSpan) * drawSpan) * 10) / 10,
        }));

        const propName =
          props.name ||
          props.NAME ||
          props.NAMOBJ ||
          props.DESA ||
          props.KELURAHAN ||
          props.WADMKD ||
          props.WADMKK;

        setGeojsonRingLngLat(cleanRing);
        setGeojsonPreviewPoly(previewPts);
        setGeojsonFileName(file.name);
        if (typeof propName === 'string' && propName.trim()) {
          setLocationName(propName.trim());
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
    if (tab === 'geojson' && (!geojsonRingLngLat || geojsonRingLngLat.length < 4)) {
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
              outerRingLngLat: geojsonRingLngLat,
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
              locationName,
              nearbyPlaces,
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
      onWorldReady(data.world);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="w-full max-w-3xl rounded-xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-display font-bold text-slate-100">
              Real-World Map Converter
            </h2>
            <p className="text-xs text-slate-400">
              Convert any Google Maps screenshot, link, or live region into a playable 16-bit pixel world.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close converter"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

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
                <APIProvider
                  apiKey={MAPS_API_KEY}
                  language="en"
                  region="US"
                >
                  <InteractiveMapPicker
                    selectedPos={selectedPos}
                    locationLabel={locationName}
                    onSelectPos={(pos, label) => {
                      setSelectedPos(pos);
                      if (label) setLocationName(label);
                    }}
                    onNearbyPlaces={setNearbyPlaces}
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
                      Detects red-orange dashed administrative borders &amp; cutout silhouettes automatically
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
                      : 'Tidak ada garis batas merah-oranye terdeteksi · AI akan membaca bentuk area.'}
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
                Fetches exact OSM/Overpass administrative boundary polygons, major traffic arteries, green zones (forest, farmland, rice paddies), and categorized landmarks.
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
                {geojsonPreviewPoly ? (
                  <div className="flex items-center gap-5">
                    <svg viewBox="0 0 100 100" className="w-32 h-32 rounded bg-slate-900 border border-slate-800 p-1">
                      <polygon
                        points={geojsonPreviewPoly.map((p) => `${p.x},${p.y}`).join(' ')}
                        fill="rgba(34,197,94,0.22)"
                        stroke="#FBBF24"
                        strokeWidth="2"
                        strokeDasharray="4,2"
                      />
                    </svg>
                    <div className="text-left space-y-1">
                      <div className="text-xs font-semibold text-amber-300">{geojsonFileName}</div>
                      <div className="text-[11px] text-slate-300 font-mono">
                        {geojsonRingLngLat?.length || 0} koordinat poligon
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Klik lagi untuk mengganti file GeoJSON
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
                      Mendukung FeatureCollection, Feature, Polygon, dan MultiPolygon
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
                (tab === 'geojson' && !geojsonRingLngLat)
              }
              onClick={() => void handleConvert()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Converting Real World...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Convert to Pixel World
                </>
              )}
            </button>
            <span className="text-xs text-slate-500">
              Generates terrain, roads, buildings, trees &amp; climate
            </span>
          </div>

          {/* Instant Sample Real-World Presets */}
          <div className="pt-3 border-t border-slate-800 space-y-2.5">
            <div className="text-xs font-medium text-slate-400">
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
      </div>
    </div>
  );
};
