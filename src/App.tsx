import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { Play, RotateCcw } from 'lucide-react';
import { AssetLibraryModal } from './components/AssetLibraryModal';
import { BuildDrawer } from './components/BuildDrawer';
import { CraftingDrawer } from './components/CraftingDrawer';
import { GameHUD } from './components/GameHUD';
import { MapConverterModal } from './components/MapConverterModal';
import { MapInspectorDrawer } from './components/MapInspectorDrawer';
import { MultiplayerSaveModal } from './components/MultiplayerSaveModal';
import { SandboxToolbar } from './components/SandboxToolbar';
import { TitleScreen } from './components/TitleScreen';
import { buildPresetWorld } from './data/presets';
import { audioSynth } from './engine/AudioSynth';
import { GameSimulation } from './engine/GameSimulation';
import { subscribeToAuth } from './services/firebaseService';
import {
  addCustomAsset,
  deleteCustomAsset,
  loadCustomAssets,
  subscribeCustomAssets,
} from './services/customAssetService';
import { saveWorldLocally } from './services/localSaveService';
import { ChatMessage, multiplayerClient } from './services/multiplayerClient';
import {
  CraftingRecipe,
  CustomAssetItem,
  GameScreenState,
  HudSnapshot,
  PlayMode,
  RtsOrderType,
  RtsStructureBlueprint,
  RtsUnitRole,
  SandboxBrush,
  SeasonType,
  WeatherCondition,
  WorldData,
} from './types/game';

const WEATHER_CYCLE: WeatherCondition[] = ['clear', 'windy', 'overcast', 'rain', 'storm', 'fog', 'snow'];
const SEASON_CYCLE: SeasonType[] = ['spring', 'summer', 'autumn', 'winter'];

const INITIAL_HUD: HudSnapshot = {
  hp: 120,
  maxHp: 120,
  stamina: 100,
  maxStamina: 100,
  level: 1,
  xp: 0,
  xpNext: 100,
  heroTileX: 60,
  heroTileY: 60,
  resources: { wood: 60, stone: 45, iron: 20, crystal: 8, concrete: 25, food: 20, energy: 15 },
  weather: 'clear',
  season: 'spring',
  timeOfDay: 15.5,
  unitCount: 2,
  selectedUnitCount: 0,
  enemyCount: 8,
  buildingCount: 0,
  npcCount: 0,
  equipment: {
    weapon: 'Surveyor Dagger',
    tool: 'Standard Pickaxe',
    armor: 'Traveler Tunic',
    weatherGear: 'None',
  },
  craftedItems: [],
  activeOrderHint: 'WASD Move · Space Strike/Harvest',
};

