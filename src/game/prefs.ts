// Pengaturan pemain (aksesibilitas, getar, musik). Terpisah dari data save agar
// tidak ikut tereset/diimpor, dan agar gagal-simpan tidak memengaruhi progres.
export interface Prefs {
  reduceMotion: boolean; // nilai awal mengikuti prefers-reduced-motion sistem
  textScale: 0 | 1 | 2; // normal, besar, sangat besar
  haptics: boolean;
  musicVol: number; // 0..1, 0 = mati
}

export const TEXT_SCALES = [1, 1.18, 1.36] as const;
const KEY = 'tangga-akar-prefs';

function systemReduce(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function defaults(): Prefs {
  return { reduceMotion: systemReduce(), textScale: 0, haptics: true, musicVol: 0.5 };
}

function load(): Prefs {
  const d = defaults();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const p = JSON.parse(raw) as Partial<Prefs>;
    return {
      reduceMotion: typeof p.reduceMotion === 'boolean' ? p.reduceMotion : d.reduceMotion,
      textScale: p.textScale === 1 || p.textScale === 2 ? p.textScale : 0,
      haptics: typeof p.haptics === 'boolean' ? p.haptics : true,
      musicVol:
        typeof p.musicVol === 'number' ? Math.min(1, Math.max(0, p.musicVol)) : d.musicVol,
    };
  } catch {
    return d;
  }
}

let current: Prefs = load();
const listeners = new Set<(p: Prefs) => void>();

export function applyPrefsToDocument(p: Prefs = current): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('reduce-motion', p.reduceMotion);
  root.style.setProperty('--text-scale', String(TEXT_SCALES[p.textScale]));
  root.dataset.textScale = String(p.textScale);
}

export function getPrefs(): Prefs {
  return current;
}

export function setPrefs(patch: Partial<Prefs>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // mode privat: pengaturan berlaku untuk sesi ini saja
  }
  applyPrefsToDocument(current);
  listeners.forEach((fn) => fn(current));
}

export function subscribePrefs(fn: (p: Prefs) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function isReducedMotion(): boolean {
  return current.reduceMotion;
}

applyPrefsToDocument();
