import * as THREE from 'three';
import type {
  AchievementSpec,
  CargoItem,
  CrateSpecialType,
  CrateTierSpec,
  StairHazardType,
  StationContract,
  UpgradeKey,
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
export const STATION_INTERVAL = 50; // pos setiap 50 anak tangga
export const CRATE_BASE_SIZE = 0.38;
export const BASE_LOAD = 10; // Sampai 10 peti: zona A, keseimbangan mati
export const MAX_LOAD = 16; // batas peti; di atas BASE_LOAD hanya skill check lebih berat, keserakahan, dan langkah lebih lambat
export const MAX_UPGRADE_LEVEL = 5;

// Lantern oil & cracked stair balancing constants
export const OIL_PICKUP_AMOUNT = 45;
export const OIL_DRAIN_MOVE = 1.9;
export const OIL_DRAIN_IDLE = 1.1;
export const OIL_DRAIN_PER_CRATE = 0.025;
// Batu rapuh, lubang, danger, dan kondisi kalah (rencana Bagian 9)
export const FRAGILE_COLLAPSE_DELAY = 0.5; // detik antara pemain pergi dan batu roboh
export const FRAGILE_CRACK_SHAKE = 0.8; // detik getar saat retak parah
export const DANGER_WINDOW = 1.0; // detik untuk menekan naik di tepi lubang
export const DANGER_WINDOW_DARK = 0.7; // sama, saat minyak 0%
export const HANG_CLIMB_DURATION = 1.5; // detik menggantung lalu naik
export const PIT_FALL_MIN_SLIDE = 2; // anak tangga minimum yang dituruni saat jatuh ke lubang
export const RUN_FALL_LIMIT = 4; // jatuh ke-4 dalam satu run = kalah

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
    reward: 20,
  },
  {
    id: 'climb_90',
    title: 'Penjelajah Awan Gelap',
    desc: 'Capai anak tangga ke-90',
    target: 90,
    metric: 'best',
    reward: 20,
  },
  {
    id: 'climb_150',
    title: 'Penjaga Menara Tua',
    desc: 'Capai anak tangga ke-150',
    target: 150,
    metric: 'best',
    reward: 20,
  },
  {
    id: 'gaze_cyclops_20',
    title: 'Tetap Melangkah',
    desc: 'Ditatap Cyclops 20 kali dan tetap melangkah',
    target: 20,
    metric: 'cyclopsGazed',
    reward: 15,
  },
  {
    id: 'oil_collector_5',
    title: 'Pemburu Minyak',
    desc: 'Ambil 5 botol minyak lentera di tangga',
    target: 5,
    metric: 'oilPicked',
    reward: 15,
  },
  {
    id: 'dark_survivor',
    title: 'Bertahan dalam Gelap',
    desc: 'Tiba di POS saat minyak lentera 0%',
    target: 1,
    metric: 'darkStationArrivals',
    reward: 15,
  },
  {
    id: 'full_load_pos',
    title: 'Punggung Baja',
    desc: 'Setor 16 peti sekaligus ke POS',
    target: 16,
    metric: 'maxSingleDelivery',
    reward: 15,
  },
  {
    id: 'contract_master_3',
    title: 'Kurir Terpercaya',
    desc: 'Selesaikan 3 kontrak opsional POS',
    target: 3,
    metric: 'contractsDone',
    reward: 15,
  },
];

export const UPGRADES: readonly UpgradeSpec[] = [
  { key: 'bal', name: 'Keseimbangan', description: 'Zona putih skill check lebih lebar saat diterpa angin' },
  { key: 'str', name: 'Tenaga', description: 'Berat terasa ringan, langkah lebih cepat' },
  { key: 'grip', name: 'Refleks', description: 'Jarum skill check bergerak lebih lambat' },
];

