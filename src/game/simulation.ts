import type { BridgeLog } from './bridge';
import { dailySeed, gameRand, loadDaily, saveDaily, seedGameRandom } from './rng';
import { HAPTIC, vibrate } from './haptics';
import type { Ally } from './types';
import { AudioEngine } from './audio';
import {
  ACHIEVEMENTS,
  achievementValue,
  OIL_SAVE_PER_LEVEL,
  PICK_SPEED_PER_LEVEL,
  upgradeMax,
  CLEAN_DELIVERY_MIN,
  LOADED_WALK_CRATES,
  LOW_OIL_ARRIVAL_PCT,
  ALL_CATALOG_ITEMS,
  BAL_LAVA_SLOW_PER_LEVEL,
  BASE_LOAD,
  CRATE_BASE_SIZE,
  CRATE_TIERS,
  CONSUMABLES,
  CONSUMABLE_BY_ID,
  CRAFT_MATERIALS,
  DEV_ARTIFACT_GRANT_COUNT,
  DEV_RESCUE_MIN_OFFSET,
  GLOVES_SPEED_MULT,
  GRIP_SPEED_PER_LEVEL,
  LANTERN_DRAIN_MULT,
  LAVA_ALT_SCALE_DIV,
  LAVA_BASE_SPEED,
  LAVA_KNOCKBACK_STEPS,
  LAVA_KNOCKBACK_STEP_DUR,
  LAVA_PUSHBACK_SPEED,
  LAVA_HOP_COUNT,
  LAVA_HOP_DUR,
  LAVA_HOP_HEIGHT,
  LAVA_CLOSE_STEPS,
  LAVA_CRIT_STEPS,
  lavaSpeedCap,
  DARING_GAP,
  DARING_BONUS,
  LAVA_STATION_SPEED_MULT,
  ALLY_SPAWN_CHANCE,
  ALLY_BLOCK_STEPS,
  ALLY_OIL_PER_SEC,
  ALLY_LOSS_OIL_SEC,
  GAP_REWARD_CHANCE,
  SLIDE_PUSH_SEC,
  gapIndexAt,
  gapNear,
  gapRange,
  isGapStep,
  GAP_FIRST_STEP,
  ROCK_MATERIALS,
  ROCK_CLEAR_COOLDOWN,
  HAMMER_LEVELS,
  HAMMER_MAX,
  hammerDmg,
  rockClicks,
  rockIndexAt,
  rockStep,
  rockTier,
  isRockStep,
  ORE_SPECS,
  ORE_MAX_PER_RUN_CARRY_SLOTS,
  oreIndexAt,
  oreKind,
  oreStep,
  oreClicks,
  type OreKind,
  CLIFF_SPEED_MULT,
  CLIFF_SLIP_EVERY_MIN,
  CLIFF_SLIP_EVERY_MAX,
  CLIFF_SLIP_DUR,
  TIRED_IDLE_SEC,
  CLIFF_TIRED_IDLE_SEC,
  CLIFF_REWARD_CHANCE,
  hash3,
  layoutHash,
  setLayoutSeed,
  cliffIndexAt,
  cliffRange,
  isCliffStep,
  SURGE_MIN_IDX,
  SURGE_INTERVAL_MIN,
  SURGE_INTERVAL_MAX,
  SURGE_INTERVAL_TIER_SHRINK,
  SURGE_MIN_GAP_TO_START,
  SURGE_RETRY_SEC,
  SURGE_WARN_SEC,
  SURGE_SPEED_MULT,
  SURGE_MAX_SEC,
  SURGE_STOP_GAP,
  SURGE_EBB_SEC_MIN,
  SURGE_EBB_SEC_MAX,
  SURGE_EBB_RETURN,
  TIDE_WARN_SEC,
  TIDE_LEFTOVER_MIN,
  TIDE_LEFTOVER_MAX,
  MAGMA_STONE,
  LAVA_POST_HIT_GAP,
  LAVA_RESCUE_SAFE_GAP,
  LAVA_RETURN_SAFE_STEPS,
  LAVA_ROPE_JUMP_STEPS,
  LAVA_RUBBER_DIST,
  LAVA_RUBBER_MAX_BONUS,
  LAVA_SPEED_PER_TIER,
  LAVA_START_GRACE_SEC,
  LAVA_START_STEP,
  MAT_MAX,
  PERMANENTS,
  PORTAL_ENABLED,
  RECIPES,
  SKILL_COSTS,
  type RecipeNeed,
  OIL_BOTTLE_AMOUNT,
  SPIKES_BOOST_SEC,
  SPIKES_SPEED_MULT,
  type ConsumableId,
  RESCUE_CARRY_DUR,
  RESCUE_LIFT_DUR,
  RESCUE_PLACE_DUR,
  RESCUE_REACH_DUR,
  RESCUE_RELEASE_DUR,
  RESCUE_STABLE_AFTER,
  HITSTOP_GAMEOVER_MS,
  HITSTOP_LAND_MS,
  HITSTOP_LAVA_MS,
  MAX_LOAD,
  MAX_UPGRADE_LEVEL,
  OIL_DRAIN_IDLE,
  OIL_DRAIN_MOVE,
  OIL_DRAIN_PER_CRATE,
  OIL_PICKUP_AMOUNT,
  RUN_FALL_LIMIT,
  RUN_HISTORY_MAX,
  SPT,
  STATION_INTERVAL,
  STEP_DIST,
  STEP_H,
  STORY_LINES,
  balanceK,
  clamp,
  cratePrice,
  getAltitudeTier,
  greedMult,
  STASH_LOSS_CHANCE,
  loadSlow,
  makeContractsForStation,
  pickItemName,
  qualityLabel,
  randTier,
  rollCrateSpecial,
  rewardMaterialRarity,
  rollRarity,
} from './constants';
import type { CrateManager } from './crates';
import type { CyclopsWatcher } from './environment';
import type { WorldMaterials } from './materials';
import { loadSaveData, persistSaveData } from './storage';
import type {
  AchievementId,
  RunHistoryEntry,
  InvStack,
  InvStackView,
  RescueState,
  AudioSettings,
  BalanceState,
  CargoItem,
  CatalogEntry,
  ContractHudStatus,
  FallState,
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
  StationContract,
  ContractId,
  UpgradeKey,
  UpgradeLevels,
  WorldCrate,
  WorldOilPickup,
} from './types';
import type { WorldManager } from './world';

export interface PendingPickupRaw {
  id: number;
  name: string;
  stars: number;
  worldX: number;
  worldY: number;
  worldZ: number;
}

