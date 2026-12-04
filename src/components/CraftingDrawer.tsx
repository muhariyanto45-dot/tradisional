import React, { useState } from 'react';
import { Check, Hammer, X } from 'lucide-react';
import { CRAFTING_RECIPES } from '../data/recipes';
import { CraftingRecipe, HudSnapshot, ResourceStockpile } from '../types/game';

interface CraftingDrawerProps {
  isOpen: boolean;
  hud: HudSnapshot;
  onClose: () => void;
  onCraft: (recipe: CraftingRecipe) => void;
}

const CATEGORIES: Array<'All' | CraftingRecipe['category']> = [
  'All',
  'Tools & Weapons',
  'Armor & Weather',
  'Consumables',
  'Field Structures',
];

export const CraftingDrawer: React.FC<CraftingDrawerProps> = ({
  isOpen,
  hud,
  onClose,
  onCraft,
}) => {
  const [category, setCategory] = useState<'All' | CraftingRecipe['category']>('All');

  if (!isOpen) return null;

  const filtered =
    category === 'All'
      ? CRAFTING_RECIPES
      : CRAFTING_RECIPES.filter((r) => r.category === category);

  const canAfford = (cost: Partial<ResourceStockpile>) =>
    Object.entries(cost).every(([k, v]) => (hud.resources[k as keyof ResourceStockpile] ?? 0) >= (v ?? 0));

  return (
    <aside className="fixed right-4 top-24 bottom-24 z-30 w-88 rounded-xl bg-slate-950/95 border border-slate-800 shadow-2xl flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <div>
          <h3 className="text-sm font-display font-bold text-slate-100">Deep Crafting Forge</h3>
          <p className="text-[11px] text-slate-400">
            Equipped: {hud.equipment.weapon} · {hud.equipment.tool}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          aria-label="Close crafting drawer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center gap-1 px-3 py-2 border-b border-slate-800 overflow-x-auto">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              category === cat
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {filtered.map((recipe) => {
          const affordable = canAfford(recipe.cost);
          const alreadyOwned =
            recipe.equipSlot !== undefined && hud.craftedItems.includes(recipe.id);

          return (
            <div
              key={recipe.id}
              className="p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-100">{recipe.name}</div>
                  <div className="text-[11px] text-amber-400 font-mono">
                    Tier {recipe.tier} · {recipe.effectSummary}
                  </div>
                </div>
                {alreadyOwned ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                    <Check className="w-3.5 h-3.5" />
                    Equipped
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={!affordable}
                    onClick={() => onCraft(recipe)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Hammer className="w-3 h-3" />
                    Craft
                  </button>
                )}
              </div>

              <p className="text-[11px] text-slate-400">{recipe.description}</p>

              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
                {Object.entries(recipe.cost).map(([k, v]) => {
                  const have = hud.resources[k as keyof ResourceStockpile] ?? 0;
                  const ok = have >= (v ?? 0);
                  return (
                    <span key={k} className={ok ? 'text-slate-300' : 'text-red-400'}>
                      {k}: {have}/{v}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
