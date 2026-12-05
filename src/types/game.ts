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
  FARMLAND = 12,
  RICE_PADDY = 13,
}

export type BuildingCategory = 'housing' | 'market' | 'public' | 'worship' | 'industry';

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

export function inferBuildingCategory(b: {
  category?: BuildingCategory;
  style?: BuildingStyle;
  name?: string;
}): BuildingCategory {
  if (b.category) return b.category;
  const n = (b.name || '').toLowerCase();
  if (/(masjid|mosque|musholla|mushola|langgar|surau|gereja|church|pura|temple|vihara|klenteng|shrine|chapel|cathedral)/.test(n)) {
    return 'worship';
  }
  if (/(pasar|market|warung|shop|store|toko|kios|kafe|cafe|kedai|apotek|apothecary|tavern|bazaar|mart|kiosk|swala|mini\s?market|bengkel|salon|laundry|restaurant|rumah makan)/.test(n)) {
    return 'market';
  }
  if (/(balai|pendopo|school|sekolah|sdn|smp|sma|smk|tk\b|paud|madrasah|pesantren|kampus|universitas|klinik|hospital|puskesmas|posyandu|polindes|kantor\s?desa|kelurahan|kecamatan|museum|palace|hall|office|kantor|library|station|stasiun|imperial|pos\s?kamling)/.test(n)) {
    return 'public';
  }
  if (/(lumbung|mill|quarry|forge|smith|farm|shed|warehouse|gudang|factory|pabrik|forestry|barracks|watchtower|outpost|beacon|spbu|pertamini|penggilingan)/.test(n)) {
    return 'industry';
  }
  switch (b.style) {
    case 'house':
    case 'apartment':
      return 'housing';
    case 'commercial':
      return 'market';
    case 'civic':
    case 'tower':
      return 'public';
    default:
      return 'industry';
  }
}

