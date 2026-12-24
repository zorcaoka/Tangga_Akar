import * as THREE from 'three';
import { gameRand } from './rng';
import type {
  AchievementId,
  AchievementSpec,
  CargoItem,
  CrateSpecialType,
  CrateTierSpec,
  LifetimeStats,
  StationContract,
  UpgradeKey,
  UpgradeSpec,
} from './types';

// Fixed-timestep simulation settings
// Versi game, ditampilkan di Panel Dev. Naikkan setiap ada perubahan:
// V2.0 = ekonomi, skill tree, lava; V2.1 = amukan lava, dagang Cyclops, tebing, balok akar, mitra, V2.2 = nomor commit otomatis di Panel Dev, V2.3 = game over baru, zona, riwayat, pengaturan, achievement tier, tanda peti khusus, tutorial, 2 pilihan kontrak, mode harian, 2 cabang skill, bundle terpisah, favicon dan metadata,
// ornamen hutan, perbaikan grafik (resolusi dinamis dimatikan), V2.4 = lava melempar naik 5 tangga, suap Cyclops dihapus, batu penghalang + palu + Pandai Besi, tambang kristal/emas, V2.5 = animasi memalu hero per klik + indikator jumlah pukulan melingkar di atas batu, V2.6 = serpihan tiap pukulan, V2.7 = tool tip simpul tambang, V2.8 = seluruh teks bahasa Inggris, Panel Dev dihapus, judul Ember Ascent, siap itch.io, V2.9 = optimasi performa (kanvas hero 0.75x, batas 30 FPS di perangkat sentuh, raster hero dilewati saat diam), V3.0.0 = alat loop agen (tools/loop, AGENTS-LOOP.md).
// V3.0.1 [hero] tudung putih membingkai wajah hitam, outline 1px hitam + 2px putih
// V3.0.2 [audio] palu per material (batu/kristal/emas), pecah + kerikil, denting bijih, soft-clip master, buffer noise 2.2 s
// V3.0.3 [hero] jubah belakang & lipatan gelap jadi massa hitam, sisi depan terkena lentera
// V3.0.4 [audio] langkah kayu: kaki bergantian, ketukan bernada acak, derit sesekali; kerikil pecah lebih hemat
// V3.0.5 [feel] benturan palu: bintang kilat, cincin kejut, kepulan debu, squash batu, hit-stop pukulan, getar HP; alat seq frame di shots.cjs
// V3.0.6 [audio] lava: gemuruh sub panjang, gelembung dan desis naik dengan bahaya; terbakar mendesis
// V3.0.7 [audio] geraman Cyclops bervokal (formant, nada goyah), peringatan tritone rendah; batas 24 suara serentak
// V3.0.8 [hero] pukulan palu: busur kecepatan 1px + garis kejut, badan condong saat hantam, palu terangkat ke belakang; raster tidak dilewati saat memalu
// V3.0.9 [audio] ambience: angin bergoyang, dengung tinggi samar, derit kayu jauh (ikut volume musik)
// V3.0.10 [feel] debu mendarat & tiap tangga saat terguling, bara naik saat kena lava, pegas kamera menunduk/terlempar, debu bertepi hitam
// V3.0.11 [audio] game over: dentum + lonceng rendah + tiga nada turun; ambience diredam sesaat saat langkah/palu/geraman/terbakar
// V3.0.12 [ui] lajur keterangan kiri-bawah: cerita + petunjuk tak menutupi hero; tombol aksi HP di atas ▲▼, label tanpa (E/CLICK) di layar sentuh
// V3.0.13 [hero] halo lentera dither Bayer 4x4 yang berkedip pelan (statis bila reduce-motion)
// V3.0.14 [perf] raster hero ~6x lebih murah di CPU (outline/ink hanya di kotak kotor, poligon scanline), piksel identik
// V3.0.15 [gameplay] tata letak per run: batu/tambang/jurang/panjang tebing diacak dari seed run (harian: seed tanggal)
// V3.0.16 [hero] beban berat: lutut menekuk, badan membungkuk, kepala tertunduk, napas berat
// V3.0.17 [world] lava: kerak hitam pekat dengan retakan putih (tanpa abu dither), cahaya lava jatuh cepat; pendar lava di shader menguatkan yang terang saja
// V3.0.18 [hero] palu diangkat ke belakang bahu dengan badan condong ke belakang (antisipasi), lentera tidak tertutup
// V3.0.19 [gameplay] lava mengejar lebih rapat (rubber-band 26, dulu 42) + batas kecepatan naik pelan setelah tangga 700 (maks 1,7)
// V3.0.20 [perf] peta bayangan lentera 256 per sisi (atlas 1024x512): isi/bandwidth bayangan 4x lebih kecil
// V3.0.21 [world] tangga: permukaan atas batu terang + sedikit pendar, sisi/bawah gelap (struktur nilai 1-bit)
// V3.0.22 [ui] cincin pukulan dijepit di bawah HUD & bergeser dari kepala hero, 1-bit murni; tooltip bijih menempel di bawah cincin
// V3.0.23 [perf] kualitas adaptif: perangkat di bawah target FPS memperbarui peta bayangan lebih jarang
// V3.0.24 [feel] bongkah batu pecah terlempar menjauhi pemain lalu memantul & diam di anak tangga; shots.cjs: urutan s5-climb/s6-mine, jatuh ditangkap saat mendarat
// V3.0.25 [feel] kilau kristal: bintang 4 sudut berdenyut di sekitar simpul tambang saat dipukul/pecah
// V3.0.26 [gameplay] ambil berani: peti diambil saat lava <=10 tangga dijual +60% di pos (baris rekap sendiri)
// V3.0.27 [perf] layar refresh tinggi non-sentuh dibatasi ~60 FPS (144 Hz -> 72, 120/240 Hz -> 60)
// V3.0.28 [ui] layar judul: logo EMBER/ASCENT besar + bara piksel, menu di lempeng bawah, HUD disembunyikan
// V3.0.29 [perf] saat dijeda adegan beku dirender ~10 FPS (hemat baterai & panas)
// V3.0.30 [ui] bilah atas HP tak bertumpuk (♪ ke menu jeda), log hanya 2 baris terbaru tanpa duplikat achievement
// V3.0.31 [world] Hutan Jamur (31-60): gugus jamur berpendar rapat di tepi tangga & batang; semua jamur berpendar samar
// V3.0.32 [ui] modal 1-bit: latar layar-kasa dither ganti redup abu, tombol nonaktif bergaris putus, kotak game over menghantam
// V3.0.33 [world] Menara Tua (91+): pagar tiang batu di tepi luar tangga, sebagian patah
// V3.0.34 [ui] cincin pukulan menyingkir ke samping tubuh hero (HP), label bijih satu baris rapat
// V3.0.35 [world] Akar Berbisik (61-90): akar melengkung dari batang di atas kepala, menjuntai di luar tepi tangga
// V3.0.36 [world] Akar Dangkal (1-30): tirai rambut akar menjuntai dari bibir luar tangga V3.1.0 = semua efek suara diganti sample ElevenLabs (public/sfx).
export const GAME_VERSION = 'V3.1.0';
export const RUN_HISTORY_MAX = 20;
declare const __GIT_COMMIT__: string; // disuntik vite.config.ts saat build
export const GAME_COMMIT: string =
  typeof __GIT_COMMIT__ !== 'undefined' ? __GIT_COMMIT__ : 'dev';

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

