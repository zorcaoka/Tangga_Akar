import { AudioEngine } from './audio';
import {
  ACHIEVEMENTS,
  ALL_CATALOG_ITEMS,
  BASE_LOAD,
  CRATE_BASE_SIZE,
  CRATE_TIERS,
  DANGER_WINDOW,
  DANGER_WINDOW_DARK,
  CONSUMABLES,
  CONSUMABLE_BY_ID,
  BARREL_CLEAR_HEIGHT,
  BARREL_HIT_RADIUS,
  BARREL_SPAWN_AHEAD,
  BARREL_SPEED,
  JUMP_COOLDOWN,
  JUMP_DURATION,
  JUMP_HEIGHT,
  CRAFT_MATERIALS,
  DEV_ARTIFACT_GRANT_COUNT,
  DEV_EDGE_SEARCH_MAX,
  DEV_RESCUE_MIN_OFFSET,
  GLOVES_OMEGA_CUT,
  LANTERN_DRAIN_MULT,
  MAT_MAX,
  PERMANENTS,
  PORTAL_ENABLED,
  RECIPES,
  SKILL_COSTS,
  type RecipeNeed,
  EDGE_TEETER_DUR,
  OIL_BOTTLE_AMOUNT,
  SPIKES_CHARGES,
  SPIKES_WIDTH_BONUS,
  type ConsumableId,
  RESCUE_CARRY_DUR,
  RESCUE_LIFT_DUR,
  RESCUE_PLACE_DUR,
  RESCUE_REACH_DUR,
  RESCUE_RELEASE_DUR,
  RESCUE_STABLE_AFTER,
  SKILL_ARC,
  SKILL_PASSES_TO_MISS,
  SKILL_ATTEMPTS,
  SKILL_GAP,
  SKILL_HITS_NEEDED,
  SKILL_LEAD_IN,
  SKILL_RESULT_FLASH,
  SKILL_STABILIZE,
  WIND_COOLDOWN_SEC,
  WIND_DUR_MAX,
  WIND_DUR_MIN,
  ledgeWindow,
  skillOmega,
  skillSweetWidth,
  FRAGILE_COLLAPSE_DELAY,
  FRAGILE_CRACK_SHAKE,
  HANG_CLIMB_DURATION,
  HITSTOP_GAMEOVER_MS,
  HITSTOP_LAND_MS,
  MAX_LOAD,
  MAX_UPGRADE_LEVEL,
  OIL_DRAIN_IDLE,
  OIL_DRAIN_MOVE,
  OIL_DRAIN_PER_CRATE,
  OIL_PICKUP_AMOUNT,
  PIT_FALL_MIN_SLIDE,
  RUN_FALL_LIMIT,
  SPT,
  STATION_INTERVAL,
  STEP_DIST,
  STEP_H,
  STORY_LINES,
  TAU,
  ZONE_NAMES,
  balanceK,
  clamp,
  cratePrice,
  getAltitudeTier,
  greedMult,
  GUDANG_LOSS_CHANCE,
  loadSlow,
  makeContractForStation,
  pickItemName,
  qualityLabel,
  randTier,
  rollCrateSpecial,
  rewardMaterialRarity,
  rollRarity,
  stairHazardType,
  stepAngle,
} from './constants';
import type { CrateManager } from './crates';
import type { CyclopsWatcher } from './environment';
import type { WorldMaterials } from './materials';
import { loadSaveData, persistSaveData } from './storage';
import type {
  AchievementId,
  InvStack,
  InvStackView,
  RescueState,
  AudioSettings,
  BalanceState,
  CargoItem,
  CatalogEntry,
  ContractHudStatus,
  FallState,
  FragileStone,
  GameFlowState,
  GameOverStats,
  HudSnapshot,
  LifetimeStats,
  LogEntry,
  PickingState,
  PointsFeedbackEvent,
  AchievementEvent,
  PuttingState,
  RecapResult,
  RecapRow,
  SkillOverlay,
  StairHazardType,
  StationContract,
  UpgradeKey,
  UpgradeLevels,
  WorldCrate,
  WorldOilPickup,
} from './types';
import type { WorldManager } from './world';

// Jeda antar angin (detik, acak seragam) per zona: Akar Dangkal, Hutan Jamur, Akar Berbisik, Menara Tua.

interface ActiveWind {
  dir: -1 | 1;
  timer: number;
  force: number;
}


export interface PendingPickupRaw {
  id: number;
  name: string;
  stars: number;
  worldX: number;
  worldY: number;
  worldZ: number;
}

interface SkillState {
  source: 'wind' | 'jump';
  total: number; // jumlah percobaan
  need: number; // hit minimum untuk lolos
  pass: number; // sapuan jarum yang sudah lewat tanpa ditekan pada percobaan ini
  attempt: number;
  phase: 'lead' | 'sweep' | 'gap';
  t: number;
  angle: number;
  dir: 1 | -1;
  center: number;
  width: number;
  omega: number;
  sorted: boolean;
  results: ('hit' | 'miss')[];
  flash: 'hit' | 'miss' | null;
  flashT: number;
}

export class GameSimulation {
  public flow: GameFlowState = 'title';
  public autoPaused = false;
  public idx = 0;
  public from = -1;
  public prog = 1;
  public stepDur = 0.42;
  public moveDir: 1 | -1 = 1;
  public stepId = 0;
  public stepContIn = false;
  public hit = 0;
  public facing: 1 | -1 = 1;

  public cargo: CargoItem[] = [];
  public readonly bal: BalanceState = { b: 0, v: 0, fail: 0, nt: 2.5 };
  public fallS: FallState | null = null;
  public dizzy = 0;
  public picking: PickingState | null = null;
  public putting: PuttingState | null = null;

  public oil = 100;
  public oilDepletedThisLeg = false;
  public wind: ActiveWind | null = null;
  private windCd = 4;
  // Skill check keseimbangan (hanya dipicu Lantai Licin atau Angin).
  public skill: SkillState | null = null;
  // Tepi lubang: teeter (animasi hampir jatuh, menahan pemain) lalu ready (boleh lompat lewat skill check 1x).
  public edge: { phase: 'teeter' | 'ready'; t: number } | null = null;
  // Checkpoint: pos terakhir yang pernah dikunjungi. Jatuh ke-4 diselamatkan tangan Cyclops ke sini.
  public checkpointIdx = 0;
  public rescue: RescueState | null = null;
  public slipTilt = 0; // kemiringan sprite saat terpeleset
  private stableT = 0; // kebal hazard setelah lolos skill check
  // Tong menggelinding: pos dalam satuan anak tangga (turun). jumpT < 0 = tidak sedang melompat.
  public barrel: { pos: number; hit: boolean; passed: boolean; roll: number } | null = null;
  public jumpT = -1;
  private jumpCd = 0;
  private skillBanner: { text: string; t: number } | null = null;
  private loadTip = false; // tooltip beban: muncul saat mengambil peti, hilang saat berjalan lagi
  // Batu rapuh, lubang, danger (Bagian 9). Status disimpan di sini agar selamat dari rebuild chunk.
  public runSeed = 0;
  public readonly fragile = new Map<number, FragileStone>();
  public danger: { t: number; win: number } | null = null;
  public climb: { to: number } | null = null;
  public runFalls = 0;
  private dangerSeq = 0;
  private pendingSlip = false;
  private zoneSeen = new Set<number>();
  private simTime = 0;
  private oilPanicTimer = 0;

  public maxStepSession = 0;
  public activeContract: StationContract | null = null;
  public offeredContract: StationContract | null = null;
  public legFalls = 0;
  private passedBaseLoadLogged = false;
  public gameOverStats: GameOverStats | null = null;

  public inL = false;
  public inR = false;
  public holdDir: -1 | 0 | 1 = 0;
  public queuedDir: -1 | 0 | 1 = 0;

  public best: number;
  public delivered: number;
  public pts: number; // koin (hanya dari menjual bahan)
  public inventory: Record<string, InvStack>;
  public items: Record<string, number>;
  public mats: Record<string, number>;
  public crafted: string[];
  public spikeCharges = 0;
  public upgrades: UpgradeLevels;
  public audioSettings: AudioSettings;
  public catalog: Record<string, CatalogEntry>;
  public achievements: AchievementId[];
  public stats: LifetimeStats;

  public storyText: string | null = null;
  public showHint = false;
  public flashKey = 0;
  public pendingTrauma = 0;
  public pendingHitStopMs = 0;
  public logs: LogEntry[] = [];
  public recap: RecapResult | null = null;

  private storyTimer = 0;
  private hintTimer = 0;
  private crateSpawnTimer = 9;
  private pickSeen = false;
  private nextLogId = 1;
  private logTimers = new Map<number, number>();
  private hudDirty = true;
  private prevOilWarn = false;
  private prevOilEmpty = false;
  private prevBalAbsBucket = 0;
  private prevHazardSig = '';
  private pickupEventSeq = 0;
  private pendingPickupRaw: PendingPickupRaw | null = null;
  private pointsEventSeq = 0;
  private pendingPointsDelta = 0;
  private achievementEventSeq = 0;
  private pendingAchievementEvents: AchievementEvent[] = [];

  private readonly audio: AudioEngine;
  private readonly world: WorldManager;
  private readonly crates: CrateManager;
  private readonly cyclops: CyclopsWatcher;
  private readonly materials: WorldMaterials;

  constructor(
    audio: AudioEngine,
    world: WorldManager,
    crates: CrateManager,
    cyclops: CyclopsWatcher,
    materials: WorldMaterials,
  ) {
    this.audio = audio;
    this.world = world;
    this.crates = crates;
    this.cyclops = cyclops;
    this.materials = materials;

    const saved = loadSaveData();
    this.best = saved.best;
    this.delivered = saved.delivered;
    this.pts = saved.pts;
    this.inventory = { ...saved.inventory };
    this.items = { ...saved.items };
    this.mats = { ...saved.mats };
    this.crafted = [...saved.crafted];
    this.upgrades = { ...saved.upgrades };
    this.audioSettings = { ...saved.audio };
    this.catalog = { ...saved.catalog };
    this.achievements = [...saved.achievements];
    this.stats = { ...saved.stats };
    this.audio.setSettings(this.audioSettings);

    this.newRunSeed();
    this.crates.hazard = {
      isPit: (k) => this.isPit(k),
      isFragile: (k) => this.hazardAt(k) === 'fragile',
    };
    this.crates.onCrateLand = (k) => this.onCrateLanded(k);
  }

  private save(): void {
    persistSaveData({
      version: 2,
      best: this.best,
      delivered: this.delivered,
      pts: this.pts,
      inventory: { ...this.inventory },
      items: { ...this.items },
      mats: { ...this.mats },
      crafted: [...this.crafted],
      upgrades: { ...this.upgrades },
      audio: { ...this.audioSettings },
      catalog: { ...this.catalog },
      achievements: [...this.achievements],
      stats: { ...this.stats },
    });
  }

  private addTrauma(amount: number): void {
    this.pendingTrauma = Math.min(1, this.pendingTrauma + amount);
  }

  private addHitStop(ms: number): void {
    if (ms > this.pendingHitStopMs) {
      this.pendingHitStopMs = ms;
    }
  }

  // ---- Gudang bahan (tahap B) ----
  private invKey(n: string, t: number, q: number, sp: string | null, m: number): string {
    return `${n}|${t}|${q.toFixed(2)}|${sp ?? ''}|${m.toFixed(2)}`;
  }

  private stackUnitValue(st: InvStack): number {
    return Math.round(cratePrice({ t: st.t, q: st.q, r: st.r, sp: st.sp }) * st.m);
  }

  private addToInventory(o: CargoItem, mult: number, count = 1): void {
    const q = Math.round(o.q * 100) / 100;
    const m = Math.round(mult * 100) / 100;
    const key = this.invKey(o.n, o.t, q, o.sp, m);
    const cur = this.inventory[key];
    this.inventory = {
      ...this.inventory,
      [key]: cur
        ? { ...cur, c: cur.c + count }
        : { n: o.n, t: o.t, q, r: o.r || 1, sp: o.sp, m, c: count },
    };
  }

  // Hadiah kontrak/achievement: satu bahan, rarity menurut besar hadiah. Mengembalikan namanya.
  private grantRewardMaterial(reward: number): string {
    const rar = rewardMaterialRarity(reward);
    const name = pickItemName(rar, Math.random());
    this.addToInventory({ t: 1, q: 1, r: rar, n: name, sp: null }, 1);
    return name;
  }

  public sellStack(key: string, all = false): void {
    const st = this.inventory[key];
    if (!st || this.flow !== 'station') return;
    const n = all ? st.c : 1;
    const gain = this.stackUnitValue(st) * n;
    const rest = st.c - n;
    const next = { ...this.inventory };
    if (rest > 0) next[key] = { ...st, c: rest };
    else delete next[key];
    this.inventory = next;
    this.pts += gain;
    this.queuePointsGain(gain);
    this.save();
    this.audio.playWoodTap(0.85);
    this.addLog(`Jual ${n}× ${st.n}: +● ${gain}`);
    this.hudDirty = true;
  }

