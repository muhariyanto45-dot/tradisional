import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Flame,
  ImagePlus,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Trees,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  BUILDING_CATALOG,
  BuildingCatalogEntry,
  CHARACTER_ACTION_BADGE_META,
  CHARACTER_CATALOG,
  CharacterCatalogEntry,
  DEFAULT_CHARACTER_ROLE_PRESETS,
  PROP_CATALOG,
  PropCatalogEntry,
} from '../data/assetCatalog';
import { sharedPixelAtlas } from '../engine/PixelSpriteAtlas';
import { CharacterAnimState, sharedSpriteLoader } from '../engine/SpriteSheetLoader';
import {
  getCustomAssetCanvas,
  getCustomCharacterFrame,
  getCustomCharacterRows,
  previewCharacterSheetFile,
  processImageFileToCustomAsset,
} from '../services/customAssetService';
import {
  BuildingCategory,
  BuildingStyle,
  CharacterActionState,
  CharacterBehaviorRule,
  CustomAssetItem,
  CustomCharacterRole,
  PropType,
  RtsUnitRole,
  SandboxBrush,
} from '../types/game';

interface AssetLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  customAssets: CustomAssetItem[];
  onAddCustomAsset: (item: CustomAssetItem, canvas: HTMLCanvasElement, characterRows?: HTMLCanvasElement[][]) => void;
  onDeleteCustomAsset: (id: string) => void;
  onSelectBrushAndClose: (patch: Partial<SandboxBrush>, toastMsg?: string) => void;
  onTrainUnit?: (role: RtsUnitRole) => void;
}

type LibraryTab = 'all' | 'characters' | 'buildings' | 'props' | 'custom' | 'upload';

type SelectedAsset =
  | { kind: 'builtin_character'; entry: CharacterCatalogEntry }
  | { kind: 'custom_character'; item: CustomAssetItem }
  | { kind: 'builtin_building'; entry: BuildingCatalogEntry }
  | { kind: 'builtin_prop'; entry: PropCatalogEntry }
  | { kind: 'custom_asset'; item: CustomAssetItem };

const BUILDING_CAT_LABELS: Record<BuildingCategory, { label: string; dot: string }> = {
  housing: { label: 'Perumahan', dot: '#F59E0B' },
  market: { label: 'Pasar & Niaga', dot: '#FB7185' },
  public: { label: 'Fasilitas Umum', dot: '#38BDF8' },
  worship: { label: 'Tempat Ibadah', dot: '#C084FC' },
  industry: { label: 'Industri & Lumbung', dot: '#A3E635' },
};

const ROLE_OPTIONS: Array<{ id: CustomCharacterRole; label: string }> = [
  { id: 'farmer', label: 'Petani' },
  { id: 'merchant', label: 'Pedagang' },
  { id: 'guard', label: 'Penjaga' },
  { id: 'scout', label: 'Pengintai (Obor)' },
  { id: 'citizen', label: 'Warga Desa' },
];

function mapActionToSheetAnim(action: CharacterActionState): CharacterAnimState {
  if (action === 'work') return 'harvest';
  if (action === 'attack') return 'attack';
  if (action === 'walk') return 'walk';
  return 'idle';
}

interface SpritePreviewProps {
  width: number;
  height: number;
  getCanvas: (elapsed: number) => HTMLCanvasElement | null;
  animate?: boolean;
  className?: string;
}