// Lantern oil & run fall limit constants
export const OIL_PICKUP_AMOUNT = 45;
export const OIL_DRAIN_MOVE = 1.9;
export const OIL_DRAIN_IDLE = 1.1;
export const OIL_DRAIN_PER_CRATE = 0.025;
export const RUN_FALL_LIMIT = 4; // 4 kali terbakar lava = game over; jatuh ke-4 dari tangga = diselamatkan Cyclops ke checkpoint

// Camera screen-shake & hit-stop constants
export const SHAKE_MAX_OFFSET = 0.34;
export const SHAKE_DECAY = 1.9;
export const HITSTOP_GAMEOVER_MS = 70;

// Ambang achievement (usulan, belum diuji balance).
export const LOADED_WALK_CRATES = 10; // peti yang dibawa agar langkah dihitung "Slow Porter"
export const CLEAN_DELIVERY_MIN = 5; // minimal peti agar "Clean Delivery" dihitung
export const LOW_OIL_ARRIVAL_PCT = 10; // minyak (%) di bawah ini saat tiba di POS
export const HITSTOP_LAND_MS = 45;
export const HITSTOP_LAVA_MS = 85; // jeda singkat saat terkena lava

// Resolusi dinamis: bila rata-rata frame lambat, render lebih kasar (piksel lebih besar)
// Resolusi dinamis mengubah ukuran piksel 1-bit saat FPS turun, dan itu terlihat sebagai grafik rusak.
// Dimatikan secara bawaan; aktifkan untuk uji dengan menambahkan ?dynres pada URL.
export const DYNRES_ENABLED = false;
export const DYNRES_SCALES = [1, 1.35, 1.8]; // pengali ukuran piksel per tingkat
export const DYNRES_WINDOW_FRAMES = 90;
export const DYNRES_WARMUP_FRAMES = 150;
export const DYNRES_SLOW_DT = 1 / 42; // lebih lambat dari ini -> turunkan resolusi
export const DYNRES_UP_MAX_WINDOWS = 24; // batas backoff naik resolusi (jendela 90 frame)
export const LAMP_FLICKER_MULT = 0.3; // kedip lentera (dulu 0,85): kedip kuat membuat pola dither berkelip
export const DYNRES_FAST_DT = 1 / 56; // lebih cepat dari ini (3 jendela) -> naikkan lagi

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
  { scale: 0.75, weight: 1, basePrice: 1, label: 'small', color: 0xffffff },
  { scale: 1.0, weight: 1.6, basePrice: 3, label: 'medium', color: 0xd0d0d0 },
  { scale: 1.4, weight: 2.6, basePrice: 8, label: 'large', color: 0x9c9c9c },
];

export const RARITY_MULTIPLIER: readonly number[] = [1, 1.4, 2, 3, 5];

export const RARITY_ITEMS: readonly (readonly string[])[] = [
  ['Wilted Mushroom', 'Rat Bone', 'Dry Moss', 'Lizard Skin', 'Spider Nest'],
  ['Bat Wing', 'Wolf Fang', 'Old Tree Sap', 'Whispering Root', 'Black Candle'],
  ['Cyclops Eyeball', 'Unicorn Seed', 'Silver Snake Scale', 'Moon Dust', 'Cracked Bell'],
  ['Troll Heart', 'Ghost Tear', 'Crystal Horn', 'Upside-Down Hourglass', 'Fairy Honey'],
  ['Dragon Egg', 'Root King’s Crown', 'Fallen Star', 'Tower Rib Bone', 'Moon Whisper'],
];

export const ALL_CATALOG_ITEMS: readonly { name: string; rarity: number }[] = [
  ...RARITY_ITEMS.flatMap((list, idx) => list.map((name) => ({ name, rarity: idx + 1 }))),
  { name: 'Magma Stone', rarity: 3 }, // MAGMA_STONE: tidak jatuh dari peti biasa
];

// Hadiah per tier (USULAN, belum diuji balance): perunggu 10, perak 25, emas 60.
export const ACH_TIER_REWARD = { perunggu: 10, perak: 25, emas: 60 } as const;
export const ACH_TIER_LABEL = { perunggu: 'BRONZE', perak: 'SILVER', emas: 'GOLD' } as const;

const ach = (
  id: AchievementId,
  tier: keyof typeof ACH_TIER_REWARD,
  title: string,
  desc: string,
  target: number,
  metric: AchievementSpec['metric'],
  hidden = false,
): AchievementSpec => ({ id, tier, title, desc, target, metric, reward: ACH_TIER_REWARD[tier], hidden });