  // ---- Item pakai-habis (tahap C) ----
  public buyItem(id: ConsumableId): void {
    const spec = CONSUMABLE_BY_ID[id];
    if (!spec || this.flow !== 'station') return;
    const have = this.items[id] ?? 0;
    if (!spec.enabled) {
      this.addLog(`${spec.name} belum tersedia.`);
      return;
    }
    if (have >= spec.max) {
      this.addLog(`Kamu sudah membawa ${spec.name} maksimal (${spec.max}).`);
      return;
    }
    if (this.pts < spec.price) {
      this.addLog(`Koin tidak cukup untuk ${spec.name} (● ${spec.price}).`);
      return;
    }
    this.pts -= spec.price;
    this.items = { ...this.items, [id]: have + 1 };
    this.save();
    this.audio.playWoodTap(0.9);
    this.addLog(`Beli ${spec.name}: -● ${spec.price}`);
    this.hudDirty = true;
  }

  public useItem(id: ConsumableId): void {
    if (this.flow !== 'playing' || this.skill || this.fallS || this.rescue || this.picking || this.putting) return;
    const have = this.items[id] ?? 0;
    if (id === 'rope') {
      this.addLog(have > 0 ? 'Tali pengaman aktif otomatis saat kamu hampir jatuh.' : 'Kamu tidak membawa tali pengaman.');
      return;
    }
    if (have <= 0) {
      this.addLog(`Kamu tidak membawa ${CONSUMABLE_BY_ID[id]?.name ?? 'item itu'}.`);
      return;
    }
    if (id === 'oil') {
      if (this.oil >= 95) {
        this.addLog('Lentera masih penuh.');
        return;
      }
      this.oil = Math.min(100, this.oil + OIL_BOTTLE_AMOUNT);
      this.oilDepletedThisLeg = false;
      this.audio.playOilPickup();
      this.addLog(`Botol minyak dipakai (+${OIL_BOTTLE_AMOUNT}%).`);
    } else if (id === 'spikes') {
      if (this.spikeCharges > 0) {
        this.addLog('Sepatu berpaku sudah terpasang.');
        return;
      }
      this.spikeCharges = SPIKES_CHARGES;
      this.audio.playWoodTap(0.8);
      this.addLog(`Sepatu berpaku terpasang untuk ${SPIKES_CHARGES} skill check.`);
    } else {
      return;
    }
    const left = have - 1;
    const next = { ...this.items };
    if (left > 0) next[id] = left;
    else delete next[id];
    this.items = next;
    this.save();
    this.hudDirty = true;
  }

  // ---- Rumah dan craft (tahap D) ----
  public buyMaterial(name: string): void {
    const spec = CRAFT_MATERIALS.find((m) => m.name === name);
    if (!spec || this.flow !== 'station') return;
    const have = this.mats[name] ?? 0;
    if (have >= MAT_MAX) {
      this.addLog(`${name} sudah penuh (${MAT_MAX}).`);
      return;
    }
    if (this.pts < spec.price) {
      this.addLog(`Koin tidak cukup untuk ${name} (● ${spec.price}).`);
      return;
    }
    this.pts -= spec.price;
    this.mats = { ...this.mats, [name]: have + 1 };
    this.save();
    this.audio.playWoodTap(0.9);
    this.addLog(`Beli ${name}: -● ${spec.price}`);
    this.hudDirty = true;
  }

  public usePortal(): void {
    if (this.flow !== 'station' || !this.stationHere() || !PORTAL_ENABLED) return;
    if ((this.items.portal ?? 0) <= 0) {
      this.addLog('Kamu tidak membawa portal pulang.');
      return;
    }
    const next = { ...this.items };
    if (next.portal > 1) next.portal--;
    else delete next.portal;
    this.items = next;
    this.flow = 'home';
    this.oil = 100;
    this.dizzy = 0;
    this.recap = null;
    this.save();
    this.audio.playScrape();
    this.addLog('Portal terbuka. Kamu pulang ke Rumah.');
    this.hudDirty = true;
  }

  public leaveHome(): void {
    if (this.flow !== 'home') return;
    this.flow = 'station';
    this.recap = null;
    this.audio.playWoodTap(0.7);
    this.addLog(`Kembali ke POS ${this.idx}.`);
    this.hudDirty = true;
  }

  // Jumlah bahan (artefak di gudang atau bahan craft) menurut nama.
  public countMaterial(name: string): number {
    let n = this.mats[name] ?? 0;
    for (const st of Object.values(this.inventory)) if (st.n === name) n += st.c;
    return n;
  }

  // Pakai bahan craft dulu, lalu tumpukan gudang bernilai terendah.
  private consumeNeeds(needs: readonly RecipeNeed[]): void {
    const mats = { ...this.mats };
    const inv = { ...this.inventory };
    for (const nd of needs) {
      let left = nd.n;
      const fromMat = Math.min(left, mats[nd.name] ?? 0);
      if (fromMat > 0) {
        mats[nd.name] -= fromMat;
        if (mats[nd.name] <= 0) delete mats[nd.name];
        left -= fromMat;
      }
      if (left > 0) {
        const stacks = Object.entries(inv)
          .filter(([, st]) => st.n === nd.name)
          .sort((a, b) => this.stackUnitValue(a[1]) - this.stackUnitValue(b[1]));
        for (const [key, st] of stacks) {
          if (left <= 0) break;
          const take = Math.min(left, st.c);
          left -= take;
          if (st.c - take > 0) inv[key] = { ...st, c: st.c - take };
          else delete inv[key];
        }
      }
    }
    this.mats = mats;
    this.inventory = inv;
  }

  public craft(id: string): void {
    if (this.flow !== 'home') return;
    const rc = RECIPES.find((r) => r.id === id);
    if (!rc) return;
    const isPerm = PERMANENTS.some((p) => p.id === rc.out);
    if (isPerm && this.crafted.includes(rc.out)) {
      this.addLog('Kamu sudah memilikinya.');
      return;
    }
    if (!isPerm) {
      const spec = CONSUMABLE_BY_ID[rc.out as ConsumableId];
      if ((this.items[rc.out] ?? 0) + rc.qty > spec.max) {
        this.addLog(`${spec.name} sudah penuh (${spec.max}).`);
        return;
      }
    }
    for (const nd of rc.needs) {
      if (this.countMaterial(nd.name) < nd.n) {
        this.addLog(`Bahan kurang: ${nd.name} ×${nd.n}.`);
        return;
      }
    }
    this.consumeNeeds(rc.needs);
    if (isPerm) {
      this.crafted = [...this.crafted, rc.out];
    } else {
      this.items = { ...this.items, [rc.out]: (this.items[rc.out] ?? 0) + rc.qty };
    }
    this.save();
    this.audio.playThud();
    const nm = isPerm
      ? (PERMANENTS.find((p) => p.id === rc.out)?.name ?? rc.out)
      : CONSUMABLE_BY_ID[rc.out as ConsumableId].name;
    this.addLog(`Berhasil membuat ${nm}!`);
    this.hudDirty = true;
  }

  public sellAll(): void {
    if (this.flow !== 'station') return;
    let gain = 0;
    let units = 0;
    for (const st of Object.values(this.inventory)) {
      gain += this.stackUnitValue(st) * st.c;
      units += st.c;
    }
    if (units <= 0) return;
    this.inventory = {};
    this.pts += gain;
    this.queuePointsGain(gain);
    this.save();
    this.audio.playWoodTap(0.95);
    this.addLog(`Jual semua gudang (${units}): +● ${gain}`);
    this.hudDirty = true;
  }

  // Saat kalah: tiap satuan gudang punya peluang acak yang sama untuk hilang. Mengembalikan [hilang, selamat].
  private loseInventorySome(): [number, number] {
    let lost = 0;
    let kept = 0;
    const next: Record<string, InvStack> = {};
    for (const [key, st] of Object.entries(this.inventory)) {
      let survive = 0;
      for (let i = 0; i < st.c; i++) {
        if (Math.random() < GUDANG_LOSS_CHANCE) lost++;
        else survive++;
      }
      kept += survive;
      if (survive > 0) next[key] = { ...st, c: survive };
    }
    this.inventory = next;
    return [lost, kept];
  }

  private inventoryView(): InvStackView[] {
    return Object.entries(this.inventory)
      .map(([key, st]) => ({ ...st, key, unitValue: this.stackUnitValue(st) }))
      .sort((a, b) => b.unitValue * b.c - a.unitValue * a.c);
  }

  private queuePointsGain(delta: number): void {
    if (delta > 0) {
      this.pendingPointsDelta += delta;
    }
  }

  public consumePendingPickup(): PendingPickupRaw | null {
    const raw = this.pendingPickupRaw;
    this.pendingPickupRaw = null;
    return raw;
  }

  public consumePendingPointsGain(): PointsFeedbackEvent | null {
    if (this.pendingPointsDelta <= 0) return null;
    const ev: PointsFeedbackEvent = {
      id: ++this.pointsEventSeq,
      delta: this.pendingPointsDelta,
    };
    this.pendingPointsDelta = 0;
    return ev;
  }

  public consumePendingAchievements(): AchievementEvent[] {
    if (this.pendingAchievementEvents.length === 0) return [];
    const events = this.pendingAchievementEvents;
    this.pendingAchievementEvents = [];
    return events;
  }

  private checkAchievements(): void {
    const owned = new Set(this.achievements);
    let unlocked = false;
    for (const spec of ACHIEVEMENTS) {
      if (owned.has(spec.id)) continue;
      const val = spec.metric === 'best' ? this.best : this.stats[spec.metric];
      if (val >= spec.target) {
        owned.add(spec.id);
        unlocked = true;
        // Hadiah hanya diberikan sekali: id yang sudah ada di owned tidak pernah diproses ulang.
        const mat = this.grantRewardMaterial(spec.reward);
        this.pendingAchievementEvents.push({
          id: ++this.achievementEventSeq,
          title: spec.title,
          reward: spec.reward,
          material: mat,
        });
        this.addLog(`REKOR TERBUKA: ${spec.title}! +${mat}`);
      }
    }
    if (unlocked) {
      this.achievements = [...owned];
      this.audio.playAchievement();
      this.save();
      this.hudDirty = true;
    }
  }

  private recordDeliveredCrates(items: CargoItem[]): void {
    if (items.length === 0) return;
    const nextCatalog = { ...this.catalog };
    for (const o of items) {
      const prev = nextCatalog[o.n] ?? { count: 0, fragile: false, vib: false };
      nextCatalog[o.n] = {
        count: prev.count + 1,
        fragile: prev.fragile || o.sp === 'fragile',
        vib: prev.vib || o.sp === 'vib',
      };
    }
    this.catalog = nextCatalog;
    if (items.length > this.stats.maxSingleDelivery) {
      this.stats = { ...this.stats, maxSingleDelivery: items.length };
    }
    if (this.oil <= 0) {
      this.stats = { ...this.stats, darkStationArrivals: this.stats.darkStationArrivals + 1 };
    }
  }

  public recordCyclopsGaze(): void {
    this.stats = { ...this.stats, cyclopsGazed: this.stats.cyclopsGazed + 1 };
    this.checkAchievements();
    this.save();
    this.hudDirty = true;
  }

  public markDirty(): void {
    this.hudDirty = true;
  }

  public consumeDirty(): boolean {
    if (!this.hudDirty) return false;
    this.hudDirty = false;
    return true;
  }

  public get load(): number {
    return this.cargo.length;
  }

  // Peringatan dini: tangga di depan (idx+1) berhazard tong/angin. Angin saat jeda tidak berefek.
  private aheadHazardText(): string | null {
    const ht = this.hazardAt(this.idx + 1);
    if (ht === 'barrel') return '▲ TONG MENGGELINDING DI DEPAN';
    if (ht === 'wind' && this.windCd <= 0 && !this.wind) return '▲ ANGIN KENCANG DI DEPAN';
    return null;
  }

  public skillView(): SkillOverlay | null {
    const sk = this.skill;
    if (!sk) return null;
    return {
      phase: sk.phase,
      angle: sk.angle,
      sweetStart: sk.center - sk.width / 2,
      sweetEnd: sk.center + sk.width / 2,
      results: sk.results,
      attempts: sk.total,
      flash: sk.flash,
      sorted: sk.sorted,
    };
  }

  public totalWeight(): number {
    return this.cargo.reduce((sum, item) => sum + CRATE_TIERS[item.t].weight, 0);
  }

  // Intensitas keseimbangan 0..1. 0 = zona A (1-10 peti): keseimbangan mati.
  public balK(): number {
    if (this.cargo.length <= BASE_LOAD) return 0;
    const vibCount = this.cargo.filter((o) => o.sp === 'vib').length;
    return balanceK(this.cargo.length, this.totalWeight(), vibCount);
  }

