import React from 'react';
import { Hammer, Shield, Swords, Users, X } from 'lucide-react';
import { RTS_BUILDINGS } from '../data/recipes';
import {
  HudSnapshot,
  ResourceStockpile,
  RtsOrderType,
  RtsStructureBlueprint,
  RtsUnitRole,
} from '../types/game';

interface BuildDrawerProps {
  isOpen: boolean;
  hud: HudSnapshot;
  pendingBuild: RtsStructureBlueprint | null;
  onClose: () => void;
  onSelectBuilding: (bp: RtsStructureBlueprint | null) => void;
  onTrainUnit: (role: RtsUnitRole) => void;
  onIssueOrder: (order: RtsOrderType) => void;
}

const UNIT_DEFS: Array<{
  role: RtsUnitRole;
  label: string;
  costLabel: string;
  cost: Partial<ResourceStockpile>;
}> = [
  { role: 'worker', label: 'Worker', costLabel: '10 WD · 8 FD', cost: { wood: 10, food: 8 } },
  { role: 'scout', label: 'Scout', costLabel: '12 WD · 6 FE · 8 FD', cost: { wood: 12, iron: 6, food: 8 } },
  { role: 'knight', label: 'Knight', costLabel: '16 FE · 8 ST · 12 FD', cost: { iron: 16, stone: 8, food: 12 } },
  { role: 'archer', label: 'Archer', costLabel: '18 WD · 8 FE · 10 FD', cost: { wood: 18, iron: 8, food: 10 } },
];

export const BuildDrawer: React.FC<BuildDrawerProps> = ({
  isOpen,
  hud,
  pendingBuild,
  onClose,
  onSelectBuilding,
  onTrainUnit,
  onIssueOrder,
}) => {
  if (!isOpen) return null;

  const canAfford = (cost: Partial<ResourceStockpile>) =>
    Object.entries(cost).every(([k, v]) => (hud.resources[k as keyof ResourceStockpile] ?? 0) >= (v ?? 0));

  return (
    <aside className="fixed right-4 top-24 bottom-24 z-30 w-88 rounded-xl bg-slate-950/95 border border-slate-800 shadow-2xl flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <div>
          <h3 className="text-sm font-display font-bold text-slate-100">RTS Base &amp; Squads</h3>
          <p className="text-[11px] text-slate-400">
            Active Units: {hud.unitCount} · Selected: {hud.selectedUnitCount}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          aria-label="Close build drawer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* Squad Command Orders */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-300">Squad Orders (Selected)</div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => onIssueOrder('harvest')}
              className="py-1.5 px-2 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-sky-300 font-medium cursor-pointer"
            >
              Harvest
            </button>
            <button
              type="button"
              onClick={() => onIssueOrder('guard')}
              className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-emerald-300 font-medium cursor-pointer"
            >
              <Shield className="w-3 h-3" />
              Guard
            </button>
            <button
              type="button"
              onClick={() => onIssueOrder('attack')}
              className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-amber-300 font-medium cursor-pointer"
            >
              <Swords className="w-3 h-3" />
              Attack
            </button>
          </div>
        </div>

        {/* Train Units */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
            <Users className="w-3.5 h-3.5 text-amber-400" />
            <span>Train Squad Units</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {UNIT_DEFS.map((u) => {
              const ok = canAfford(u.cost);
              return (
                <button
                  key={u.role}
                  type="button"
                  disabled={!ok}
                  onClick={() => onTrainUnit(u.role)}
                  className="text-left p-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-800 transition-colors cursor-pointer"
                >
                  <div className="text-xs font-semibold text-slate-100">{u.label}</div>
                  <div className="text-[10px] font-mono text-slate-400">{u.costLabel}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Construct RTS Structures */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <Hammer className="w-3.5 h-3.5 text-emerald-400" />
              Structures
            </span>
            {pendingBuild && (
              <button
                type="button"
                onClick={() => onSelectBuilding(null)}
                className="text-[11px] text-amber-400 hover:underline cursor-pointer"
              >
                Cancel Placement
              </button>
            )}
          </div>

          <div className="space-y-2">
            {RTS_BUILDINGS.map((b) => {
              const ok = canAfford(b.cost);
              const isSelected = pendingBuild?.style === b.style;
              return (
                <div
                  key={b.style}
                  className={`p-3 rounded-lg border space-y-1.5 ${
                    isSelected
                      ? 'bg-emerald-950/40 border-emerald-500'
                      : 'bg-slate-900 border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-100">
                        {b.name} ({b.w}×{b.h})
                      </div>
                      <div className="text-[11px] text-emerald-400 font-mono">{b.produces}</div>
                    </div>
                    <button
                      type="button"
                      disabled={!ok}
                      onClick={() => onSelectBuilding(isSelected ? null : b)}
                      className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {isSelected ? 'Placing' : 'Place'}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400">{b.description}</p>
                  <div className="flex flex-wrap gap-2 text-[11px] font-mono tabular-nums text-slate-300">
                    {Object.entries(b.cost).map(([k, v]) => (
                      <span key={k}>
                        {k}: {v}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
};
