import type * as THREE from 'three';

export type GameFlowState = 'title' | 'playing' | 'paused' | 'station' | 'home' | 'gameover';

export type UpgradeKey = 'bal' | 'str' | 'grip';

export interface UpgradeLevels {
  bal: number;
  str: number;
  grip: number;
}

export interface AudioSettings {
  muted: boolean;
  sfxVolume: number;
}

export interface CatalogEntry {
  count: number;
  fragile: boolean;
  vib: boolean;
}

export interface LifetimeStats {
  cyclopsGazed: number;
  oilPicked: number;
  contractsDone: number;
  darkStationArrivals: number;
  maxSingleDelivery: number;
}

export type AchievementId =
  | 'climb_30'
  | 'climb_90'
  | 'climb_150'
  | 'gaze_cyclops_20'
  | 'oil_collector_5'
  | 'dark_survivor'
  | 'full_load_pos'
  | 'contract_master_3';

export interface AchievementSpec {
  readonly id: AchievementId;
  readonly title: string;
  readonly desc: string;
  readonly target: number;
  readonly metric: 'best' | keyof LifetimeStats;
  // Hadiah poin saat terbuka. Nilai awal adalah usulan (climb 20, lainnya 15).
  readonly reward: number;
}

export interface AchievementEvent {
  id: number;
  title: string;
  reward: number;
  material: string; // nama bahan hadiah
}

export interface SaveDataV1 {
  version: 1;
  best: number;
  delivered: number;
  pts: number;
  upgrades: UpgradeLevels;
  audio: AudioSettings;
}

// Tahap B ekonomi: satu tumpukan bahan di gudang. Kunci: nama|tier|kualitas|special|pengali.
export interface InvStack {
  n: string; // nama artefak
  t: number; // tier peti
  q: number; // kualitas (dibulatkan 2 desimal)
  r: number; // rarity 1..5
  sp: CrateSpecialType | null;
  m: number; // pengali harga jual terkunci saat disetor (keserakahan zona B)
  c: number; // jumlah
}

export interface InvStackView extends InvStack {
  key: string;
  unitValue: number; // nilai jual per satuan (koin)
}

export interface SaveDataV2 {
  version: 2;
  best: number;
  delivered: number;
  pts: number; // KOIN. Nama field dipertahankan agar save lama (poin) otomatis jadi koin 1:1.
  inventory: Record<string, InvStack>;
  items: Record<string, number>; // item pakai-habis yang dibawa (id -> jumlah)
  mats: Record<string, number>; // bahan craft dari shop (nama -> jumlah)
  crafted: string[]; // item permanen hasil craft
  upgrades: UpgradeLevels;
  audio: AudioSettings;
  catalog: Record<string, CatalogEntry>;
  achievements: AchievementId[];
  stats: LifetimeStats;
}

export interface CrateTierSpec {
  readonly scale: number;
  readonly weight: number;
  readonly basePrice: number;
  readonly label: string;
  readonly color: number;
}

export interface UpgradeSpec {
  readonly key: UpgradeKey;
  readonly name: string;
  readonly description: string;
}

export type CrateSpecialType = 'fragile' | 'vib';

export type StairHazardType = 'fragile' | 'barrel' | 'wind';

// Status batu rapuh. Disimpan di simulasi (bukan di chunk) supaya selamat dari rebuild chunk.
export interface FragileStone {
  hits: 0 | 1 | 2;
  collapsed: boolean;
  leaveTimer: number; // < 0 = belum dijadwalkan roboh
  shake: number; // detik getar tersisa
  fall: number; // detik animasi ambruk tersisa (0 = tidak sedang ambruk)
}

export type ContractId = 'intact4' | 'fastOil' | 'rare2';

export interface StationContract {
  id: ContractId;
  targetPos: number;
  title: string;
  desc: string;
  reward: number;
}

export type ContractHudStatus = 'active' | 'ready' | 'failed';

export interface CargoItem {
  t: number; // tier index (0..2)
  q: number; // quality (0.3..1)
  r: number; // rarity stars (1..5)
  n: string; // item name
  sp: CrateSpecialType | null;
}

export interface WorldCrate {
  k: number;
  id: string | null;
  tier: number;
  q: number;
  rar: number;
  name: string;
  special: CrateSpecialType | null;
  mesh: THREE.Mesh;
  restY: number;
  baseX: number;
  baseZ: number;
  fall: boolean;
  vy: number;
  spin: number;
  glow: THREE.Sprite | null;
  glow2: THREE.Sprite | null;
}

export interface WorldOilPickup {
  k: number;
  id: string;
  mesh: THREE.Group;
  baseY: number;
  glow: THREE.Sprite;
}

export interface BalanceState {
  b: number; // -1.15 .. 1.15
  v: number;
  fail: number;
  nt: number; // next random impulse timer
}

export interface FallLostItem {
  t: number;
  q: number;
  r: number;
  n: string;
  sp: CrateSpecialType | null;
}

export interface FallState {
  t: number;
  dir: number; // +1 forward, -1 backward
  ph: number; // 0: falling, 1: sliding, 2: lying, 3: recovering
  N: number;
  tot: number;
  slid: number;
  dropped: number;
  shattered: number;
  lost: FallLostItem[];
  slides: number;
  t2: number;
  t3: number;
  tm: number;
  k: number;
  roll: number;
}

export interface PickingState {
  cr: WorldCrate;
  d: number;
  t: number;
  dur: number;
}

export interface PuttingState {
  t: number;
  dur: number;
  done: boolean;
  rc: RecapResult | null;
}

