import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ACHIEVEMENTS,
  ACH_TIER_LABEL,
  achievementValue,
  ZONE_NAMES,
  rarityStars,
  ALL_CATALOG_ITEMS,
  PICKUP_TOAST_DURATION_MS,
  PICKUP_TOAST_MAX,
  STATION_INTERVAL,
  STEP_DIST,
  CONSUMABLES,
  GAME_VERSION,
  HAMMER_LEVELS,
  HAMMER_MAX,
  ORE_SPECS,
  ROCK_MATERIALS,
  oreClicks,
  rockClicks,
  CONSUMABLE_BY_ID,
  CRATE_TIERS,
  type ConsumableId,
  type PermanentId,
  CRAFT_MATERIALS,
  MAT_MAX,
  PERMANENTS,
  RECIPES,
  ITEM_DESC,
  RARITY_NAMES,
  SPECIAL_INFO,
  UPGRADES,
  clamp,
  cratePrice,
  qualityLabel,
  SKILL_COSTS,
} from './game/constants';
import { ItemIcon, TrashIcon } from './CrateIcon';
import { SettingsPanel } from './Settings';
import { isReducedMotion } from './game/prefs';
import { dailySeed, loadDaily } from './game/rng';
import { GameEngine } from './game/engine';
import { exportSaveJson, importSaveJson, isStoragePersistent, loadSaveData, probeStorage } from './game/storage';
import type {
  HudSnapshot,
  OverlayFrameData,
  PickupFeedbackEvent,
  PointsFeedbackEvent,
  AchievementEvent,
  UpgradeKey,
} from './game/types';


const ITEM_ICON: Record<ConsumableId, string> = {
  oil: 'Oil Bottle',
  rope: 'Safety Rope',
  spikes: 'Spiked Boots',
  portal: 'Home Portal',
};
const PERM_ICON: Record<PermanentId, string> = { lantern: 'Thrifty Lantern', gloves: 'Rubber Gloves' };

// Date seed harian (YYYYMMDD) -> "YYYY-MM-DD".
function dailyLabel(seed: number): string {
  const s = String(seed);
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : '';
}

const TUTORIAL_KEY = 'tangga-akar-tutorial-done';
function tutorialDone(): boolean {
  try {
    return localStorage.getItem(TUTORIAL_KEY) === '1';
  } catch {
    return false;
  }
}
function markTutorialDone(): void {
  try {
    localStorage.setItem(TUTORIAL_KEY, '1');
  } catch {
    // mode privat: tutorial muncul lagi di sesi berikutnya
  }
}
function clearTutorialDone(): void {
  try {
    localStorage.removeItem(TUTORIAL_KEY);
  } catch {
    // diabaikan
  }
}

function createInitialHud(): HudSnapshot {
  probeStorage();
  const saved = loadSaveData();
  return {
    flow: 'title',
    autoPaused: false,
    idx: 0,
    distanceMeters: 0,
    nextPosStep: STATION_INTERVAL,
    stepsToPos: STATION_INTERVAL,
    metersToPos: +(STATION_INTERVAL * STEP_DIST).toFixed(1),
    altitudeTier: 0,
    zoneKey: 0,
    mode: 'normal',
    dailySeed: dailySeed(),
    dailyBest: loadDaily(dailySeed()).best,
    runHistory: saved.runHistory,
    best: saved.best,
    delivered: saved.delivered,
    pts: saved.pts,
    inventory: [],
    items: {},
    mats: {},
    crafted: [],
    spikeCharges: 0,
    upgrades: { ...saved.upgrades },
    audio: { ...saved.audio },
    catalog: { ...saved.catalog },
    achievements: [...saved.achievements],
    stats: { ...saved.stats },
    load: 0,
    maxLoad: 16,
    oreCount: 0,
    hammerLv: saved.hammer ?? 0,
    mine: null,
    weightKg: 0,
    balanceActive: false,
    showLoadTip: false,
    rescueStage: null,
    rescueFade: false,
    checkpointIdx: 0,
    cargoView: [],
    cargoSorted: true,
    balanceAbs: 0,
    balanceDir: null,
    warning: false,
    warningDir: null,
    falling: false,
    fallPhase: 0,
    fallSlid: 0,
    fallDropped: 0,
    dizzy: false,
    oilWarn: false,
    oilEmpty: false,
    lavaActive: false,
    lavaGapSteps: 16,
    lavaDistMeters: 4.8,
    lavaClose: false,
    lavaCritical: false,
    lavaPaused: false,
    tidePhase: 'none',
    tideSec: 0,
    allyActive: false,
    gameOverReason: 'fall',
    hazardBannerText: null,
    hazardBannerCrit: false,
    runFalls: 0,
    fallLimit: 4,
    stationHere: false,
    canTake: false,
    canTakeOil: false,
    canAct: false,
    actLabel: 'PICK UP (E)',
    storyText: null,
    showHint: false,
    flashKey: 0,
    logs: [],
    recap: null,
    activeContract: null,
    contractStatus: null,
    offeredContracts: [],
    gameOverStats: null,
    pickupEvent: null,
    pointsEvent: null,
    achievementEvents: [],
  };
}

interface TipSlotRefs {
  root: HTMLDivElement | null;
  icon: HTMLSpanElement | null;
  name: HTMLSpanElement | null;
  sub: HTMLSpanElement | null;
  dist: HTMLSpanElement | null;
  lastKey: string;
  lastClass: string;
  cachedW: number;
  cachedH: number;
  lastLeft: number;
  lastTop: number;
  visible: boolean;
}

const EMPTY_SLOT = (): TipSlotRefs => ({
  root: null,
  icon: null,
  name: null,
  sub: null,
  dist: null,
  lastKey: '',
  lastClass: '',
  cachedW: 110,
  cachedH: 34,
  lastLeft: -9999,
  lastTop: -9999,
  visible: false,
});

interface RectBox {
  l: number;
  t: number;
  w: number;
  h: number;
}

interface ActivePickupToast extends PickupFeedbackEvent {
  isHigh: boolean;
}

const ACH_TOAST_MS = 3000;
const RECAP_ROW_MS = 120;
const RECAP_TOTAL_MS = 800;
const RECAP_MAX_TICKS = 8;
const HEARTS_START_SHOW_MS = 2300;
const HEARTS_LOSS_SHOW_MS = 2200;
const HEARTS_REFILL_SHOW_MS = 1800;
const HEARTS_FADE_OUT_MS = 1150;

