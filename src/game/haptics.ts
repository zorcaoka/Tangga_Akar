import { getPrefs } from './prefs';

// Getar HP (P10). Aman di desktop/peramban tanpa navigator.vibrate; mengikuti pengaturan pemain.
export const HAPTIC = {
  wobble: 15, // oleng penuh
  fall: [40, 30, 60], // jatuh dimulai
  gameOver: [80, 40, 120],
  pick: 8, // ambil peti
  hit: 12, // palu kena batu/tambang
  smash: [28, 24, 55], // batu pecah / tambang lepas
} as const;

let lastCall: number | number[] | null = null; // untuk uji

export function vibrate(pattern: number | readonly number[]): void {
  if (!getPrefs().haptics) return;
  lastCall = Array.isArray(pattern) ? [...pattern] : (pattern as number);
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern as number | number[]);
    }
  } catch {
    // diabaikan
  }
}

export function lastHaptic(): number | number[] | null {
  return lastCall;
}
