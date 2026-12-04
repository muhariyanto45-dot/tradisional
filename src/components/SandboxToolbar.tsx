import React from 'react';
import { Building2, Circle, Eraser, Mountain, Paintbrush, Square, Trees } from 'lucide-react';
import {
  BuildingStyle,
  PropType,
  SandboxBrush,
  SeasonType,
  TileType,
  WeatherCondition,
} from '../types/game';

interface SandboxToolbarProps {
  visible: boolean;
  brush: SandboxBrush;
  weather: WeatherCondition;
  season: SeasonType;
  timeOfDay: number;
  scaleRatio: number;
  onUpdateBrush: (patch: Partial<SandboxBrush>) => void;
  onSetWeather: (w: WeatherCondition) => void;
  onSetSeason: (s: SeasonType) => void;
  onSetTimeOfDay: (h: number) => void;
  onChangeScale: (nextScale: number) => void;
}

const TERRAIN_OPTIONS: Array<{ label: string; type: TileType; swatch: string }> = [
  { label: 'Meadow Grass', type: TileType.GRASS, swatch: '#76935E' },
  { label: 'Dirt Path', type: TileType.DIRT, swatch: '#DFC496' },
  { label: 'Cobble Lane', type: TileType.ROAD_COBBLE, swatch: '#A59A8E' },
  { label: 'Slate Avenue', type: TileType.ROAD_ASPHALT, swatch: '#586069' },
  { label: 'Stone Curb', type: TileType.SIDEWALK, swatch: '#C8BFB3' },
  { label: 'Courtyard', type: TileType.PLAZA, swatch: '#C7BEB2' },
  { label: 'Sand', type: TileType.SAND, swatch: '#E6CE9C' },
  { label: 'Water', type: TileType.WATER_SHALLOW, swatch: '#5A97A8' },
  { label: 'Deep Water', type: TileType.WATER_DEEP, swatch: '#3E7587' },
  { label: 'Park Meadow', type: TileType.PARK_GRASS, swatch: '#88A66A' },
  { label: 'Cliff Rock', type: TileType.CLIFF, swatch: '#786557' },
];

const PROP_OPTIONS: Array<{ label: string; type: PropType }> = [
  { label: 'Oak Tree', type: 'tree_oak' },
  { label: 'Pine Tree', type: 'tree_pine' },
  { label: 'Palm Tree', type: 'tree_palm' },
  { label: 'Gnarled Tree', type: 'thorn_tree' },
  { label: 'Berry Bush', type: 'bush' },
  { label: 'Wildflowers', type: 'wildflower' },
  { label: 'Stepping Stone', type: 'stepping_stone' },
  { label: 'Garden Fence', type: 'fence' },
  { label: 'Market Stall', type: 'market_stall' },
  { label: 'Herb Vendor', type: 'vendor_counter' },
  { label: 'Public Well', type: 'fountain' },
  { label: 'Produce Barrel', type: 'barrel' },
  { label: 'Cargo Crate', type: 'crate' },
  { label: 'Park Bench', type: 'bench' },
  { label: 'Iron Lamp', type: 'streetlamp' },
  { label: 'Campfire', type: 'campfire' },
  { label: 'Iron Ore', type: 'iron_ore' },
  { label: 'Crystal Node', type: 'crystal_node' },
  { label: 'Boulder', type: 'rock' },
];

const BUILDING_STYLES: BuildingStyle[] = [
  'house',
  'apartment',
  'commercial',
  'civic',
  'outpost',
  'warehouse',
  'lumber_mill',
  'forge',
  'tower',
];

const WEATHER_OPTIONS: WeatherCondition[] = [
  'clear',
  'windy',
  'overcast',
  'rain',
  'storm',
  'fog',
  'snow',
];

const SEASON_OPTIONS: SeasonType[] = ['spring', 'summer', 'autumn', 'winter'];

