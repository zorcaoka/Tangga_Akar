// Acak permainan. Mode biasa memakai Math.random; mode harian memakai aliran mulberry32 dari seed
// tanggal UTC agar urutan peti, amukan lava, dan hadiah sama untuk semua pemain di hari yang sama
// (selama masukan pemain serupa: pemanggilan acak mengikuti kejadian yang dipicu pemain).
let stream: (() => number) | null = null;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedGameRandom(seed: number | null): void {
  stream = seed === null ? null : mulberry32(seed);
}

export function gameRand(): number {
  return stream ? stream() : Math.random();
}

// Seed harian dari tanggal UTC: YYYYMMDD.
export function dailySeed(now = new Date()): number {
  return now.getUTCFullYear() * 10000 + (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
}

const DAILY_KEY = 'tangga-akar-daily-v1';

export interface DailyRecord {
  seed: number;
  best: number;
}

export function loadDaily(seed: number): DailyRecord {
  try {
    const raw = localStorage.getItem(DAILY_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<DailyRecord>;
      if (p && p.seed === seed) return { seed, best: Math.max(0, Math.floor(Number(p.best) || 0)) };
    }
  } catch {
    // diabaikan
  }
  return { seed, best: 0 };
}

export function saveDaily(rec: DailyRecord): void {
  try {
    localStorage.setItem(DAILY_KEY, JSON.stringify(rec));
  } catch {
    // mode privat: tidak tersimpan
  }
}