export default function App() {
  const [screen, setScreen] = useState<GameScreenState>('TITLE_MENU');
  const [currentWorld, setCurrentWorld] = useState<WorldData>(() => buildPresetWorld('village_square', 2));
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [playMode, setPlayMode] = useState<PlayMode>('rpg');
  const [showZoneLabels, setShowZoneLabels] = useState(true);
  const [customAssets, setCustomAssets] = useState<CustomAssetItem[]>([]);
  const [activeDrawer, setActiveDrawer] = useState<'craft' | 'build' | null>(null);
  const [pendingBuild, setPendingBuild] = useState<RtsStructureBlueprint | null>(null);
  const [sandboxBrush, setSandboxBrush] = useState<SandboxBrush>({
    category: 'terrain',
    tileType: 4,
    propType: 'tree_oak',
    buildingStyle: 'house',
    buildingCategory: 'housing',
    buildingW: 3,
    buildingH: 3,
    buildingHeight: 2,
    buildingName: 'Custom Building',
    brushSize: 2,
    brushShape: 'circle',
    organicFlow: true,
  });

  const [converterOpen, setConverterOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [assetLibraryOpen, setAssetLibraryOpen] = useState(false);
  const [multiplayerOpen, setMultiplayerOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [remoteNames, setRemoteNames] = useState<string[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<GameSimulation | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Listen for Google Maps quota exceeded event
  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Subscribe to Firebase Auth & initialize Custom Assets from IndexedDB
  useEffect(() => {
    void loadCustomAssets();
    const unsubAssets = subscribeCustomAssets(setCustomAssets);
    const unsubAuth = subscribeToAuth((user) => {
      setAuthUser(user);
      if (user?.displayName && simRef.current) {
        simRef.current.setHeroName(user.displayName);
      }
    });
    return () => {
      unsubAssets();
      unsubAuth();
    };
  }, []);

  // Subscribe to WebSocket multiplayer events
  useEffect(() => {
    return multiplayerClient.subscribe((msg) => {
      const sim = simRef.current;
      if (msg.type === 'room:joined') {
        setRoomCode(msg.code);
        setCurrentWorld(msg.world);
        if (sim) {
          sim.loadWorld(msg.world, true);
          msg.players.forEach((p) => {
            if (p.id !== msg.clientId) sim.upsertRemotePlayer(p);
          });
          setRemoteNames(sim.remotePlayers.map((p) => p.name));
        }
        setScreen('PLAYING');
        showToast(`Connected to Room ${msg.code}`);
      } else if (msg.type === 'room:error') {
        showToast(msg.error);
      } else if (msg.type === 'player:joined') {
        if (sim) {
          sim.upsertRemotePlayer(msg.player);
          setRemoteNames(sim.remotePlayers.map((p) => p.name));
        }
        showToast(`${msg.player.name} joined the world.`);
      } else if (msg.type === 'player:left') {
        if (sim) {
          sim.removeRemotePlayer(msg.id);
          setRemoteNames(sim.remotePlayers.map((p) => p.name));
        }
      } else if (msg.type === 'hero:moved') {
        if (sim) {
          sim.upsertRemotePlayer({
            id: msg.id,
            name: sim.remotePlayers.find((p) => p.id === msg.id)?.name || 'Ally',
            x: msg.x,
            y: msg.y,
            facing: msg.facing,
            color: '#38BDF8',
            swingTimer: msg.swingTimer,
            lastSeen: Date.now(),
          });
        }
      } else if (msg.type === 'tile:painted') {
        sim?.applyRemoteTilePaint(msg.tx, msg.ty, msg.tileType, msg.elevation);
      } else if (msg.type === 'structure:placed') {
        sim?.applyRemoteBuilding(msg.building);
      } else if (msg.type === 'prop:placed') {
        sim?.applyRemoteProp(msg.prop);
      } else if (msg.type === 'prop:removed') {
        sim?.removeRemoteProp(msg.propId);
      } else if (msg.type === 'weather:updated') {
        sim?.setWeather(msg.weather, false);
      } else if (msg.type === 'season:updated') {
        sim?.setSeason(msg.season, false);
      } else if (msg.type === 'time:updated') {
        sim?.setTimeOfDay(msg.timeOfDay, false);
      } else if (msg.type === 'chat:message') {
        setChatMessages((prev) => [...prev.slice(-40), msg]);
      }
    });
  }, [showToast]);

  // Mount isolated 60fps Canvas simulation when entering PLAYING
  useEffect(() => {
    if (screen === 'TITLE_MENU' || !canvasRef.current) return;
    if (simRef.current) return;

    const sim = new GameSimulation(canvasRef.current, currentWorld, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onWorldEvent: (evt) => {
        if (multiplayerClient.roomCode) {
          multiplayerClient.send(evt);
        }
      },
      onToast: showToast,
    });
    simRef.current = sim;
    sim.start();

    return () => {
      sim.stop();
      simRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  // Global Gameplay Hotkeys (B, E, Tab, Esc)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen !== 'PLAYING' && screen !== 'PAUSED') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.code === 'Escape') {
        if (assetLibraryOpen) setAssetLibraryOpen(false);
        else if (converterOpen) setConverterOpen(false);
        else if (multiplayerOpen) setMultiplayerOpen(false);
        else if (inspectorOpen) setInspectorOpen(false);
        else if (activeDrawer) setActiveDrawer(null);
        else setScreen((s) => (s === 'PLAYING' ? 'PAUSED' : 'PLAYING'));
      } else if (e.code === 'KeyE' && screen === 'PLAYING') {
        setInspectorOpen(false);
        setActiveDrawer((d) => (d === 'craft' ? null : 'craft'));
      } else if (e.code === 'KeyB' && screen === 'PLAYING') {
        setInspectorOpen(false);
        setActiveDrawer((d) => (d === 'build' ? null : 'build'));
      } else if (e.code === 'Tab' && screen === 'PLAYING') {
        e.preventDefault();
        setPlayMode((prev) => {
          const next: PlayMode = prev === 'rpg' ? 'rts' : prev === 'rts' ? 'sandbox' : 'rpg';
          simRef.current?.setPlayMode(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, assetLibraryOpen, converterOpen, multiplayerOpen, inspectorOpen, activeDrawer]);

  const handleWorldReady = (world: WorldData) => {
    setCurrentWorld(world);
    saveWorldLocally(world);
    if (simRef.current) {
      simRef.current.loadWorld(world, true);
    }
    setScreen('PLAYING');
    showToast(`Loaded "${world.name}" (1:${world.scaleRatio} scale)`);
  };

  const handleChangeMode = (mode: PlayMode) => {
    setPlayMode(mode);
    setPendingBuild(null);
    simRef.current?.setPlayMode(mode);
  };

  const handleCraft = (recipe: CraftingRecipe) => {
    simRef.current?.craftRecipe(recipe);
  };

  const handleSelectBuilding = (bp: RtsStructureBlueprint | null) => {
    setPendingBuild(bp);
    if (bp) setPlayMode('rts');
    simRef.current?.setPendingBuild(bp);
  };

  const handleTrainUnit = (role: RtsUnitRole) => {
    simRef.current?.trainUnit(role);
  };

  const handleIssueOrder = (order: RtsOrderType) => {
    simRef.current?.issueOrderToSelected(order);
  };

  const handleUpdateBrush = (patch: Partial<SandboxBrush>) => {
    setSandboxBrush((prev) => {
      const next = { ...prev, ...patch };
      simRef.current?.setSandboxBrush(next);
      return next;
    });
  };

  const handleCycleWeather = () => {
    const idx = WEATHER_CYCLE.indexOf(hud.weather);
    const next = WEATHER_CYCLE[(idx + 1) % WEATHER_CYCLE.length];
    simRef.current?.setWeather(next, true);
    showToast(`Weather changed to ${next}`);
  };

  const handleCycleSeason = () => {
    const idx = SEASON_CYCLE.indexOf(hud.season);
    const next = SEASON_CYCLE[(idx + 1) % SEASON_CYCLE.length];
    simRef.current?.setSeason(next, true);
    showToast(`Season changed to ${next}`);
  };

  const handleChangeScale = (nextScale: number) => {
    const clamped = Math.max(2, Math.min(50, nextScale));
    setCurrentWorld((prev) => ({ ...prev, scaleRatio: clamped }));
    if (simRef.current) {
      simRef.current.world.scaleRatio = clamped;
      // Smoothly adjust camera zoom feel for closer 1:2 storybook inspection
      simRef.current.zoom = clamped <= 4 ? 1.95 : clamped <= 12 ? 1.65 : 1.35;
    }
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#090F1B]">
      {/* Case A Google Maps Quota Banner */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {screen === 'TITLE_MENU' ? (
        <TitleScreen
          onStartQuickPlay={() => setScreen('PLAYING')}
          onOpenConverter={() => setConverterOpen(true)}
          onOpenMultiplayer={() => setMultiplayerOpen(true)}
        />
      ) : (
        <div className="relative w-full h-full">
          {/* Isolated 60fps Pixel-Art Canvas */}
          <canvas
            ref={canvasRef}
            className="block w-full h-full pixel-canvas cursor-crosshair"
          />

          <GameHUD
            hud={hud}
            world={simRef.current?.world || currentWorld}
            npcs={simRef.current?.npcs || []}
            units={simRef.current?.units || []}
            viewport={simRef.current?.getViewportTileBounds()}
            showZoneLabels={showZoneLabels}
            worldName={currentWorld.name}
            originLabel={currentWorld.originLabel}
            scaleRatio={currentWorld.scaleRatio}
            citations={currentWorld.citations}
            playMode={playMode}
            muted={muted}
            roomCode={roomCode}
            remotePlayerCount={remoteNames.length}
            activeDrawer={activeDrawer}
            inspectorOpen={inspectorOpen}
            toastMessage={toast}
            onChangeMode={handleChangeMode}
            onToggleDrawer={(d) => {
              setInspectorOpen(false);
              setActiveDrawer((cur) => (cur === d ? null : d));
            }}
            onToggleInspector={() => {
              setActiveDrawer(null);
              setInspectorOpen((v) => !v);
            }}
            onToggleMute={() => {
              const next = !muted;
              setMuted(next);
              audioSynth.setMuted(next);
            }}
            onCycleWeather={handleCycleWeather}
            onCycleSeason={handleCycleSeason}
            onOpenConverter={() => setConverterOpen(true)}
            onOpenAssetLibrary={() => setAssetLibraryOpen(true)}
            onOpenMultiplayer={() => setMultiplayerOpen(true)}
            onPause={() => setScreen('PAUSED')}
            onPanToTile={(tx, ty) => simRef.current?.panToTile(tx, ty)}
            onRecenterHero={() => simRef.current?.recenterOnHero()}
            onToggleZoneLabels={() => {
              setShowZoneLabels((prev) => {
                const next = !prev;
                simRef.current?.setShowZoneLabels(next);
                return next;
              });
            }}
          />

          <CraftingDrawer
            isOpen={activeDrawer === 'craft'}
            hud={hud}
            onClose={() => setActiveDrawer(null)}
            onCraft={handleCraft}
          />

          <BuildDrawer
            isOpen={activeDrawer === 'build'}
            hud={hud}
            pendingBuild={pendingBuild}
            onClose={() => setActiveDrawer(null)}
            onSelectBuilding={handleSelectBuilding}
            onTrainUnit={handleTrainUnit}
            onIssueOrder={handleIssueOrder}
          />

          <MapInspectorDrawer
            isOpen={inspectorOpen}
            world={simRef.current?.world || currentWorld}
            onClose={() => setInspectorOpen(false)}
            onFocusFeature={(feat) => {
              simRef.current?.panToTile(feat.x, feat.y);
              simRef.current?.setHighlightedFeature({
                x: feat.x,
                y: feat.y,
                w: feat.w,
                h: feat.h,
                name: feat.name,
              });
            }}
          />

          <SandboxToolbar
            visible={playMode === 'sandbox'}
            brush={sandboxBrush}
            weather={hud.weather}
            season={hud.season}
            timeOfDay={hud.timeOfDay}
            scaleRatio={currentWorld.scaleRatio}
            customAssets={customAssets}
            onAddCustomAsset={(item, canvas, characterRows) => {
              void addCustomAsset(item, canvas, characterRows);
              showToast(`Asset "${item.name}" ditambahkan! Klik peta untuk menempatkan.`);
            }}
            onDeleteCustomAsset={(id) => {
              void deleteCustomAsset(id);
              showToast('Asset kustom dihapus.');
            }}
            onUpdateBrush={handleUpdateBrush}
            onSetWeather={(w) => simRef.current?.setWeather(w, true)}
            onSetSeason={(s) => simRef.current?.setSeason(s, true)}
            onSetTimeOfDay={(h) => simRef.current?.setTimeOfDay(h, true)}
            onChangeScale={handleChangeScale}
            onOpenAssetLibrary={() => setAssetLibraryOpen(true)}
          />

          {/* Pause Modal */}
          {screen === 'PAUSED' && (
            <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/75 p-4">
              <div className="w-full max-w-sm rounded-xl bg-slate-900 border border-slate-700 p-6 space-y-4 shadow-2xl">
                <div>
                  <h2 className="text-lg font-display font-bold text-slate-100">Game Paused</h2>
                  <p className="text-xs text-slate-400">
                    {currentWorld.name} · 1:{currentWorld.scaleRatio} scale
                  </p>
                </div>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setScreen('PLAYING')}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Resume Game
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      saveWorldLocally(simRef.current?.world || currentWorld);
                      showToast('World saved locally.');
                      setScreen('PLAYING');
                    }}
                    className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-sm cursor-pointer"
                  >
                    Quick Save World
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (simRef.current) {
                        simRef.current.loadWorld(simRef.current.world, true);
                      }
                      setScreen('PLAYING');
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-sm cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Reset Hero &amp; Squads
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      multiplayerClient.disconnect();
                      setRoomCode(null);
                      setScreen('TITLE_MENU');
                    }}
                    className="w-full py-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 font-medium text-sm cursor-pointer"
                  >
                    Return to Title Screen
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Real-World Map Converter Modal */}
      <MapConverterModal
        isOpen={converterOpen}
        onClose={() => setConverterOpen(false)}
        onWorldReady={handleWorldReady}
      />

      {/* Full-Screen Expandable Asset & Character Action Catalog */}
      <AssetLibraryModal
        isOpen={assetLibraryOpen}
        onClose={() => setAssetLibraryOpen(false)}
        customAssets={customAssets}
        onAddCustomAsset={(item, canvas, characterRows) => {
          void addCustomAsset(item, canvas, characterRows);
          showToast(`Asset "${item.name}" ditambahkan!`);
        }}
        onDeleteCustomAsset={(id) => {
          void deleteCustomAsset(id);
          showToast('Asset kustom dihapus.');
        }}
        onSelectBrushAndClose={(patch, toastMsg) => {
          setPlayMode('sandbox');
          simRef.current?.setPlayMode('sandbox');
          handleUpdateBrush(patch);
          setAssetLibraryOpen(false);
          if (toastMsg) showToast(toastMsg);
        }}
        onTrainUnit={handleTrainUnit}
      />

      {/* Multiplayer & Cloud/Local Persistence Modal */}
      <MultiplayerSaveModal
        isOpen={multiplayerOpen}
        onClose={() => setMultiplayerOpen(false)}
        currentWorld={simRef.current?.world || currentWorld}
        user={authUser}
        roomCode={roomCode}
        remotePlayerNames={remoteNames}
        chatMessages={chatMessages}
        onHostRoom={async (name) => {
          await multiplayerClient.createRoom(simRef.current?.world || currentWorld, name);
        }}
        onJoinRoom={async (code, name) => {
          await multiplayerClient.joinRoom(code, name);
        }}
        onLeaveRoom={() => {
          multiplayerClient.disconnect();
          setRoomCode(null);
          setRemoteNames([]);
          if (simRef.current) {
            simRef.current.remotePlayers = [];
          }
        }}
        onSendChat={(text) => {
          multiplayerClient.send({ type: 'chat:send', text });
        }}
        onLoadWorld={handleWorldReady}
        onToast={showToast}
      />
    </div>
  );
}
