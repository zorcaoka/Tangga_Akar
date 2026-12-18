import type * as THREE from 'three';

export type GameFlowState = 'title' | 'playing' | 'paused' | 'station' | 'home' | 'gameover';

export type UpgradeKey = 'bal' | 'str' | 'grip' | 'oil' | 'pick';

export interface UpgradeLevels {
  bal: number;
  str: number;
  grip: number;
  oil: number; // P17: hemat minyak (maks 3)
  pick: number; // P17: ambil peti lebih cepat (maks 3)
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
  alliesSaved: number;
  bigCratesPicked: number;
  fiveStarCollected: number;
  cleanDelivery: number; // setoran >=5 peti tanpa jatuh di ruas itu
  lowOilArrivals: number; // tiba di POS dengan minyak 0-10%
  longestLoadedWalk: number; // anak tangga beruntun membawa >=10 peti
}

export interface Ally {
  state: 'stuck' | 'follow';
  k: number; // anak tangga tempat tersangkut
}

export type AchievementId =
  | 'climb_30'
  | 'climb_90'
  | 'climb_150'
  | 'gaze_cyclops_20'
  | 'oil_collector_5'
  | 'dark_survivor'
  | 'full_load_pos'
  | 'contract_master_3'
  | 'friend_roots_3'
  | 'climb_60'
  | 'climb_120'
  | 'climb_200'
  | 'climb_300'
  | 'big_crate_1'
  | 'five_star_1'
  | 'catalog_5'
  | 'catalog_10'
  | 'catalog_25'
  | 'clean_delivery'
  | 'low_oil_arrival'
  | 'gaze_back_3'
  | 'loaded_walk_10';

export interface AchievementSpec {
  readonly id: AchievementId;
  readonly title: string;
  readonly desc: string;
  readonly target: number;
  readonly metric: 'best' | 'catalogCount' | keyof LifetimeStats;
  readonly tier: 'perunggu' | 'perak' | 'emas';
  // Hadiah per tier (usulan): perunggu 10, perak 25, emas 60.
  readonly reward: number;
  // Tersembunyi: deskripsi tampil "???" sampai terbuka.
  readonly hidden: boolean;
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

// P19: satu baris riwayat run (hanya data permainan, tanpa data pribadi).
export interface RunHistoryEntry {
  t: number; // waktu (ms epoch) saat game over
  step: number; // tangga tertinggi run itu
  cause: 'lava' | 'fall';
  delivered: number; // peti terkirim (total saat itu)
  pts: number; // koin saat itu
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
  hammer?: number; // level palu Pandai Besi (default 0)
  runHistory: RunHistoryEntry[]; // P19: maks RUN_HISTORY_MAX entri terakhir (migrasi default empty)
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
  readonly max: number; // tingkat maksimum cabang ini
}

export type CrateSpecialType = 'fragile' | 'vib';

export type ContractId = 'intact4' | 'fastOil' | 'rare2' | 'big1';

export interface StationContract {
  id: ContractId;
  targetPos: number;
  title: string;
  desc: string;
  reward: number;
  risk: 'low' | 'medium' | 'high';
}

export type ContractHudStatus = 'active' | 'ready' | 'failed';

export interface CargoItem {
  t: number; // tier index (0..2)
  q: number; // quality (0.3..1)
  r: number; // rarity stars (1..5)
  n: string; // item name
  sp: CrateSpecialType | null;
  hot?: boolean; // daring grab: picked up with lava close (V3.0.x gameplay, in-memory only)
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
  crack: THREE.LineSegments | null; // retak peti rapuh (P14)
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
  // Loncat kecil: 0..1 selama di udara (kaki ditekuk). null = menapak.
  jump?: number | null;
  // Tebing samping & capek (kosmetik, 0..1): tangan menempel pohon, kaki tergelincir, napas berat.
  cling?: number;
  tired?: number;
  slip?: number;
  // Lemas saat dibawa tangan Cyclops (0..1): kepala terkulai, badan condong, kaki menggantung.
  limp?: number;
  contIn?: boolean;
  contOut?: boolean;
  sizes: number[];
  quals: number[];
  // Sifat khusus per peti (P14): 1 = rapuh (tanda silang), 2 = getar (garis bergelombang), 0 = biasa.
  specials?: number[];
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
  swing?: number | null; // detik sejak ayunan palu terakhir (null = tidak memalu)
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

export interface OverlayFrameData {
  heroX: number;
  heroY: number;
  facing: number;
  gaugePct: number;
  oilPct: number;
  lavaGapSteps: number;
  lavaActive: boolean;
  tips: CrateTipData[];
  nearDd: number | null;
  nearKind: 'crate' | 'oil' | null;
  nearX: number;
  nearY: number;
  mineOn: boolean;
  mineX: number;
  mineY: number;
  oreTipOn: boolean;
  oreTipX: number;
  oreTipY: number;
  oreTipText: string;
}

export interface GameOverStats {
  maxStepSession: number;
  maxDistanceMeters: number;
  delivered: number;
  pts: number;
  lostUnits: number; // satuan gudang yang hilang saat kalah
  keptUnits: number; // satuan gudang yang selamat
  bestBefore: number; // rekor sebelum run ini dimulai
  newRecord: boolean; // maxStepSession melampaui bestBefore
  newAchievements: AchievementId[]; // terbuka selama run ini
  newCatalog: string[]; // artefak baru di katalog selama run ini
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
  runHistory: RunHistoryEntry[];
  mode: 'normal' | 'daily';
  dailySeed: number; // YYYYMMDD (UTC)
  dailyBest: number; // tangga terbaik hari ini di mode harian
  zoneKey: number; // naik tiap masuk zona baru (memicu banner)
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
  load: number; // ruang beban terpakai (peti + tambang)
  maxLoad: number;
  oreCount: number;
  hammerLv: number;
  mine: { kind: 'rock' | 'ore'; name: string; frac: number; clicks: number; tier: number } | null;
  weightKg: number;
  balanceActive: boolean;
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
  lavaActive: boolean;
  lavaGapSteps: number;
  lavaDistMeters: number;
  lavaClose: boolean;
  lavaCritical: boolean;
  lavaPaused: boolean;
  gameOverReason: 'lava' | 'fall';
  runFalls: number;
  fallLimit: number;
  hazardBannerText: string | null;
  tidePhase: 'none' | 'warn' | 'surge' | 'ebb';
  tideSec: number;
  allyActive: boolean;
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
  offeredContracts: StationContract[];
  gameOverStats: GameOverStats | null;
  pickupEvent: PickupFeedbackEvent | null;
  pointsEvent: PointsFeedbackEvent | null;
  achievementEvents: AchievementEvent[];
}