  private kickBalance(base: number, perK: number): void {
    const k = this.balK();
    if (k <= 0) return;
    this.bal.v += (Math.random() < 0.5 ? -1 : 1) * (base + perK * k);
  }

  private slowFactor(): number {
    const slow =
      1 +
      loadSlow(this.load) * (1 - 0.12 * this.upgrades.str) +
      0.3 * this.dizzy +
      (this.oil <= 0 ? 0.18 : 0);
    return Math.min(slow, 1.8);
  }

  public getEstStepDur(): number {
    return 0.42 * this.slowFactor();
  }

  public isStepContinuingOut(): boolean {
    if (
      this.flow !== 'playing' ||
      this.fallS ||
      this.climb ||
      this.danger ||
      this.edge ||
      this.skill ||
      this.pendingSlip ||
      this.picking ||
      this.putting
    ) {
      return false;
    }
    const nextDir = this.queuedDir !== 0 ? this.queuedDir : this.holdDir;
    if (nextDir !== this.moveDir) return false;
    const nextIdx = this.idx + nextDir;
    return nextIdx >= 0 && !this.isPit(nextIdx);
  }

  public stationHere(): boolean {
    return this.idx > 0 && this.idx % STATION_INTERVAL === 0;
  }

  public adjCrate(): { c: WorldCrate; d: 1 | -1 } | null {
    const dirs: (1 | -1)[] = [this.moveDir, (this.moveDir * -1) as 1 | -1];
    for (const d of dirs) {
      const k = this.idx + d;
      if (k < 0) continue;
      const c = this.crates.crates.get(k);
      if (c && !c.fall && c.mesh.visible) {
        return { c, d };
      }
    }
    return null;
  }

  public adjOil(): { o: WorldOilPickup; d: 1 | -1 } | null {
    const dirs: (1 | -1)[] = [this.moveDir, (this.moveDir * -1) as 1 | -1];
    for (const d of dirs) {
      const k = this.idx + d;
      if (k < 0) continue;
      const o = this.crates.oilPickups.get(k);
      if (o && o.mesh.visible) {
        return { o, d };
      }
    }
    return null;
  }

  private collectOilAt(k: number): boolean {
    const oilItem = this.crates.oilPickups.get(k);
    if (!oilItem) return false;
    this.crates.takenOil.add(oilItem.id);
    this.crates.removeOilPickup(oilItem);
    this.oil = Math.min(100, this.oil + OIL_PICKUP_AMOUNT);
    this.stats = { ...this.stats, oilPicked: this.stats.oilPicked + 1 };
    this.audio.playOilPickup();
    this.addLog(`Minyak lentera ditemukan! (+${OIL_PICKUP_AMOUNT}%)`);
    this.checkAchievements();
    this.save();
    this.hudDirty = true;
    return true;
  }

  public showStory(text: string, durationSec = 4.2): void {
    this.storyText = text;
    this.storyTimer = durationSec;
    this.hudDirty = true;
  }

  public addLog(text: string): void {
    const id = this.nextLogId++;
    const next = [...this.logs, { id, text }];
    while (next.length > 3) {
      const removed = next.shift();
      if (removed) this.logTimers.delete(removed.id);
    }
    this.logs = next;
    this.logTimers.set(id, 5);
    this.hudDirty = true;
  }

  public clearInputs(): void {
    this.inL = false;
    this.inR = false;
    this.holdDir = 0;
    this.queuedDir = 0;
  }

  public start(): void {
    if (this.flow !== 'title') return;
    this.audio.unlock();
    this.flow = 'playing';
    this.autoPaused = false;
    this.showStory(STORY_LINES[1], 4.2);
    this.showHint = true;
    this.hintTimer = 9;
    this.hudDirty = true;
  }

  public pause(auto = false): void {
    if (this.flow !== 'playing') return;
    this.clearInputs();
    this.flow = 'paused';
    this.autoPaused = auto;
    this.hudDirty = true;
  }

  public resume(): void {
    if (this.flow !== 'paused') return;
    this.audio.unlock();
    this.flow = 'playing';
    this.autoPaused = false;
    this.hudDirty = true;
  }

  public togglePause(): void {
    if (this.flow === 'playing') {
      this.pause(false);
    } else if (this.flow === 'paused') {
      this.resume();
    } else if (this.flow === 'station') {
      this.closeStation();
    }
  }

  public restartRun(): void {
    this.clearInputs();
    this.idx = 0;
    this.from = -1;
    this.prog = 1;
    this.stepDur = 0.42;
    this.moveDir = 1;
    this.stepId = 0;
    this.stepContIn = false;
    this.hit = 0;
    this.cargo = [];
    this.bal.b = 0;
    this.bal.v = 0;
    this.bal.fail = 0;
    this.bal.nt = 2.5;
    this.fallS = null;
    this.dizzy = 0;
    this.picking = null;
    this.putting = null;
    this.recap = null;
    this.oil = 100;
    this.spikeCharges = 0;
    this.oilDepletedThisLeg = false;
    this.oilPanicTimer = 0;
    this.wind = null;
    this.windCd = 4;
    this.barrel = null;
    this.jumpT = -1;
    this.jumpCd = 0;
    this.skill = null;
    this.edge = null;
    this.loadTip = false;
    this.rescue = null;
    this.checkpointIdx = 0;
    this.world.clearCheckpoints();
    this.slipTilt = 0;
    this.stableT = 0;
    this.skillBanner = null;
    this.fragile.clear();
    this.danger = null;
    this.climb = null;
    this.runFalls = 0;
    this.pendingSlip = false;
    this.zoneSeen.clear();
    this.newRunSeed();
    this.maxStepSession = 0;
    this.activeContract = null;
    this.offeredContract = null;
    this.legFalls = 0;
    this.passedBaseLoadLogged = false;
    this.gameOverStats = null;
    this.crateSpawnTimer = 9;
    this.pendingTrauma = 0;
    this.pendingHitStopMs = 0;
    this.pendingPickupRaw = null;
    this.pendingPointsDelta = 0;
    this.logs = [];
    this.logTimers.clear();
    this.prevOilWarn = false;
    this.prevOilEmpty = false;
    this.prevBalAbsBucket = 0;
    this.prevHazardSig = '';

    this.crates.clearAll();
    this.world.reset(0);
    this.cyclops.reset(this.materials);
    this.flow = 'playing';
    this.autoPaused = false;
    this.showStory(STORY_LINES[1], 4.2);
    this.addLog('Pendakian baru dimulai!');
    this.hudDirty = true;
  }

  public triggerGameOver(): void {
    if (this.flow === 'gameover') return;
    this.clearInputs();
    this.flow = 'gameover';
    this.autoPaused = false;
    this.recap = null;
    this.audio.playThud();
    this.flashKey++;
    this.addTrauma(0.9);
    this.addHitStop(HITSTOP_GAMEOVER_MS);
    const [lostUnits, keptUnits] = this.loseInventorySome();
    if (lostUnits > 0) this.save();
    this.gameOverStats = {
      maxStepSession: this.maxStepSession,
      maxDistanceMeters: +(this.maxStepSession * STEP_DIST).toFixed(1),
      delivered: this.delivered,
      pts: this.pts,
      lostUnits,
      keptUnits,
    };
    this.hudDirty = true;
  }

  public setBalanceInput(left: boolean, right: boolean): void {
    if (this.flow !== 'playing' || this.fallS) return;
    this.inL = left;
    this.inR = right;
  }

  public setMoveHold(dir: -1 | 0 | 1): void {
    if (this.flow !== 'playing' && dir !== 0) return;
    this.holdDir = dir;
  }

  public setMuted(muted: boolean): void {
    this.audioSettings = { ...this.audioSettings, muted };
    this.audio.setSettings(this.audioSettings);
    this.save();
    this.hudDirty = true;
  }

  public setSfxVolume(volume: number): void {
    const clamped = clamp(volume, 0, 1);
    this.audioSettings = {
      muted: clamped <= 0,
      sfxVolume: clamped,
    };
    this.audio.setSettings(this.audioSettings);
    this.save();
    this.hudDirty = true;
  }

  // ===== Batu rapuh, lubang, danger (Bagian 9) =====
  private newRunSeed(): void {
    this.runSeed = Math.floor(Math.random() * 1000000) + 1;
    this.world.bindRun(this.runSeed, this.fragile);
  }

  public hazardAt(k: number): StairHazardType | null {
    return stairHazardType(k, this.runSeed);
  }

  public isPit(k: number): boolean {
    return this.fragile.get(k)?.collapsed === true;
  }

  private getFragile(k: number): FragileStone | null {
    if (this.hazardAt(k) !== 'fragile') return null;
    let fs = this.fragile.get(k);
    if (!fs) {
      fs = { hits: 0, collapsed: false, leaveTimer: -1, shake: 0, fall: 0 };
      this.fragile.set(k, fs);
    }
    return fs;
  }

  private playerOn(k: number): boolean {
    return this.idx === k || (this.prog < 1 && this.from === k);
  }

  // Jumlah anak tangga yang bisa dituruni (maks n) tanpa melewati lubang atau dasar tangga.
  private slideLimit(n: number): number {
    let s = 0;
    for (let j = 1; j <= n; j++) {
      const t = this.idx - j;
      if (t < 0 || this.isPit(t)) break;
      s = j;
    }
    return s;
  }

  // Satu injakan: pijakan karakter mendarat, tergelincir lumut mendarat, mendarat setelah naik, atau peti mendarat.
  private stompFragile(k: number): void {
    const fs = this.getFragile(k);
    if (!fs || fs.collapsed || fs.hits >= 2) return;
    fs.hits = fs.hits === 0 ? 1 : 2;
    this.world.setHazardLook(k, true);
    if (fs.hits === 1) {
      this.audio.playNoise(0.1, 0.3, 'lowpass', 260, 1.1);
    } else {
      fs.shake = FRAGILE_CRACK_SHAKE;
      this.audio.playNoise(0.18, 0.5, 'lowpass', 210, 1.3);
    }
  }

  private onCrateLanded(k: number): void {
    const fs = this.getFragile(k);
    if (fs && !fs.collapsed) this.stompFragile(k);
  }

  private collapseStone(k: number, fs: FragileStone): void {
    fs.collapsed = true;
    fs.fall = 0.7;
    fs.shake = 0;
    const cr = this.crates.crates.get(k);
    if (cr && this.picking?.cr !== cr) {
      this.crates.removeCrate(cr);
    }
    if (Math.abs(k - this.idx) < 14) {
      this.audio.playShatter();
      this.addTrauma(0.08);
    }
    this.hudDirty = true;
  }

  private updateFragile(dt: number): void {
    for (const [k, fs] of this.fragile) {
      const hm = this.world.getHazardMesh(k);
      if (fs.collapsed) {
        if (fs.fall > 0) {
          fs.fall = Math.max(0, fs.fall - dt);
          if (hm) {
            const u = 1 - fs.fall / 0.7;
            hm.mesh.position.y = -3.2 * u * u;
            if (fs.fall <= 0) hm.mesh.visible = false;
          }
        }
        continue;
      }
      if (fs.shake > 0) {
        fs.shake = Math.max(0, fs.shake - dt);
        if (hm) {
          const f = fs.shake / FRAGILE_CRACK_SHAKE;
          hm.mesh.position.y = Math.sin(this.simTime * 62) * 0.02 * f - (1 - f) * 0.05;
        }
      }
      if (fs.hits >= 2) {
        if (this.playerOn(k)) {
          fs.leaveTimer = -1;
        } else if (fs.leaveTimer < 0) {
          fs.leaveTimer = FRAGILE_COLLAPSE_DELAY;
        } else {
          fs.leaveTimer -= dt;
          if (fs.leaveTimer <= 0) this.collapseStone(k, fs);
        }
      }
    }
  }

  // ---- Checkpoint dan penyelamatan Cyclops ----
  private activateCheckpoint(k: number): void {
    if (k <= this.checkpointIdx) return;
    this.checkpointIdx = k;
    this.world.setCheckpoint(k);
    this.showStory(`CHECKPOINT POS ${k} TERSIMPAN`, 2.6);
    this.addLog(`Checkpoint disimpan di POS ${k}. Tanda lentera menyala.`);
    this.audio.playWoodTap(0.95);
    this.hudDirty = true;
  }

  private startRescue(): void {
    if (this.rescue) return;
    this.loseInventorySome(); // no-op selama GUDANG_LOSS_CHANCE = 0
    this.rescue = {
      stage: 'reach',
      t: 0,
      dur: RESCUE_REACH_DUR,
      from: this.idx,
      to: this.checkpointIdx,
    };
    this.clearInputs();
    this.queuedDir = 0;
    this.holdDir = 0;
    this.audio.playGrowl();
    this.addLog('Tangan raksasa menjulur dari jendela untuk menyelamatkanmu...');
    this.hudDirty = true;
  }