const SpritePreviewCanvas: React.FC<SpritePreviewProps> = ({
  width,
  height,
  getCanvas,
  animate = false,
  className = '',
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const getterRef = useRef(getCanvas);
  getterRef.current = getCanvas;

  useEffect(() => {
    let rafId = 0;
    const start = performance.now();

    const draw = () => {
      const canvas = ref.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const elapsed = (performance.now() - start) / 1000;
      const src = getterRef.current(elapsed);

      ctx.clearRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = false;
      if (src && src.width > 0 && src.height > 0) {
        const pad = 4;
        const availW = width - pad * 2;
        const availH = height - pad * 2;
        const scale = Math.min(availW / src.width, availH / src.height);
        const dw = Math.max(1, Math.round(src.width * scale));
        const dh = Math.max(1, Math.round(src.height * scale));
        const dx = Math.round((width - dw) / 2);
        const dy = Math.round((height - dh) / 2);
        ctx.drawImage(src, dx, dy, dw, dh);
      }
      if (animate) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [width, height, animate]);

  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      className={`pixel-canvas block ${className}`}
      style={{ width, height }}
    />
  );
};

export const AssetLibraryModal: React.FC<AssetLibraryModalProps> = ({
  isOpen,
  onClose,
  customAssets,
  onAddCustomAsset,
  onDeleteCustomAsset,
  onSelectBrushAndClose,
  onTrainUnit,
}) => {
  const [tab, setTab] = useState<LibraryTab>('all');
  const [search, setSearch] = useState('');
  const [spritesReadyTick, setSpritesReadyTick] = useState(0);
  const [selected, setSelected] = useState<SelectedAsset>({
    kind: 'builtin_character',
    entry: CHARACTER_CATALOG[0],
  });
  const [previewAction, setPreviewAction] = useState<CharacterActionState>('walk');

  // Upload studio state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadKind, setUploadKind] = useState<'building' | 'prop' | 'character'>('character');
  const [uploadName, setUploadName] = useState('');
  const [uploadCat, setUploadCat] = useState<BuildingCategory>('housing');
  const [uploadW, setUploadW] = useState(3);
  const [uploadH, setUploadH] = useState(3);
  const [uploadRemoveBg, setUploadRemoveBg] = useState(true);
  const [uploadRole, setUploadRole] = useState<CustomCharacterRole>('guard');
  const [uploadTorch, setUploadTorch] = useState(true);
  const [uploadRules, setUploadRules] = useState<CharacterBehaviorRule[]>(
    () => DEFAULT_CHARACTER_ROLE_PRESETS.guard.rules.map((r) => ({ ...r }))
  );
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [previewRows, setPreviewRows] = useState<HTMLCanvasElement[][] | null>(null);
  const [previewSingleCanvas, setPreviewSingleCanvas] = useState<HTMLCanvasElement | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    return sharedSpriteLoader.subscribeReady(() => setSpritesReadyTick((t) => t + 1));
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const query = search.trim().toLowerCase();

  const customCharacters = useMemo(
    () =>
      customAssets.filter(
        (a) =>
          a.kind === 'character' &&
          (!query || a.name.toLowerCase().includes(query) || (a.characterRole || '').toLowerCase().includes(query))
      ),
    [customAssets, query]
  );

  const customObjects = useMemo(
    () =>
      customAssets.filter(
        (a) =>
          a.kind !== 'character' &&
          (!query || a.name.toLowerCase().includes(query) || a.buildingCategory.toLowerCase().includes(query))
      ),
    [customAssets, query]
  );

  const filteredCharacters = useMemo(
    () =>
      CHARACTER_CATALOG.filter(
        (c) =>
          !query ||
          c.name.toLowerCase().includes(query) ||
          c.roleLabel.toLowerCase().includes(query) ||
          c.group.toLowerCase().includes(query)
      ),
    [query]
  );

  const filteredBuildings = useMemo(
    () =>
      BUILDING_CATALOG.filter(
        (b) =>
          !query ||
          b.name.toLowerCase().includes(query) ||
          b.region.toLowerCase().includes(query) ||
          BUILDING_CAT_LABELS[b.category].label.toLowerCase().includes(query)
      ),
    [query]
  );

  const filteredProps = useMemo(
    () =>
      PROP_CATALOG.filter(
        (p) =>
          !query ||
          p.name.toLowerCase().includes(query) ||
          p.group.toLowerCase().includes(query) ||
          p.description.toLowerCase().includes(query)
      ),
    [query]
  );

  if (!isOpen) return null;

  const handleSelectRolePreset = (role: CustomCharacterRole) => {
    setUploadRole(role);
    const preset = DEFAULT_CHARACTER_ROLE_PRESETS[role];
    setUploadTorch(preset.carryTorchInFog);
    setUploadRules(preset.rules.map((r) => ({ ...r })));
  };

  const handleFileChosen = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    setPendingFile(file);
    if (!uploadName.trim()) {
      setUploadName(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 28));
    }
    try {
      if (uploadKind === 'character') {
        const res = await previewCharacterSheetFile(file, uploadRemoveBg);
        setPreviewRows(res.rows);
        setPreviewSingleCanvas(res.canvas);
      } else {
        const res = await processImageFileToCustomAsset(file, {
          name: uploadName || 'Preview',
          kind: uploadKind,
          buildingCategory: uploadCat,
          tileW: uploadW,
          tileH: uploadH,
          removeBg: uploadRemoveBg,
        });
        setPreviewRows(null);
        setPreviewSingleCanvas(res.canvas);
      }
    } catch {
      setUploadError('Gagal membaca gambar. Gunakan format PNG, JPG, atau WebP.');
    }
  };

  const handleSaveUpload = async () => {
    if (!pendingFile) {
      setUploadError('Pilih file sprite terlebih dahulu.');
      return;
    }
    setUploadBusy(true);
    setUploadError(null);
    try {
      const { item, canvas, characterRows } = await processImageFileToCustomAsset(pendingFile, {
        name: uploadName,
        kind: uploadKind,
        buildingCategory: uploadCat,
        tileW: uploadW,
        tileH: uploadH,
        removeBg: uploadRemoveBg,
        characterRole: uploadKind === 'character' ? uploadRole : undefined,
        characterActions: uploadKind === 'character' ? uploadRules : undefined,
        carryTorchInFog: uploadKind === 'character' ? uploadTorch : undefined,
      });
      onAddCustomAsset(item, canvas, characterRows);
      setSelected(
        item.kind === 'character'
          ? { kind: 'custom_character', item }
          : { kind: 'custom_asset', item }
      );
      setPendingFile(null);
      setPreviewRows(null);
      setPreviewSingleCanvas(null);
      setUploadName('');
      setTab('custom');
    } catch {
      setUploadError('Gagal memproses sprite sheet.');
    } finally {
      setUploadBusy(false);
    }
  };

  const getCharacterPreviewCanvas = (
    entry: CharacterCatalogEntry,
    action: CharacterActionState,
    elapsed: number
  ): HTMLCanvasElement | null => {
    void spritesReadyTick;
    if (entry.spriteSource.type === 'sheet') {
      const sheetFrame = sharedSpriteLoader.getCharacterFrame(
        entry.spriteSource.kind,
        mapActionToSheetAnim(action),
        elapsed,
        0,
        false
      );
      if (sheetFrame) return sheetFrame;
      if (entry.placeableRole) {
        return sharedPixelAtlas.getRtsUnitSprite(
          entry.placeableRole,
          action === 'walk' ? (Math.floor(elapsed * 6) % 2 === 0 ? 1 : 2) : 0,
          false
        );
      }
      return sharedPixelAtlas.getHeroSprite('down', action === 'walk' ? 1 : 0, '#2F6F5E', false);
    }
    const enemyFrame: 0 | 1 = Math.floor(elapsed * 4) % 2 === 0 ? 0 : 1;
    return sharedPixelAtlas.getEnemySprite(entry.spriteSource.kind, enemyFrame, false);
  };

  const getPropPreviewCanvas = (entry: PropCatalogEntry): HTMLCanvasElement => {
    void spritesReadyTick;
    const sheet = sharedSpriteLoader.getPropSheetSprite(entry.type, 0);
    if (sheet && sheet.width > 12) return sheet;
    if (entry.type === 'tree_oak' || entry.type === 'tree_pine' || entry.type === 'tree_palm') {
      return sharedPixelAtlas.getTreeSprite(entry.type);
    }
    if (entry.type === 'thorn_tree') return sharedPixelAtlas.getTreeSprite('tree_oak');
    return sharedPixelAtlas.getPropSprite(entry.type, 0);
  };

  const getBuildingPreviewCanvas = (entry: BuildingCatalogEntry): HTMLCanvasElement | null => {
    void spritesReadyTick;
    return (
      sharedSpriteLoader.getBuildingByKey(entry.key) ||
      sharedSpriteLoader.getBuildingSprite(entry.defaultStyle, entry.name.length)
    );
  };

  const charGroups: Array<CharacterCatalogEntry['group']> = ['Hero', 'RTS Squad', 'Living Villagers', 'Wild Threats'];
  const bldCategories: BuildingCategory[] = ['housing', 'market', 'public', 'worship', 'industry'];
  const propGroups: Array<PropCatalogEntry['group']> = [
    'Trees & Canopy',
    'Flora & Paths',
    'Village & Market',
    'Resources & Lighting',
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/92 backdrop-blur-sm flex items-center justify-center p-3 md:p-6">
      <div className="w-full h-full max-w-7xl rounded-xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-800 bg-slate-950/80">
          <div>
            <h2 className="text-base md:text-lg font-display font-bold text-slate-100">
              Asset Library &amp; Character Action Studio
            </h2>
            <p className="text-xs text-slate-400">
              Semua karakter, bangunan Nusantara, properti dunia, beserta kondisi aksi &amp; upload sprite sheet 4-baris.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari karakter, bangunan..."
                className="bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none w-full"
              />
            </div>
            <button
              type="button"
              onClick={() => setTab('upload')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                tab === 'upload'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
              }`}
            >
              <ImagePlus className="w-3.5 h-3.5" />
              Upload Asset
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close Asset Library"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Category Filter Bar */}
        <div className="flex items-center gap-1.5 px-5 py-2.5 border-b border-slate-800 bg-slate-950/50 overflow-x-auto">
          {(
            [
              { id: 'all', label: 'Semua Asset', icon: Sparkles },
              { id: 'characters', label: `Karakter & Unit (${filteredCharacters.length + customCharacters.length})`, icon: Users },
              { id: 'buildings', label: `Bangunan (${filteredBuildings.length})`, icon: Building2 },
              { id: 'props', label: `Pohon & Prop (${filteredProps.length})`, icon: Trees },
              { id: 'custom', label: `Asset Kustom (${customAssets.length})`, icon: Shield },
              { id: 'upload', label: 'Upload & Definisi Aksi', icon: Upload },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  tab === t.id
                    ? 'bg-slate-800 text-amber-400 border border-amber-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        {tab === 'upload' ? (
          <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left Upload Form */}
            <div className="lg:col-span-6 space-y-4">
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3.5">
                <h3 className="text-sm font-display font-bold text-slate-100">
                  1. Pilih Jenis &amp; File Sprite
                </h3>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {(
                    [
                      { id: 'character', label: 'Karakter (4-Row)' },
                      { id: 'building', label: 'Bangunan' },
                      { id: 'prop', label: 'Prop / Pohon' },
                    ] as const
                  ).map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      onClick={() => {
                        setUploadKind(k.id);
                        setPendingFile(null);
                        setPreviewRows(null);
                        setPreviewSingleCanvas(null);
                      }}
                      className={`py-2 px-2 rounded-lg border font-medium cursor-pointer ${
                        uploadKind === k.id
                          ? 'border-amber-500 bg-slate-800 text-amber-300'
                          : 'border-slate-800 bg-slate-900 text-slate-400'
                      }`}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={uploadName}
                  onChange={(e) => setUploadName(e.target.value)}
                  placeholder={
                    uploadKind === 'character'
                      ? 'Nama Karakter (misal: Pendekar Desa)'
                      : 'Nama Asset (misal: Warung Kopi)'
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
                />

                {uploadKind === 'building' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
                      {bldCategories.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setUploadCat(cat)}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded border cursor-pointer ${
                            uploadCat === cat
                              ? 'border-amber-500 bg-slate-800 text-white'
                              : 'border-slate-800 bg-slate-900 text-slate-400'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-sm shrink-0"
                            style={{ backgroundColor: BUILDING_CAT_LABELS[cat].dot }}
                          />
                          <span className="truncate">{BUILDING_CAT_LABELS[cat].label}</span>
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-xs font-mono text-slate-300">
                      <label className="space-y-1">
                        <span>Lebar (Tile W): {uploadW}</span>
                        <input
                          type="range"
                          min={2}
                          max={8}
                          value={uploadW}
                          onChange={(e) => setUploadW(Number(e.target.value))}
                          className="w-full accent-amber-500"
                        />
                      </label>
                      <label className="space-y-1">
                        <span>Panjang (Tile H): {uploadH}</span>
                        <input
                          type="range"
                          min={2}
                          max={8}
                          value={uploadH}
                          onChange={(e) => setUploadH(Number(e.target.value))}
                          className="w-full accent-amber-500"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {uploadKind === 'character' && (
                  <div className="rounded-lg bg-slate-900 border border-slate-800 p-3 space-y-2 text-[11px] text-slate-300">
                    <div className="font-semibold text-amber-300">
                      Format Sprite Sheet Karakter 4 Baris:
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                      <div className="px-2 py-1 rounded bg-slate-950 border border-slate-800">
                        <span className="font-mono text-slate-400">Baris 1:</span> Idle (Diam / Siaga)
                      </div>
                      <div className="px-2 py-1 rounded bg-slate-950 border border-slate-800">
                        <span className="font-mono text-sky-400">Baris 2:</span> Walk / Run (Jalan)
                      </div>
                      <div className="px-2 py-1 rounded bg-slate-950 border border-slate-800">
                        <span className="font-mono text-emerald-400">Baris 3:</span> Work (Bekerja / Panen)
                      </div>
                      <div className="px-2 py-1 rounded bg-slate-950 border border-slate-800">
                        <span className="font-mono text-rose-400">Baris 4:</span> Attack (Melawan)
                      </div>
                    </div>
                  </div>
                )}

                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Hapus Background Polos Otomatis</span>
                  <input
                    type="checkbox"
                    checked={uploadRemoveBg}
                    onChange={(e) => setUploadRemoveBg(e.target.checked)}
                    className="accent-amber-500"
                  />
                </label>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleFileChosen(e.target.files?.[0])}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-3 rounded-lg border-2 border-dashed border-slate-700 hover:border-amber-500 bg-slate-900/70 text-xs font-medium text-slate-200 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-amber-400" />
                  {pendingFile ? `Dipilih: ${pendingFile.name}` : 'Pilih File PNG / JPG / WebP'}
                </button>

                {previewRows && (
                  <div className="grid grid-cols-4 gap-2 pt-1">
                    {(['idle', 'walk', 'work', 'attack'] as const).map((act, rIdx) => (
                      <div
                        key={act}
                        className="rounded-lg bg-slate-900 border border-slate-800 p-2 flex flex-col items-center gap-1"
                      >
                        <SpritePreviewCanvas
                          width={54}
                          height={54}
                          animate
                          getCanvas={(elapsed) => {
                            const frames = previewRows[rIdx] || previewRows[0] || [];
                            if (!frames.length) return null;
                            const idx = Math.floor(elapsed * 6) % frames.length;
                            return frames[idx] || null;
                          }}
                        />
                        <span className="text-[10px] font-mono uppercase text-slate-300">
                          {act} ({previewRows[rIdx]?.length || 0}f)
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {!previewRows && previewSingleCanvas && (
                  <div className="rounded-lg bg-slate-900 border border-slate-800 p-3 flex items-center justify-center">
                    <SpritePreviewCanvas
                      width={96}
                      height={96}
                      getCanvas={() => previewSingleCanvas}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Right: Behavior & Action Definition for Custom Character */}
            <div className="lg:col-span-6 space-y-4">
              {uploadKind === 'character' ? (
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3.5">
                  <h3 className="text-sm font-display font-bold text-slate-100">
                    2. Tentukan Peran &amp; Kondisi Aksi Karakter
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-xs">
                    {ROLE_OPTIONS.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => handleSelectRolePreset(r.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-left cursor-pointer ${
                          uploadRole === r.id
                            ? 'border-amber-500 bg-slate-800 text-amber-300 font-semibold'
                            : 'border-slate-800 bg-slate-900 text-slate-300'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>

                  <p className="text-[11px] text-slate-400">
                    {DEFAULT_CHARACTER_ROLE_PRESETS[uploadRole].summary}
                  </p>

                  <label className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-amber-200 cursor-pointer">
                    <span className="inline-flex items-center gap-2">
                      <Flame className="w-3.5 h-3.5 text-amber-400" />
                      Bawa Obor di Kabut Luar Batas Wilayah
                    </span>
                    <input
                      type="checkbox"
                      checked={uploadTorch}
                      onChange={(e) => setUploadTorch(e.target.checked)}
                      className="accent-amber-500"
                    />
                  </label>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-300">
                      Kondisi Pemicu Setiap Action:
                    </div>
                    {uploadRules.map((rule, idx) => (
                      <div
                        key={rule.action}
                        className="rounded-lg bg-slate-900 border border-slate-800 p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-semibold uppercase ${
                              CHARACTER_ACTION_BADGE_META[rule.action].colorClass
                            }`}
                          >
                            {CHARACTER_ACTION_BADGE_META[rule.action].title}
                          </span>
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                            <span>Aktif</span>
                            <input
                              type="checkbox"
                              checked={rule.enabled}
                              onChange={(e) => {
                                const next = [...uploadRules];
                                next[idx] = { ...rule, enabled: e.target.checked };
                                setUploadRules(next);
                              }}
                              className="accent-amber-500"
                            />
                          </label>
                        </div>
                        <input
                          type="text"
                          value={rule.triggerCondition}
                          onChange={(e) => {
                            const next = [...uploadRules];
                            next[idx] = { ...rule, triggerCondition: e.target.value };
                            setUploadRules(next);
                          }}
                          className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-200"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-2 text-xs text-slate-300">
                  <h3 className="text-sm font-display font-bold text-slate-100">
                    Siap Disimpan ke Koleksi Peta
                  </h3>
                  <p className="text-slate-400">
                    Setelah disimpan, asset akan muncul di katalog Asset Kustom dan bisa langsung diklik untuk ditempatkan ke peta di mode Sandbox Editor.
                  </p>
                </div>
              )}

              {uploadError && (
                <div className="px-3 py-2 rounded-lg bg-red-950/70 border border-red-700 text-xs text-red-200">
                  {uploadError}
                </div>
              )}

              <button
                type="button"
                disabled={uploadBusy || !pendingFile}
                onClick={() => void handleSaveUpload()}
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-sm cursor-pointer"
              >
                {uploadBusy ? 'Menyimpan Asset...' : 'Simpan Asset ke Koleksi'}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
            {/* Left Catalog Grid */}
            <div className="lg:col-span-8 overflow-y-auto p-5 space-y-6 border-r border-slate-800">
              {/* Characters & Units */}
              {(tab === 'all' || tab === 'characters') && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-display font-bold text-amber-300">
                      Karakter, Pasukan RTS, Warga Hidup &amp; Ancaman
                    </h3>
                    <span className="text-[11px] font-mono text-slate-400">
                      {filteredCharacters.length + customCharacters.length} karakter
                    </span>
                  </div>

                  {charGroups.map((group) => {
                    const groupItems = filteredCharacters.filter((c) => c.group === group);
                    if (groupItems.length === 0) return null;
                    return (
                      <div key={group} className="space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          {group}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                          {groupItems.map((entry) => {
                            const isSel = selected.kind === 'builtin_character' && selected.entry.id === entry.id;
                            return (
                              <button
                                key={entry.id}
                                type="button"
                                onClick={() => {
                                  setSelected({ kind: 'builtin_character', entry });
                                  setPreviewAction('walk');
                                }}
                                className={`text-left rounded-xl border p-2.5 flex flex-col gap-2 transition-colors cursor-pointer ${
                                  isSel
                                    ? 'border-amber-500 bg-slate-800/90'
                                    : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                                }`}
                              >
                                <div className="w-full h-16 rounded-lg bg-slate-900 flex items-center justify-center">
                                  <SpritePreviewCanvas
                                    width={56}
                                    height={56}
                                    animate
                                    getCanvas={(elapsed) => getCharacterPreviewCanvas(entry, 'walk', elapsed)}
                                  />
                                </div>
                                <div className="space-y-0.5">
                                  <div className="text-xs font-semibold text-slate-100 truncate">{entry.name}</div>
                                  <div className="text-[10px] text-slate-400 truncate">{entry.roleLabel}</div>
                                  <div className="text-[10px] font-mono text-amber-400/90">
                                    {entry.actions.filter((a) => a.enabled).length} aksi aktif
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}

                  {customCharacters.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                        Karakter Kustom (Upload 4-Baris)
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                        {customCharacters.map((item) => {
                          const isSel = selected.kind === 'custom_character' && selected.item.id === item.id;
                          return (
                            <div
                              key={item.id}
                              className={`relative rounded-xl border p-2.5 flex flex-col gap-2 ${
                                isSel
                                  ? 'border-amber-500 bg-slate-800/90'
                                  : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelected({ kind: 'custom_character', item });
                                  setPreviewAction('walk');
                                }}
                                className="text-left w-full flex flex-col gap-2 cursor-pointer"
                              >
                                <div className="w-full h-16 rounded-lg bg-slate-900 flex items-center justify-center">
                                  <SpritePreviewCanvas
                                    width={56}
                                    height={56}
                                    animate
                                    getCanvas={(elapsed) => getCustomCharacterFrame(item.id, 'walk', elapsed)}
                                  />
                                </div>
                                <div>
                                  <div className="text-xs font-semibold text-slate-100 truncate">{item.name}</div>
                                  <div className="text-[10px] text-slate-400 capitalize">
                                    Role: {item.characterRole || 'citizen'}
                                  </div>
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteCustomAsset(item.id)}
                                title="Hapus Karakter"
                                className="absolute top-1.5 right-1.5 p-1 rounded bg-slate-900/90 hover:bg-red-600 text-slate-400 hover:text-white cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Nusantara Buildings */}
              {(tab === 'all' || tab === 'buildings') && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-display font-bold text-amber-300">
                      Bangunan Nusantara &amp; Fasilitas Kota
                    </h3>
                    <span className="text-[11px] font-mono text-slate-400">{filteredBuildings.length} model</span>
                  </div>
                  {bldCategories.map((cat) => {
                    const items = filteredBuildings.filter((b) => b.category === cat);
                    if (items.length === 0) return null;
                    return (
                      <div key={cat} className="space-y-2">
                        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          <span
                            className="w-2 h-2 rounded-sm"
                            style={{ backgroundColor: BUILDING_CAT_LABELS[cat].dot }}
                          />
                          {BUILDING_CAT_LABELS[cat].label}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                          {items.map((entry) => {
                            const isSel = selected.kind === 'builtin_building' && selected.entry.key === entry.key;
                            return (
                              <button
                                key={entry.key}
                                type="button"
                                onClick={() => setSelected({ kind: 'builtin_building', entry })}
                                className={`text-left rounded-xl border p-2.5 flex flex-col gap-2 cursor-pointer ${
                                  isSel
                                    ? 'border-amber-500 bg-slate-800/90'
                                    : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                                }`}
                              >
                                <div className="w-full h-16 rounded-lg bg-slate-900 flex items-center justify-center">
                                  <SpritePreviewCanvas
                                    width={64}
                                    height={58}
                                    getCanvas={() => getBuildingPreviewCanvas(entry)}
                                  />
                                </div>
                                <div className="space-y-0.5">
                                  <div className="text-xs font-semibold text-slate-100 truncate">{entry.name}</div>
                                  <div className="text-[10px] text-slate-400 truncate">
                                    {entry.region} · {entry.defaultW}x{entry.defaultH}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Trees & Props */}
              {(tab === 'all' || tab === 'props') && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-display font-bold text-amber-300">
                      Pohon, Flora, Pasar &amp; Sumber Daya
                    </h3>
                    <span className="text-[11px] font-mono text-slate-400">{filteredProps.length} prop</span>
                  </div>
                  {propGroups.map((group) => {
                    const items = filteredProps.filter((p) => p.group === group);
                    if (items.length === 0) return null;
                    return (
                      <div key={group} className="space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          {group}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                          {items.map((entry) => {
                            const isSel = selected.kind === 'builtin_prop' && selected.entry.type === entry.type;
                            return (
                              <button
                                key={entry.type}
                                type="button"
                                onClick={() => setSelected({ kind: 'builtin_prop', entry })}
                                className={`text-left rounded-xl border p-2.5 flex flex-col gap-2 cursor-pointer ${
                                  isSel
                                    ? 'border-amber-500 bg-slate-800/90'
                                    : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                                }`}
                              >
                                <div className="w-full h-14 rounded-lg bg-slate-900 flex items-center justify-center">
                                  <SpritePreviewCanvas
                                    width={52}
                                    height={52}
                                    getCanvas={() => getPropPreviewCanvas(entry)}
                                  />
                                </div>
                                <div className="text-xs font-semibold text-slate-100 truncate">{entry.name}</div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Custom Assets Tab or Section */}
              {(tab === 'all' || tab === 'custom') && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-display font-bold text-emerald-300">
                      Asset Kustom Pengguna ({customAssets.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setTab('upload')}
                      className="text-xs text-amber-400 hover:text-amber-300 font-medium cursor-pointer"
                    >
                      + Tambah Asset Baru
                    </button>
                  </div>
                  {customAssets.length === 0 ? (
                    <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 text-xs text-slate-400">
                      Belum ada asset kustom. Klik tombol &quot;Upload Asset&quot; untuk menambahkan karakter 4-baris, bangunan, atau dekorasi.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                      {(tab === 'custom' ? [...customCharacters, ...customObjects] : customObjects).map((item) => {
                        const isSel =
                          (selected.kind === 'custom_asset' || selected.kind === 'custom_character') &&
                          selected.item.id === item.id;
                        return (
                          <div
                            key={item.id}
                            className={`relative rounded-xl border p-2.5 flex flex-col gap-2 ${
                              isSel
                                ? 'border-amber-500 bg-slate-800/90'
                                : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setSelected(
                                  item.kind === 'character'
                                    ? { kind: 'custom_character', item }
                                    : { kind: 'custom_asset', item }
                                );
                              }}
                              className="text-left w-full flex flex-col gap-2 cursor-pointer"
                            >
                              <div className="w-full h-16 rounded-lg bg-slate-900 flex items-center justify-center">
                                {item.kind === 'character' ? (
                                  <SpritePreviewCanvas
                                    width={56}
                                    height={56}
                                    animate
                                    getCanvas={(elapsed) => getCustomCharacterFrame(item.id, 'walk', elapsed)}
                                  />
                                ) : (
                                  <img
                                    src={item.dataUrl}
                                    alt={item.name}
                                    className="max-w-full max-h-full object-contain pixel-canvas"
                                  />
                                )}
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-slate-100 truncate">{item.name}</div>
                                <div className="text-[10px] text-slate-400 capitalize">
                                  {item.kind === 'character'
                                    ? `Karakter · ${item.characterRole || 'citizen'}`
                                    : item.kind === 'building'
                                    ? `${item.tileW}x${item.tileH} ${item.buildingCategory}`
                                    : 'Prop 1x1'}
                                </div>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteCustomAsset(item.id)}
                              title="Hapus Asset"
                              className="absolute top-1.5 right-1.5 p-1 rounded bg-slate-900/90 hover:bg-red-600 text-slate-400 hover:text-white cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right Inspector Panel */}
            <aside className="lg:col-span-4 bg-slate-950/90 p-5 overflow-y-auto flex flex-col gap-4">
              {selected.kind === 'builtin_character' && (
                <>
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex flex-col items-center gap-3">
                    <SpritePreviewCanvas
                      width={112}
                      height={112}
                      animate
                      getCanvas={(elapsed) =>
                        getCharacterPreviewCanvas(selected.entry, previewAction, elapsed)
                      }
                    />
                    <div className="grid grid-cols-4 gap-1 w-full">
                      {(['idle', 'walk', 'work', 'attack'] as const).map((act) => (
                        <button
                          key={act}
                          type="button"
                          onClick={() => setPreviewAction(act)}
                          className={`py-1 px-1.5 rounded text-[10px] font-semibold uppercase border cursor-pointer ${
                            previewAction === act
                              ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                              : 'border-slate-800 bg-slate-950 text-slate-400'
                          }`}
                        >
                          {act}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[11px] font-mono uppercase text-amber-400">
                      {selected.entry.group}
                    </div>
                    <h3 className="text-base font-display font-bold text-slate-100">
                      {selected.entry.name}
                    </h3>
                    <p className="text-xs text-slate-400">{selected.entry.summary}</p>
                    {selected.entry.torchRadius && (
                      <div className="inline-flex items-center gap-1.5 text-[11px] text-amber-300 pt-1">
                        <Flame className="w-3.5 h-3.5" />
                        {selected.entry.torchRadius}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-200">
                      Perilaku &amp; Kondisi Aksi Karakter
                    </div>
                    {selected.entry.actions.map((rule) => (
                      <div
                        key={rule.action}
                        className="rounded-lg bg-slate-900 border border-slate-800 p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100">{rule.label}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold uppercase ${
                              CHARACTER_ACTION_BADGE_META[rule.action].colorClass
                            }`}
                          >
                            {rule.action}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">{rule.triggerCondition}</p>
                      </div>
                    ))}
                  </div>

                  {selected.entry.placeableRole && onTrainUnit && (
                    <button
                      type="button"
                      onClick={() => {
                        onTrainUnit(selected.entry.placeableRole!);
                        onClose();
                      }}
                      className="mt-auto w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      Latih &amp; Kerahkan Unit ({selected.entry.placeableRole})
                    </button>
                  )}
                </>
              )}

              {selected.kind === 'custom_character' && (
                <>
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex flex-col items-center gap-3">
                    <SpritePreviewCanvas
                      width={112}
                      height={112}
                      animate
                      getCanvas={(elapsed) =>
                        getCustomCharacterFrame(selected.item.id, previewAction, elapsed)
                      }
                    />
                    <div className="grid grid-cols-4 gap-1 w-full">
                      {(['idle', 'walk', 'work', 'attack'] as const).map((act) => {
                        const rows = getCustomCharacterRows(selected.item.id);
                        const rowIdx = act === 'idle' ? 0 : act === 'walk' ? 1 : act === 'work' ? 2 : 3;
                        const count = rows?.[rowIdx]?.length || 0;
                        return (
                          <button
                            key={act}
                            type="button"
                            onClick={() => setPreviewAction(act)}
                            className={`py-1 px-1.5 rounded text-[10px] font-semibold uppercase border cursor-pointer ${
                              previewAction === act
                                ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                                : 'border-slate-800 bg-slate-950 text-slate-400'
                            }`}
                          >
                            {act} ({count})
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[11px] font-mono uppercase text-emerald-400">
                      Karakter Kustom · {selected.item.characterRole || 'citizen'}
                    </div>
                    <h3 className="text-base font-display font-bold text-slate-100">
                      {selected.item.name}
                    </h3>
                    {selected.item.carryTorchInFog && (
                      <div className="inline-flex items-center gap-1.5 text-[11px] text-amber-300 pt-1">
                        <Flame className="w-3.5 h-3.5" />
                        Membawa obor menembus kabut luar batas
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-200">
                      Daftar Aksi &amp; Kondisi Pemicu
                    </div>
                    {(
                      selected.item.characterActions ||
                      DEFAULT_CHARACTER_ROLE_PRESETS[selected.item.characterRole || 'citizen'].rules
                    ).map((rule) => (
                      <div
                        key={rule.action}
                        className={`rounded-lg border p-2.5 space-y-1 ${
                          rule.enabled
                            ? 'bg-slate-900 border-slate-800'
                            : 'bg-slate-950 border-slate-800/60 opacity-60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100">{rule.label}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold uppercase ${
                              CHARACTER_ACTION_BADGE_META[rule.action].colorClass
                            }`}
                          >
                            {rule.enabled ? rule.action : 'off'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">{rule.triggerCondition}</p>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onSelectBrushAndClose(
                        {
                          category: 'assets',
                          customAssetId: selected.item.id,
                          customAssetKind: 'character',
                          buildingName: selected.item.name,
                        },
                        `Klik peta untuk menempatkan "${selected.item.name}"!`
                      )
                    }
                    className="mt-auto w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Pilih &amp; Tempatkan di Peta
                  </button>
                </>
              )}

              {selected.kind === 'builtin_building' && (
                <>
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex items-center justify-center">
                    <SpritePreviewCanvas
                      width={132}
                      height={118}
                      getCanvas={() => getBuildingPreviewCanvas(selected.entry)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-mono uppercase text-amber-400">
                      {BUILDING_CAT_LABELS[selected.entry.category].label} · {selected.entry.region}
                    </div>
                    <h3 className="text-base font-display font-bold text-slate-100">
                      {selected.entry.name}
                    </h3>
                    <p className="text-xs text-slate-400">{selected.entry.description}</p>
                    <div className="text-[11px] font-mono text-slate-300 pt-1">
                      Ukuran Footprint: {selected.entry.defaultW} × {selected.entry.defaultH} tile
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectBrushAndClose(
                        {
                          category: 'building',
                          buildingStyle: selected.entry.defaultStyle,
                          buildingCategory: selected.entry.category,
                          buildingW: selected.entry.defaultW,
                          buildingH: selected.entry.defaultH,
                          buildingName: selected.entry.name,
                        },
                        `Klik peta untuk membangun "${selected.entry.name}"`
                      )
                    }
                    className="mt-auto w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Pilih &amp; Tempatkan di Peta
                  </button>
                </>
              )}

              {selected.kind === 'builtin_prop' && (
                <>
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex items-center justify-center">
                    <SpritePreviewCanvas
                      width={112}
                      height={112}
                      getCanvas={() => getPropPreviewCanvas(selected.entry)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-mono uppercase text-amber-400">
                      {selected.entry.group}
                    </div>
                    <h3 className="text-base font-display font-bold text-slate-100">
                      {selected.entry.name}
                    </h3>
                    <p className="text-xs text-slate-400">{selected.entry.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectBrushAndClose(
                        {
                          category: 'prop',
                          propType: selected.entry.type as PropType,
                        },
                        `Klik peta untuk menempatkan "${selected.entry.name}"`
                      )
                    }
                    className="mt-auto w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Pilih &amp; Tempatkan di Peta
                  </button>
                </>
              )}

              {selected.kind === 'custom_asset' && (
                <>
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex items-center justify-center">
                    <SpritePreviewCanvas
                      width={120}
                      height={120}
                      getCanvas={() => getCustomAssetCanvas(selected.item.id)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-mono uppercase text-emerald-400">
                      Asset Kustom · {selected.item.kind}
                    </div>
                    <h3 className="text-base font-display font-bold text-slate-100">
                      {selected.item.name}
                    </h3>
                    <div className="text-[11px] font-mono text-slate-400">
                      Ukuran: {selected.item.tileW} × {selected.item.tileH} tile · Kategori:{' '}
                      {BUILDING_CAT_LABELS[selected.item.buildingCategory]?.label || selected.item.buildingCategory}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectBrushAndClose(
                        {
                          category: 'assets',
                          customAssetId: selected.item.id,
                          customAssetKind: selected.item.kind,
                          buildingName: selected.item.name,
                          buildingCategory: selected.item.buildingCategory,
                          buildingW: selected.item.tileW,
                          buildingH: selected.item.tileH,
                        },
                        `Klik peta untuk menempatkan "${selected.item.name}"`
                      )
                    }
                    className="mt-auto w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Pilih &amp; Tempatkan di Peta
                  </button>
                </>
              )}
            </aside>
          </div>
        )}
      </div>
    </div>
  );
};
