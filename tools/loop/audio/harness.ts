// Offline audio harness: renders game sounds through the real AudioEngine into an
// OfflineAudioContext, measures them, and draws waveform + spectrogram PNGs.
// Bundled by render.sh together with a copy of src/ (never shipped in the game).
import { AudioEngine } from '../../../src/game/audio';

type Eng = AudioEngine & Record<string, any>;
interface Ev { t: number; fn: (a: Eng) => void }
interface Scene { name: string; desc: string; dur: number; events: Ev[]; frameTick?: (a: Eng, t: number) => void }

const SR = 44100;

// ---- deterministic randomness -------------------------------------------------
let seed = 1;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---- route the engine's AudioContext to an offline one + count voices -----------
let current: OfflineAudioContext | null = null;
let voices: Array<[number, number]> = [];
let vt = 0;
function makeCtx(dur: number): OfflineAudioContext {
  const ctx = new OfflineAudioContext(2, Math.ceil(SR * dur), SR);
  const track = <T extends AudioScheduledSourceNode>(node: T): T => {
    const rec: [number, number] = [Infinity, dur];
    voices.push(rec);
    const st = node.start.bind(node) as any;
    const sp = node.stop.bind(node) as any;
    (node as any).start = (when = 0, off?: number, d?: number) => {
      rec[0] = Math.max(when, ctx.currentTime);
      if (typeof d === 'number') { rec[1] = rec[0] + d; return st(when, off, d); }
      if (typeof off === 'number') return st(when, off);
      return st(when);
    };
    (node as any).stop = (when = 0) => { rec[1] = Math.min(rec[1], Math.max(when, ctx.currentTime)); return sp(when); };
    return node;
  };
  const co = ctx.createOscillator.bind(ctx);
  const cb = ctx.createBufferSource.bind(ctx);
  (ctx as any).createOscillator = () => track(co());
  (ctx as any).createBufferSource = () => track(cb());
  (ctx as any).resume = () => Promise.resolve();
  Object.defineProperty(ctx, 'currentTime', { get: () => vt });
  current = ctx;
  return ctx;
}
(window as any).AudioContext = function () { return current; };
(window as any).webkitAudioContext = undefined;
try { localStorage.clear(); } catch { /* */ }

const has = (a: Eng, k: string) => typeof a[k] === 'function';

// ---- scenes: mirror the calls the game makes (feature-detect newer APIs) ----------
function hammer(a: Eng, kind: 'rock' | 'ore', broke: boolean, oreKind: 'crystal' | 'gold' = 'crystal') {
  if (has(a, 'playHammerHit')) { a.playHammerHit(kind, broke, oreKind); return; }
  if (broke) a.playShatter(); else { a.playWoodTap(0.7); a.playThud(); }
}
function evs(list: Array<[number, (a: Eng) => void]>): Ev[] { return list.map(([t, fn]) => ({ t, fn })); }
const steps = (t0: number, n: number, gap: number) => Array.from({ length: n }, (_, i) => [t0 + i * gap, (a: Eng) => a.playStep()] as [number, (a: Eng) => void]);

