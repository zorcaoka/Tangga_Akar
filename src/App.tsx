import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ACHIEVEMENTS,
  ALL_CATALOG_ITEMS,
  MAX_UPGRADE_LEVEL,
  PICKUP_TOAST_DURATION_MS,
  PICKUP_TOAST_MAX,
  STATION_INTERVAL,
  STEP_DIST,
  UPGRADES,
  clamp,
  upgradeCost,
} from './game/constants';
import { GameEngine } from './game/engine';
import { loadSaveData } from './game/storage';
import type {
  CrateTipData,
  HudSnapshot,
  OverlayFrameData,
  PickupFeedbackEvent,
  PointsFeedbackEvent,
  UpgradeKey,
} from './game/types';

function createInitialHud(): HudSnapshot {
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
    best: saved.best,
    delivered: saved.delivered,
    pts: saved.pts,
    upgrades: { ...saved.upgrades },
    audio: { ...saved.audio },
    catalog: { ...saved.catalog },
    achievements: [...saved.achievements],
    stats: { ...saved.stats },
    load: 0,
    maxLoad: 16,
    weightKg: 0,
    balanceActive: false,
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
    windDir: null,
    currentHazard: null,
    hazardBannerText: null,
    hazardBannerCrit: false,
    runFalls: 0,
    fallLimit: 4,
    danger: null,
    stationHere: false,
    canTake: false,
    canTakeOil: false,
    canAct: false,
    actLabel: 'AMBIL (E)',
    storyText: null,
    showHint: false,
    flashKey: 0,
    logs: [],
    recap: null,
    activeContract: null,
    contractStatus: null,
    offeredContract: null,
    gameOverStats: null,
    pickupEvent: null,
    pointsEvent: null,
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

const RECAP_ROW_MS = 120;
const RECAP_TOTAL_MS = 800;
const RECAP_MAX_TICKS = 8;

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
      {plus && value > 0 ? '+' : ''}★ {v}
    </span>
  );
}

