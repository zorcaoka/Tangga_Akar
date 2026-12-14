import * as THREE from 'three';
import type {
  AchievementSpec,
  CargoItem,
  CrateSpecialType,
  CrateTierSpec,
  StairHazardType,
  StationContract,
  UpgradeSpec,
} from './types';

// Fixed-timestep simulation settings
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;

// World geometry & progression constants
export const STEP_H = 0.3;
export const STEP_DIST = 0.7;
export const SPT = 24; // steps per full spiral turn
export const TAU = Math.PI * 2;
export const DT = TAU / SPT;
export const CHUNK_H = STEP_H * SPT;
export const WALL_R = 20;
export const PATH_R = 3.45;
export const STATION_INTERVAL = 30;
export const CRATE_BASE_SIZE = 0.38;
export const MAX_LOAD = 10;
export const MAX_UPGRADE_LEVEL = 5;

// Lantern oil & cracked stair balancing constants
export const OIL_PICKUP_AMOUNT = 45;
export const CRACK_WARN_WEIGHT = 4.5;
export const CRACK_HEAVY_WEIGHT = 6.8;
export const CRACK_BREAK_LIMIT = 1.35;
export const CRACK_RECOVERY_SEC = 6.0;

// Camera screen-shake & hit-stop constants
export const SHAKE_MAX_OFFSET = 0.34;
export const SHAKE_DECAY = 1.9;
export const HITSTOP_GAMEOVER_MS = 70;
export const HITSTOP_LAND_MS = 45;

// Crate landing debris particle constants
export const CRATE_DEBRIS_POOL_SIZE = 48;
export const CRATE_DEBRIS_MIN_LIFE = 0.6;
export const CRATE_DEBRIS_MAX_LIFE = 0.9;
export const CRATE_DEBRIS_GRAVITY = 7.5;

// Floating pickup & points feedback UI constants
export const PICKUP_TOAST_MAX = 3;
export const PICKUP_TOAST_DURATION_MS = 900;

// Special crate bonus multipliers
export const SPECIAL_BONUS_MULT: Record<CrateSpecialType, number> = {
  fragile: 1.35,
  vib: 1.25,
};

// Balancing tables
export const CRATE_TIERS: readonly CrateTierSpec[] = [
  { scale: 0.75, weight: 1, basePrice: 1, label: 'kecil', color: 0xffffff },
  { scale: 1.0, weight: 1.6, basePrice: 3, label: 'sedang', color: 0xd0d0d0 },
  { scale: 1.4, weight: 2.6, basePrice: 8, label: 'besar', color: 0x9c9c9c },
];

export const RARITY_MULTIPLIER: readonly number[] = [1, 1.4, 2, 3, 5];

export const RARITY_ITEMS: readonly (readonly string[])[] = [
  ['Jamur Layu', 'Tulang Tikus', 'Lumut Kering', 'Kulit Kadal', 'Sarang Laba-laba'],
  ['Sayap Kelelawar', 'Taring Serigala', 'Getah Pohon Tua', 'Akar Berbisik', 'Lilin Hitam'],
  ['Bola Mata Cyclops', 'Biji Unicorn', 'Sisik Ular Perak', 'Debu Bulan', 'Lonceng Retak'],
  ['Jantung Troll', 'Air Mata Hantu', 'Tanduk Kristal', 'Jam Pasir Terbalik', 'Madu Peri'],
  ['Telur Naga', 'Mahkota Raja Akar', 'Bintang Jatuh', 'Tulang Rusuk Menara', 'Bisikan Bulan'],
];

export const ALL_CATALOG_ITEMS: readonly { name: string; rarity: number }[] = RARITY_ITEMS.flatMap(
  (list, idx) => list.map((name) => ({ name, rarity: idx + 1 })),
);

export const ACHIEVEMENTS: readonly AchievementSpec[] = [
  {
    id: 'climb_30',
    title: 'Menembus Pos Pertama',
    desc: 'Capai anak tangga ke-30',
    target: 30,
    metric: 'best',
  },
  {
    id: 'climb_90',
    title: 'Penjelajah Awan Gelap',
    desc: 'Capai anak tangga ke-90',
    target: 90,
    metric: 'best',
  },
  {
    id: 'climb_150',
    title: 'Penjaga Menara Tua',
    desc: 'Capai anak tangga ke-150',
    target: 150,
    metric: 'best',
  },
  {
    id: 'dodge_cyclops_5',
    title: 'Bayangan di Balik Akar',
    desc: 'Hindari atau batalkan 5 serangan Cyclops',
    target: 5,
    metric: 'cyclopsDodged',
  },
  {
    id: 'oil_collector_5',
    title: 'Pemburu Minyak',
    desc: 'Ambil 5 botol minyak lentera di tangga',
    target: 5,
    metric: 'oilPicked',
  },
  {
    id: 'dark_survivor',
    title: 'Bertahan dalam Gelap',
    desc: 'Tiba di POS saat minyak lentera 0%',
    target: 1,
    metric: 'darkStationArrivals',
  },
  {
    id: 'full_load_pos',
    title: 'Kuli Puncak',
    desc: 'Setor 10 peti sekaligus ke POS',
    target: 10,
    metric: 'maxSingleDelivery',
  },
  {
    id: 'contract_master_3',
    title: 'Kurir Terpercaya',
    desc: 'Selesaikan 3 kontrak opsional POS',
    target: 3,
    metric: 'contractsDone',
  },
];

