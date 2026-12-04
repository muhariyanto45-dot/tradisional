export type GameScreenState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED';

export type PlayMode = 'rpg' | 'rts' | 'sandbox';

export type BiomeType = 'temperate' | 'coastal' | 'urban' | 'desert' | 'alpine' | 'tropical';

export type WeatherCondition = 'clear' | 'windy' | 'overcast' | 'rain' | 'storm' | 'fog' | 'snow';

export type SeasonType = 'spring' | 'summer' | 'autumn' | 'winter';

export enum TileType {
  GRASS = 0,
  ROAD_ASPHALT = 1,
  ROAD_COBBLE = 2,
  SIDEWALK = 3,
  DIRT = 4,
  SAND = 5,
  WATER_SHALLOW = 6,
  WATER_DEEP = 7,
  PARK_GRASS = 8,
  PLAZA = 9,
  FOREST_FLOOR = 10,
  CLIFF = 11,
}

export type BuildingStyle =
  | 'apartment'
  | 'house'
  | 'commercial'
  | 'civic'
  | 'tower'
  | 'warehouse'
  | 'outpost'
  | 'lumber_mill'
  | 'quarry'
  | 'forge'
  | 'barracks'
  | 'watchtower'
  | 'beacon';

export interface WorldBuilding {
  id: string;
  x: number; // tile x
  y: number; // tile y
  w: number; // width in tiles
  h: number; // height in tiles
  heightLevels: number; // 1..4 stories for HD-2D shadow & roof height
  style: BuildingStyle;
  name: string;
  roofColor: string;
  wallColor: string;
  hp: number;
  maxHp: number;
  isRtsStructure?: boolean;
  ownerId?: string;
}

export type PropType =
  | 'tree_oak'
  | 'tree_pine'
  | 'tree_palm'
  | 'streetlamp'
  | 'rock'
  | 'iron_ore'
  | 'crystal_node'
  | 'bush'
  | 'fountain'
  | 'campfire'
  | 'bench'
  | 'crate'
  | 'wildflower'
  | 'stepping_stone'
  | 'fence'
  | 'barrel'
  | 'market_stall'
  | 'vendor_counter'
  | 'thorn_tree';

export interface WorldProp {
  id: string;
  x: number; // tile x
  y: number; // tile y
  type: PropType;
  hp: number;
  maxHp: number;
  resourceYield?: Partial<ResourceStockpile>;
}

export interface GroundingCitation {
  title: string;
  uri: string;
}

export interface WorldData {
  id: string;
  name: string;
  originLabel: string;
  lat: number;
  lng: number;
  scaleRatio: number; // 2 (1:2 micro-scale) .. 50 (1:50 district scale)
  width: number; // tiles
  height: number; // tiles
  biome: BiomeType;
  tiles: number[]; // flat TileType array width * height
  elevation: number[]; // flat 0..3 elevation array width * height
  buildings: WorldBuilding[];
  props: WorldProp[];
  weather: WeatherCondition;
  season?: SeasonType;
  timeOfDay: number; // 0..24
  spawnX: number;
  spawnY: number;
  citations?: GroundingCitation[];
}

export interface ResourceStockpile {
  wood: number;
  stone: number;
  iron: number;
  crystal: number;
  concrete: number;
  food: number;
  energy: number;
}

export interface HeroEquipment {
  weapon: string;
  tool: string;
  armor: string;
  weatherGear: string;
}

export interface HeroState {
  id: string;
  name: string;
  x: number; // world pixel x (or tile * TILE_SIZE)
  y: number;
  vx: number;
  vy: number;
  facing: 'down' | 'up' | 'left' | 'right';
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  level: number;
  xp: number;
  xpNext: number;
  attackCooldown: number;
  swingTimer: number;
  hitFlash: number;
  equipment: HeroEquipment;
  color: string;
}

export type RtsUnitRole = 'worker' | 'scout' | 'knight' | 'archer';

export type RtsOrderType = 'idle' | 'move' | 'harvest' | 'attack' | 'guard';