  public rescueFadeOn(): boolean {
    const r = this.rescue;
    if (!r) return false;
    if (r.stage === 'carry') return true;
    if (r.stage === 'lift') return r.t > r.dur * 0.65;
    return false;
  }

  private rescueNext(stage: RescueState['stage'], dur: number): void {
    const r = this.rescue;
    if (!r) return;
    r.stage = stage;
    r.t = 0;
    r.dur = dur;
    this.hudDirty = true;
  }

  private updateRescue(dt: number): void {
    const r = this.rescue;
    if (!r) return;
    r.t += dt;
    if (r.t < r.dur) return;
    if (r.stage === 'reach') {
      this.rescueNext('lift', RESCUE_LIFT_DUR);
    } else if (r.stage === 'lift') {
      this.rescueNext('carry', RESCUE_CARRY_DUR);
      // Pindahkan pemain ke checkpoint saat layar gelap.
      this.fallS = null;
      this.danger = null;
      this.climb = null;
      this.edge = null;
      this.skill = null;
      this.wind = null;
      this.picking = null;
      this.putting = null;
      this.slipTilt = 0;
      this.idx = r.to;
      this.from = r.to;
      this.prog = 1;
      this.moveDir = 1;
      this.stepId++;
      this.stepContIn = false;
      this.world.ensureChunks(r.to);
      this.bal.b = 0;
      this.bal.v = 0;
      this.bal.fail = 0;
      this.runFalls = 0;
      this.legFalls = 0;
      this.dizzy = 1;
      this.audio.playScrape();
    } else if (r.stage === 'carry') {
      this.rescueNext('place', RESCUE_PLACE_DUR);
    } else if (r.stage === 'place') {
      this.rescueNext('release', RESCUE_RELEASE_DUR);
      this.audio.playThud();
    } else {
      this.rescue = null;
      this.stableT = RESCUE_STABLE_AFTER;
      this.addLog('Kamu pusing... jalan pelan-pelan. Tangga terakhir yang aman ada di sini.');
      this.hudDirty = true;
    }
  }

  private startEdge(): void {
    this.edge = { phase: 'teeter', t: 0 };
    this.moveDir = 1;
    this.queuedDir = 0;
    this.holdDir = 0;
    this.inL = false;
    this.inR = false;
    this.audio.playNoise(0.12, 0.35, 'bandpass', 700, 1.4);
    this.addLog('Tangga di depan sudah runtuh! Kamu nyaris terjatuh.');
    this.hudDirty = true;
  }

  private startJumpCheck(): void {
    this.edge = null;
    this.startSkill('jump');
    this.hudDirty = true;
  }

  private updateEdge(dt: number): void {
    const e = this.edge;
    if (!e) return;
    if (this.fallS || this.skill || this.flow !== 'playing') {
      this.edge = null;
      return;
    }
    if (!this.isPit(this.idx + 1)) {
      this.edge = null;
      return;
    }
    e.t += dt;
    if (e.phase === 'teeter') {
      // Goyang ke depan seperti mau jatuh, makin reda; sprite tetap berdiri di tangga terakhir.
      const k = 1 - e.t / EDGE_TEETER_DUR;
      this.slipTilt = (0.35 + Math.sin(e.t * 16) * 0.35) * Math.max(0, k);
      if (e.t >= EDGE_TEETER_DUR) {
        e.phase = 'ready';
        this.hudDirty = true;
      }
    } else {
      this.slipTilt = 0.12;
    }
  }

  private startDanger(): void {
    // Jendela tepi makin singkat dengan beban (ledgeWindow). Gelap total memperpendek dengan rasio lama.
    const win = ledgeWindow(this.load) * (this.oil <= 0 ? DANGER_WINDOW_DARK / DANGER_WINDOW : 1);
    this.danger = { t: 0, win };
    this.dangerSeq++;
    this.moveDir = 1;
    this.queuedDir = 0;
    this.inL = false;
    this.inR = false;
    this.audio.playNoise(0.12, 0.35, 'bandpass', 700, 1.4);
    this.hudDirty = true;
  }

  private startClimb(): void {
    this.danger = null;
    const to = this.idx + 2;
    if (this.isPit(to)) {
      this.triggerFall(true);
      return;
    }
    this.climb = { to };
    this.from = this.idx;
    this.idx = to;
    this.prog = 0;
    this.moveDir = 1;
    this.stepId++;
    this.stepContIn = false;
    this.stepDur = HANG_CLIMB_DURATION;
    this.queuedDir = 0;
    this.world.ensureChunks(to);
    this.audio.playScrape();
    this.noteZone();
    this.noteAdvance();
    this.hudDirty = true;
  }

  private blockPitStep(): void {
    this.audio.playNoise(0.1, 0.32, 'bandpass', 1100, 1.2);
  }

  private noteZone(): void {
    const tier = getAltitudeTier(this.idx);
    if (tier > 0 && !this.zoneSeen.has(tier)) {
      this.zoneSeen.add(tier);
      this.showStory(ZONE_NAMES[tier], 3.4);
    }
  }

  private noteAdvance(): void {
    if (this.idx > this.maxStepSession) this.maxStepSession = this.idx;
    if (this.idx > this.best) {
      this.best = this.idx;
      this.checkAchievements();
      this.save();
      if (STORY_LINES[this.idx]) {
        this.showStory(STORY_LINES[this.idx], 4.2);
      }
      this.hudDirty = true;
    }
  }

  private checkStepHazard(k: number): void {
    const ht = this.hazardAt(k);
    if (!ht) return;
    if (ht === 'fragile') {
      this.stompFragile(k);
      return;
    }
    this.triggerHazard(ht);
  }

  // ---- Hazard dan skill check keseimbangan ----
  private triggerHazard(ht: 'barrel' | 'wind'): void {
    if (this.rescue || this.skill || this.stableT > 0 || this.fallS || this.danger || this.climb) return;
    if (ht === 'barrel') {
      if (this.barrel) return;
      this.barrel = { pos: this.idx + BARREL_SPAWN_AHEAD, hit: false, passed: false, roll: 0 };
      this.audio.playScrape();
      this.addLog('Tong menggelinding dari atas! Lompat!');
      this.hudDirty = true;
      return;
    }
    // Angin masih dalam jeda: tangga ini tidak berefek.
    if (this.windCd > 0 || this.wind) return;
    const sk = this.startSkill('wind');
    const dir: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
    const est =
      SKILL_LEAD_IN +
      SKILL_ATTEMPTS * SKILL_PASSES_TO_MISS * (SKILL_ARC / sk.omega) +
      (SKILL_ATTEMPTS - 1) * SKILL_GAP +
      0.4;
    const dur = WIND_DUR_MIN + Math.random() * (WIND_DUR_MAX - WIND_DUR_MIN);
    this.wind = { dir, timer: Math.max(dur, est), force: 1 };
    this.audio.playWind();
    this.addLog(`Angin menerpa ke ${dir > 0 ? 'KANAN' : 'KIRI'}! Kamu terpeleset!`);
    this.hudDirty = true;
  }

  // ---- Lompat dan tong ----
  public jump(): void {
    if (this.flow !== 'playing' || this.jumpT >= 0 || this.jumpCd > 0) return;
    if (this.fallS || this.rescue || this.skill || this.picking || this.putting) return;
    if (this.climb || this.danger || this.edge) return;
    this.jumpT = 0;
    this.audio.playWoodTap(0.35);
    this.hudDirty = true;
  }

  // Tinggi pemain di atas pijakan (unit dunia).
  public jumpHeight(): number {
    if (this.jumpT < 0) return 0;
    const u = Math.min(1, this.jumpT / JUMP_DURATION);
    return JUMP_HEIGHT * 4 * u * (1 - u);
  }

  public jumpProgress(): number | null {
    return this.jumpT < 0 ? null : Math.min(1, this.jumpT / JUMP_DURATION);
  }

  private playerPos(): number {
    return this.prog < 1 ? this.from + (this.idx - this.from) * this.prog : this.idx;
  }

  private barrelThreat(): boolean {
    const b = this.barrel;
    return Boolean(b && !b.hit && b.pos > this.playerPos() - BARREL_HIT_RADIUS);
  }

  private updateJumpBarrel(dt: number): void {
    if (this.jumpCd > 0) this.jumpCd = Math.max(0, this.jumpCd - dt);
    if (this.fallS || this.rescue) {
      this.jumpT = -1;
      this.barrel = null;
    }
    if (this.jumpT >= 0) {
      this.jumpT += dt;
      if (this.jumpT >= JUMP_DURATION) {
        this.jumpT = -1;
        this.jumpCd = JUMP_COOLDOWN;
        this.audio.playWoodTap(0.5);
        this.hudDirty = true;
      }
    }
    const b = this.barrel;
    if (!b) return;
    const prevPos = b.pos;
    b.pos -= BARREL_SPEED * dt;
    b.roll += (prevPos - b.pos) * 2.2;
    const pp = this.playerPos();
    if (!b.hit && !b.passed) {
      if (Math.abs(b.pos - pp) < BARREL_HIT_RADIUS && this.jumpHeight() < BARREL_CLEAR_HEIGHT) {
        b.hit = true;
        this.addLog('Tertabrak tong!');
        this.triggerFall();
        return;
      }
      if (b.pos < pp - BARREL_HIT_RADIUS) {
        b.passed = true;
        this.addLog('Melompati tong!');
        this.audio.playWoodTap(0.8);
        this.hudDirty = true;
      }
    }
    if (b.pos < pp - 9 || b.pos < -2) {
      this.barrel = null;
      this.hudDirty = true;
    }
  }

  // Peti tersusun dari bawah (indeks 0) ke atas. Rapi = ukuran besar di bawah, kecil di atas.
  public isCargoSorted(): boolean {
    for (let i = 1; i < this.cargo.length; i++) {
      if (this.cargo[i].t > this.cargo[i - 1].t) return false;
    }
    return true;
  }

  private startSkill(source: 'wind' | 'jump'): SkillState {
    const n = this.cargo.length;
    const sorted = this.isCargoSorted();
    const sk: SkillState = {
      source,
      total: source === 'jump' ? 1 : SKILL_ATTEMPTS,
      need: source === 'jump' ? 1 : SKILL_HITS_NEEDED,
      pass: 0,
      attempt: 0,
      phase: 'lead',
      t: 0,
      angle: 0,
      dir: 1,
      center: 90,
      width: Math.min(
        100,
        skillSweetWidth(n, sorted, this.upgrades.bal, this.idx) *
          (source !== 'jump' && this.spikeCharges > 0 ? 1 + SPIKES_WIDTH_BONUS : 1),
      ),
      omega:
        skillOmega(n, sorted, this.upgrades.grip, this.idx) *
        (this.crafted.includes('gloves') ? 1 - GLOVES_OMEGA_CUT : 1),
      sorted,
      results: [],
      flash: null,
      flashT: 0,
    };
    if (source !== 'jump' && this.spikeCharges > 0) {
      this.spikeCharges--;
      this.hudDirty = true;
    }
    this.skill = sk;
    this.clearInputs();
    this.queuedDir = 0;
    this.holdDir = 0;
    this.skillBanner = null;
    return sk;
  }

  private beginSweep(sk: SkillState): void {
    sk.phase = 'sweep';
    sk.t = 0;
    sk.pass = 0;
    sk.dir = sk.attempt % 2 === 0 ? 1 : -1;
    sk.angle = sk.dir > 0 ? 0 : SKILL_ARC;
    const margin = Math.min(25, SKILL_ARC / 2 - sk.width / 2);
    const lo = sk.width / 2 + margin;
    const hi = SKILL_ARC - sk.width / 2 - margin;
    sk.center = lo + Math.random() * Math.max(0, hi - lo);
  }

  public pressSkill(): void {
    const sk = this.skill;
    if (!sk || sk.phase !== 'sweep') return;
    const hit = Math.abs(sk.angle - sk.center) <= sk.width / 2;
    this.resolveSkill(sk, hit ? 'hit' : 'miss');
  }

  private resolveSkill(sk: SkillState, res: 'hit' | 'miss'): void {
    sk.results.push(res);
    sk.flash = res;
    sk.flashT = SKILL_RESULT_FLASH;
    if (res === 'hit') this.audio.playWoodTap(0.95);
    else this.audio.playScrape();
    const hits = sk.results.filter((r) => r === 'hit').length;
    const misses = sk.results.length - hits;
    if (misses > sk.total - sk.need) {
      this.failSkill(sk);
      return;
    }
    if (sk.results.length >= sk.total) {
      this.winSkill(sk, hits);
      return;
    }
    sk.attempt++;
    sk.phase = 'gap';
    sk.t = 0;
    this.hudDirty = true;
  }

