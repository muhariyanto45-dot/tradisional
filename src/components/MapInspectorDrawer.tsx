import React, { useMemo, useState } from 'react';
import { Crosshair, MapPin, Search, X } from 'lucide-react';
import { WorldData, WorldFeatureEntry, WorldFeatureGroup } from '../types/game';

interface MapInspectorDrawerProps {
  isOpen: boolean;
  world: WorldData;
  onClose: () => void;
  onFocusFeature: (feature: WorldFeatureEntry) => void;
}

const GROUP_LABELS: Array<{ key: 'all' | WorldFeatureGroup; label: string }> = [
  { key: 'all', label: 'Semua' },
  { key: 'building', label: 'Bangunan' },
  { key: 'zone', label: 'Kawasan' },
  { key: 'road', label: 'Jalan' },
  { key: 'object', label: 'Objek' },
];

const notablePropLabel: Record<string, string> = {
  bridge_deck: 'Jembatan',
  pond_basin: 'Kolam / Embung',
  sports_field: 'Lapangan Olahraga',
  monument: 'Tugu / Monumen',
  rice_hut: 'Gubuk Sawah',
  orchard_tree: 'Pohon Buah',
  pier_dock: 'Dermaga',
  market_stall: 'Lapak Pasar',
  fountain: 'Air Mancur',
  campfire: 'Api Unggun',
};

function deriveFallbackFeatures(world: WorldData): WorldFeatureEntry[] {
  const entries: WorldFeatureEntry[] = [];
  for (const b of world.buildings) {
    entries.push({
      id: b.id,
      group: 'building',
      category: b.category || 'housing',
      name: b.name,
      x: Math.round(b.x + b.w * 0.5),
      y: Math.round(b.y + b.h * 0.5),
      w: b.w,
      h: b.h,
    });
  }
  (world.zoneLabels || []).forEach((zl, idx) => {
    entries.push({
      id: `zl_${idx}`,
      group: 'zone',
      category: zl.kind,
      name: zl.name,
      x: zl.x,
      y: zl.y,
    });
  });
  (world.trafficRoutes || []).forEach((rt, idx) => {
    if (rt.points.length === 0) return;
    const mid = rt.points[Math.floor(rt.points.length / 2)];
    entries.push({
      id: `rt_${idx}`,
      group: 'road',
      category: rt.kind,
      name: rt.name || (rt.kind === 'highway' ? `Jalan Utama ${idx + 1}` : `Jalan ${idx + 1}`),
      x: Math.round(mid.x),
      y: Math.round(mid.y),
    });
  });
  for (const p of world.props) {
    if (!(p.type in notablePropLabel)) continue;
    entries.push({
      id: p.id,
      group: 'object',
      category: p.type,
      name: p.customLabel || notablePropLabel[p.type],
      x: p.x,
      y: p.y,
    });
  }
  return entries;
}