export const STORY_LINES: Record<number, string> = {
  1: 'Dekati peti hingga namanya muncul, lalu tekan E untuk mengambil. Bawa sebanyak yang kuat kau pikul.',
  12: 'Beban di punggung mulai terasa.',
  33: 'Tiga puluh tiga langkah. Hati-hati: batu bisa roboh dan tong menggelinding dari atas.',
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

// Zona bernama: Akar Dangkal 1-30, Hutan Jamur 31-60, Akar Berbisik 61-90, Menara Tua 91+.
// Tangga pos (30, 60, 90) adalah anak tangga terakhir zonanya.
export const getAltitudeTier = (k: number): number =>
  Math.min(3, Math.max(0, Math.ceil(k / 30) - 1));

// Keseimbangan pasif DIHAPUS (keputusan pembuat game): oleng tidak lagi muncul hanya karena membawa
// banyak peti. Keseimbangan sekarang hanya diuji lewat skill check saat Lantai Licin atau Angin.
export const balanceK = (_count: number, _totalWeight: number, _vibCount: number): number => 0;

// Pelambatan langkah dari beban: kecil di zona A, sedikit lebih besar per peti di zona B.
export const loadSlow = (count: number): number =>
  Math.min(0.4, 0.025 * Math.min(count, BASE_LOAD) + 0.02 * Math.max(0, count - BASE_LOAD));

// Pengali poin keserakahan (aditif): +0,15 per peti di atas BASE_LOAD, maks x1,9.
export const greedMult = (count: number): number => 1 + 0.15 * Math.max(0, count - BASE_LOAD);

// Peluang batu rapuh per tangga (10.8): 1-20 nol, lalu naik per zona.
export const fragileProb = (k: number): number =>
  k <= 20 ? 0 : k <= 30 ? 0.04 : k <= 60 ? 0.07 : k <= 90 ? 0.11 : 0.15;

// Satu undian per anak tangga (Bagian 9.5): r < pRapuh = rapuh, r < pRapuh + pLumut = lumut.
// Tangga pos dan satu di atas/bawahnya tidak pernah rapuh. Dua batu rapuh tidak pernah berurutan,
// jadi tidak ada dua lubang berturut-turut. Hasilnya tetap selama satu run (seed per run).
const nearStation = (k: number): boolean => {
  const m = k % STATION_INTERVAL;
  return m === 0 || m === 1 || m === STATION_INTERVAL - 1;
};

const isFragileRaw = (k: number, seed: number): boolean => {
  if (k <= 20 || nearStation(k)) return false;
  if (hash3(k, 17, seed) >= fragileProb(k)) return false;
  return !isFragileRaw(k - 1, seed);
};

// ---- Hazard RNG (Tong Menggelinding dan Angin) ----
export const HAZARD_GRACE_STEPS = 10; // tidak ada hazard tong/angin sampai anak tangga ini
export const HAZARD_P_BASE = 0.08; // peluang dasar per anak tangga
export const HAZARD_P_GROWTH = 0.03; // tambahan peluang per HAZARD_GROWTH_EVERY anak tangga
export const HAZARD_GROWTH_EVERY = 20;
export const HAZARD_PRE_POS_STEPS = 3; // tangga sebelum pos yang peluangnya dikali
export const HAZARD_PRE_POS_MULT = 2;
export const HAZARD_P_MAX = 0.45;

export const hazardProb = (k: number): number => {
  if (k <= HAZARD_GRACE_STEPS) return 0;
  const m = k % STATION_INTERVAL;
  const prePos = m >= STATION_INTERVAL - HAZARD_PRE_POS_STEPS;
  const base = HAZARD_P_BASE + HAZARD_P_GROWTH * Math.floor(k / HAZARD_GROWTH_EVERY);
  return Math.min(HAZARD_P_MAX, base * (prePos ? HAZARD_PRE_POS_MULT : 1));
};

// Batu rapuh tetap seperti sebelumnya. RNG hazardProb: separuh tangga bertanda 'wind' (embusan,
// tanpa mesh), separuh 'barrel' (tong menggelinding dari atas). Tangga pos tidak pernah berhazard.
// Saat angin masih dalam jeda, tangga 'wind' tidak berefek (diputuskan di simulasi).
export const stairHazardType = (k: number, seed: number): StairHazardType | null => {
  if (k <= 0 || k % STATION_INTERVAL === 0) return null;
  if (isFragileRaw(k, seed)) return 'fragile';
  if (hash3(k, 23, seed) >= hazardProb(k)) return null;
  return hash3(k, 29, seed) < 0.5 ? 'wind' : 'barrel';
};

// ---- Tong menggelinding dan lompat ----
export const BARREL_SPAWN_AHEAD = 9; // tong muncul sekian anak tangga di atas pemain
export const BARREL_SPEED = 3.4; // anak tangga per detik saat menggelinding turun
export const BARREL_HIT_RADIUS = 0.45; // jarak (anak tangga) yang dianggap bertabrakan
export const BARREL_CLEAR_HEIGHT = 0.8; // tinggi lompat minimum (unit dunia) untuk melewati tong
export const BARREL_RADIUS = 0.8; // jari-jari tong (unit dunia)
export const BARREL_LENGTH = 1.5; // panjang tong (unit dunia)
export const JUMP_DURATION = 0.85; // detik di udara
export const JUMP_HEIGHT = 2.4; // tinggi puncak lompat (unit dunia)
export const JUMP_COOLDOWN = 0.2; // jeda sebelum bisa melompat lagi

// ---- Skill check keseimbangan (setengah lingkaran, jarum, sweet spot) ----
export const SKILL_ARC = 180;
export const SKILL_ATTEMPTS = 3;
export const SKILL_HITS_NEEDED = 2;
export const SKILL_LEAD_IN = 0.4; // detik tanda bahaya (segitiga !) sebelum indikator dan jarum muncul
export const SKILL_GAP = 0.35; // jeda pendek antar percobaan (detik)
export const SKILL_RESULT_FLASH = 0.25;
export const SKILL_STABILIZE = 2.0; // detik kebal hazard setelah lolos
export const SKILL_SORTED = { base: 48, penalty: 1.2, min: 26, omegaMult: 1 } as const;
export const SKILL_UNSORTED = { base: 28, penalty: 1.8, min: 14, omegaMult: 1.35 } as const;
export const SKILL_OMEGA_BASE = 150; // derajat per detik
export const SKILL_OMEGA_SCALE = 0.9; // jarum 10% lebih lambat dari tabel awal (permintaan playtest)
export const SKILL_PASSES_TO_MISS = 2; // jarum harus menyapu 2 kali (bolak-balik) tanpa ditekan baru dihitung meleset
export const EDGE_TEETER_DUR = 0.7; // detik animasi hampir jatuh di tepi lubang
export const SKILL_OMEGA_PER_BOX = 3.5;
// Upgrade lama dipakai ulang secara kecil (nama jelas, bisa disetel): Keseimbangan melebarkan sweet spot,
// Refleks memperlambat jarum.
export const SKILL_BAL_WIDEN_PER_LEVEL = 1.5;
export const SKILL_GRIP_SLOW_PER_LEVEL = 0.03;

// Kenyamanan awal: zona putih dilebarkan dan jarum diperlambat di anak tangga awal, lalu bertahap
// kembali ke angka tabel sampai SKILL_EASE_END_STEP. Supaya pemain baru tidak ditekan di awal.
export const SKILL_EASE_END_STEP = 150;
export const SKILL_EASE_WIDEN = 0.6; // tambahan lebar relatif di tangga 0 (x1,6)
export const SKILL_EASE_SLOW = 0.12; // jarum paling lambat 12% di tangga 0
export const SKILL_MAX_WIDTH = 100; // derajat, batas atas setelah pelebaran
const skillEase = (idx: number): number => 1 - clamp(idx / SKILL_EASE_END_STEP, 0, 1); // 1 -> 0

export const skillSweetWidth = (boxes: number, sorted: boolean, balLevel: number, idx = 9999): number => {
  const p = sorted ? SKILL_SORTED : SKILL_UNSORTED;
  const base = Math.max(p.min, p.base - boxes * p.penalty) + SKILL_BAL_WIDEN_PER_LEVEL * balLevel;
  return Math.min(SKILL_MAX_WIDTH, base * (1 + SKILL_EASE_WIDEN * skillEase(idx)));
};

export const skillOmega = (boxes: number, sorted: boolean, gripLevel: number, idx = 9999): number => {
  const p = sorted ? SKILL_SORTED : SKILL_UNSORTED;
  return (
    (SKILL_OMEGA_BASE * p.omegaMult + boxes * SKILL_OMEGA_PER_BOX) *
    SKILL_OMEGA_SCALE *
    (1 - SKILL_GRIP_SLOW_PER_LEVEL * gripLevel) *
    (1 - SKILL_EASE_SLOW * skillEase(idx))
  );
};

// ---- Angin ----
export const WIND_DUR_MIN = 4;
export const WIND_DUR_MAX = 8;
export const WIND_COOLDOWN_SEC = 12; // jeda minimum setelah angin selesai

// ---- Ledge grab ----
export const LEDGE_WINDOW_BASE = 1.35;
export const LEDGE_WINDOW_PER_BOX = 0.03;
export const LEDGE_WINDOW_MIN = 0.75;
export const ledgeWindow = (boxes: number): number =>
  Math.max(LEDGE_WINDOW_MIN, LEDGE_WINDOW_BASE - boxes * LEDGE_WINDOW_PER_BOX);

// Nama zona untuk banner di tangga 31, 61, 91 (indeks = getAltitudeTier).
export const ZONE_NAMES = ['Akar Dangkal', 'Hutan Jamur', 'Akar Berbisik', 'Menara Tua'];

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


// ---- Tahap B ekonomi: gudang bahan dan koin ----
// Peluang tiap satuan gudang hilang saat kalah (jatuh ke-4). Acak per satuan, tanpa perlindungan
// untuk item langka. Koin tidak ikut hilang. Angka awal, perlu playtest.
export const GUDANG_LOSS_CHANCE = 0; // kalah kini diselamatkan Cyclops ke checkpoint, jadi gudang tidak hilang. Naikkan (>0) untuk menyalakan lagi.

// ---- Checkpoint dan penyelamatan Cyclops (jatuh ke-4) ----
export const RESCUE_REACH_DUR = 2.2; // tangan menjulur ke pemain yang terkapar
export const RESCUE_LIFT_DUR = 1.6; // mengangkat pemain, layar mulai gelap
export const RESCUE_CARRY_DUR = 1.0; // layar gelap, pemain dipindah ke checkpoint
export const RESCUE_PLACE_DUR = 2.2; // tangan menurunkan pemain di pos checkpoint
export const RESCUE_RELEASE_DUR = 1.4; // tangan melepas dan menarik diri, pemain mulai pusing
export const RESCUE_STABLE_AFTER = 3.0; // detik kebal hazard setelah diselamatkan (animasi pusing)
export const RESCUE_FALLEN_LIFT = 0.62; // tinggi pusat badan pemain saat terkapar di tangga (reach & lift)
export const RESCUE_HERO_LIFT = 1.60; // tinggi pusat badan pemain saat berdiri pusing di pos (place & release)
export const RESCUE_LIFT_HEIGHT = 1.3; // tinggi tambahan saat pemain diangkat dari pijakan
export const RESCUE_HAND_SCALE = 1.45; // tangan Cyclops diperbesar saat menggenggam agar muat membungkus pemain
export const RESCUE_ARM_THICK = 1.2; // lengan ditebalkan seiring tangan yang diperbesar
export const RESCUE_PALM_OFFSET = 1.02; // jarak pergelangan ke pusat kantong genggaman (telapak + jari melengkung)
export const RESCUE_PALM_BEHIND = 0.65; // telapak digeser menjauhi kamera: sprite pemain di depan telapak, jari melengkung di depan sprite
export const RESCUE_SPRITE_DEPTH = 0.25; // sprite pemain digeser ke arah kamera dari titik genggam

// Hadiah kontrak dan achievement kini berupa bahan. Rarity bahan ditentukan dari besar hadiah lama.
export const rewardMaterialRarity = (reward: number): number => (reward >= 20 ? 4 : reward >= 17 ? 3 : 2);

// ---- Keterangan item untuk menu (inventory, gudang, koleksi) ----
export const ITEM_DESC: Readonly<Record<string, string>> = {
  'Jamur Layu': 'Tudung jamur kering. Masih berbau tanah lembap.',
  'Tulang Tikus': 'Tulang kecil dari penghuni lorong akar.',
  'Lumut Kering': 'Lumut dari dinding tua. Rapuh dan ringan.',
  'Kulit Kadal': 'Kulit tipis yang rontok di celah batu.',
  'Sarang Laba-laba': 'Jaring lengket yang menutup sudut gelap.',
  'Sayap Kelelawar': 'Selaput sayap tipis, kaku seperti kertas.',
  'Taring Serigala': 'Runcing dan masih dingin saat disentuh.',
  'Getah Pohon Tua': 'Getah pekat yang mengeras perlahan.',
  'Akar Berbisik': 'Akar kecil yang bergetar mirip bisikan.',
  'Lilin Hitam': 'Lilin hitam dengan sumbu yang tak pernah habis.',
  'Bola Mata Cyclops': 'Bola mata besar. Terasa sedang mengawasimu.',
  'Biji Unicorn': 'Biji berkilau, hangat seperti napas.',
  'Sisik Ular Perak': 'Sisik logam tipis yang memantulkan cahaya lentera.',
  'Debu Bulan': 'Debu pucat yang jatuh dari jendela menara.',
  'Lonceng Retak': 'Berdentang sumbang meski tak disentuh.',
  'Jantung Troll': 'Masih berdenyut pelan di dalam peti.',
  'Air Mata Hantu': 'Setetes air dingin yang tak pernah menguap.',
  'Tanduk Kristal': 'Bening dan tajam, menyimpan cahaya samar.',
  'Jam Pasir Terbalik': 'Pasirnya naik, bukan turun.',
  'Madu Peri': 'Manis dan bercahaya. Jangan terlalu lama menatapnya.',
  'Telur Naga': 'Hangat dan berat. Sesuatu bergerak di dalamnya.',
  'Mahkota Raja Akar': 'Mahkota anyaman akar milik penguasa pohon.',
  'Bintang Jatuh': 'Serpihan bintang yang masih membara dingin.',
  'Tulang Rusuk Menara': 'Tulang raksasa dari kerangka menara tua.',
  'Bisikan Bulan': 'Sunyi yang berbisik, terkurung dalam peti.',
};

export const SPECIAL_INFO: Readonly<Record<'fragile' | 'vib', string>> = {
  fragile: 'RAPUH: pecah bila terjatuh atau dibuang. Harga +35%.',
  vib: 'GETAR: bergetar di punggung. Harga +25%.',
};

export const RARITY_NAMES: readonly string[] = ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Ultra Rare'];

// ---- Shop pos: item pakai-habis (tahap C) ----
export type ConsumableId = 'oil' | 'rope' | 'spikes' | 'portal';
export interface ConsumableSpec {
  readonly id: ConsumableId;
  readonly name: string;
  readonly desc: string;
  readonly price: number; // koin
  readonly max: number; // batas jumlah yang dibawa
  readonly enabled: boolean; // false = belum bisa dibeli
}
export const OIL_BOTTLE_AMOUNT = 45; // +% minyak lentera per botol cadangan
export const SPIKES_CHARGES = 3; // jumlah skill check yang dibantu satu pasang sepatu berpaku
export const SPIKES_WIDTH_BONUS = 0.4; // zona putih +40% selama sepatu berpaku aktif
export const PORTAL_ENABLED = true;
export const CONSUMABLES: readonly ConsumableSpec[] = [
  {
    id: 'oil',
    name: 'Botol Minyak',
    desc: `Isi lentera +${OIL_BOTTLE_AMOUNT}% saat dipakai (tombol 1). Memadamkan gelap total.`,
    price: 25,
    max: 3,
    enabled: true,
  },
  {
    id: 'rope',
    name: 'Tali Pengaman',
    desc: 'Menahan SATU jatuh berikutnya (lubang atau tong) tanpa menambah hitungan jatuh. Aktif otomatis.',
    price: 60,
    max: 2,
    enabled: true,
  },
  {
    id: 'spikes',
    name: 'Sepatu Berpaku',
    desc: `Zona putih skill check +${Math.round(SPIKES_WIDTH_BONUS * 100)}% untuk ${SPIKES_CHARGES} skill check berikutnya (tombol 2).`,
    price: 35,
    max: 3,
    enabled: true,
  },
  {
    id: 'portal',
    name: 'Portal Pulang',
    desc: 'Sekali pakai, hanya di pos kelipatan 50. Membawamu ke Rumah yang tenang; setelahnya kamu kembali ke pos yang sama.',
    price: 150,
    max: 1,
    enabled: PORTAL_ENABLED,
  },
];
export const CONSUMABLE_BY_ID: Record<ConsumableId, ConsumableSpec> = Object.fromEntries(
  CONSUMABLES.map((c) => [c.id, c]),
) as Record<ConsumableId, ConsumableSpec>;

// ---- Rumah dan craft (tahap D) ----
export const MAT_MAX = 9; // batas jumlah tiap bahan craft yang dibawa
export interface CraftMaterialSpec {
  readonly name: string;
  readonly desc: string;
  readonly price: number; // koin di shop pos
}
export const CRAFT_MATERIALS: readonly CraftMaterialSpec[] = [
  { name: 'Botol Kaca', desc: 'Botol kosong bertutup gabus. Bahan dasar wadah minyak.', price: 8 },
  { name: 'Tali Rami', desc: 'Tali kasar dari serat rami. Kuat ditarik.', price: 10 },
  { name: 'Paku Besi', desc: 'Paku tebal untuk sol sepatu. Berkarat tapi tajam.', price: 12 },
  { name: 'Serbuk Cahaya', desc: 'Debu berpendar redup. Terlalu mahal untuk dipakai sembarangan.', price: 30 },
];
export type PermanentId = 'lantern' | 'gloves';
export interface PermanentSpec {
  readonly id: PermanentId;
  readonly name: string;
  readonly desc: string;
}
export const LANTERN_DRAIN_MULT = 0.8; // Lentera Hemat: minyak terpakai 20% lebih lambat
export const GLOVES_OMEGA_CUT = 0.08; // Sarung Karet: jarum skill check 8% lebih lambat
export const PERMANENTS: readonly PermanentSpec[] = [
  { id: 'lantern', name: 'Lentera Hemat', desc: 'Permanen. Minyak lentera terpakai 20% lebih lambat.' },
  { id: 'gloves', name: 'Sarung Karet', desc: 'Permanen. Jarum skill check bergerak 8% lebih lambat.' },
];
export interface RecipeNeed {
  readonly name: string; // nama bahan artefak ATAU bahan craft
  readonly n: number;
}
export interface RecipeSpec {
  readonly id: string;
  readonly out: ConsumableId | PermanentId;
  readonly qty: number;
  readonly needs: readonly RecipeNeed[];
}
export const RECIPES: readonly RecipeSpec[] = [
  { id: 'r_oil', out: 'oil', qty: 1, needs: [{ name: 'Botol Kaca', n: 1 }, { name: 'Getah Pohon Tua', n: 1 }] },
  { id: 'r_rope', out: 'rope', qty: 1, needs: [{ name: 'Tali Rami', n: 2 }, { name: 'Akar Berbisik', n: 1 }] },
  { id: 'r_spikes', out: 'spikes', qty: 1, needs: [{ name: 'Paku Besi', n: 2 }, { name: 'Kulit Kadal', n: 1 }] },
  {
    id: 'r_portal',
    out: 'portal',
    qty: 1,
    needs: [{ name: 'Serbuk Cahaya', n: 1 }, { name: 'Debu Bulan', n: 1 }, { name: 'Lonceng Retak', n: 1 }],
  },
  {
    id: 'r_lantern',
    out: 'lantern',
    qty: 1,
    needs: [{ name: 'Bola Mata Cyclops', n: 1 }, { name: 'Serbuk Cahaya', n: 2 }, { name: 'Botol Kaca', n: 1 }],
  },
  {
    id: 'r_gloves',
    out: 'gloves',
    qty: 1,
    needs: [{ name: 'Sisik Ular Perak', n: 1 }, { name: 'Getah Pohon Tua', n: 2 }, { name: 'Tali Rami', n: 2 }],
  },
];

// ---- Skill tree (tahap E): dibuka di Rumah dengan bahan langka, bukan koin ----
// Tiap cabang punya MAX_UPGRADE_LEVEL tingkat; bahan tiap tingkat makin langka.
export const SKILL_COSTS: Record<UpgradeKey, readonly (readonly RecipeNeed[])[]> = {
  bal: [
    [{ name: 'Sayap Kelelawar', n: 2 }, { name: 'Serbuk Cahaya', n: 1 }],
    [{ name: 'Lilin Hitam', n: 2 }, { name: 'Biji Unicorn', n: 1 }, { name: 'Serbuk Cahaya', n: 1 }],
    [{ name: 'Debu Bulan', n: 2 }, { name: 'Serbuk Cahaya', n: 2 }],
    [{ name: 'Air Mata Hantu', n: 1 }, { name: 'Madu Peri', n: 1 }, { name: 'Serbuk Cahaya', n: 2 }],
    [{ name: 'Bintang Jatuh', n: 1 }, { name: 'Bisikan Bulan', n: 1 }, { name: 'Serbuk Cahaya', n: 3 }],
  ],
  str: [
    [{ name: 'Taring Serigala', n: 2 }, { name: 'Tali Rami', n: 2 }],
    [{ name: 'Sisik Ular Perak', n: 1 }, { name: 'Taring Serigala', n: 2 }, { name: 'Serbuk Cahaya', n: 1 }],
    [{ name: 'Bola Mata Cyclops', n: 1 }, { name: 'Serbuk Cahaya', n: 2 }],
    [{ name: 'Jantung Troll', n: 1 }, { name: 'Tanduk Kristal', n: 1 }, { name: 'Serbuk Cahaya', n: 2 }],
    [{ name: 'Telur Naga', n: 1 }, { name: 'Tulang Rusuk Menara', n: 1 }, { name: 'Serbuk Cahaya', n: 3 }],
  ],
  grip: [
    [{ name: 'Akar Berbisik', n: 2 }, { name: 'Botol Kaca', n: 1 }],
    [{ name: 'Getah Pohon Tua', n: 2 }, { name: 'Lonceng Retak', n: 1 }, { name: 'Serbuk Cahaya', n: 1 }],
    [{ name: 'Biji Unicorn', n: 2 }, { name: 'Serbuk Cahaya', n: 2 }],
    [{ name: 'Jam Pasir Terbalik', n: 1 }, { name: 'Tanduk Kristal', n: 1 }, { name: 'Serbuk Cahaya', n: 2 }],
    [{ name: 'Mahkota Raja Akar', n: 1 }, { name: 'Bisikan Bulan', n: 1 }, { name: 'Serbuk Cahaya', n: 3 }],
  ],
};

// ---- Panel Dev (pengujian adegan, menu, dan sumber daya) ----
export const DEV_STORAGE_PREFIX = 'tangga-akar';
export const DEV_TELEPORT_PRESETS: readonly number[] = [1, 12, 33, 49, 50, 99, 100, 150, 300];
export const DEV_OIL_PRESETS: readonly number[] = [100, 30, 0];
export const DEV_CARGO_PRESETS: readonly number[] = [0, 5, 10, 16];
export const DEV_ARTIFACT_GRANT_COUNT = 3;
export const DEV_MIN_CYCLOPS_STEP = 10;
export const DEV_RESCUE_MIN_OFFSET = 2;
export const DEV_EDGE_SEARCH_MAX = 200;