export const UPGRADES: readonly UpgradeSpec[] = [
  { key: 'bal', name: 'Keseimbangan', description: 'Beban lebih stabil, lebih jarang oleng' },
  { key: 'str', name: 'Tenaga', description: 'Berat terasa ringan, langkah lebih cepat' },
  { key: 'grip', name: 'Refleks', description: 'Geser beban lebih kuat & cepat' },
];

export const STORY_LINES: Record<number, string> = {
  1: 'Peti-peti jatuh dari atas menara. Ambil, tapi hati-hati: lumut licin.',
  12: 'Beban di punggung mulai terasa. Jaga agar tidak oleng.',
  33: 'Tiga puluh tiga langkah. Hati-hati batu tangga retak & tangan dari balik jendela!',
  60: 'Jamur-jamur pucat tumbuh di mana cahaya tak pernah singgah. Angin makin ganas.',
  90: 'Sembilan puluh. Bahaya menara mulai datang bersamaan—jangan kehabisan minyak.',
  100: 'Seratus. Udara makin tipis, kayu makin tua.',
  150: 'Ada goresan di batu: langkah orang lain, dulu sekali.',
  222: 'Pohon ini tidak tumbuh ke atas. Menaranya yang tumbuh ke bawah.',
  333: 'Kau berhenti menghitung. Tangga tidak.',
};

// Math & procedural helpers
export const clamp = (x: number, min: number, max: number): number =>
  x < min ? min : x > max ? max : x;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const smoothstep01 = (x: number): number => {
  const c = clamp(x, 0, 1);
  return c * c * (3 - 2 * c);
};

export const smoothrange = (a: number, b: number, x: number): number =>
  smoothstep01((x - a) / (b - a));

export const easeInOutQuad = (x: number): number =>
  x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;

export function rngFor(seed: number): () => number {
  let a = (seed * 2654435761 + 1013904223) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hash3 = (x: number, y: number, z: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

export const trunkRadius = (y: number): number =>
  1.85 +
  0.2 * Math.sin(y * 0.37) +
  0.13 * Math.sin(y * 0.93 + 1.3) +
  1.7 * Math.exp(-Math.max(y, 0) * 2.2);

export const polar = (r: number, a: number, y: number, out = new THREE.Vector3()): THREE.Vector3 =>
  out.set(r * Math.cos(a), y, r * Math.sin(a));

export const stepAngle = (i: number): number => -i * DT;

export const stairPosition = (k: number, out = new THREE.Vector3()): THREE.Vector3 =>
  polar(PATH_R, stepAngle(k), (k + 1) * STEP_H, out);

export const randTier = (): number => {
  const r = Math.random();
  return r < 0.5 ? 0 : r < 0.82 ? 1 : 2;
};

export const rollRarity = (r: number): number =>
  r < 0.42 ? 1 : r < 0.7 ? 2 : r < 0.87 ? 3 : r < 0.96 ? 4 : 5;

export const pickItemName = (rarity: number, r: number): string => {
  const list = RARITY_ITEMS[rarity - 1] ?? RARITY_ITEMS[0];
  return list[Math.floor(r * list.length) % list.length];
};

export const rollCrateSpecial = (k: number, r: number): CrateSpecialType | null =>
  k < 18 || r > 0.3 ? null : r < 0.16 ? 'fragile' : 'vib';

export const getAltitudeTier = (k: number): number => Math.min(3, Math.floor(Math.max(0, k) / 30));

export const stairHazardType = (k: number): StairHazardType | null => {
  if (k <= 30 || k % STATION_INTERVAL === 0) return null;
  const r = hash3(k, 17, 43);
  const crackProb = k >= 91 ? 0.145 : k >= 61 ? 0.115 : 0.085;
  const mossProb = k >= 91 ? 0.135 : k >= 61 ? 0.105 : 0.08;
  if (r < crackProb) return 'crack';
  if (r < crackProb + mossProb) return 'moss';
  return null;
};

export function makeContractForStation(posIdx: number): StationContract {
  const pool: StationContract[] = [
    {
      id: 'intact4',
      targetPos: posIdx + STATION_INTERVAL,
      title: 'KONTRAK UTUH',
      desc: 'Kirim min. 4 peti utuh tanpa jatuh ke POS berikutnya',
      reward: 18,
    },
    {
      id: 'fastOil',
      targetPos: posIdx + STATION_INTERVAL,
      title: 'KONTRAK CEPAT',
      desc: 'Capai POS berikutnya sebelum minyak lentera habis',
      reward: 15,
    },
    {
      id: 'rare2',
      targetPos: posIdx + STATION_INTERVAL,
      title: 'KONTRAK LANGKA',
      desc: 'Kirim min. 2 peti bintang ★★★+ ke POS berikutnya',
      reward: 20,
    },
  ];
  return pool[Math.floor(posIdx / STATION_INTERVAL) % pool.length];
}

export const qualityLabel = (q: number): string =>
  q >= 0.95 ? 'utuh' : q >= 0.6 ? 'lecet' : q >= 0.4 ? 'retak' : 'rusak';

export const cratePrice = (item: Pick<CargoItem, 't' | 'q' | 'r' | 'sp'>): number => {
  const baseRaw = CRATE_TIERS[item.t].basePrice * RARITY_MULTIPLIER[(item.r || 1) - 1] * item.q;
  const normalPrice = Math.max(1, Math.round(baseRaw));
  if (!item.sp) return normalPrice;
  const boosted = Math.max(1, Math.round(baseRaw * SPECIAL_BONUS_MULT[item.sp]));
  return boosted > normalPrice ? boosted : normalPrice + 1;
};

export const rarityStars = (n: number): string => '★'.repeat(n) + '☆'.repeat(5 - n);

export const upgradeCost = (level: number): number => 10 * (level + 1);