export const MapInspectorDrawer: React.FC<MapInspectorDrawerProps> = ({
  isOpen,
  world,
  onClose,
  onFocusFeature,
}) => {
  const [groupFilter, setGroupFilter] = useState<'all' | WorldFeatureGroup>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const allFeatures = useMemo(() => {
    if (world.recognition?.features && world.recognition.features.length > 0) {
      return world.recognition.features;
    }
    return deriveFallbackFeatures(world);
  }, [world]);

  const counts = useMemo(() => {
    if (world.recognition?.counts) return world.recognition.counts;
    return {
      buildingsTotal: world.buildings.length,
      housing: world.buildings.filter((b) => b.category === 'housing').length,
      market: world.buildings.filter((b) => b.category === 'market').length,
      public: world.buildings.filter((b) => b.category === 'public').length,
      worship: world.buildings.filter((b) => b.category === 'worship').length,
      industry: world.buildings.filter((b) => b.category === 'industry').length,
      greenZones: (world.zoneLabels || []).filter((z) =>
        ['forest', 'farmland', 'rice_paddy', 'park', 'orchard', 'sports'].includes(z.kind)
      ).length,
      waterZones: (world.zoneLabels || []).filter((z) => z.kind === 'water').length,
      roads: (world.trafficRoutes || []).length,
      objects: allFeatures.filter((f) => f.group === 'object').length,
    };
  }, [world, allFeatures]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return allFeatures.filter((f) => {
      if (groupFilter !== 'all' && f.group !== groupFilter) return false;
      if (q && !f.name.toLowerCase().includes(q) && !f.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [allFeatures, groupFilter, searchText]);

  if (!isOpen) return null;

  return (
    <aside className="fixed right-4 top-24 bottom-24 z-30 w-96 rounded-xl bg-slate-950/95 border border-slate-800 shadow-2xl flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <div className="min-w-0">
          <h3 className="text-sm font-display font-bold text-slate-100 truncate">
            Inspektor Objek Peta
          </h3>
          <p className="text-[11px] text-slate-400 truncate">
            {world.name} · {allFeatures.length} fitur terdeteksi
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          aria-label="Tutup inspektor peta"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Category summary counters */}
      <div className="grid grid-cols-4 gap-1.5 px-3 py-2.5 border-b border-slate-800 bg-slate-900/50 text-center">
        <div className="rounded bg-slate-900 border border-slate-800 py-1.5">
          <div className="text-[10px] text-slate-400">Bangunan</div>
          <div className="text-xs font-bold font-mono text-amber-400 tabular-nums">
            {counts.buildingsTotal}
          </div>
        </div>
        <div className="rounded bg-slate-900 border border-slate-800 py-1.5">
          <div className="text-[10px] text-slate-400">Hijau</div>
          <div className="text-xs font-bold font-mono text-emerald-400 tabular-nums">
            {counts.greenZones}
          </div>
        </div>
        <div className="rounded bg-slate-900 border border-slate-800 py-1.5">
          <div className="text-[10px] text-slate-400">Jalan</div>
          <div className="text-xs font-bold font-mono text-slate-200 tabular-nums">
            {counts.roads}
          </div>
        </div>
        <div className="rounded bg-slate-900 border border-slate-800 py-1.5">
          <div className="text-[10px] text-slate-400">Objek</div>
          <div className="text-xs font-bold font-mono text-sky-400 tabular-nums">
            {counts.objects}
          </div>
        </div>
      </div>

      <div className="px-3 py-1.5 text-[10px] font-mono text-slate-400 border-b border-slate-800/80 tabular-nums">
        Rumah {counts.housing} · Pasar {counts.market} · Umum {counts.public} · Ibadah {counts.worship} · Industri {counts.industry}
      </div>

      {/* Filter tabs + search */}
      <div className="px-3 py-2 space-y-2 border-b border-slate-800">
        <div className="flex items-center gap-1 overflow-x-auto">
          {GROUP_LABELS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setGroupFilter(tab.key)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                groupFilter === tab.key
                  ? 'bg-sky-500 text-slate-950'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800">
          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Cari bangunan, jalan, sawah, jembatan..."
            className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Scrollable interactive feature list */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Tidak ada objek peta yang cocok dengan pencarian.
          </div>
        ) : (
          filtered.map((feat) => {
            const active = selectedId === feat.id;
            return (
              <button
                key={feat.id}
                type="button"
                onClick={() => {
                  setSelectedId(feat.id);
                  onFocusFeature(feat);
                }}
                className={`w-full text-left px-3.5 py-2 flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                  active ? 'bg-sky-950/60' : 'hover:bg-slate-900'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100 truncate">
                    <MapPin className="w-3 h-3 text-amber-400 shrink-0" />
                    <span className="truncate">{feat.name}</span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                    {feat.group} · {feat.category}
                    {feat.source ? ` · ${feat.source.toUpperCase()}` : ''} · {feat.x},{feat.y}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-sky-400 shrink-0 whitespace-nowrap">
                  <Crosshair className="w-3 h-3" />
                  Fokus
                </span>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
};