export default function App() {
  const [hud, setHud] = useState<HudSnapshot>(() => createInitialHud());
  const [flagPop, setFlagPop] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogTab, setCatalogTab] = useState<'catalog' | 'achievements'>('catalog');
  const [pickupToasts, setPickupToasts] = useState<ActivePickupToast[]>([]);
  const [pointsToasts, setPointsToasts] = useState<PointsFeedbackEvent[]>([]);
  const [bestPop, setBestPop] = useState(false);

  const hudRef = useRef<HudSnapshot>(hud);
  const [recapStep, setRecapStep] = useState(0);
  const [recapSkip, setRecapSkip] = useState(false);
  const [recapDone, setRecapDone] = useState(false);
  const recapRef = hud.recap;
  hudRef.current = hud;
  const catalogOpenRef = useRef(catalogOpen);
  catalogOpenRef.current = catalogOpen;

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  // Direct DOM refs for 60fps overlay positioning without React re-renders or layout thrashing
  const gmRef = useRef<HTMLElement | null>(null);
  const oilBarRef = useRef<HTMLElement | null>(null);
  const oilPctRef = useRef<HTMLSpanElement | null>(null);
  const pkRef = useRef<HTMLDivElement | null>(null);
  const pkTitleRef = useRef<HTMLElement | null>(null);
  const pkWeightRef = useRef<HTMLSpanElement | null>(null);
  const sayRef = useRef<HTMLDivElement | null>(null);
  const actsRef = useRef<HTMLDivElement | null>(null);

  const overlayCacheRef = useRef({
    gmLeft: '',
    oilWidth: '',
    oilText: '',
    pkVisible: false,
    pkKey: '',
    pkLeft: -9999,
    pkTop: -9999,
    sayVisible: false,
    sayText: '',
    sayLeft: -9999,
    sayTop: -9999,
    actsVisible: false,
    actsW: 110,
    actsH: 44,
    actsStateKey: '',
    actsLeft: -9999,
    actsTop: -9999,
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

    // Ruang yang dicadangkan untuk peringatan kritis, supaya label peti tidak menutupinya.
    const reservedAlerts: RectBox[] = [];

    const pkEl = pkRef.current;
    if (pkEl) {
      if (isPlaying && currentHud.load > 0) {
        if (!cache.pkVisible) {
          cache.pkVisible = true;
          pkEl.classList.remove('hide');
        }
        const pkKey = `${currentHud.load}/${currentHud.maxLoad}|${currentHud.weightKg}`;
        if (cache.pkKey !== pkKey) {
          cache.pkKey = pkKey;
          if (pkTitleRef.current) {
            pkTitleRef.current.textContent = `BEBAN · ${currentHud.load}/${currentHud.maxLoad}`;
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
    if (sayEl) {
      let sayText = '';
      if (isPlaying) {
        if (currentHud.falling) {
          if (currentHud.fallPhase === 0) sayText = 'Hilang keseimbangan!';
          else if (currentHud.fallPhase === 1) {
            sayText =
              currentHud.fallSlid > 0
                ? `Meluncur! (-${currentHud.fallSlid} tangga)`
                : 'Terjatuh di tangga!';
          } else if (currentHud.fallPhase === 2) {
            sayText =
              currentHud.fallDropped > 0
                ? `Aduh! ${currentHud.fallDropped} peti jatuh`
                : 'Untung peti selamat';
          } else {
            sayText = 'Bangkit perlahan...';
          }
        } else if (currentHud.windDir !== null && currentHud.load > 0) {
          sayText = `Angin kencang ke ${currentHud.windDir > 0 ? 'kanan' : 'kiri'}!`;
        } else if (currentHud.oilEmpty && currentHud.load > 0) {
          sayText = 'Gelap! Beban terasa makin liar...';
        } else if (currentHud.dizzy) {
          sayText = 'Pusing...';
        } else if (currentHud.load > 0 && currentHud.warning && currentHud.balanceDir) {
          const dirTxt = currentHud.balanceDir === 'right' ? 'kanan' : 'kiri';
          const btnTxt = currentHud.balanceDir === 'right' ? '◀' : '▶';
          sayText =
            currentHud.balanceAbs > 0.62
              ? `Hampir jatuh! Tekan ${btnTxt}!`
              : `Beban oleng ke ${dirTxt}!`;
        }
      }

      if (sayText) {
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

    // Floating crate/oil pins with cached DOM measurements (zero per-frame layout thrash)
    const placed: RectBox[] = [...reservedAlerts];
    let tipCount = 0;
    let visBoxCount = 0;
    let nearTip: CrateTipData | null = null;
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
            (tip.special ? ` [${tip.special === 'fragile' ? 'RAPUH' : 'GETAR'}]` : '');
        }
        if (slot.sub) {
          if (tip.kind === 'oil') {
            slot.sub.textContent = `${tip.starsText} minyak · ${tip.qualityText}`;
          } else {
            const spLabel =
              tip.special === 'fragile'
                ? ' · +35%'
                : tip.special === 'vib'
                  ? ' · +25%'
                  : '';
            slot.sub.textContent = `${tip.starsText} · ${tip.tierLabel} (${tip.qualityText})${spLabel} · ★${tip.price}`;
          }
        }
        if (slot.dist) slot.dist.textContent = `${tip.distanceMeters}m`;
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
      if (tip.near) nearTip = tip;
    }
    visibleTipBoxesRef.current.count = visBoxCount;

    const actsEl = actsRef.current;
    if (actsEl) {
      if (!isPlaying || !nearTip) {
        if (cache.actsVisible) {
          cache.actsVisible = false;
          actsEl.classList.add('hide');
        }
      } else {
        const stateKey = `${nearTip.kind}|${currentHud.load >= currentHud.maxLoad ? 1 : 0}`;
        let needActsMeasure = false;
        if (!cache.actsVisible) {
          cache.actsVisible = true;
          actsEl.classList.remove('hide');
          needActsMeasure = true;
        }
        if (cache.actsStateKey !== stateKey) {
          cache.actsStateKey = stateKey;
          needActsMeasure = true;
        }
        if (needActsMeasure) {
          cache.actsW = actsEl.offsetWidth || 110;
          cache.actsH = actsEl.offsetHeight || 44;
        }
        const aw = cache.actsW;
        const ah = cache.actsH;
        let ax = nearTip.screenX + 34;
        if (ax + aw > vw - 8) {
          ax = Math.max(8, nearTip.screenX - 34 - aw);
        }
        const ay = clamp(nearTip.screenY - 4, minTipTop, Math.max(minTipTop, vh - ah - 130));
        if (Math.abs(cache.actsLeft - ax) >= 0.5) {
          cache.actsLeft = ax;
          actsEl.style.left = `${ax.toFixed(1)}px`;
        }
        if (Math.abs(cache.actsTop - ay) >= 0.5) {
          cache.actsTop = ay;
          actsEl.style.top = `${ay.toFixed(1)}px`;
        }
      }
    }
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
        ...prev,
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
      const next = [...prev, ev];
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

  // Mount isolated Three.js engine once
  useEffect(() => {
    if (!recapRef) {
      setRecapStep(0);
      setRecapSkip(false);
      setRecapDone(false);
      return;
    }
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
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
      },
      onOverlayFrame: handleOverlayFrame,
    });
    engineRef.current = engine;

    return () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
      timers.clear();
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

  // Flag pop animation on step change
  useEffect(() => {
    if (hud.idx <= 0 || hud.falling) return;
    setFlagPop(true);
    const timer = window.setTimeout(() => setFlagPop(false), 260);
    return () => window.clearTimeout(timer);
  }, [hud.idx, hud.falling]);

  // Global keyboard & blur/visibility input cleanup
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inRangeInput = target?.tagName === 'INPUT';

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

  const handleBuyUpgrade = (key: UpgradeKey) => {
    engineRef.current?.unlockAudio();
    engineRef.current?.buyUpgrade(key);
  };

  const handleRestart = () => {
    clearAllInputs();
    setCatalogOpen(false);
    engineRef.current?.unlockAudio();
    engineRef.current?.restartRun();
  };

  const effectiveVol = hud.audio.muted ? 0 : hud.audio.sfxVolume;
  const showPlay = hud.flow === 'playing';
  const needLeft = showPlay && hud.load > 0 && hud.balanceActive && hud.balanceDir === 'right';
  const needRight = showPlay && hud.load > 0 && hud.balanceActive && hud.balanceDir === 'left';
  const nearIsOil = hud.canTakeOil && (!hud.canTake || hud.load >= hud.maxLoad);
  const contractTargetAccepted = Boolean(
    hud.activeContract &&
      hud.offeredContract &&
      hud.activeContract.targetPos === hud.offeredContract.targetPos,
  );
  const flagSvgColor = hud.falling ? '#000' : '#fff';

  const discoveredCount = ALL_CATALOG_ITEMS.filter(
    (item) => (hud.catalog[item.name]?.count ?? 0) > 0,
  ).length;

  return (
    <>
      <div ref={canvasHostRef} className="canvas-host" aria-hidden="true" />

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
            ? `DI POS #${hud.idx}`
            : `POS ${hud.nextPosStep} · ${hud.stepsToPos}▲ (${hud.metersToPos.toFixed(1)}m)`}
        </div>
      </div>

      {/* Top-right best stats, pause, mute & volume controls */}
      <div id="topR">
        <div id="best" className={bestPop ? 'pop' : ''}>
          {(hud.best > 0 ? `terjauh ${hud.best}` : '') +
            (hud.delivered > 0 ? ` · kirim ${hud.delivered}` : '') +
            ` · ★ ${hud.pts}`}
        </div>
        {(hud.flow === 'playing' || hud.flow === 'paused') && (
          <button
            type="button"
            onClick={() => engineRef.current?.togglePause()}
            aria-label={hud.flow === 'paused' ? 'Lanjutkan permainan' : 'Jeda permainan'}
            title={hud.flow === 'paused' ? 'Lanjutkan (Esc / P)' : 'Jeda (Esc / P)'}
          >
            {hud.flow === 'paused' ? '▶' : 'II'}
          </button>
        )}
        <button
          id="bMute"
          type="button"
          className={hud.audio.muted ? 'off' : ''}
          onClick={handleToggleMute}
          aria-pressed={hud.audio.muted}
          aria-label={hud.audio.muted ? 'Nyalakan suara' : 'Bisukan suara'}
          title="Suara (M)"
        >
          {hud.audio.muted ? 'MUTE' : 'SFX'}
        </button>
        <div className="vol-wrap">
          <span aria-hidden="true">{Math.round(effectiveVol * 100)}%</span>
          <input
            id="volSlider"
            className="pixel-slider"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={effectiveVol}
            onChange={handleVolumeChange}
            aria-label="Volume efek suara"
          />
        </div>
      </div>

      <div id="story" className={hud.storyText ? 'on' : ''}>
        {hud.storyText ?? ''}
      </div>

      <div key={hud.flashKey} id="flash" className={hud.flashKey > 0 ? 'on' : ''} />

      {/* Active environmental hazard banner */}
      <div
        id="hazardBanner"
        className={`${hud.hazardBannerText ? '' : 'hide'} ${hud.hazardBannerCrit ? 'crit' : ''}`.trim()}
      >
        <span>{hud.hazardBannerText ?? ''}</span>
      </div>

      {/* Balance gauge (top left) */}
      <div
        id="gauge"
        className={`${hud.load > 0 && hud.balanceActive ? '' : 'hide'} ${hud.warning ? 'warn' : ''}`.trim()}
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
        <div className="gb">
          <i />
          <b ref={gmRef} id="gm" />
        </div>
      </div>

      {/* Lantern oil gauge (below balance gauge) */}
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
            <em className="oil-lbl">LENTERA</em>
          </span>
          <span ref={oilPctRef} id="oilPct">
            100%
          </span>
        </div>
        <div className="ob">
          <b ref={oilBarRef} id="oilBar" />
        </div>
      </div>

      {/* Sisa kesempatan jatuh (4). Satu hilang per jatuh, jatuh ke-4 = kalah. */}
      <div
        id="falls"
        className={showPlay ? '' : 'hide'}
        role="img"
        aria-label={`Sisa kesempatan jatuh: ${Math.max(0, hud.fallLimit - hud.runFalls)}`}
      >
        {Array.from({ length: hud.fallLimit }, (_, i) => (
          <i key={i} className={i < hud.runFalls ? 'gone' : ''} />
        ))}
      </div>

      {/* Ikon danger: tekan naik lagi sebelum bilah habis */}
      <div id="danger" className={showPlay && hud.danger ? '' : 'hide'} aria-hidden="true">
        {hud.danger && (
          <div
            key={hud.danger.seq}
            className="dg-in"
            style={{ '--win': `${hud.danger.win}s` } as CSSProperties}
          >
            <div className="dg-tri">
              <svg viewBox="0 0 11 10" shapeRendering="crispEdges">
                <path fill="#fff" d="M5 0h1v1h1v1h1v1h1v1h1v1h1v5H0V5h1V4h1V3h1V2h1V1h1z" />
                <path fill="#000" d="M5 3h1v3H5zM5 7h1v1H5z" />
              </svg>
            </div>
            <div className="dg-up">▲</div>
            <div className="dg-bar">
              <i />
            </div>
          </div>
        )}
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
              {hud.activeContract.title} (+★{hud.activeContract.reward})
            </b>
            <span className="ch-desc">
              {hud.activeContract.desc} · POS {hud.activeContract.targetPos}
            </span>
          </>
        )}
      </div>

      {/* Character speech bubble */}
      <div ref={sayRef} id="say" className="hide" />

      {/* Floating crate & oil labels + action menu */}
      <div id="tips">
        {[0, 1, 2, 3].map((slotIdx) => (
          <div
            key={slotIdx}
            ref={(el) => {
              tipSlotsRef.current[slotIdx].root = el;
            }}
            className="tip hide"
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

        <div ref={actsRef} id="acts" className="hide">
          {nearIsOil ? (
            <button
              type="button"
              className="on"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                engineRef.current?.unlockAudio();
                engineRef.current?.doTake();
              }}
            >
              <span>Isi Minyak (+45%)</span>
              <kbd>E</kbd>
            </button>
          ) : hud.load >= hud.maxLoad ? (
            <button type="button" disabled>
              <span>Punggung penuh ({hud.maxLoad})</span>
              <kbd>E</kbd>
            </button>
          ) : (
            <button
              type="button"
              className="on"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                engineRef.current?.unlockAudio();
                engineRef.current?.doTake();
              }}
            >
              <span>Ambil box</span>
              <kbd>E</kbd>
            </button>
          )}
        </div>
      </div>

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
            <span className="pf-stars" aria-label={`${toast.stars} bintang`}>
              {'★'.repeat(Math.max(1, toast.stars))}
            </span>
          </div>
        ))}
      </div>

      {/* Floating points gain feedback (+★) */}
      <div id="ptsFloats" aria-live="polite" aria-atomic="false">
        {pointsToasts.map((pt) => (
          <div key={pt.id} className="pts-float">
            +★ {pt.delta}
          </div>
        ))}
      </div>

      {/* Backpack load tag anchored to character torso */}
      <div ref={pkRef} id="pk" className="hide">
        <b ref={pkTitleRef}>BEBAN · 0/16</b>
        <span ref={pkWeightRef}>0 kg</span>
      </div>

      {/* Short activity log */}
      <div id="log">
        {hud.logs.map((entry) => (
          <div key={entry.id}>{entry.text}</div>
        ))}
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
        {hud.actLabel}
      </button>

      {/* Multi-touch movement & balance buttons */}
      <div id="ctl">
        <div className="g">
          <button
            ref={bLRef}
            id="bL"
            type="button"
            className={needLeft ? 'need' : ''}
            aria-label="Geser beban ke kiri"
            title="Geser kiri (← / A)"
            onPointerDown={handleControlDown('left')}
            onPointerUp={handleControlRelease('left')}
            onPointerCancel={handleControlRelease('left')}
            onLostPointerCapture={handleControlRelease('left')}
          >
            ◀
          </button>
          <button
            ref={bRRef}
            id="bR"
            type="button"
            className={needRight ? 'need' : ''}
            aria-label="Geser beban ke kanan"
            title="Geser kanan (→ / D)"
            onPointerDown={handleControlDown('right')}
            onPointerUp={handleControlRelease('right')}
            onPointerCancel={handleControlRelease('right')}
            onLostPointerCapture={handleControlRelease('right')}
          >
            ▶
          </button>
        </div>
        <div className="g">
          <button
            ref={bDownRef}
            id="bDown"
            type="button"
            aria-label="Turun"
            title="Turun (↓ / S)"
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
            aria-label="Naik"
            title="Naik (↑ / W / Spasi)"
            onPointerDown={handleControlDown('up')}
            onPointerUp={handleControlRelease('up')}
            onPointerCancel={handleControlRelease('up')}
            onLostPointerCapture={handleControlRelease('up')}
          >
            ▲
          </button>
        </div>
      </div>

      {/* Control hint */}
      <div id="hint" className={showPlay && hud.showHint ? '' : 'hide'}>
        ▲▼ jalan · ◀▶ seimbangkan · E ambil/taruh
      </div>

      {/* Title screen overlay */}
      {hud.flow === 'title' && (
        <div
          id="title"
          onClick={() => {
            if (!catalogOpen) engineRef.current?.start();
          }}
          role="dialog"
          aria-label="Tangga Akar"
        >
          <div className="title-card" onClick={(e) => e.stopPropagation()}>
            <h1>Tangga Akar</h1>
            <p>Sebuah pohon tumbuh menembus menara tua.</p>
            <p>Tangganya tak berujung. Lenteramu masih menyala.</p>
            <p>Peti-peti berjatuhan di tangga. Bawa sebanyak yang kau sanggup.</p>
            <div className="title-actions">
              <button
                type="button"
                className="start-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  engineRef.current?.start();
                }}
              >
                Ketuk untuk mulai
              </button>
              <button
                type="button"
                className="catalog-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setCatalogOpen(true);
                }}
              >
                KOLEKSI ({discoveredCount}/25) &amp; REKOR ({hud.achievements.length}/{ACHIEVEMENTS.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pause modal */}
      {hud.flow === 'paused' && !catalogOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Jeda">
          <div className="pause-box" onPointerDown={(e) => e.stopPropagation()}>
            <h2>JEDA</h2>
            <p className="pause-note">
              {hud.autoPaused
                ? 'Permainan dijeda otomatis karena jendela tidak aktif.'
                : `Tangga ke-${hud.idx} (${hud.distanceMeters.toFixed(1)} m) · Beban ${hud.load}/${hud.maxLoad}`}
            </p>

            <div className="pause-audio">
              <div className="pause-audio-row">
                <span>Suara Efek</span>
                <button type="button" className="pixel-btn" onClick={handleToggleMute}>
                  {hud.audio.muted ? 'BISU' : 'NYALA'}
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

            <div className="pause-actions">
              <button
                type="button"
                className="primary"
                onClick={() => engineRef.current?.resume()}
              >
                LANJUTKAN
              </button>
              <button type="button" onClick={() => setCatalogOpen(true)}>
                KOLEKSI &amp; REKOR ({discoveredCount}/25)
              </button>
              <button type="button" onClick={handleRestart}>
                ULANG PENDAKIAN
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
          aria-label="Pos dan Upgrade"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="box">
            <h2 id="upT">{hud.recap ? 'REKAP POS' : 'UPGRADE'}</h2>

            {hud.recap && (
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
                          <span>
                            {row.name}
                            {row.special && (
                              <em className="recap-sp">
                                {row.special === 'fragile' ? 'RAPUH +35%' : 'GETAR +25%'}
                              </em>
                            )}{' '}
                            <small>
                              {'★'.repeat(row.stars)} {row.tierLabel}, {row.qualityLabel} ×{row.count}
                            </small>
                          </span>
                          <span className="rc-pts">★ {row.points}</span>
                        </div>
                      ))}
                      {r.greedBonus && (
                        <div className={`rc-row${shown(greedI) ? ' in' : ' wait'}`}>
                          <span>
                            KESERAKAHAN <small>×{r.greedBonus.mult.toFixed(2).replace('.', ',')}</small>
                          </span>
                          <span className="rc-pts">+★ {r.greedBonus.points}</span>
                        </div>
                      )}
                      {r.contractBonus && (
                        <div className={`rc-row${shown(contractI) ? ' in' : ' wait'}`}>
                          <span>
                            {r.contractBonus.title} <small>{r.contractBonus.subtitle}</small>
                          </span>
                          <span className="rc-pts">
                            {r.contractBonus.points > 0 ? `+★ ${r.contractBonus.points}` : '★ 0'}
                          </span>
                        </div>
                      )}
                      <div className={`tot${shown(totalI) ? ' in' : ' wait'}${live(totalI) ? ' pop' : ''}`}>
                        <span>Total {r.totalCount} peti</span>
                        <RecapPoints value={r.totalPoints} active={shown(totalI)} skip={recapSkip} ms={RECAP_TOTAL_MS} />
                      </div>
                    </>
                  );
                })()}
                {hud.recap.hasDamaged && (
                  <small>Harga turun untuk peti yang pernah jatuh.</small>
                )}
              </div>
            )}

            {hud.stationHere && hud.offeredContract && (
              <div id="upContract">
                <div className="ctHead">
                  <span>
                    {hud.offeredContract.title} (POS {hud.offeredContract.targetPos})
                  </span>
                  <span>+★ {hud.offeredContract.reward}</span>
                </div>
                <div className="ctDesc">{hud.offeredContract.desc}</div>
                <button
                  type="button"
                  className={contractTargetAccepted ? 'on' : ''}
                  onClick={() => {
                    engineRef.current?.unlockAudio();
                    engineRef.current?.toggleContract();
                  }}
                >
                  {contractTargetAccepted ? 'KONTRAK AKTIF ✓' : 'TERIMA KONTRAK OPSIONAL'}
                </button>
              </div>
            )}

            <div className="pt" id="upPts">
              Poin: ★ {hud.pts}
            </div>

            <div id="upRows">
              {UPGRADES.map((u) => {
                const level = hud.upgrades[u.key];
                const cost = upgradeCost(level);
                const maxed = level >= MAX_UPGRADE_LEVEL;
                return (
                  <div className="row" key={u.key}>
                    <div>
                      {u.name} <b>{'■'.repeat(level) + '□'.repeat(MAX_UPGRADE_LEVEL - level)}</b>
                      <small>{u.description}</small>
                    </div>
                    <button
                      type="button"
                      disabled={maxed || hud.pts < cost}
                      onClick={() => handleBuyUpgrade(u.key)}
                    >
                      {maxed ? 'MAX' : `★ ${cost}`}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="station-footer">
              <button
                type="button"
                className="catalog-btn"
                onClick={() => setCatalogOpen(true)}
              >
                KOLEKSI ({discoveredCount}/25) &amp; REKOR ({hud.achievements.length}/{ACHIEVEMENTS.length})
              </button>
              <button
                type="button"
                className="cl"
                id="upClose"
                disabled={!!hud.recap && !recapDone && !recapSkip}
                onClick={() => engineRef.current?.closeStation()}
              >
                LANJUT
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Crate Catalog & Achievements Modal */}
      {catalogOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Koleksi Peti dan Rekor Pencapaian"
          onClick={() => setCatalogOpen(false)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="catalog-modal" onClick={(e) => e.stopPropagation()}>
            <div className="catalog-head">
              <h2>KOLEKSI &amp; REKOR</h2>
              <button
                type="button"
                className="pixel-btn"
                onClick={() => setCatalogOpen(false)}
                aria-label="Tutup koleksi"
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
                ARTEFAK ({discoveredCount}/25)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={catalogTab === 'achievements'}
                className={catalogTab === 'achievements' ? 'on' : ''}
                onClick={() => setCatalogTab('achievements')}
              >
                REKOR ({hud.achievements.length}/{ACHIEVEMENTS.length})
              </button>
            </div>

            {catalogTab === 'catalog' ? (
              <div className="catalog-grid">
                {ALL_CATALOG_ITEMS.map((item) => {
                  const entry = hud.catalog[item.name];
                  const unlocked = Boolean(entry && entry.count > 0);
                  return (
                    <div
                      key={item.name}
                      className={`catalog-item${unlocked ? '' : ' locked'}`}
                    >
                      <div className="ci-top">
                        <span className="ci-stars">{'★'.repeat(item.rarity)}</span>
                        <span className="ci-count">
                          {unlocked ? `×${entry!.count}` : '---'}
                        </span>
                      </div>
                      <div className="ci-name">{unlocked ? item.name : '???'}</div>
                      {unlocked && (entry!.fragile || entry!.vib) && (
                        <div className="ci-badges">
                          {entry!.fragile && <span>RAPUH</span>}
                          {entry!.vib && <span>GETAR</span>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="ach-list">
                {ACHIEVEMENTS.map((spec) => {
                  const done = hud.achievements.includes(spec.id);
                  const rawVal =
                    spec.metric === 'best' ? hud.best : hud.stats[spec.metric];
                  const val = Math.min(spec.target, rawVal);
                  const pct = Math.round((val / spec.target) * 100);
                  return (
                    <div key={spec.id} className={`ach-row${done ? ' done' : ''}`}>
                      <div className="ach-top">
                        <b>
                          [{done ? '✓' : ' '}] {spec.title}
                        </b>
                        <span>
                          {val}/{spec.target}
                        </span>
                      </div>
                      <small>{spec.desc}</small>
                      <div className="ach-bar">
                        <b style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Game Over screen (jatuh ke-4) */}
      {hud.flow === 'gameover' && hud.gameOverStats && (
        <div
          id="gameover"
          role="dialog"
          aria-modal="true"
          aria-label="Terjatuh"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="box">
            <h2>TERJATUH</h2>
            <p>Empat kali terjatuh. Menara tidak memberi kesempatan kelima.</p>
            <div className="stats" id="goStats">
              <div>
                <span>Tangga tertinggi sesi</span>
                <b>{hud.gameOverStats.maxStepSession}</b>
              </div>
              <div>
                <span>Jarak tempuh sesi</span>
                <b>{hud.gameOverStats.maxDistanceMeters.toFixed(1)} m</b>
              </div>
              <div>
                <span>Peti berhasil dikirim</span>
                <b>{hud.gameOverStats.delivered}</b>
              </div>
              <div>
                <span>Total poin terkumpul</span>
                <b>★ {hud.gameOverStats.pts}</b>
              </div>
            </div>
            <button id="bRestart" type="button" onClick={handleRestart}>
              MULAI PENDAKIAN BARU
            </button>
          </div>
        </div>
      )}
    </>
  );
}
