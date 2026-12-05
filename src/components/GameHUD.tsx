import React from 'react';
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  Flower2,
  Globe,
  Hammer,
  Layers,
  Leaf,
  MapPin,
  Pause,
  Pickaxe,
  ScanSearch,
  Shield,
  Snowflake,
  Sun,
  Swords,
  Users,
  Volume2,
  VolumeX,
  Wind,
  Wrench,
} from 'lucide-react';
import {
  AmbientNpc,
  GroundingCitation,
  HudSnapshot,
  PlayMode,
  RtsUnit,
  SeasonType,
  WeatherCondition,
  WorldData,
} from '../types/game';
import { MinimapPanel } from './MinimapPanel';

interface GameHUDProps {
  hud: HudSnapshot;
  world: WorldData;
  npcs: AmbientNpc[];
  units: RtsUnit[];
  viewport?: { minX: number; minY: number; w: number; h: number };
  showZoneLabels: boolean;
  worldName: string;
  originLabel: string;
  scaleRatio: number;
  citations?: GroundingCitation[];
  playMode: PlayMode;
  muted: boolean;
  roomCode: string | null;
  remotePlayerCount: number;
  activeDrawer: 'craft' | 'build' | null;
  inspectorOpen: boolean;
  toastMessage: string | null;
  onChangeMode: (mode: PlayMode) => void;
  onToggleDrawer: (drawer: 'craft' | 'build') => void;
  onToggleInspector: () => void;
  onToggleMute: () => void;
  onCycleWeather: () => void;
  onCycleSeason: () => void;
  onOpenConverter: () => void;
  onOpenAssetLibrary: () => void;
  onOpenMultiplayer: () => void;
  onPause: () => void;
  onPanToTile: (tx: number, ty: number) => void;
  onRecenterHero: () => void;
  onToggleZoneLabels: () => void;
}

function WeatherBadgeIcon({ weather }: { weather: WeatherCondition }) {
  switch (weather) {
    case 'windy':
      return <Wind className="w-3.5 h-3.5 text-teal-300" />;
    case 'rain':
      return <CloudRain className="w-3.5 h-3.5 text-sky-400" />;
    case 'storm':
      return <CloudLightning className="w-3.5 h-3.5 text-amber-300" />;
    case 'fog':
      return <CloudFog className="w-3.5 h-3.5 text-slate-300" />;
    case 'snow':
      return <Snowflake className="w-3.5 h-3.5 text-cyan-200" />;
    case 'overcast':
      return <Cloud className="w-3.5 h-3.5 text-slate-400" />;
    default:
      return <Sun className="w-3.5 h-3.5 text-amber-400" />;
  }
}

function SeasonBadgeIcon({ season }: { season: SeasonType }) {
  switch (season) {
    case 'summer':
      return <Sun className="w-3.5 h-3.5 text-amber-300" />;
    case 'autumn':
      return <Leaf className="w-3.5 h-3.5 text-orange-400" />;
    case 'winter':
      return <Snowflake className="w-3.5 h-3.5 text-sky-200" />;
    default:
      return <Flower2 className="w-3.5 h-3.5 text-pink-300" />;
  }
}