export const ACHIEVEMENTS: readonly AchievementSpec[] = [
  ach('climb_30', 'perunggu', 'Through the First Post', 'Reach step 30', 30, 'best'),
  ach('climb_60', 'perunggu', 'Past the Mushroom Forest', 'Reach step 60', 60, 'best'),
  ach('climb_90', 'perak', 'Dark Cloud Explorer', 'Reach step 90', 90, 'best'),
  ach('climb_120', 'perak', 'Fog Breaker', 'Reach step 120', 120, 'best'),
  ach('climb_150', 'emas', 'Keeper of the Old Tower', 'Reach step 150', 150, 'best'),
  ach('climb_200', 'emas', 'Two Hundred Steps', 'Reach step 200', 200, 'best'),
  ach('climb_300', 'emas', 'Almost at the Top', 'Reach step 300', 300, 'best'),
  ach('gaze_cyclops_20', 'perak', 'Keep Walking', 'Be stared at by the Cyclops 20 times and keep walking', 20, 'cyclopsGazed'),
  ach('oil_collector_5', 'perunggu', 'Oil Hunter', 'Pick up 5 lantern oil bottles on the stairs', 5, 'oilPicked'),
  ach('dark_survivor', 'perak', 'Survive the Dark', 'Arrive at a post with lantern oil at 0%', 1, 'darkStationArrivals'),
  ach('full_load_pos', 'emas', 'Back of Steel', 'Deliver 16 crates to a post at once', 16, 'maxSingleDelivery'),
  ach('friend_roots_3', 'perak', 'Friend of the Roots', 'Free 3 trapped fireflies', 3, 'alliesSaved'),
  ach('contract_master_3', 'perak', 'Trusted Courier', 'Complete 3 optional post contracts', 3, 'contractsDone'),
  ach('big_crate_1', 'perunggu', 'Heavy Lifter', 'Carry one Large crate', 1, 'bigCratesPicked'),
  ach('five_star_1', 'perak', 'Shiny', 'Get a 5-star artifact', 1, 'fiveStarCollected'),
  ach('catalog_5', 'perunggu', 'Novice Collector', 'Discover 5 artifacts in the catalog', 5, 'catalogCount'),
  ach('catalog_10', 'perak', 'Collector', 'Discover 10 artifacts in the catalog', 10, 'catalogCount'),
  ach('catalog_25', 'emas', 'Tower Curator', 'Discover 25 artifacts in the catalog', 25, 'catalogCount'),
  ach('clean_delivery', 'perunggu', 'Clean Delivery', 'Deliver 5+ crates without falling on that leg', 1, 'cleanDelivery'),
  ach('low_oil_arrival', 'perak', 'Last Flame', 'Arrive at a post with oil below 10%', 1, 'lowOilArrivals'),
  ach('gaze_back_3', 'perunggu', 'Stared Back', 'Be stared at by the Cyclops 3 times', 3, 'cyclopsGazed', true),
  ach('loaded_walk_10', 'perak', 'Slow Porter', 'Walk 10 steps carrying 10 or more crates', 10, 'longestLoadedWalk', true),
];

export const UPGRADES: readonly UpgradeSpec[] = [
  { key: 'bal', name: 'Heat Resist', description: 'Slows the lava rising from below', max: MAX_UPGRADE_LEVEL },
  { key: 'str', name: 'Strength', description: 'Loads feel lighter, climbing is faster', max: MAX_UPGRADE_LEVEL },
  { key: 'grip', name: 'Agility', description: 'Speeds up your base climbing pace', max: MAX_UPGRADE_LEVEL },
  { key: 'oil', name: 'Frugal Lantern', description: 'Lantern oil drains 8% slower per level', max: 3 },
  { key: 'pick', name: 'Nimble Hands', description: 'Picking up crates is 8% faster per level', max: 3 },
];

// Efek cabang baru (usulan, belum diuji balance): pengurangan per tingkat.
export const OIL_SAVE_PER_LEVEL = 0.08;
export const PICK_SPEED_PER_LEVEL = 0.08;

export const upgradeMax = (key: UpgradeKey): number =>
  UPGRADES.find((u) => u.key === key)?.max ?? MAX_UPGRADE_LEVEL;