  private winSkill(sk: SkillState, hits: number): void {
    this.skill = null;
    this.slipTilt = 0;
    if (sk.source === 'jump') {
      this.skillBanner = { text: 'LOMPAT!', t: 1.0 };
      this.addLog('Kamu melompati lubang!');
      this.startClimb();
      return;
    }
    this.stableT = SKILL_STABILIZE;
    const perfect = hits >= sk.total;
    this.skillBanner = { text: perfect ? 'PERFECT!' : 'SEIMBANG!', t: 1.6 };
    this.addLog(perfect ? 'PERFECT! Keseimbangan pulih sempurna.' : 'Keseimbangan pulih.');
    this.hudDirty = true;
  }

  private failSkill(sk: SkillState): void {
    this.skill = null;
    this.slipTilt = 0;
    if (sk.source === 'jump') {
      this.addLog('Lompatan gagal!');
      this.triggerFall(true);
      return;
    }
    this.addLog('Gagal menyeimbangkan diri!');
    this.triggerFall();
  }

  private updateSkill(dt: number): void {
    if (this.stableT > 0) {
      this.stableT = Math.max(0, this.stableT - dt);
    }
    if (this.skillBanner) {
      this.skillBanner.t -= dt;
      if (this.skillBanner.t <= 0) {
        this.skillBanner = null;
        this.hudDirty = true;
      }
    }
    const sk = this.skill;
    if (!sk) {
      this.slipTilt *= Math.exp(-dt * 8);
      return;
    }
    if (this.fallS) {
      this.skill = null;
      return;
    }
    if (sk.flashT > 0) {
      sk.flashT -= dt;
      if (sk.flashT <= 0) sk.flash = null;
    }
    const misses = sk.results.filter((r) => r === 'miss').length;
    this.slipTilt = Math.sin(this.simTime * 11) * (0.45 + 0.2 * misses);
    sk.t += dt;
    if (sk.phase === 'lead') {
      if (sk.t >= SKILL_LEAD_IN) this.beginSweep(sk);
    } else if (sk.phase === 'gap') {
      if (sk.t >= SKILL_GAP) this.beginSweep(sk);
    } else {
      sk.angle += sk.dir * sk.omega * dt;
      if (sk.angle < 0 || sk.angle > SKILL_ARC) {
        sk.angle = clamp(sk.angle, 0, SKILL_ARC);
        sk.pass++;
        if (sk.pass >= SKILL_PASSES_TO_MISS) {
          this.resolveSkill(sk, 'miss');
        } else {
          sk.dir = sk.dir > 0 ? -1 : 1; // sapuan kedua: jarum berbalik, belum dihitung meleset
        }
      }
    }
  }

  // ---- Inventory: sortir dan buang ----
  public sortCargo(): void {
    if (this.flow !== 'playing' && this.flow !== 'paused') return;
    if (this.skill || this.fallS || this.rescue) return;
    // Terbesar di bawah (indeks 0), terkecil di atas. Urutan stabil untuk ukuran yang sama.
    this.cargo = this.cargo
      .map((o, i) => ({ o, i }))
      .sort((a, b) => b.o.t - a.o.t || a.i - b.i)
      .map((x) => x.o);
    this.audio.playWoodTap(0.8);
    this.addLog('Peti dirapikan: besar di bawah, kecil di atas.');
    this.hudDirty = true;
  }

  // index = posisi dari bawah (0) ke atas. Peti jatuh ke anak tangga di bawah dan bisa diambil lagi.
  public discardCargo(index: number): void {
    if (this.flow !== 'playing' && this.flow !== 'paused') return;
    if (this.skill || this.fallS || this.rescue || this.picking || this.putting) return;
    if (index < 0 || index >= this.cargo.length) return;
    const [o] = this.cargo.splice(index, 1);
    if (o.sp === 'fragile') {
      this.audio.playShatter();
      this.addLog(`Peti ${o.n} [RAPUH] pecah saat dibuang.`);
    } else {
      this.crates.dropNear(Math.max(0, this.idx - 1), o, 0.8);
      this.addLog(`Peti ${o.n} dibuang ke bawah.`);
    }
    this.audio.playWoodTap(0.6);
    this.hudDirty = true;
  }

  private beginStep(d: 1 | -1, dur: number, contIn = false): void {
    if (this.loadTip) {
      this.loadTip = false;
      this.hudDirty = true;
    }
    this.from = this.idx;
    this.idx += d;
    this.prog = 0;
    this.moveDir = d;
    this.stepId++;
    this.stepContIn = contIn;
    this.stepDur = dur;
    this.world.ensureChunks(this.idx);
    this.audio.playStep();
    this.applyStepImpulse(d);
    this.checkStepHazard(this.idx);
    this.noteZone();
    if (this.idx > this.maxStepSession) {
      this.maxStepSession = this.idx;
    }
    if (this.stationHere()) {
      this.activateCheckpoint(this.idx);
      this.evalContractOnArrive();
    }
    this.hudDirty = true;
  }

  public step(d: 1 | -1, fresh = true, cont = false): void {
    if (this.flow !== 'playing' || this.fallS || this.picking || this.putting || this.climb) return;
    if (this.rescue) return;
    if (this.skill) return; // terpeleset: hanya tombol aksi (skill check) yang bekerja
    if (this.edge) {
      if (d > 0) {
        // Masih mau lewat: setelah animasi hampir jatuh selesai, muncul skill check lompat (1x).
        if (fresh && this.edge.phase === 'ready') this.startJumpCheck();
        return;
      }
      this.edge = null; // mundur dari tepi
    }
    if (this.danger) {
      // Hanya tekanan baru pada naik yang dihitung. Menahan tombol tidak.
      if (d > 0 && fresh) this.startClimb();
      return;
    }
    if (this.jumpT >= 0) return; // sedang di udara
    // Saat tong mendekat, tekan naik (↑) = lompat.
    if (d > 0 && fresh && this.barrelThreat()) {
      this.jump();
      return;
    }
    if (this.prog < 1) {
      this.queuedDir = d;
      return;
    }
    if (this.idx + d < 0) return;
    if (this.isPit(this.idx + d)) {
      if (d > 0) this.startEdge();
      else if (fresh) this.blockPitStep();
      return;
    }

    const cr = this.crates.crates.get(this.idx + d);
    if (cr && !cr.fall) {
      this.kickBalance(0.06, 0.12);
    }

    this.beginStep(d, (d > 0 ? 0.42 : 0.36) * this.slowFactor(), cont);
    if (d > 0) this.noteAdvance();
  }
  public doTake(): void {
    if (
      this.flow !== 'playing' ||
      this.prog < 1 ||
      this.picking ||
      this.putting ||
      this.fallS ||
      this.danger ||
      this.climb ||
      this.skill ||
      this.rescue
    ) {
      return;
    }
    const adj = this.adjCrate();
    const adjOilItem = this.adjOil();
    if (!adj) {
      if (adjOilItem) {
        this.collectOilAt(adjOilItem.o.k);
      }
      return;
    }
    if (this.load >= MAX_LOAD) {
      if (adjOilItem) {
        this.collectOilAt(adjOilItem.o.k);
        return;
      }
      this.addLog(`Beban penuh (${MAX_LOAD}). Taruh dulu di POS.`);
      return;
    }

    const { c, d } = adj;
    const spec = CRATE_TIERS[c.tier];
    this.picking = { cr: c, d, t: 0, dur: 1.2 + 0.4 * spec.scale };
    this.moveDir = d;
    this.stepId++;
    this.from = this.idx - d;
    this.prog = 1;
    c.mesh.visible = false;
    this.audio.playWoodTap(0.5);
    if (!this.pickSeen) {
      this.showStory('Jongkok, angkat, taruh di punggung. Peti besar berat, bintang tinggi mahal.', 3.4);
      this.pickSeen = true;
    }
    this.hudDirty = true;
  }

  public doPut(): void {
    if (
      this.flow !== 'playing' ||
      this.prog < 1 ||
      this.picking ||
      this.putting ||
      this.fallS ||
      this.danger ||
      this.climb ||
      !this.stationHere()
    ) {
      return;
    }
    if (this.load <= 0) {
      this.openStation(null);
      return;
    }
    this.putting = { t: 0, dur: 1.3, done: false, rc: null };
    this.hudDirty = true;
  }

  public doAction(): void {
    if (this.flow !== 'playing' || this.rescue) return;
    if (this.skill) {
      this.pressSkill();
      return;
    }
    if (this.stationHere() && (this.load > 0 || (!this.adjCrate() && !this.adjOil()))) {
      this.doPut();
    } else if (this.adjOil() && (!this.adjCrate() || this.load >= MAX_LOAD)) {
      const oilAdj = this.adjOil();
      if (oilAdj) this.collectOilAt(oilAdj.o.k);
    } else {
      this.doTake();
    }
  }

  public openStationFromKey(): void {
    if (
      this.flow === 'playing' &&
      !this.rescue &&
      this.stationHere() &&
      this.prog >= 1 &&
      !this.putting &&
      !this.fallS
    ) {
      this.openStation(null);
    } else if (this.flow === 'station') {
      this.closeStation();
    }
  }

  private checkContractSatisfied(ct: StationContract | null, items: CargoItem[]): boolean {
    if (!ct || this.idx < ct.targetPos) return false;
    if (ct.id === 'intact4') {
      return this.legFalls === 0 && items.filter((o) => o.q >= 0.95).length >= 4;
    }
    if (ct.id === 'fastOil') {
      return !this.oilDepletedThisLeg && this.oil > 0;
    }
    if (ct.id === 'rare2') {
      return items.filter((o) => (o.r || 1) >= 3).length >= 2;
    }
    return false;
  }

  private evalContractOnArrive(): void {
    if (!this.activeContract || this.idx < this.activeContract.targetPos) return;
    if (this.activeContract.id === 'fastOil') {
      if (!this.oilDepletedThisLeg && this.oil > 0) {
        const mat = this.grantRewardMaterial(this.activeContract.reward);
        this.stats = { ...this.stats, contractsDone: this.stats.contractsDone + 1 };
        this.checkAchievements();
        this.save();
        this.audio.playWoodTap(0.95);
        this.addLog(`KONTRAK SELESAI! Bonus bahan: ${mat}`);
      } else {
        this.addLog('Kontrak gagal: minyak lentera sempat habis.');
      }
      this.activeContract = null;
      this.oilDepletedThisLeg = false;
      this.hudDirty = true;
    }
  }

  public toggleContract(): void {
    if (this.flow !== 'station' || !this.stationHere()) return;
    if (!this.offeredContract || this.offeredContract.targetPos !== this.idx + STATION_INTERVAL) {
      this.offeredContract = makeContractForStation(this.idx);
    }
    const alreadyAccepted =
      this.activeContract?.targetPos === this.offeredContract.targetPos;
    this.activeContract = alreadyAccepted ? null : { ...this.offeredContract };
    this.legFalls = 0;
    this.oilDepletedThisLeg = false;
    this.audio.playWoodTap(0.7);
    this.hudDirty = true;
  }

  private openStation(recap: RecapResult | null): void {
    if (this.flow === 'gameover') return;
    this.clearInputs();

    if (this.activeContract && this.idx >= this.activeContract.targetPos && !recap) {
      if (this.checkContractSatisfied(this.activeContract, [])) {
        const mat = this.grantRewardMaterial(this.activeContract.reward);
        this.stats = { ...this.stats, contractsDone: this.stats.contractsDone + 1 };
        this.checkAchievements();
        this.save();
        this.audio.playWoodTap(0.95);
        this.addLog(`KONTRAK SELESAI! Bonus bahan: ${mat}`);
      } else {
        this.addLog('Kontrak di POS ini gagal terpenuhi.');
      }
      this.activeContract = null;
      this.oilDepletedThisLeg = false;
    }

    if (this.stationHere()) {
      if (!this.offeredContract || this.offeredContract.targetPos !== this.idx + STATION_INTERVAL) {
        this.offeredContract = makeContractForStation(this.idx);
      }
    } else {
      this.offeredContract = null;
    }

    this.flow = 'station';
    this.autoPaused = false;
    this.recap = recap;
    this.hudDirty = true;
  }

  public closeStation(): void {
    if (this.flow !== 'station') return;
    this.flow = 'playing';
    this.recap = null;
    this.hudDirty = true;
  }

  // Skill tree: dibuka di Rumah dengan bahan langka.
  public buySkill(key: UpgradeKey): void {
    if (this.flow !== 'home') return;
    const level = this.upgrades[key];
    if (level >= MAX_UPGRADE_LEVEL) return;
    const needs = SKILL_COSTS[key][level];
    for (const nd of needs) {
      if (this.countMaterial(nd.name) < nd.n) {
        this.addLog(`Bahan kurang: ${nd.name} ×${nd.n}.`);
        return;
      }
    }
    this.consumeNeeds(needs);
    this.upgrades = { ...this.upgrades, [key]: level + 1 };
    this.save();
    this.audio.playWoodTap(0.9);
    this.addLog('Skill meningkat!');
    this.hudDirty = true;
  }