export const SandboxToolbar: React.FC<SandboxToolbarProps> = ({
  visible,
  brush,
  weather,
  season,
  timeOfDay,
  scaleRatio,
  onUpdateBrush,
  onSetWeather,
  onSetSeason,
  onSetTimeOfDay,
  onChangeScale,
}) => {
  if (!visible) return null;

  return (
    <aside className="fixed left-4 top-28 bottom-24 z-30 w-76 rounded-xl bg-slate-950/95 border border-slate-800 shadow-2xl flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800">
        <h3 className="text-sm font-display font-bold text-slate-100">Sandbox World Architect</h3>
        <p className="text-[11px] text-slate-400">
          Customize terrain, elevation, trees, buildings, weather, and scale.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* Tool Category */}
        <div className="grid grid-cols-5 gap-1 bg-slate-900 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => onUpdateBrush({ category: 'terrain' })}
            className={`flex flex-col items-center py-1.5 rounded text-[10px] cursor-pointer ${
              brush.category === 'terrain' ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-300'
            }`}
          >
            <Paintbrush className="w-3.5 h-3.5 mb-0.5" />
            Terrain
          </button>
          <button
            type="button"
            onClick={() => onUpdateBrush({ category: 'elevation' })}
            className={`flex flex-col items-center py-1.5 rounded text-[10px] cursor-pointer ${
              brush.category === 'elevation' ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-300'
            }`}
          >
            <Mountain className="w-3.5 h-3.5 mb-0.5" />
            Height
          </button>
          <button
            type="button"
            onClick={() => onUpdateBrush({ category: 'prop' })}
            className={`flex flex-col items-center py-1.5 rounded text-[10px] cursor-pointer ${
              brush.category === 'prop' ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-300'
            }`}
          >
            <Trees className="w-3.5 h-3.5 mb-0.5" />
            Props
          </button>
          <button
            type="button"
            onClick={() => onUpdateBrush({ category: 'building' })}
            className={`flex flex-col items-center py-1.5 rounded text-[10px] cursor-pointer ${
              brush.category === 'building' ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-300'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 mb-0.5" />
            Build
          </button>
          <button
            type="button"
            onClick={() => onUpdateBrush({ category: 'erase' })}
            className={`flex flex-col items-center py-1.5 rounded text-[10px] cursor-pointer ${
              brush.category === 'erase' ? 'bg-red-500 text-white font-semibold' : 'text-slate-300'
            }`}
          >
            <Eraser className="w-3.5 h-3.5 mb-0.5" />
            Erase
          </button>
        </div>

        {/* Shared Brush Shape & Radius for Terrain, Elevation & Erase */}
        {(brush.category === 'terrain' || brush.category === 'elevation' || brush.category === 'erase') && (
          <div className="space-y-2 rounded-lg bg-slate-900/80 border border-slate-800 p-2.5">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Brush Shape</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onUpdateBrush({ brushShape: 'circle' })}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                    brush.brushShape !== 'square'
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  <Circle className="w-3 h-3" />
                  Round
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateBrush({ brushShape: 'square' })}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                    brush.brushShape === 'square'
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  <Square className="w-3 h-3" />
                  Square
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Brush Size</span>
              <div className="flex gap-1">
                {(
                  [
                    { size: 1, label: 'S' },
                    { size: 2, label: 'M' },
                    { size: 3, label: 'L' },
                    { size: 4, label: 'XL' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.size}
                    type="button"
                    onClick={() => onUpdateBrush({ brushSize: item.size })}
                    className={`px-2 py-0.5 rounded font-mono text-[10px] cursor-pointer ${
                      brush.brushSize === item.size
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            {brush.category === 'terrain' && brush.brushShape !== 'square' && (
              <div className="flex items-center justify-between text-xs text-slate-300 pt-1 border-t border-slate-800/80">
                <span>Organic Path Flow</span>
                <button
                  type="button"
                  onClick={() => onUpdateBrush({ organicFlow: brush.organicFlow === false })}
                  className={`px-2.5 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                    brush.organicFlow !== false
                      ? 'bg-emerald-500/90 text-slate-950 font-semibold'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {brush.organicFlow !== false ? 'Weave & Auto-Width' : 'Fixed Radius'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Category-specific Controls */}
        {brush.category === 'terrain' && (
          <div className="space-y-2.5">
            <div className="text-xs text-slate-300">Terrain Material</div>
            <div className="grid grid-cols-2 gap-1.5">
              {TERRAIN_OPTIONS.map((opt) => (
                <button
                  key={opt.type}
                  type="button"
                  onClick={() => onUpdateBrush({ tileType: opt.type })}
                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded border text-xs cursor-pointer ${
                    brush.tileType === opt.type
                      ? 'border-amber-500 bg-slate-800 text-white'
                      : 'border-slate-800 bg-slate-900 text-slate-300'
                  }`}
                >
                  <span className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: opt.swatch }} />
                  <span className="truncate">{opt.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {brush.category === 'elevation' && (
          <div className="space-y-2">
            <div className="text-xs text-slate-300">Elevation Brush</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onUpdateBrush({ elevationDelta: 1 })}
                className={`py-2 rounded text-xs font-medium border cursor-pointer ${
                  brush.elevationDelta === 1
                    ? 'border-amber-500 bg-slate-800 text-amber-300'
                    : 'border-slate-800 bg-slate-900 text-slate-300'
                }`}
              >
                Raise (+1)
              </button>
              <button
                type="button"
                onClick={() => onUpdateBrush({ elevationDelta: -1 })}
                className={`py-2 rounded text-xs font-medium border cursor-pointer ${
                  brush.elevationDelta === -1
                    ? 'border-amber-500 bg-slate-800 text-amber-300'
                    : 'border-slate-800 bg-slate-900 text-slate-300'
                }`}
              >
                Lower (-1)
              </button>
            </div>
          </div>
        )}

        {brush.category === 'prop' && (
          <div className="space-y-2">
            <div className="text-xs text-slate-300">Trees &amp; Environment Props</div>
            <div className="grid grid-cols-2 gap-1.5">
              {PROP_OPTIONS.map((p) => (
                <button
                  key={p.type}
                  type="button"
                  onClick={() => onUpdateBrush({ propType: p.type })}
                  className={`px-2.5 py-1.5 rounded border text-xs text-left cursor-pointer ${
                    brush.propType === p.type
                      ? 'border-amber-500 bg-slate-800 text-amber-300'
                      : 'border-slate-800 bg-slate-900 text-slate-300'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {brush.category === 'building' && (
          <div className="space-y-2.5">
            <div className="text-xs text-slate-300">Custom Building Designer</div>
            <input
              type="text"
              value={brush.buildingName}
              onChange={(e) => onUpdateBrush({ buildingName: e.target.value })}
              placeholder="Building Name"
              className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100"
            />
            <div className="grid grid-cols-3 gap-1">
              {BUILDING_STYLES.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => onUpdateBrush({ buildingStyle: st })}
                  className={`py-1 px-1.5 rounded text-[11px] capitalize border cursor-pointer ${
                    brush.buildingStyle === st
                      ? 'border-amber-500 bg-slate-800 text-amber-300'
                      : 'border-slate-800 bg-slate-900 text-slate-400'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px] font-mono text-slate-300">
              <label className="space-y-1">
                <span>W: {brush.buildingW}</span>
                <input
                  type="range"
                  min={2}
                  max={8}
                  value={brush.buildingW}
                  onChange={(e) => onUpdateBrush({ buildingW: Number(e.target.value) })}
                  className="w-full accent-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span>H: {brush.buildingH}</span>
                <input
                  type="range"
                  min={2}
                  max={8}
                  value={brush.buildingH}
                  onChange={(e) => onUpdateBrush({ buildingH: Number(e.target.value) })}
                  className="w-full accent-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span>Floors: {brush.buildingHeight}</span>
                <input
                  type="range"
                  min={1}
                  max={4}
                  value={brush.buildingHeight}
                  onChange={(e) => onUpdateBrush({ buildingHeight: Number(e.target.value) })}
                  className="w-full accent-amber-500"
                />
              </label>
            </div>
          </div>
        )}

        {/* Dynamic Weather, Season & Time Override */}
        <div className="pt-3 border-t border-slate-800 space-y-2.5">
          <div className="text-xs font-semibold text-slate-300">Season &amp; Weather</div>
          <div className="grid grid-cols-4 gap-1">
            {SEASON_OPTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onSetSeason(s)}
                className={`py-1 px-1.5 rounded text-[11px] capitalize cursor-pointer border whitespace-nowrap ${
                  season === s
                    ? 'border-amber-400 bg-amber-950/50 text-amber-200 font-medium'
                    : 'border-slate-800 bg-slate-900 text-slate-400'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-1">
            {WEATHER_OPTIONS.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => onSetWeather(w)}
                className={`py-1 px-1.5 rounded text-[11px] capitalize cursor-pointer border whitespace-nowrap ${
                  weather === w
                    ? 'border-sky-400 bg-sky-950/50 text-sky-200 font-medium'
                    : 'border-slate-800 bg-slate-900 text-slate-400'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
              <span>Time of Day</span>
              <span>{Math.floor(timeOfDay)}:00</span>
            </div>
            <input
              type="range"
              min={0}
              max={23.9}
              step={0.25}
              value={timeOfDay}
              onChange={(e) => onSetTimeOfDay(Number(e.target.value))}
              className="w-full accent-amber-500 cursor-pointer"
            />
          </label>
        </div>

        {/* Dynamic Scale Adjustment */}
        <div className="pt-3 border-t border-slate-800 space-y-1.5">
          <div className="flex justify-between text-xs font-mono tabular-nums">
            <span className="text-slate-300">World Scale</span>
            <span className="text-amber-400">1 : {scaleRatio}</span>
          </div>
          <input
            type="range"
            min={2}
            max={50}
            step={1}
            value={scaleRatio}
            onChange={(e) => onChangeScale(Number(e.target.value))}
            className="w-full accent-amber-500 cursor-pointer"
          />
          <p className="text-[10px] text-slate-500">
            Adjust scale metadata and camera zoom precision up to 1:2.
          </p>
        </div>
      </div>
    </aside>
  );
};
