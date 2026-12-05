import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Info, LocateFixed, Map as MapIcon, Tag } from 'lucide-react';
import {
  AmbientNpc,
  BuildingCategory,
  inferBuildingCategory,
  RtsUnit,
  TileType,
  WorldData,
} from '../types/game';

interface MinimapPanelProps {
  world: WorldData;
  heroTileX: number;
  heroTileY: number;
  npcs: AmbientNpc[];
  units: RtsUnit[];
  viewport?: { minX: number; minY: number; w: number; h: number };
  showZoneLabels: boolean;
  hidden?: boolean;
  onPanToTile: (tx: number, ty: number) => void;
  onRecenterHero: () => void;
  onToggleZoneLabels: () => void;
}

const MINIMAP_TILE_COLOR: Record<number, string> = {
  [TileType.GRASS]: '#6A8652',
  [TileType.ROAD_ASPHALT]: '#474F59',
  [TileType.ROAD_COBBLE]: '#9E9386',
  [TileType.SIDEWALK]: '#BEB5A9',
  [TileType.DIRT]: '#D7BA8B',
  [TileType.SAND]: '#E2C995',
  [TileType.WATER_SHALLOW]: '#5390A2',
  [TileType.WATER_DEEP]: '#346677',
  [TileType.PARK_GRASS]: '#88A66A',
  [TileType.PLAZA]: '#C7BEB2',
  [TileType.FOREST_FLOOR]: '#2F5E38',
  [TileType.CLIFF]: '#6E5C4F',
  [TileType.FARMLAND]: '#A87D44',
  [TileType.RICE_PADDY]: '#53A882',
};

const BUILDING_CAT_COLOR: Record<BuildingCategory, string> = {
  housing: '#F59E0B',
  market: '#FB7185',
  public: '#38BDF8',
  worship: '#C084FC',
  industry: '#A3E635',
};

const TERRAIN_LEGEND = [
  { label: 'Hutan (Forest)', color: '#2F5E38' },
  { label: 'Ladang (Farmland)', color: '#A87D44' },
  { label: 'Sawah (Rice Paddy)', color: '#53A882' },
  { label: 'Taman (Park)', color: '#88A66A' },
  { label: 'Jalan (Road)', color: '#474F59' },
  { label: 'Air (Water)', color: '#5390A2' },
];

const BUILDING_LEGEND = [
  { label: 'Perumahan (RMH)', color: '#F59E0B' },
  { label: 'Pasar (PSR)', color: '#FB7185' },
  { label: 'Fasilitas Umum (UMM)', color: '#38BDF8' },
  { label: 'Tempat Ibadah (IBD)', color: '#C084FC' },
  { label: 'Industri (IND)', color: '#A3E635' },
];