export const SCENES: Scene[] = [
  { name: '01-footsteps', desc: 'Six footsteps climbing wooden/root ladder rungs, 0.3 s apart (walking).', dur: 2.2, events: evs(steps(0.05, 6, 0.3)) },
  { name: '02-hammer-rock', desc: 'Hammer strikes a boulder blocking the path: 3 hits 0.4 s apart, the 4th hit breaks it apart.', dur: 2.6, events: evs([
    [0.05, (a) => hammer(a, 'rock', false)], [0.45, (a) => hammer(a, 'rock', false)], [0.85, (a) => hammer(a, 'rock', false)], [1.25, (a) => hammer(a, 'rock', true)]]) },
  { name: '03-hammer-ore', desc: 'Hammer mines a crystal ore node (2 hits, then it breaks), then a gold node (2 hits, then breaks). Ore should feel precious, distinct from plain rock.', dur: 3.2, events: evs([
    [0.05, (a) => hammer(a, 'ore', false, 'crystal')], [0.45, (a) => hammer(a, 'ore', true, 'crystal')],
    [1.5, (a) => hammer(a, 'ore', false, 'gold')], [1.9, (a) => hammer(a, 'ore', true, 'gold')]]) },
  { name: '04-pickups', desc: 'Picking up a crate onto the back (t=0.05), then lantern oil pickup (t=0.8), then a fragile crate shattering when thrown (t=1.6).', dur: 2.6, events: evs([
    [0.05, (a) => (has(a, 'playCratePick') ? a.playCratePick() : a.playWoodTap(0.8))],
    [0.8, (a) => a.playOilPickup()],
    [1.6, (a) => { a.playShatter(); a.playWoodTap(0.6); }]]) },
  { name: '05-trading-post', desc: 'Trading post menu: buy item, buy item, sell all crates, then an achievement unlocks.', dur: 2.4, events: evs([
    [0.05, (a) => (has(a, 'playBuy') ? a.playBuy() : a.playWoodTap(0.9))],
    [0.35, (a) => (has(a, 'playBuy') ? a.playBuy() : a.playWoodTap(0.9))],
    [0.8, (a) => (has(a, 'playSell') ? a.playSell() : a.playWoodTap(0.95))],
    [1.4, (a) => a.playAchievement()]]) },
  { name: '06-cyclops', desc: 'A giant one-eyed Cyclops in a window warns the player (t=0.05), then growls from the left side, farther away (t=2.2).', dur: 4.2, events: evs([
    [0.05, (a) => a.playCyclopsWarn()], [2.2, (a) => a.playGrowl(-0.7, 0.5)]]) },
  { name: '07-lava', desc: 'Lava below rising: rumbles at danger 0.35 (t=0.05), 0.7 (t=1.4), 1.0 (t=2.8), then the player is burned (t=4.0). Danger should be audibly rising.', dur: 5.2, events: evs([
    [0.05, (a) => a.playLavaRumble(0.35)], [1.4, (a) => a.playLavaRumble(0.7)], [2.8, (a) => a.playLavaRumble(1)], [4.0, (a) => a.playLavaBurn()]]) },
  { name: '08-fall-gameover', desc: 'Player falls and hits the ground (t=0.05), later the run ends: game over (t=1.2).', dur: 3.4, events: evs([
    [0.05, (a) => (has(a, 'playFall') ? a.playFall() : a.playThud())],
    [1.2, (a) => (has(a, 'playGameOver') ? a.playGameOver() : a.playThud())]]) },
  { name: '09-ambient-bed', desc: 'Background ambience/music while climbing: zone 0 with full lantern for 6 s, then zone 3 with lantern oil dropping to 10% (heartbeat should appear) for 6 s.', dur: 12,
    events: [], frameTick: (a, t) => {
      const tier = t < 6 ? 0 : 3; const oil = t < 6 ? 1 : Math.max(0.1, 1 - (t - 6) / 2.5);
      a.setMusicState(true, tier, oil); a.tickHeartbeat(true, oil * 100);
      if (has(a, 'tickAmbient')) a.tickAmbient(true, tier, t);
    } },
  { name: '10-busy-moment', desc: 'Busiest moment: climbing fast with steps, ambience, lava close and rumbling, hammering a rock, picking a crate, low oil heartbeat, Cyclops growl.', dur: 5,
    events: evs([...steps(0.05, 8, 0.25), [0.3, (a) => a.playLavaRumble(1)], [2.0, (a) => a.playLavaRumble(1)],
      [2.2, (a) => hammer(a, 'rock', false)], [2.55, (a) => hammer(a, 'rock', false)], [2.9, (a) => hammer(a, 'rock', true)],
      [3.0, (a) => a.playGrowl(0.5, 0.8)], [3.4, (a) => (has(a, 'playCratePick') ? a.playCratePick() : a.playWoodTap(0.8))], [3.8, (a) => a.playOilPickup()]]),
    frameTick: (a, t) => { a.setMusicState(true, 2, 0.15); a.tickHeartbeat(true, 12); if (has(a, 'tickAmbient')) a.tickAmbient(true, 2, t); } },
];

