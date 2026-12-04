import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Globe, Image as ImageIcon, Link2, Loader2, MapPin, Search, Sparkles, X } from 'lucide-react';
import { buildPresetWorld, PRESET_LOCATIONS } from '../data/presets';
import { WorldData } from '../types/game';

interface MapConverterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onWorldReady: (world: WorldData) => void;
}

type ConverterTab = 'interactive' | 'screenshot' | 'link';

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
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setScreenshotPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleConvert = async () => {
    setErrorMsg(null);
    setIsQuotaError(false);

    if (tab === 'link' && !linkInput.trim()) {
      setErrorMsg('Please paste a Google Maps URL, coordinates, or place name.');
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
              locationName: locationName || 'Uploaded Map Screenshot',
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
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800">
            <button
              type="button"
              onClick={() => switchTab('interactive')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'interactive'
                  ? 'bg-slate-800 text-amber-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              Interactive Map
            </button>
            <button
              type="button"
              onClick={() => switchTab('screenshot')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'screenshot'
                  ? 'bg-slate-800 text-amber-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              Screenshot Upload
            </button>
            <button
              type="button"
              onClick={() => switchTab('link')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'link'
                  ? 'bg-slate-800 text-amber-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              Link / Coordinates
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
                className="flex flex-col items-center justify-center gap-2 h-52 rounded-lg border-2 border-dashed border-slate-700 hover:border-amber-500/70 bg-slate-950/70 cursor-pointer transition-colors p-4 text-center"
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
                  <img
                    src={screenshotPreview}
                    alt="Uploaded Google Maps screenshot"
                    className="max-h-44 rounded object-contain"
                  />
                ) : (
                  <>
                    <ImageIcon className="w-8 h-8 text-amber-400" />
                    <span className="text-sm font-medium text-slate-200">
                      Drop a Google Maps screenshot here or click to browse
                    </span>
                    <span className="text-xs text-slate-500">
                      Supports PNG, JPEG, WebP · Roads, buildings, water, and trees are traced accurately
                    </span>
                  </>
                )}
              </label>
              <input
                type="text"
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="Optional area label (e.g. Malioboro Street, Yogyakarta)"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>
          )}

          {tab === 'link' && (
            <div className="space-y-3">
              <label className="block text-xs font-medium text-slate-300">
                Google Maps URL, Lat/Lng Coordinates, or Place Name
              </label>
              <input
                type="text"
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                placeholder="https://maps.google.com/?q=-6.1754,106.8272 or 35.6595, 139.7004 or Central Park NY"
                className="w-full px-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
              <input
                type="text"
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="World Display Name (optional)"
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
              disabled={loading || (tab === 'screenshot' && !screenshotPreview)}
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