export const STORY_LINES: Record<number, string> = {
  1: 'Lava is rising from the base of the tower! Get close to a crate and press E, then climb fast before it catches you.',
  12: 'The weight on your back is starting to show. Don’t stop for too long.',
  33: 'Thirty-three steps. The heat from below is getting stronger. Keep climbing!',
  60: 'Pale mushrooms grow on the walls. Even stopping at a post won’t stop the lava!',
  90: 'Ninety. Use the Home Portal at a post if you need a safe rest.',
  100: 'One hundred. The air grows thin, the wood grows old, the heat still chases you.',
  150: 'There are scratches in the stone: footprints of others who fled the embers below.',
  222: 'This tree isn’t growing upward. The tower is growing downward.',
  333: 'You stopped counting. The stairs and the embers below did not.',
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

// ---- Tebing samping (mekanisme 9) ----
export const CLIFF_FIRST_STEP = 120; // segmen pertama mulai dari tangga ini
export const CLIFF_EVERY_STEPS = 80; // jarak antar-awal segmen
export const CLIFF_LEN_MIN = 8; // panjang segmen (langkah)
export const CLIFF_LEN_MAX = 14;
export const CLIFF_SPEED_MULT = 0.6; // kecepatan memanjat di tebing (0,6x)
export const CLIFF_SLIP_EVERY_MIN = 3; // tergelincir kosmetik tiap sekian detik (acak)
export const CLIFF_SLIP_EVERY_MAX = 6;
export const CLIFF_SLIP_DUR = 0.35;
export const TIRED_IDLE_SEC = 6; // diam selama ini di tangga biasa -> animasi capek
export const CLIFF_TIRED_IDLE_SEC = 4; // di tebing
export const CLIFF_REWARD_CHANCE = 0.5; // peluang peti langka di puncak segmen

// Segmen tebing ke-n: [awal, akhir) dalam indeks tangga. Digeser agar tidak memuat pos (kelipatan 50).
export const cliffRange = (n: number): [number, number] => {
  const len = CLIFF_LEN_MIN + Math.floor(layoutHash(n, 17, 3) * (CLIFF_LEN_MAX - CLIFF_LEN_MIN + 1));
  let start = CLIFF_FIRST_STEP + n * CLIFF_EVERY_STEPS;
  const nextStation = Math.ceil(start / STATION_INTERVAL) * STATION_INTERVAL;
  if (nextStation < start + len + 1) start = nextStation + 2;
  return [start, start + len];
};
export const cliffIndexAt = (i: number): number => {
  if (i < CLIFF_FIRST_STEP) return -1;
  const base = Math.floor((i - CLIFF_FIRST_STEP) / CLIFF_EVERY_STEPS);
  for (let n = Math.max(0, base - 1); n <= base + 1; n++) {
    const [a, b] = cliffRange(n);
    if (i >= a && i < b) return n;
  }
  return -1;
};
export const isCliffStep = (i: number): boolean => cliffIndexAt(i) >= 0;

// ---- Balok akar geser (mekanisme 4) ----
export const GAP_FIRST_STEP = 60; // jurang pertama muncul dari tangga ini
export const GAP_EVERY_STEPS = 32; // lebar jendela per jurang (jarak antar-jurang 22-42)
export const GAP_JITTER = 10; // sebaran posisi dalam jendela
export const GAP_MAX_LEN = 3; // panjang jurang 1..3 anak tangga
export const SLIDE_PUSH_SEC = 1.0; // detik per dorongan
export const GAP_LOG_OFFSET = 1.9; // balok bergeser keluar dari jalur sebelum pas
export const GAP_REWARD_CHANCE = 0.35; // peluang peti langka di balik jurang

// Jurang ke-n: [awal, panjang] atau null bila bentrok dengan pos/tebing. Balok bermula L tangga di bawah jurang.
export const gapRange = (n: number): [number, number] | null => {
  if (n < 0) return null;
  const g =
    GAP_FIRST_STEP + n * GAP_EVERY_STEPS + Math.floor(layoutHash(n, 41, 7) * GAP_JITTER);
  const len = 1 + Math.floor(layoutHash(n, 43, 9) * GAP_MAX_LEN);
  for (let k = g - len - 2; k <= g + len + 1; k++) {
    if (k > 0 && k % STATION_INTERVAL === 0) return null;
    if (isCliffStep(k)) return null;
  }
  return [g, len];
};
export const gapIndexAt = (i: number): number => {
  if (i < GAP_FIRST_STEP) return -1;
  const base = Math.floor((i - GAP_FIRST_STEP) / GAP_EVERY_STEPS);
  for (let n = Math.max(0, base - 1); n <= base + 1; n++) {
    const r = gapRange(n);
    if (r && i >= r[0] && i < r[0] + r[1]) return n;
  }
  return -1;
};
export const isGapStep = (i: number): boolean => gapIndexAt(i) >= 0;
// Jurang terdekat yang masih "aktif" untuk posisi i (balok di bawah atau di jurang), atau -1.
export const gapNear = (i: number): number => {
  if (i < GAP_FIRST_STEP - 6) return -1;
  const base = Math.floor((i - GAP_FIRST_STEP) / GAP_EVERY_STEPS);
  for (let n = Math.max(0, base - 1); n <= base + 1; n++) {
    const r = gapRange(n);
    if (r && i >= r[0] - r[1] - 2 && i <= r[0] + r[1] + 1) return n;
  }
  return -1;
};

// ---- Mitra (mekanisme 5): kunang-kunang ----
export const ALLY_SPAWN_CHANCE = 0.15; // per blok 60 tangga
export const ALLY_BLOCK_STEPS = 60;
export const ALLY_OIL_PER_SEC = 0.1; // minyak terpakai tambahan (setara 3 per 30 dtk)
export const ALLY_LIGHT_BONUS = 0.15; // radius lentera +15%
export const ALLY_DARK_RELIEF = 0.22; // gelap total berkurang sekian saat minyak habis
export const ALLY_LOSS_OIL_SEC = 20; // pergi bila minyak habis selama ini

export const hash3 = (x: number, y: number, z: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

// Per-run layout (gameplay V3.0.x): rocks, ore veins, chasms and cliff lengths are reshuffled every run
// from the run seed (daily mode: the date seed, so everyone climbs the same tower that day).
// Salt 0 = the classic fixed layout. Only gameplay-placement hashes use this; decoration keeps hash3.
let layoutSalt = 0;
export const setLayoutSeed = (seed: number): void => {
  layoutSalt = seed > 0 ? (Math.floor(seed) % 9973) + 1 : 0;
};
export const getLayoutSalt = (): number => layoutSalt;
export const layoutHash = (x: number, y: number, z: number): number =>
  hash3(x, y + layoutSalt * 0.618, z + layoutSalt * 0.271);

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
  const r = gameRand();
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

// Zona bernama: Shallow Roots 1-30, Mushroom Forest 31-60, Whispering Root 61-90, Old Tower 91+.
// Tangga pos (30, 60, 90) adalah anak tangga terakhir zonanya.
export const getAltitudeTier = (k: number): number =>
  Math.min(3, Math.max(0, Math.ceil(k / 30) - 1));

// Keseimbangan pasif DIHAPUS (keputusan pembuat game): oleng tidak lagi muncul hanya karena membawa
// banyak peti. Keseimbangan sekarang hanya diuji lewat skill check saat Angin.
export const balanceK = (_count: number, _totalWeight: number, _vibCount: number): number => 0;

// Pelambatan langkah dari beban: kecil di zona A, sedikit lebih besar per peti di zona B.
export const loadSlow = (count: number): number =>
  Math.min(0.4, 0.025 * Math.min(count, BASE_LOAD) + 0.02 * Math.max(0, count - BASE_LOAD));

// Pengali poin keserakahan (aditif): +0,15 per peti di atas BASE_LOAD, maks x1,9.
export const greedMult = (count: number): number => 1 + 0.15 * Math.max(0, count - BASE_LOAD);

// ---- Tantangan Lava Up dari Bawah ----
export const LAVA_START_STEP = -12; // posisi awal lava (di bawah anak tangga 0)
export const LAVA_START_GRACE_SEC = 2.5; // jeda singkat sebelum mulai naik jika belum melangkah
export const LAVA_RETURN_SAFE_STEPS = 16; // jarak aman minimal di bawah pemain saat kembali dari Home
export const LAVA_BASE_SPEED = 0.75; // anak tangga per detik (zona 0)
export const LAVA_SPEED_PER_TIER = 0.16; // tambahan kecepatan tiap zona ketinggian
export const LAVA_ALT_SCALE_DIV = 420; // tambahan bertahap sesuai ketinggian
export const LAVA_MAX_SPEED = 1.28; // batas atas kecepatan dasar (di bawah kecepatan pemain berbeban penuh ±1,74)
// Deep climb (gameplay V3.0.16, tuned with tools/loop/sim): past LAVA_DEEP_START the speed cap creeps up
// (+0.05 steps/s per 100 steps, max 1.7) so a long run never becomes safe forever. Stays well below an
// unloaded climber (1/0.42 = 2.38 steps/s): only stops (crates, rocks, posts) let the lava gain.
export const LAVA_DEEP_START = 700;
export const LAVA_DEEP_PER_100 = 0.05;
export const LAVA_DEEP_MAX = 1.7;
export const lavaSpeedCap = (idx: number): number =>
  Math.min(LAVA_DEEP_MAX, LAVA_MAX_SPEED + (Math.max(0, idx - LAVA_DEEP_START) * LAVA_DEEP_PER_100) / 100);
// Daring grab (gameplay): a crate picked up with the lava this close (steps) sells for +DARING_BONUS
// at the next post. Rewards the risky pick that the tighter lava chase now punishes.
export const DARING_GAP = 10;
export const DARING_BONUS = 0.6;
export const LAVA_STATION_SPEED_MULT = 0.35; // lava melambat saat pemain membuka menu POS
export const LAVA_RUBBER_DIST = 26; // jika pemain >26 tangga di atas lava, lava ikut mengejar lebih cepat (V3.0.16: dari 42; jarak aman tak lagi tanpa ancaman)
export const LAVA_RUBBER_MAX_BONUS = 0.55; // tambahan kecepatan mengejar saat jauh tertinggal
export const LAVA_CLOSE_STEPS = 16; // jarak mulai tampil peringatan panas/lava
export const LAVA_CRIT_STEPS = 8; // jarak bahaya kritis (banner berkedip + layar bergetar)
export const LAVA_KNOCKBACK_STEPS = 5; // terkena lava: pemain terlempar NAIK sekian anak tangga (berjalan cepat, bukan teleport)
export const LAVA_KNOCKBACK_STEP_DUR = 0.17; // detik per langkah terlempar naik
export const LAVA_PUSHBACK_SPEED = 16; // tangga/dtk: lava turun halus ke jarak aman setelah mengenai pemain
export const LAVA_HOP_COUNT = 4; // jumlah loncat kecil kesakitan setelah terkena lava
export const LAVA_HOP_DUR = 1.4; // detik total loncat kecil
export const LAVA_HOP_HEIGHT = 0.55; // tinggi loncatan pertama (unit dunia), mengecil tiap loncat
export const LAVA_ROPE_JUMP_STEPS = 10; // tarikan tali pengaman ke atas saat hampir tertelan lava
export const LAVA_POST_HIT_GAP = 11; // jarak aman setelah terpental dari lava
export const LAVA_RESCUE_SAFE_GAP = 14; // jarak aman minimal di atas lava saat diselamatkan Cyclops
// ---- Amukan lava dan pasang-surut (mekanisme 7) ----
export const SURGE_MIN_IDX = 40; // amukan baru bisa terjadi setelah tangga ini
export const SURGE_INTERVAL_MIN = 55; // detik waktu bermain antar-amukan (acak)
export const SURGE_INTERVAL_MAX = 110;
export const SURGE_INTERVAL_TIER_SHRINK = 0.04; // interval menyusut 4% per zona ketinggian
export const SURGE_MIN_GAP_TO_START = 14; // jarak lava minimal (tangga) agar amukan boleh mulai
export const SURGE_RETRY_SEC = 5; // coba lagi bila jarak belum cukup
export const SURGE_WARN_SEC = 3; // peringatan sebelum amuk
export const SURGE_SPEED_MULT = 2.4; // lava berlari sekian kali kecepatan dasar
export const SURGE_MAX_SEC = 7; // durasi amuk maksimum
export const SURGE_STOP_GAP = 8; // amuk berhenti bila jarak lava tinggal segini (tangga)
export const SURGE_EBB_SEC_MIN = 8; // lama surut (acak)
export const SURGE_EBB_SEC_MAX = 12;
export const SURGE_EBB_RETURN = 0.85; // porsi jarak hasil amuk yang dikembalikan saat surut
export const TIDE_WARN_SEC = 3; // peringatan sebelum pasang kembali
export const TIDE_LEFTOVER_MIN = 2; // peti sisa yang muncul saat surut
export const TIDE_LEFTOVER_MAX = 4;
export const MAGMA_STONE = 'Magma Stone'; // bahan langka hanya dari dasar saat surut
export const BAL_LAVA_SLOW_PER_LEVEL = 0.04; // Heat Resist: perlambat lava 4% per level
export const GRIP_SPEED_PER_LEVEL = 0.035; // Agility: percepat langkah 3.5% per level

// Nama zona untuk banner di tangga 31, 61, 91 (indeks = getAltitudeTier).
export const ZONE_NAMES = ['Shallow Roots', 'Mushroom Forest', 'Whispering Root', 'Old Tower'];

// P12: di tiap POS ditawarkan DUA dari empat kontrak (acak-deterministik menurut indeks POS).
// Pemain memilih satu atau menolak keduanya. Bonus lama tidak diubah; "LARGE CONTRACT" baru (25).
export function makeContractsForStation(posIdx: number): StationContract[] {
  const target = posIdx + STATION_INTERVAL;
  const pool: StationContract[] = [
    {
      id: 'intact4',
      targetPos: target,
      title: 'INTACT CONTRACT',
      desc: 'Deliver at least 4 intact crates to the next post without falling',
      reward: 18,
      risk: 'medium',
    },
    {
      id: 'fastOil',
      targetPos: target,
      title: 'SWIFT CONTRACT',
      desc: 'Reach the next post before the lantern oil runs out',
      reward: 15,
      risk: 'low',
    },
    {
      id: 'rare2',
      targetPos: target,
      title: 'RARE CONTRACT',
      desc: 'Deliver at least 2 crates of ★★★+ to the next post',
      reward: 20,
      risk: 'medium',
    },
    {
      id: 'big1',
      targetPos: target,
      title: 'LARGE CONTRACT',
      desc: 'Deliver at least 1 Large crate to the next post without falling',
      reward: 25,
      risk: 'high',
    },
  ];
  const n = Math.floor(posIdx / STATION_INTERVAL);
  const first = (n * 7 + 3) % pool.length;
  const second = (first + 1 + ((n * 5 + 1) % (pool.length - 1))) % pool.length;
  return [pool[first], pool[second]];
}

export const qualityLabel = (q: number): string =>
  q >= 0.95 ? 'intact' : q >= 0.6 ? 'scuffed' : q >= 0.4 ? 'cracked' : 'broken';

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
// untuk item langka. Coins tidak ikut hilang. Angka awal, perlu playtest.
export const STASH_LOSS_CHANCE = 0; // kalah kini diselamatkan Cyclops ke checkpoint, jadi gudang tidak hilang. Naikkan (>0) untuk menyalakan lagi.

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
// Hadiah bahan menurut tier: emas (60) -> bintang 4, perak (25) -> 3, perunggu (10) -> 2.
export const rewardMaterialRarity = (reward: number): number => (reward >= 60 ? 4 : reward >= 25 ? 3 : 2);

// ---- Keterangan item untuk menu (inventory, gudang, koleksi) ----
export const ITEM_DESC: Readonly<Record<string, string>> = {
  'Wilted Mushroom': 'A dried mushroom cap. It still smells of damp earth.',
  'Rat Bone': 'A tiny bone from a dweller of the root tunnels.',
  'Dry Moss': 'Moss from an old wall. Brittle and light.',
  'Lizard Skin': 'Thin skin shed in a crack in the rock.',
  'Spider Nest': 'Sticky webbing covering a dark corner.',
  'Bat Wing': 'A thin wing membrane, stiff as paper.',
  'Wolf Fang': 'Sharp, and still cold to the touch.',
  'Old Tree Sap': 'Thick sap that hardens slowly.',
  'Whispering Root': 'A small root that trembles like a whisper.',
  'Black Candle': 'A black candle with a wick that never burns out.',
  'Cyclops Eyeball': 'A huge eyeball. It feels like it’s watching you.',
  'Unicorn Seed': 'A glittering seed, warm like breath.',
  'Silver Snake Scale': 'A thin metallic scale that reflects the lantern light.',
  'Moon Dust': 'Pale dust that fell from a tower window.',
  'Cracked Bell': 'Clangs off-key even when untouched.',
  'Troll Heart': 'Still beating faintly inside the crate.',
  'Ghost Tear': 'A drop of cold water that never evaporates.',
  'Crystal Horn': 'Clear and sharp, holding a faint light.',
  'Upside-Down Hourglass': 'The sand rises instead of falling.',
  'Fairy Honey': 'Sweet and glowing. Don’t stare at it for too long.',
  'Dragon Egg': 'Warm and heavy. Something moves inside.',
  'Root King’s Crown': 'A crown woven from roots, owned by the ruler of the tree.',
  'Fallen Star': 'A star fragment still smoldering coldly.',
  'Tower Rib Bone': 'A giant bone from the skeleton of the old tower.',
  'Moon Whisper': 'A whispering silence, locked inside a crate.',
};

export const SPECIAL_INFO: Readonly<Record<'fragile' | 'vib', string>> = {
  fragile: 'FRAGILE: breaks if dropped or discarded. Price +35%.',
  vib: 'VIBRATING: shakes on your back. Price +25%.',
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
export const SPIKES_BOOST_SEC = 12; // durasi percepatan memanjat dari sepatu berpaku (detik)
export const SPIKES_SPEED_MULT = 0.72; // durasi langkah 28% lebih cepat saat sepatu berpaku aktif
export const PORTAL_ENABLED = true;
export const CONSUMABLES: readonly ConsumableSpec[] = [
  {
    id: 'oil',
    name: 'Oil Bottle',
    desc: `Refills the lantern +${OIL_BOTTLE_AMOUNT}% when used (key 1). Ends total darkness.`,
    price: 25,
    max: 3,
    enabled: true,
  },
  {
    id: 'rope',
    name: 'Safety Rope',
    desc: 'Pulls you up from the next lava hit or fall without costing a life. Activates automatically.',
    price: 60,
    max: 2,
    enabled: true,
  },
  {
    id: 'spikes',
    name: 'Spiked Boots',
    desc: `Climb 28% faster for ${SPIKES_BOOST_SEC} seconds to outrun the lava (key 2).`,
    price: 35,
    max: 3,
    enabled: true,
  },
  {
    id: 'portal',
    name: 'Home Portal',
    desc: 'Single use at a post (every 50 steps). Pauses the lava while you’re at Home; when you return to the post, the lava chases you again from below.',
    price: 150,
    max: 1,
    enabled: PORTAL_ENABLED,
  },
];
export const CONSUMABLE_BY_ID: Record<ConsumableId, ConsumableSpec> = Object.fromEntries(
  CONSUMABLES.map((c) => [c.id, c]),
) as Record<ConsumableId, ConsumableSpec>;

// ---- Home dan craft (tahap D) ----
export const MAT_MAX = 9; // batas jumlah tiap bahan craft yang dibawa
export interface CraftMaterialSpec {
  readonly name: string;
  readonly desc: string;
  readonly price: number; // koin di shop pos
}
export const CRAFT_MATERIALS: readonly CraftMaterialSpec[] = [
  { name: 'Glass Bottle', desc: 'An empty bottle with a cork. Base material for oil containers.', price: 8 },
  { name: 'Hemp Rope', desc: 'Rough rope of hemp fiber. Strong when pulled.', price: 10 },
  { name: 'Iron Nail', desc: 'Thick nails for boot soles. Rusty but sharp.', price: 12 },
  { name: 'Light Powder', desc: 'Dimly glowing dust. Too precious to use carelessly.', price: 30 },
];
export type PermanentId = 'lantern' | 'gloves';
export interface PermanentSpec {
  readonly id: PermanentId;
  readonly name: string;
  readonly desc: string;
}
export const LANTERN_DRAIN_MULT = 0.8; // Thrifty Lantern: minyak terpakai 20% lebih lambat
export const GLOVES_SPEED_MULT = 0.92; // Rubber Gloves: langkah memanjat 8% lebih cepat
export const PERMANENTS: readonly PermanentSpec[] = [
  { id: 'lantern', name: 'Thrifty Lantern', desc: 'Permanent. Lantern oil is used 20% slower.' },
  { id: 'gloves', name: 'Rubber Gloves', desc: 'Permanent. Steady grip, climbing steps are 8% faster.' },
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
  { id: 'r_oil', out: 'oil', qty: 1, needs: [{ name: 'Glass Bottle', n: 1 }, { name: 'Old Tree Sap', n: 1 }] },
  { id: 'r_rope', out: 'rope', qty: 1, needs: [{ name: 'Hemp Rope', n: 2 }, { name: 'Whispering Root', n: 1 }] },
  { id: 'r_spikes', out: 'spikes', qty: 1, needs: [{ name: 'Iron Nail', n: 2 }, { name: 'Lizard Skin', n: 1 }] },
  {
    id: 'r_portal',
    out: 'portal',
    qty: 1,
    needs: [{ name: 'Light Powder', n: 1 }, { name: 'Moon Dust', n: 1 }, { name: 'Cracked Bell', n: 1 }],
  },
  {
    id: 'r_lantern',
    out: 'lantern',
    qty: 1,
    needs: [{ name: 'Cyclops Eyeball', n: 1 }, { name: 'Light Powder', n: 2 }, { name: 'Glass Bottle', n: 1 }],
  },
  {
    id: 'r_gloves',
    out: 'gloves',
    qty: 1,
    needs: [{ name: 'Silver Snake Scale', n: 1 }, { name: 'Old Tree Sap', n: 2 }, { name: 'Hemp Rope', n: 2 }],
  },
];

// ---- Skill tree (tahap E): dibuka di Home dengan bahan langka, bukan koin ----
// Tiap cabang punya MAX_UPGRADE_LEVEL tingkat; bahan tiap tingkat makin langka.
export const SKILL_COSTS: Record<UpgradeKey, readonly (readonly RecipeNeed[])[]> = {
  bal: [
    [{ name: 'Bat Wing', n: 2 }, { name: 'Light Powder', n: 1 }],
    [{ name: 'Black Candle', n: 2 }, { name: 'Unicorn Seed', n: 1 }, { name: 'Magma Stone', n: 1 }],
    [{ name: 'Moon Dust', n: 2 }, { name: 'Magma Stone', n: 2 }, { name: 'Light Powder', n: 1 }],
    [{ name: 'Ghost Tear', n: 1 }, { name: 'Fairy Honey', n: 1 }, { name: 'Magma Stone', n: 2 }],
    [{ name: 'Fallen Star', n: 1 }, { name: 'Moon Whisper', n: 1 }, { name: 'Magma Stone', n: 3 }],
  ],
  str: [
    [{ name: 'Wolf Fang', n: 2 }, { name: 'Hemp Rope', n: 2 }],
    [{ name: 'Silver Snake Scale', n: 1 }, { name: 'Wolf Fang', n: 2 }, { name: 'Light Powder', n: 1 }],
    [{ name: 'Cyclops Eyeball', n: 1 }, { name: 'Light Powder', n: 2 }],
    [{ name: 'Troll Heart', n: 1 }, { name: 'Crystal Horn', n: 1 }, { name: 'Light Powder', n: 2 }],
    [{ name: 'Dragon Egg', n: 1 }, { name: 'Tower Rib Bone', n: 1 }, { name: 'Light Powder', n: 3 }],
  ],
  grip: [
    [{ name: 'Whispering Root', n: 2 }, { name: 'Glass Bottle', n: 1 }],
    [{ name: 'Old Tree Sap', n: 2 }, { name: 'Cracked Bell', n: 1 }, { name: 'Light Powder', n: 1 }],
    [{ name: 'Unicorn Seed', n: 2 }, { name: 'Light Powder', n: 2 }],
    [{ name: 'Upside-Down Hourglass', n: 1 }, { name: 'Crystal Horn', n: 1 }, { name: 'Light Powder', n: 2 }],
    [{ name: 'Root King’s Crown', n: 1 }, { name: 'Moon Whisper', n: 1 }, { name: 'Light Powder', n: 3 }],
  ],
  oil: [
    [{ name: 'Black Candle', n: 2 }, { name: 'Light Powder', n: 1 }],
    [{ name: 'Fairy Honey', n: 1 }, { name: 'Black Candle', n: 2 }, { name: 'Magma Stone', n: 1 }],
    [{ name: 'Moon Dust', n: 2 }, { name: 'Fairy Honey', n: 1 }, { name: 'Magma Stone', n: 2 }],
  ],
  pick: [
    [{ name: 'Hemp Rope', n: 2 }, { name: 'Wolf Fang', n: 1 }],
    [{ name: 'Silver Snake Scale', n: 1 }, { name: 'Hemp Rope', n: 2 }, { name: 'Light Powder', n: 1 }],
    [{ name: 'Cyclops Eyeball', n: 1 }, { name: 'Light Powder', n: 2 }],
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


// Nilai metrik achievement (best, jumlah katalog, atau statistik seumur hidup).
export const achievementValue = (
  spec: AchievementSpec,
  best: number,
  catalogCount: number,
  stats: LifetimeStats,
): number =>
  spec.metric === 'best' ? best : spec.metric === 'catalogCount' ? catalogCount : stats[spec.metric];

// ---- Batu penghalang + palu + tambang (V2.4) ----
// Semua angka di bawah USULAN balance, belum diuji playtest.
export interface RockMaterial {
  name: string;
  hp: number; // "nyawa" batu: jumlah klik pada palu level 0
  shade: number; // abu-abu (makin padat makin gelap), tetap 1-bit setelah dither
}
// Lima material, dari lunak sampai padat. Makin padat, makin banyak klik.
export const ROCK_MATERIALS: readonly RockMaterial[] = [
  { name: 'Clay', hp: 12, shade: 0xd8d0c0 },
  { name: 'Limestone', hp: 24, shade: 0xbab6ac },
  { name: 'Granite', hp: 42, shade: 0x9a978f },
  { name: 'Basalt', hp: 66, shade: 0x7a787c },
  { name: 'Obsidian', hp: 100, shade: 0x585866 },
];
export const ROCK_FIRST_STEP = 40; // batu pertama muncul dari tangga ini
export const ROCK_EVERY_STEPS = 34; // lebar jendela per batu
export const ROCK_JITTER = 10;
export const ROCK_TIER_DEPTH = 150; // tiap kelipatan ini tangga, bahan dasar naik satu tingkat
export const ROCK_CLEAR_COOLDOWN = 0.12; // jeda dentuman antar-klik terlalu rapat diabaikan (anti auto-clicker kasar)

// Palu di Pandai Besi (tab di POS). Level 0 = palu bawaan. dmg = nyawa batu yang berkurang per klik.
export const HAMMER_LEVELS: readonly { name: string; dmg: number; price: number }[] = [
  { name: 'Wooden Hammer', dmg: 1, price: 0 },
  { name: 'Iron Hammer', dmg: 1.6, price: 35 },
  { name: 'Steel Hammer', dmg: 2.5, price: 90 },
  { name: 'Forged Hammer', dmg: 3.8, price: 180 },
  { name: 'Mountain Hammer', dmg: 5.5, price: 340 },
  { name: 'Cyclops Hammer', dmg: 8, price: 600 },
];
export const HAMMER_MAX = HAMMER_LEVELS.length - 1;
export const hammerDmg = (lv: number): number =>
  HAMMER_LEVELS[Math.max(0, Math.min(HAMMER_MAX, lv))].dmg;
export const rockClicks = (tier: number, hammerLv: number): number =>
  Math.max(1, Math.ceil(ROCK_MATERIALS[tier].hp / hammerDmg(hammerLv)));

// Batu ke-n: [indeks tangga] atau null bila bentrok dengan pos/tebing/jurang.
export const rockStep = (n: number): number | null => {
  if (n < 0) return null;
  const s = ROCK_FIRST_STEP + n * ROCK_EVERY_STEPS + Math.floor(layoutHash(n, 61, 5) * ROCK_JITTER);
  for (let k = s - 2; k <= s + 3; k++) {
    if (k > 0 && k % STATION_INTERVAL === 0) return null;
    if (isCliffStep(k) || isGapStep(k)) return null;
  }
  return s;
};
// Material batu: naik menurut kedalaman, digoyang acak deterministik (+-1) agar bisa berubah-ubah.
export const rockTier = (n: number): number => {
  const s = rockStep(n);
  if (s === null) return 0;
  const base = Math.floor(s / ROCK_TIER_DEPTH);
  const wobble = Math.floor(layoutHash(n, 67, 11) * 3) - 1; // -1, 0, +1
  return Math.max(0, Math.min(ROCK_MATERIALS.length - 1, base + wobble));
};
export const rockIndexAt = (i: number): number => {
  if (i < ROCK_FIRST_STEP) return -1;
  const base = Math.floor((i - ROCK_FIRST_STEP) / ROCK_EVERY_STEPS);
  for (let n = Math.max(0, base - 1); n <= base + 1; n++) {
    if (rockStep(n) === i) return n;
  }
  return -1;
};
export const isRockStep = (i: number): boolean => rockIndexAt(i) >= 0;

// Tambang di dinding pohon: kristal (umum) atau emas (jarang). Maks 1 simpul per jendela,
// sebagian jendela empty, dan tidak pernah di tangga batu/jurang/tebing/pos.
export type OreKind = 'crystal' | 'gold';
export interface OreSpec {
  name: string;
  hp: number; // klik pada palu level 0
  weight: number; // berat (peti kecil = 1, besar = 2,6)
  slots: number; // jatah ruang beban (MAX_LOAD)
  t: number; // tier harga di gudang
  r: number; // rarity harga di gudang
}
export const ORE_SPECS: Record<OreKind, OreSpec> = {
  crystal: { name: 'Root Crystal', hp: 14, weight: 3.4, slots: 2, t: 2, r: 2 }, // ~11 koin
  gold: { name: 'Gold Nugget', hp: 26, weight: 5.2, slots: 3, t: 2, r: 3 }, // ~16 koin
};
export const ORE_EVERY_STEPS = 26;
export const ORE_JITTER = 14;
export const ORE_SPAWN_CHANCE = 0.7; // peluang jendela berisi simpul
export const ORE_GOLD_CHANCE = 0.28; // dari simpul yang ada
export const ORE_MAX_PER_RUN_CARRY_SLOTS = 8; // total ruang beban yang boleh diisi tambang sekaligus
export const oreStep = (n: number): number | null => {
  if (n < 0) return null;
  if (layoutHash(n, 71, 13) >= ORE_SPAWN_CHANCE) return null;
  const s = 18 + n * ORE_EVERY_STEPS + Math.floor(layoutHash(n, 73, 17) * ORE_JITTER);
  for (let k = s - 2; k <= s + 2; k++) {
    if (k > 0 && k % STATION_INTERVAL === 0) return null;
    if (isCliffStep(k) || isGapStep(k) || isRockStep(k)) return null;
  }
  return s;
};
export const oreKind = (n: number): OreKind => (layoutHash(n, 79, 19) < ORE_GOLD_CHANCE ? 'gold' : 'crystal');
export const oreIndexAt = (i: number): number => {
  if (i < 18) return -1;
  const base = Math.floor((i - 18) / ORE_EVERY_STEPS);
  for (let n = Math.max(0, base - 1); n <= base + 1; n++) {
    if (oreStep(n) === i) return n;
  }
  return -1;
};
export const oreClicks = (kind: OreKind, hammerLv: number): number =>
  Math.max(1, Math.ceil(ORE_SPECS[kind].hp / hammerDmg(hammerLv)));