  private finishPick(): void {
    if (!this.picking) return;
    const c = this.picking.cr;
    const halfH = (CRATE_BASE_SIZE * CRATE_TIERS[c.tier].scale) / 2;
    this.pendingPickupRaw = {
      id: ++this.pickupEventSeq,
      name: c.name,
      stars: c.rar,
      worldX: c.mesh.position.x,
      worldY: c.mesh.position.y + halfH + 0.08,
      worldZ: c.mesh.position.z,
    };
    if (c.id) this.crates.taken.add(c.id);
    this.crates.removeCrate(c);
    this.cargo.push({ t: c.tier, q: c.q, r: c.rar, n: c.name, sp: c.special ?? null });
    this.picking = null;
    this.loadTip = true;

    const spTag =
      c.special === 'fragile' ? ' [RAPUH +35%]' : c.special === 'vib' ? ' [GETAR +25%]' : '';
    this.addLog(`Kotak ${c.name}${spTag} diperoleh. Total ${this.cargo.length}/${MAX_LOAD}`);
    if (this.cargo.length === BASE_LOAD + 1 && !this.passedBaseLoadLogged) {
      this.passedBaseLoadLogged = true;
      this.addLog('Beban berat: lantai licin dan angin jadi lebih sulit ditahan.');
    }
    if (this.cargo.length === MAX_LOAD - 2) this.addLog('Mendekati batas beban.');
    if (this.cargo.length === MAX_LOAD) this.addLog('Beban penuh.');

    this.kickBalance(0.06, 0.14);
    this.audio.playWoodTap(0.8);
    this.hudDirty = true;
  }

  private makeRecap(items: CargoItem[]): RecapResult {
    const grouped = new Map<string, RecapRow>();
    let totalPoints = 0;
    let hasDamaged = false;

    for (const o of items) {
      const qLabel = qualityLabel(o.q);
      const key = `${o.n}|${o.t}|${qLabel}|${o.sp ?? ''}`;
      const pr = cratePrice(o);
      totalPoints += pr;
      if (o.q < 0.95) hasDamaged = true;
      const existing = grouped.get(key) ?? {
        name: o.n,
        stars: o.r || 1,
        tierLabel: CRATE_TIERS[o.t].label,
        qualityLabel: qLabel,
        special: o.sp ?? null,
        count: 0,
        points: 0,
      };
      existing.count++;
      existing.points += pr;
      grouped.set(key, existing);
    }

    // Keserakahan (zona B): harga jual bahan naik per peti di atas BASE_LOAD. Pengali dikunci pada
    // tumpukan gudang saat disetor, jadi nilainya tetap walau dijual belakangan.
    let greedBonus: RecapResult['greedBonus'] = null;
    const gMult = greedMult(items.length);
    const lockMult = Math.round(gMult * 100) / 100;
    if (gMult > 1) {
      const gPts = Math.round(totalPoints * (gMult - 1));
      if (gPts > 0) {
        greedBonus = { mult: +gMult.toFixed(2), points: gPts };
        totalPoints += gPts;
      }
    }
    for (const o of items) this.addToInventory(o, lockMult);

    let contractBonus: RecapResult['contractBonus'] = null;
    if (this.activeContract && this.idx >= this.activeContract.targetPos) {
      if (this.checkContractSatisfied(this.activeContract, items)) {
        const mat = this.grantRewardMaterial(this.activeContract.reward);
        this.stats = { ...this.stats, contractsDone: this.stats.contractsDone + 1 };
        contractBonus = {
          title: this.activeContract.title,
          subtitle: 'Kontrak terpenuhi!',
          points: 0,
          material: mat,
        };
      } else {
        contractBonus = {
          title: this.activeContract.title,
          subtitle: 'Syarat kontrak gagal',
          points: 0,
          material: null,
        };
      }
      this.activeContract = null;
      this.oilDepletedThisLeg = false;
    }

    const rows = [...grouped.values()].sort(
      (a, b) => b.points - a.points || b.stars - a.stars,
    );
    return {
      rows,
      contractBonus,
      greedBonus,
      totalCount: items.length,
      totalPoints,
      hasDamaged,
    };
  }

  private applyStepImpulse(_d: 1 | -1): void {
    const k = this.balK();
    if (k <= 0) return;
    this.bal.v += (Math.random() < 0.5 ? -1 : 1) * (0.1 + 0.2 * k) * (1 - 0.09 * this.upgrades.bal);
  }

  private updateOil(dt: number): void {
    if (this.stationHere()) {
      if (this.oil < 99.5) {
        if (this.oil <= 0) {
          this.stats = {
            ...this.stats,
            darkStationArrivals: this.stats.darkStationArrivals + 1,
          };
          this.checkAchievements();
          this.save();
        }
        this.oil = 100;
        this.addLog('Minyak lentera diisi ulang di POS.');
        this.hudDirty = true;
      }
    } else {
      const tier = getAltitudeTier(this.idx);
      const drain =
        (this.prog < 1 ? OIL_DRAIN_MOVE : OIL_DRAIN_IDLE) * (1 + OIL_DRAIN_PER_CRATE * this.load) +
        (this.wind ? 0.55 : 0) +
        tier * 0.12;
      this.oil = Math.max(0, this.oil - drain * (this.crafted.includes('lantern') ? LANTERN_DRAIN_MULT : 1) * dt);
      if (this.oil <= 0 && !this.oilDepletedThisLeg) {
        this.oilDepletedThisLeg = true;
        this.addLog(
          'MINYAK HABIS! Gelap dan langkah melambat hingga POS / botol minyak!',
        );
        this.hudDirty = true;
      }
    }

    if (this.oil <= 0) {
      this.oilPanicTimer += dt;
      if (this.oilPanicTimer >= 2.8) {
        this.oilPanicTimer = 0;
        this.hit = Math.max(this.hit, 0.22);
      }
    } else {
      this.oilPanicTimer = 0;
    }

    const warn = this.oil > 0 && this.oil <= 25;
    const empty = this.oil <= 0;
    if (empty && !this.prevOilEmpty) this.spawnDarkOil();
    if (warn !== this.prevOilWarn || empty !== this.prevOilEmpty) {
      this.prevOilWarn = warn;
      this.prevOilEmpty = empty;
      this.hudDirty = true;
    }
  }

  // Saat minyak habis dan dunia gelap total, pastikan ada satu botol minyak di dekat pemain.
  // Dicari ke depan dulu, lalu ke belakang. Pemain juga boleh mundur mengambil peti yang terlewat.
  private spawnDarkOil(): void {
    for (const ok of this.crates.oilPickups.keys()) {
      if (ok >= this.idx - 8 && ok <= this.idx + 12) return;
    }
    const offsets = [3, 4, 5, 6, 7, 8, -3, -4, -5, -6, -7, -8];
    for (const off of offsets) {
      const ok = this.idx + off;
      if (ok < 4 || ok % STATION_INTERVAL === 0) continue;
      if (this.crates.crates.has(ok) || this.isPit(ok)) continue;
      if (this.crates.addOilPickup(ok, `dark:${ok}:${this.stepId}`)) {
        this.addLog('GELAP TOTAL! Cari botol minyak yang berpendar samar.');
        return;
      }
    }
  }

  // Selisih anak tangga ke botol minyak terdekat (positif = ke atas), atau null bila tidak ada.
  private nearestOilOffset(): number | null {
    let best: number | null = null;
    for (const k of this.crates.oilPickups.keys()) {
      const off = k - this.idx;
      if (best === null || Math.abs(off) < Math.abs(best)) best = off;
    }
    return best;
  }

  private oilHintText(): string {
    const off = this.nearestOilOffset();
    if (off === null) return '';
    return off === 0 ? ' BOTOL DI SINI' : ` BOTOL ${Math.abs(off)} ${off > 0 ? '▲' : '▼'}`;
  }

  private updateWind(dt: number): void {
    if (this.wind) {
      this.wind.timer -= dt;
      if (this.wind.timer <= 0) {
        this.wind = null;
        this.windCd = WIND_COOLDOWN_SEC; // jeda minimum sebelum angin berikutnya
        this.hudDirty = true;
      }
    } else {
      this.windCd = Math.max(0, this.windCd - dt);
    }
  }

  private updateBalance(dt: number): void {
    if (this.fallS || this.danger || this.climb) return;
    const k = this.balK();
    if (this.load <= 0 || k <= 0) {
      // Zona A (1-10 peti) atau tanpa beban: keseimbangan mati, b dikunci kembali ke 0.
      this.bal.b *= Math.exp(-dt * 3);
      this.bal.v *= Math.exp(-dt * 3);
      this.bal.fail = 0;
      return;
    }

    const moving = this.prog < 1 && !this.picking;
    const oilEmpty = this.oil <= 0;
    const lam = (0.25 + 0.15 * k) * (moving ? 1.25 : 1);

    this.bal.nt -= dt;
    if (this.bal.nt <= 0) {
      const interval = (3.0 + Math.random() * 2.0) * (moving ? 1 : 1.6) * (oilEmpty ? 0.75 : 1);
      this.bal.nt = interval;
      this.bal.v +=
        (Math.random() < 0.5 ? -1 : 1) *
        (0.14 + 0.16 * k) *
        (moving ? 1 : 0.6) *
        (oilEmpty ? 1.3 : 1) *
        (1 - 0.09 * this.upgrades.bal);
    }

    const darkSway = oilEmpty ? Math.sin(this.simTime * 5.3) * (0.2 + 0.4 * k) : 0;
    const u = (this.inR ? 1 : 0) - (this.inL ? 1 : 0);
    this.bal.v += (lam * this.bal.b + darkSway + 5.5 * (1 + 0.1 * this.upgrades.grip) * u) * dt;
    this.bal.v *= Math.exp(-dt * 1.3);
    this.bal.b = clamp(this.bal.b + this.bal.v * dt, -1.15, 1.15);

    if (Math.abs(this.bal.b) >= 1) {
      this.bal.fail += dt;
    } else {
      this.bal.fail = Math.max(0, this.bal.fail - dt * 3);
    }

    if (this.bal.fail > 0.6) {
      this.triggerFall();
    }
  }

  // Tali pengaman: menahan satu jatuh. Pemain kembali ke posisi aman tanpa menambah hitungan jatuh.
  private tryRopeSave(pit: boolean): boolean {
    if ((this.items.rope ?? 0) <= 0) return false;
    const left = this.items.rope - 1;
    const next = { ...this.items };
    if (left > 0) next.rope = left;
    else delete next.rope;
    this.items = next;
    this.skill = null;
    this.danger = null;
    this.pendingSlip = false;
    this.slipTilt = 0;
    this.clearInputs();
    if (pit) {
      this.edge = { phase: 'ready', t: EDGE_TEETER_DUR };
    } else {
      this.stableT = SKILL_STABILIZE;
      this.bal.b = 0;
      this.bal.v = 0;
      this.bal.fail = 0;
    }
    this.skillBanner = { text: 'TALI MENAHANMU!', t: 1.6 };
    this.addTrauma(0.2);
    this.audio.playThud();
    this.addLog('Tali pengaman menahanmu dari jatuh! (habis dipakai)');
    this.save();
    this.hudDirty = true;
    return true;
  }

