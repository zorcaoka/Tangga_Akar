import { ACHIEVEMENTS, achievementValue, upgradeMax, CONSUMABLES, CRAFT_MATERIALS, MAT_MAX, MAX_UPGRADE_LEVEL, PERMANENTS, RUN_HISTORY_MAX, clamp, HAMMER_MAX } from './constants';
import type {
  AchievementId,
  CatalogEntry,
  InvStack,
  LifetimeStats,
  RunHistoryEntry,
  SaveDataV1,
  SaveDataV2,
  UpgradeLevels,
} from './types';

const SAVE_KEY_V2 = 'tangga-akar-save-v2';
const SAVE_KEY_V1 = 'tangga-akar-save-v1';
const LEGACY_BEST_KEY = 'tangga-akar-best';
const LEGACY_DEL_KEY = 'tangga-akar-del';
const LEGACY_PTS_KEY = 'tangga-akar-pts';
const LEGACY_UP_KEY = 'tangga-akar-up';
const LEGACY_MUTE_KEY = 'tangga-akar-mute';

const VALID_ACHIEVEMENT_IDS = new Set<AchievementId>(ACHIEVEMENTS.map((a) => a.id));

export function createDefaultStats(): LifetimeStats {
  return {
    cyclopsGazed: 0,
    oilPicked: 0,
    contractsDone: 0,
    darkStationArrivals: 0,
    maxSingleDelivery: 0,
    alliesSaved: 0,
    bigCratesPicked: 0,
    fiveStarCollected: 0,
    cleanDelivery: 0,
    lowOilArrivals: 0,
    longestLoadedWalk: 0,
  };
}

export function createDefaultSave(): SaveDataV2 {
  return {
    version: 2,
    best: 0,
    delivered: 0,
    pts: 0,
    inventory: {},
    items: {},
    mats: {},
    crafted: [],
    upgrades: { bal: 0, str: 0, grip: 0, oil: 0, pick: 0 },
    audio: { muted: false, sfxVolume: 0.72 },
    catalog: {},
    achievements: [],
    stats: createDefaultStats(),
    runHistory: [],
    hammer: 0,
  };
}

function sanitizeHammer(raw: unknown): number {
  return clamp(Math.floor(Number(raw) || 0), 0, HAMMER_MAX);
}

function sanitizeHistory(raw: unknown): RunHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: RunHistoryEntry[] = [];
  for (const v of raw) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Partial<RunHistoryEntry>;
    out.push({
      t: Math.max(0, Math.floor(Number(r.t) || 0)),
      step: Math.max(0, Math.floor(Number(r.step) || 0)),
      cause: r.cause === 'lava' ? 'lava' : 'fall',
      delivered: Math.max(0, Math.floor(Number(r.delivered) || 0)),
      pts: Math.max(0, Math.floor(Number(r.pts) || 0)),
    });
  }
  return out.slice(-RUN_HISTORY_MAX);
}

function sanitizeItems(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const spec of CONSUMABLES) {
    const n = Math.floor(Number((raw as Record<string, unknown>)[spec.id]) || 0);
    if (n > 0) out[spec.id] = clamp(n, 0, spec.max);
  }
  return out;
}

function sanitizeMats(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const spec of CRAFT_MATERIALS) {
    const n = Math.floor(Number((raw as Record<string, unknown>)[spec.name]) || 0);
    if (n > 0) out[spec.name] = clamp(n, 0, MAT_MAX);
  }
  return out;
}

function sanitizeCrafted(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const ok = new Set(PERMANENTS.map((p) => p.id as string));
  return [...new Set(raw.filter((x): x is string => typeof x === 'string' && ok.has(x)))];
}

function sanitizeUpgrades(raw: Partial<UpgradeLevels> | null | undefined): UpgradeLevels {
  return {
    bal: clamp(Math.floor(Number(raw?.bal) || 0), 0, MAX_UPGRADE_LEVEL),
    str: clamp(Math.floor(Number(raw?.str) || 0), 0, MAX_UPGRADE_LEVEL),
    grip: clamp(Math.floor(Number(raw?.grip) || 0), 0, MAX_UPGRADE_LEVEL),
    oil: clamp(Math.floor(Number(raw?.oil) || 0), 0, upgradeMax('oil')),
    pick: clamp(Math.floor(Number(raw?.pick) || 0), 0, upgradeMax('pick')),
  };
}

function sanitizeInventory(raw: unknown): Record<string, InvStack> {
  const out: Record<string, InvStack> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!k || !val || typeof val !== 'object') continue;
    const v = val as Partial<InvStack>;
    const c = Math.max(0, Math.floor(Number(v.c) || 0));
    if (c <= 0 || typeof v.n !== 'string') continue;
    out[k] = {
      n: v.n,
      t: clamp(Math.floor(Number(v.t) || 0), 0, 2),
      q: clamp(Number(v.q) || 1, 0.3, 1),
      r: clamp(Math.floor(Number(v.r) || 1), 1, 5),
      sp: v.sp === 'fragile' || v.sp === 'vib' ? v.sp : null,
      m: clamp(Number(v.m) || 1, 1, 3),
      c,
    };
  }
  return out;
}