// ---- render one scene -------------------------------------------------------------
async function renderScene(sc: Scene): Promise<AudioBuffer> {
  seed = 1;
  voices = [];
  vt = 0;
  const ctx = makeCtx(sc.dur);
  const a = new AudioEngine({ muted: false, sfxVolume: 0.72 }) as Eng;
  a.unlock();
  // Virtual clock: everything is scheduled before rendering, with currentTime faked
  // to the event time (offline suspend() callbacks are not sample-accurate in Chromium).
  const FR = 1 / 30;
  const items: Array<[number, () => void]> = sc.events.map((e) => [e.t, () => e.fn(a)]);
  if (sc.frameTick) for (let t = 0; t < sc.dur - 0.05; t += FR) { const tt = t; items.push([tt, () => sc.frameTick!(a, tt)]); }
  items.sort((x, y) => x[0] - y[0]);
  for (const [t, fn] of items) { vt = t; fn(); }
  vt = 0;
  return ctx.startRendering();
}

// ---- analysis ---------------------------------------------------------------------
const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -120);
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(ang * k), s = Math.sin(ang * k);
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * c - im[i + k + len / 2] * s;
        const vi = re[i + k + len / 2] * s + im[i + k + len / 2] * c;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
      }
    }
  }
}
const N = 2048, HOP = 256;
function spectro(mono: Float32Array): Float32Array[] {
  const out: Float32Array[] = [];
  const win = new Float64Array(N).map((_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)));
  for (let s = 0; s + N <= mono.length; s += HOP) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = mono[s + i] * win[i];
    fft(re, im);
    const mag = new Float32Array(N / 2);
    for (let k = 0; k < N / 2; k++) mag[k] = Math.hypot(re[k], im[k]) / (N / 4);
    out.push(mag);
  }
  return out;
}

function analyze(buf: AudioBuffer, sc: Scene) {
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const mono = new Float32Array(L.length);
  let peak = 0, sum = 0, clip = 0;
  for (let i = 0; i < L.length; i++) {
    const l = L[i], r = R[i];
    mono[i] = (l + r) / 2;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    if (Math.abs(l) >= 0.999 || Math.abs(r) >= 0.999) clip++;
    sum += (l * l + r * r) / 2;
  }
  const rms = Math.sqrt(sum / L.length);
  // short-term loudness (50 ms windows)
  const W = Math.round(SR * 0.05);
  let stMax = 0; let active = 0;
  for (let s = 0; s + W <= mono.length; s += W) {
    let e = 0;
    for (let i = s; i < s + W; i++) e += mono[i] * mono[i];
    const v = Math.sqrt(e / W);
    stMax = Math.max(stMax, v);
    if (db(v) > -50) active++;
  }
  const sp = spectro(mono);
  const bands = [[20, 100], [100, 400], [400, 1600], [1600, 6000], [6000, 20000]];
  const be = bands.map(() => 0);
  let cNum = 0, cDen = 0;
  for (const fr of sp) for (let k = 1; k < fr.length; k++) {
    const f = k * SR / N, p = fr[k] * fr[k];
    cNum += f * p; cDen += p;
    for (let b = 0; b < bands.length; b++) if (f >= bands[b][0] && f < bands[b][1]) be[b] += p;
  }
  const tot = be.reduce((x, y) => x + y, 0) || 1;
  // voices: max simultaneously scheduled sources (oscillators + noise buffers)
  const edges: Array<[number, number]> = [];
  for (const [s, e] of voices) if (isFinite(s)) { edges.push([s, 1]); edges.push([Math.max(s, e), -1]); }
  edges.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let cur = 0, maxV = 0, maxAt = 0;
  for (const [t, d] of edges) { cur += d; if (cur > maxV) { maxV = cur; maxAt = t; } }
  return {
    scene: sc.name, description: sc.desc, durationSec: sc.dur,
    peakDbfs: +db(peak).toFixed(1), rmsDbfs: +db(rms).toFixed(1), maxShortTermRms50msDbfs: +db(stMax).toFixed(1),
    crestDb: +(db(peak) - db(stMax)).toFixed(1),
    clippedSamples: clip, audibleSec: +(active * 0.05).toFixed(2),
    spectralCentroidHz: Math.round(cNum / (cDen || 1)),
    bandEnergyPct: Object.fromEntries(bands.map((b, i) => [`${b[0]}-${b[1]}Hz`, +(100 * be[i] / tot).toFixed(1)])),
    sourcesStarted: voices.filter((v) => isFinite(v[0])).length,
    maxSimultaneousVoices: maxV, busiestAtSec: +maxAt.toFixed(2),
    _sp: sp, _mono: mono,
  };
}

