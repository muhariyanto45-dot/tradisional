import { audioSynth } from './AudioSynth';
import {
  AmbientFish,
  computeOrganicBrushSample,
  getBrushTileRadius,
  MicroFloraItem,
  MicroFloraKind,
  Particle,
  PixelRenderer,
  TILE_SIZE,
} from './PixelRenderer';
import {
  AmbientNpc,
  CraftingRecipe,
  EnemyUnit,
  HeroState,
  HudSnapshot,
  inferBuildingCategory,
  PlayMode,
  RemotePlayer,
  ResourceStockpile,
  RtsOrderType,
  RtsStructureBlueprint,
  RtsUnit,
  RtsUnitRole,
  SandboxBrush,
  SeasonType,
  TileType,
  WeatherCondition,
  WorldBuilding,
  WorldData,
  WorldProp,
} from '../types/game';
import { RTS_BUILDINGS } from '../data/recipes';
import { getCustomAssetById } from '../services/customAssetService';

const PARTICLE_POOL_SIZE = 320;

export interface SimulationCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onWorldEvent?: (evt:
    | { type: 'hero:move'; x: number; y: number; facing: HeroState['facing']; swingTimer: number }
    | { type: 'tile:paint'; tx: number; ty: number; tileType: number; elevation: number }
    | { type: 'structure:place'; building: WorldBuilding }
    | { type: 'prop:place'; prop: WorldProp }
    | { type: 'prop:remove'; propId: string }
    | { type: 'weather:set'; weather: WeatherCondition }
    | { type: 'season:set'; season: SeasonType }
    | { type: 'time:set'; timeOfDay: number }
  ) => void;
  onToast?: (msg: string) => void;
}

export class GameSimulation {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private renderer = new PixelRenderer();
  private callbacks: SimulationCallbacks;

  public world: WorldData;
  public hero: HeroState;
  public resources: ResourceStockpile;
  public units: RtsUnit[] = [];
  public enemies: EnemyUnit[] = [];
  public npcs: AmbientNpc[] = [];
  public remotePlayers: RemotePlayer[] = [];
  public craftedItems: string[] = [];

  public playMode: PlayMode = 'rpg';
  public showZoneLabels = true;
  public pendingBuild: RtsStructureBlueprint | null = null;
  public sandboxBrush: SandboxBrush = {
    category: 'terrain',
    tileType: TileType.DIRT,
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
  };

  private particles: Particle[] = [];
  private microFlora = new Map<number, MicroFloraItem[]>();
  private fish: AmbientFish[] = [];
  private unitIdleTimers = new Map<string, number>();
  private heldKeys = new Set<string>();
  private justPressed = new Set<string>();
  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;
  private hudTimer = 0;
  private stepAudioTimer = 0;
  private resourceTickTimer = 0;
  private syncMoveTimer = 0;
  private hitstopTimer = 0;
  private shakeTime = 0;
  private shakeIntensity = 0;
  private lightningFlash = 0;
  private lightningCooldown = 9;

  public cameraX = 0;
  public cameraY = 0;
  public zoom = 1.95;
  private manualCameraLock = false;
  private highlightedFeature: { x: number; y: number; w?: number; h?: number; name: string } | null = null;
  private highlightTimer = 0;

  private isPointerDown = false;
  private isPanning = false;
  private panStartX = 0;
  private panStartY = 0;
  private dragStartWorld: { x: number; y: number } | null = null;
  private dragCurrentWorld: { x: number; y: number } | null = null;
  private hoverTile: { tx: number; ty: number } | null = null;
  private hoverWorld: { x: number; y: number } | null = null;
  private lastBrushWorld: { x: number; y: number } | null = null;
  private strokePainted = new Set<number>();
  private strokeArcDist = 0;