export interface RecapRow {
  name: string;
  stars: number;
  tierLabel: string;
  qualityLabel: string;
  special: CrateSpecialType | null;
  count: number;
  points: number;
}

export interface RecapResult {
  rows: RecapRow[];
  contractBonus: { title: string; subtitle: string; points: number; material: string | null } | null;
  greedBonus: { mult: number; points: number } | null;
  totalCount: number;
  totalPoints: number;
  hasDamaged: boolean;
}

export interface LogEntry {
  id: number;
  text: string;
}

export interface HeroPoseInput {
  idx: number;
  from: number;
  prog: number;
  hit: number;
  stepId: number;
  facing?: 1 | -1;
  // Lompat: 0..1 selama di udara (kaki ditekuk). null = menapak.
  jump?: number | null;
  contIn?: boolean;
  contOut?: boolean;
  sizes: number[];
  quals: number[];
  weight: number;
  tilt: number;
  fall: { mode: number; ph: number; k: number; roll: number } | null;
  dizzy: number;
  pain: boolean;
  // Pose di tepi lubang: 'danger' = condong menunggu tekan, 'climb' = menggantung lalu naik. k = 0..1.
  edge: { mode: 'danger' | 'climb'; k: number } | null;
  pick: {
    p: number;
    crate: boolean;
    cx?: number;
    cy?: number;
    sz?: number;
    q?: number;
  } | null;
  rootX: number;
  rootY: number;
  stair: (k: number) => { x: number; y: number };
}

export interface CrateTipData {
  kind: 'crate' | 'oil';
  k: number;
  dd: number;
  name: string;
  starsText: string;
  tierLabel: string;
  qualityText: string;
  special: CrateSpecialType | null;
  price: number;
  distanceMeters: number;
  rar: number;
  near: boolean;
  far: boolean;
  screenX: number;
  screenY: number;
}

export type RescueStage = 'reach' | 'lift' | 'carry' | 'place' | 'release';

export interface RescueState {
  stage: RescueStage;
  t: number;
  dur: number;
  from: number; // anak tangga tempat pemain terkapar
  to: number; // anak tangga checkpoint
}

export interface CargoView {
  n: string;
  t: number;
  r: number;
  q: number;
  sp: CrateSpecialType | null;
}

export interface SkillOverlay {
  phase: 'lead' | 'sweep' | 'gap';
  angle: number; // 0..180
  sweetStart: number;
  sweetEnd: number;
  results: ('hit' | 'miss')[];
  attempts: number;
  flash: 'hit' | 'miss' | null;
  sorted: boolean;
}

export interface OverlayFrameData {
  skill: SkillOverlay | null;
  heroX: number;
  heroY: number;
  facing: number;
  gaugePct: number;
  oilPct: number;
  tips: CrateTipData[];
  nearDd: number | null;
  nearKind: 'crate' | 'oil' | null;
  nearX: number;
  nearY: number;
}

export interface GameOverStats {
  maxStepSession: number;
  maxDistanceMeters: number;
  delivered: number;
  pts: number;
  lostUnits: number; // satuan gudang yang hilang saat kalah
  keptUnits: number; // satuan gudang yang selamat
}

export interface PickupFeedbackEvent {
  id: number;
  name: string;
  stars: number;
  screenX: number;
  screenY: number;
}

export interface PointsFeedbackEvent {
  id: number;
  delta: number;
}

export interface HudSnapshot {
  flow: GameFlowState;
  autoPaused: boolean;
  idx: number;
  distanceMeters: number;
  nextPosStep: number;
  stepsToPos: number;
  metersToPos: number;
  altitudeTier: number;
  best: number;
  delivered: number;
  pts: number;
  inventory: InvStackView[];
  items: Record<string, number>;
  mats: Record<string, number>;
  crafted: string[];
  spikeCharges: number;
  upgrades: UpgradeLevels;
  audio: AudioSettings;
  catalog: Record<string, CatalogEntry>;
  achievements: AchievementId[];
  stats: LifetimeStats;
  load: number;
  maxLoad: number;
  weightKg: number;
  balanceActive: boolean;
  skillActive: boolean;
  showLoadTip: boolean;
  rescueStage: RescueStage | null;
  rescueFade: boolean;
  checkpointIdx: number;
  cargoView: CargoView[]; // dari bawah (0) ke atas
  cargoSorted: boolean;
  balanceAbs: number;
  balanceDir: 'left' | 'right' | null;
  warning: boolean;
  warningDir: 'left' | 'right' | null;
  falling: boolean;
  fallPhase: number;
  fallSlid: number;
  fallDropped: number;
  dizzy: boolean;
  oilWarn: boolean;
  oilEmpty: boolean;
  windDir: -1 | 1 | null;
  currentHazard: StairHazardType | null;
  runFalls: number;
  fallLimit: number;
  danger: { win: number; seq: number } | null;
  hazardBannerText: string | null;
  hazardBannerCrit: boolean;
  stationHere: boolean;
  canTake: boolean;
  canTakeOil: boolean;
  canAct: boolean;
  actLabel: string;
  storyText: string | null;
  showHint: boolean;
  flashKey: number;
  logs: LogEntry[];
  recap: RecapResult | null;
  activeContract: StationContract | null;
  contractStatus: ContractHudStatus | null;
  offeredContract: StationContract | null;
  gameOverStats: GameOverStats | null;
  pickupEvent: PickupFeedbackEvent | null;
  pointsEvent: PointsFeedbackEvent | null;
  achievementEvents: AchievementEvent[];
}