export interface WorldBuilding {
  id: string;
  x: number; // tile x
  y: number; // tile y
  w: number; // width in tiles
  h: number; // height in tiles
  heightLevels: number; // 1..4 stories for HD-2D shadow & roof height
  style: BuildingStyle;
  category?: BuildingCategory;
  customAssetId?: string;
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
  | 'thorn_tree'
  | 'bridge_deck'
  | 'pond_basin'
  | 'sports_field'
  | 'monument'
  | 'rice_hut'
  | 'orchard_tree'
  | 'pier_dock'
  | 'custom_prop';

export interface WorldProp {
  id: string;
  x: number; // tile x
  y: number; // tile y
  type: PropType;
  customAssetId?: string;
  customLabel?: string;
  hp: number;
  maxHp: number;
  resourceYield?: Partial<ResourceStockpile>;
}

export interface GroundingCitation {
  title: string;
  uri: string;
}

export interface WorldTrafficRoute {
  kind: 'highway' | 'street' | 'alley' | 'bridge';
  trafficDensity: 'low' | 'medium' | 'high';
  name?: string;
  points: Array<{ x: number; y: number }>; // tile coordinates
}

export interface WorldZoneLabel {
  x: number; // tile x
  y: number; // tile y
  name: string;
  kind:
    | 'forest'
    | 'farmland'
    | 'rice_paddy'
    | 'park'
    | 'housing'
    | 'market'
    | 'public'
    | 'worship'
    | 'water'
    | 'sports'
    | 'orchard';
}

export type WorldFeatureGroup = 'building' | 'zone' | 'road' | 'object';

export interface WorldFeatureEntry {
  id: string;
  group: WorldFeatureGroup;
  category: string;
  name: string;
  x: number; // tile x
  y: number; // tile y
  w?: number;
  h?: number;
  source?: 'osm' | 'geojson' | 'vision' | 'places' | 'procedural';
}

export interface WorldRecognitionSummary {
  sourceMode: 'interactive' | 'screenshot' | 'link' | 'geojson' | 'preset';
  hasBoundary?: boolean;
  boundaryVertices: number;
  counts: {
    buildingsTotal: number;
    housing: number;
    market: number;
    public: number;
    worship: number;
    industry: number;
    greenZones: number;
    waterZones: number;
    roads: number;
    objects: number;
  };
  features: WorldFeatureEntry[];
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
  administrativeBoundary?: Array<{ x: number; y: number }>; // tile coords
  trafficRoutes?: WorldTrafficRoute[];
  zoneLabels?: WorldZoneLabel[];
  customNpcs?: AmbientNpc[];
  recognition?: WorldRecognitionSummary;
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

export type CharacterActionState = 'idle' | 'walk' | 'work' | 'attack';

export type CustomCharacterRole = 'farmer' | 'merchant' | 'guard' | 'scout' | 'citizen';

export interface CharacterBehaviorRule {
  action: CharacterActionState;
  label: string;
  triggerCondition: string;
  enabled: boolean;
}

export type AmbientNpcRole = 'farmer' | 'merchant' | 'citizen' | 'worshipper' | 'cart' | 'traveler' | 'guard';

export interface AmbientNpc {
  id: string;
  role: AmbientNpcRole;
  spriteKind: 'worker' | 'herbalist' | 'noble' | 'mage';
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  facing: 'left' | 'right';
  state: 'walk' | 'work' | 'idle' | 'attack';
  stateTimer: number;
  routeIndex?: number;
  routeStep?: number;
  routeDir?: 1 | -1;
  cartColor?: string;
  speed: number;
  seed: number;
  customAssetId?: string;
  customLabel?: string;
  carryTorchInFog?: boolean;
  attackCooldown?: number;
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

export interface CustomAssetItem {
  id: string;
  name: string;
  kind: 'building' | 'prop' | 'character';
  buildingCategory: BuildingCategory;
  tileW: number;
  tileH: number;
  dataUrl: string;
  removeBg: boolean;
  createdAt: number;
  characterRole?: CustomCharacterRole;
  characterActions?: CharacterBehaviorRule[];
  carryTorchInFog?: boolean;
}

export interface SandboxBrush {
  category: 'terrain' | 'prop' | 'building' | 'assets' | 'erase';
  tileType: TileType;
  propType: PropType;
  buildingStyle: BuildingStyle;
  buildingCategory?: BuildingCategory;
  buildingW: number;
  buildingH: number;
  buildingHeight: number;
  buildingName: string;
  customAssetId?: string;
  customAssetKind?: 'building' | 'prop' | 'character';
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
  npcCount: number;
  equipment: HeroEquipment;
  craftedItems: string[];
  activeOrderHint: string;
}

export interface SemanticMapPoint {
  x: number; // normalized 0..100
  y: number; // normalized 0..100
}

// Semantic map output schema returned by Gemini Vision / Grounding + OSM Boundary before deterministic rasterization
export interface SemanticMapRoad {
  x1: number; // normalized 0..100
  y1: number; // normalized 0..100
  x2: number; // normalized 0..100
  y2: number; // normalized 0..100
  waypoints?: SemanticMapPoint[];
  kind: 'highway' | 'street' | 'alley' | 'bridge';
  trafficDensity?: 'low' | 'medium' | 'high';
  name?: string;
  source?: 'osm' | 'geojson' | 'vision' | 'places';
}

export type SemanticZoneKind =
  | 'water'
  | 'park'
  | 'plaza'
  | 'sand'
  | 'cliff'
  | 'urban_district'
  | 'forest'
  | 'farmland'
  | 'rice_paddy'
  | 'orchard'
  | 'sports_field'
  | 'pond'
  | 'housing_district'
  | 'market_district'
  | 'public_district'
  | 'worship_district';

export interface SemanticMapZone {
  x: number; // normalized 0..100
  y: number;
  w: number;
  h: number;
  polygon?: SemanticMapPoint[];
  kind: SemanticZoneKind;
  label?: string;
  source?: 'osm' | 'geojson' | 'vision' | 'places';
}

export interface SemanticMapBuilding {
  x: number; // normalized 0..100
  y: number;
  w: number; // normalized 2..20
  h: number; // normalized 2..20
  stories: number; // 1..4
  style: BuildingStyle;
  category?: BuildingCategory;
  label: string;
  source?: 'osm' | 'geojson' | 'vision' | 'places';
}

export type SemanticObjectKind =
  | 'bridge'
  | 'pond'
  | 'sports_field'
  | 'monument'
  | 'rice_hut'
  | 'orchard'
  | 'pier'
  | 'market_stall'
  | 'fountain'
  | 'park_bench';

export interface SemanticMapObject {
  x: number; // normalized 0..100
  y: number; // normalized 0..100
  kind: SemanticObjectKind;
  label: string;
  source?: 'osm' | 'geojson' | 'vision' | 'places';
}

export interface SemanticMapBlueprint {
  name: string;
  originLabel: string;
  sourceMode?: 'interactive' | 'screenshot' | 'link' | 'geojson' | 'preset';
  biome: BiomeType;
  suggestedWeather: WeatherCondition;
  outerBoundary?: SemanticMapPoint[];
  exteriorMode?: 'open_countryside' | 'coast_and_mountains' | 'island_ocean' | 'mountain_valley';
  bayAnchor?: SemanticMapPoint;
  spawnHint?: SemanticMapPoint;
  roads: SemanticMapRoad[];
  zones: SemanticMapZone[];
  buildings: SemanticMapBuilding[];
  objects?: SemanticMapObject[];
  treeDensity: number; // 0..100
  elevationHills: Array<{ x: number; y: number; radius: number; level: number }>;
}