  constructor(canvas: HTMLCanvasElement, initialWorld: WorldData, callbacks: SimulationCallbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.callbacks = callbacks;
    this.world = initialWorld;

    this.resources = {
      wood: 60,
      stone: 45,
      iron: 20,
      crystal: 8,
      concrete: 25,
      food: 20,
      energy: 15,
    };

    this.hero = this.createHero(initialWorld);
    this.cameraX = this.hero.x;
    this.cameraY = this.hero.y;

    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        size: 2,
        color: '#FFF',
        kind: 'spark',
      });
    }

    this.seedInitialUnitsAndEnemies();
    this.seedAmbientNpcs();
    this.seedWorldMicroFlora();
    this.seedAmbientFish();
    this.bindEvents();
    this.emitHud();
  }

  private createHero(world: WorldData): HeroState {
    return {
      id: 'local_hero',
      name: 'Commander',
      x: (world.spawnX + 0.5) * TILE_SIZE,
      y: (world.spawnY + 0.5) * TILE_SIZE,
      vx: 0,
      vy: 0,
      facing: 'down',
      hp: 120,
      maxHp: 120,
      stamina: 100,
      maxStamina: 100,
      level: 1,
      xp: 0,
      xpNext: 100,
      attackCooldown: 0,
      swingTimer: 0,
      hitFlash: 0,
      equipment: {
        weapon: 'Surveyor Dagger',
        tool: 'Standard Pickaxe',
        armor: 'Traveler Tunic',
        weatherGear: 'None',
      },
      color: '#D97706',
    };
  }

  private seedInitialUnitsAndEnemies(): void {
    this.units = [
      {
        id: 'unit_starter_worker',
        role: 'worker',
        x: this.hero.x - 36,
        y: this.hero.y + 18,
        targetX: this.hero.x - 36,
        targetY: this.hero.y + 18,
        hp: 70,
        maxHp: 70,
        order: 'idle',
        selected: false,
        cooldown: 0,
        hitFlash: 0,
        carryAmount: 0,
        ownerId: 'local',
      },
      {
        id: 'unit_starter_scout',
        role: 'scout',
        x: this.hero.x + 36,
        y: this.hero.y + 20,
        targetX: this.hero.x + 36,
        targetY: this.hero.y + 20,
        hp: 85,
        maxHp: 85,
        order: 'idle',
        selected: false,
        cooldown: 0,
        hitFlash: 0,
        carryAmount: 0,
        ownerId: 'local',
      },
    ];

    this.enemies = [];
    const count = 8;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const dist = (16 + (i % 3) * 8) * TILE_SIZE;
      const ex = Math.max(TILE_SIZE * 4, Math.min((this.world.width - 4) * TILE_SIZE, this.hero.x + Math.cos(angle) * dist));
      const ey = Math.max(TILE_SIZE * 4, Math.min((this.world.height - 4) * TILE_SIZE, this.hero.y + Math.sin(angle) * dist));
      const tx = Math.floor(ex / TILE_SIZE);
      const ty = Math.floor(ey / TILE_SIZE);
      const t = this.world.tiles[ty * this.world.width + tx];
      if (t === TileType.WATER_DEEP || t === TileType.WATER_SHALLOW) continue;

      this.enemies.push({
        id: `enemy_${i}`,
        kind: i % 3 === 0 ? 'automaton' : i % 2 === 0 ? 'raider' : 'slime',
        x: ex,
        y: ey,
        hp: 65,
        maxHp: 65,
        windupTimer: 0,
        attackCooldown: 1.2,
        hitFlash: 0,
        patrolOriginX: ex,
        patrolOriginY: ey,
      });
    }
  }

  private coordRand(x: number, y: number, salt = 0): number {
    let n = ((x + salt * 13) * 374761393) ^ ((y - salt * 7) * 668265263);
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  private isWaterTile(t: number): boolean {
    return t === TileType.WATER_SHALLOW || t === TileType.WATER_DEEP;
  }

  private seedWorldMicroFlora(): void {
    this.microFlora.clear();
    for (let ty = 0; ty < this.world.height; ty++) {
      for (let tx = 0; tx < this.world.width; tx++) {
        this.refreshMicroFloraTile(tx, ty);
      }
    }
  }

  private refreshMicroFloraAround(tx: number, ty: number): void {
    this.refreshMicroFloraTile(tx, ty);
    this.refreshMicroFloraTile(tx, ty - 1);
    this.refreshMicroFloraTile(tx, ty + 1);
    this.refreshMicroFloraTile(tx - 1, ty);
    this.refreshMicroFloraTile(tx + 1, ty);
  }

  private refreshMicroFloraTile(tx: number, ty: number): void {
    if (tx < 0 || ty < 0 || tx >= this.world.width || ty >= this.world.height) return;
    const idx = ty * this.world.width + tx;
    const tile = this.world.tiles[idx];

    const blockedByBuilding = this.world.buildings.some(
      (b) => tx >= b.x && tx < b.x + b.w && ty >= b.y && ty < b.y + b.h
    );
    if (blockedByBuilding) {
      this.microFlora.delete(idx);
      return;
    }

    const r = this.coordRand(tx, ty, 1);
    const items: MicroFloraItem[] = [];

    if (tile === TileType.GRASS || tile === TileType.PARK_GRASS || tile === TileType.FOREST_FLOOR) {
      const densityChance = tile === TileType.PARK_GRASS ? 0.72 : tile === TileType.FOREST_FLOOR ? 0.62 : 0.56;
      if (r < densityChance) {
        const count = tile === TileType.PARK_GRASS ? (r < 0.25 ? 3 : 2) : r < 0.22 ? 3 : 1 + Math.floor(r * 2);
        for (let i = 0; i < count; i++) {
          const rx = this.coordRand(tx, ty, 10 + i * 3);
          const ry = this.coordRand(tx, ty, 11 + i * 3);
          const rk = this.coordRand(tx, ty, 12 + i * 3);
          let kind: MicroFloraKind = 'tuft';
          if (tile === TileType.PARK_GRASS) {
            kind = rk < 0.36 ? 'wildflower' : rk < 0.66 ? 'clover' : rk < 0.88 ? 'tuft' : 'weed';
          } else if (tile === TileType.FOREST_FLOOR) {
            kind = rk < 0.35 ? 'weed' : rk < 0.65 ? 'clover' : rk < 0.88 ? 'tuft' : 'pebble';
          } else {
            kind = rk < 0.48 ? 'tuft' : rk < 0.72 ? 'clover' : rk < 0.88 ? 'weed' : 'wildflower';
          }
          items.push({
            offsetX: 3 + Math.floor(rx * 25),
            offsetY: 5 + Math.floor(ry * 23),
            kind,
            variant: i,
            phase: rx * Math.PI * 2,
            colorIdx: Math.floor(rk * 12) % 3,
          });
        }
      }
    } else if (tile === TileType.DIRT) {
      // Strictly edge-hugging tufts, weeds & tiny pebbles where Dirt Path borders grass/sand
      const isEdge = (nx: number, ny: number) => {
        if (nx < 0 || ny < 0 || nx >= this.world.width || ny >= this.world.height) return false;
        const nt = this.world.tiles[ny * this.world.width + nx];
        return nt === TileType.GRASS || nt === TileType.PARK_GRASS || nt === TileType.FOREST_FLOOR || nt === TileType.SAND;
      };
      const nEdge = isEdge(tx, ty - 1);
      const sEdge = isEdge(tx, ty + 1);
      const wEdge = isEdge(tx - 1, ty);
      const eEdge = isEdge(tx + 1, ty);
      if ((nEdge || sEdge || wEdge || eEdge) && r < 0.44) {
        const edgeChoice = this.coordRand(tx, ty, 31);
        let ox = 4 + Math.floor(this.coordRand(tx, ty, 32) * 24);
        let oy = 6 + Math.floor(this.coordRand(tx, ty, 33) * 22);
        if (nEdge && edgeChoice < 0.5) oy = 3 + Math.floor(edgeChoice * 8);
        else if (sEdge && edgeChoice < 0.5) oy = 25 + Math.floor(edgeChoice * 8);
        else if (wEdge) ox = 2 + Math.floor(edgeChoice * 4);
        else if (eEdge) ox = 26 + Math.floor(edgeChoice * 4);
        items.push({
          offsetX: ox,
          offsetY: oy,
          kind: edgeChoice > 0.75 ? 'pebble' : edgeChoice > 0.42 ? 'weed' : 'tuft',
          variant: 0,
          phase: edgeChoice * Math.PI * 2,
          colorIdx: Math.floor(r * 10) % 3,
        });
      }
    } else if (tile === TileType.FARMLAND) {
      if (r < 0.25) {
        items.push({
          offsetX: 5 + Math.floor(this.coordRand(tx, ty, 51) * 20),
          offsetY: 8 + Math.floor(this.coordRand(tx, ty, 52) * 16),
          kind: r < 0.12 ? 'pebble' : 'clover',
          variant: 0,
          phase: r * Math.PI * 2,
          colorIdx: 1,
        });
      }
    } else if (tile === TileType.RICE_PADDY) {
      if (r < 0.34) {
        items.push({
          offsetX: 4 + Math.floor(this.coordRand(tx, ty, 61) * 24),
          offsetY: 6 + Math.floor(this.coordRand(tx, ty, 62) * 20),
          kind: 'tuft',
          variant: 1,
          phase: r * Math.PI * 2,
          colorIdx: 0,
        });
      }
    } else if (tile === TileType.SAND) {
      if (r < 0.28) {
        const rx = this.coordRand(tx, ty, 41);
        const ry = this.coordRand(tx, ty, 42);
        items.push({
          offsetX: 4 + Math.floor(rx * 24),
          offsetY: 6 + Math.floor(ry * 21),
          kind: rx > 0.55 ? 'pebble' : 'tuft',
          variant: Math.floor(ry * 4),
          phase: rx * Math.PI * 2,
          colorIdx: Math.floor(rx * 6) % 3,
        });
      }
    }

    if (items.length > 0) {
      this.microFlora.set(idx, items);
    } else {
      this.microFlora.delete(idx);
    }
  }

  private getWaterTileList(): Array<{ tx: number; ty: number }> {
    const spots: Array<{ tx: number; ty: number }> = [];
    for (let ty = 1; ty < this.world.height - 1; ty++) {
      for (let tx = 1; tx < this.world.width - 1; tx++) {
        const idx = ty * this.world.width + tx;
        if (this.isWaterTile(this.world.tiles[idx])) {
          spots.push({ tx, ty });
        }
      }
    }
    return spots;
  }

  private seedAmbientFish(): void {
    this.fish = [];
    const waterSpots = this.getWaterTileList();
    if (waterSpots.length === 0) return;

    const targetCount = Math.min(24, Math.max(4, Math.floor(waterSpots.length / 18)));
    for (let i = 0; i < targetCount; i++) {
      const pick = waterSpots[Math.floor(((i + 0.5) / targetCount) * waterSpots.length) % waterSpots.length];
      const heading = Math.random() * Math.PI * 2;
      const speed = 11 + Math.random() * 11;
      this.fish.push({
        id: i,
        x: (pick.tx + 0.5) * TILE_SIZE,
        y: (pick.ty + 0.5) * TILE_SIZE,
        vx: Math.cos(heading) * speed,
        vy: Math.sin(heading) * speed,
        heading,
        speed,
        targetTimer: 1.2 + Math.random() * 2.5,
        size: i % 3 === 0 ? 2 : 1,
        tint: i % 3,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private updateFish(dt: number): void {
    if (this.fish.length === 0) return;
    const season = this.world.season || 'spring';
    const seasonMult = season === 'winter' ? 0.35 : season === 'summer' ? 0.95 : season === 'autumn' ? 0.85 : 1.0;

    for (const f of this.fish) {
      const curTile = this.getTileAtWorld(f.x, f.y);
      if (!this.isWaterTile(curTile)) {
        const spots = this.getWaterTileList();
        if (spots.length > 0) {
          const spot = spots[Math.floor(Math.random() * spots.length)];
          f.x = (spot.tx + 0.5) * TILE_SIZE;
          f.y = (spot.ty + 0.5) * TILE_SIZE;
        }
        continue;
      }

      f.targetTimer -= dt;
      if (f.targetTimer <= 0) {
        f.targetTimer = 1.4 + Math.random() * 2.8;
        f.heading += (Math.random() - 0.5) * 1.4;
      }

      const lookDist = 18;
      const nextX = f.x + Math.cos(f.heading) * lookDist;
      const nextY = f.y + Math.sin(f.heading) * lookDist;
      if (!this.isWaterTile(this.getTileAtWorld(nextX, nextY))) {
        // Steer smoothly back toward open water
        let foundAngle = f.heading + Math.PI;
        for (let k = 1; k <= 6; k++) {
          const testA = f.heading + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * 0.75;
          const txW = f.x + Math.cos(testA) * lookDist;
          const tyW = f.y + Math.sin(testA) * lookDist;
          if (this.isWaterTile(this.getTileAtWorld(txW, tyW))) {
            foundAngle = testA;
            break;
          }
        }
        f.heading = foundAngle;
      }

      const effSpeed = f.speed * seasonMult;
      f.vx = Math.cos(f.heading) * effSpeed;
      f.vy = Math.sin(f.heading) * effSpeed;
      const candX = f.x + f.vx * dt;
      const candY = f.y + f.vy * dt;
      if (this.isWaterTile(this.getTileAtWorld(candX, candY))) {
        f.x = candX;
        f.y = candY;
      } else {
        f.heading += Math.PI * 0.85;
      }
    }
  }

  public loadWorld(newWorld: WorldData, resetEntities = true): void {
    this.world = newWorld;
    this.renderer.invalidateAll();
    this.manualCameraLock = false;
    this.highlightedFeature = null;
    this.highlightTimer = 0;
    this.zoom = newWorld.scaleRatio <= 4 ? 1.95 : newWorld.scaleRatio <= 12 ? 1.65 : 1.35;
    if (resetEntities) {
      this.hero = this.createHero(newWorld);
      this.cameraX = this.hero.x;
      this.cameraY = this.hero.y;
      this.seedInitialUnitsAndEnemies();
    }
    this.seedAmbientNpcs();
    this.seedWorldMicroFlora();
    this.seedAmbientFish();
    this.emitHud();
  }

  public panToTile(tx: number, ty: number): void {
    const cx = Math.max(0, Math.min(this.world.width - 1, tx)) * TILE_SIZE + TILE_SIZE * 0.5;
    const cy = Math.max(0, Math.min(this.world.height - 1, ty)) * TILE_SIZE + TILE_SIZE * 0.5;
    this.cameraX = cx;
    this.cameraY = cy;
    this.manualCameraLock = true;
  }

  public recenterOnHero(): void {
    this.manualCameraLock = false;
  }

  public setShowZoneLabels(show: boolean): void {
    this.showZoneLabels = show;
  }

  public setHighlightedFeature(
    feature: { x: number; y: number; w?: number; h?: number; name: string } | null
  ): void {
    this.highlightedFeature = feature;
    this.highlightTimer = feature ? 4.5 : 0;
  }

  public getViewportTileBounds(): { minX: number; minY: number; w: number; h: number } {
    const dpr = window.devicePixelRatio || 1;
    const viewW = (this.canvas.width / dpr) / this.zoom;
    const viewH = (this.canvas.height / dpr) / this.zoom;
    return {
      minX: (this.cameraX - viewW / 2) / TILE_SIZE,
      minY: (this.cameraY - viewH / 2) / TILE_SIZE,
      w: viewW / TILE_SIZE,
      h: viewH / TILE_SIZE,
    };
  }

  public setPlayMode(mode: PlayMode): void {
    this.playMode = mode;
    if (mode !== 'rts') {
      this.pendingBuild = null;
    }
    this.emitHud();
  }

  public setPendingBuild(bp: RtsStructureBlueprint | null): void {
    this.pendingBuild = bp;
    if (bp) {
      this.playMode = 'rts';
    }
    this.emitHud();
  }

  public setSandboxBrush(brush: Partial<SandboxBrush>): void {
    this.sandboxBrush = { ...this.sandboxBrush, ...brush };
  }

  public setWeather(weather: WeatherCondition, broadcast = true): void {
    this.world.weather = weather;
    audioSynth.updateWeatherAmbience(weather === 'rain' || weather === 'storm');
    if (broadcast) {
      this.callbacks.onWorldEvent?.({ type: 'weather:set', weather });
    }
    this.emitHud();
  }

  public setSeason(season: SeasonType, broadcast = true): void {
    this.world.season = season;
    this.renderer.invalidateAll();
    if (broadcast) {
      this.callbacks.onWorldEvent?.({ type: 'season:set', season });
    }
    this.emitHud();
  }

  public setTimeOfDay(hour: number, broadcast = true): void {
    this.world.timeOfDay = ((hour % 24) + 24) % 24;
    if (broadcast) {
      this.callbacks.onWorldEvent?.({ type: 'time:set', timeOfDay: this.world.timeOfDay });
    }
    this.emitHud();
  }

  public applyRemoteTilePaint(tx: number, ty: number, tileType: number, elevation: number): void {
    if (tx < 0 || ty < 0 || tx >= this.world.width || ty >= this.world.height) return;
    const idx = ty * this.world.width + tx;
    this.world.tiles[idx] = tileType;
    this.world.elevation[idx] = elevation;
    this.renderer.invalidateTile(tx, ty);
    this.refreshMicroFloraAround(tx, ty);
    if (this.isWaterTile(tileType) && this.fish.length === 0) {
      this.seedAmbientFish();
    }
  }

  public applyRemoteBuilding(building: WorldBuilding): void {
    if (!this.world.buildings.some((b) => b.id === building.id)) {
      this.world.buildings.push(building);
      this.emitHud();
    }
  }

  public applyRemoteProp(prop: WorldProp): void {
    if (!this.world.props.some((p) => p.id === prop.id)) {
      this.world.props.push(prop);
    }
  }

  public removeRemoteProp(propId: string): void {
    this.world.props = this.world.props.filter((p) => p.id !== propId);
  }

  public upsertRemotePlayer(player: RemotePlayer): void {
    const idx = this.remotePlayers.findIndex((p) => p.id === player.id);
    if (idx >= 0) {
      this.remotePlayers[idx] = { ...this.remotePlayers[idx], ...player, lastSeen: Date.now() };
    } else {
      this.remotePlayers.push({ ...player, lastSeen: Date.now() });
    }
  }

  public removeRemotePlayer(id: string): void {
    this.remotePlayers = this.remotePlayers.filter((p) => p.id !== id);
  }

  public setHeroName(name: string): void {
    this.hero.name = name.slice(0, 24) || 'Commander';
  }

  public craftRecipe(recipe: CraftingRecipe): boolean {
    if (!this.canAfford(recipe.cost)) {
      this.callbacks.onToast?.('Not enough resources to craft.');
      return false;
    }
    this.spendResources(recipe.cost);
    audioSynth.playCraft();

    if (recipe.equipSlot) {
      this.hero.equipment[recipe.equipSlot] = recipe.name;
      if (recipe.equipSlot === 'armor' || recipe.equipSlot === 'weatherGear') {
        this.hero.maxHp += recipe.powerBonus || 20;
        this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + (recipe.powerBonus || 20));
      }
      if (!this.craftedItems.includes(recipe.id)) {
        this.craftedItems.push(recipe.id);
      }
      this.callbacks.onToast?.(`Equipped ${recipe.name}`);
    } else if (recipe.healAmount || recipe.staminaAmount) {
      this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + (recipe.healAmount || 0));
      this.hero.stamina = Math.min(this.hero.maxStamina, this.hero.stamina + (recipe.staminaAmount || 0));
      if (recipe.id === 'crystal_tonic') {
        this.resources.energy += 10;
      }
      this.callbacks.onToast?.(`Used ${recipe.name}`);
    } else if (recipe.propType) {
      const tx = Math.max(1, Math.min(this.world.width - 2, Math.floor(this.hero.x / TILE_SIZE) + 1));
      const ty = Math.max(1, Math.min(this.world.height - 2, Math.floor(this.hero.y / TILE_SIZE)));
      const prop: WorldProp = {
        id: `prop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        x: tx,
        y: ty,
        type: recipe.propType,
        hp: 80,
        maxHp: 80,
      };
      this.world.props.push(prop);
      this.callbacks.onWorldEvent?.({ type: 'prop:place', prop });
      this.callbacks.onToast?.(`Placed ${recipe.name}`);
    }

    this.spawnBurst(this.hero.x, this.hero.y, '#F59E0B', 14);
    this.emitHud();
    return true;
  }

  public trainUnit(role: RtsUnitRole): boolean {
    const costs: Record<RtsUnitRole, Partial<ResourceStockpile>> = {
      worker: { wood: 10, food: 8 },
      scout: { wood: 12, iron: 6, food: 8 },
      knight: { iron: 16, stone: 8, food: 12 },
      archer: { wood: 18, iron: 8, food: 10 },
    };
    const cost = costs[role];
    if (!this.canAfford(cost)) {
      this.callbacks.onToast?.(`Insufficient resources to train ${role}.`);
      return false;
    }
    this.spendResources(cost);
    const spawnSource =
      this.world.buildings.find((b) => b.style === 'barracks' || b.style === 'outpost') || null;
    const sx = spawnSource ? (spawnSource.x + spawnSource.w / 2) * TILE_SIZE : this.hero.x + 28;
    const sy = spawnSource ? (spawnSource.y + spawnSource.h + 1) * TILE_SIZE : this.hero.y + 28;
    const maxHp = role === 'knight' ? 140 : role === 'worker' ? 75 : 95;

    this.units.push({
      id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role,
      x: sx,
      y: sy,
      targetX: sx + (Math.random() - 0.5) * 40,
      targetY: sy + 18,
      hp: maxHp,
      maxHp,
      order: 'move',
      selected: true,
      cooldown: 0,
      hitFlash: 0,
      carryAmount: 0,
      ownerId: 'local',
    });
    audioSynth.playOrder();
    this.spawnBurst(sx, sy, '#10B981', 10);
    this.emitHud();
    return true;
  }

  public issueOrderToSelected(order: RtsOrderType): void {
    let count = 0;
    for (const u of this.units) {
      if (u.selected) {
        u.order = order;
        if (order === 'guard') {
          u.targetX = this.hero.x + (Math.random() - 0.5) * 48;
          u.targetY = this.hero.y + (Math.random() - 0.5) * 48;
        }
        count++;
      }
    }
    if (count > 0) {
      audioSynth.playOrder();
      this.emitHud();
    }
  }

  private canAfford(cost: Partial<ResourceStockpile>): boolean {
    return Object.entries(cost).every(([k, v]) => {
      const key = k as keyof ResourceStockpile;
      return (this.resources[key] ?? 0) >= (v ?? 0);
    });
  }

  private spendResources(cost: Partial<ResourceStockpile>): void {
    Object.entries(cost).forEach(([k, v]) => {
      const key = k as keyof ResourceStockpile;
      this.resources[key] = Math.max(0, (this.resources[key] ?? 0) - (v ?? 0));
    });
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      const dt = Math.min(rawDt, 0.05);
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    audioSynth.updateWeatherAmbience(false);
    this.unbindEvents();
  }

  private update(dt: number): void {
    this.elapsed += dt;
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 2.8);
    }
    if (this.highlightTimer > 0) {
      this.highlightTimer = Math.max(0, this.highlightTimer - dt);
      if (this.highlightTimer === 0) {
        this.highlightedFeature = null;
      }
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return;
    }

    // Smooth day/night advance
    this.world.timeOfDay = (this.world.timeOfDay + dt * 0.06) % 24;

    // Storm lightning ambience
    if (this.world.weather === 'storm') {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningCooldown = 7 + Math.random() * 9;
        this.lightningFlash = 1;
        audioSynth.playThunder();
      }
    }

    // 1. Hero movement & actions
    this.updateHero(dt);

    // 2. RTS Units, Autonomous Villagers/Traffic & Building trickle
    this.updateUnits(dt);
    this.updateNpcs(dt);
    this.updateBuildings(dt);

    // 3. Enemies
    this.updateEnemies(dt);

    // 4. Living Water Fish & Weather/Seasonal pooled particles
    this.updateFish(dt);
    this.updateParticles(dt);

    // 5. Camera smooth follow (RPG/RTS) unless user manually panned via Minimap or Middle Mouse
    const lerp = 1 - Math.exp(-8 * dt);
    if (!this.isPanning && !this.manualCameraLock) {
      this.cameraX += (this.hero.x - this.cameraX) * lerp;
      this.cameraY += (this.hero.y - this.cameraY) * lerp;
    }

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }

    // 6. Sync remote move & HUD snapshot
    this.syncMoveTimer += dt;
    if (this.syncMoveTimer >= 0.09) {
      this.syncMoveTimer = 0;
      this.callbacks.onWorldEvent?.({
        type: 'hero:move',
        x: this.hero.x,
        y: this.hero.y,
        facing: this.hero.facing,
        swingTimer: this.hero.swingTimer,
      });
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 0.14) {
      this.hudTimer = 0;
      this.emitHud();
    }

    this.justPressed.clear();
  }

  private updateHero(dt: number): void {
    const h = this.hero;
    if (h.attackCooldown > 0) h.attackCooldown = Math.max(0, h.attackCooldown - dt);
    if (h.swingTimer > 0) h.swingTimer = Math.max(0, h.swingTimer - dt);
    if (h.hitFlash > 0) h.hitFlash = Math.max(0, h.hitFlash - dt);

    let mx = 0;
    let my = 0;
    if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) my -= 1;
    if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) my += 1;
    if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) mx -= 1;
    if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) mx += 1;

    const sprinting = (this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight')) && h.stamina > 8;
    const hasCloak = h.equipment.weatherGear.includes('Storm-Weave');
    const weatherPenalty =
      !hasCloak && (this.world.weather === 'rain' || this.world.weather === 'storm' || this.world.weather === 'snow')
        ? 0.85
        : 1;

    const currentTile = this.getTileAtWorld(h.x, h.y);
    const roadBoost =
      currentTile === TileType.ROAD_ASPHALT || currentTile === TileType.ROAD_COBBLE
        ? 1.18
        : currentTile === TileType.DIRT
        ? 1.08
        : 1;
    const baseSpeed = 148 * weatherPenalty * roadBoost * (sprinting ? 1.45 : 1);

    if (mx !== 0 || my !== 0) {
      this.manualCameraLock = false;
      const len = Math.hypot(mx, my);
      const nx = mx / len;
      const ny = my / len;
      h.vx = nx * baseSpeed;
      h.vy = ny * baseSpeed;
      if (Math.abs(nx) > Math.abs(ny)) {
        h.facing = nx > 0 ? 'right' : 'left';
      } else {
        h.facing = ny > 0 ? 'down' : 'up';
      }

      const nextX = h.x + nx * baseSpeed * dt;
      const nextY = h.y + ny * baseSpeed * dt;
      if (this.isWalkable(nextX, h.y)) h.x = nextX;
      if (this.isWalkable(h.x, nextY)) h.y = nextY;

      if (sprinting) {
        h.stamina = Math.max(0, h.stamina - dt * 24);
      }
      this.stepAudioTimer += dt;
      if (this.stepAudioTimer >= (sprinting ? 0.2 : 0.3)) {
        this.stepAudioTimer = 0;
        audioSynth.playStep(roadBoost > 1);
      }
    } else {
      h.vx = 0;
      h.vy = 0;
      h.stamina = Math.min(h.maxStamina, h.stamina + dt * 16);
    }

    // Campfire warm passive heal
    const nearFire = this.world.props.some(
      (p) => p.type === 'campfire' && Math.hypot((p.x + 0.5) * TILE_SIZE - h.x, (p.y + 0.5) * TILE_SIZE - h.y) < 92
    );
    if (nearFire && h.hp < h.maxHp) {
      h.hp = Math.min(h.maxHp, h.hp + dt * 4);
    }

    // Spacebar action (Attack / Harvest)
    if (this.justPressed.has('Space')) {
      this.performHeroStrike();
    }
  }

  public performHeroStrike(): void {
    const h = this.hero;
    if (h.attackCooldown > 0) return;
    h.attackCooldown = 0.28;
    h.swingTimer = 0.2;

    const range = 52;
    const dirVec =
      h.facing === 'right'
        ? { x: 1, y: 0 }
        : h.facing === 'left'
        ? { x: -1, y: 0 }
        : h.facing === 'up'
        ? { x: 0, y: -1 }
        : { x: 0, y: 1 };
    const hitX = h.x + dirVec.x * 24;
    const hitY = h.y + dirVec.y * 24;

    // 1. Check enemies first
    const weaponDmg = h.equipment.weapon.includes('Chrono-Crystal')
      ? 52
      : h.equipment.weapon.includes('Amber-Edge')
      ? 35
      : 18;
    let struckEnemy = false;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (Math.hypot(e.x - hitX, e.y - hitY) <= range) {
        e.hp -= weaponDmg;
        e.hitFlash = 0.12;
        e.x += dirVec.x * 12;
        e.y += dirVec.y * 12;
        struckEnemy = true;
        this.spawnBurst(e.x, e.y, '#EF4444', 10);
        if (e.hp <= 0) {
          this.enemies.splice(i, 1);
          this.resources.iron += 2;
          this.resources.food += 2;
          this.gainXp(35);
          this.triggerHitstop(0.055, 4);
        } else {
          this.triggerHitstop(0.035, 2.5);
        }
      }
    }
    if (struckEnemy) {
      audioSynth.playHit(true);
      this.emitHud();
      return;
    }

    // 2. Harvest nearby props (Trees, Ore, Stone, Crystals, Bushes)
    const toolPower = h.equipment.tool.includes('Forged Iron') ? 32 : 16;
    for (let i = this.world.props.length - 1; i >= 0; i--) {
      const p = this.world.props[i];
      if (
        p.type === 'campfire' ||
        p.type === 'fountain' ||
        p.type === 'stepping_stone' ||
        p.type === 'wildflower' ||
        p.type === 'market_stall' ||
        p.type === 'vendor_counter'
      ) {
        continue;
      }
      const px = (p.x + 0.5) * TILE_SIZE;
      const py = (p.y + 0.5) * TILE_SIZE;
      if (Math.hypot(px - hitX, py - hitY) <= range) {
        p.hp -= toolPower;
        const isWood =
          p.type.startsWith('tree') ||
          p.type === 'thorn_tree' ||
          p.type === 'bush' ||
          p.type === 'crate' ||
          p.type === 'barrel' ||
          p.type === 'fence' ||
          p.type === 'bench';
        audioSynth.playHarvest(isWood);
        this.spawnBurst(px, py, isWood ? '#A16207' : '#94A3B8', 8);
        this.triggerHitstop(0.025, 1.5);

        if (p.hp <= 0) {
          const yld = p.resourceYield || { wood: 3 };
          Object.entries(yld).forEach(([k, v]) => {
            const key = k as keyof ResourceStockpile;
            this.resources[key] += (v || 0) * (h.equipment.tool.includes('Forged Iron') ? 2 : 1);
          });
          this.gainXp(14);
          this.world.props.splice(i, 1);
          this.callbacks.onWorldEvent?.({ type: 'prop:remove', propId: p.id });
        }
        this.emitHud();
        return;
      }
    }

    audioSynth.playStep(false);
  }

  private gainXp(amount: number): void {
    this.hero.xp += amount;
    while (this.hero.xp >= this.hero.xpNext) {
      this.hero.xp -= this.hero.xpNext;
      this.hero.level += 1;
      this.hero.xpNext = Math.round(this.hero.xpNext * 1.45);
      this.hero.maxHp += 15;
      this.hero.hp = this.hero.maxHp;
      audioSynth.playCraft();
      this.spawnBurst(this.hero.x, this.hero.y, '#FDE047', 18);
      this.callbacks.onToast?.(`Level ${this.hero.level} reached!`);
    }
  }

  private updateUnits(dt: number): void {
    for (const u of this.units) {
      if (u.cooldown > 0) u.cooldown = Math.max(0, u.cooldown - dt);
      if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - dt);

      // Workers auto-seek nearest resource when ordered 'harvest'
      if (u.role === 'worker' && u.order === 'harvest') {
        const nearest = this.findNearestHarvestProp(u.x, u.y);
        if (nearest) {
          const px = (nearest.x + 0.5) * TILE_SIZE;
          const py = (nearest.y + 0.5) * TILE_SIZE;
          u.targetX = px;
          u.targetY = py;
          if (Math.hypot(px - u.x, py - u.y) < 24 && u.cooldown <= 0) {
            u.cooldown = 1.1;
            nearest.hp -= 15;
            this.spawnBurst(px, py, '#38BDF8', 4);
            if (nearest.hp <= 0) {
              const yld = nearest.resourceYield || { wood: 3 };
              Object.entries(yld).forEach(([k, v]) => {
                const key = k as keyof ResourceStockpile;
                this.resources[key] += v || 0;
              });
              this.world.props = this.world.props.filter((p) => p.id !== nearest.id);
              this.callbacks.onWorldEvent?.({ type: 'prop:remove', propId: nearest.id });
            }
          }
        }
      }

      // Combat units engage enemies in range
      if (u.role !== 'worker') {
        const enemy = this.enemies.find((e) => Math.hypot(e.x - u.x, e.y - u.y) < (u.role === 'archer' ? 140 : 88));
        if (enemy) {
          if (u.order === 'attack' || u.order === 'guard' || u.order === 'idle') {
            if (Math.hypot(enemy.x - u.x, enemy.y - u.y) > (u.role === 'archer' ? 95 : 22)) {
              u.targetX = enemy.x;
              u.targetY = enemy.y;
            } else if (u.cooldown <= 0) {
              u.cooldown = 0.85;
              enemy.hp -= u.role === 'knight' ? 22 : 14;
              enemy.hitFlash = 0.12;
              this.spawnBurst(enemy.x, enemy.y, '#F59E0B', 6);
              if (enemy.hp <= 0) {
                this.enemies = this.enemies.filter((x) => x.id !== enemy.id);
                this.resources.iron += 2;
                this.gainXp(20);
              }
            }
          }
        }
      }

      const dx = u.targetX - u.x;
      const dy = u.targetY - u.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 4) {
        const speed = u.role === 'scout' ? 115 : 85;
        u.x += (dx / dist) * speed * dt;
        u.y += (dy / dist) * speed * dt;
      } else {
        if (u.order === 'move') {
          u.order = 'idle';
        }
        // Autonomous cozy village roaming/tending when unit is idle so characters never look frozen
        if (u.order === 'idle') {
          const nextTimer = (this.unitIdleTimers.get(u.id) ?? 1.2) - dt;
          if (nextTimer <= 0) {
            this.unitIdleTimers.set(u.id, 3.2 + Math.random() * 3.6);
            if (u.role === 'worker') {
              const nearest = this.findNearestHarvestProp(u.x, u.y);
              if (nearest && Math.random() < 0.65) {
                u.targetX = (nearest.x + 0.5) * TILE_SIZE + (Math.random() - 0.5) * 18;
                u.targetY = (nearest.y + 0.5) * TILE_SIZE + (Math.random() - 0.5) * 18;
              } else {
                const ang = Math.random() * Math.PI * 2;
                const candX = u.x + Math.cos(ang) * 90;
                const candY = u.y + Math.sin(ang) * 90;
                if (this.isWalkable(candX, candY)) {
                  u.targetX = candX;
                  u.targetY = candY;
                }
              }
            } else {
              const ang = Math.random() * Math.PI * 2;
              const candX = this.hero.x + Math.cos(ang) * (70 + Math.random() * 80);
              const candY = this.hero.y + Math.sin(ang) * (70 + Math.random() * 80);
              if (this.isWalkable(candX, candY)) {
                u.targetX = candX;
                u.targetY = candY;
              }
            }
          } else {
            this.unitIdleTimers.set(u.id, nextTimer);
          }
        }
      }
    }
  }

  private seedAmbientNpcs(): void {
    this.npcs = [];
    const w = this.world.width;
    const h = this.world.height;

    const farmTiles: Array<{ tx: number; ty: number }> = [];
    const roadTiles: Array<{ tx: number; ty: number }> = [];
    for (let ty = 2; ty < h - 2; ty++) {
      for (let tx = 2; tx < w - 2; tx++) {
        const t = this.world.tiles[ty * w + tx];
        if (t === TileType.FARMLAND || t === TileType.RICE_PADDY) {
          farmTiles.push({ tx, ty });
        } else if (t === TileType.ROAD_ASPHALT || t === TileType.ROAD_COBBLE || t === TileType.DIRT) {
          roadTiles.push({ tx, ty });
        }
      }
    }

    const housing = this.world.buildings.filter((b) => inferBuildingCategory(b) === 'housing');
    const markets = this.world.buildings.filter((b) => inferBuildingCategory(b) === 'market');
    const worships = this.world.buildings.filter((b) => inferBuildingCategory(b) === 'worship');
    const publics = this.world.buildings.filter((b) => inferBuildingCategory(b) === 'public');

    const pickRandom = <T,>(arr: T[]): T | undefined => (arr.length > 0 ? arr[Math.floor(Math.random() * arr.length)] : undefined);

    // 1. Farmers tending fields & rice paddies
    const farmerCount = Math.min(10, Math.max(farmTiles.length > 0 ? 3 : 0, Math.floor(farmTiles.length / 28)));
    for (let i = 0; i < farmerCount; i++) {
      const spot = farmTiles[Math.floor(((i + 0.5) / farmerCount) * farmTiles.length)];
      const wx = (spot.tx + 0.5) * TILE_SIZE;
      const wy = (spot.ty + 0.5) * TILE_SIZE;
      this.npcs.push({
        id: `npc_farmer_${i}`,
        role: 'farmer',
        spriteKind: 'worker',
        x: wx,
        y: wy,
        targetX: wx,
        targetY: wy,
        facing: i % 2 === 0 ? 'right' : 'left',
        state: 'work',
        stateTimer: 1.5 + Math.random() * 2.5,
        speed: 44,
        seed: i * 17 + 3,
      });
    }

    // 2. Villagers walking between housing, markets, public halls, and worship buildings
    const villagerCount = Math.min(14, Math.max(4, Math.round(this.world.buildings.length * 0.75)));
    for (let i = 0; i < villagerCount; i++) {
      const home = pickRandom(housing) || pickRandom(this.world.buildings);
      const startX = home ? (home.x + home.w * 0.5) * TILE_SIZE : (this.world.spawnX + (Math.random() - 0.5) * 8) * TILE_SIZE;
      const startY = home ? (home.y + home.h + 0.7) * TILE_SIZE : (this.world.spawnY + (Math.random() - 0.5) * 8) * TILE_SIZE;
      const role = i % 4 === 0 && worships.length > 0 ? 'worshipper' : i % 3 === 0 ? 'merchant' : 'citizen';
      const spriteKind = role === 'worshipper' ? 'mage' : role === 'merchant' ? 'noble' : i % 2 === 0 ? 'herbalist' : 'worker';
      const destPool =
        role === 'worshipper'
          ? worships
          : role === 'merchant'
          ? [...markets, ...publics]
          : [...markets, ...publics, ...housing];
      const dest = pickRandom(destPool) || pickRandom(this.world.buildings);
      const tx = dest ? (dest.x + dest.w * 0.5) * TILE_SIZE : startX + (Math.random() - 0.5) * 140;
      const ty = dest ? (dest.y + dest.h + 0.7) * TILE_SIZE : startY + (Math.random() - 0.5) * 140;

      this.npcs.push({
        id: `npc_villager_${i}`,
        role,
        spriteKind,
        x: startX,
        y: startY,
        targetX: tx,
        targetY: ty,
        facing: tx >= startX ? 'right' : 'left',
        state: 'walk',
        stateTimer: 2 + Math.random() * 3,
        speed: 52 + (i % 3) * 6,
        seed: i * 29 + 11,
      });
    }

    // 3. Living Road Traffic (Carts & Travelers along generated trafficRoutes or fallback roads)
    const routes = this.world.trafficRoutes || [];
    const cartColors = ['#B4693E', '#8F6A4A', '#6D7D4E', '#A85848'];
    let trafficId = 0;
    for (let rIdx = 0; rIdx < routes.length; rIdx++) {
      const route = routes[rIdx];
      if (!route.points || route.points.length < 2) continue;
      const count = route.trafficDensity === 'high' ? 2 : route.trafficDensity === 'medium' ? 1 : rIdx % 2 === 0 ? 1 : 0;
      for (let k = 0; k < count && this.npcs.length < 36; k++) {
        const startStep = Math.floor((k / Math.max(1, count)) * (route.points.length - 1));
        const nextStep = Math.min(route.points.length - 1, startStep + 1);
        const p0 = route.points[startStep];
        const p1 = route.points[nextStep];
        const isCart = (trafficId + k) % 2 === 0;
        this.npcs.push({
          id: `npc_traffic_${trafficId++}`,
          role: isCart ? 'cart' : 'traveler',
          spriteKind: isCart ? 'worker' : 'noble',
          x: (p0.x + 0.5) * TILE_SIZE,
          y: (p0.y + 0.5) * TILE_SIZE,
          targetX: (p1.x + 0.5) * TILE_SIZE,
          targetY: (p1.y + 0.5) * TILE_SIZE,
          facing: p1.x >= p0.x ? 'right' : 'left',
          state: 'walk',
          stateTimer: 0,
          routeIndex: rIdx,
          routeStep: nextStep,
          routeDir: 1,
          cartColor: cartColors[trafficId % cartColors.length],
          speed: isCart ? 42 : 58,
          seed: trafficId * 19 + 5,
        });
      }
    }

    if (trafficId === 0 && roadTiles.length > 4) {
      for (let i = 0; i < 4; i++) {
        const p0 = roadTiles[Math.floor((i / 4) * roadTiles.length)];
        const p1 = roadTiles[Math.floor(((i + 1) % 4) / 4 * roadTiles.length)];
        this.npcs.push({
          id: `npc_road_${i}`,
          role: i % 2 === 0 ? 'cart' : 'traveler',
          spriteKind: i % 2 === 0 ? 'worker' : 'herbalist',
          x: (p0.tx + 0.5) * TILE_SIZE,
          y: (p0.ty + 0.5) * TILE_SIZE,
          targetX: (p1.tx + 0.5) * TILE_SIZE,
          targetY: (p1.ty + 0.5) * TILE_SIZE,
          facing: p1.tx >= p0.tx ? 'right' : 'left',
          state: 'walk',
          stateTimer: 2,
          cartColor: cartColors[i % cartColors.length],
          speed: i % 2 === 0 ? 40 : 54,
          seed: i * 31 + 7,
        });
      }
    }

    // 4. Restore persisted user-placed custom 4-row characters
    if (Array.isArray(this.world.customNpcs)) {
      for (const cn of this.world.customNpcs) {
        this.npcs.push({ ...cn });
      }
    }
  }

  private updateNpcs(dt: number): void {
    if (this.npcs.length === 0) return;
    const w = this.world.width;
    const h = this.world.height;

    for (const npc of this.npcs) {
      if (npc.attackCooldown && npc.attackCooldown > 0) {
        npc.attackCooldown = Math.max(0, npc.attackCooldown - dt);
      }

      const customItem = npc.customAssetId ? getCustomAssetById(npc.customAssetId) : undefined;
      const canAttack =
        npc.role === 'guard' ||
        Boolean(customItem?.characterActions?.find((r) => r.action === 'attack' && r.enabled));
      const canWork =
        npc.role === 'farmer' ||
        npc.role === 'merchant' ||
        Boolean(customItem?.characterActions?.find((r) => r.action === 'work' && r.enabled));

      // Guard / Combat-enabled custom characters actively intercept nearby threats
      if (canAttack) {
        let nearestEnemy: EnemyUnit | null = null;
        let nearestDist = 148;
        for (const e of this.enemies) {
          const d = Math.hypot(e.x - npc.x, e.y - npc.y);
          if (d < nearestDist) {
            nearestDist = d;
            nearestEnemy = e;
          }
        }
        if (nearestEnemy) {
          npc.facing = nearestEnemy.x >= npc.x ? 'right' : 'left';
          if (nearestDist > 26) {
            npc.state = 'walk';
            const nx = npc.x + ((nearestEnemy.x - npc.x) / nearestDist) * npc.speed * 1.15 * dt;
            const ny = npc.y + ((nearestEnemy.y - npc.y) / nearestDist) * npc.speed * 1.15 * dt;
            if (this.isWalkable(nx, ny)) {
              npc.x = nx;
              npc.y = ny;
            }
          } else {
            npc.state = 'attack';
            if ((npc.attackCooldown ?? 0) <= 0) {
              npc.attackCooldown = 0.95;
              nearestEnemy.hp -= 18;
              nearestEnemy.hitFlash = 0.14;
              this.spawnBurst(nearestEnemy.x, nearestEnemy.y, '#F87171', 6);
              if (nearestEnemy.hp <= 0) {
                this.enemies = this.enemies.filter((x) => x.id !== nearestEnemy.id);
                this.resources.iron += 2;
                this.gainXp(15);
                this.emitHud();
              }
            }
          }
          continue;
        } else if (npc.state === 'attack') {
          npc.state = 'idle';
          npc.stateTimer = 0.8;
        }
      }

      if (npc.state === 'idle' || npc.state === 'work') {
        npc.stateTimer -= dt;
        if (npc.stateTimer <= 0) {
          npc.state = 'walk';
          if (npc.role === 'farmer') {
            const curTx = Math.floor(npc.x / TILE_SIZE);
            const curTy = Math.floor(npc.y / TILE_SIZE);
            let foundX = npc.x + (Math.random() - 0.5) * 96;
            let foundY = npc.y + (Math.random() - 0.5) * 96;
            for (let tries = 0; tries < 8; tries++) {
              const rx = Math.max(2, Math.min(w - 3, curTx + Math.floor((Math.random() - 0.5) * 8)));
              const ry = Math.max(2, Math.min(h - 3, curTy + Math.floor((Math.random() - 0.5) * 8)));
              const t = this.world.tiles[ry * w + rx];
              if (t === TileType.FARMLAND || t === TileType.RICE_PADDY || t === TileType.GRASS) {
                foundX = (rx + 0.5) * TILE_SIZE;
                foundY = (ry + 0.5) * TILE_SIZE;
                break;
              }
            }
            npc.targetX = foundX;
            npc.targetY = foundY;
          } else if (this.world.buildings.length > 0) {
            const pool =
              npc.role === 'worshipper'
                ? this.world.buildings.filter((b) => inferBuildingCategory(b) === 'worship' || inferBuildingCategory(b) === 'housing')
                : npc.role === 'merchant'
                ? this.world.buildings.filter((b) => inferBuildingCategory(b) === 'market' || inferBuildingCategory(b) === 'public')
                : this.world.buildings;
            const targetPool = pool.length > 0 ? pool : this.world.buildings;
            const b = targetPool[Math.floor(Math.random() * targetPool.length)];
            npc.targetX = (b.x + b.w * 0.5 + (Math.random() - 0.5) * 1.4) * TILE_SIZE;
            npc.targetY = (b.y + b.h + 0.7) * TILE_SIZE;
          } else {
            npc.targetX = npc.x + (Math.random() - 0.5) * 120;
            npc.targetY = npc.y + (Math.random() - 0.5) * 120;
          }
          npc.facing = npc.targetX >= npc.x ? 'right' : 'left';
        }
        continue;
      }

      const dx = npc.targetX - npc.x;
      const dy = npc.targetY - npc.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 4) {
        const stepX = (dx / dist) * npc.speed * dt;
        const stepY = (dy / dist) * npc.speed * dt;
        const nx = npc.x + stepX;
        const ny = npc.y + stepY;
        const ntx = Math.floor(nx / TILE_SIZE);
        const nty = Math.floor(ny / TILE_SIZE);
        if (ntx >= 1 && nty >= 1 && ntx < w - 1 && nty < h - 1) {
          const tile = this.world.tiles[nty * w + ntx];
          if (tile !== TileType.WATER_DEEP && tile !== TileType.CLIFF) {
            npc.x = nx;
            npc.y = ny;
            if (Math.abs(dx) > 1) npc.facing = dx >= 0 ? 'right' : 'left';
            continue;
          }
        }
        // Blocked: pick a new target smoothly next tick
        npc.state = 'idle';
        npc.stateTimer = 0.6;
      } else {
        // Reached destination
        if (npc.routeIndex !== undefined && this.world.trafficRoutes?.[npc.routeIndex]) {
          const route = this.world.trafficRoutes[npc.routeIndex];
          let nextStep = (npc.routeStep ?? 0) + (npc.routeDir ?? 1);
          if (nextStep >= route.points.length) {
            npc.routeDir = -1;
            nextStep = Math.max(0, route.points.length - 2);
          } else if (nextStep < 0) {
            npc.routeDir = 1;
            nextStep = Math.min(route.points.length - 1, 1);
          }
          npc.routeStep = nextStep;
          const pt = route.points[nextStep];
          npc.targetX = (pt.x + 0.5) * TILE_SIZE;
          npc.targetY = (pt.y + 0.5) * TILE_SIZE;
          npc.facing = npc.targetX >= npc.x ? 'right' : 'left';
        } else if (canWork && npc.role !== 'guard') {
          npc.state = 'work';
          npc.stateTimer = 2.2 + Math.random() * 2.5;
        } else {
          npc.state = 'idle';
          npc.stateTimer = 1.6 + Math.random() * 2.4;
        }
      }
    }
  }

  private updateBuildings(dt: number): void {
    this.resourceTickTimer += dt;
    if (this.resourceTickTimer < 8) return;
    this.resourceTickTimer = 0;

    let woodGain = 0;
    let stoneGain = 0;
    let ironGain = 0;
    let crystalGain = 0;
    let energyGain = 0;

    for (const b of this.world.buildings) {
      if (b.style === 'lumber_mill') woodGain += 3;
      else if (b.style === 'quarry') {
        stoneGain += 2;
        ironGain += 1;
      } else if (b.style === 'forge') {
        crystalGain += 1;
        energyGain += 2;
      } else if (b.style === 'outpost' || b.style === 'beacon') {
        energyGain += 1;
      } else if (b.style === 'watchtower') {
        const bx = (b.x + b.w / 2) * TILE_SIZE;
        const by = (b.y + b.h / 2) * TILE_SIZE;
        const target = this.enemies.find((e) => Math.hypot(e.x - bx, e.y - by) < 170);
        if (target) {
          target.hp -= 24;
          target.hitFlash = 0.14;
          this.spawnBurst(target.x, target.y, '#F59E0B', 7);
          if (target.hp <= 0) {
            this.enemies = this.enemies.filter((x) => x.id !== target.id);
          }
        }
      }
    }

    if (woodGain + stoneGain + ironGain + crystalGain + energyGain > 0) {
      this.resources.wood += woodGain;
      this.resources.stone += stoneGain;
      this.resources.iron += ironGain;
      this.resources.crystal += crystalGain;
      this.resources.energy += energyGain;
    }
  }

  private updateEnemies(dt: number): void {
    for (const e of this.enemies) {
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);

      const distHero = Math.hypot(this.hero.x - e.x, this.hero.y - e.y);
      if (distHero < 170) {
        if (distHero > 24) {
          const speed = e.kind === 'slime' ? 58 : 74;
          e.x += ((this.hero.x - e.x) / distHero) * speed * dt;
          e.y += ((this.hero.y - e.y) / distHero) * speed * dt;
          e.windupTimer = 0;
        } else if (e.attackCooldown <= 0) {
          if (e.windupTimer <= 0) {
            e.windupTimer = 0.42; // telegraph ring
          } else {
            e.windupTimer -= dt;
            if (e.windupTimer <= 0) {
              e.attackCooldown = 1.4;
              this.hero.hp = Math.max(0, this.hero.hp - 10);
              this.hero.hitFlash = 0.15;
              audioSynth.playHit(false);
              this.triggerHitstop(0.03, 3);
              if (this.hero.hp <= 0) {
                this.hero.hp = Math.round(this.hero.maxHp * 0.7);
                this.hero.x = (this.world.spawnX + 0.5) * TILE_SIZE;
                this.hero.y = (this.world.spawnY + 0.5) * TILE_SIZE;
                this.callbacks.onToast?.('Hero retreated to Safe Spawn.');
              }
            }
          }
        }
      } else {
        e.windupTimer = 0;
        const dHome = Math.hypot(e.patrolOriginX - e.x, e.patrolOriginY - e.y);
        if (dHome > 12) {
          e.x += ((e.patrolOriginX - e.x) / dHome) * 35 * dt;
          e.y += ((e.patrolOriginY - e.y) / dHome) * 35 * dt;
        }
      }
    }
  }

  private updateParticles(dt: number): void {
    const viewW = this.canvas.width / this.zoom;
    const viewH = this.canvas.height / this.zoom;

    // Emit weather & seasonal particles around camera
    const w = this.world.weather;
    const season = this.world.season || 'spring';
    if (w === 'rain' || w === 'storm') {
      const spawns = w === 'storm' ? 6 : 3;
      for (let i = 0; i < spawns; i++) {
        this.spawnParticle({
          x: this.cameraX + (Math.random() - 0.5) * viewW * 1.1,
          y: this.cameraY - viewH * 0.55,
          vx: w === 'storm' ? -95 : -35,
          vy: w === 'storm' ? 420 : 320,
          life: 0.7,
          size: 2,
          color: 'rgba(186, 230, 253, 0.72)',
          kind: 'rain',
        });
      }
    } else if (w === 'snow' || (season === 'winter' && Math.random() < 0.25)) {
      if (w === 'snow' ? Math.random() < 0.75 : true) {
        this.spawnParticle({
          x: this.cameraX + (Math.random() - 0.5) * viewW * 1.1,
          y: this.cameraY - viewH * 0.55,
          vx: (Math.random() - 0.3) * 28,
          vy: 55 + Math.random() * 35,
          life: 2.4,
          size: 2,
          color: '#F1F5F9',
          kind: 'snow',
        });
      }
    } else if (w === 'windy') {
      if (Math.random() < 0.45) {
        this.spawnParticle({
          x: this.cameraX - viewW * 0.55,
          y: this.cameraY + (Math.random() - 0.5) * viewH * 0.95,
          vx: 145 + Math.random() * 65,
          vy: (Math.random() - 0.5) * 18,
          life: 1.5,
          size: 5 + Math.floor(Math.random() * 5),
          color: 'rgba(241, 245, 249, 0.35)',
          kind: 'breeze',
        });
      }
    }

    // Autumn fallen drifting leaves
    if (season === 'autumn' && Math.random() < (w === 'windy' ? 0.55 : 0.22)) {
      const leafColors = ['#E09F3E', '#D1603D', '#C86D3B'];
      this.spawnParticle({
        x: this.cameraX + (Math.random() - 0.65) * viewW * 1.1,
        y: this.cameraY - viewH * 0.55,
        vx: (w === 'windy' ? 68 : 22) + Math.random() * 24,
        vy: 36 + Math.random() * 24,
        life: 3.0,
        size: 3,
        color: leafColors[Math.floor(Math.random() * leafColors.length)],
        kind: 'leaf',
      });
    } else if ((this.world.timeOfDay > 18.5 || this.world.timeOfDay < 6) && season !== 'winter' && Math.random() < 0.25) {
      this.spawnParticle({
        x: this.cameraX + (Math.random() - 0.5) * viewW * 0.9,
        y: this.cameraY + (Math.random() - 0.5) * viewH * 0.9,
        vx: (Math.random() - 0.5) * 14,
        vy: (Math.random() - 0.5) * 14,
        life: 1.8,
        size: 2,
        color: '#FDE047',
        kind: 'firefly',
      });
    }

    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        if (p.kind === 'rain' && Math.random() < 0.35) {
          p.kind = 'splash';
          p.vx = 0;
          p.vy = 0;
          p.life = 0.22;
          p.maxLife = 0.22;
        } else {
          p.active = false;
        }
        continue;
      }
      if (p.kind === 'leaf') {
        p.x += (p.vx + Math.sin(this.elapsed * 3.2 + p.y * 0.06) * 20) * dt;
        p.y += p.vy * dt;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }
  }

  private spawnParticle(opts: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
    size: number;
    color: string;
    kind: Particle['kind'];
  }): void {
    const slot = this.particles.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.x = opts.x;
    slot.y = opts.y;
    slot.vx = opts.vx;
    slot.vy = opts.vy;
    slot.life = opts.life;
    slot.maxLife = opts.life;
    slot.size = opts.size;
    slot.color = opts.color;
    slot.kind = opts.kind;
  }

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 28 + Math.random() * 68;
      this.spawnParticle({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.35 + Math.random() * 0.25,
        size: 3,
        color,
        kind: 'spark',
      });
    }
  }

  private triggerHitstop(duration: number, shake: number): void {
    this.hitstopTimer = Math.max(this.hitstopTimer, duration);
    this.shakeTime = 0.14;
    this.shakeIntensity = shake;
  }

  private findNearestHarvestProp(x: number, y: number): WorldProp | null {
    let best: WorldProp | null = null;
    let bestDist = 280;
    for (const p of this.world.props) {
      if (
        p.type === 'streetlamp' ||
        p.type === 'campfire' ||
        p.type === 'fountain' ||
        p.type === 'stepping_stone' ||
        p.type === 'wildflower' ||
        p.type === 'fence' ||
        p.type === 'bench' ||
        p.type === 'market_stall' ||
        p.type === 'vendor_counter'
      ) {
        continue;
      }
      const d = Math.hypot((p.x + 0.5) * TILE_SIZE - x, (p.y + 0.5) * TILE_SIZE - y);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  private getTileAtWorld(wx: number, wy: number): TileType {
    const tx = Math.floor(wx / TILE_SIZE);
    const ty = Math.floor(wy / TILE_SIZE);
    if (tx < 0 || ty < 0 || tx >= this.world.width || ty >= this.world.height) {
      return TileType.WATER_DEEP;
    }
    return (this.world.tiles[ty * this.world.width + tx] ?? TileType.GRASS) as TileType;
  }

  private isWalkable(wx: number, wy: number): boolean {
    const tx = Math.floor(wx / TILE_SIZE);
    const ty = Math.floor(wy / TILE_SIZE);
    if (tx < 1 || ty < 1 || tx >= this.world.width - 1 || ty >= this.world.height - 1) return false;
    const t = this.world.tiles[ty * this.world.width + tx];
    if (t === TileType.WATER_DEEP || t === TileType.CLIFF) return false;
    for (const b of this.world.buildings) {
      if (tx >= b.x && tx < b.x + b.w && ty >= b.y && ty < b.y + b.h) {
        return false;
      }
    }
    return true;
  }

  private canPlaceBuilding(tx: number, ty: number, w: number, h: number): boolean {
    if (tx < 1 || ty < 1 || tx + w >= this.world.width - 1 || ty + h >= this.world.height - 1) {
      return false;
    }
    for (let y = ty; y < ty + h; y++) {
      for (let x = tx; x < tx + w; x++) {
        const t = this.world.tiles[y * this.world.width + x];
        if (t === TileType.WATER_DEEP || t === TileType.WATER_SHALLOW || t === TileType.CLIFF) return false;
        for (const b of this.world.buildings) {
          if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return false;
        }
      }
    }
    return true;
  }

  private applySandboxTileAt(px: number, py: number): void {
    if (px < 0 || py < 0 || px >= this.world.width || py >= this.world.height) return;
    const idx = py * this.world.width + px;
    if (this.strokePainted.has(idx)) return;
    this.strokePainted.add(idx);

    const br = this.sandboxBrush;
    if (br.category === 'terrain') {
      this.world.tiles[idx] = br.tileType;
      this.renderer.invalidateTile(px, py);
      this.refreshMicroFloraAround(px, py);
      if (this.isWaterTile(br.tileType) && this.fish.length === 0) {
        this.seedAmbientFish();
      }
      this.callbacks.onWorldEvent?.({
        type: 'tile:paint',
        tx: px,
        ty: py,
        tileType: br.tileType,
        elevation: this.world.elevation[idx],
      });
    } else if (br.category === 'erase') {
      const removedProps = this.world.props.filter((p) => p.x === px && p.y === py);
      if (removedProps.length > 0) {
        this.world.props = this.world.props.filter((p) => !(p.x === px && p.y === py));
        for (const prop of removedProps) {
          this.callbacks.onWorldEvent?.({ type: 'prop:remove', propId: prop.id });
        }
      }
      const prevLen = this.world.buildings.length;
      this.world.buildings = this.world.buildings.filter(
        (b) => !(px >= b.x && px < b.x + b.w && py >= b.y && py < b.y + b.h)
      );
      const eraseCx = (px + 0.5) * TILE_SIZE;
      const eraseCy = (py + 0.5) * TILE_SIZE;
      const prevNpcLen = this.npcs.length;
      this.npcs = this.npcs.filter(
        (n) => !(n.customAssetId && Math.hypot(n.x - eraseCx, n.y - eraseCy) < 26)
      );
      if (Array.isArray(this.world.customNpcs)) {
        this.world.customNpcs = this.world.customNpcs.filter(
          (n) => Math.hypot(n.x - eraseCx, n.y - eraseCy) >= 26
        );
      }
      if (this.world.buildings.length !== prevLen || removedProps.length > 0 || this.npcs.length !== prevNpcLen) {
        this.emitHud();
      }
    }
  }

  private applySandboxStroke(wx0: number, wy0: number, wx1: number, wy1: number): void {
    const br = this.sandboxBrush;
    if (br.category === 'prop' || br.category === 'building' || br.category === 'assets') {
      this.applySandboxAt(Math.floor(wx1 / TILE_SIZE), Math.floor(wy1 / TILE_SIZE));
      return;
    }

    const dist = Math.hypot(wx1 - wx0, wy1 - wy0);
    const stepLen = TILE_SIZE * 0.25;
    const steps = Math.max(1, Math.ceil(dist / stepLen));

    if (br.brushShape === 'square') {
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const sx = wx0 + (wx1 - wx0) * t;
        const sy = wy0 + (wy1 - wy0) * t;
        const tx = Math.floor(sx / TILE_SIZE);
        const ty = Math.floor(sy / TILE_SIZE);
        for (let dy = 0; dy < br.brushSize; dy++) {
          for (let dx = 0; dx < br.brushSize; dx++) {
            this.applySandboxTileAt(tx + dx, ty + dy);
          }
        }
      }
      return;
    }

    const baseRadiusPx = getBrushTileRadius(br.brushSize) * TILE_SIZE;
    const isOrganic = br.category === 'terrain' && br.organicFlow !== false;
    const segDx = wx1 - wx0;
    const segDy = wy1 - wy0;
    const perpX = dist > 0.5 ? -segDy / dist : 0;
    const perpY = dist > 0.5 ? segDx / dist : 0;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const stepDx = i > 0 ? dist / steps : 0;
      this.strokeArcDist += stepDx;

      let rawX = wx0 + segDx * t;
      let rawY = wy0 + segDy * t;

      // Subtle organic lateral curve during continuous drag so paths don't draw ruler-stiff lines
      if (isOrganic && dist > 1) {
        const sway = Math.sin(this.strokeArcDist * 0.032) * 3.8;
        rawX += perpX * sway;
        rawY += perpY * sway;
      }

      const breath = isOrganic ? 1 + Math.sin(this.strokeArcDist * 0.048) * 0.08 : 1;
      const sample = isOrganic
        ? computeOrganicBrushSample(this.world, rawX, rawY, baseRadiusPx * breath, this.strokePainted)
        : { sx: rawX, sy: rawY, radiusPx: baseRadiusPx };

      const r2 = sample.radiusPx * sample.radiusPx;
      const tileRadius = Math.ceil(sample.radiusPx / TILE_SIZE);
      const cxTile = Math.floor(sample.sx / TILE_SIZE);
      const cyTile = Math.floor(sample.sy / TILE_SIZE);

      for (let py = cyTile - tileRadius; py <= cyTile + tileRadius; py++) {
        if (py < 0 || py >= this.world.height) continue;
        const tileCy = (py + 0.5) * TILE_SIZE;
        const dy = tileCy - sample.sy;
        for (let px = cxTile - tileRadius; px <= cxTile + tileRadius; px++) {
          if (px < 0 || px >= this.world.width) continue;
          const tileCx = (px + 0.5) * TILE_SIZE;
          const dx = tileCx - sample.sx;
          if (dx * dx + dy * dy <= r2) {
            this.applySandboxTileAt(px, py);
          }
        }
      }
    }
  }

  private applySandboxAt(tx: number, ty: number): void {
    const br = this.sandboxBrush;
    if (tx < 0 || ty < 0 || tx >= this.world.width || ty >= this.world.height) return;

    if (br.category === 'terrain' || br.category === 'erase') {
      const cx = (tx + 0.5) * TILE_SIZE;
      const cy = (ty + 0.5) * TILE_SIZE;
      this.applySandboxStroke(cx, cy, cx, cy);
    } else if (br.category === 'prop') {
      const existing = this.world.props.find((p) => p.x === tx && p.y === ty);
      if (existing) return;
      const prop: WorldProp = {
        id: `sprop_${Date.now()}_${tx}_${ty}`,
        x: tx,
        y: ty,
        type: br.propType,
        hp: 55,
        maxHp: 55,
        resourceYield:
          br.propType.startsWith('tree') ||
          br.propType === 'thorn_tree' ||
          br.propType === 'bush' ||
          br.propType === 'fence' ||
          br.propType === 'crate' ||
          br.propType === 'barrel'
            ? { wood: 4, food: 1 }
            : { stone: 4 },
      };
      this.world.props.push(prop);
      audioSynth.playBuild();
      this.callbacks.onWorldEvent?.({ type: 'prop:place', prop });
    } else if (br.category === 'building') {
      if (!this.canPlaceBuilding(tx, ty, br.buildingW, br.buildingH)) {
        this.callbacks.onToast?.('Area blocked for custom building.');
        return;
      }
      const b: WorldBuilding = {
        id: `sbld_${Date.now()}_${tx}_${ty}`,
        x: tx,
        y: ty,
        w: br.buildingW,
        h: br.buildingH,
        heightLevels: br.buildingHeight,
        style: br.buildingStyle,
        category: br.buildingCategory,
        name: br.buildingName || 'Custom Structure',
        roofColor: '#B45309',
        wallColor: '#E2E8F0',
        hp: 240,
        maxHp: 240,
      };
      this.world.buildings.push(b);
      for (let by = b.y; by < b.y + b.h; by++) {
        for (let bx = b.x; bx < b.x + b.w; bx++) {
          this.refreshMicroFloraTile(bx, by);
        }
      }
      audioSynth.playBuild();
      this.callbacks.onWorldEvent?.({ type: 'structure:place', building: b });
      this.emitHud();
    } else if (br.category === 'assets') {
      if (!br.customAssetId) {
        this.callbacks.onToast?.('Select or upload a custom asset first.');
        return;
      }
      if (br.customAssetKind === 'character') {
        const customItem = getCustomAssetById(br.customAssetId);
        const wx = (tx + 0.5) * TILE_SIZE;
        const wy = (ty + 0.5) * TILE_SIZE;
        if (!this.isWalkable(wx, wy)) {
          this.callbacks.onToast?.('Lokasi terhalang air/tebing/bangunan untuk menempatkan karakter.');
          return;
        }
        const roleMap: Record<string, AmbientNpc['role']> = {
          farmer: 'farmer',
          merchant: 'merchant',
          guard: 'guard',
          scout: 'traveler',
          citizen: 'citizen',
        };
        const mappedRole = roleMap[customItem?.characterRole || 'citizen'] || 'citizen';
        const npc: AmbientNpc = {
          id: `cnpc_${Date.now()}_${tx}_${ty}`,
          role: mappedRole,
          spriteKind: 'worker',
          x: wx,
          y: wy,
          targetX: wx + (Math.random() - 0.5) * 90,
          targetY: wy + (Math.random() - 0.5) * 90,
          facing: 'right',
          state: 'walk',
          stateTimer: 1.4,
          speed: customItem?.characterRole === 'scout' ? 76 : mappedRole === 'guard' ? 66 : 54,
          seed: (tx * 31 + ty * 17) & 1023,
          customAssetId: br.customAssetId,
          customLabel: customItem?.name || br.buildingName || 'Karakter Kustom',
          carryTorchInFog: Boolean(customItem?.carryTorchInFog),
          attackCooldown: 0,
        };
        this.npcs.push(npc);
        this.world.customNpcs = [...(this.world.customNpcs || []), npc];
        audioSynth.playOrder();
        this.spawnBurst(wx, wy, '#A78BFA', 10);
        this.callbacks.onToast?.(`Menempatkan "${npc.customLabel}" ke dunia!`);
        this.emitHud();
      } else if (br.customAssetKind === 'building') {
        if (!this.canPlaceBuilding(tx, ty, br.buildingW, br.buildingH)) {
          this.callbacks.onToast?.('Area blocked for custom building.');
          return;
        }
        const b: WorldBuilding = {
          id: `cbld_${Date.now()}_${tx}_${ty}`,
          x: tx,
          y: ty,
          w: br.buildingW,
          h: br.buildingH,
          heightLevels: br.buildingHeight,
          style: 'house',
          category: br.buildingCategory || 'housing',
          customAssetId: br.customAssetId,
          name: br.buildingName || 'Custom Asset',
          roofColor: '#B45309',
          wallColor: '#E2E8F0',
          hp: 260,
          maxHp: 260,
        };
        this.world.buildings.push(b);
        for (let by = b.y; by < b.y + b.h; by++) {
          for (let bx = b.x; bx < b.x + b.w; bx++) {
            this.refreshMicroFloraTile(bx, by);
          }
        }
        audioSynth.playBuild();
        this.callbacks.onWorldEvent?.({ type: 'structure:place', building: b });
        this.emitHud();
      } else {
        const existing = this.world.props.find((p) => p.x === tx && p.y === ty);
        if (existing) return;
        const prop: WorldProp = {
          id: `cprop_${Date.now()}_${tx}_${ty}`,
          x: tx,
          y: ty,
          type: 'custom_prop',
          customAssetId: br.customAssetId,
          customLabel: br.buildingName,
          hp: 65,
          maxHp: 65,
        };
        this.world.props.push(prop);
        audioSynth.playBuild();
        this.callbacks.onWorldEvent?.({ type: 'prop:place', prop });
      }
    }
  }

  private render(): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    const targetW = Math.max(1, Math.floor(rect.width * dpr));
    const targetH = Math.max(1, Math.floor(rect.height * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const shakeX = this.shakeTime > 0 ? (Math.random() - 0.5) * this.shakeIntensity * 2 : 0;
    const shakeY = this.shakeTime > 0 ? (Math.random() - 0.5) * this.shakeIntensity * 2 : 0;

    let pendingBuildPreview: { w: number; h: number; valid: boolean; label: string } | null = null;
    if (this.pendingBuild && this.hoverTile) {
      pendingBuildPreview = {
        w: this.pendingBuild.w,
        h: this.pendingBuild.h,
        valid: this.canPlaceBuilding(this.hoverTile.tx, this.hoverTile.ty, this.pendingBuild.w, this.pendingBuild.h),
        label: this.pendingBuild.name,
      };
    }

    const dragBox =
      this.dragStartWorld && this.dragCurrentWorld
        ? {
            x1: this.dragStartWorld.x,
            y1: this.dragStartWorld.y,
            x2: this.dragCurrentWorld.x,
            y2: this.dragCurrentWorld.y,
          }
        : null;

    this.ctx.save();
    this.ctx.scale(dpr, dpr);
    this.renderer.render(this.ctx, rect.width, rect.height, {
      world: this.world,
      hero: this.hero,
      remotePlayers: this.remotePlayers,
      units: this.units,
      enemies: this.enemies,
      npcs: this.npcs,
      particles: this.particles,
      microFlora: this.microFlora,
      fish: this.fish,
      cameraX: this.cameraX,
      cameraY: this.cameraY,
      zoom: this.zoom,
      shakeX,
      shakeY,
      lightningFlash: this.lightningFlash,
      elapsed: this.elapsed,
      playMode: this.playMode,
      dragBox,
      hoverTile: this.hoverTile,
      hoverWorld: this.hoverWorld,
      pendingBuild: pendingBuildPreview,
      sandboxBrush: this.sandboxBrush,
      showZoneLabels: this.showZoneLabels,
      highlightedFeature: this.highlightedFeature,
    });
    this.ctx.restore();
  }

  private screenToWorld(clientX: number, clientY: number): { wx: number; wy: number } {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx - rect.width / 2) / this.zoom + this.cameraX;
    const wy = (sy - rect.height / 2) / this.zoom + this.cameraY;
    return { wx, wy };
  }

  private emitHud(): void {
    const selectedCount = this.units.filter((u) => u.selected).length;
    this.callbacks.onHudUpdate({
      hp: Math.round(this.hero.hp),
      maxHp: this.hero.maxHp,
      stamina: Math.round(this.hero.stamina),
      maxStamina: this.hero.maxStamina,
      level: this.hero.level,
      xp: this.hero.xp,
      xpNext: this.hero.xpNext,
      heroTileX: Math.floor(this.hero.x / TILE_SIZE),
      heroTileY: Math.floor(this.hero.y / TILE_SIZE),
      resources: { ...this.resources },
      weather: this.world.weather,
      season: this.world.season || 'spring',
      timeOfDay: this.world.timeOfDay,
      unitCount: this.units.length,
      selectedUnitCount: selectedCount,
      enemyCount: this.enemies.length,
      buildingCount: this.world.buildings.length,
      npcCount: this.npcs.length,
      equipment: { ...this.hero.equipment },
      craftedItems: [...this.craftedItems],
      activeOrderHint:
        this.pendingBuild
          ? `Click map to place ${this.pendingBuild.name}`
          : this.playMode === 'rts'
          ? selectedCount > 0
            ? `${selectedCount} unit(s) selected · Right-click to command`
            : 'Drag box to select units · Right-click to order'
          : this.playMode === 'sandbox'
          ? `Sandbox Brush: ${this.sandboxBrush.category === 'assets' ? 'Custom Assets' : this.sandboxBrush.category}`
          : 'WASD Move · Space Strike/Harvest',
    });
  }

  // ---------- Input Event Listeners ----------

  private onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }
    if (!this.heldKeys.has(e.code)) {
      this.justPressed.add(e.code);
    }
    this.heldKeys.add(e.code);
    if (e.code === 'Space') {
      e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.heldKeys.delete(e.code);
  };

  private onWindowBlur = () => {
    this.heldKeys.clear();
    this.justPressed.clear();
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    this.zoom = Math.max(0.85, Math.min(3.4, this.zoom * factor));
  };

  private onPointerDown = (e: PointerEvent) => {
    const { wx, wy } = this.screenToWorld(e.clientX, e.clientY);
    const tx = Math.floor(wx / TILE_SIZE);
    const ty = Math.floor(wy / TILE_SIZE);

    if (e.button === 1) {
      this.isPanning = true;
      this.panStartX = e.clientX;
      this.panStartY = e.clientY;
      return;
    }

    if (e.button === 2) {
      if (this.pendingBuild) {
        this.pendingBuild = null;
        this.emitHud();
        return;
      }
      // RTS right-click order
      const prop = this.world.props.find((p) => p.x === tx && p.y === ty);
      const enemy = this.enemies.find((en) => Math.hypot(en.x - wx, en.y - wy) < 28);
      for (const u of this.units) {
        if (!u.selected) continue;
        u.targetX = wx + (Math.random() - 0.5) * 18;
        u.targetY = wy + (Math.random() - 0.5) * 18;
        u.order = enemy ? 'attack' : prop && u.role === 'worker' ? 'harvest' : 'move';
      }
      audioSynth.playOrder();
      this.spawnBurst(wx, wy, '#10B981', 6);
      this.emitHud();
      return;
    }

    this.isPointerDown = true;

    if (this.pendingBuild) {
      if (this.canPlaceBuilding(tx, ty, this.pendingBuild.w, this.pendingBuild.h)) {
        if (this.canAfford(this.pendingBuild.cost)) {
          this.spendResources(this.pendingBuild.cost);
          const b: WorldBuilding = {
            id: `rts_${this.pendingBuild.style}_${Date.now()}`,
            x: tx,
            y: ty,
            w: this.pendingBuild.w,
            h: this.pendingBuild.h,
            heightLevels: this.pendingBuild.style === 'watchtower' ? 3 : 2,
            style: this.pendingBuild.style,
            name: this.pendingBuild.name,
            roofColor: this.pendingBuild.roofColor,
            wallColor: this.pendingBuild.wallColor,
            hp: 300,
            maxHp: 300,
            isRtsStructure: true,
          };
          this.world.buildings.push(b);
          audioSynth.playBuild();
          this.spawnBurst((tx + b.w / 2) * TILE_SIZE, (ty + b.h / 2) * TILE_SIZE, '#F59E0B', 16);
          this.callbacks.onWorldEvent?.({ type: 'structure:place', building: b });
          this.callbacks.onToast?.(`Constructed ${b.name}`);
          this.pendingBuild = null;
          this.emitHud();
        } else {
          this.callbacks.onToast?.('Insufficient resources for construction.');
        }
      } else {
        this.callbacks.onToast?.('Blocked terrain: cannot place structure here.');
      }
      return;
    }

    if (this.playMode === 'sandbox') {
      this.strokePainted.clear();
      this.strokeArcDist = 0;
      this.lastBrushWorld = { x: wx, y: wy };
      this.applySandboxStroke(wx, wy, wx, wy);
      return;
    }

    if (this.playMode === 'rts') {
      this.dragStartWorld = { x: wx, y: wy };
      this.dragCurrentWorld = { x: wx, y: wy };
      return;
    }

    // RPG strike toward cursor
    const dx = wx - this.hero.x;
    const dy = wy - this.hero.y;
    if (Math.abs(dx) > Math.abs(dy)) {
      this.hero.facing = dx > 0 ? 'right' : 'left';
    } else {
      this.hero.facing = dy > 0 ? 'down' : 'up';
    }
    this.performHeroStrike();
  };

  private onPointerMove = (e: PointerEvent) => {
    const { wx, wy } = this.screenToWorld(e.clientX, e.clientY);
    this.hoverWorld = { x: wx, y: wy };
    this.hoverTile = { tx: Math.floor(wx / TILE_SIZE), ty: Math.floor(wy / TILE_SIZE) };

    if (this.isPanning) {
      const dx = (e.clientX - this.panStartX) / this.zoom;
      const dy = (e.clientY - this.panStartY) / this.zoom;
      this.panStartX = e.clientX;
      this.panStartY = e.clientY;
      this.cameraX -= dx;
      this.cameraY -= dy;
      return;
    }

    if (
      this.isPointerDown &&
      this.playMode === 'sandbox' &&
      (this.sandboxBrush.category === 'terrain' || this.sandboxBrush.category === 'erase')
    ) {
      const prev = this.lastBrushWorld ?? { x: wx, y: wy };
      this.applySandboxStroke(prev.x, prev.y, wx, wy);
      this.lastBrushWorld = { x: wx, y: wy };
    } else if (this.dragStartWorld) {
      this.dragCurrentWorld = { x: wx, y: wy };
    }
  };

  private onPointerUp = () => {
    this.isPointerDown = false;
    this.isPanning = false;
    this.lastBrushWorld = null;
    this.strokeArcDist = 0;
    this.strokePainted.clear();
    if (this.dragStartWorld && this.dragCurrentWorld && this.playMode === 'rts') {
      const minX = Math.min(this.dragStartWorld.x, this.dragCurrentWorld.x);
      const maxX = Math.max(this.dragStartWorld.x, this.dragCurrentWorld.x);
      const minY = Math.min(this.dragStartWorld.y, this.dragCurrentWorld.y);
      const maxY = Math.max(this.dragStartWorld.y, this.dragCurrentWorld.y);

      const isClick = maxX - minX < 6 && maxY - minY < 6;
      for (const u of this.units) {
        if (isClick) {
          u.selected = Math.hypot(u.x - minX, u.y - minY) < 18;
        } else {
          u.selected = u.x >= minX && u.x <= maxX && u.y >= minY && u.y <= maxY;
        }
      }
      this.emitHud();
    }
    this.dragStartWorld = null;
    this.dragCurrentWorld = null;
  };

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  private unbindEvents(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }

  public getAvailableRtsBuildings(): RtsStructureBlueprint[] {
    return RTS_BUILDINGS;
  }
}