export interface RtsUnit {
  id: string;
  role: RtsUnitRole;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  hp: number;
  maxHp: number;
  order: RtsOrderType;
  selected: boolean;
  cooldown: number;
  hitFlash: number;
  carryAmount: number;
  ownerId: string;
}

export type EnemyKind = 'raider' | 'slime' | 'automaton';

export interface EnemyUnit {
  id: string;
  kind: EnemyKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  windupTimer: number; // visible telegraph ring before strike
  attackCooldown: number;
  hitFlash: number;
  patrolOriginX: number;
  patrolOriginY: number;
}

export interface RemotePlayer {
  id: string;
  name: string;
  x: number;
  y: number;
  facing: 'down' | 'up' | 'left' | 'right';
  color: string;
  swingTimer: number;
  lastSeen: number;
}

export interface CraftingRecipe {
  id: string;
  name: string;
  category: 'Tools & Weapons' | 'Armor & Weather' | 'Consumables' | 'Field Structures';
  tier: 1 | 2 | 3;
  description: string;
  cost: Partial<ResourceStockpile>;
  effectSummary: string;
  equipSlot?: keyof HeroEquipment;
  propType?: PropType;
  healAmount?: number;
  staminaAmount?: number;
  powerBonus?: number;
}

export interface RtsStructureBlueprint {
  style: BuildingStyle;
  name: string;
  w: number;
  h: number;
  description: string;
  cost: Partial<ResourceStockpile>;
  produces?: string;
  roofColor: string;
  wallColor: string;
}

export interface SandboxBrush {
  category: 'terrain' | 'elevation' | 'prop' | 'building' | 'erase';
  tileType: TileType;
  elevationDelta: 1 | -1;
  propType: PropType;
  buildingStyle: BuildingStyle;
  buildingW: number;
  buildingH: number;
  buildingHeight: number;
  buildingName: string;
  brushSize: 1 | 2 | 3 | 4;
  brushShape?: 'circle' | 'square';
  organicFlow?: boolean;
}

export interface HudSnapshot {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  level: number;
  xp: number;
  xpNext: number;
  heroTileX: number;
  heroTileY: number;
  resources: ResourceStockpile;
  weather: WeatherCondition;
  season: SeasonType;
  timeOfDay: number;
  unitCount: number;
  selectedUnitCount: number;
  enemyCount: number;
  buildingCount: number;
  equipment: HeroEquipment;
  craftedItems: string[];
  activeOrderHint: string;
}

export interface SemanticMapPoint {
  x: number; // normalized 0..100
  y: number; // normalized 0..100
}

// Semantic map output schema returned by Gemini Vision / Grounding before deterministic rasterization
export interface SemanticMapRoad {
  x1: number; // normalized 0..100
  y1: number; // normalized 0..100
  x2: number; // normalized 0..100
  y2: number; // normalized 0..100
  waypoints?: SemanticMapPoint[];
  kind: 'highway' | 'street' | 'alley' | 'bridge';
}

export interface SemanticMapZone {
  x: number; // normalized 0..100
  y: number;
  w: number;
  h: number;
  polygon?: SemanticMapPoint[];
  kind: 'water' | 'park' | 'plaza' | 'sand' | 'cliff' | 'urban_district' | 'forest';
}

export interface SemanticMapBuilding {
  x: number; // normalized 0..100
  y: number;
  w: number; // normalized 2..20
  h: number; // normalized 2..20
  stories: number; // 1..4
  style: BuildingStyle;
  label: string;
}

export interface SemanticMapBlueprint {
  name: string;
  originLabel: string;
  biome: BiomeType;
  suggestedWeather: WeatherCondition;
  outerBoundary?: SemanticMapPoint[];
  exteriorMode?: 'coast_and_mountains' | 'island_ocean' | 'mountain_valley';
  bayAnchor?: SemanticMapPoint;
  spawnHint?: SemanticMapPoint;
  roads: SemanticMapRoad[];
  zones: SemanticMapZone[];
  buildings: SemanticMapBuilding[];
  treeDensity: number; // 0..100
  elevationHills: Array<{ x: number; y: number; radius: number; level: number }>;
}