export const MinimapPanel: React.FC<MinimapPanelProps> = ({
  world,
  heroTileX,
  heroTileY,
  npcs,
  units,
  viewport,
  showZoneLabels,
  hidden = false,
  onPanToTile,
  onRecenterHero,
  onToggleZoneLabels,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const [collapsed, setCollapsed] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);

  const sizePx = 152;

  useEffect(() => {
    if (collapsed || hidden) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = world.width;
    const h = world.height;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, sizePx, sizePx);

    const sx = sizePx / w;
    const sy = sizePx / h;

    // 1. Terrain base pixels
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const t = world.tiles[ty * w + tx] ?? TileType.GRASS;
        ctx.fillStyle = MINIMAP_TILE_COLOR[t] || '#6A8652';
        ctx.fillRect(Math.floor(tx * sx), Math.floor(ty * sy), Math.ceil(sx), Math.ceil(sy));
      }
    }

    // 2. Dark foggy exterior & glowing dashed Administrative Boundary silhouette
    if (world.administrativeBoundary && world.administrativeBoundary.length >= 3) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, sizePx, sizePx);
      world.administrativeBoundary.forEach((pt, idx) => {
        const px = pt.x * sx;
        const py = pt.y * sy;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(6, 10, 20, 0.76)';
      ctx.fill('evenodd');

      ctx.beginPath();
      world.administrativeBoundary.forEach((pt, idx) => {
        const px = pt.x * sx;
        const py = pt.y * sy;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.45)';
      ctx.setLineDash([4, 2.5]);
      ctx.stroke();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#FBBF24';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 3. Color-coded buildings
    for (const b of world.buildings) {
      const cat = inferBuildingCategory(b);
      ctx.fillStyle = BUILDING_CAT_COLOR[cat];
      ctx.fillRect(
        Math.round(b.x * sx),
        Math.round(b.y * sy),
        Math.max(2, Math.round(b.w * sx)),
        Math.max(2, Math.round(b.h * sy))
      );
    }

    // 4. Living NPCs & RTS Units
    ctx.fillStyle = '#FDE68A';
    for (const npc of npcs) {
      const ntx = (npc.x / 32) * sx;
      const nty = (npc.y / 32) * sy;
      ctx.fillRect(Math.round(ntx), Math.round(nty), 1.5, 1.5);
    }
    ctx.fillStyle = '#34D399';
    for (const u of units) {
      ctx.fillRect(Math.round((u.x / 32) * sx), Math.round((u.y / 32) * sy), 2, 2);
    }

    // 5. Camera viewport rectangle
    if (viewport) {
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.8)';
      ctx.lineWidth = 1;
      ctx.strokeRect(
        Math.round(viewport.minX * sx) + 0.5,
        Math.round(viewport.minY * sy) + 0.5,
        Math.max(6, Math.round(viewport.w * sx)),
        Math.max(6, Math.round(viewport.h * sy))
      );
    }

    // 6. Hero position marker
    const hx = Math.round(heroTileX * sx);
    const hy = Math.round(heroTileY * sy);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(hx - 3, hy - 3, 6, 6);
    ctx.fillStyle = '#22C55E';
    ctx.fillRect(hx - 2, hy - 2, 4, 4);
  }, [world, heroTileX, heroTileY, npcs, units, viewport, collapsed, hidden]);

  if (hidden) return null;

  const panFromClient = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ry = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    onPanToTile(Math.round(rx * world.width), Math.round(ry * world.height));
  };

  if (collapsed) {
    return (
      <div className="pointer-events-auto fixed right-4 bottom-20 z-25">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950/95 border border-slate-800 text-xs font-medium text-slate-200 hover:bg-slate-900 shadow-lg cursor-pointer whitespace-nowrap"
        >
          <MapIcon className="w-3.5 h-3.5 text-amber-400" />
          Minimap
        </button>
      </div>
    );
  }

  return (
    <div className="pointer-events-auto fixed right-4 bottom-20 z-25 flex flex-col items-end gap-2">
      {legendOpen && (
        <div className="w-56 rounded-xl bg-slate-950/95 border border-slate-800 p-3 shadow-2xl space-y-2.5 text-[11px]">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
            <span className="font-semibold text-slate-100">Legenda Peta &amp; Zona</span>
            <button
              type="button"
              onClick={() => setLegendOpen(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              ×
            </button>
          </div>
          <div className="space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Kawasan &amp; Lahan</div>
            <div className="grid grid-cols-1 gap-1">
              {TERRAIN_LEGEND.map((item) => (
                <div key={item.label} className="flex items-center gap-2 text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0 border border-white/15" style={{ backgroundColor: item.color }} />
                  <span className="truncate">{item.label}</span>
                </div>
              ))}
              {world.administrativeBoundary && world.administrativeBoundary.length >= 3 && (
                <div className="flex items-center gap-2 text-amber-300">
                  <span className="w-2.5 h-0.5 border-t-2 border-dashed border-amber-400 shrink-0" />
                  <span className="truncate">Batas Administratif</span>
                </div>
              )}
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Kategori Bangunan</div>
            <div className="grid grid-cols-1 gap-1">
              {BUILDING_LEGEND.map((item) => (
                <div key={item.label} className="flex items-center gap-2 text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
                  <span className="truncate">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl bg-slate-950/95 border border-slate-800 p-2 shadow-2xl space-y-1.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <span className="text-[11px] font-mono text-slate-300 tabular-nums whitespace-nowrap">
            {heroTileX},{heroTileY}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onRecenterHero}
              title="Center on Hero"
              className="p-1 rounded bg-slate-900 hover:bg-slate-800 text-emerald-400 cursor-pointer"
            >
              <LocateFixed className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onToggleZoneLabels}
              title="Toggle Zone Labels"
              className={`p-1 rounded cursor-pointer ${
                showZoneLabels ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-900 text-slate-400 hover:bg-slate-800'
              }`}
            >
              <Tag className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setLegendOpen((v) => !v)}
              title="Map Legend"
              className={`p-1 rounded cursor-pointer ${
                legendOpen ? 'bg-sky-500/20 text-sky-300' : 'bg-slate-900 text-slate-400 hover:bg-slate-800'
              }`}
            >
              <Info className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              title="Collapse Minimap"
              className="p-1 rounded bg-slate-900 hover:bg-slate-800 text-slate-400 cursor-pointer"
            >
              <ChevronDown className="w-3 h-3" />
            </button>
          </div>
        </div>

        <canvas
          ref={canvasRef}
          width={sizePx}
          height={sizePx}
          onPointerDown={(e) => {
            draggingRef.current = true;
            panFromClient(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (draggingRef.current) panFromClient(e.clientX, e.clientY);
          }}
          onPointerUp={() => {
            draggingRef.current = false;
          }}
          onPointerLeave={() => {
            draggingRef.current = false;
          }}
          className="block rounded-lg border border-slate-800 cursor-crosshair pixel-canvas"
          style={{ width: sizePx, height: sizePx }}
        />

        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 px-0.5 tabular-nums">
          <span>Warga: {npcs.length}</span>
          <span>Click/Drag to Pan</span>
        </div>
      </div>
    </div>
  );
};