// ---- drawing ----------------------------------------------------------------------
function draw(an: ReturnType<typeof analyze>): string {
  const Wd = 1200, Hw = 160, Hs = 360, PAD = 50;
  const c = document.createElement('canvas');
  c.width = Wd + PAD + 10; c.height = Hw + Hs + 90;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#000'; g.font = '14px monospace';
  g.fillText(`${an.scene}  peak ${an.peakDbfs} dBFS  rms ${an.rmsDbfs} dBFS  centroid ${an.spectralCentroidHz} Hz  max voices ${an.maxSimultaneousVoices}`, PAD, 18);
  const mono = an._mono; const dur = an.durationSec;
  // waveform (min/max per column), y in linear amplitude -1..1
  const y0 = 30;
  g.strokeStyle = '#bbb'; g.strokeRect(PAD, y0, Wd, Hw);
  g.fillStyle = '#666'; g.font = '11px monospace';
  for (const v of [1, 0.5, 0, -0.5, -1]) g.fillText(v.toFixed(1), 6, y0 + Hw / 2 - v * Hw / 2 + 4);
  g.strokeStyle = '#000';
  g.beginPath();
  const per = mono.length / Wd;
  for (let x = 0; x < Wd; x++) {
    let mn = 0, mx = 0;
    for (let i = Math.floor(x * per); i < Math.floor((x + 1) * per); i++) { mn = Math.min(mn, mono[i]); mx = Math.max(mx, mono[i]); }
    g.moveTo(PAD + x + 0.5, y0 + Hw / 2 - mx * Hw / 2); g.lineTo(PAD + x + 0.5, y0 + Hw / 2 - mn * Hw / 2 + 0.5);
  }
  g.stroke();
  // spectrogram: log frequency 30 Hz..16 kHz, -90..-10 dB grayscale (dark = loud)
  const ys = y0 + Hw + 20; const sp = an._sp;
  const img = g.createImageData(Wd, Hs);
  const fMin = 30, fMax = 16000;
  for (let x = 0; x < Wd; x++) {
    const fr = sp[Math.min(sp.length - 1, Math.floor(x / Wd * sp.length))];
    for (let y = 0; y < Hs; y++) {
      const f = fMin * Math.pow(fMax / fMin, 1 - y / Hs);
      const k = Math.min(fr.length - 1, Math.round(f * N / SR));
      const d = db(fr[k]);
      const v = Math.max(0, Math.min(1, (d + 90) / 80));
      const px = 255 - Math.round(v * 255);
      const o = (y * Wd + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = px; img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, PAD, ys);
  g.strokeStyle = '#bbb'; g.strokeRect(PAD, ys, Wd, Hs);
  g.fillStyle = '#c00'; g.font = '11px monospace';
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
    const y = ys + Hs * (1 - Math.log(f / fMin) / Math.log(fMax / fMin));
    g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, 8, y + 4);
  }
  g.fillStyle = '#000';
  for (let t = 0; t <= dur + 1e-6; t += dur > 6 ? 1 : 0.25) {
    const x = PAD + t / dur * Wd;
    g.fillText(`${+t.toFixed(2)}s`, x - 10, ys + Hs + 16);
  }
  g.fillText('waveform (top, linear amplitude)  /  spectrogram (bottom, log freq, darker = louder, -90..-10 dB)', PAD, ys + Hs + 34);
  return c.toDataURL('image/png');
}

(window as any).runAll = async () => {
  const out: any[] = [];
  for (const sc of SCENES) {
    const buf = await renderScene(sc);
    const an = analyze(buf, sc);
    const png = draw(an);
    const L = Array.from(buf.getChannelData(0)), R = Array.from(buf.getChannelData(1));
    const { _sp, _mono, ...rep } = an;
    void _sp; void _mono;
    out.push({ rep, png, L, R });
  }
  return out;
};
(window as any).harnessReady = true;