function sanitizeCatalog(raw: unknown): Record<string, CatalogEntry> {
  const out: Record<string, CatalogEntry> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!k || !val || typeof val !== 'object') continue;
    const v = val as Partial<CatalogEntry>;
    const count = Math.max(0, Math.floor(Number(v.count) || 0));
    if (count > 0 || v.fragile || v.vib) {
      out[k] = {
        count: Math.max(1, count),
        fragile: Boolean(v.fragile),
        vib: Boolean(v.vib),
      };
    }
  }
  return out;
}

function sanitizeStats(raw: unknown): LifetimeStats {
  const def = createDefaultStats();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Partial<LifetimeStats>;
  return {
    cyclopsGazed: Math.max(0, Math.floor(Number(r.cyclopsGazed) || 0)),
    oilPicked: Math.max(0, Math.floor(Number(r.oilPicked) || 0)),
    contractsDone: Math.max(0, Math.floor(Number(r.contractsDone) || 0)),
    darkStationArrivals: Math.max(0, Math.floor(Number(r.darkStationArrivals) || 0)),
    maxSingleDelivery: Math.max(0, Math.floor(Number(r.maxSingleDelivery) || 0)),
    alliesSaved: Math.max(0, Math.floor(Number(r.alliesSaved) || 0)),
    bigCratesPicked: Math.max(0, Math.floor(Number(r.bigCratesPicked) || 0)),
    fiveStarCollected: Math.max(0, Math.floor(Number(r.fiveStarCollected) || 0)),
    cleanDelivery: Math.max(0, Math.floor(Number(r.cleanDelivery) || 0)),
    lowOilArrivals: Math.max(0, Math.floor(Number(r.lowOilArrivals) || 0)),
    longestLoadedWalk: Math.max(0, Math.floor(Number(r.longestLoadedWalk) || 0)),
  };
}

function sanitizeAchievements(
  raw: unknown,
  best: number,
  stats: LifetimeStats,
  catalogCount = 0,
): AchievementId[] {
  const set = new Set<AchievementId>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && VALID_ACHIEVEMENT_IDS.has(item as AchievementId)) {
        set.add(item as AchievementId);
      }
    }
  }
  for (const spec of ACHIEVEMENTS) {
    const val = achievementValue(spec, best, catalogCount, stats);
    if (val >= spec.target) {
      set.add(spec.id);
    }
  }
  return [...set];
}

export function loadSaveData(): SaveDataV2 {
  const fallback = createDefaultSave();
  try {
    const rawV2 = localStorage.getItem(SAVE_KEY_V2);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<SaveDataV2>;
      if (parsed && parsed.version === 2) {
        const best = Math.max(0, Math.floor(Number(parsed.best) || 0));
        const stats = sanitizeStats(parsed.stats);
        return {
          version: 2,
          best,
          delivered: Math.max(0, Math.floor(Number(parsed.delivered) || 0)),
          pts: Math.max(0, Math.floor(Number(parsed.pts) || 0)),
          inventory: sanitizeInventory((parsed as Partial<SaveDataV2>).inventory),
          items: sanitizeItems((parsed as Partial<SaveDataV2>).items),
          mats: sanitizeMats((parsed as Partial<SaveDataV2>).mats),
          crafted: sanitizeCrafted((parsed as Partial<SaveDataV2>).crafted),
          upgrades: sanitizeUpgrades(parsed.upgrades),
          audio: {
            muted: Boolean(parsed.audio?.muted),
            sfxVolume: clamp(
              typeof parsed.audio?.sfxVolume === 'number' ? parsed.audio.sfxVolume : 0.72,
              0,
              1,
            ),
          },
          catalog: sanitizeCatalog(parsed.catalog),
          achievements: sanitizeAchievements(parsed.achievements, best, stats, Object.keys(sanitizeCatalog(parsed.catalog)).length),
          stats,
          runHistory: sanitizeHistory((parsed as Partial<SaveDataV2>).runHistory),
          hammer: sanitizeHammer((parsed as Partial<SaveDataV2>).hammer),
        };
      }
    }

    // Migrate SaveDataV1 -> SaveDataV2
    const rawV1 = localStorage.getItem(SAVE_KEY_V1);
    if (rawV1) {
      const parsed = JSON.parse(rawV1) as Partial<SaveDataV1>;
      if (parsed && parsed.version === 1) {
        const best = Math.max(0, Math.floor(Number(parsed.best) || 0));
        const stats = createDefaultStats();
        const migrated: SaveDataV2 = {
          version: 2,
          best,
          delivered: Math.max(0, Math.floor(Number(parsed.delivered) || 0)),
          pts: Math.max(0, Math.floor(Number(parsed.pts) || 0)),
          inventory: {},
          items: {},
          mats: {},
          crafted: [],
          upgrades: sanitizeUpgrades(parsed.upgrades),
          audio: {
            muted: Boolean(parsed.audio?.muted),
            sfxVolume: clamp(
              typeof parsed.audio?.sfxVolume === 'number' ? parsed.audio.sfxVolume : 0.72,
              0,
              1,
            ),
          },
          catalog: {},
          achievements: sanitizeAchievements([], best, stats),
          stats,
          runHistory: [],
        };
        persistSaveData(migrated);
        return migrated;
      }
    }

    // Migrate legacy keys from earlier HTML prototype if present
    const legacyBest = Math.max(0, Math.floor(Number(localStorage.getItem(LEGACY_BEST_KEY)) || 0));
    const legacyDel = Math.max(0, Math.floor(Number(localStorage.getItem(LEGACY_DEL_KEY)) || 0));
    const legacyPts = Math.max(0, Math.floor(Number(localStorage.getItem(LEGACY_PTS_KEY)) || 0));
    const legacyUpRaw = localStorage.getItem(LEGACY_UP_KEY);
    const legacyMute = localStorage.getItem(LEGACY_MUTE_KEY) === '1';
    const legacyUp = legacyUpRaw ? (JSON.parse(legacyUpRaw) as Partial<UpgradeLevels>) : undefined;

    if (legacyBest > 0 || legacyDel > 0 || legacyPts > 0 || legacyUpRaw || legacyMute) {
      const stats = createDefaultStats();
      const migrated: SaveDataV2 = {
        ...fallback,
        best: legacyBest,
        delivered: legacyDel,
        pts: legacyPts,
        upgrades: sanitizeUpgrades(legacyUp),
        audio: {
          muted: legacyMute,
          sfxVolume: fallback.audio.sfxVolume,
        },
        achievements: sanitizeAchievements([], legacyBest, stats),
        stats,
      };
      persistSaveData(migrated);
      return migrated;
    }
  } catch {
    // Ignore storage errors or corrupted JSON and return clean defaults
  }
  return fallback;
}