let globalLogId = 1;
let globalPickupEventSeq = 0;
let globalPointsEventSeq = 0;
let globalAchievementEventSeq = 0;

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
  public lavaStep = LAVA_START_STEP;
  // Mitra (kunang-kunang)
  public ally: Ally | null = null;
  private allyBlock = 0;
  private allyOilLowT = 0;
  // Balok akar geser
  public readonly bridges = new Map<number, BridgeLog>();
  public pushing: { n: number; t: number } | null = null;
  private gapRewarded = new Set<number>();
  // Batu penghalang, palu, tambang (V2.4)
  public hammerLv = 0;
  public readonly rockHp = new Map<number, number>(); // sisa "nyawa" batu ke-n
  public readonly rocksDone = new Set<number>();
  public ores: OreKind[] = []; // hasil tambang di tas (lebih berat dari peti)
  public readonly oreHp = new Map<number, number>();
  public readonly oresMined = new Set<number>();
  public lastHit = { kind: 'rock' as 'rock' | 'ore', n: -1, seq: 0, broke: false, t: 99 };
  private swingCd = 0;
  // Tebing samping
  public idleT = 0; // detik diam sejak langkah terakhir (animasi capek)
  public inCliff = false;
  private cliffRewarded = new Set<number>();
  // Dagang dengan Cyclops
  // Amukan lava & pasang-surut
  public tidePhase: 'none' | 'warn' | 'surge' | 'ebb' = 'none';
  private tideNextIn = SURGE_INTERVAL_MAX;
  private tideT = 0; // waktu di fase sekarang
  private tideGain = 0; // tambahan jarak lava selama amuk (tangga)
  private tideEbbDur = 10;
  private tideEbbTotal = 0;
  private tideWarnedReturn = false;
  public tideSecLeft = 0;
  public lavaActive = false;
  private lavaWaitTimer = LAVA_START_GRACE_SEC;
  public lavaHitCooldown = 0;
  // Terkena lava: mundur beberapa langkah sambil meloncat kecil kesakitan.
  private knockLeft = 0;
  private lavaPushTo: number | null = null;
  private hopT = -1;
  private lavaRumbleTimer = 0;
  private prevLavaGapBucket = -1;
  private prevLavaClose = false;
  private prevLavaCrit = false;
  public gameOverReason: 'lava' | 'fall' = 'fall';

  // Checkpoint: pos terakhir yang pernah dikunjungi. Jatuh ke-4 diselamatkan tangan Cyclops ke sini.
  public checkpointIdx = 0;
  public rescue: RescueState | null = null;
  private stableT = 0;
  private skillBanner: { text: string; t: number } | null = null;
  private loadTip = false; // tooltip beban: muncul saat mengambil peti, hilang saat berjalan lagi
  public runSeed = 0;
  public mode: 'normal' | 'daily' = 'normal';
  private dailyRec = loadDaily(dailySeed());
  public runFalls = 0;
  private zoneSeen = new Set<number>();
  private zoneKey = 0;

  private prevRunIdx = 0;
  private loadedWalk = 0;
  private runStartBest = 0;
  private runStartAch = new Set<AchievementId>();
  private runStartCatalog = new Set<string>();
  private simTime = 0;
  private oilPanicTimer = 0;

  public maxStepSession = 0;
  public activeContract: StationContract | null = null;
  public offeredContracts: StationContract[] = [];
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
  public spikeTimer = 0;
  public upgrades: UpgradeLevels;
  public audioSettings: AudioSettings;
  public catalog: Record<string, CatalogEntry>;
  public achievements: AchievementId[];
  public runHistory: RunHistoryEntry[] = [];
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
  private logTimers = new Map<number, number>();
  private hudDirty = true;
  private prevOilWarn = false;
  private prevOilEmpty = false;
  private prevBalAbsBucket = 0;
  private prevHazardSig = '';
  private pendingPickupRaw: PendingPickupRaw | null = null;
  private pendingPointsDelta = 0;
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
    this.runHistory = [...saved.runHistory];
    this.hammerLv = Math.max(0, Math.min(HAMMER_MAX, Math.floor(saved.hammer ?? 0)));
    this.audio.setSettings(this.audioSettings);

    this.newRunSeed();
    this.snapshotRunStart();
  }

  // Rekam keadaan awal run untuk layar game over (rekor baru, achievement, artefak baru).
  private snapshotRunStart(): void {
    this.runStartBest = this.best;
    this.runStartAch = new Set(this.achievements);
    this.runStartCatalog = new Set(Object.keys(this.catalog));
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
      runHistory: [...this.runHistory],
      hammer: this.hammerLv,
    });
  }

  public clearRunHistory(): void {
    this.runHistory = [];
    this.save();
    this.hudDirty = true;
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
    const name = pickItemName(rar, gameRand());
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
    this.addLog(`Sold ${n}× ${st.n}: +● ${gain}`);
    this.hudDirty = true;
  }

  // ---- Item pakai-habis (tahap C) ----
  public buyItem(id: ConsumableId): void {
    const spec = CONSUMABLE_BY_ID[id];
    if (!spec || this.flow !== 'station') return;
    const have = this.items[id] ?? 0;
    if (!spec.enabled) {
      this.addLog(`${spec.name} is not available yet.`);
      return;
    }
    if (have >= spec.max) {
      this.addLog(`You already carry the maximum of ${spec.name} (${spec.max}).`);
      return;
    }
    if (this.pts < spec.price) {
      this.addLog(`Not enough coins for ${spec.name} (● ${spec.price}).`);
      return;
    }
    this.pts -= spec.price;
    this.items = { ...this.items, [id]: have + 1 };
    this.save();
    this.audio.playWoodTap(0.9);
    this.addLog(`Bought ${spec.name}: -● ${spec.price}`);
    this.hudDirty = true;
  }

  public useItem(id: ConsumableId): void {
    if (this.flow !== 'playing' || this.fallS || this.rescue || this.picking || this.putting) return;
    const have = this.items[id] ?? 0;
    if (id === 'rope') {
      this.addLog(have > 0 ? 'The safety rope activates automatically when lava or a fall threatens you.' : 'You don’t have a safety rope.');
      return;
    }
    if (have <= 0) {
      this.addLog(`You don’t have ${CONSUMABLE_BY_ID[id]?.name ?? 'that item'}.`);
      return;
    }
    if (id === 'oil') {
      if (this.oil >= 95) {
        this.addLog('The lantern is still full.');
        return;
      }
      this.oil = Math.min(100, this.oil + OIL_BOTTLE_AMOUNT);
      this.oilDepletedThisLeg = false;
      this.audio.playOilPickup();
      this.addLog(`Oil bottle used (+${OIL_BOTTLE_AMOUNT}%).`);
    } else if (id === 'spikes') {
      if (this.spikeTimer > 0) {
        this.addLog('Spiked boots are still active.');
        return;
      }
      this.spikeTimer = SPIKES_BOOST_SEC;
      this.audio.playWoodTap(0.8);
      this.addLog(`Spiked boots active (${SPIKES_BOOST_SEC}s): you climb faster!`);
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

  // ---- Home dan craft (tahap D) ----
  public buyMaterial(name: string): void {
    const spec = CRAFT_MATERIALS.find((m) => m.name === name);
    if (!spec || this.flow !== 'station') return;
    const have = this.mats[name] ?? 0;
    if (have >= MAT_MAX) {
      this.addLog(`${name} is already full (${MAT_MAX}).`);
      return;
    }
    if (this.pts < spec.price) {
      this.addLog(`Not enough coins for ${name} (● ${spec.price}).`);
      return;
    }
    this.pts -= spec.price;
    this.mats = { ...this.mats, [name]: have + 1 };
    this.save();
    this.audio.playWoodTap(0.9);
    this.addLog(`Bought ${name}: -● ${spec.price}`);
    this.hudDirty = true;
  }

  public usePortal(): void {
    if (this.flow !== 'station' || !this.stationHere() || !PORTAL_ENABLED) return;
    if ((this.items.portal ?? 0) <= 0) {
      this.addLog('You don’t have a home portal.');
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
    this.addLog('Portal open. You go Home — the lava pauses for now.');
    this.hudDirty = true;
  }

  public leaveHome(): void {
    if (this.flow !== 'home') return;
    this.flow = 'station';
    this.recap = null;
    this.lavaActive = true;
    this.lavaStep = Math.min(this.lavaStep, this.idx - LAVA_RETURN_SAFE_STEPS);
    this.lavaHitCooldown = 1.0;
    this.audio.playWoodTap(0.7);
    this.addLog(`Back at post ${this.idx} — the lava is chasing you again from below!`);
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
      this.addLog('You already have it.');
      return;
    }
    if (!isPerm) {
      const spec = CONSUMABLE_BY_ID[rc.out as ConsumableId];
      if ((this.items[rc.out] ?? 0) + rc.qty > spec.max) {
        this.addLog(`${spec.name} is already full (${spec.max}).`);
        return;
      }
    }
    for (const nd of rc.needs) {
      if (this.countMaterial(nd.name) < nd.n) {
        this.addLog(`Missing material: ${nd.name} ×${nd.n}.`);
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
    this.addLog(`Crafted ${nm}!`);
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
    this.addLog(`Sold the whole stash (${units}): +● ${gain}`);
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
        if (gameRand() < STASH_LOSS_CHANCE) lost++;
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
      id: ++globalPointsEventSeq,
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
      const val = achievementValue(spec, this.best, Object.keys(this.catalog).length, this.stats);
      if (val >= spec.target) {
        owned.add(spec.id);
        unlocked = true;
        // Hadiah hanya diberikan sekali: id yang sudah ada di owned tidak pernah diproses ulang.
        const mat = this.grantRewardMaterial(spec.reward);
        this.pendingAchievementEvents.push({
          id: ++globalAchievementEventSeq,
          title: spec.title,
          reward: spec.reward,
          material: mat,
        });
        this.addLog(`ACHIEVEMENT UNLOCKED: ${spec.title}! +${mat}`);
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
    } else if (this.oil < LOW_OIL_ARRIVAL_PCT) {
      this.stats = { ...this.stats, lowOilArrivals: this.stats.lowOilArrivals + 1 };
    }
    if (items.length >= CLEAN_DELIVERY_MIN && this.legFalls === 0) {
      this.stats = { ...this.stats, cleanDelivery: this.stats.cleanDelivery + 1 };
    }
    this.checkAchievements();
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

  public get lavaY(): number {
    return (this.lavaStep + 1) * STEP_H;
  }

  public getLavaGapSteps(): number {
    const effStep =
      this.from >= 0 ? this.from + (this.idx - this.from) * this.prog : this.idx;
    return effStep - this.lavaStep;
  }

  public totalWeight(): number {
    return (
      this.cargo.reduce((sum, item) => sum + CRATE_TIERS[item.t].weight, 0) +
      this.ores.reduce((sum, o) => sum + ORE_SPECS[o].weight, 0)
    );
  }

  // Ruang beban terpakai: peti = 1, hasil tambang = jatah lebih besar (kristal 2, emas 3).
  public usedSlots(): number {
    return this.cargo.length + this.oreSlots();
  }

  private oreSlots(): number {
    let n = 0;
    for (const o of this.ores) n += ORE_SPECS[o].slots;
    return n;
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
    this.bal.v += (gameRand() < 0.5 ? -1 : 1) * (base + perK * k);
  }

  private slowFactor(): number {
    const slow =
      1 +
      loadSlow(this.usedSlots()) * (1 - 0.12 * this.upgrades.str) +
      0.3 * this.dizzy +
      (this.oil <= 0 ? 0.18 : 0);
    const speedBonus =
      (1 - GRIP_SPEED_PER_LEVEL * this.upgrades.grip) *
      (this.crafted.includes('gloves') ? GLOVES_SPEED_MULT : 1) *
      (this.spikeTimer > 0 ? SPIKES_SPEED_MULT : 1);
    const cliffSlow = isCliffStep(this.idx) ? 1 / CLIFF_SPEED_MULT : 1;
    return clamp(slow * speedBonus, 0.45, 1.8) * cliffSlow;
  }

  public getEstStepDur(): number {
    return 0.42 * this.slowFactor();
  }

  public isStepContinuingOut(): boolean {
    if (
      this.flow !== 'playing' ||
      this.fallS ||
      this.picking ||
      this.putting
    ) {
      return false;
    }
    const nextDir = this.queuedDir !== 0 ? this.queuedDir : this.holdDir;
    if (nextDir !== this.moveDir) return false;
    const nextIdx = this.idx + nextDir;
    return nextIdx >= 0;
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
    this.addLog(`Lantern oil found! (+${OIL_PICKUP_AMOUNT}%)`);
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
    const id = globalLogId++;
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

  // Mode harian (P16): seed dari tanggal UTC; skor harian disimpan terpisah.
  public startDaily(): void {
    if (this.flow !== 'title') return;
    this.mode = 'daily';
    this.dailyRec = loadDaily(dailySeed());
    this.newRunSeed();
    this.start();
  }

  public leaveDaily(): void {
    if (this.mode !== 'daily') return;
    this.mode = 'normal';
    this.restartRun();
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
    this.ores = [];
    this.rockHp.clear();
    this.rocksDone.clear();
    this.oreHp.clear();
    this.oresMined.clear();
    this.swingCd = 0;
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
    this.spikeTimer = 0;
    this.oilDepletedThisLeg = false;
    this.oilPanicTimer = 0;
    this.lavaStep = LAVA_START_STEP;
    this.lavaActive = false;
    this.lavaWaitTimer = LAVA_START_GRACE_SEC;
    this.lavaHitCooldown = 0;
    this.knockLeft = 0;
    this.lavaPushTo = null;
    this.hopT = -1;
    this.resetTide();
    this.cliffRewarded.clear();
    this.ally = null;
    this.allyBlock = 0;
    this.allyOilLowT = 0;
    this.bridges.clear();
    this.pushing = null;
    this.gapRewarded.clear();
    this.idleT = 0;
    this.inCliff = false;
    this.lavaRumbleTimer = 0;
    this.prevLavaGapBucket = -1;
    this.prevLavaClose = false;
    this.prevLavaCrit = false;
    this.gameOverReason = 'fall';
    this.loadTip = false;
    this.rescue = null;
    this.checkpointIdx = 0;
    this.world.clearCheckpoints();
    this.stableT = 0;
    this.skillBanner = null;
    this.runFalls = 0;
    this.zoneSeen.clear();
    this.prevRunIdx = 0;
    this.loadedWalk = 0;
    this.newRunSeed();
    this.snapshotRunStart();
    this.maxStepSession = 0;
    this.activeContract = null;
    this.offeredContracts = [];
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
    this.addLog('A new climb begins!');
    this.hudDirty = true;
  }

  public triggerGameOver(reason: 'lava' | 'fall' = 'fall'): void {
    if (this.flow === 'gameover') return;
    this.clearInputs();
    this.gameOverReason = reason;
    this.flow = 'gameover';
    vibrate(HAPTIC.gameOver);
    this.autoPaused = false;
    this.recap = null;
    this.audio.playGameOver();
    this.flashKey++;
    this.addTrauma(0.9);
    this.addHitStop(HITSTOP_GAMEOVER_MS);
    const [lostUnits, keptUnits] = this.loseInventorySome();
    if (this.mode === 'daily' && this.maxStepSession > this.dailyRec.best) {
      this.dailyRec = { seed: dailySeed(), best: this.maxStepSession };
      saveDaily(this.dailyRec);
    }
    // P19: riwayat lokal, ditulis hanya saat game over.
    this.runHistory = [
      ...this.runHistory,
      { t: Date.now(), step: this.maxStepSession, cause: reason, delivered: this.delivered, pts: this.pts },
    ].slice(-RUN_HISTORY_MAX);
    this.save();
    this.gameOverStats = {
      maxStepSession: this.maxStepSession,
      maxDistanceMeters: +(this.maxStepSession * STEP_DIST).toFixed(1),
      delivered: this.delivered,
      pts: this.pts,
      lostUnits,
      keptUnits,
      bestBefore: this.runStartBest,
      newRecord: this.maxStepSession > this.runStartBest,
      newAchievements: this.achievements.filter((a) => !this.runStartAch.has(a)),
      newCatalog: Object.keys(this.catalog).filter((n) => !this.runStartCatalog.has(n)),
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

  // ===== Hazard RNG seed & slide limit =====
  private newRunSeed(): void {
    seedGameRandom(this.mode === 'daily' ? dailySeed() : null);
    this.runSeed = this.mode === 'daily' ? dailySeed() : Math.floor(gameRand() * 1000000) + 1;
    setLayoutSeed(this.runSeed);
  }

  // Jumlah anak tangga yang bisa dituruni (maks n) sampai dasar tangga.
  private slideLimit(n: number): number {
    return Math.min(n, Math.max(0, this.idx));
  }

  // ---- Checkpoint dan penyelamatan Cyclops ----
  private activateCheckpoint(k: number): void {
    if (k <= this.checkpointIdx) return;
    this.checkpointIdx = k;
    this.world.setCheckpoint(k);
    this.showStory(`CHECKPOINT POST ${k} SAVED`, 2.6);
    this.addLog(`Checkpoint saved at post ${k}. The lantern sign glows.`);
    this.audio.playWoodTap(0.95);
    this.hudDirty = true;
  }

  private startRescue(): void {
    if (this.rescue) return;
    this.loseInventorySome(); // no-op selama STASH_LOSS_CHANCE = 0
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
    this.addLog('A giant hand reaches out of the window to save you...');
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
      // Pindahkan pemain ke checkpoint aman di atas lava saat layar gelap.
      const safeTo = r.to; // selalu diturunkan di checkpoint; lava ditarik turun di bawahnya
      r.to = safeTo;
      this.fallS = null;
      this.picking = null;
      this.putting = null;
      this.idx = safeTo;
      this.from = safeTo;
      this.prog = 1;
      this.moveDir = 1;
      this.stepId++;
      this.stepContIn = false;
      this.world.ensureChunks(safeTo);
      this.lavaStep = Math.min(this.lavaStep, safeTo - LAVA_RESCUE_SAFE_GAP);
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
      this.addLog('You’re dizzy... walk slowly. Keep climbing away from the lava!');
      this.hudDirty = true;
    }
  }

  // Streak untuk achievement: berjalan dengan >=10 peti tanpa jatuh/berhenti.
  private trackRunStreaks(gained: number): void {
    let changed = false;
    if (this.cargo.length >= LOADED_WALK_CRATES) {
      this.loadedWalk += gained;
      if (this.loadedWalk > this.stats.longestLoadedWalk) {
        this.stats = { ...this.stats, longestLoadedWalk: this.loadedWalk };
        changed = true;
      }
    } else {
      this.loadedWalk = 0;
    }
    if (changed) {
      this.checkAchievements();
      this.save();
    }
  }

  private noteZone(): void {
    const tier = getAltitudeTier(this.idx);
    if (tier > 0 && !this.zoneSeen.has(tier)) {
      this.zoneSeen.add(tier);
      this.zoneKey++; // banner zona ditampilkan App (P8); tidak lagi lewat kotak cerita
      this.hudDirty = true;
    }
  }

  private noteAdvance(): void {
    const gained = this.idx - this.prevRunIdx;
    this.prevRunIdx = this.idx;
    if (gained > 0) this.trackRunStreaks(gained);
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

  // Peti tersusun dari bawah (indeks 0) ke atas. Rapi = ukuran besar di bawah, kecil di atas.
  public isCargoSorted(): boolean {
    for (let i = 1; i < this.cargo.length; i++) {
      if (this.cargo[i].t > this.cargo[i - 1].t) return false;
    }
    return true;
  }

  // ---- Inventory: sortir dan buang ----
  public sortCargo(): void {
    if (this.flow !== 'playing' && this.flow !== 'paused') return;
    if (this.fallS || this.rescue) return;
    // Terbesar di bawah (indeks 0), terkecil di atas. Urutan stabil untuk ukuran yang sama.
    this.cargo = this.cargo
      .map((o, i) => ({ o, i }))
      .sort((a, b) => b.o.t - a.o.t || a.i - b.i)
      .map((x) => x.o);
    this.audio.playWoodTap(0.8);
    this.addLog('Crates sorted: large at the bottom, small on top.');
    this.hudDirty = true;
  }

  // index = posisi dari bawah (0) ke atas. Peti jatuh ke anak tangga di bawah dan bisa diambil lagi.
  public discardCargo(index: number): void {
    if (this.flow !== 'playing' && this.flow !== 'paused') return;
    if (this.fallS || this.rescue || this.picking || this.putting) return;
    if (index < 0 || index >= this.cargo.length) return;
    const [o] = this.cargo.splice(index, 1);
    if (o.sp === 'fragile') {
      this.audio.playShatter();
      this.addLog(`Crate ${o.n} [FRAGILE] shattered when discarded.`);
    } else {
      this.crates.dropNear(Math.max(0, this.idx - 1), o, 0.8);
      this.addLog(`Crate ${o.n} was thrown down.`);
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

  public step(d: 1 | -1, _fresh = true, cont = false): void {
    if (this.flow !== 'playing' || this.fallS || this.picking || this.putting) return;
    if (this.rescue || this.pushing) return;
    if (this.prog >= 1 && isGapStep(this.idx + d)) {
      const n = gapIndexAt(this.idx + d);
      if (!this.gapSolved(n)) {
        this.skillBanner = { text: 'CHASM AHEAD! PUSH THE ROOT LOG (E)', t: 1.6 };
        this.hudDirty = true;
        return;
      }
    }
    if (this.prog >= 1 && d > 0 && this.rockBlocks(this.idx + 1)) {
      this.skillBanner = { text: 'ROCK IN THE WAY! SMASH IT WITH CLICKS (E)', t: 1.6 };
      this.hudDirty = true;
      return;
    }
    if (this.knockLeft > 0) {
      // Input buffering: tekan naik di akhir terpental -> langsung jalan begitu selesai.
      if (this.knockLeft <= 1) this.queuedDir = d;
      return;
    }
    if (this.prog < 1) {
      this.queuedDir = d;
      return;
    }
    if (this.idx + d < 0) return;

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
    if (this.usedSlots() >= MAX_LOAD) {
      if (adjOilItem) {
        this.collectOilAt(adjOilItem.o.k);
        return;
      }
      this.addLog(`Load full (${MAX_LOAD}). Drop it off at a post first.`);
      return;
    }

    const { c, d } = adj;
    const spec = CRATE_TIERS[c.tier];
    this.picking = { cr: c, d, t: 0, dur: (1.2 + 0.4 * spec.scale) * (1 - PICK_SPEED_PER_LEVEL * this.upgrades.pick) };
    this.moveDir = d;
    this.stepId++;
    this.from = this.idx - d;
    this.prog = 1;
    c.mesh.visible = false;
    this.audio.playWoodTap(0.5);
    if (!this.pickSeen) {
      this.showStory('Crouch, lift, put it on your back. Big crates are heavy, high stars are worth more.', 3.4);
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
      !this.stationHere()
    ) {
      return;
    }
    if (this.load <= 0 && this.ores.length === 0) {
      this.openStation(null);
      return;
    }
    this.putting = { t: 0, dur: 1.3, done: false, rc: null };
    this.hudDirty = true;
  }

  public doAction(): void {
    if (this.flow !== 'playing' || this.rescue) return;
    if (this.hammerTarget()) {
      this.hammerHit();
    } else if (this.stationHere() && (this.load > 0 || this.ores.length > 0 || (!this.adjCrate() && !this.adjOil()))) {
      this.doPut();
    } else if (this.adjOil() && (!this.adjCrate() || this.load >= MAX_LOAD)) {
      const oilAdj = this.adjOil();
      if (oilAdj) this.collectOilAt(oilAdj.o.k);
    } else if (this.allyReachable() && !this.adjCrate()) {
      this.freeAlly();
    } else if (this.pushableGap() >= 0 && !this.adjCrate()) {
      this.doPush();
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
    if (ct.id === 'big1') {
      return this.legFalls === 0 && items.some((o) => o.t === 2);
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
        this.addLog(`CONTRACT COMPLETE! Bonus material: ${mat}`);
      } else {
        this.addLog('Contract failed: the lantern oil ran out.');
      }
      this.activeContract = null;
      this.oilDepletedThisLeg = false;
      this.hudDirty = true;
    }
  }

  public toggleContract(id: ContractId): void {
    if (this.flow !== 'station' || !this.stationHere()) return;
    if (this.offeredContracts.length === 0 || this.offeredContracts[0].targetPos !== this.idx + STATION_INTERVAL) {
      this.offeredContracts = makeContractsForStation(this.idx);
    }
    const pick = this.offeredContracts.find((c) => c.id === id);
    if (!pick) return;
    const alreadyAccepted = this.activeContract?.id === pick.id && this.activeContract.targetPos === pick.targetPos;
    this.activeContract = alreadyAccepted ? null : { ...pick };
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
        this.addLog(`CONTRACT COMPLETE! Bonus material: ${mat}`);
      } else {
        this.addLog('The contract at this post was not fulfilled.');
      }
      this.activeContract = null;
      this.oilDepletedThisLeg = false;
    }

    if (this.stationHere()) {
      if (this.offeredContracts.length === 0 || this.offeredContracts[0].targetPos !== this.idx + STATION_INTERVAL) {
        this.offeredContracts = makeContractsForStation(this.idx);
      }
    } else {
      this.offeredContracts = [];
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

  // Skill tree: dibuka di Home dengan bahan langka.
  public buySkill(key: UpgradeKey): void {
    if (this.flow !== 'home') return;
    const level = this.upgrades[key];
    if (level >= upgradeMax(key)) return;
    const needs = SKILL_COSTS[key][level];
    for (const nd of needs) {
      if (this.countMaterial(nd.name) < nd.n) {
        this.addLog(`Missing material: ${nd.name} ×${nd.n}.`);
        return;
      }
    }
    this.consumeNeeds(needs);
    this.upgrades = { ...this.upgrades, [key]: level + 1 };
    this.save();
    this.audio.playWoodTap(0.9);
    this.addLog('Skill upgraded!');
    this.hudDirty = true;
  }

  private finishPick(): void {
    if (!this.picking) return;
    vibrate(HAPTIC.pick);
    const c = this.picking.cr;
    const halfH = (CRATE_BASE_SIZE * CRATE_TIERS[c.tier].scale) / 2;
    this.pendingPickupRaw = {
      id: ++globalPickupEventSeq,
      name: c.name,
      stars: c.rar,
      worldX: c.mesh.position.x,
      worldY: c.mesh.position.y + halfH + 0.08,
      worldZ: c.mesh.position.z,
    };
    if (c.id) this.crates.taken.add(c.id);
    this.crates.removeCrate(c);
    const hot = this.lavaActive && this.getLavaGapSteps() <= DARING_GAP;
    this.cargo.push({ t: c.tier, q: c.q, r: c.rar, n: c.name, sp: c.special ?? null, hot });
    if (hot) {
      this.skillBanner = { text: `DARING GRAB! +${Math.round(DARING_BONUS * 100)}% AT THE POST`, t: 1.6 };
      this.addTrauma(0.12);
    }
    this.picking = null;
    this.loadTip = true;
    {
      let d = 0;
      let st = this.stats;
      if (c.tier === 2) st = { ...st, bigCratesPicked: st.bigCratesPicked + 1 };
      if (c.rar === 5) st = { ...st, fiveStarCollected: st.fiveStarCollected + 1 };
      if (st !== this.stats) {
        this.stats = st;
        d = 1;
      }
      if (d) {
        this.checkAchievements();
        this.save();
      }
    }

    const spTag =
      c.special === 'fragile' ? ' [FRAGILE +35%]' : c.special === 'vib' ? ' [VIBRATING +25%]' : '';
    this.addLog(`Got crate ${c.name}${spTag}${hot ? ' [DARING +' + Math.round(DARING_BONUS * 100) + '%]' : ''}. Total ${this.cargo.length}/${MAX_LOAD}`);
    if (this.cargo.length === BASE_LOAD + 1 && !this.passedBaseLoadLogged) {
      this.passedBaseLoadLogged = true;
      this.addLog('Heavy load: you climb slower with the lava behind you.');
    }
    if (this.cargo.length === MAX_LOAD - 2) this.addLog('Approaching the load limit.');
    if (this.cargo.length === MAX_LOAD) this.addLog('Load full.');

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
    // Daring grabs: crates picked with the lava close sell for more (locked into the stash like greed).
    let daringN = 0;
    let daringPts = 0;
    for (const o of items) {
      if (o.hot) {
        daringN++;
        daringPts += Math.round(cratePrice(o) * lockMult * DARING_BONUS);
        this.addToInventory(o, lockMult * (1 + DARING_BONUS));
      } else {
        this.addToInventory(o, lockMult);
      }
    }
    if (daringN > 0 && daringPts > 0) {
      totalPoints += daringPts;
      grouped.set('daring', {
        name: 'Daring grabs (lava close)',
        stars: 1,
        tierLabel: 'bonus',
        qualityLabel: `+${Math.round(DARING_BONUS * 100)}%`,
        special: null,
        count: daringN,
        points: daringPts,
      });
    }
    // Hasil tambang: harga tetap (tanpa bonus keserakahan), masuk gudang seperti bahan lain lalu dijual di tab Gudang.
    if (this.ores.length > 0) {
      for (const kind of ['crystal', 'gold'] as const) {
        const cnt = this.ores.filter((x) => x === kind).length;
        if (cnt === 0) continue;
        const sp = ORE_SPECS[kind];
        const it = { t: sp.t, q: 1, r: sp.r, n: sp.name, sp: null };
        const pr = cratePrice(it) * cnt;
        totalPoints += pr;
        grouped.set(`ore|${kind}`, { name: sp.name, stars: sp.r, tierLabel: 'mined', qualityLabel: 'pure', special: null, count: cnt, points: pr });
        this.addToInventory(it, 1, cnt);
      }
      this.ores = [];
    }

    let contractBonus: RecapResult['contractBonus'] = null;
    if (this.activeContract && this.idx >= this.activeContract.targetPos) {
      if (this.checkContractSatisfied(this.activeContract, items)) {
        const mat = this.grantRewardMaterial(this.activeContract.reward);
        this.stats = { ...this.stats, contractsDone: this.stats.contractsDone + 1 };
        contractBonus = {
          title: this.activeContract.title,
          subtitle: 'Contract fulfilled!',
          points: 0,
          material: mat,
        };
      } else {
        contractBonus = {
          title: this.activeContract.title,
          subtitle: 'Contract requirement failed',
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
    this.bal.v += (gameRand() < 0.5 ? -1 : 1) * (0.1 + 0.2 * k) * (1 - 0.09 * this.upgrades.bal);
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
        this.addLog('Lantern oil refilled at the post.');
        this.hudDirty = true;
      }
    } else {
      const tier = getAltitudeTier(this.idx);
      const drain =
        (this.prog < 1 ? OIL_DRAIN_MOVE : OIL_DRAIN_IDLE) * (1 + OIL_DRAIN_PER_CRATE * this.load) +
        tier * 0.12;
      this.oil = Math.max(
        0,
        this.oil -
          drain *
            (this.crafted.includes('lantern') ? LANTERN_DRAIN_MULT : 1) *
            (1 - OIL_SAVE_PER_LEVEL * this.upgrades.oil) *
            dt,
      );
      if (this.oil <= 0 && !this.oilDepletedThisLeg) {
        this.oilDepletedThisLeg = true;
        this.addLog(
          'OUT OF OIL! It’s dark and you slow down until a post / oil bottle!',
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
      if (this.crates.crates.has(ok)) continue;
      if (this.crates.addOilPickup(ok, `dark:${ok}:${this.stepId}`)) {
        this.addLog('TOTAL DARKNESS! Look for the faintly glowing oil bottle.');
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
    return off === 0 ? ' BOTTLE HERE' : ` BOTTLE ${Math.abs(off)} ${off > 0 ? '▲' : '▼'}`;
  }

  // Peti langka di puncak segmen tebing (opsional, hanya sebagian segmen).
  private checkCliffReward(): void {
    if (this.flow !== 'playing') return;
    for (let look = 0; look <= 12; look += 6) {
      const n = cliffIndexAt(this.idx + look);
      if (n < 0 || this.cliffRewarded.has(n)) continue;
      this.cliffRewarded.add(n);
      if (layoutHash(n, 29, 5) >= CLIFF_REWARD_CHANCE) continue;
      const [, end] = cliffRange(n);
      const ra = gameRand() < 0.6 ? 3 : 4;
      this.crates.addCrate(end, null, 4, 2, 1, ra, pickItemName(ra, gameRand()), null);
    }
  }

  // ---- Mitra ----
  private allyReachable(): boolean {
    return (
      this.ally !== null &&
      this.ally.state === 'stuck' &&
      Math.abs(this.idx - this.ally.k) <= 1 &&
      this.flow === 'playing' &&
      this.prog >= 1 &&
      !this.picking &&
      !this.putting &&
      !this.fallS &&
      !this.rescue
    );
  }

  private freeAlly(): void {
    if (!this.allyReachable() || !this.ally) return;
    this.ally = { state: 'follow', k: this.ally.k };
    this.allyOilLowT = 0;
    this.stats = { ...this.stats, alliesSaved: this.stats.alliesSaved + 1 };
    this.skillBanner = { text: 'A FIREFLY FOLLOWS YOU', t: 2.2 };
    this.addLog('Firefly freed! It lights the way, but it also eats oil.');
    this.audio.playOilPickup();
    this.checkAchievements();
    this.save();
    this.hudDirty = true;
  }

  private loseAlly(why: string): void {
    if (!this.ally) return;
    this.ally = null;
    this.allyOilLowT = 0;
    this.addLog(why);
    this.hudDirty = true;
  }

  private updateAlly(dt: number): void {
    if (this.flow !== 'playing') return;
    const block = Math.floor(this.idx / ALLY_BLOCK_STEPS);
    if (block > this.allyBlock) {
      this.allyBlock = block;
      if (!this.ally && gameRand() < ALLY_SPAWN_CHANCE) {
        const k = block * ALLY_BLOCK_STEPS + 8 + Math.floor(gameRand() * 40);
        if (k > this.idx + 3 && k % STATION_INTERVAL !== 0 && !isGapStep(k) && !isCliffStep(k) && !isRockStep(k)) {
          this.ally = { state: 'stuck', k };
          this.hudDirty = true;
        }
      }
    }
    if (this.ally?.state === 'stuck' && this.idx > this.ally.k + 8) {
      this.ally = null; // tertinggal di bawah
      this.hudDirty = true;
    }
    if (this.ally?.state === 'follow') {
      this.oil = Math.max(0, this.oil - ALLY_OIL_PER_SEC * dt);
      if (this.oil <= 0) {
        this.allyOilLowT += dt;
        if (this.allyOilLowT >= ALLY_LOSS_OIL_SEC) {
          this.loseAlly('The oil was out for too long. The firefly flew away.');
        }
      } else {
        this.allyOilLowT = 0;
      }
    }
  }

  // ---- Balok akar geser ----
  private logOf(n: number): BridgeLog | null {
    const r = gapRange(n);
    if (!r) return null;
    let l = this.bridges.get(n);
    if (!l) {
      l = { s: r[0] - r[1], from: r[0] - r[1], t: 1 };
      this.bridges.set(n, l);
    }
    return l;
  }

  public gapSolved(n: number): boolean {
    const r = gapRange(n);
    if (!r) return true;
    const l = this.logOf(n);
    return !l || (l.s >= r[0] && l.t >= 1);
  }

  // ---- Batu penghalang, palu, tambang ----
  public rockBlocks(k: number): boolean {
    const n = rockIndexAt(k);
    return n >= 0 && !this.rocksDone.has(n);
  }

  // Lontaran/loncatan otomatis tidak boleh menembus batu yang belum dipecahkan.
  private clampKnockByRock(n: number): number {
    for (let j = 1; j <= n; j++) {
      if (this.rockBlocks(this.idx + j)) return j - 1;
    }
    return n;
  }

  private rockHpMax(n: number): number {
    return ROCK_MATERIALS[rockTier(n)].hp;
  }

  // Target palu sekarang: batu tepat di atas (menghalangi) atau simpul tambang di dinding pada anak tangga ini.
  public hammerTarget(): { kind: 'rock' | 'ore'; n: number } | null {
    if (
      this.flow !== 'playing' ||
      this.prog < 1 ||
      this.picking ||
      this.putting ||
      this.fallS ||
      this.rescue ||
      this.pushing ||
      this.knockLeft > 0
    ) {
      return null;
    }
    const rn = rockIndexAt(this.idx + 1);
    if (rn >= 0 && !this.rocksDone.has(rn)) return { kind: 'rock', n: rn };
    const on = oreIndexAt(this.idx);
    if (on >= 0 && !this.oresMined.has(on)) return { kind: 'ore', n: on };
    return null;
  }

  // Klik/ketuk/E: satu ayunan palu. Batas kecepatan kasar agar auto-clicker tidak menembus balance.
  public hammerHit(): void {
    const tg = this.hammerTarget();
    if (!tg || this.swingCd > 0) return;
    if (tg.kind === 'ore') {
      const kind = oreKind(tg.n);
      const spec = ORE_SPECS[kind];
      if (this.usedSlots() + spec.slots > MAX_LOAD || this.oreSlots() + spec.slots > ORE_MAX_PER_RUN_CARRY_SLOTS) {
        this.skillBanner = { text: 'BAG TOO HEAVY FOR THIS NUGGET', t: 1.4 };
        this.hudDirty = true;
        return;
      }
    }
    this.swingCd = ROCK_CLEAR_COOLDOWN;
    const dmg = hammerDmg(this.hammerLv);
    const map = tg.kind === 'rock' ? this.rockHp : this.oreHp;
    const full = tg.kind === 'rock' ? this.rockHpMax(tg.n) : ORE_SPECS[oreKind(tg.n)].hp;
    const left = (map.get(tg.n) ?? full) - dmg;
    this.lastHit = { kind: tg.kind, n: tg.n, seq: this.lastHit.seq + 1, broke: left <= 0, t: 0 };
    this.addTrauma(0.12);
    if (left > 0) {
      map.set(tg.n, left);
      this.audio.playHammerHit(tg.kind, false, tg.kind === 'ore' ? oreKind(tg.n) : 'crystal');
      this.addHitStop(28);
      vibrate(HAPTIC.hit);
      this.hudDirty = true;
      return;
    }
    map.delete(tg.n);
    this.audio.playHammerHit(tg.kind, true, tg.kind === 'ore' ? oreKind(tg.n) : 'crystal');
    vibrate(HAPTIC.smash);
    this.addTrauma(0.38);
    this.addHitStop(90);
    if (tg.kind === 'rock') {
      this.rocksDone.add(tg.n);
      this.addLog(`${ROCK_MATERIALS[rockTier(tg.n)].name} rock shattered! The way is open.`);
      this.skillBanner = { text: 'ROCK SMASHED!', t: 1.1 };
    } else {
      this.oresMined.add(tg.n);
      const kind = oreKind(tg.n);
      this.ores.push(kind);
      this.addLog(`Got ${ORE_SPECS[kind].name}. Heavy! Load ${this.usedSlots()}/${MAX_LOAD}.`);
      this.skillBanner = { text: `${ORE_SPECS[kind].name.toUpperCase()} IN THE BAG`, t: 1.3 };
    }
    this.hudDirty = true;
  }

  // Simpul tambang terdekat yang belum digali di sekitar pemain (untuk tool tip), atau null.
  public nearbyOre(): { n: number; kind: OreKind; dist: number } | null {
    if (this.flow !== 'playing') return null;
    for (let d = -1; d <= 10; d++) {
      const n = oreIndexAt(this.idx + d);
      if (n >= 0 && !this.oresMined.has(n)) return { n, kind: oreKind(n), dist: d };
    }
    return null;
  }

  public buyHammer(): void {
    if (this.flow !== 'station') return;
    if (this.hammerLv >= HAMMER_MAX) {
      this.addLog('The hammer is already at the highest level.');
      return;
    }
    const next = HAMMER_LEVELS[this.hammerLv + 1];
    if (this.pts < next.price) {
      this.addLog(`Not enough coins for ${next.name} (● ${next.price}).`);
      return;
    }
    this.pts -= next.price;
    this.hammerLv++;
    this.save();
    this.audio.playWoodTap(0.9);
    this.audio.playThud();
    this.addLog(`Blacksmith: ${next.name} forged (-● ${next.price}).`);
    this.hudDirty = true;
  }

  // Hasil tambang di tas lepas bila terbakar lava / jatuh: satu bongkah hilang.
  private loseOre(): void {
    const o = this.ores.pop();
    if (o) this.addLog(`${ORE_SPECS[o].name} slipped out of your bag and is lost!`);
  }

  // Jurang yang bisa didorong balok-nya dari posisi sekarang (pemain tepat di bawah balok), atau -1.
  private pushableGap(): number {
    if (
      this.flow !== 'playing' ||
      this.prog < 1 ||
      this.picking ||
      this.putting ||
      this.fallS ||
      this.rescue ||
      this.pushing ||
      this.knockLeft > 0
    ) {
      return -1;
    }
    const n = gapNear(this.idx);
    if (n < 0) return -1;
    const r = gapRange(n);
    const l = this.logOf(n);
    if (!r || !l || l.s >= r[0] || l.t < 1) return -1;
    return this.idx >= l.s - 1 && this.idx <= r[0] - 1 ? n : -1;
  }

  private doPush(): void {
    const n = this.pushableGap();
    if (n < 0) return;
    const l = this.logOf(n);
    if (!l) return;
    l.from = l.s;
    l.s += 1;
    l.t = 0;
    this.pushing = { n, t: 0 };
    this.holdDir = 0;
    this.queuedDir = 0;
    this.audio.playScrape();
    this.addTrauma(0.1);
    this.hudDirty = true;
  }

  private updateBridges(dt: number): void {
    if (this.pushing) {
      const p = this.pushing;
      p.t += dt;
      const l = this.bridges.get(p.n);
      if (l) l.t = Math.min(1, p.t / SLIDE_PUSH_SEC);
      if (p.t >= SLIDE_PUSH_SEC) {
        this.pushing = null;
        const r = gapRange(p.n);
        if (l && r && l.s >= r[0]) {
          this.audio.playThud();
          this.addTrauma(0.25);
          this.skillBanner = { text: 'LOG FITS! BRIDGE FORMED', t: 1.8 };
          this.addLog('The root log bridges the chasm!');
        }
        this.hudDirty = true;
      }
    }
    // Pemain sudah melewati jurang (tali/portal/penyelamatan): jembatan otomatis terbentuk.
    for (const d of [0, -2, -4]) {
      const n = gapNear(this.idx + d);
      if (n < 0) continue;
      const r = gapRange(n);
      const l = this.logOf(n);
      if (r && l && l.s < r[0] && this.idx >= r[0] + r[1]) {
        l.s = r[0];
        l.from = r[0];
        l.t = 1;
      }
    }
    // Peti langka di balik jurang (opsional).
    if (this.flow === 'playing') {
      for (const d of [0, 6]) {
        const n = gapNear(this.idx + d);
        if (n < 0 || this.gapRewarded.has(n)) continue;
        this.gapRewarded.add(n);
        const r = gapRange(n);
        if (r && layoutHash(n, 47, 5) < GAP_REWARD_CHANCE) {
          const ra = gameRand() < 0.6 ? 3 : 4;
          this.crates.addCrate(r[0] + r[1], null, 4, 2, 1, ra, pickItemName(ra, gameRand()), null);
        }
      }
    }
  }

  private resetTide(): void {
    this.tidePhase = 'none';
    this.tideT = 0;
    this.tideGain = 0;
    this.tideEbbTotal = 0;
    this.tideWarnedReturn = false;
    this.tideSecLeft = 0;
    this.tideNextIn =
      SURGE_INTERVAL_MIN + gameRand() * (SURGE_INTERVAL_MAX - SURGE_INTERVAL_MIN);
  }

  // Memajukan state amukan/pasang-surut. Mengembalikan kecepatan lava (tangga/dtk) untuk frame ini.
  private tideSpeed(dt: number, normalSpeed: number, gap: number): number {
    if (this.flow !== 'playing' && this.tidePhase === 'none') return normalSpeed;
    const log = (t: string, banner = true) => {
      this.addLog(t);
      if (banner) this.skillBanner = { text: t, t: 2.2 };
      this.hudDirty = true;
    };
    switch (this.tidePhase) {
      case 'none': {
        if (this.idx < SURGE_MIN_IDX || this.knockLeft > 0 || this.flow !== 'playing') return normalSpeed;
        this.tideNextIn -= dt;
        if (this.tideNextIn > 0) return normalSpeed;
        if (gap < SURGE_MIN_GAP_TO_START) {
          this.tideNextIn = SURGE_RETRY_SEC;
          return normalSpeed;
        }
        this.tidePhase = 'warn';
        this.tideT = 0;
        this.audio.playLavaRumble(1);
        this.addTrauma(0.3);
        log('LAVA SURGES!');
        return normalSpeed;
      }
      case 'warn': {
        this.tideT += dt;
        this.tideSecLeft = Math.max(0, SURGE_WARN_SEC - this.tideT);
        if (this.tideT >= SURGE_WARN_SEC) {
          this.tidePhase = 'surge';
          this.tideT = 0;
          this.tideGain = 0;
          this.hudDirty = true;
        }
        return normalSpeed;
      }
      case 'surge': {
        this.tideT += dt;
        this.tideSecLeft = Math.max(0, SURGE_MAX_SEC - this.tideT);
        const sp = normalSpeed * SURGE_SPEED_MULT;
        this.tideGain += (sp - normalSpeed) * dt;
        if (this.tideT >= SURGE_MAX_SEC || gap <= SURGE_STOP_GAP) {
          this.tidePhase = 'ebb';
          this.tideT = 0;
          this.tideEbbDur =
            SURGE_EBB_SEC_MIN + gameRand() * (SURGE_EBB_SEC_MAX - SURGE_EBB_SEC_MIN);
          this.tideEbbTotal = this.tideGain * SURGE_EBB_RETURN;
          this.tideWarnedReturn = false;
          this.spawnTideLeftovers();
          log(`LAVA EBBS — ${Math.round(this.tideEbbDur)} SEC`);
        }
        return sp;
      }
      case 'ebb': {
        this.tideT += dt;
        this.tideSecLeft = Math.max(0, this.tideEbbDur - this.tideT);
        if (!this.tideWarnedReturn && this.tideSecLeft <= TIDE_WARN_SEC) {
          this.tideWarnedReturn = true;
          this.audio.playLavaRumble(1);
          log('LAVA IS BACK!');
        }
        if (this.tideT >= this.tideEbbDur) {
          this.resetTide();
          this.hudDirty = true;
          return normalSpeed;
        }
        // Surut: lava turun bersih (tidak naik) sampai porsi hasil amuk dikembalikan.
        return -this.tideEbbTotal / this.tideEbbDur;
      }
    }
    return normalSpeed;
  }

  // Saat surut: peti sisa bernilai rendah muncul di tangga yang tadinya tertutup lava; kadang Magma Stone.
  private spawnTideLeftovers(): void {
    const n =
      TIDE_LEFTOVER_MIN + Math.floor(gameRand() * (TIDE_LEFTOVER_MAX - TIDE_LEFTOVER_MIN + 1));
    const top = Math.floor(this.lavaStep) - 1;
    const bottom = Math.max(1, Math.floor(this.lavaStep - Math.max(2, this.tideEbbTotal)));
    for (let i = 0; i < n; i++) {
      const k = Math.max(bottom, top - Math.floor(gameRand() * Math.max(1, top - bottom + 1)));
      const magma = i === 0 && gameRand() < 0.6;
      const ra = magma ? 3 : rollRarity(gameRand() * 0.5);
      const name = magma ? MAGMA_STONE : pickItemName(ra, gameRand());
      this.crates.dropNear(k, { t: 0, q: 0.5, r: ra, n: name, sp: null }, 0);
    }
    this.addLog('Leftover crates appear on the steps below.');
  }

  private updateLava(dt: number): void {
    if (!this.lavaActive) {
      this.lavaWaitTimer -= dt;
      if (this.idx >= 1 || this.lavaWaitTimer <= 0) {
        this.lavaActive = true;
        this.addLog('Watch out! Lava starts rising from the base of the tower!');
        this.hudDirty = true;
      } else {
        return;
      }
    }

    if (this.lavaHitCooldown > 0) {
      this.lavaHitCooldown = Math.max(0, this.lavaHitCooldown - dt);
    }

    if (this.rescue) {
      if (this.tidePhase !== 'none') this.resetTide();
      return;
    }

    const tier = getAltitudeTier(this.idx);
    const base = Math.min(
      lavaSpeedCap(this.idx),
      LAVA_BASE_SPEED + tier * LAVA_SPEED_PER_TIER + this.idx / LAVA_ALT_SCALE_DIV,
    );
    const balSlow = Math.max(0.75, 1 - BAL_LAVA_SLOW_PER_LEVEL * this.upgrades.bal);
    const gap = this.idx - this.lavaStep;
    const rubberBonus =
      gap > LAVA_RUBBER_DIST
        ? Math.min(LAVA_RUBBER_MAX_BONUS, (gap - LAVA_RUBBER_DIST) * 0.025)
        : 0;
    const stationMult = this.flow === 'station' ? LAVA_STATION_SPEED_MULT : 1;
    const normalSpeed = (base * balSlow + rubberBonus) * stationMult;
    const speed = this.tideSpeed(dt, normalSpeed, gap);
    if (this.lavaPushTo !== null) {
      // Lava surut halus setelah mengenai pemain (bukan melompat).
      this.lavaStep = Math.max(this.lavaPushTo, this.lavaStep - LAVA_PUSHBACK_SPEED * dt);
      if (this.lavaStep <= this.lavaPushTo) this.lavaPushTo = null;
    } else {
      this.lavaStep += speed * dt;
    }

    const currGap = this.getLavaGapSteps();
    const close = currGap <= LAVA_CLOSE_STEPS;
    const crit = currGap <= LAVA_CRIT_STEPS;

    if (crit && this.flow === 'playing') {
      this.lavaRumbleTimer -= dt;
      if (this.lavaRumbleTimer <= 0) {
        this.lavaRumbleTimer = 1.6 + gameRand() * 1.1;
        this.audio.playLavaRumble(clamp(1 - currGap / (LAVA_CRIT_STEPS * 1.5), 0.35, 1));
      }
    } else {
      this.lavaRumbleTimer = Math.min(this.lavaRumbleTimer, 0.4);
    }

    const gapBucket = Math.round(currGap * 2);
    if (
      gapBucket !== this.prevLavaGapBucket ||
      close !== this.prevLavaClose ||
      crit !== this.prevLavaCrit
    ) {
      this.prevLavaGapBucket = gapBucket;
      this.prevLavaClose = close;
      this.prevLavaCrit = crit;
      this.hudDirty = true;
    }

    if (this.lavaHitCooldown <= 0 && currGap <= 0.15) {
      this.onLavaCatch();
    }
  }


  // Terlempar NAIK n anak tangga dengan langkah cepat (animasi, bukan teleport). Lava surut halus
  // ke jarak aman di bawah posisi akhir lewat lavaPushTo.
  private startKnockback(n: number): void {
    this.from = this.idx;
    this.prog = 1;
    this.queuedDir = 0;
    this.holdDir = 0;
    this.knockLeft = this.clampKnockByRock(Math.max(0, n));
    this.hopT = 0;
    this.lavaPushTo = Math.min(this.lavaStep, this.idx + this.knockLeft - LAVA_POST_HIT_GAP);
  }

  private updateKnockback(dt: number): void {
    if (this.hopT >= 0) {
      this.hopT += dt;
      if (this.hopT >= LAVA_HOP_DUR) this.hopT = -1;
    }
    if (this.fallS || this.rescue || this.flow !== 'playing') {
      this.knockLeft = 0;
      this.hopT = -1;
      return;
    }
    if (this.knockLeft > 0 && this.prog >= 1) {
      this.knockLeft--;
      this.beginStep(1, LAVA_KNOCKBACK_STEP_DUR);
    }
  }

  // Tinggi loncat kecil (unit dunia): beberapa loncatan yang makin rendah.
  public hopHeight(): number {
    if (this.hopT < 0) return 0;
    const u = this.hopT / LAVA_HOP_DUR;
    const f = (u * LAVA_HOP_COUNT) % 1;
    return LAVA_HOP_HEIGHT * (1 - 0.6 * u) * 4 * f * (1 - f);
  }

  // Fase loncatan saat ini 0..1 untuk pose kaki; null bila menapak.
  public hopProgress(): number | null {
    if (this.hopT < 0) return null;
    return ((this.hopT / LAVA_HOP_DUR) * LAVA_HOP_COUNT) % 1;
  }

  private onLavaCatch(): void {
    if (this.picking) {
      this.picking.cr.mesh.visible = true;
      this.picking = null;
    }
    this.putting = null;
    this.fallS = null;
    if (this.flow === 'station') {
      this.flow = 'playing';
      this.recap = null;
    }

    if ((this.items.rope ?? 0) > 0) {
      const left = this.items.rope - 1;
      const next = { ...this.items };
      if (left > 0) next.rope = left;
      else delete next.rope;
      this.items = next;
      this.clearInputs();
      this.startKnockback(LAVA_ROPE_JUMP_STEPS);
      this.lavaHitCooldown = 2.4;
      this.skillBanner = { text: 'ROPE PULLS YOU FROM THE LAVA!', t: 1.8 };
      this.addTrauma(0.35);
      this.flashKey++;
      this.audio.playThud();
      this.addLog('The safety rope pulls you up away from the lava! (used up)');
      this.save();
      this.hudDirty = true;
      return;
    }

    this.legFalls++;
    this.runFalls++;
    if (this.runFalls >= RUN_FALL_LIMIT) {
      this.audio.playLavaBurn();
      this.triggerGameOver('lava');
      return;
    }

    this.clearInputs();
    this.loseOre();
    const dropCount = Math.min(2, this.cargo.length);
    if (dropCount > 0) {
      const rawLost = this.cargo.splice(this.cargo.length - dropCount, dropCount);
      let shattered = 0;
      let dropped = 0;
      for (let j = 0; j < rawLost.length; j++) {
        const o = rawLost[j];
        if (o.sp === 'fragile') {
          shattered++;
          this.audio.playShatter();
        } else {
          dropped++;
          this.crates.dropNear(this.idx + 1 + j, {
            t: o.t,
            q: Math.max(0.3, +(o.q * 0.7).toFixed(2)),
            r: o.r,
            n: o.n,
            sp: o.sp,
          }, 0.8);
        }
      }
      if (shattered > 0) this.addLog(`${shattered} FRAGILE crate(s) shattered from the heat!`);
      if (dropped > 0) this.addLog(`${dropped} crate(s) were thrown upward.`);
    }

    this.resetTide();
    if (this.ally?.state === 'follow') this.loseAlly('The firefly was scorched by the lava...');
    this.startKnockback(LAVA_KNOCKBACK_STEPS);
    this.lavaHitCooldown = 2.2;
    this.hit = 1;
    this.dizzy = 0.65;
    this.bal.b = 0;
    this.bal.v = 0;
    this.bal.fail = 0;
    this.addTrauma(0.65);
    this.addHitStop(HITSTOP_LAVA_MS);
    this.flashKey++;
    this.audio.playLavaBurn();
    this.skillBanner = { text: 'BURNED BY LAVA! CLIMB!', t: 2.0 };
    this.addLog('Burned by lava! You’re flung upward and hop around in pain!');
    this.hudDirty = true;
  }

  private updateBalance(dt: number): void {
    if (this.fallS) return;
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
      const interval = (3.0 + gameRand() * 2.0) * (moving ? 1 : 1.6) * (oilEmpty ? 0.75 : 1);
      this.bal.nt = interval;
      this.bal.v +=
        (gameRand() < 0.5 ? -1 : 1) *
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
      if (this.bal.fail <= 0.2 && this.bal.fail + dt > 0.2) vibrate(HAPTIC.wobble);
      this.bal.fail += dt;
    } else {
      this.bal.fail = Math.max(0, this.bal.fail - dt * 3);
    }

    if (this.bal.fail > 0.6) {
      this.triggerFall();
    }
  }

  // Tali pengaman: menahan satu jatuh. Pemain kembali ke posisi aman tanpa menambah hitungan jatuh.
  private tryRopeSave(): boolean {
    if ((this.items.rope ?? 0) <= 0) return false;
    const left = this.items.rope - 1;
    const next = { ...this.items };
    if (left > 0) next.rope = left;
    else delete next.rope;
    this.items = next;
    this.clearInputs();
    this.stableT = 2.0;
    this.bal.b = 0;
    this.bal.v = 0;
    this.bal.fail = 0;
    this.skillBanner = { text: 'ROPE CATCHES YOU!', t: 1.6 };
    this.addTrauma(0.2);
    this.audio.playThud();
    this.addLog('The safety rope catches you from falling! (used up)');
    this.save();
    this.hudDirty = true;
    return true;
  }

  private triggerFall(): void {
    if (this.tryRopeSave()) return;
    this.legFalls++;
    this.runFalls++;
    vibrate(HAPTIC.fall);
    this.loadedWalk = 0;
    const weightScale = 1 + Math.min(0.6, this.totalWeight() * 0.04);
    this.addTrauma(0.35 * weightScale);
    const fd = Math.sign(this.bal.b * this.facing) || 1;
    // Jumlah anak tangga yang dituruni saat jatuh: 1 + floor(4k), maks 5.
    const slideCount = clamp(1 + Math.floor(4 * this.balK()), 1, 5);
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
      planned > 0
        ? `Off balance! ${fd > 0 ? 'Tumbled forward' : 'Fell backward'}...`
        : 'Off balance! Fell on the spot!',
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
        this.loseOre();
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
        if (f.shattered > 0) this.addLog(`${f.shattered} FRAGILE crate(s) shattered!`);
        if (f.dropped > 0) this.addLog(`Load came loose: ${f.dropped} crate(s) scattered (quality dropped).`);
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
              `Slid down ${f.slid} step(s) (-${(f.slid * STEP_DIST).toFixed(1)} m).`,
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
    if (this.flow !== 'playing' && this.flow !== 'station') return;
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
    if (this.spikeTimer > 0) {
      const prevSec = Math.ceil(this.spikeTimer);
      this.spikeTimer = Math.max(0, this.spikeTimer - dt);
      if (Math.ceil(this.spikeTimer) !== prevSec) {
        this.hudDirty = true;
      }
    }

    // Idle (capek) dan masuk/keluar tebing samping.
    if (this.flow === 'playing' && this.prog >= 1 && !this.picking && !this.putting && !this.fallS) {
      this.idleT += dt;
    } else {
      this.idleT = 0;
    }
    const nowCliff = isCliffStep(this.idx);
    if (nowCliff !== this.inCliff) {
      this.inCliff = nowCliff;
      if (nowCliff && this.flow === 'playing') {
        this.skillBanner = { text: 'STEP MISSING — CLIMB!', t: 2.2 };
        this.addLog('The step is gone. Climb over the root bumps, slowly!');
        this.hudDirty = true;
      }
    }
    this.checkCliffReward();
    this.updateBridges(dt);
    this.updateAlly(dt);

    // Lava terus naik meskipun pemain sedang berhenti di POS (hanya berhenti saat pulang ke Home).
    this.updateLava(dt);
    if (this.flow !== 'playing') return;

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
        this.addLog(`POST: ${count} crate(s) went into the stash (sale value ● ${rc.totalPoints}).`);
        this.openStation(rc);
      }
      if (this.putting && this.putting.t >= this.putting.dur) {
        this.putting = null;
      }
    }

    if (this.prog >= 1 && !this.picking && !this.putting && !this.fallS && this.knockLeft === 0) {
      const nextDir = this.queuedDir !== 0 ? this.queuedDir : this.holdDir;
      if (nextDir !== 0) {
        if (this.queuedDir !== 0) this.queuedDir = 0;
        const cont = wasStepping && nextDir === this.moveDir;
        this.step(nextDir, false, cont);
        if (
          cont &&
          stepOverTime > 0 &&
          this.prog === 0 &&
          !this.fallS &&
          this.flow === 'playing'
        ) {
          this.prog = Math.min(1, stepOverTime / this.stepDur);
        }
      }
    }

    if (this.swingCd > 0) this.swingCd = Math.max(0, this.swingCd - dt);
    if (this.lastHit.t < 99) this.lastHit.t += dt;
    this.updateKnockback(dt);
    this.updateOil(dt);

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

    const currGap = this.getLavaGapSteps();
    const sig = `${currGap <= LAVA_CRIT_STEPS ? 2 : currGap <= LAVA_CLOSE_STEPS ? 1 : 0}|${this.oil <= 0 ? 1 : 0}|${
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
      this.crateSpawnTimer = (tier >= 2 ? 8.5 : 11) + gameRand() * 7;
      let ahead = 0;
      for (const c of this.crates.crates.values()) {
        if (c.k > this.idx) ahead++;
      }
      const maxAhead = tier >= 2 ? 4 : 3;
      if (ahead < maxAhead) {
        const k = this.idx + 3 + Math.floor(gameRand() * 6);
        const ra = rollRarity(gameRand());
        const sp = rollCrateSpecial(k, gameRand());
        this.crates.addCrate(k, null, 5, randTier(), 1, ra, pickItemName(ra, gameRand()), sp);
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
      ((this.activeContract.id === 'intact4' || this.activeContract.id === 'big1') && this.legFalls > 0) ||
      (this.activeContract.id === 'fastOil' && this.oilDepletedThisLeg);
    if (failed) return 'failed';
    const ready =
      (this.activeContract.id === 'intact4' &&
        this.cargo.filter((o) => o.q >= 0.95).length >= 4) ||
      (this.activeContract.id === 'rare2' &&
        this.cargo.filter((o) => (o.r || 1) >= 3).length >= 2) ||
      (this.activeContract.id === 'big1' && this.cargo.some((o) => o.t === 2)) ||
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
    const canTake = Boolean(adj && this.usedSlots() < MAX_LOAD);
    const canTakeOil = Boolean(adjOilItem);
    const pushable = this.pushableGap() >= 0 && !adj;
    const hTarget = this.hammerTarget();
    const freeable = this.allyReachable() && !adj;
    const canAct = Boolean(
      hTarget ||
      pushable ||
      freeable ||
      (this.flow === 'playing' &&
        stn &&
        (this.load > 0 || this.ores.length > 0 || (!adj && !adjOilItem)) &&
        this.prog >= 1 &&
        !this.putting &&
        !this.fallS &&
        !this.picking),
    );
    const actLabel = hTarget
      ? hTarget.kind === 'rock'
        ? 'SMASH ROCK (E / CLICK)'
        : 'MINE (E / CLICK)'
      : freeable
      ? 'FREE (E)'
      : pushable
      ? 'PUSH (E)'
      : stn
      ? this.load > 0
        ? 'DROP OFF & RECAP (E)'
        : 'POST / CONTRACTS (U)'
      : 'POST (U)';

    let mine: HudSnapshot['mine'] = null;
    if (hTarget) {
      if (hTarget.kind === 'rock') {
        const tier = rockTier(hTarget.n);
        const full = ROCK_MATERIALS[tier].hp;
        const left = this.rockHp.get(hTarget.n) ?? full;
        mine = {
          kind: 'rock',
          name: `${ROCK_MATERIALS[tier].name} Rock`,
          frac: Math.max(0, left / full),
          clicks: Math.max(1, Math.ceil(left / hammerDmg(this.hammerLv))),
          tier,
        };
      } else {
        const kind = oreKind(hTarget.n);
        const full = ORE_SPECS[kind].hp;
        const left = this.oreHp.get(hTarget.n) ?? full;
        mine = {
          kind: 'ore',
          name: ORE_SPECS[kind].name,
          frac: Math.max(0, left / full),
          clicks: Math.max(1, Math.ceil(left / hammerDmg(this.hammerLv))),
          tier: kind === 'gold' ? 1 : 0,
        };
      }
    }

    const lavaGapSteps = Math.max(0, +this.getLavaGapSteps().toFixed(1));
    const lavaDistMeters = +(lavaGapSteps * STEP_H).toFixed(1);
    const lavaClose = this.lavaActive && lavaGapSteps <= LAVA_CLOSE_STEPS;
    const lavaCritical = this.lavaActive && lavaGapSteps <= LAVA_CRIT_STEPS;
    const lavaPaused = this.flow === 'home';

    let hazardBannerText: string | null = null;
    let hazardBannerCrit = false;
    if (this.flow === 'playing') {
      if (this.rescue) {
        const txt: Record<string, string> = {
          reach: 'A GIANT HAND REACHES FOR YOU...',
          lift: 'YOU ARE LIFTED UP...',
          carry: '',
          place: `SET DOWN AT CHECKPOINT${this.checkpointIdx > 0 ? ` POST ${this.checkpointIdx}` : ' START'}`,
          release: 'DIZZY... WAIT A MOMENT',
        };
        hazardBannerText = txt[this.rescue.stage] || null;
      } else if (this.skillBanner) {
        hazardBannerText = this.skillBanner.text;
        hazardBannerCrit = true;
      } else if (lavaCritical) {
        hazardBannerText = `LAVA IS CLOSING IN! ${Math.ceil(lavaGapSteps)} STEPS AWAY!`;
        hazardBannerCrit = true;
      } else if (lavaClose) {
        hazardBannerText = `WATCH OUT, LAVA FROM BELOW (${Math.ceil(lavaGapSteps)} STEPS)`;
      } else if (this.oil <= 0) {
        hazardBannerText = balanceActive
          ? `OUT OF OIL! TOTAL DARKNESS & THE LOAD SWAYS WORSE!${this.oilHintText()}`
          : `OUT OF OIL! TOTAL DARKNESS, FIND AN OIL BOTTLE!${this.oilHintText()}`;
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
      zoneKey: this.zoneKey,
      mode: this.mode,
      dailySeed: dailySeed(),
      dailyBest: this.dailyRec.seed === dailySeed() ? this.dailyRec.best : 0,
      runHistory: this.runHistory,
      best: this.best,
      delivered: this.delivered,
      pts: this.pts,
      inventory: this.inventoryView(),
      items: { ...this.items },
      mats: { ...this.mats },
      crafted: [...this.crafted],
      spikeCharges: Math.ceil(this.spikeTimer),
      upgrades: { ...this.upgrades },
      audio: { ...this.audioSettings },
      catalog: this.catalog,
      achievements: this.achievements,
      stats: this.stats,
      load: this.usedSlots(),
      maxLoad: MAX_LOAD,
      oreCount: this.ores.length,
      hammerLv: this.hammerLv,
      mine,
      weightKg: Math.round(this.totalWeight() * 3),
      balanceActive,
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
      lavaActive: this.lavaActive,
      lavaGapSteps,
      lavaDistMeters,
      lavaClose,
      lavaCritical,
      lavaPaused,
      gameOverReason: this.gameOverReason,
      runFalls: this.runFalls,
      fallLimit: RUN_FALL_LIMIT,
      hazardBannerText,
      tidePhase: this.tidePhase,
      allyActive: this.ally?.state === 'follow',
      tideSec: Math.ceil(this.tideSecLeft),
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
      offeredContracts: this.offeredContracts,
      gameOverStats: this.gameOverStats,
      pickupEvent: null,
      pointsEvent: null,
      achievementEvents: [],
    };
  }

  private stopDevScenes(): void {
    this.rescue = null;
    this.fallS = null;
    this.picking = null;
    this.putting = null;
    this.stableT = 0;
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
        this.lavaStep = Math.max(LAVA_START_STEP, target - 20);
        this.lavaActive = target > 0;
        this.lavaHitCooldown = 0;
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
        this.triggerGameOver('lava');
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
        this.triggerFall();
        break;
      }
      case 'lavaClose': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        this.lavaActive = true;
        this.lavaStep = this.idx - 6.5;
        this.lavaHitCooldown = 0;
        this.addLog('DEV: Lava moved closer!');
        break;
      }
      case 'lavaSurge': {
        this.ensurePlayingForDev();
        this.lavaActive = true;
        this.resetTide();
        this.tideNextIn = 0;
        this.lavaStep = Math.min(this.lavaStep, this.idx - SURGE_MIN_GAP_TO_START - 2);
        this.addLog('DEV: Lava surge triggered!');
        break;
      }
      case 'allySpawn': {
        this.ensurePlayingForDev();
        this.ally = { state: 'stuck', k: this.idx + 3 };
        this.addLog('DEV: ally stuck ahead.');
        this.hudDirty = true;
        break;
      }
      case 'allyGive': {
        this.ensurePlayingForDev();
        this.ally = { state: 'follow', k: this.idx };
        this.allyOilLowT = 0;
        this.hudDirty = true;
        break;
      }
      case 'allyClear': {
        this.ally = null;
        this.hudDirty = true;
        break;
      }
      case 'gapTp': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        let found = -1;
        for (let m = Math.max(0, Math.floor(n)); m < 30 && found < 0; m++) if (gapRange(m)) found = m;
        const r = found >= 0 ? gapRange(found) : null;
        if (r) {
          const target = r[0] - r[1] - 3;
          this.idx = target;
          this.from = target;
          this.prog = 1;
          this.moveDir = 1;
          this.stepId++;
          this.lavaStep = target - 30;
          this.lavaActive = true;
          this.lavaHitCooldown = 0;
          this.world.ensureChunks(target + 20);
          this.bridges.delete(found);
          this.addLog(`DEV: chasm at step ${r[0]} (length ${r[1]}).`);
        }
        break;
      }
      case 'gapSolve': {
        const nn = gapNear(this.idx);
        const r = nn >= 0 ? gapRange(nn) : null;
        if (r) this.bridges.set(nn, { s: r[0], from: r[0], t: 1 });
        break;
      }
      case 'rockTp': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        let found = -1;
        for (let m = 0; m < 80 && found < 0; m++) if (rockStep(m) !== null && rockTier(m) === Math.floor(n)) found = m;
        if (found < 0) {
          for (let m = 0; m < 80 && found < 0; m++) if (rockStep(m) !== null) found = m;
        }
        const rs = found >= 0 ? rockStep(found) : null;
        if (rs !== null) {
          const target = rs - 1;
          this.idx = target;
          this.from = target;
          this.prog = 1;
          this.moveDir = 1;
          this.stepId++;
          this.lavaStep = Math.max(LAVA_START_STEP, target - 40);
          this.lavaActive = false;
          this.lavaHitCooldown = 0;
          this.rocksDone.delete(found);
          this.rockHp.delete(found);
          this.world.ensureChunks(target + 20);
          this.addLog(`DEV: ${ROCK_MATERIALS[rockTier(found)].name} rock at step ${rs}.`);
        }
        this.hudDirty = true;
        break;
      }
      case 'oreTp': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        const want: OreKind = Math.floor(n) === 1 ? 'gold' : 'crystal';
        let found = -1;
        for (let m = 0; m < 120 && found < 0; m++) if (oreStep(m) !== null && oreKind(m) === want) found = m;
        const os = found >= 0 ? oreStep(found) : null;
        if (os !== null) {
          this.idx = os;
          this.from = os;
          this.prog = 1;
          this.moveDir = 1;
          this.stepId++;
          this.lavaStep = Math.max(LAVA_START_STEP, os - 40);
          this.lavaActive = false;
          this.lavaHitCooldown = 0;
          this.oresMined.delete(found);
          this.oreHp.delete(found);
          this.world.ensureChunks(os + 20);
          this.addLog(`DEV: ${ORE_SPECS[want].name} node at step ${os}.`);
        }
        this.hudDirty = true;
        break;
      }
      case 'hammerSet': {
        this.hammerLv = Math.max(0, Math.min(HAMMER_MAX, Math.floor(n)));
        this.save();
        this.hudDirty = true;
        break;
      }
      case 'cliffTp': {
        this.stopDevScenes();
        this.ensurePlayingForDev();
        const [a] = cliffRange(0);
        const target = Math.max(0, a - 3);
        this.idx = target;
        this.from = target;
        this.prog = 1;
        this.moveDir = 1;
        this.stepId++;
        this.lavaStep = target - 30;
        this.lavaActive = true;
        this.lavaHitCooldown = 0;
        this.world.ensureChunks(target + 20);
        this.addLog(`DEV: cliff starts at step ${a}.`);
        break;
      }
      case 'tired': {
        this.idleT = 99;
        break;
      }
      case 'tideEbb': {
        this.ensurePlayingForDev();
        this.lavaActive = true;
        this.tidePhase = 'surge';
        this.tideT = SURGE_MAX_SEC; // langsung berakhir -> masuk surut di frame berikutnya
        this.tideGain = 8;
        this.addLog('DEV: Ebb triggered!');
        break;
      }
      case 'tideRise': {
        if (this.tidePhase === 'ebb') this.tideT = this.tideEbbDur - TIDE_WARN_SEC + 0.01;
        this.addLog('DEV: Tide back!');
        break;
      }
      case 'lavaReset': {
        this.lavaStep = Math.max(LAVA_START_STEP, this.idx - 22);
        this.lavaHitCooldown = 0;
        this.addLog('DEV: Lava lowered!');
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
          oil: upgradeMax('oil'),
          pick: upgradeMax('pick'),
        };
        this.save();
        break;
      }
      case 'skillReset': {
        this.upgrades = { bal: 0, str: 0, grip: 0, oil: 0, pick: 0 };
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