function formatClock(hourFloat: number): string {
  const h = Math.floor(hourFloat) % 24;
  const m = Math.floor((hourFloat - Math.floor(hourFloat)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  world,
  npcs,
  units,
  viewport,
  showZoneLabels,
  worldName,
  originLabel,
  scaleRatio,
  citations,
  playMode,
  muted,
  roomCode,
  remotePlayerCount,
  activeDrawer,
  inspectorOpen,
  toastMessage,
  onChangeMode,
  onToggleDrawer,
  onToggleInspector,
  onToggleMute,
  onCycleWeather,
  onCycleSeason,
  onOpenConverter,
  onOpenAssetLibrary,
  onOpenMultiplayer,
  onPause,
  onPanToTile,
  onRecenterHero,
  onToggleZoneLabels,
}) => {
  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const stamPct = Math.max(0, Math.min(100, (hud.stamina / Math.max(1, hud.maxStamina)) * 100));

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 md:p-4">
      {/* Top Row: Left Hero/Location Cluster + Right Resources/Actions Cluster */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left Hero & World Telemetry */}
        <div className="pointer-events-auto flex items-center gap-3 bg-slate-950/90 border border-slate-800 rounded-xl px-3.5 py-2.5 shadow-lg">
          <img
            src="/src/assets/images/hero_commander_crest_1796400117155.jpg"
            alt="Commander Portrait"
            referrerPolicy="no-referrer"
            className="w-11 h-11 rounded-lg object-cover border border-amber-500/40 shrink-0"
          />
          <div className="space-y-1.5 min-w-[210px]">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-display font-semibold text-slate-100 truncate max-w-[140px]">
                {worldName}
              </span>
              <span className="font-mono text-[11px] text-amber-400 tabular-nums">
                Lv.{hud.level} · 1:{scaleRatio}
              </span>
            </div>

            {/* HP & Stamina with non-hue-only text */}
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono text-emerald-300 w-7">HP</span>
                <div className="flex-1 h-2 rounded bg-slate-800 overflow-hidden">
                  <div className="h-full bg-emerald-500 transition-all duration-150" style={{ width: `${hpPct}%` }} />
                </div>
                <span className="text-[10px] font-mono text-slate-200 tabular-nums w-14 text-right">
                  {hud.hp}/{hud.maxHp}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono text-sky-300 w-7">STM</span>
                <div className="flex-1 h-1.5 rounded bg-slate-800 overflow-hidden">
                  <div className="h-full bg-sky-400 transition-all duration-150" style={{ width: `${stamPct}%` }} />
                </div>
                <span className="text-[10px] font-mono text-slate-400 tabular-nums w-14 text-right">
                  {hud.stamina}%
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
              <MapPin className="w-3 h-3 text-slate-500 shrink-0" />
              <span className="truncate max-w-[92px]" title={originLabel}>
                {hud.heroTileX},{hud.heroTileY}
              </span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onCycleSeason}
                className="inline-flex items-center gap-1 hover:text-slate-200 transition-colors cursor-pointer capitalize whitespace-nowrap"
                title="Cycle season"
              >
                <SeasonBadgeIcon season={hud.season} />
                <span>{hud.season}</span>
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onCycleWeather}
                className="inline-flex items-center gap-1 hover:text-slate-200 transition-colors cursor-pointer capitalize whitespace-nowrap"
                title="Cycle dynamic weather"
              >
                <WeatherBadgeIcon weather={hud.weather} />
                <span>{hud.weather}</span>
              </button>
              <span aria-hidden="true">·</span>
              <span>{formatClock(hud.timeOfDay)}</span>
            </div>
          </div>
        </div>

        {/* Top-Right Stockpile & System Controls */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center gap-3 bg-slate-950/90 border border-slate-800 rounded-xl px-3.5 py-2 shadow-lg">
            <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
              <span className="text-amber-300" title="Wood">WD {hud.resources.wood}</span>
              <span className="text-slate-300" title="Stone">ST {hud.resources.stone}</span>
              <span className="text-orange-300" title="Iron">FE {hud.resources.iron}</span>
              <span className="text-sky-300" title="Crystal">CR {hud.resources.crystal}</span>
              <span className="text-emerald-300" title="Food">FD {hud.resources.food}</span>
              <span className="text-violet-300" title="Energy">EN {hud.resources.energy}</span>
            </div>

            <div className="h-4 w-px bg-slate-800" />

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenConverter}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-amber-400 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Globe className="w-3.5 h-3.5" />
                Map
              </button>
              <button
                type="button"
                onClick={onToggleInspector}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  inspectorOpen
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-800 hover:bg-slate-700 text-sky-300'
                }`}
                title="Inspect all detected buildings, zones, roads & objects on this map"
              >
                <ScanSearch className="w-3.5 h-3.5" />
                Inspect
              </button>
              <button
                type="button"
                onClick={onOpenAssetLibrary}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-indigo-300 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5" />
                Assets
              </button>
              <button
                type="button"
                onClick={onOpenMultiplayer}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5 text-sky-400" />
                {roomCode ? `${roomCode} (${remotePlayerCount + 1})` : 'Room / Save'}
              </button>
              <button
                type="button"
                onClick={onToggleMute}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onPause}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
                aria-label="Pause game"
              >
                <Pause className="w-4 h-4" />
              </button>
            </div>
          </div>

          {citations && citations.length > 0 && (
            <div className="bg-slate-950/90 border border-slate-800 rounded-lg px-3 py-1.5 text-[11px] text-slate-400 flex items-center gap-2 max-w-md overflow-x-auto">
              <span className="shrink-0 text-slate-500">Maps Sources:</span>
              {citations.slice(0, 3).map((c) => (
                <a
                  key={c.uri}
                  href={c.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-400 hover:underline whitespace-nowrap"
                >
                  {c.title}
                </a>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Transient Toast Banner */}
      {toastMessage && (
        <div className="self-center bg-slate-950/95 border border-amber-500/60 text-amber-200 px-4 py-1.5 rounded-lg text-xs font-medium shadow-lg">
          {toastMessage}
        </div>
      )}

      {/* Bottom Dock: Mode Switcher + Craft / Build Triggers */}
      <div className="flex flex-col items-center gap-1.5">
        <div className="text-[11px] font-mono text-slate-300 bg-slate-950/85 px-3 py-0.5 rounded border border-slate-800/80">
          {hud.activeOrderHint}
        </div>

        <div className="pointer-events-auto flex items-center gap-2 bg-slate-950/95 border border-slate-800 rounded-xl px-2.5 py-2 shadow-xl">
          {/* Play Mode Segmented Tabs */}
          <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => onChangeMode('rpg')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                playMode === 'rpg'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Swords className="w-3.5 h-3.5" />
              RPG Hero
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('rts')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                playMode === 'rts'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              RTS Command ({hud.unitCount})
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('sandbox')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                playMode === 'sandbox'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              Sandbox Editor
            </button>
          </div>

          <div className="h-6 w-px bg-slate-800" />

          <button
            type="button"
            onClick={() => onToggleDrawer('craft')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeDrawer === 'craft'
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
          >
            <Pickaxe className="w-3.5 h-3.5" />
            Craft (E)
          </button>

          <button
            type="button"
            onClick={() => onToggleDrawer('build')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeDrawer === 'build'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
          >
            <Hammer className="w-3.5 h-3.5" />
            Build &amp; Squads (B)
          </button>
        </div>
      </div>

      <MinimapPanel
        world={world}
        heroTileX={hud.heroTileX}
        heroTileY={hud.heroTileY}
        npcs={npcs}
        units={units}
        viewport={viewport}
        showZoneLabels={showZoneLabels}
        hidden={activeDrawer !== null || inspectorOpen}
        onPanToTile={onPanToTile}
        onRecenterHero={onRecenterHero}
        onToggleZoneLabels={onToggleZoneLabels}
      />
    </div>
  );
};