// P22: bila localStorage tidak bisa ditulis (mode privat/diblokir), simpan di memori sesi
// dan tandai "tidak tersimpan" agar layar judul bisa memperingatkan pemain.
let storageFailed = false;
let memorySave: SaveDataV2 | null = null;

export function isStoragePersistent(): boolean {
  return !storageFailed;
}

function storageWritable(): boolean {
  try {
    const k = 'tangga-akar-probe';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

export function persistSaveData(data: SaveDataV2): void {
  try {
    localStorage.setItem(SAVE_KEY_V2, JSON.stringify(data));
    storageFailed = false;
  } catch {
    storageFailed = true;
    memorySave = data;
  }
}

export function probeStorage(): void {
  if (!storageWritable()) storageFailed = true;
}

// Ekspor: JSON dari data tersimpan (atau salinan memori bila penyimpanan gagal).
export function exportSaveJson(): string {
  const data = storageFailed && memorySave ? memorySave : loadSaveData();
  return JSON.stringify(data, null, 2);
}

// Impor: validasi bentuk dulu; data tidak ditulis bila file salah. Mengembalikan pesan galat atau null.
export function importSaveJson(text: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return 'The file is not valid JSON.';
  }
  if (!parsed || typeof parsed !== 'object' || (parsed as { version?: unknown }).version !== 2) {
    return 'The file is not Ember Ascent save data (version 2).';
  }
  const p = parsed as Partial<SaveDataV2>;
  if (typeof p.best !== 'number' || typeof p.pts !== 'number' || typeof p.delivered !== 'number') {
    return 'Incomplete data (best/pts/delivered).';
  }
  // Lewatkan melalui sanitasi yang sama dengan pemuatan normal.
  const best = Math.max(0, Math.floor(p.best));
  const stats = sanitizeStats(p.stats);
  const clean: SaveDataV2 = {
    version: 2,
    best,
    delivered: Math.max(0, Math.floor(p.delivered)),
    pts: Math.max(0, Math.floor(p.pts)),
    inventory: sanitizeInventory(p.inventory),
    items: sanitizeItems(p.items),
    mats: sanitizeMats(p.mats),
    crafted: sanitizeCrafted(p.crafted),
    upgrades: sanitizeUpgrades(p.upgrades),
    audio: {
      muted: Boolean(p.audio?.muted),
      sfxVolume: clamp(typeof p.audio?.sfxVolume === 'number' ? p.audio.sfxVolume : 0.72, 0, 1),
    },
    catalog: sanitizeCatalog(p.catalog),
    achievements: sanitizeAchievements(p.achievements, best, stats, Object.keys(sanitizeCatalog(p.catalog)).length),
    stats,
    runHistory: sanitizeHistory(p.runHistory),
    hammer: sanitizeHammer(p.hammer),
  };
  persistSaveData(clean);
  return storageFailed ? 'Browser storage is blocked; the import cannot be saved.' : null;
}