  private triggerFall(pit = false): void {
    if (this.tryRopeSave(pit)) return;
    this.legFalls++;
    this.runFalls++;
    this.danger = null;
    this.pendingSlip = false;
    const weightScale = 1 + Math.min(0.6, this.totalWeight() * 0.04);
    this.addTrauma(0.35 * weightScale);
    const fd = pit ? -1 : Math.sign(this.bal.b * this.facing) || 1;
    // Jumlah anak tangga yang dituruni saat jatuh: 1 + floor(4k), maks 5. Jatuh ke lubang minimal 2.
    let slideCount = clamp(1 + Math.floor(4 * this.balK()), 1, 5);
    if (pit) slideCount = Math.max(PIT_FALL_MIN_SLIDE, slideCount);
    // Meluncur berhenti tepat di atas lubang terdekat di bawah pemain.
    const planned = this.slideLimit(slideCount);
    this.fallS = {
      t: 0,
      dir: fd,
      ph: 0,
      N: slideCount,
      tot: planned,
      slid: 0,
      dropped: 0,
      shattered: 0,
      lost: [],
      slides: planned,
      t2: 0,
      t3: 0,
      tm: 0,
      k: 0,
      roll: 0,
    };
    this.clearInputs();
    this.addLog(
      pit
        ? 'Kakimu terperosok ke lubang!'
        : planned > 0
          ? `Oleng! ${fd > 0 ? 'Terjerembap ke depan' : 'Terjengkang ke belakang'}...`
          : 'Oleng! Terjatuh di tempat!',
    );
    this.hudDirty = true;
  }
  private updateFall(dt: number): void {
    if (!this.fallS) {
      if (this.dizzy > 0) {
        const prevDizzy = this.dizzy > 0.25;
        this.dizzy = Math.max(0, this.dizzy - dt / 3.2);
        if (prevDizzy !== (this.dizzy > 0.25)) this.hudDirty = true;
      }
      return;
    }

    const f = this.fallS;
    f.t += dt;

    if (f.ph === 0) {
      const d0 = f.dir > 0 ? 0.7 : 0.6;
      f.k = clamp(f.t / d0, 0, 1);
      if (f.t >= d0) {
        const weightScale = 1 + Math.min(0.6, this.totalWeight() * 0.04);
        this.addTrauma(0.5 * weightScale);
        this.addHitStop(HITSTOP_LAND_MS);
        f.ph = 1;
        f.k = 0;
        f.tm = 0;
        this.audio.playThud();
        this.flashKey++;
        const dropCount = Math.max(1, Math.ceil(this.load * 0.5));
        const rawLost = this.cargo.splice(this.load - dropCount, dropCount);
        f.lost = [];
        for (const o of rawLost) {
          if (o.sp === 'fragile') {
            f.shattered++;
            this.audio.playShatter();
          } else {
            f.lost.push({
              t: o.t,
              q: Math.max(0.3, +(o.q * 0.7).toFixed(2)),
              r: o.r,
              n: o.n,
              sp: o.sp,
            });
          }
        }
        f.dropped = f.lost.length;
        f.slides = f.tot = this.slideLimit(f.N);
        this.bal.b = 0;
        this.bal.v = 0;
        this.bal.fail = 0;
        if (f.shattered > 0) this.addLog(`${f.shattered} peti RAPUH pecah hancur!`);
        if (f.dropped > 0) this.addLog(`Beban terlepas: ${f.dropped} peti tercecer (kualitas turun).`);
        this.hudDirty = true;
      }
    } else if (f.ph === 1) {
      f.tm += dt;
      const sp = f.tot
        ? (f.tot - f.slides - (this.prog < 1 ? 1 : 0) + this.prog) / f.tot
        : Math.min(1, f.tm / 0.55);
      f.k = clamp(sp, 0, 1);
      const easeProgress = clamp((f.k - 0.18) / 0.64, 0, 1);
      const eased =
        easeProgress < 0.5
          ? 2 * easeProgress * easeProgress
          : 1 - Math.pow(-2 * easeProgress + 2, 2) / 2;
      f.roll =
        f.dir < 0 && f.tot
          ? -2 * Math.PI * Math.max(1, Math.ceil(f.N / 2)) * eased
          : 0;

      if (this.prog >= 1) {
        if (f.slides > 0) {
          const nd = Math.ceil(f.lost.length / f.slides);
          for (let j = 0; j < nd; j++) {
            const o = f.lost.shift();
            if (o) this.crates.dropNear(this.idx + (j % 2 ? 1 : -1), o, 0.8 + j * 0.3);
          }
          f.slides--;
          f.slid++;
          this.from = this.idx;
          this.idx--;
          this.prog = 0;
          this.stepContIn = false;
          this.stepDur = f.dir < 0 ? 0.42 : 0.3;
          this.world.ensureChunks(this.idx);
          this.audio.playScrape();
          this.hudDirty = true;
        } else if (f.k >= 1) {
          for (const o of f.lost) {
            this.crates.dropNear(this.idx + 1, o, 0.8);
          }
          f.lost = [];
          f.ph = 2;
          f.k = 0;
          f.roll = 0;
          if (f.slid > 0) {
            this.addLog(
              `Meluncur turun ${f.slid} anak tangga (-${(f.slid * STEP_DIST).toFixed(1)} m).`,
            );
          }
          this.hudDirty = true;
        }
      }
    } else if (f.ph === 2) {
      f.t2 += dt;
      f.k = f.t2 / 0.7;
      if (f.t2 >= 0.7) {
        if (this.runFalls >= RUN_FALL_LIMIT) {
          // Jatuh ke-4: tidak kalah. Tangan Cyclops mengangkat pemain ke checkpoint terakhir.
          this.startRescue();
          return;
        }
        f.ph = 3;
        f.k = 0;
        this.hudDirty = true;
      }
    } else {
      f.t3 += dt;
      f.k = clamp(f.t3 / 1.2, 0, 1);
      if (f.t3 >= 1.2) {
        this.fallS = null;
        this.dizzy = 1;
        this.hudDirty = true;
      }
    }
  }