function useCountUp(target: number, active: boolean, skip: boolean, ms = 420): number {
  const [val, setVal] = useState(0);
  useEffect(() => {
    if (skip) {
      setVal(target);
      return;
    }
    if (!active) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      setVal(Math.round(target * (1 - (1 - k) * (1 - k))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, active, skip, ms]);
  return val;
}

function RecapPoints({
  value,
  active,
  skip,
  plus,
  ms,
}: {
  value: number;
  active: boolean;
  skip: boolean;
  plus?: boolean;
  ms?: number;
}) {
  const v = useCountUp(value, active, skip, ms);
  return (
    <span className="rc-pts">
      {plus && value > 0 ? '+' : ''}● {v}
    </span>
  );
}

export default function App() {
  const [hud, setHud] = useState<HudSnapshot>(() => createInitialHud());
  const [flagPop, setFlagPop] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [zoneBanner, setZoneBanner] = useState<string | null>(null);
  const [goReady, setGoReady] = useState(false);
  // P11: onboarding 3 langkah. step -1 = belum mulai, 0..2 = berjalan, 3 = selesai.
  const [tut, setTut] = useState<{ step: number; base: number }>(() => ({
    step: tutorialDone() ? 3 : -1,
    base: 0,
  }));
  const [invOpen, setInvOpen] = useState(false);
  const [invSel, setInvSel] = useState(-1);
  const [invMode, setInvMode] = useState(false);
  const [invMulti, setInvMulti] = useState<number[]>([]);
  const invLongRef = useRef(false);
  const invTimerRef = useRef(0);
  const [stTab, setStTab] = useState<'rekap' | 'kontrak' | 'gudang' | 'shop' | 'pandai'>('gudang');
  const [homeTab, setHomeTab] = useState<'craft' | 'skill' | 'simpan'>('craft');
  const [homeSel, setHomeSel] = useState<string | null>(null);
  const [homeMat, setHomeMat] = useState<string | null>(null);
  const [shopSel, setShopSel] = useState<ConsumableId | null>(null);
  const [invConfirm, setInvConfirm] = useState(false);
  const [stockOpen, setStockOpen] = useState<string | null>(null);
  const [catSel, setCatSel] = useState<string | null>(null);
  const [catalogTab, setCatalogTab] = useState<'catalog' | 'achievements' | 'history' | 'data'>('catalog');
  const [dataMsg, setDataMsg] = useState<string | null>(null);
  const [pickupToasts, setPickupToasts] = useState<ActivePickupToast[]>([]);
  // Antrean toast achievement: hanya satu yang tampil, sisanya menunggu.
  const [achQueue, setAchQueue] = useState<AchievementEvent[]>([]);
  const [pointsToasts, setPointsToasts] = useState<PointsFeedbackEvent[]>([]);
  const [bestPop, setBestPop] = useState(false);
  const [heartsVisible, setHeartsVisible] = useState(false);
  const [heartsFading, setHeartsFading] = useState(false);
  const [heartsCycle, setHeartsCycle] = useState(0);
  const [losingHearts, setLosingHearts] = useState<number[]>([]);
  const [heartsHit, setHeartsHit] = useState(false);
  const [heartsRefill, setHeartsRefill] = useState(false);
  const heartsVisibleRef = useRef(heartsVisible);
  heartsVisibleRef.current = heartsVisible;
  const hasShownStartHeartsRef = useRef(false);
  const prevRunFallsRef = useRef(0);
  const heartHideTimerRef = useRef(0);
  const heartFadeTimerRef = useRef(0);
  const heartTimersRef = useRef<number[]>([]);

  const hudRef = useRef<HudSnapshot>(hud);
  const [recapStep, setRecapStep] = useState(0);
  const [recapSkip, setRecapSkip] = useState(false);
  const [recapDone, setRecapDone] = useState(false);
  const recapRef = hud.recap;
  hudRef.current = hud;
  const catalogOpenRef = useRef(catalogOpen);
  catalogOpenRef.current = catalogOpen;
  const invOpenRef = useRef(invOpen);
  invOpenRef.current = invOpen;

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  // Direct DOM refs for 60fps overlay positioning without React re-renders or layout thrashing
  const gmRef = useRef<HTMLElement | null>(null);
  const oilBarRef = useRef<HTMLElement | null>(null);
  const oilPctRef = useRef<HTMLSpanElement | null>(null);
  const lavaBarRef = useRef<HTMLElement | null>(null);
  const lavaPctRef = useRef<HTMLSpanElement | null>(null);
  const pkRef = useRef<HTMLDivElement | null>(null);
  const mineRingRef = useRef<HTMLDivElement | null>(null);
  const oreTipRef = useRef<HTMLDivElement | null>(null);
  const oreTipTextRef = useRef('');
  const oreTipDockRef = useRef(false);
  const pkTitleRef = useRef<HTMLElement | null>(null);
  const pkWeightRef = useRef<HTMLSpanElement | null>(null);
  const sayRef = useRef<HTMLDivElement | null>(null);
  const coarsePointer = useMemo(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches,
    [],
  );
  const fallsRef = useRef<HTMLDivElement | null>(null);

  const overlayCacheRef = useRef({
    gmLeft: '',
    oilWidth: '',
    oilText: '',
    lavaWidth: '',
    lavaText: '',
    pkVisible: false,
    pkKey: '',
    pkLeft: -9999,
    pkTop: -9999,
    sayVisible: false,
    sayText: '',
    sayLeft: -9999,
    sayTop: -9999,
    fallsLeft: -9999,
    fallsTop: -9999,
  });

  const tipSlotsRef = useRef<TipSlotRefs[]>([
    EMPTY_SLOT(),
    EMPTY_SLOT(),
    EMPTY_SLOT(),
    EMPTY_SLOT(),
  ]);

  const visibleTipBoxesRef = useRef<{
    count: number;
    boxes: { x1: number; y1: number; x2: number; y2: number }[];
  }>({
    count: 0,
    boxes: [
      { x1: 0, y1: 0, x2: 0, y2: 0 },
      { x1: 0, y1: 0, x2: 0, y2: 0 },
      { x1: 0, y1: 0, x2: 0, y2: 0 },
      { x1: 0, y1: 0, x2: 0, y2: 0 },
    ],
  });

  const toastTimersRef = useRef<Set<number>>(new Set());

  // Multi-touch pointer sets and keyboard state
  const pointerSetsRef = useRef<{
    left: Set<number>;
    right: Set<number>;
    up: Set<number>;
    down: Set<number>;
  }>({
    left: new Set(),
    right: new Set(),
    up: new Set(),
    down: new Set(),
  });

  const keyStateRef = useRef({
    left: false,
    right: false,
    up: false,
    down: false,
  });

  const bLRef = useRef<HTMLButtonElement | null>(null);
  const bRRef = useRef<HTMLButtonElement | null>(null);
  const bUpRef = useRef<HTMLButtonElement | null>(null);
  const bDownRef = useRef<HTMLButtonElement | null>(null);

  const syncBalance = useCallback(() => {
    const sets = pointerSetsRef.current;
    const keys = keyStateRef.current;
    const left = keys.left || sets.left.size > 0;
    const right = keys.right || sets.right.size > 0;
    bLRef.current?.classList.toggle('on', left);
    bRRef.current?.classList.toggle('on', right);
    engineRef.current?.setBalanceInput(left, right);
  }, []);

  const syncMoveHold = useCallback(() => {
    const sets = pointerSetsRef.current;
    const keys = keyStateRef.current;
    const up = keys.up || sets.up.size > 0;
    const down = keys.down || sets.down.size > 0;
    bUpRef.current?.classList.toggle('on', up);
    bDownRef.current?.classList.toggle('on', down);
    const dir: -1 | 0 | 1 = up && !down ? 1 : down && !up ? -1 : 0;
    engineRef.current?.setMoveHold(dir);
  }, []);

  const clearAllInputs = useCallback(() => {
    const sets = pointerSetsRef.current;
    sets.left.clear();
    sets.right.clear();
    sets.up.clear();
    sets.down.clear();
    keyStateRef.current.left = false;
    keyStateRef.current.right = false;
    keyStateRef.current.up = false;
    keyStateRef.current.down = false;
    bLRef.current?.classList.remove('on');
    bRRef.current?.classList.remove('on');
    bUpRef.current?.classList.remove('on');
    bDownRef.current?.classList.remove('on');
    engineRef.current?.clearInputs();
  }, []);

  const handleOverlayFrame = useCallback((overlay: OverlayFrameData) => {
    const currentHud = hudRef.current;

    const isPlaying = currentHud.flow === 'playing';
    const cache = overlayCacheRef.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isCompact = vw <= 640;

    const gmStr = `${overlay.gaugePct.toFixed(1)}%`;
    if (gmRef.current && cache.gmLeft !== gmStr) {
      cache.gmLeft = gmStr;
      gmRef.current.style.left = gmStr;
    }

    const oilWidthStr = `${overlay.oilPct.toFixed(1)}%`;
    if (oilBarRef.current && cache.oilWidth !== oilWidthStr) {
      cache.oilWidth = oilWidthStr;
      oilBarRef.current.style.width = oilWidthStr;
    }

    const oilTextStr = `${Math.ceil(overlay.oilPct)}%`;
    if (oilPctRef.current && cache.oilText !== oilTextStr) {
      cache.oilText = oilTextStr;
      oilPctRef.current.textContent = oilTextStr;
    }

    const lavaFillPct = overlay.lavaActive
      ? clamp((1 - overlay.lavaGapSteps / 24) * 100, 4, 100)
      : 0;
    const lavaWidthStr = `${lavaFillPct.toFixed(1)}%`;
    if (lavaBarRef.current && cache.lavaWidth !== lavaWidthStr) {
      cache.lavaWidth = lavaWidthStr;
      lavaBarRef.current.style.width = lavaWidthStr;
    }

    const lavaTextStr = overlay.lavaActive
      ? `${Math.max(0, Math.ceil(overlay.lavaGapSteps))}t`
      : 'READY';
    if (lavaPctRef.current && cache.lavaText !== lavaTextStr) {
      cache.lavaText = lavaTextStr;
      lavaPctRef.current.textContent = lavaTextStr;
    }

    // Ruang yang dicadangkan untuk peringatan kritis, supaya label peti tidak menutupinya.
    const reservedAlerts: RectBox[] = [];

    const pkEl = pkRef.current;
    if (pkEl) {
      if (isPlaying && currentHud.load > 0 && currentHud.showLoadTip) {
        if (!cache.pkVisible) {
          cache.pkVisible = true;
          pkEl.classList.remove('hide');
        }
        const pkKey = `${currentHud.load}/${currentHud.maxLoad}|${currentHud.weightKg}`;
        if (cache.pkKey !== pkKey) {
          cache.pkKey = pkKey;
          if (pkTitleRef.current) {
            pkTitleRef.current.textContent = `LOAD · ${currentHud.load}/${currentHud.maxLoad}`;
          }
          if (pkWeightRef.current) {
            pkWeightRef.current.textContent = `${currentHud.weightKg} kg`;
          }
        }
        const pkL = clamp(overlay.heroX - 22 * overlay.facing, 56, Math.max(56, vw - 56));
        const pkT = clamp(overlay.heroY - 26, 48, Math.max(48, vh - 150));
        if (Math.abs(cache.pkLeft - pkL) >= 0.5) {
          cache.pkLeft = pkL;
          pkEl.style.left = `${pkL.toFixed(1)}px`;
        }
        if (Math.abs(cache.pkTop - pkT) >= 0.5) {
          cache.pkTop = pkT;
          pkEl.style.top = `${pkT.toFixed(1)}px`;
        }
      } else if (cache.pkVisible) {
        cache.pkVisible = false;
        pkEl.classList.add('hide');
      }
    }

    const sayEl = sayRef.current;
    let sayShown = false;
    if (sayEl) {
      let sayText = '';
      if (isPlaying) {
        if (currentHud.falling) {
          if (currentHud.fallPhase === 0) sayText = 'Lost balance!';
          else if (currentHud.fallPhase === 1) {
            sayText =
              currentHud.fallSlid > 0
                ? `Sliding! (-${currentHud.fallSlid} steps)`
                : 'Fell on the stairs!';
          } else if (currentHud.fallPhase === 2) {
            sayText =
              currentHud.fallDropped > 0
                ? `Ouch! ${currentHud.fallDropped} crate(s) dropped`
                : 'Lucky, the crates are safe';
          } else {
            sayText = 'Getting up slowly...';
          }
        } else if (currentHud.lavaCritical && !currentHud.rescueStage) {
          sayText = 'So hot! Climb!';
        } else if (currentHud.oilEmpty && currentHud.load > 0) {
          sayText = 'Dark! The load feels wilder...';
        } else if (currentHud.dizzy) {
          sayText = 'Dizzy...';
        } else if (currentHud.load > 0 && currentHud.warning && currentHud.balanceDir) {
          const dirTxt = currentHud.balanceDir === 'right' ? 'kanan' : 'kiri';
          const btnTxt = currentHud.balanceDir === 'right' ? '◀' : '▶';
          sayText =
            currentHud.balanceAbs > 0.62
              ? `About to fall! Press ${btnTxt}!`
              : `Load swaying ${dirTxt}!`;
        }
      }

      if (sayText) {
        sayShown = true;
        if (cache.sayText !== sayText) {
          cache.sayText = sayText;
          sayEl.textContent = sayText;
        }
        if (!cache.sayVisible) {
          cache.sayVisible = true;
          sayEl.classList.remove('hide');
        }
        const sl = clamp(overlay.heroX + 8 * overlay.facing, 75, Math.max(75, vw - 75));
        const st = clamp(overlay.heroY - 44, 58, Math.max(58, vh - 130));
        if (Math.abs(cache.sayLeft - sl) >= 0.5) {
          cache.sayLeft = sl;
          sayEl.style.left = `${sl.toFixed(1)}px`;
        }
        if (Math.abs(cache.sayTop - st) >= 0.5) {
          cache.sayTop = st;
          sayEl.style.top = `${st.toFixed(1)}px`;
        }
      } else if (cache.sayVisible) {
        cache.sayVisible = false;
        sayEl.classList.add('hide');
      }
    }

    const fallsEl = fallsRef.current;
    if (fallsEl && (isPlaying || heartsVisibleRef.current)) {
      const fl = clamp(overlay.heroX, 64, Math.max(64, vw - 64));
      const ft = clamp(
        overlay.heroY - (sayShown ? 88 : 42),
        isCompact ? 76 : 84,
        Math.max(84, vh - 135),
      );
      if (Math.abs(cache.fallsLeft - fl) >= 0.5) {
        cache.fallsLeft = fl;
        fallsEl.style.left = `${fl.toFixed(1)}px`;
      }
      if (Math.abs(cache.fallsTop - ft) >= 0.5) {
        cache.fallsTop = ft;
        fallsEl.style.top = `${ft.toFixed(1)}px`;
      }
    }

    // Hit ring first: clamped below the top HUD and inside the screen.
    const ring = mineRingRef.current;
    const ringOn = isPlaying && overlay.mineOn;
    const ringMinY = isCompact ? 118 : 128;
    // Pushed down under the HUD? Slide it sideways too, so it never lands on the hero's head.
    const ringPush = overlay.mineY < ringMinY ? Math.min(64, ringMinY - overlay.mineY) : 0;
    const ringX = clamp(
      overlay.mineX + (overlay.mineX + ringPush > vw - 40 ? -ringPush - 96 : ringPush),
      40,
      Math.max(40, vw - 40),
    );
    let ringY = clamp(overlay.mineY, ringMinY, Math.max(ringMinY, vh - 150));
    // Still on top of the hero's body (big hero on phones)? Step it beside the hero, toward the roomier side.
    let ringXSafe = ringX;
    const heroGap = isCompact ? 96 : 84;
    if (Math.abs(ringXSafe - overlay.heroX) < heroGap) {
      const side = overlay.heroX < vw * 0.5 ? 1 : -1;
      ringXSafe = clamp(overlay.heroX + side * heroGap, 40, Math.max(40, vw - 40));
      if (Math.abs(ringXSafe - overlay.heroX) < heroGap - 8) {
        ringXSafe = clamp(overlay.heroX - side * heroGap, 40, Math.max(40, vw - 40));
      }
      ringY = Math.max(ringY, ringMinY);
    }
    if (ring) {
      if (ringOn) {
        ring.style.left = `${ringXSafe.toFixed(1)}px`;
        ring.style.top = `${ringY.toFixed(1)}px`;
      }
      if (ring.classList.contains('hide') === ringOn) ring.classList.toggle('hide', !ringOn);
    }

    // Ore tooltip: while the ring is up it docks under the ring as a short label, never overlapping it.
    const oreEl = oreTipRef.current;
    if (oreEl) {
      const on = isPlaying && overlay.oreTipOn;
      if (on) {
        if (ringOn) {
          oreEl.style.left = `${clamp(ringXSafe, 90, Math.max(90, vw - 90)).toFixed(1)}px`;
          oreEl.style.top = `${(ringY + 38).toFixed(1)}px`;
        } else {
          oreEl.style.left = `${clamp(overlay.oreTipX, 110, Math.max(110, vw - 110)).toFixed(1)}px`;
          oreEl.style.top = `${overlay.oreTipY.toFixed(1)}px`;
        }
        if (oreTipTextRef.current !== overlay.oreTipText || oreTipDockRef.current !== ringOn) {
          oreTipTextRef.current = overlay.oreTipText;
          oreTipDockRef.current = ringOn;
          if (ringOn) {
            const ln = overlay.oreTipText.split('\n');
            oreEl.textContent = ln.length > 2 ? `${ln[0]}\n${ln[2]}` : overlay.oreTipText;
          } else {
            oreEl.textContent = overlay.oreTipText;
          }
          oreEl.classList.toggle('dock', ringOn);
        }
      }
      if (oreEl.classList.contains('hide') === on) oreEl.classList.toggle('hide', !on);
    }

    // Floating crate/oil pins with cached DOM measurements (zero per-frame layout thrash)
    const placed: RectBox[] = [...reservedAlerts];
    let tipCount = 0;
    let visBoxCount = 0;
    const hideFarTips =
      reservedAlerts.length > 0 || (isCompact && overlay.tips.length > 2);
    const minTipTop = isCompact ? 96 : 110;

    for (let i = 0; i < 4; i++) {
      const slot = tipSlotsRef.current[i];
      const el = slot.root;
      if (!el) continue;

      const tip = isPlaying ? overlay.tips[i] : undefined;
      if (!tip || (hideFarTips && tip.far) || (isCompact && tipCount >= 2 && !tip.near)) {
        if (slot.visible) {
          slot.visible = false;
          el.classList.add('hide');
        }
        continue;
      }

      const contentKey = `${tip.kind}|${tip.k}|${tip.name}|${tip.special ?? ''}|${tip.near ? 1 : 0}|${tip.far ? 1 : 0}|${tip.distanceMeters}|${tip.price}|${tip.qualityText}`;
      const cls = `tip${tip.kind === 'oil' ? ' oil' : ''}${tip.near ? ' near' : ''}${tip.far ? ' small' : ''}`;
      let needsMeasure = false;

      if (slot.lastKey !== contentKey) {
        slot.lastKey = contentKey;
        needsMeasure = true;
        if (slot.icon) {
          slot.icon.textContent =
            tip.kind === 'oil'
              ? '♦'
              : tip.special === 'fragile'
                ? '!'
                : tip.special === 'vib'
                  ? '~'
                  : tip.rar >= 4
                    ? '★'
                    : '■';
        }
        if (slot.name) {
          slot.name.textContent =
            tip.name +
            (tip.special ? ` [${tip.special === 'fragile' ? 'FRAGILE' : 'VIBRATING'}]` : '');
        }
        if (slot.sub) {
          if (tip.kind === 'oil') {
            slot.sub.textContent = `${tip.starsText} oil · ${tip.qualityText}`;
          } else {
            const spLabel =
              tip.special === 'fragile'
                ? ' · +35%'
                : tip.special === 'vib'
                  ? ' · +25%'
                  : '';
            slot.sub.textContent = `${tip.starsText} · ${tip.tierLabel} (${tip.qualityText})${spLabel} · ●${tip.price}`;
          }
        }
        if (slot.dist) slot.dist.textContent = '';
      }

      if (!slot.visible || slot.lastClass !== cls) {
        slot.visible = true;
        slot.lastClass = cls;
        el.className = cls;
        needsMeasure = true;
      }

      if (needsMeasure) {
        slot.cachedW = el.offsetWidth || 110;
        slot.cachedH = el.offsetHeight || 34;
      }

      const w = slot.cachedW;
      const h = slot.cachedH;
      const left = clamp(tip.screenX, w / 2 + 6, Math.max(w / 2 + 6, vw - w / 2 - 6));
      const top = Math.max(minTipTop, tip.screenY);

      const overlaps = placed.some(
        (r) => Math.abs(r.l - left) < (r.w + w) / 2 + 4 && Math.abs(r.t - top) < r.h + h + 18,
      );
      if (overlaps) {
        if (slot.visible) {
          slot.visible = false;
          el.classList.add('hide');
        }
        continue;
      }

      if (Math.abs(slot.lastLeft - left) >= 0.5) {
        slot.lastLeft = left;
        el.style.left = `${left.toFixed(1)}px`;
      }
      if (Math.abs(slot.lastTop - top) >= 0.5) {
        slot.lastTop = top;
        el.style.top = `${top.toFixed(1)}px`;
      }
      placed.push({ l: left, t: top, w, h });
      const box = visibleTipBoxesRef.current.boxes[visBoxCount++];
      box.x1 = left - w / 2;
      box.x2 = left + w / 2;
      box.y1 = top - 32 - h;
      box.y2 = top - 32;
      tipCount++;
    }
    visibleTipBoxesRef.current.count = visBoxCount;
  }, []);

  const spawnPickupToast = useCallback((ev: PickupFeedbackEvent) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isCompact = vw <= 640;
    const isHigh = ev.stars >= 4;
    const estW = clamp(ev.name.length * (isHigh ? 10 : 8.5) + 48, 132, Math.min(280, vw - 24));
    const estH = isHigh ? 44 : 36;
    const halfW = estW / 2;
    const minY = isCompact ? 112 : 124;
    const maxY = Math.max(minY, vh - 134);
    const x = clamp(ev.screenX, halfW + 10, Math.max(halfW + 10, vw - halfW - 10));
    let y = clamp(ev.screenY - 26, minY, maxY);

    const { count, boxes } = visibleTipBoxesRef.current;
    const pad = 6;
    const riseTravel = 40;

    setPickupToasts((prev) => {
      const collides = (candY: number): boolean => {
        const topSpan = candY - estH - riseTravel - pad;
        const botSpan = candY + pad;
        for (let i = 0; i < count; i++) {
          const b = boxes[i];
          if (x + halfW + pad > b.x1 && x - halfW - pad < b.x2 && botSpan > b.y1 && topSpan < b.y2) {
            return true;
          }
        }
        for (const t of prev) {
          const tW = clamp(
            t.name.length * (t.isHigh ? 10 : 8.5) + 48,
            132,
            Math.min(280, vw - 24),
          );
          const tH = t.isHigh ? 44 : 36;
          if (
            x + halfW + pad > t.screenX - tW / 2 &&
            x - halfW - pad < t.screenX + tW / 2 &&
            candY + pad > t.screenY - tH - pad &&
            candY - estH - pad < t.screenY + pad
          ) {
            return true;
          }
        }
        return false;
      };

      if (collides(y)) {
        let resolved = false;
        for (let step = 1; step <= 4; step++) {
          const upY = y - step * 38;
          if (upY >= minY && !collides(upY)) {
            y = upY;
            resolved = true;
            break;
          }
        }
        if (!resolved) {
          for (let step = 1; step <= 4; step++) {
            const downY = y + step * 42;
            if (downY <= maxY && !collides(downY)) {
              y = downY;
              resolved = true;
              break;
            }
          }
        }
      }

      const next = [
        ...prev.filter((item) => item.id !== ev.id),
        {
          ...ev,
          screenX: x,
          screenY: y,
          isHigh,
        },
      ];
      return next.length > PICKUP_TOAST_MAX
        ? next.slice(next.length - PICKUP_TOAST_MAX)
        : next;
    });

    const timerId = window.setTimeout(() => {
      toastTimersRef.current.delete(timerId);
      setPickupToasts((prev) => prev.filter((item) => item.id !== ev.id));
    }, PICKUP_TOAST_DURATION_MS);
    toastTimersRef.current.add(timerId);
  }, []);

  const spawnPointsToast = useCallback((ev: PointsFeedbackEvent) => {
    setBestPop(true);
    const popTimerId = window.setTimeout(() => {
      toastTimersRef.current.delete(popTimerId);
      setBestPop(false);
    }, 320);
    toastTimersRef.current.add(popTimerId);

    setPointsToasts((prev) => {
      const next = [...prev.filter((item) => item.id !== ev.id), ev];
      return next.length > PICKUP_TOAST_MAX
        ? next.slice(next.length - PICKUP_TOAST_MAX)
        : next;
    });

    const timerId = window.setTimeout(() => {
      toastTimersRef.current.delete(timerId);
      setPointsToasts((prev) => prev.filter((item) => item.id !== ev.id));
    }, PICKUP_TOAST_DURATION_MS);
    toastTimersRef.current.add(timerId);
  }, []);

  const achHead = achQueue[0];
  useEffect(() => {
    if (!achHead) return;
    const t = window.setTimeout(() => setAchQueue((q) => q.slice(1)), ACH_TOAST_MS);
    return () => window.clearTimeout(t);
  }, [achHead?.id]);

  // Mount isolated Three.js engine once
  useEffect(() => {
    if (!recapRef) {
      setRecapStep(0);
      setRecapSkip(false);
      setRecapDone(false);
      return;
    }
    const reduce = isReducedMotion();
    if (reduce) {
      setRecapSkip(true);
      setRecapDone(true);
      return;
    }
    setRecapStep(0);
    setRecapSkip(false);
    setRecapDone(false);
    // Baris item (peti, keserakahan, kontrak) muncul tiap 120 ms; total menghitung naik 800 ms.
    const items = recapRef.rows.length + (recapRef.greedBonus ? 1 : 0) + (recapRef.contractBonus ? 1 : 0);
    let n = 0;
    let doneTimer = 0;
    const id = window.setInterval(() => {
      n += 1;
      setRecapStep(n);
      if (n <= items && n <= RECAP_MAX_TICKS) engineRef.current?.playRecapTick();
      if (n >= items + 1) {
        window.clearInterval(id);
        doneTimer = window.setTimeout(() => setRecapDone(true), RECAP_TOTAL_MS);
      }
    }, RECAP_ROW_MS);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(doneTimer);
    };
  }, [recapRef]);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    const timers = toastTimersRef.current;

    const engine = new GameEngine(host, {
      onHudChange: (snapshot) => {
        hudRef.current = snapshot;
        setHud(snapshot);
        if (snapshot.pickupEvent) {
          spawnPickupToast(snapshot.pickupEvent);
        }
        if (snapshot.pointsEvent) {
          spawnPointsToast(snapshot.pointsEvent);
        }
        if (snapshot.achievementEvents.length > 0) {
          setAchQueue((prev) => [...prev, ...snapshot.achievementEvents]);
        }
      },
      onOverlayFrame: handleOverlayFrame,
    });
    engineRef.current = engine;

    return () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
      timers.clear();
      setPickupToasts([]);
      setPointsToasts([]);
      engine.dispose();
      engineRef.current = null;
    };
  }, [handleOverlayFrame, spawnPickupToast, spawnPointsToast]);

  // Clear stuck inputs when leaving active play; close catalog on gameover
  useEffect(() => {
    if (hud.flow !== 'playing') {
      clearAllInputs();
    }
    if (hud.flow === 'title') {
      setPickupToasts([]);
      setPointsToasts([]);
      setBestPop(false);
    }
    if (hud.flow === 'gameover') {
      setCatalogOpen(false);
    }
  }, [hud.flow, clearAllInputs]);

  // Banner zona (P8): muncul 2,5 dtk saat zoneKey naik (zona baru dalam run).
  const prevZoneKeyRef = useRef(0);
  useEffect(() => {
    if (hud.zoneKey === prevZoneKeyRef.current) return;
    prevZoneKeyRef.current = hud.zoneKey;
    if (hud.zoneKey <= 0) return;
    setZoneBanner(ZONE_NAMES[hud.altitudeTier] ?? null);
    const timer = window.setTimeout(() => setZoneBanner(null), 2500);
    return () => window.clearTimeout(timer);
  }, [hud.zoneKey, hud.altitudeTier]);

  useEffect(() => {
    if (hud.flow !== 'playing' || tut.step === 3) return;
    if (tut.step === -1) {
      setTut({ step: 0, base: hud.idx });
      return;
    }
    if (tut.step === 0 && hud.idx >= tut.base + 1) setTut({ step: 1, base: hud.idx });
    else if (tut.step === 1 && (hud.load >= 1 || hud.idx >= tut.base + 16)) setTut({ step: 2, base: hud.idx });
    else if (tut.step === 2 && hud.idx >= tut.base + 6) {
      markTutorialDone();
      setTut({ step: 3, base: hud.idx });
    }
  }, [hud.flow, hud.idx, hud.load, tut]);

  const tutActive = hud.flow === 'playing' && tut.step >= 0 && tut.step < 3;

  // Tombol mulai ulang baru aktif 1 dtk setelah game over (P6) agar tak tertekan tidak sengaja.
  useEffect(() => {
    if (hud.flow !== 'gameover') {
      setGoReady(false);
      return;
    }
    const timer = window.setTimeout(() => setGoReady(true), 1000);
    return () => window.clearTimeout(timer);
  }, [hud.flow]);

  // Flag pop animation on step change
  useEffect(() => {
    if (hud.idx <= 0 || hud.falling) return;
    setFlagPop(true);
    const timer = window.setTimeout(() => setFlagPop(false), 260);
    return () => window.clearTimeout(timer);
  }, [hud.idx, hud.falling]);

  const showHeartsBriefly = useCallback((durationMs: number) => {
    if (heartHideTimerRef.current) {
      window.clearTimeout(heartHideTimerRef.current);
      heartHideTimerRef.current = 0;
    }
    if (heartFadeTimerRef.current) {
      window.clearTimeout(heartFadeTimerRef.current);
      heartFadeTimerRef.current = 0;
    }
    setHeartsFading(false);
    setHeartsVisible(true);
    setHeartsCycle((c) => c + 1);
    heartFadeTimerRef.current = window.setTimeout(() => {
      heartFadeTimerRef.current = 0;
      setHeartsFading(true);
    }, durationMs);
    heartHideTimerRef.current = window.setTimeout(() => {
      heartHideTimerRef.current = 0;
      setHeartsVisible(false);
      setHeartsFading(false);
    }, durationMs + HEARTS_FADE_OUT_MS);
  }, []);

  // Indikator nyawa di atas kepala: hanya muncul di awal bermain, saat jatuh (kehilangan nyawa),
  // dan saat pulih di pos setelah penyelamatan, dengan transisi blink berulang dan fade pelan.
  useEffect(() => {
    if (hud.flow === 'title' || hud.flow === 'gameover') {
      prevRunFallsRef.current = 0;
      hasShownStartHeartsRef.current = false;
      if (heartHideTimerRef.current) {
        window.clearTimeout(heartHideTimerRef.current);
        heartHideTimerRef.current = 0;
      }
      if (heartFadeTimerRef.current) {
        window.clearTimeout(heartFadeTimerRef.current);
        heartFadeTimerRef.current = 0;
      }
      setHeartsVisible(false);
      setHeartsFading(false);
      setLosingHearts([]);
      setHeartsHit(false);
      setHeartsRefill(false);
      return;
    }
    const prev = prevRunFallsRef.current;
    const curr = hud.runFalls;
    prevRunFallsRef.current = curr;

    if (hud.flow !== 'playing') return;

    if (curr > prev) {
      hasShownStartHeartsRef.current = true;
      const gainedLoss: number[] = [];
      for (let k = prev + 1; k <= curr; k++) {
        const idx = hud.fallLimit - k;
        if (idx >= 0 && idx < hud.fallLimit) gainedLoss.push(idx);
      }
      if (gainedLoss.length > 0) {
        setLosingHearts((list) => Array.from(new Set([...list, ...gainedLoss])));
        setHeartsHit(true);
        showHeartsBriefly(HEARTS_LOSS_SHOW_MS);
        const hitTimer = window.setTimeout(() => {
          setHeartsHit(false);
        }, 460);
        const clearTimer = window.setTimeout(() => {
          setLosingHearts((list) => list.filter((idx) => !gainedLoss.includes(idx)));
        }, 820);
        heartTimersRef.current.push(hitTimer, clearTimer);
      }
    } else if (curr === 0 && prev > 0) {
      hasShownStartHeartsRef.current = true;
      setLosingHearts([]);
      setHeartsRefill(true);
      showHeartsBriefly(HEARTS_REFILL_SHOW_MS);
      const refillTimer = window.setTimeout(() => {
        setHeartsRefill(false);
      }, 650);
      heartTimersRef.current.push(refillTimer);
    } else if (!hasShownStartHeartsRef.current) {
      hasShownStartHeartsRef.current = true;
      showHeartsBriefly(HEARTS_START_SHOW_MS);
    }
  }, [hud.runFalls, hud.fallLimit, hud.flow, showHeartsBriefly]);

  useEffect(() => {
    return () => {
      if (heartHideTimerRef.current) window.clearTimeout(heartHideTimerRef.current);
      if (heartFadeTimerRef.current) window.clearTimeout(heartFadeTimerRef.current);
      for (const id of heartTimersRef.current) window.clearTimeout(id);
      heartTimersRef.current = [];
    };
  }, []);

  // Pintasan terpisah untuk membuka/menutup Panel Dev (` atau F2)

  // Global keyboard & blur/visibility input cleanup
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inRangeInput = target?.tagName === 'INPUT';

      if (invOpenRef.current && (e.code === 'Escape' || e.code === 'KeyP' || e.code === 'KeyI')) {
        e.preventDefault();
        setInvOpen(false);
        if (hudRef.current.flow === 'paused') engineRef.current?.resume();
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (inRangeInput) target?.blur();
        if (catalogOpenRef.current) {
          e.preventDefault();
          setCatalogOpen(false);
          return;
        }
        const flow = hudRef.current.flow;
        if (flow === 'playing' || flow === 'paused' || flow === 'station') {
          e.preventDefault();
          engineRef.current?.togglePause();
        }
        return;
      }

      if (catalogOpenRef.current || inRangeInput) return;

      if (e.code === 'KeyM' && !e.repeat) {
        e.preventDefault();
        const current = hudRef.current.audio;
        if (current.muted && current.sfxVolume <= 0) {
          engineRef.current?.setSfxVolume(0.72);
        } else {
          engineRef.current?.setMuted(!current.muted);
        }
        return;
      }

      if (hudRef.current.flow === 'gameover') return;

      if (e.code === 'KeyI' && !e.repeat && !inRangeInput && !catalogOpenRef.current) {
        e.preventDefault();
        openInventoryRef.current();
        return;
      }

      if ((e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') && !e.repeat && !inRangeInput && !catalogOpenRef.current) {
        e.preventDefault();
        engineRef.current?.useItem(e.code === 'Digit1' ? 'oil' : e.code === 'Digit2' ? 'spikes' : 'rope');
        return;
      }

      if (e.code === 'KeyU' && !e.repeat) {
        e.preventDefault();
        engineRef.current?.openStationFromKey();
        return;
      }

      const flow = hudRef.current.flow;
      if (flow === 'title') {
        if (
          e.code === 'ArrowUp' ||
          e.code === 'KeyW' ||
          e.code === 'Space' ||
          e.code === 'Enter'
        ) {
          e.preventDefault();
          engineRef.current?.start();
        }
        return;
      }

      if (flow !== 'playing') return;

      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        keyStateRef.current.left = true;
        syncBalance();
        return;
      }
      if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        keyStateRef.current.right = true;
        syncBalance();
        return;
      }
      if (e.code === 'KeyE' || e.code === 'KeyF') {
        e.preventDefault();
        if (!e.repeat) engineRef.current?.doAction();
        return;
      }

      const isUp =
        e.code === 'ArrowUp' ||
        e.code === 'KeyW' ||
        e.code === 'Space' ||
        e.code === 'Enter';
      const isDown = e.code === 'ArrowDown' || e.code === 'KeyS';
      if (!isUp && !isDown) return;

      e.preventDefault();
      if (isUp) keyStateRef.current.up = true;
      if (isDown) keyStateRef.current.down = true;
      syncMoveHold();
      if (!e.repeat) {
        engineRef.current?.step(isUp ? 1 : -1);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        keyStateRef.current.left = false;
        syncBalance();
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        keyStateRef.current.right = false;
        syncBalance();
      } else if (
        e.code === 'ArrowUp' ||
        e.code === 'KeyW' ||
        e.code === 'Space' ||
        e.code === 'Enter'
      ) {
        keyStateRef.current.up = false;
        syncMoveHold();
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        keyStateRef.current.down = false;
        syncMoveHold();
      }
    };

    const onBlurOrHide = () => {
      if (document.hidden || !document.hasFocus()) {
        clearAllInputs();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearAllInputs);
    document.addEventListener('visibilitychange', onBlurOrHide);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearAllInputs);
      document.removeEventListener('visibilitychange', onBlurOrHide);
    };
  }, [clearAllInputs, syncBalance, syncMoveHold]);

  // Multi-touch pointer handlers per control button
  const handleControlDown =
    (btn: 'left' | 'right' | 'up' | 'down') =>
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      engineRef.current?.unlockAudio();
      if (hudRef.current.flow === 'title') {
        engineRef.current?.start();
      }
      if (hudRef.current.flow !== 'playing') return;

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors on synthetic pointers
      }

      const sets = pointerSetsRef.current;
      sets[btn].add(e.pointerId);

      if (btn === 'left' || btn === 'right') {
        syncBalance();
      } else {
        syncMoveHold();
        engineRef.current?.step(btn === 'up' ? 1 : -1);
      }
    };

  const handleControlRelease =
    (btn: 'left' | 'right' | 'up' | 'down') =>
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      const sets = pointerSetsRef.current;
      if (!sets[btn].delete(e.pointerId)) return;

      if (btn === 'left' || btn === 'right') {
        syncBalance();
      } else {
        syncMoveHold();
      }
    };

  const handleToggleMute = () => {
    engineRef.current?.unlockAudio();
    if (hud.audio.muted && hud.audio.sfxVolume <= 0) {
      engineRef.current?.setSfxVolume(0.72);
    } else {
      engineRef.current?.setMuted(!hud.audio.muted);
    }
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    engineRef.current?.unlockAudio();
    engineRef.current?.setSfxVolume(parseFloat(e.target.value));
  };

  const openInventory = useCallback(() => {
    const h = hudRef.current;
    if (h.flow !== 'playing') return;
    engineRef.current?.togglePause();
    setInvOpen(true);
  }, []);

  const openInventoryRef = useRef(openInventory);
  openInventoryRef.current = openInventory;

  const closeInventory = useCallback(() => {
    setInvOpen(false);
    if (hudRef.current.flow === 'paused') engineRef.current?.resume();
  }, []);

  // Tutup inventory bila jeda berakhir dari luar (mis. kalah). prevFlow mencegah menutup saat baru dibuka.
  const prevFlowRef = useRef(hud.flow);
  useEffect(() => {
    if (invOpen && prevFlowRef.current === 'paused' && hud.flow !== 'paused') setInvOpen(false);
    prevFlowRef.current = hud.flow;
  }, [hud.flow, invOpen]);

  useEffect(() => {
    if (!invOpen) {
      setInvSel(-1);
      setInvMode(false);
      setInvMulti([]);
      setInvConfirm(false);
    }
  }, [invOpen]);

  useEffect(() => {
    if (hud.flow === 'station') {
      setStTab(hudRef.current.recap ? 'rekap' : 'gudang');
      setStockOpen(null);
    }
  }, [hud.flow]);

  const handleBuySkill = (key: UpgradeKey) => {
    engineRef.current?.unlockAudio();
    engineRef.current?.buySkill(key);
  };

  const handleRestart = () => {
    clearAllInputs();
    setCatalogOpen(false);
    hasShownStartHeartsRef.current = false;
    prevRunFallsRef.current = 0;
    engineRef.current?.unlockAudio();
    engineRef.current?.restartRun();
  };

  const effectiveVol = hud.audio.muted ? 0 : hud.audio.sfxVolume;
  const showPlay = hud.flow === 'playing';
  const contractTargetAccepted = Boolean(
    hud.activeContract &&
      hud.offeredContracts.some(
        (c) => c.id === hud.activeContract?.id && c.targetPos === hud.activeContract.targetPos,
      ),
  );
  const flagSvgColor = hud.falling ? '#000' : '#fff';

  const discoveredCount = ALL_CATALOG_ITEMS.filter(
    (item) => (hud.catalog[item.name]?.count ?? 0) > 0,
  ).length;

  return (
    <>
      <div
        ref={canvasHostRef}
        className="canvas-host"
        aria-hidden="true"
        onPointerDown={() => {
          // Klik/ketuk di mana saja = ayunan palu bila ada batu/tambang di depan (tidak berefek lain).
          if (hud.mine) {
            engineRef.current?.unlockAudio();
            engineRef.current?.hammerClick();
          }
        }}
      />

      <div ref={oreTipRef} id="oreTip" className="hide" aria-hidden="true" />

      {/* Jumlah pukulan tersisa: angka + cincin progres di atas batu/simpul, tanpa kotak */}
      <div ref={mineRingRef} id="mineRing" className="hide" role="status" aria-live="polite">
        <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
          <circle cx="32" cy="32" r="26" className="mr-bg" />
          <circle
            cx="32"
            cy="32"
            r="26"
            className="mr-fg"
            strokeDasharray={`${(hud.mine ? hud.mine.frac : 0) * 163.36} 163.36`}
            transform="rotate(-90 32 32)"
          />
        </svg>
        <span className="mr-num">{hud.mine ? `${hud.mine.clicks}x` : ''}</span>
      </div>

      {/* Top-center step, distance & next POS indicator */}
      <div
        id="flag"
        aria-live="polite"
        className={`${flagPop ? 'pop' : ''} ${hud.falling ? 'fall' : ''}`.trim()}
      >
        <div className="flag-main">
          <span id="count">{hud.idx}</span>
          <span className="sep">·</span>
          <span id="dist">{hud.distanceMeters.toFixed(1)} m</span>
          <svg viewBox="0 0 14 14" aria-hidden="true" shapeRendering="crispEdges">
            <g fill={flagSvgColor}>
              <rect x="1" y="1" width="3" height="4" />
              <rect x="2" y="0" width="1" height="1" />
              <rect x="1" y="6" width="3" height="2" />
              <rect x="9" y="5" width="3" height="4" />
              <rect x="10" y="4" width="1" height="1" />
              <rect x="9" y="10" width="3" height="2" />
            </g>
          </svg>
        </div>
        <div className={`flag-pos${hud.stationHere ? ' here' : ''}`}>
          {hud.stationHere
            ? `AT POST #${hud.idx}`
            : `POST ${hud.nextPosStep} · ${hud.stepsToPos}▲ (${hud.metersToPos.toFixed(1)}m)`}
          {hud.checkpointIdx > 0 ? ` · CP ${hud.checkpointIdx}` : ''}
        </div>
        <div id="zoneName">
          {ZONE_NAMES[hud.altitudeTier] ?? ''}
          {hud.mode === 'daily' ? ' · DAILY' : ''}
        </div>
      </div>

      {/* Top-right best stats, pause & inventory (suara ada di menu jeda) */}
      <div id="topR">
        <div id="best" className={bestPop ? 'pop' : ''}>
          {(hud.best > 0 ? `best ${hud.best}` : '') +
            (hud.delivered > 0 ? ` · delivered ${hud.delivered}` : '') +
            ` · ● ${hud.pts}`}
        </div>
        {(hud.flow === 'playing' || hud.flow === 'paused') && (
          <button
            id="bMute"
            type="button"
            className={effectiveVol <= 0 ? 'off' : ''}
            onClick={handleToggleMute}
            aria-pressed={effectiveVol <= 0}
            aria-label={effectiveVol <= 0 ? 'Sound off. Tap to turn on' : 'Sound on. Tap to turn off'}
            title="Sound (M)"
          >
            <span className={effectiveVol <= 0 ? 'strike' : ''}>♪</span>
          </button>
        )}
        {(hud.flow === 'playing' || hud.flow === 'paused') && (
          <button
            type="button"
            onClick={() => engineRef.current?.togglePause()}
            aria-label={hud.flow === 'paused' ? 'Resume game' : 'Pause game'}
            title={hud.flow === 'paused' ? 'Resume (Esc / P)' : 'Pause (Esc / P)'}
          >
            {hud.flow === 'paused' ? '▶' : 'II'}
          </button>
        )}
        {hud.flow === 'playing' && (
          <button
            id="bInv"
            type="button"
            onClick={openInventory}
            aria-label="Open crate inventory"
            title="Inventory (I)"
          >
            CRATES
          </button>
        )}
      </div>

      {zoneBanner && (
        <div id="zoneBanner" role="status" aria-live="polite">
          <span>ZONE</span>
          <b>{zoneBanner}</b>
        </div>
      )}


      <div key={hud.flashKey} id="flash" className={hud.flashKey > 0 ? 'on' : ''} />

      {/* Active environmental hazard banner */}
      <div
        id="hazardBanner"
        className={`${hud.hazardBannerText ? '' : 'hide'} ${hud.hazardBannerCrit ? 'crit' : ''}`.trim()}
      >
        <span>{hud.hazardBannerText ?? ''}</span>
      </div>

      {hud.flow === 'playing' && hud.allyActive && (
        <div id="allyTag" aria-label="Firefly ally active">
          ✦ FIREFLY
        </div>
      )}

      {/* Slot item pakai-habis (tombol cepat, juga lewat tombol 1-3) */}
      {hud.flow === 'playing' && !invOpen && (hud.items.oil || hud.items.spikes || hud.items.rope || hud.spikeCharges > 0) ? (
        <div id="quick">
          {(['oil', 'spikes', 'rope'] as const).map((id, i) => {
            const n = hud.items[id] ?? 0;
            if (n <= 0 && !(id === 'spikes' && hud.spikeCharges > 0)) return null;
            return (
              <button
                key={id}
                type="button"
                className={`qslot${id === 'spikes' && hud.spikeCharges > 0 ? ' on' : ''}`}
                onClick={() => engineRef.current?.useItem(id)}
                aria-label={`${CONSUMABLE_BY_ID[id].name}, count ${n}`}
                title={`${CONSUMABLE_BY_ID[id].name} (${i + 1})`}
              >
                <ItemIcon name={ITEM_ICON[id]} size={22} />
                <b>×{n}</b>
                {id === 'spikes' && hud.spikeCharges > 0 && <small>active {hud.spikeCharges}s</small>}
                <i>{i + 1}</i>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Top-left HUD stack: balance/load, oil, hearts, and activity logs */}
      <div id="hudTopLeft">
        {/* Balance gauge */}
        <div
          id="gauge"
          className={`${showPlay && hud.load > 0 ? '' : 'hide'} gauge-load`.trim()}
        >
          <div className="gl">
            <svg viewBox="0 0 13 12" shapeRendering="crispEdges" aria-hidden="true">
              <path fill="#fff" d="M0 0h13v12H0z" />
              <path fill="#000" d="M1 1h11v10H1z" />
              <path fill="#fff" d="M2 2h9v1H2zM2 5h9v1H2zM2 8h9v1H2z" />
            </svg>
            <span id="lc">
              {hud.load}/{hud.maxLoad} · {hud.weightKg}kg
            </span>
          </div>
        </div>

        {/* Lantern oil gauge */}
        <div
          id="oilBox"
          className={`${showPlay ? '' : 'hide'} ${hud.oilWarn ? 'warn' : ''} ${hud.oilEmpty ? 'empty' : ''}`.trim()}
        >
          <div className="gl">
            <span>
              <svg viewBox="0 0 10 12" shapeRendering="crispEdges" aria-hidden="true">
                <path fill="#fff" d="M3 0h4v2H3zM2 2h6v1H2zM1 3h8v6H1zM2 9h6v2H2z" />
                <path fill="#000" d="M3 4h4v4H3z" />
                <path fill="#fff" d="M4 5h2v2H4z" />
              </svg>
              <em className="oil-lbl">LANTERN</em>
            </span>
            <span ref={oilPctRef} id="oilPct">
              100%
            </span>
          </div>
          <div className="ob">
            <b ref={oilBarRef} id="oilBar" />
          </div>
        </div>

        {/* Rising lava proximity gauge */}
        <div
          id="lavaBox"
          className={`${showPlay ? '' : 'hide'} ${hud.lavaClose ? 'warn' : ''} ${hud.lavaCritical ? 'crit' : ''} ${hud.tidePhase !== 'none' ? `tide-${hud.tidePhase}` : ''}`.trim()}
        >
          <div className="gl">
            <span>
              <svg viewBox="0 0 10 10" shapeRendering="crispEdges" aria-hidden="true">
                <path fill="#fff" d="M4 0h2v2H4zM3 2h4v2H3zM1 4h8v2H1zM0 6h10v4H0z" />
                <path fill="#000" d="M2 7h2v2H2zM6 7h2v1H6z" />
              </svg>
              <em className="lava-lbl">
                {hud.tidePhase === 'surge' || hud.tidePhase === 'warn'
                  ? 'LAVA ▲▲'
                  : hud.tidePhase === 'ebb'
                    ? `LAVA ▼ ${hud.tideSec}`
                    : 'LAVA'}
              </em>
            </span>
            <span ref={lavaPctRef} id="lavaPct">
              READY
            </span>
          </div>
          <div className="lb">
            <b ref={lavaBarRef} id="lavaBar" />
          </div>
        </div>

        {/* Short activity log */}
        <div id="log">
          {/* Achievements already get their own toast: keep the log for world events only */}
          {hud.logs.map((entry) =>
            entry.text.startsWith('ACHIEVEMENT UNLOCKED') ? null : <div key={entry.id}>{entry.text}</div>,
          )}
        </div>
      </div>

      {/* Active station contract HUD */}
      <div
        id="contractHud"
        className={`${showPlay && hud.activeContract ? '' : 'hide'} ${
          hud.contractStatus === 'failed'
            ? 'fail'
            : hud.contractStatus === 'ready'
              ? 'ok'
              : ''
        }`.trim()}
      >
        {hud.activeContract && (
          <>
            <b>
              {hud.activeContract.title} (+MATERIAL)
            </b>
            <span className="ch-desc">
              {hud.activeContract.desc} · POST {hud.activeContract.targetPos}
            </span>
          </>
        )}
      </div>

      {/* Sisa nyawa di atas kepala karakter: hanya hati tanpa kotak, blink berkali & fade pelan */}
      {(() => {
        const livesLeft = Math.max(0, hud.fallLimit - hud.runFalls);
        return (
          <div
            ref={fallsRef}
            id="falls"
            className={`${showPlay && heartsVisible ? '' : 'hide'}${heartsFading ? ' fading' : ' entering'}${heartsHit ? ' hit' : ''}${heartsRefill ? ' refill' : ''}${livesLeft === 1 ? ' low' : ''}`}
            role="img"
            aria-label={`Lives left: ${livesLeft} of ${hud.fallLimit}`}
          >
            <div key={heartsCycle} className="hearts">
              {Array.from({ length: hud.fallLimit }, (_, i) => {
                const gone = i >= livesLeft;
                const losing = losingHearts.includes(i);
                return (
                  <span
                    key={i}
                    style={{ '--hi': i } as CSSProperties}
                    className={`heart${gone ? ' gone' : ''}${losing ? ' losing' : ''}`}
                  >
                    <svg viewBox="0 0 11 10" shapeRendering="crispEdges" aria-hidden="true">
                      {gone ? (
                        <path
                          fill="#fff"
                          d="M2 0h2v1H2zm5 0h2v1H7zM1 1h1v1H1zm3 0h1v1H4zm2 0h1v1H6zm3 0h1v1H9zM0 2h1v3H0zm5 0h1v1H5zm5 0h1v3h-1zM1 5h1v1H1zm8 0h1v1H9zM2 6h1v1H2zm6 0h1v1H8zM3 7h1v1H3zm4 0h1v1H7zM4 8h1v1H4zm2 0h1v1H6zM5 9h1v1H5z"
                        />
                      ) : (
                        <path
                          fill="#fff"
                          d="M2 0h2v1h1v1h1V1h1V0h2v1h1v1h1v3h-1v1H9v1H8v1H7v1H6v1H5V9H4V8H3V7H2V6H1V5H0V2h1V1h1z"
                        />
                      )}
                    </svg>
                    {losing && (
                      <span className="heart-burst" aria-hidden="true">
                        <svg viewBox="0 0 11 10" shapeRendering="crispEdges">
                          <path
                            fill="#fff"
                            d="M2 0h2v1h1v1h1V1h1V0h2v1h1v1h1v3h-1v1H9v1H8v1H7v1H6v1H5V9H4V8H3V7H2V6H1V5H0V2h1V1h1z"
                          />
                        </svg>
                        <em>-1</em>
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Character speech bubble */}
      <div ref={sayRef} id="say" className="hide" />

      {/* Floating crate & oil labels (only shown when in pickup position) */}
      <div id="tips">
        {[0, 1, 2, 3].map((slotIdx) => (
          <div
            key={slotIdx}
            ref={(el) => {
              tipSlotsRef.current[slotIdx].root = el;
            }}
            className="tip hide"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              engineRef.current?.unlockAudio();
              engineRef.current?.doTake();
            }}
          >
            <span
              className="ic"
              ref={(el) => {
                tipSlotsRef.current[slotIdx].icon = el;
              }}
            />
            <span className="tx">
              <span
                className="nm"
                ref={(el) => {
                  tipSlotsRef.current[slotIdx].name = el;
                }}
              />
              <span
                className="sb"
                ref={(el) => {
                  tipSlotsRef.current[slotIdx].sub = el;
                }}
              />
            </span>
            <span
              className="ds"
              ref={(el) => {
                tipSlotsRef.current[slotIdx].dist = el;
              }}
            />
          </div>
        ))}
      </div>

      {achHead && (
        <button
          type="button"
          key={achHead.id}
          id="achToast"
          className="ach-toast"
          aria-live="polite"
          onClick={() => setAchQueue((q) => q.slice(1))}
        >
          <span className="ach-ico" aria-hidden="true">◆</span>
          <span className="ach-txt">
            <b>ACHIEVEMENT UNLOCKED</b>
            {achHead.title}
          </span>
          <span className="ach-rw">+{achHead.material}</span>
        </button>
      )}

      {/* Floating crate pickup feedback (+NamaItem & stars) */}
      <div id="pickupFloats" aria-live="polite" aria-atomic="false">
        {pickupToasts.map((toast) => (
          <div
            key={toast.id}
            className={`pickup-float${toast.isHigh ? ' high' : ''}`}
            style={{
              left: `${toast.screenX.toFixed(1)}px`,
              top: `${toast.screenY.toFixed(1)}px`,
            }}
          >
            {toast.isHigh && <span className="pf-glint" aria-hidden="true" />}
            <span className="pf-name">+{toast.name}</span>
            <span className="pf-stars" aria-label={`${toast.stars} stars`}>
              {'★'.repeat(Math.max(1, toast.stars))}
            </span>
          </div>
        ))}
      </div>

      {/* Floating points gain feedback (+★) */}
      <div id="ptsFloats" aria-live="polite" aria-atomic="false">
        {pointsToasts.map((pt) => (
          <div key={pt.id} className="pts-float">
            +● {pt.delta}
          </div>
        ))}
      </div>

      {/* Backpack load tag anchored to character torso */}
      <div ref={pkRef} id="pk" className="hide">
        <b ref={pkTitleRef}>LOAD · 0/16</b>
        <span ref={pkWeightRef}>0 kg</span>
      </div>

      {/* Contextual action button */}
      <button
        id="bAct"
        type="button"
        className={hud.canAct ? '' : 'hide'}
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          engineRef.current?.unlockAudio();
          engineRef.current?.doAction();
        }}
      >
        {coarsePointer ? hud.actLabel.replace(/\s*\([^)]*\)\s*$/, '') : hud.actLabel}
      </button>

      {/* Multi-touch movement & balance buttons */}
      <div id="ctl">
        <div className="g" aria-hidden="true" />
        <div className="g">
          <button
            ref={bDownRef}
            id="bDown"
            type="button"
            aria-label="Down"
            title="Down (↓ / S)"
            onPointerDown={handleControlDown('down')}
            onPointerUp={handleControlRelease('down')}
            onPointerCancel={handleControlRelease('down')}
            onLostPointerCapture={handleControlRelease('down')}
          >
            ▼
          </button>
          <button
            ref={bUpRef}
            id="bUp"
            type="button"
            aria-label="Up"
            title="Up (↑ / W / Space)"
            onPointerDown={handleControlDown('up')}
            onPointerUp={handleControlRelease('up')}
            onPointerCancel={handleControlRelease('up')}
            onLostPointerCapture={handleControlRelease('up')}
          >
            ▲
          </button>
        </div>
      </div>

      <div id="rescueFade" className={hud.rescueFade ? 'on' : ''} aria-hidden="true" />

      {showPlay && (hud.lavaClose || hud.lavaCritical) && (
        <div
          id="lavaVignette"
          className={hud.lavaCritical ? 'crit' : ''}
          aria-hidden="true"
        />
      )}

      {tutActive && (
        <div id="tutorial" role="status" aria-live="polite">
          <small>TUTORIAL {tut.step + 1}/3</small>
          <p>
            {tut.step === 0 && 'Press ▲ (or the up arrow) to climb one step.'}
            {tut.step === 1 && 'Get close to a crate on the stairs, then press E to pick it up.'}
            {tut.step === 2 && 'Lava rises from below. Don’t stop for long. Deliver crates at a post (step 50).'}
          </p>
          <button
            type="button"
            onClick={() => {
              markTutorialDone();
              setTut({ step: 3, base: hud.idx });
            }}
          >
            SKIP
          </button>
        </div>
      )}

      {/* Bottom-left caption band: story + control hint, kept out of the play area */}
      <div id="caption">
        <div id="story" className={hud.storyText && !tutActive ? 'on' : ''}>
          {hud.storyText ?? ''}
        </div>
        <div id="hint" className={showPlay && hud.showHint && !tutActive ? '' : 'hide'}>
          <span className="hint-kb">▲▼ climb · E grab crate · I inventory</span>
          <span className="hint-tc">▲▼ climb · tap the action button</span>
          <span> · lava rises below</span>
        </div>
      </div>

      {/* Title screen overlay */}
      {hud.flow === 'title' && (
        <div
          id="title"
          onClick={() => {
            if (!catalogOpen) engineRef.current?.start();
          }}
          role="dialog"
          aria-label="Ember Ascent"
        >
          <div className="title-mark" aria-hidden="true">
            <svg className="title-ember" viewBox="0 0 11 14" width="44" height="56" shapeRendering="crispEdges">
              <path
                fill="#fff"
                d="M5 0h1v2h1v2h1v1h1v2h1v4h-1v1h-1v1h-1v1h-3v-1h-1v-1h-1v-1h-1v-4h1v-1h1v1h1v-3h1zM4 8v3h1v1h1v-1h1v-2h-1v-1h-1v1z"
              />
            </svg>
            <div className="title-word">EMBER</div>
            <div className="title-word sub">ASCENT</div>
            <div className="title-rule" />
          </div>
          <div className="title-card" onClick={(e) => e.stopPropagation()}>
            <h1>Ember Ascent</h1>
            <small className="title-ver">{GAME_VERSION}</small>
            <p className="title-tag">
              A tree grows through an old tower. The stairs never end. The lava is rising.
            </p>
            <details className="title-settings">
              <summary>SETTINGS</summary>
              <SettingsPanel />
            </details>
            {!isStoragePersistent() && (
              <div id="saveWarn" role="alert">Progress is not saved in this mode.</div>
            )}
            <div className="title-actions">
              <button
                type="button"
                className="start-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  engineRef.current?.start();
                }}
              >
                Tap to start
              </button>
              <button
                type="button"
                className="catalog-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  engineRef.current?.unlockAudio();
                  engineRef.current?.startDaily();
                }}
              >
                DAILY {dailyLabel(hud.dailySeed)}
                {hud.dailyBest > 0 ? ` · best ${hud.dailyBest}` : ''}
              </button>
              <button
                type="button"
                className="catalog-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setCatalogOpen(true);
                }}
              >
                COLLECTION {discoveredCount}/25 · ACHIEVEMENTS {hud.achievements.length}/{ACHIEVEMENTS.length}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pause modal */}
      {invOpen && hud.flow === 'paused' && (() => {
        const n = hud.cargoView.length;
        const picked = invMulti.filter((i) => i < n);
        const askDel = () => {
          if (!invConfirm) {
            setInvConfirm(true);
            return;
          }
          const eng = engineRef.current;
          [...(invMode ? picked : invSel >= 0 ? [invSel] : [])]
            .sort((a, b) => b - a)
            .forEach((i) => eng?.discardCargo(i));
          setInvConfirm(false);
          setInvMode(false);
          setInvMulti([]);
          setInvSel(-1);
        };
        const startPress = (i: number) => {
          invLongRef.current = false;
          if (invTimerRef.current) window.clearTimeout(invTimerRef.current);
          invTimerRef.current = window.setTimeout(() => {
            invLongRef.current = true;
            setInvMode(true);
            setInvMulti((m) => (m.includes(i) ? m : [...m, i]));
            setInvSel(-1);
            setInvConfirm(false);
          }, 450);
        };
        const endPress = () => {
          if (invTimerRef.current) window.clearTimeout(invTimerRef.current);
          invTimerRef.current = 0;
        };
        const tapRow = (i: number) => {
          if (invLongRef.current) {
            invLongRef.current = false;
            return;
          }
          setInvConfirm(false);
          if (invMode) {
            const next = invMulti.includes(i) ? invMulti.filter((x) => x !== i) : [...invMulti, i];
            setInvMulti(next);
          } else {
            setInvSel(invSel === i ? -1 : i);
          }
        };
        return (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Crate inventory">
            <div className="pause-box inv-box" onPointerDown={(e) => e.stopPropagation()}>
              <div className="inv-head">
                <h2>
                  INVENTORY ({n}/{hud.maxLoad})
                </h2>
                <span className="inv-coin">● {hud.pts}</span>
              </div>
              <div className="inv-slots" aria-hidden="true">
                <span>Slot: {'■'.repeat(n)}{'□'.repeat(Math.max(0, hud.maxLoad - n))}</span>
                <span>{n}/{hud.maxLoad}</span>
              </div>
              <div className={`inv-state${hud.cargoSorted ? ' ok' : ''}`}>
                {hud.cargoSorted ? '✔ CRATE STACK TIDY' : '⚠ CRATE STACK MESSY (SORT IT TO SAVE SPACE)'}
              </div>
              <div className="inv-list" role="listbox" aria-label="Stack contents, top to bottom">
                {n === 0 && <small>Not carrying any crates.</small>}
                {hud.cargoView
                  .map((c, i) => ({ c, i }))
                  .reverse()
                  .map(({ c, i }) => {
                    const open = !invMode && invSel === i;
                    const mark = invMode && picked.includes(i);
                    const r = Math.min(5, Math.max(1, c.r));
                    return (
                      <div className={`inv-item rar${r}`} key={`${i}-${c.n}`}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={open || mark}
                          className={`inv-row${open || mark ? ' sel' : ''}`}
                          onPointerDown={() => startPress(i)}
                          onPointerUp={endPress}
                          onPointerLeave={endPress}
                          onPointerCancel={endPress}
                          onContextMenu={(e) => e.preventDefault()}
                          onClick={() => tapRow(i)}
                        >
                          <span className="inv-chk">
                            {invMode ? (mark ? '[✓]' : '[ ]') : open ? '[▶]' : i === n - 1 ? '[▲]' : '   '}
                          </span>
                          <ItemIcon name={c.n} tier={c.t} sp={c.sp} size={20} />
                          <span className="inv-main">
                            <b>{c.n}</b> <small>{'★'.repeat(r)}</small>
                          </span>
                          <span className="inv-val">● {cratePrice({ t: c.t, q: c.q, r: c.r, sp: c.sp })}</span>
                        </button>
                      </div>
                    );
                  })}
              </div>
              {(() => {
                const c = !invMode && invSel >= 0 && invSel < n ? hud.cargoView[invSel] : null;
                const val = (x: (typeof hud.cargoView)[number]) => cratePrice({ t: x.t, q: x.q, r: x.r, sp: x.sp });
                if (invMode) {
                  const total = picked.reduce((a, i) => a + val(hud.cargoView[i]), 0);
                  return (
                    <div className="inv-panel">
                      <b>{picked.length} SELECTED</b>
                      <small>Tap a crate to add or remove it from the selection.</small>
                      <div className="inv-dfoot">
                        <span>Nilai total ● {total}</span>
                        <button
                          type="button"
                          className={`inv-trash${invConfirm ? ' danger' : ''}`}
                          aria-label={`Discard ${picked.length} selected crate(s)`}
                          disabled={picked.length === 0}
                          onClick={askDel}
                        >
                          <TrashIcon size={20} />
                          <b>{invConfirm ? `SURE? (${picked.length})` : `(${picked.length})`}</b>
                        </button>
                      </div>
                    </div>
                  );
                }
                if (!c) {
                  return (
                    <div className="inv-panel">
                      <small>{n === 0 ? 'Not carrying any crates.' : 'Tap a crate to inspect it. Long-press to select several.'}</small>
                    </div>
                  );
                }
                const r = Math.min(5, Math.max(1, c.r));
                return (
                  <div className="inv-panel">
                    <b>
                      {c.n.toUpperCase()} [{RARITY_NAMES[r - 1].toUpperCase()}]
                    </b>
                    <small>
                      Ukuran {CRATE_TIERS[c.t]?.label} · kondisi {qualityLabel(c.q)} ({Math.round(c.q * 100)}%)
                    </small>
                    <small>
                      {ITEM_DESC[c.n] ?? 'An artifact with no notes.'}
                      {c.sp ? ` ${SPECIAL_INFO[c.sp]}` : ''}
                    </small>
                    <div className="inv-dfoot">
                      <span>Sale value: ● {val(c)}</span>
                      <button
                        type="button"
                        className={`inv-trash${invConfirm ? ' danger' : ''}`}
                        aria-label="Discard this crate"
                        onClick={askDel}
                      >
                        <TrashIcon size={20} />
                        <b>{invConfirm ? "SURE?" : "DISCARD"}</b>
                      </button>
                    </div>
                  </div>
                );
              })()}
              <div className="pause-actions inv-actions">
                <button
                  type="button"
                  disabled={n < 2 && !invMode}
                  onClick={() => {
                    setInvConfirm(false);
                    setInvSel(-1);
                    if (invMode) {
                      setInvMode(false);
                      setInvMulti([]);
                    } else {
                      setInvMode(true);
                    }
                  }}
                >
                  {invMode ? '[ CANCEL ]' : '[ SELECT MANY ]'}
                </button>
                <button
                  type="button"
                  disabled={n < 2 || hud.cargoSorted}
                  onClick={() => engineRef.current?.sortCargo()}
                >
                  [ SORT ]
                </button>
                <button type="button" className="primary" onClick={closeInventory}>
                  [ CLOSE ]
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {hud.flow === 'paused' && !catalogOpen && !invOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Pause">
          <div className="pause-box" onPointerDown={(e) => e.stopPropagation()}>
            <h2>PAUSED</h2>
            <p className="pause-note">
              {hud.autoPaused
                ? 'The game paused automatically because the window is inactive.'
                : `Step ${hud.idx} (${hud.distanceMeters.toFixed(1)} m) · Load ${hud.load}/${hud.maxLoad}`}
            </p>

            <div className="pause-audio">
              <div className="pause-audio-row">
                <span>Sound Effects</span>
                <button type="button" className="pixel-btn" onClick={handleToggleMute}>
                  {hud.audio.muted ? 'MUTED' : 'ON'}
                </button>
              </div>
              <div className="pause-audio-row">
                <label htmlFor="pauseVolSlider">Volume ({Math.round(effectiveVol * 100)}%)</label>
                <input
                  id="pauseVolSlider"
                  className="pixel-slider"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={effectiveVol}
                  onChange={handleVolumeChange}
                />
              </div>
            </div>

            <SettingsPanel />

            <div className="pause-actions">
              <button
                type="button"
                onClick={() => {
                  clearTutorialDone();
                  setTut({ step: 0, base: hud.idx });
                  engineRef.current?.resume();
                }}
              >
                REPLAY TUTORIAL
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => engineRef.current?.resume()}
              >
                RESUME
              </button>
              <button type="button" onClick={() => setCatalogOpen(true)}>
                COLLECTION &amp; ACHIEVEMENTS ({discoveredCount}/25)
              </button>
              <button type="button" onClick={handleRestart}>
                RESTART CLIMB
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Station recap, contracts & upgrades modal */}
      {hud.flow === 'station' && !catalogOpen && (
        <div
          id="upg"
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Post and Upgrades"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="box">
            <div className="st-head">
              <h2 id="upT">{hud.recap ? 'POST RECAP' : 'POST'}</h2>
              <div className="pt" id="upPts">
                Coins: ● {hud.pts}
              </div>
            </div>
            {hud.lavaActive && (
              <div className={`station-lava${hud.lavaCritical ? ' crit' : ''}`}>
                ▲ THE LAVA KEEPS RISING! ({Math.max(0, Math.ceil(hud.lavaGapSteps))} STEPS AWAY)
              </div>
            )}
            <div className="st-tabs" role="tablist">
              {hud.recap && (
                <button type="button" role="tab" aria-selected={stTab === 'rekap'} className={stTab === 'rekap' ? 'on' : ''} onClick={() => setStTab('rekap')}>
                  RECAP
                </button>
              )}
              {hud.stationHere && hud.offeredContracts.length > 0 && (
                <button type="button" role="tab" aria-selected={stTab === 'kontrak'} className={stTab === 'kontrak' ? 'on' : ''} onClick={() => setStTab('kontrak')}>
                  CONTRACT{contractTargetAccepted ? ' ✓' : ''}
                </button>
              )}
              <button type="button" role="tab" aria-selected={stTab === 'gudang'} className={stTab === 'gudang' ? 'on' : ''} onClick={() => setStTab('gudang')}>
                STASH
              </button>
              <button type="button" role="tab" aria-selected={stTab === 'shop'} className={stTab === 'shop' ? 'on' : ''} onClick={() => setStTab('shop')}>
                SHOP
              </button>
              <button type="button" role="tab" aria-selected={stTab === 'pandai'} className={stTab === 'pandai' ? 'on' : ''} onClick={() => setStTab('pandai')}>
                BLACKSMITH
              </button>
            </div>

            {stTab === 'rekap' && hud.recap && (
              <div
                className="rc"
                id="upRecap"
                onPointerDown={() => {
                  setRecapSkip(true);
                  setRecapDone(true);
                }}
              >
                {(() => {
                  const r = hud.recap;
                  const shown = (i: number) => recapSkip || recapStep > i;
                  const live = (i: number) => recapStep === i + 1;
                  const rowsN = r.rows.length;
                  const greedI = rowsN;
                  const contractI = rowsN + (r.greedBonus ? 1 : 0);
                  const totalI = contractI + (r.contractBonus ? 1 : 0);
                  return (
                    <>
                      {r.rows.map((row, i) => (
                        <div
                          key={`${row.name}-${row.tierLabel}-${row.qualityLabel}-${row.special ?? ''}`}
                          className={`rc-row${shown(i) ? ' in' : ' wait'}`}
                        >
                          <span className="rc-name">
                            <ItemIcon name={row.name} tier={Math.max(0, CRATE_TIERS.findIndex((t) => t.label === row.tierLabel))} sp={row.special} size={24} />
                            {row.name}
                            {row.special && (
                              <em className="recap-sp">
                                {row.special === 'fragile' ? 'FRAGILE +35%' : 'VIBRATING +25%'}
                              </em>
                            )}{' '}
                            <small>
                              {'★'.repeat(row.stars)} {row.tierLabel}, {row.qualityLabel} ×{row.count}
                            </small>
                          </span>
                          <span className="rc-pts">● {row.points}</span>
                        </div>
                      ))}
                      {r.greedBonus && (
                        <div className={`rc-row${shown(greedI) ? ' in' : ' wait'}`}>
                          <span>
                            KESERAKAHAN <small>×{r.greedBonus.mult.toFixed(2).replace('.', ',')}</small>
                          </span>
                          <span className="rc-pts">+● {r.greedBonus.points}</span>
                        </div>
                      )}
                      {r.contractBonus && (
                        <div className={`rc-row${shown(contractI) ? ' in' : ' wait'}`}>
                          <span>
                            {r.contractBonus.title} <small>{r.contractBonus.subtitle}</small>
                          </span>
                          <span className="rc-pts">
                            {r.contractBonus.material ? `+${r.contractBonus.material}` : '—'}
                          </span>
                        </div>
                      )}
                      <div className={`tot${shown(totalI) ? ' in' : ' wait'}${live(totalI) ? ' pop' : ''}`}>
                        <span>{r.totalCount} crate(s) went into the stash · sale value</span>
                        <RecapPoints value={r.totalPoints} active={shown(totalI)} skip={recapSkip} ms={RECAP_TOTAL_MS} />
                      </div>
                    </>
                  );
                })()}
                {hud.recap.hasDamaged && (
                  <small>Price dropped for crates that were dropped.</small>
                )}
              </div>
            )}

            {stTab === 'kontrak' && hud.stationHere && hud.offeredContracts.length > 0 && (
              <div id="upContract">
                <small>Pick one optional contract, or skip both.</small>
                {hud.offeredContracts.map((ct) => {
                  const accepted =
                    hud.activeContract?.id === ct.id && hud.activeContract.targetPos === ct.targetPos;
                  return (
                    <div className={`ctCard${accepted ? ' on' : ''}`} key={ct.id}>
                      <div className="ctHead">
                        <span>
                          {ct.title} (POST {ct.targetPos})
                        </span>
                        <span>+MATERIAL</span>
                      </div>
                      <div className="ctDesc">{ct.desc}</div>
                      <div className="ctRisk">Risk: {ct.risk.toUpperCase()} · reward {ct.reward}</div>
                      <button
                        type="button"
                        className={accepted ? 'on' : ''}
                        onClick={() => {
                          engineRef.current?.unlockAudio();
                          engineRef.current?.toggleContract(ct.id);
                        }}
                      >
                        {accepted ? 'CONTRACT ACTIVE ✓ (tap to cancel)' : 'ACCEPT THIS CONTRACT'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {stTab === 'gudang' && (
            <div id="upStock">
              <div className="stockHead">
                <span>{hud.inventory.reduce((a, s) => a + s.c, 0)} ITEM</span>
                <button
                  type="button"
                  disabled={hud.inventory.length === 0}
                  onClick={() => engineRef.current?.sellAll()}
                >
                  SELL ALL
                </button>
              </div>
              {hud.inventory.length === 0 && <small>Stash is empty. Deliver crates at a post to fill it.</small>}
              {hud.inventory.map((st) => (
                <div className={`stockItem${stockOpen === st.key ? ' sel' : ''}`} key={st.key}>
                  <div className="row stock">
                    <button
                      type="button"
                      className="stockInfoBtn"
                      aria-expanded={stockOpen === st.key}
                      onClick={() => setStockOpen(stockOpen === st.key ? null : st.key)}
                    >
                      <ItemIcon name={st.n} tier={st.t} sp={st.sp} size={30} />
                      <span>
                        {st.n} <em>×{st.c}</em>
                        <small>{'★'.repeat(st.r)}</small>
                      </span>
                    </button>
                    <button type="button" onClick={() => engineRef.current?.sellStack(st.key)}>
                      SELL ● {st.unitValue}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            )}

            {stTab === 'pandai' && (
              <div id="upShop">
                <div className="stockHead">
                  <span>BLACKSMITH · HAMMER</span>
                  <span>Coins ● {hud.pts}</span>
                </div>
                <div className="stockItem">
                  <div className="row stock">
                    <div className="stockInfoBtn">
                      <span>
                        {HAMMER_LEVELS[hud.hammerLv].name} <em>Lv {hud.hammerLv}/{HAMMER_MAX}</em>
                        <small>Chips {HAMMER_LEVELS[hud.hammerLv].dmg} rock HP per click</small>
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={hud.hammerLv >= HAMMER_MAX || hud.pts < (HAMMER_LEVELS[hud.hammerLv + 1]?.price ?? 0)}
                      onClick={() => engineRef.current?.buyHammer()}
                    >
                      {hud.hammerLv >= HAMMER_MAX
                        ? 'MAX'
                        : `FORGE ${HAMMER_LEVELS[hud.hammerLv + 1].name.toUpperCase()} ● ${HAMMER_LEVELS[hud.hammerLv + 1].price}`}
                    </button>
                  </div>
                </div>
                <div className="stockHead">
                  <span>CLICKS NEEDED</span>
                </div>
                {ROCK_MATERIALS.map((m, i) => (
                  <div className="stockItem" key={m.name}>
                    <div className="row stock">
                      <div className="stockInfoBtn">
                        <span>
                          {m.name}
                          <small>
                            {rockClicks(i, hud.hammerLv)} clicks
                            {hud.hammerLv < HAMMER_MAX ? ` → ${rockClicks(i, hud.hammerLv + 1)} with the next hammer` : ''}
                          </small>
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
                <div className="stockHead">
                  <span>MINING ON THE TREE WALL</span>
                </div>
                {(['crystal', 'gold'] as const).map((k) => (
                  <div className="stockItem" key={k}>
                    <div className="row stock">
                      <div className="stockInfoBtn">
                        <span>
                          {ORE_SPECS[k].name}
                          <small>
                            {oreClicks(k, hud.hammerLv)} clicks · weight {ORE_SPECS[k].weight} · takes {ORE_SPECS[k].slots} bag slots
                          </small>
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {stTab === 'shop' && (
              <div id="upShop">
                <div className="stockHead">
                  <span>CONSUMABLE ITEMS</span>
                  <span>Coins ● {hud.pts}</span>
                </div>
                {CONSUMABLES.map((c) => {
                  const have = hud.items[c.id] ?? 0;
                  const full = have >= c.max;
                  const poor = hud.pts < c.price;
                  return (
                    <div className={`stockItem${shopSel === c.id ? ' sel' : ''}`} key={c.id}>
                      <div className="row stock">
                        <button type="button" className="stockInfoBtn" onClick={() => setShopSel(shopSel === c.id ? null : c.id)}>
                          <ItemIcon name={ITEM_ICON[c.id]} size={30} />
                          <span>
                            {c.name} <em>{have}/{c.max}</em>
                            <small>{c.enabled ? `● ${c.price}` : 'SOON'}</small>
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={!c.enabled || full || poor}
                          onClick={() => engineRef.current?.buyItem(c.id)}
                        >
                          {!c.enabled ? 'SOON' : full ? 'FULL' : `BUY ● ${c.price}`}
                        </button>
                      </div>
                    </div>
                  );
                })}
                <div className="stockHead">
                  <span>CRAFT MATERIALS (for Home)</span>
                </div>
                {CRAFT_MATERIALS.map((m) => {
                  const have = hud.mats[m.name] ?? 0;
                  return (
                    <div className="stockItem" key={m.name}>
                      <div className="row stock">
                        <div className="stockInfoBtn">
                          <ItemIcon name={m.name} size={26} />
                          <span>
                            {m.name} <em>{have}/{MAT_MAX}</em>
                            <small>{m.desc}</small>
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={have >= MAT_MAX || hud.pts < m.price}
                          onClick={() => engineRef.current?.buyMaterial(m.name)}
                        >
                          {have >= MAT_MAX ? 'FULL' : `BUY ● ${m.price}`}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="station-footer">
              {hud.stationHere && (hud.items.portal ?? 0) > 0 && (
                <button type="button" className="portal-btn" onClick={() => engineRef.current?.usePortal()}>
                  USE HOME PORTAL ×{hud.items.portal}
                </button>
              )}
              {stTab === 'shop' && (() => {
                const c = CONSUMABLES.find((x) => x.id === shopSel);
                return (
                  <div className="st-inspect" aria-live="polite">
                    {c ? (
                      <>
                        <b>INSPEKSI: {c.name}</b>
                        <span>{c.desc}</span>
                        <span>Carried {hud.items[c.id] ?? 0}/{c.max} · Price ● {c.price}</span>
                      </>
                    ) : (
                      <span>Tap an item to see its details. Coins only come from selling materials.</span>
                    )}
                  </div>
                );
              })()}
              {stTab === 'gudang' && (() => {
                const st = hud.inventory.find((x) => x.key === stockOpen);
                return (
                  <div className="st-inspect" aria-live="polite">
                    {st ? (
                      <>
                        <b>INSPEKSI: {st.n}</b>
                        <span>
                          {RARITY_NAMES[Math.min(5, Math.max(1, st.r)) - 1]} · {CRATE_TIERS[st.t]?.label} · {qualityLabel(st.q)}
                          {st.m > 1 ? ` · price ×${st.m.toFixed(2)}` : ''}
                        </span>
                        <span>{ITEM_DESC[st.n] ?? 'An artifact with no notes.'}</span>
                        {st.sp && <span>{SPECIAL_INFO[st.sp]}</span>}
                      </>
                    ) : (
                      <span>Tap a material to inspect it.</span>
                    )}
                  </div>
                );
              })()}
              <button
                type="button"
                className="catalog-btn"
                onClick={() => setCatalogOpen(true)}
              >
                COLLECTION {discoveredCount}/25 · ACHIEVEMENTS {hud.achievements.length}/{ACHIEVEMENTS.length}
              </button>
              <button
                type="button"
                className="cl"
                id="upClose"
                disabled={!!hud.recap && !recapDone && !recapSkip}
                onClick={() => engineRef.current?.closeStation()}
              >
                CONTINUE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Home: hub tenang dan tempat craft (tahap D) */}
      {hud.flow === 'home' && (() => {
        const owned = new Map<string, number>();
        for (const [nm, c] of Object.entries(hud.mats)) if (c > 0) owned.set(nm, c);
        for (const s of hud.inventory) owned.set(s.n, (owned.get(s.n) ?? 0) + s.c);
        const haveN = (name: string) => owned.get(name) ?? 0;
        const info = (r: (typeof RECIPES)[number]) => {
          const perm = PERMANENTS.find((p) => p.id === r.out);
          const cons = perm ? null : CONSUMABLE_BY_ID[r.out as ConsumableId];
          const name = perm ? perm.name : cons!.name;
          const icon = perm ? PERM_ICON[perm.id] : ITEM_ICON[r.out as ConsumableId];
          const has = perm ? hud.crafted.includes(perm.id) : false;
          const full = cons ? (hud.items[cons.id] ?? 0) + r.qty > cons.max : false;
          const okNeeds = r.needs.every((nd) => haveN(nd.name) >= nd.n);
          const state: 'ok' | 'no' | 'done' | 'full' = has ? 'done' : full ? 'full' : okNeeds ? 'ok' : 'no';
          const desc = perm ? perm.desc : cons!.desc;
          const carry = cons ? `carried: ${hud.items[cons.id] ?? 0}/${cons.max}` : has ? 'dimiliki' : 'permanen';
          return { name, icon, state, desc, carry, perm: Boolean(perm) };
        };
        const label = (s: 'ok' | 'no' | 'done' | 'full') => (s === 'ok' ? '[ CRAFT ]' : s === 'done' ? '[ OWNED ]' : s === 'full' ? '[ FULL ]' : '[ MISSING ]');
        const listed = RECIPES.filter((r) => !homeMat || r.needs.some((nd) => nd.name === homeMat));
        const sel =
          RECIPES.find((r) => r.id === homeSel) ??
          listed.find((r) => info(r).state === 'ok') ??
          listed[0] ??
          RECIPES[0];
        const si = info(sel);
        const pickMat = (nm: string | null) => {
          setHomeMat(nm);
          const first = nm ? RECIPES.find((r) => r.needs.some((nd) => nd.name === nm)) : null;
          setHomeSel(first ? first.id : null);
        };
        const slots = Math.max(8, Math.ceil(owned.size / 4) * 4);
        const tiles = [...owned.entries()];
        const row = (r: (typeof RECIPES)[number]) => {
          const ri = info(r);
          return (
            <div className={`hr${sel.id === r.id ? ' sel' : ''}`} key={r.id}>
              <button type="button" className="hr-main" onClick={() => setHomeSel(r.id)}>
                <ItemIcon name={ri.icon} size={30} />
                <span>
                  <b>
                    {ri.name} {ri.perm ? '(PERMANENT)' : `×${r.qty}`} <small>{ri.perm ? '' : `(${ri.carry})`}</small>
                  </b>
                  <small>
                    Materials:{' '}
                    {r.needs.map((nd, k) => {
                      const h = haveN(nd.name);
                      return (
                        <span key={nd.name} className={h >= nd.n ? 'ok' : 'no'}>
                          {k > 0 ? ' · ' : ''}
                          {nd.name} {h >= nd.n ? `${nd.n}/${nd.n}` : `${h}/${nd.n}`} {h >= nd.n ? '✓' : '✕'}
                        </span>
                      );
                    })}
                  </small>
                </span>
              </button>
              <button type="button" className={`hr-btn ${ri.state}`} disabled={ri.state !== 'ok'} onClick={() => engineRef.current?.craft(r.id)}>
                {label(ri.state)}
              </button>
            </div>
          );
        };
        const canList = listed.filter((r) => info(r).state === 'ok');
        const noList = listed.filter((r) => info(r).state !== 'ok');
        return (
          <div id="home" role="dialog" aria-modal="true" aria-label="Home" onPointerDown={(e) => e.stopPropagation()}>
            <div className="home-box">
              <h2>HOME</h2>
              {hud.stats.alliesSaved > 0 && (
                <small className="home-residents">
                  Residents: {'✦'.repeat(Math.min(5, hud.stats.alliesSaved))} fireflies ×{hud.stats.alliesSaved} (friends you freed)
                </small>
              )}
              <p className="home-sub">Relax. The lava is paused while you're Home. The lantern is fully refilled.</p>
              <div className="home-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={homeTab === 'craft'} className={homeTab === 'craft' ? 'on' : ''} onClick={() => setHomeTab('craft')}>
                  [ CRAFT ]
                </button>
                <button type="button" role="tab" aria-selected={homeTab === 'skill'} className={homeTab === 'skill' ? 'on' : ''} onClick={() => setHomeTab('skill')}>
                  [ SKILL ]
                </button>
                <button type="button" role="tab" aria-selected={homeTab === 'simpan'} className={homeTab === 'simpan' ? 'on' : ''} onClick={() => setHomeTab('simpan')}>
                  [ STORAGE ]
                </button>
              </div>
              {homeTab === 'skill' ? (
                <div className="home-scroll">
                  <h3>SKILL TREE (NEEDS RARE MATERIALS)</h3>
                  {UPGRADES.map((u) => {
                    const level = hud.upgrades[u.key];
                    const maxed = level >= u.max;
                    const needs = maxed ? [] : SKILL_COSTS[u.key][level];
                    const ok = needs.every((nd) => (owned.get(nd.name) ?? 0) >= nd.n);
                    return (
                      <div className="hr skill" key={u.key}>
                        <div className="hr-main">
                          <b>
                            {u.name} <span>{'■'.repeat(level) + '□'.repeat(u.max - level)}</span>
                          </b>
                          <small>{u.description}</small>
                          <small>
                            {maxed
                              ? 'Maximum level.'
                              : `Level ${level + 1}: ` +
                                needs
                                  .map((nd) => {
                                    const have = owned.get(nd.name) ?? 0;
                                    return `${nd.name} ${Math.min(have, nd.n)}/${nd.n} ${have >= nd.n ? '✓' : '✕'}`;
                                  })
                                  .join(' · ')}
                          </small>
                        </div>
                        <button
                          type="button"
                          className={`hr-btn${ok && !maxed ? ' ok' : ' no'}`}
                          disabled={maxed || !ok}
                          onClick={() => handleBuySkill(u.key)}
                        >
                          {maxed ? '[ MAX ]' : ok ? '[ LEARN ]' : '[ MISSING ]'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : homeTab === 'craft' ? (
                <div className="home-scroll">
                  <h3>AVAILABLE MATERIALS (INVENTORY)</h3>
                  <div className="home-grid">
                    {Array.from({ length: slots }, (_, k) => {
                      const e = tiles[k];
                      if (!e) {
                        return (
                          <div className="tile empty" key={`e${k}`}>
                            <span className="tile-ph" />
                            <small>empty</small>
                          </div>
                        );
                      }
                      const [nm, c] = e;
                      return (
                        <button type="button" key={nm} className={`tile${homeMat === nm ? ' on' : ''}`} onClick={() => pickMat(homeMat === nm ? null : nm)}>
                          <ItemIcon name={nm} size={26} />
                          <small>
                            {nm} ×{c}
                          </small>
                        </button>
                      );
                    })}
                  </div>
                  {homeMat && (
                    <p className="home-filter">
                      Showing recipes that use <b>{homeMat}</b>.{' '}
                      <button type="button" onClick={() => pickMat(null)}>
                        [ all ]
                      </button>
                    </p>
                  )}

                  <section className="station">
                    <h3>CRAFT STATION</h3>
                    <div className="station-body">
                      <div className="st-need">
                        <small className="cap">INGREDIENTS</small>
                        <div className="st-need-row">
                          {sel.needs.map((nd, k) => {
                            const h = haveN(nd.name);
                            return (
                              <span className="st-need-item" key={nd.name}>
                                {k > 0 && <i>+</i>}
                                <span className={`nbox${h >= nd.n ? '' : ' lack'}`}>
                                  <ItemIcon name={nd.name} size={26} />
                                </span>
                                <small>
                                  {nd.name} {h >= nd.n ? nd.n : h}/{nd.n} {h >= nd.n ? '✓' : '✕'}
                                </small>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                      <div className="st-arrow">▶ RESULT ▶</div>
                      <div className="st-prev">
                        <small className="cap">RESULT PREVIEW</small>
                        <div className="st-prev-head">
                          <span className="nbox">
                            <ItemIcon name={si.icon} size={28} />
                          </span>
                          <span>
                            <b>
                              {si.name} {si.perm ? '' : `×${sel.qty}`}
                            </b>
                            <small>{si.carry}</small>
                          </span>
                        </div>
                        <p>{si.desc}</p>
                        <button type="button" className={`hr-btn big ${si.state}`} disabled={si.state !== 'ok'} onClick={() => engineRef.current?.craft(sel.id)}>
                          {label(si.state)}
                        </button>
                      </div>
                    </div>
                  </section>

                  <h3>RECIPE LIST</h3>
                  {canList.length > 0 && <p className="grp">● CAN CRAFT NOW</p>}
                  {canList.map(row)}
                  {noList.length > 0 && <p className="grp">● MISSING MATERIALS (ALMOST)</p>}
                  {noList.map(row)}
                </div>
              ) : (
                <div className="home-scroll">
                  <h3>CRAFT MATERIALS</h3>
                  {CRAFT_MATERIALS.map((m) => (
                    <div className="home-row" key={m.name}>
                      <ItemIcon name={m.name} size={22} /> {m.name} <em>×{hud.mats[m.name] ?? 0}</em>
                    </div>
                  ))}
                  <h3>STASH ({hud.inventory.reduce((a, s) => a + s.c, 0)})</h3>
                  {hud.inventory.length === 0 && <small>Stash is empty.</small>}
                  {hud.inventory.map((s) => (
                    <div className="home-row" key={s.key}>
                      <ItemIcon name={s.n} tier={s.t} sp={s.sp} size={22} /> {s.n} <em>×{s.c}</em> <small>{'★'.repeat(s.r)}</small>
                    </div>
                  ))}
                  <h3>PERMANENT</h3>
                  {PERMANENTS.map((p) => (
                    <div className="home-row" key={p.id}>
                      <ItemIcon name={PERM_ICON[p.id]} size={22} /> {p.name} <em>{hud.crafted.includes(p.id) ? '✓' : '—'}</em>
                    </div>
                  ))}
                </div>
              )}
              <button type="button" className="home-back" onClick={() => engineRef.current?.leaveHome()}>
                [ BACK TO POST {hud.idx} ]
              </button>
            </div>
          </div>
        );
      })()}

      {/* Crate Catalog & Achievements Modal */}
      {catalogOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Crate Collection and Achievements"
          onClick={() => setCatalogOpen(false)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="catalog-modal" onClick={(e) => e.stopPropagation()}>
            <div className="catalog-head">
              <h2>COLLECTION &amp; ACHIEVEMENTS</h2>
              <button
                type="button"
                className="pixel-btn"
                onClick={() => setCatalogOpen(false)}
                aria-label="Close collection"
              >
                ✕
              </button>
            </div>

            <div className="catalog-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={catalogTab === 'catalog'}
                className={catalogTab === 'catalog' ? 'on' : ''}
                onClick={() => setCatalogTab('catalog')}
              >
                ARTIFACTS ({discoveredCount}/25)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={catalogTab === 'achievements'}
                className={catalogTab === 'achievements' ? 'on' : ''}
                onClick={() => setCatalogTab('achievements')}
              >
                ACHIEVEMENTS ({hud.achievements.length}/{ACHIEVEMENTS.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={catalogTab === 'history'}
                className={catalogTab === 'history' ? 'on' : ''}
                onClick={() => setCatalogTab('history')}
              >
                HISTORY
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={catalogTab === 'data'}
                className={catalogTab === 'data' ? 'on' : ''}
                onClick={() => setCatalogTab('data')}
              >
                DATA
              </button>
            </div>

            {catalogTab === 'catalog' ? (
              <>
              {(() => {
                const it = ALL_CATALOG_ITEMS.find((x) => x.name === catSel);
                const known = it ? Boolean(hud.catalog[it.name]?.count) : false;
                return (
                  <div className="catalog-detail">
                    {it && known ? (
                      <>
                        <ItemIcon name={it.name} size={44} />
                        <div>
                          <b>{it.name}</b>
                          <small>{'★'.repeat(it.rarity)} {RARITY_NAMES[it.rarity - 1]}</small>
                          <p>{ITEM_DESC[it.name] ?? ''}</p>
                        </div>
                      </>
                    ) : (
                      <small>Tap an item to see its details. Undiscovered items show ???.</small>
                    )}
                  </div>
                );
              })()}
              <div className="catalog-grid">
                {ALL_CATALOG_ITEMS.map((item) => {
                  const entry = hud.catalog[item.name];
                  const unlocked = Boolean(entry && entry.count > 0);
                  return (
                    <div
                      key={item.name}
                      role="button"
                      tabIndex={0}
                      className={`catalog-item${unlocked ? '' : ' locked'}${catSel === item.name ? ' sel' : ''}`}
                      onClick={() => setCatSel(item.name)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setCatSel(item.name);
                      }}
                    >
                      <div className="ci-top">
                        <span className="ci-stars">{'★'.repeat(item.rarity)}</span>
                        <span className="ci-count">
                          {unlocked ? `×${entry!.count}` : '---'}
                        </span>
                      </div>
                      <div className="ci-icon">
                        <ItemIcon name={unlocked ? item.name : '?'} size={32} />
                      </div>
                      <div className="ci-name">{unlocked ? item.name : '???'}</div>
                      {unlocked && (entry!.fragile || entry!.vib) && (
                        <div className="ci-badges">
                          {entry!.fragile && <span>FRAGILE</span>}
                          {entry!.vib && <span>VIBRATING</span>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              </>
            ) : catalogTab === 'achievements' ? (
              <div className="ach-list">
                {ACHIEVEMENTS.map((spec) => {
                  const done = hud.achievements.includes(spec.id);
                  const rawVal = achievementValue(spec, hud.best, discoveredCount, hud.stats);
                  const val = Math.min(spec.target, rawVal);
                  const pct = Math.round((val / spec.target) * 100);
                  return (
                    <div key={spec.id} className={`ach-row${done ? ' done' : ''}`}>
                      <div className="ach-top">
                        <b>
                          [{done ? '✓' : ' '}] {spec.title} <i className={`ach-tier ${spec.tier}`}>{ACH_TIER_LABEL[spec.tier]}</i>
                        </b>
                        <span>
                          {val}/{spec.target}
                        </span>
                      </div>
                      <small>{spec.hidden && !done ? '???' : spec.desc}</small>
                      <div className="ach-bar">
                        <b style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : catalogTab === 'history' ? (
              <div className="hist-list">
                {hud.runHistory.length === 0 ? (
                  <small>No runs recorded yet. History is written on game over.</small>
                ) : (
                  <table>
                    <thead>
                      <tr><th>Date</th><th>Step</th><th>Cause</th><th>Delivered</th><th>●</th></tr>
                    </thead>
                    <tbody>
                      {[...hud.runHistory].reverse().map((r, i) => (
                        <tr key={`${r.t}-${i}`}>
                          <td>{new Date(r.t).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}</td>
                          <td>{r.step}</td>
                          <td>{r.cause === 'lava' ? 'lava' : 'jatuh'}</td>
                          <td>{r.delivered}</td>
                          <td>{r.pts}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {hud.runHistory.length > 0 && (
                  <button
                    type="button"
                    className="pixel-btn"
                    onClick={() => {
                      if (window.confirm('Delete the entire run history on this device?')) {
                        engineRef.current?.clearRunHistory();
                      }
                    }}
                  >
                    DELETE HISTORY
                  </button>
                )}
              </div>
            ) : (
              <div className="data-box">
                <small>
                  Back up your progress to a JSON file, or restore from a file. Data only exists on this device.
                </small>
                <button
                  type="button"
                  className="pixel-btn"
                  onClick={() => {
                    const blob = new Blob([exportSaveJson()], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'ember-ascent-save.json';
                    a.click();
                    URL.revokeObjectURL(url);
                    setDataMsg('Data exported.');
                  }}
                >
                  EXPORT DATA
                </button>
                <label className="pixel-btn data-import">
                  IMPORT DATA
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      file.text().then((text) => {
                        const err = importSaveJson(text);
                        if (err) {
                          setDataMsg(err);
                        } else {
                          setDataMsg('Import successful. Reloading…');
                          window.setTimeout(() => window.location.reload(), 600);
                        }
                      });
                    }}
                  />
                </label>
                {dataMsg && <p role="status">{dataMsg}</p>}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Game Over screen (jatuh ke-4) */}
      {hud.flow === 'gameover' && hud.gameOverStats && !catalogOpen && (
        <div
          id="gameover"
          role="dialog"
          aria-modal="true"
          aria-label="Fell"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="box">
            <h2>{hud.gameOverReason === 'lava' ? 'SWALLOWED BY LAVA' : 'FELL'}</h2>
            <p>
              {hud.gameOverReason === 'lava'
                ? 'Hot lava from the base of the tower swallows you.'
                : 'Four falls. The tower gives no fifth chance.'}
            </p>
            {hud.gameOverStats.newRecord ? (
              <div id="goRecord" className="new">NEW RECORD!</div>
            ) : (
              <div id="goRecord">
                {hud.gameOverStats.bestBefore > hud.gameOverStats.maxStepSession
                  ? `${hud.gameOverStats.bestBefore - hud.gameOverStats.maxStepSession} step(s) short of your record`
                  : hud.gameOverStats.bestBefore > 0
                    ? 'You matched your best record'
                    : 'No record yet. Climb higher!'}
              </div>
            )}
            <div className="stats" id="goStats">
              <div>
                <span>Highest step this session</span>
                <b>{hud.gameOverStats.maxStepSession}</b>
              </div>
              <div>
                <span>Distance this session</span>
                <b>{hud.gameOverStats.maxDistanceMeters.toFixed(1)} m</b>
              </div>
              <div>
                <span>Crates delivered</span>
                <b>{hud.gameOverStats.delivered}</b>
              </div>
              <div>
                <span>Coins</span>
                <b>● {hud.gameOverStats.pts}</b>
              </div>
              <div>
                <span>Stash lost / kept</span>
                <b>
                  {hud.gameOverStats.lostUnits} / {hud.gameOverStats.keptUnits}
                </b>
              </div>
            </div>
            {hud.gameOverStats.newAchievements.length > 0 && (
              <div className="goList">
                <span>Achievements unlocked</span>
                {hud.gameOverStats.newAchievements.map((id) => (
                  <b key={id}>◆ {ACHIEVEMENTS.find((a) => a.id === id)?.title ?? id}</b>
                ))}
              </div>
            )}
            {hud.gameOverStats.newCatalog.length > 0 && (
              <div className="goList">
                <span>New artifacts</span>
                <b>{hud.gameOverStats.newCatalog.join(', ')}</b>
              </div>
            )}
            <button id="bRestart" type="button" onClick={handleRestart} disabled={!goReady}>
              START A NEW CLIMB
            </button>
            {hud.mode === 'daily' && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  clearAllInputs();
                  engineRef.current?.leaveDaily();
                }}
              >
                BACK TO NORMAL MODE
              </button>
            )}
            <button
              id="bGoCatalog"
              type="button"
              className="secondary"
              onClick={() => setCatalogOpen(true)}
            >
              COLLECTION &amp; ACHIEVEMENTS
            </button>
          </div>
        </div>
      )}
    </>
  );
}