  public fixedUpdate(dt: number): void {
    if (this.flow !== 'playing') return;
    this.simTime += dt;

    if (this.storyTimer > 0) {
      this.storyTimer -= dt;
      if (this.storyTimer <= 0) {
        this.storyText = null;
        this.hudDirty = true;
      }
    }
    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) {
        this.showHint = false;
        this.hudDirty = true;
      }
    }
    if (this.logTimers.size > 0) {
      let changed = false;
      for (const [id, rem] of this.logTimers) {
        const next = rem - dt;
        if (next <= 0) {
          this.logTimers.delete(id);
          this.logs = this.logs.filter((entry) => entry.id !== id);
          changed = true;
        } else {
          this.logTimers.set(id, next);
        }
      }
      if (changed) this.hudDirty = true;
    }

    this.hit = Math.max(0, this.hit - dt * 3);

    if (this.rescue) {
      this.updateRescue(dt);
      return;
    }

    const wasStepping = this.prog < 1;
    let stepOverTime = 0;
    if (this.prog < 1) {
      const nextProg = this.prog + dt / this.stepDur;
      if (nextProg >= 1) {
        stepOverTime = (nextProg - 1) * this.stepDur;
        this.prog = 1;
        this.hudDirty = true;
      } else {
        this.prog = nextProg;
      }
    }

    if (this.climb && this.prog >= 1) {
      this.climb = null;
      this.stompFragile(this.idx);
      this.hudDirty = true;
    }

    if (this.danger) {
      this.danger.t += dt;
      if (this.danger.t >= this.danger.win) {
        this.triggerFall(true);
      }
    }

    // Tergelincir lumut di zona A: mundur satu anak tangga setelah langkah selesai.
    if (
      this.pendingSlip &&
      this.prog >= 1 &&
      !this.fallS &&
      !this.picking &&
      !this.putting &&
      !this.danger &&
      !this.climb
    ) {
      this.pendingSlip = false;
      const to = this.idx - 1;
      if (to >= 0 && !this.isPit(to)) {
        this.queuedDir = 0;
        this.from = this.idx;
        this.idx = to;
        this.prog = 0;
        this.moveDir = -1;
        this.stepId++;
        this.stepContIn = false;
        this.stepDur = 0.34;
        this.audio.playScrape();
        this.stompFragile(to);
        this.hudDirty = true;
      }
    }

    // Auto-collect lantern oil flask on current stair
    if (!this.fallS && this.prog >= 0.35 && this.crates.oilPickups.has(this.idx)) {
      this.collectOilAt(this.idx);
    }

    if (this.picking) {
      this.picking.t += dt;
      if (this.picking.t >= this.picking.dur) {
        this.finishPick();
      }
    }

    if (this.putting) {
      this.putting.t += dt;
      if (this.putting.t >= this.putting.dur * 0.6 && !this.putting.done) {
        this.putting.done = true;
        const count = this.load;
        const deliveredItems = [...this.cargo];
        const rc = this.makeRecap(deliveredItems);
        this.recordDeliveredCrates(deliveredItems);
        this.delivered += count;
        this.putting.rc = rc;
        this.cargo = [];
        this.bal.b = 0;
        this.bal.v = 0;
        this.checkAchievements();
        this.save();
        this.audio.playWoodTap(0.9);
        this.addLog(`POS: ${count} peti masuk gudang (nilai jual ● ${rc.totalPoints}).`);
        this.openStation(rc);
      }
      if (this.putting && this.putting.t >= this.putting.dur) {
        this.putting = null;
      }
    }

    if (this.prog >= 1 && !this.picking && !this.putting && !this.fallS && !this.danger && !this.climb) {
      const nextDir = this.queuedDir !== 0 ? this.queuedDir : this.holdDir;
      if (nextDir !== 0) {
        if (this.queuedDir !== 0) this.queuedDir = 0;
        const cont = wasStepping && nextDir === this.moveDir;
        this.step(nextDir, false, cont);
        if (
          cont &&
          stepOverTime > 0 &&
          this.prog === 0 &&
          !this.skill &&
          !this.edge &&
          !this.danger &&
          !this.fallS &&
          !this.climb &&
          this.flow === 'playing'
        ) {
          this.prog = Math.min(1, stepOverTime / this.stepDur);
        }
      }
    }

    this.updateOil(dt);
    this.updateWind(dt);
    this.updateJumpBarrel(dt);
    this.updateSkill(dt);
    this.updateEdge(dt);
    this.updateFragile(dt);

    const prevWarn = !this.fallS && Math.abs(this.bal.b) > 0.3 && this.load > 0;
    const prevDir = this.bal.b > 0 ? 'right' : 'left';
    this.updateBalance(dt);
    const nowWarn = !this.fallS && Math.abs(this.bal.b) > 0.3 && this.load > 0;
    const nowDir = this.bal.b > 0 ? 'right' : 'left';
    const absBal = Math.abs(this.bal.b);
    const absBucket = absBal > 0.62 ? 3 : absBal > 0.3 ? 2 : absBal > 0.25 ? 1 : 0;
    if (
      prevWarn !== nowWarn ||
      (nowWarn && prevDir !== nowDir) ||
      absBucket !== this.prevBalAbsBucket
    ) {
      this.prevBalAbsBucket = absBucket;
      this.hudDirty = true;
    }

    this.updateFall(dt);

    // Track active hazard banner changes
    const ht = this.hazardAt(this.idx);
    const sig = `${this.wind?.dir ?? 0}|${ht ?? ''}|${this.oil <= 0 ? 1 : 0}|${
      this.oil <= 0 ? (this.nearestOilOffset() ?? 'x') : ''
    }`;
    if (sig !== this.prevHazardSig) {
      this.prevHazardSig = sig;
      this.hudDirty = true;
    }

    // Random crate drops & low-oil emergency flasks ahead of player
    this.crateSpawnTimer -= dt;
    if (this.crateSpawnTimer <= 0) {
      const tier = getAltitudeTier(this.idx);
      this.crateSpawnTimer = (tier >= 2 ? 8.5 : 11) + Math.random() * 7;
      let ahead = 0;
      for (const c of this.crates.crates.values()) {
        if (c.k > this.idx) ahead++;
      }
      const maxAhead = tier >= 2 ? 4 : 3;
      if (ahead < maxAhead) {
        const k = this.idx + 3 + Math.floor(Math.random() * 6);
        const ra = rollRarity(Math.random());
        const sp = rollCrateSpecial(k, Math.random());
        this.crates.addCrate(k, null, 5, randTier(), 1, ra, pickItemName(ra, Math.random()), sp);
      }

      if (this.oil < 32) {
        let hasOilAhead = false;
        for (const ok of this.crates.oilPickups.keys()) {
          if (ok > this.idx && ok <= this.idx + 12) {
            hasOilAhead = true;
            break;
          }
        }
        if (!hasOilAhead) {
          for (let off = 4; off <= 9; off++) {
            const ok = this.idx + off;
            if (
              ok % STATION_INTERVAL !== 0 &&
              !this.crates.crates.has(ok) &&
              !this.crates.oilPickups.has(ok)
            ) {
              this.crates.addOilPickup(ok, `emg:${ok}`);
              break;
            }
          }
        }
      }
    }
  }

  private getContractHudStatus(): ContractHudStatus | null {
    if (!this.activeContract) return null;
    const failed =
      (this.activeContract.id === 'intact4' && this.legFalls > 0) ||
      (this.activeContract.id === 'fastOil' && this.oilDepletedThisLeg);
    if (failed) return 'failed';
    const ready =
      (this.activeContract.id === 'intact4' &&
        this.cargo.filter((o) => o.q >= 0.95).length >= 4) ||
      (this.activeContract.id === 'rare2' &&
        this.cargo.filter((o) => (o.r || 1) >= 3).length >= 2) ||
      this.activeContract.id === 'fastOil';
    return ready ? 'ready' : 'active';
  }

  public getHudSnapshot(): HudSnapshot {
    const absBal = Math.abs(this.bal.b);
    const balanceActive = this.balK() > 0;
    const warning = !this.fallS && absBal > 0.3 && this.load > 0 && balanceActive;
    const balanceDir = absBal > 0.25 ? (this.bal.b > 0 ? 'right' : 'left') : null;
    const warningDir = warning ? (this.bal.b > 0 ? 'right' : 'left') : null;
    const adj = this.adjCrate();
    const adjOilItem = this.adjOil();
    const stn = this.stationHere();
    const canTake = Boolean(adj && this.load < MAX_LOAD);
    const canTakeOil = Boolean(adjOilItem);
    const canAct = Boolean(
      this.flow === 'playing' &&
        stn &&
        (this.load > 0 || (!adj && !adjOilItem)) &&
        this.prog >= 1 &&
        !this.putting &&
        !this.fallS &&
        !this.danger &&
        !this.climb &&
        !this.picking,
    ) || Boolean(this.skill && this.flow === 'playing');
    const actLabel = this.skill
      ? 'TEKAN!'
      : stn
      ? this.load > 0
        ? 'TARUH & REKAP (E)'
        : 'POS / KONTRAK (U)'
      : 'POS (U)';

    const currentHazard = this.hazardAt(this.idx);

    let hazardBannerText: string | null = null;
    let hazardBannerCrit = false;
    if (this.flow === 'playing') {
      if (this.rescue) {
        const txt: Record<string, string> = {
          reach: 'TANGAN RAKSASA MERAIHMU...',
          lift: 'KAMU DIANGKAT KE ATAS...',
          carry: '',
          place: `DITURUNKAN DI CHECKPOINT${this.checkpointIdx > 0 ? ` POS ${this.checkpointIdx}` : ' AWAL'}`,
          release: 'PUSING... TUNGGU SEBENTAR',
        };
        hazardBannerText = txt[this.rescue.stage] || null;
      } else if (this.skillBanner) {
        hazardBannerText = this.skillBanner.text;
      } else if (this.skill) {
        const kind =
          this.skill.source === 'wind' ? 'ANGIN' : 'LOMPAT';
        hazardBannerText =
          this.skill.phase === 'lead'
            ? this.skill.source === 'jump'
              ? 'BERSIAP LOMPAT!'
              : `AWAS! ${kind}!`
            : `${kind}! TEKAN SAAT JARUM DI ZONA PUTIH`;
        hazardBannerCrit = true;
      } else if (this.edge) {
        hazardBannerText =
          this.edge.phase === 'teeter'
            ? 'TANGGA RUNTUH! HAMPIR JATUH!'
            : 'LUBANG DI DEPAN: TEKAN ▲ LAGI UNTUK LOMPAT (1x CEK) · ▼ MUNDUR';
        hazardBannerCrit = this.edge.phase === 'teeter';
      } else if (this.barrelThreat()) {
        hazardBannerText = 'TONG MENGGELINDING! LOMPAT: ▲ / GESER ATAS';
        hazardBannerCrit = true;
      } else if (this.wind) {
        const windDirTxt = this.wind.dir > 0 ? 'KANAN ▶' : 'KIRI ◀';
        hazardBannerText = `ANGIN KE ${windDirTxt}`;
      } else if (this.stableT <= 0 && this.prog >= 1 && this.aheadHazardText()) {
        hazardBannerText = this.aheadHazardText();
      } else if (this.oil <= 0) {
        hazardBannerText = balanceActive
          ? `MINYAK HABIS! GELAP TOTAL & BEBAN OLENG LEBIH BERAT!${this.oilHintText()}`
          : `MINYAK HABIS! GELAP TOTAL, CARI BOTOL MINYAK!${this.oilHintText()}`;
        hazardBannerCrit = balanceActive;
      }
    }

    const nextPosStep = stn
      ? this.idx
      : (Math.floor(this.idx / STATION_INTERVAL) + 1) * STATION_INTERVAL;
    const stepsToPos = Math.max(0, nextPosStep - this.idx);

    return {
      flow: this.flow,
      autoPaused: this.autoPaused,
      idx: this.idx,
      distanceMeters: +(this.idx * STEP_DIST).toFixed(1),
      nextPosStep,
      stepsToPos,
      metersToPos: +(stepsToPos * STEP_DIST).toFixed(1),
      altitudeTier: getAltitudeTier(this.idx),
      best: this.best,
      delivered: this.delivered,
      pts: this.pts,
      inventory: this.inventoryView(),
      items: { ...this.items },
      mats: { ...this.mats },
      crafted: [...this.crafted],
      spikeCharges: this.spikeCharges,
      upgrades: { ...this.upgrades },
      audio: { ...this.audioSettings },
      catalog: this.catalog,
      achievements: this.achievements,
      stats: this.stats,
      load: this.load,
      maxLoad: MAX_LOAD,
      weightKg: Math.round(this.totalWeight() * 3),
      balanceActive,
      skillActive: Boolean(this.skill),
      showLoadTip: this.loadTip,
      rescueStage: this.rescue ? this.rescue.stage : null,
      rescueFade: this.rescueFadeOn(),
      checkpointIdx: this.checkpointIdx,
      cargoView: this.cargo.map((o) => ({ n: o.n, t: o.t, r: o.r, q: o.q, sp: o.sp })),
      cargoSorted: this.isCargoSorted(),
      balanceAbs: absBal,
      balanceDir,
      warning,
      warningDir,
      falling: Boolean(this.fallS),
      fallPhase: this.fallS ? this.fallS.ph : 0,
      fallSlid: this.fallS ? this.fallS.slid : 0,
      fallDropped: this.fallS ? this.fallS.dropped : 0,
      dizzy: this.dizzy > 0.25,
      oilWarn: this.oil > 0 && this.oil <= 25,
      oilEmpty: this.oil <= 0,
      windDir: this.wind ? this.wind.dir : null,
      currentHazard,
      runFalls: this.runFalls,
      fallLimit: RUN_FALL_LIMIT,
      danger: this.danger ? { win: this.danger.win, seq: this.dangerSeq } : null,
      hazardBannerText,
      hazardBannerCrit,
      stationHere: stn,
      canTake,
      canTakeOil,
      canAct,
      actLabel,
      storyText: this.storyText,
      showHint: this.showHint,
      flashKey: this.flashKey,
      logs: [...this.logs],
      recap: this.recap,
      activeContract: this.activeContract,
      contractStatus: this.getContractHudStatus(),
      offeredContract: this.offeredContract,
      gameOverStats: this.gameOverStats,
      pickupEvent: null,
      pointsEvent: null,
      achievementEvents: [],
    };
  }

  private stopDevScenes(): void {
    this.skill = null;
    this.edge = null;
    this.danger = null;
    this.climb = null;
    this.rescue = null;
    this.fallS = null;
    this.wind = null;
    this.windCd = 0;
    this.barrel = null;
    this.jumpT = -1;
    this.picking = null;
    this.putting = null;
    this.stableT = 0;
    this.pendingSlip = false;
    this.slipTilt = 0;
    this.dizzy = 0;
    this.skillBanner = null;
    this.prog = 1;
    this.stepContIn = false;
    this.clearInputs();
  }

  private ensurePlayingForDev(): void {
    if (this.flow === 'title') {
      this.start();
    } else if (this.flow === 'paused') {
      this.resume();
    } else if (this.flow === 'station') {
      this.closeStation();
    } else if (this.flow === 'home') {
      this.leaveHome();
      this.closeStation();
    } else if (this.flow === 'gameover') {
      this.restartRun();
    }
  }

  public dev(action: string, n = 0): void {
    switch (action) {
      case 'tp': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        const target = Math.max(0, Math.floor(n));
        this.idx = target;
        this.from = target;
        this.prog = 1;
        this.moveDir = 1;
        this.stepId++;
        this.world.ensureChunks(target);
        break;
      }
      case 'station': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        if (this.cargo.length > 0) {
          const deliveredItems = [...this.cargo];
          const rc = this.makeRecap(deliveredItems);
          this.recordDeliveredCrates(deliveredItems);
          this.delivered += deliveredItems.length;
          this.cargo = [];
          this.bal.b = 0;
          this.bal.v = 0;
          this.checkAchievements();
          this.save();
          this.openStation(rc);
        } else {
          this.openStation(this.makeRecap([]));
        }
        break;
      }
      case 'home': {
        this.stopDevScenes();
        if (this.flow === 'gameover') this.restartRun();
        this.flow = 'home';
        this.autoPaused = false;
        this.oil = 100;
        this.dizzy = 0;
        this.recap = null;
        break;
      }
      case 'gameover': {
        this.stopDevScenes();
        this.triggerGameOver();
        break;
      }
      case 'pause': {
        this.pause(false);
        break;
      }
      case 'resume': {
        this.resume();
        break;
      }
      case 'fall': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        this.triggerFall(false);
        break;
      }
      case 'fallPit': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        this.triggerFall(true);
        break;
      }
      case 'edge': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        const searchFrom = Math.max(this.idx + 1, 21);
        let pitK = -1;
        for (let k = searchFrom; k <= searchFrom + DEV_EDGE_SEARCH_MAX; k++) {
          const fs = this.getFragile(k);
          if (fs) {
            if (!fs.collapsed) this.collapseStone(k, fs);
            pitK = k;
            break;
          }
        }
        if (pitK > 0) {
          this.idx = pitK - 1;
          this.from = pitK - 1;
          this.prog = 1;
          this.moveDir = 1;
          this.stepId++;
          this.world.ensureChunks(pitK - 1);
          this.startEdge();
        }
        break;
      }
      case 'danger': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        this.startDanger();
        break;
      }
      case 'barrel': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        this.triggerHazard('barrel');
        break;
      }
      case 'jump': {
        this.ensurePlayingForDev();
        this.jump();
        break;
      }
      case 'skillWind': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        this.windCd = 0;
        this.wind = null;
        this.triggerHazard('wind');
        break;
      }
      case 'skillJump': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        this.startJumpCheck();
        break;
      }
      case 'checkpoint': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        const cp = this.stationHere()
          ? this.idx
          : Math.max(
              STATION_INTERVAL,
              Math.ceil(Math.max(1, this.idx) / STATION_INTERVAL) * STATION_INTERVAL,
            );
        if (!this.stationHere()) {
          this.idx = cp;
          this.from = cp;
          this.prog = 1;
          this.moveDir = 1;
          this.stepId++;
          this.world.ensureChunks(cp);
        }
        if (this.checkpointIdx >= cp) {
          this.checkpointIdx = Math.max(0, cp - 1);
        }
        this.activateCheckpoint(cp);
        break;
      }
      case 'rescue': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        const cp = Math.floor(Math.max(0, this.idx) / STATION_INTERVAL) * STATION_INTERVAL;
        if (this.idx < cp + DEV_RESCUE_MIN_OFFSET) {
          this.idx = cp + DEV_RESCUE_MIN_OFFSET;
          this.from = this.idx;
          this.prog = 1;
          this.moveDir = 1;
          this.stepId++;
        }
        this.world.ensureChunks(cp);
        this.world.ensureChunks(this.idx);
        if (cp > this.checkpointIdx) {
          this.activateCheckpoint(cp);
        } else if (cp < this.checkpointIdx) {
          this.checkpointIdx = cp;
          if (cp > 0) this.world.setCheckpoint(cp);
        }
        this.startRescue();
        break;
      }
      case 'stop': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        break;
      }
      case 'coins100': {
        this.pts += 100;
        this.save();
        break;
      }
      case 'coins1000': {
        this.pts += 1000;
        this.save();
        break;
      }
      case 'matsFull': {
        const nextMats: Record<string, number> = { ...this.mats };
        for (const spec of CRAFT_MATERIALS) {
          nextMats[spec.name] = MAT_MAX;
        }
        this.mats = nextMats;
        this.save();
        break;
      }
      case 'artifacts3': {
        for (const item of ALL_CATALOG_ITEMS) {
          this.addToInventory(
            { t: 1, q: 1, r: item.rarity, n: item.name, sp: null },
            1,
            DEV_ARTIFACT_GRANT_COUNT,
          );
        }
        this.save();
        break;
      }
      case 'itemsFull': {
        const nextItems: Record<string, number> = { ...this.items };
        for (const spec of CONSUMABLES) {
          nextItems[spec.id] = spec.max;
        }
        this.items = nextItems;
        this.save();
        break;
      }
      case 'skillMax': {
        this.upgrades = {
          bal: MAX_UPGRADE_LEVEL,
          str: MAX_UPGRADE_LEVEL,
          grip: MAX_UPGRADE_LEVEL,
        };
        this.save();
        break;
      }
      case 'skillReset': {
        this.upgrades = { bal: 0, str: 0, grip: 0 };
        this.save();
        break;
      }
      case 'oil': {
        this.oil = clamp(n, 0, 100);
        if (this.oil > 0) this.oilDepletedThisLeg = false;
        this.save();
        break;
      }
      case 'cargo': {
        const count = clamp(Math.floor(n), 0, MAX_LOAD);
        const nextCargo: CargoItem[] = [];
        for (let i = 0; i < count; i++) {
          const item = ALL_CATALOG_ITEMS[i % ALL_CATALOG_ITEMS.length];
          const t = Math.max(0, 2 - Math.floor((i * 3) / Math.max(1, count)));
          nextCargo.push({
            t,
            q: 1,
            r: item.rarity,
            n: item.name,
            sp: null,
          });
        }
        this.cargo = nextCargo;
        if (count === 0) {
          this.bal.b = 0;
          this.bal.v = 0;
          this.bal.fail = 0;
        }
        this.save();
        break;
      }
      default:
        break;
    }
    this.hudDirty = true;
  }
}

export function isStandingAtStation(idx: number): boolean {
  return idx > 0 && idx % STATION_INTERVAL === 0;
}

export function stepIndexToChunk(idx: number): number {
  return Math.floor(idx / SPT);
}
