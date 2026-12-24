import { clamp } from './constants';
import type { AudioSettings } from './types';
import { getPrefs } from './prefs';

// Efek suara hasil ElevenLabs (public/sfx/<kunci>_<n>.mp3). Jumlah variasi per kunci. Bila berkas
// belum selesai dimuat atau gagal, suara sintesis lama dipakai sebagai cadangan.
const SFX_VARIANTS: Record<string, number> = {
  step: 3, hit_rock: 2, rock_break: 2, hit_ore: 2, ore_break: 3, crate: 3, fall: 1, scrape: 2,
  growl: 2, warn: 2, lava_rumble: 2, lava_burn: 4, oil: 2, achieve: 2, gameover: 2, heartbeat: 2,
};

export class AudioEngine {
  private samples = new Map<string, AudioBuffer[]>();
  private sampleLast = new Map<string, number>();

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private settings: AudioSettings;
  // Musik ambient (P18): dua sine detune -> lowpass (+LFO) -> musicGain, terpisah dari SFX.
  private music: {
    oscA: OscillatorNode;
    oscB: OscillatorNode;
    filter: BiquadFilterNode;
    gain: GainNode;
    lfo: OscillatorNode;
    oscC: OscillatorNode;
    windF: BiquadFilterNode;
    duck: GainNode;
  } | null = null;
  private lastDuck = -1;
  private musicSig = '';
  private nextCreakAt = 0;
  // Detak jantung (P10): dijadwalkan per frame lewat tickHeartbeat.
  private nextBeatAt = 0;
  private hbBpm = 0;

  constructor(initialSettings: AudioSettings) {
    this.settings = { ...initialSettings };
  }

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public setSettings(next: AudioSettings): void {
    this.settings = {
      muted: Boolean(next.muted),
      sfxVolume: clamp(next.sfxVolume, 0, 1),
    };
    this.syncGain();
  }

  public unlock(): AudioContext | null {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
        this.masterGain = this.ctx.createGain();
        // Soft-clip transparan: linear di bawah 0.6, puncak tumpukan suara tidak clipping.
        // (DynamicsCompressor tidak dipakai karena menambah makeup gain otomatis.)
        const lim = this.ctx.createWaveShaper();
        const curve = new Float32Array(2049);
        for (let i = 0; i < curve.length; i++) {
          const x = (i / 1024) - 1;
          const ax = Math.abs(x);
          curve[i] = ax <= 0.6 ? x : Math.sign(x) * (0.6 + 0.38 * Math.tanh((ax - 0.6) / 0.38));
        }
        lim.curve = curve;
        this.masterGain.connect(lim);
        lim.connect(this.ctx.destination);
        this.syncGain();

        const buf = this.ctx.createBuffer(
          1,
          Math.floor(this.ctx.sampleRate * 2.2),
          this.ctx.sampleRate,
        );
        const channel = buf.getChannelData(0);
        for (let i = 0; i < channel.length; i++) {
          channel[i] = Math.random() * 2 - 1;
        }
        this.noiseBuf = buf;
        this.loadSamples(this.ctx);
      } catch {
        this.ctx = null;
        this.masterGain = null;
        this.noiseBuf = null;
        return null;
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private loadSamples(ctx: AudioContext): void {
    for (const [key, n] of Object.entries(SFX_VARIANTS)) {
      for (let i = 1; i <= n; i++) {
        const url = new URL(`sfx/${key}_${i}.mp3`, document.baseURI).href;
        void fetch(url)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('sfx'))))
          .then((ab) => ctx.decodeAudioData(ab))
          .then((buf) => {
            const list = this.samples.get(key) ?? [];
            list.push(buf);
            this.samples.set(key, list);
          })
          .catch(() => {});
      }
    }
  }

  // Putar satu variasi acak (tidak sama dengan yang terakhir). true = sudah ditangani (juga saat
  // senyap/mute), false = berkas belum siap, pakai suara sintesis.
  private playSample(key: string, vol: number, pan = 0, rate = 1, at = 0): boolean {
    const list = this.samples.get(key);
    if (!list || list.length === 0) return false;
    const ctx = this.ready();
    if (!ctx) return true;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.sampleLast.get(key)) i = (i + 1) % list.length;
    this.sampleLast.set(key, i);
    const r = rate * (1 + (Math.random() - 0.5) * 0.08);
    const buf = list[i];
    const t = ctx.currentTime + at;
    if (!this.claimVoice(t, t + buf.duration / r)) return true;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = r;
    const g = ctx.createGain();
    g.gain.value = vol;
    const nodes: AudioNode[] = [src, g];
    src.connect(g).connect(this.dest(ctx, pan, nodes));
    src.start(t);
    src.onended = () => nodes.forEach((n) => n.disconnect());
    return true;
  }

  private syncGain(): void {
    if (!this.masterGain || !this.ctx) return;
    const target = this.settings.muted ? 0 : this.settings.sfxVolume;
    this.masterGain.gain.setValueAtTime(target, this.ctx.currentTime);
  }

  public playNoise(
    dur: number,
    vol: number,
    type: BiquadFilterType,
    freq: number,
    q: number,
    pan = 0,
  ): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0) return;
    const ctx = this.unlock();
    if (!ctx || !this.masterGain || !this.noiseBuf) return;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + dur);

    // Audio spasial: panning kiri/kanan bila sumber tidak di tengah layar.
    let panner: StereoPannerNode | null = null;
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -1, 1);
      src.connect(filter).connect(gain).connect(panner).connect(this.masterGain);
    } else {
      src.connect(filter).connect(gain).connect(this.masterGain);
    }
    src.start(now, Math.random() * Math.max(0, 2.1 - dur), dur + 0.05);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
      if (panner) panner.disconnect();
    };
  }

  // ===== Helper penjadwal (at = detik dari sekarang) =====
  private ready(): AudioContext | null {
    if (this.settings.muted || this.settings.sfxVolume <= 0) return null;
    const ctx = this.unlock();
    return ctx && this.masterGain && this.noiseBuf ? ctx : null;
  }

  private dest(ctx: AudioContext, pan: number, nodes: AudioNode[]): AudioNode {
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      p.connect(this.masterGain!);
      nodes.push(p);
      return p;
    }
    return this.masterGain!;
  }

  // Batas suara serentak (hemat CPU di HP): suara baru dilewati saat penuh.
  private static readonly MAX_VOICES = 24;
  private readonly voiceEnds = new Float64Array(AudioEngine.MAX_VOICES);
  // Ambil slot suara untuk [start, end]; false bila semua slot masih berbunyi saat start.
  private claimVoice(start: number, end: number): boolean {
    const v = this.voiceEnds;
    for (let i = 0; i < v.length; i++) {
      if (v[i] <= start) {
        v[i] = end;
        return true;
      }
    }
    return false;
  }

  private tone(type: OscillatorType, f0: number, f1: number, at: number, dur: number, vol: number, attack = 0.003, pan = 0): void {
    const ctx = this.ready();
    if (!ctx || !this.claimVoice(ctx.currentTime + at, ctx.currentTime + at + dur)) return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const nodes: AudioNode[] = [osc, g];
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.dest(ctx, pan, nodes));
    osc.start(t);
    osc.stop(t + dur + 0.02);
    osc.onended = () => nodes.forEach((n) => n.disconnect());
  }

  private burst(at: number, dur: number, vol: number, type: BiquadFilterType, freq: number, q: number, attack = 0.002, pan = 0): void {
    const ctx = this.ready();
    if (!ctx || !this.claimVoice(ctx.currentTime + at, ctx.currentTime + at + dur)) return;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    const nodes: AudioNode[] = [src, f, g];
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.dest(ctx, pan, nodes));
    src.start(t, Math.random() * Math.max(0, 2.1 - dur), dur + 0.03);
    src.onended = () => nodes.forEach((n) => n.disconnect());
  }

  // ===== Palu: bunyi beda per material (batu tumpul, kristal berdenting kaca, emas bergaung hangat) =====
  public playHammerHit(kind: 'rock' | 'ore', broke: boolean, ore: 'crystal' | 'gold' = 'crystal'): void {
    if (!this.ready()) return;
    this.duckMusic(broke ? 0.45 : 0.6, broke ? 0.6 : 0.25);
    const v = 0.6 + Math.random() * 0.14;
    if (this.playSample(kind === 'rock' ? 'hit_rock' : 'hit_ore', 1.1 * v)) {
      if (broke) this.playSample(kind === 'rock' ? 'rock_break' : 'ore_break', 0.85, 0, 1, 0.03);
      return;
    }
    const p = 1 + (Math.random() - 0.5) * 0.12;
    // kontak kepala palu + hentakan badan
    this.burst(0, 0.028, 0.42 * v, 'bandpass', 3000 * p, 0.9);
    this.tone('sine', 150 * p, 52, 0, 0.17, 0.4 * v, 0.002);
    if (kind === 'rock') {
      // batu: "klak" inharmonis yang cepat mati + pasir
      this.tone('triangle', 620 * p, 560 * p, 0, 0.075, 0.13 * v);
      this.tone('triangle', 1040 * p, 960 * p, 0, 0.06, 0.08 * v);
      this.tone('triangle', 1710 * p, 1600 * p, 0, 0.045, 0.05 * v);
      this.burst(0.004, 0.13, 0.2 * v, 'lowpass', 900 * p, 0.6);
    } else {
      const parts =
        ore === 'gold'
          ? [[523.3, 0.55, 0.11], [1051, 0.4, 0.06], [1568, 0.3, 0.035], [2637, 0.18, 0.02]]
          : [[1568, 0.5, 0.07], [2349, 0.42, 0.06], [3951, 0.3, 0.04], [5274, 0.2, 0.025]];
      for (const [f, d, a] of parts) this.tone('sine', f * p, f * p * 0.998, 0, d, a * v, 0.002);
      this.burst(0.004, 0.08, 0.12 * v, 'lowpass', 1200 * p, 0.6);
    }
    if (broke) this.breakApart(kind === 'ore' ? 0.5 : 0.72, kind === 'ore' ? ore : null);
  }

  private breakApart(size: number, ore: 'crystal' | 'gold' | null): void {
    // retak tajam, dentum rendah, lalu kerikil berjatuhan (acak tiap kali)
    this.burst(0, 0.2, 0.36 * size, 'highpass', 1700, 0.8);
    this.tone('sine', 92, 30, 0.01, 0.5, 0.48 * size, 0.004);
    this.burst(0.01, 0.42, 0.3 * size, 'lowpass', 320, 0.7, 0.006);
    const n = 6 + Math.floor(Math.random() * 4);
    let t = 0.07;
    for (let i = 0; i < n; i++) {
      t += 0.035 + Math.random() * 0.09;
      const a = (0.2 * size * (1 - i / (n + 1))) * (0.7 + Math.random() * 0.5);
      const pan = (Math.random() - 0.5) * 0.8;
      this.burst(t, 0.03, a, 'bandpass', 2200 + Math.random() * 2800, 2.5, 0.001, pan);
    }
    if (!ore) return;
    // denting bijih: arpeggio naik, kristal dingin/tinggi, emas hangat
    const notes = ore === 'gold' ? [523.25, 659.25, 783.99, 1046.5] : [1318.5, 1567.98, 1975.5, 2637];
    const wave: OscillatorType = ore === 'gold' ? 'triangle' : 'sine';
    for (let i = 0; i < notes.length; i++) {
      const at = 0.12 + i * 0.075;
      this.tone(wave, notes[i], notes[i], at, 0.55, 0.075, 0.004);
      this.tone('sine', notes[i] * 2.01, notes[i] * 2.01, at, 0.3, 0.02, 0.004);
    }
  }

  // Langkah di anak tangga kayu/akar: kaki kiri/kanan bergantian, ketukan kayu bernada acak,
  // gesekan sepatu, dan sesekali derit anak tangga (tidak tiap langkah, agar tidak melelahkan).
  private stepFoot = 1;
  private stepSinceCreak = 0;
  // Ducking: ambience turun sebentar saat efek penting berbunyi agar transien tetap jelas.
  private duckMusic(level: number, hold: number): void {
    const ctx = this.ctx;
    const m = this.music;
    if (!ctx || !m) return;
    const t = ctx.currentTime;
    if (t - this.lastDuck < 0.06) return;
    this.lastDuck = t;
    const g = m.duck.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.setTargetAtTime(level, t, 0.015);
    g.setTargetAtTime(1, t + hold, 0.25);
  }

  // Game over: dentum berat, lonceng rendah inharmonis, lalu tiga nada turun yang muram.
  public playGameOver(): void {
    if (!this.ready()) return;
    this.duckMusic(0.25, 2.6);
    if (this.playSample('gameover', 0.9)) return;
    this.tone('sine', 90, 30, 0, 0.6, 0.34, 0.004);
    this.burst(0, 0.5, 0.2, 'lowpass', 220, 0.8, 0.004);
    const bell = 73.4;
    for (const [r, a, d] of [[1, 0.16, 2.8], [2.76, 0.07, 2.0], [5.4, 0.035, 1.3], [8.93, 0.015, 0.8]]) {
      this.tone('sine', bell * r, bell * r * 0.997, 0.08, d, a, 0.004);
    }
    const notes = [293.66, 261.63, 220];
    for (let i = 0; i < notes.length; i++) {
      this.tone('triangle', notes[i], notes[i] * 0.995, 0.9 + i * 0.42, 0.9, 0.07, 0.03);
    }
  }

  public playStep(): void {
    if (!this.ready()) return;
    this.stepFoot = -this.stepFoot;
    this.duckMusic(0.8, 0.12);
    const pan = this.stepFoot * 0.14;
    const v = (this.stepFoot > 0 ? 1 : 0.85) * (0.85 + Math.random() * 0.25);
    if (this.playSample('step', 0.9 * v, pan)) return;
    const p = 1 + (Math.random() - 0.5) * 0.16;
    this.tone('triangle', 210 * p, 118 * p, 0, 0.07, 0.15 * v, 0.002, pan);
    this.tone('sine', 95 * p, 60, 0, 0.08, 0.06 * v, 0.003, pan);
    this.burst(0.004, 0.06, 0.12 * v, 'bandpass', 650 + Math.random() * 500, 1.1, 0.003, pan);
    this.stepSinceCreak++;
    if (this.stepSinceCreak >= 3 && Math.random() < 0.5) {
      this.stepSinceCreak = 0;
      this.creak(0.03, 0.09 * v, pan);
    }
  }

  // Derit kayu: denyut stick-slip (sawtooth pelan) lewat bandpass sempit, nada melengkung.
  private creak(at: number, vol: number, pan = 0, len = 0.22, out?: AudioNode): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const nodes: AudioNode[] = [osc, f, g];
    osc.type = 'sawtooth';
    const f0 = 38 + Math.random() * 30;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.linearRampToValueAtTime(f0 * (1.4 + Math.random() * 0.6), t + len * 0.6);
    osc.frequency.linearRampToValueAtTime(f0 * 1.1, t + len);
    f.type = 'bandpass';
    f.frequency.value = 700 + Math.random() * 600;
    f.Q.value = 5;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + len * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(f).connect(g).connect(out ?? this.dest(ctx, pan, nodes));
    osc.start(t);
    osc.stop(t + len + 0.02);
    osc.onended = () => nodes.forEach((n) => n.disconnect());
  }

  public playWoodTap(volume = 0.6): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0) return;
    if (this.playSample('crate', 1.0 * volume)) return;
    this.playNoise(0.065, 0.45 * volume, 'bandpass', 640 + Math.random() * 220, 1.5);
    const ctx = this.unlock();
    if (!ctx || !this.masterGain) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(235, now);
    osc.frequency.exponentialRampToValueAtTime(108, now + 0.09);
    gain.gain.setValueAtTime(0.22 * volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }

  public playThud(): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0) return;
    if (this.playSample('fall', 0.9)) return;
    this.playNoise(0.28, 0.6, 'lowpass', 190, 0.75);
    const ctx = this.unlock();
    if (!ctx || !this.masterGain) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.24);
    gain.gain.setValueAtTime(0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.28);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }

  public playScrape(): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0) return;
    if (this.playSample('scrape', 0.8)) return;
    this.playNoise(0.22, 0.42, 'bandpass', 880, 0.85);
    this.playNoise(0.12, 0.32, 'lowpass', 290, 0.7);
  }

  // Geraman Cyclops: pita suara kasar (sawtooth rendah, nada goyah) lewat dua formant,
  // amplitudo bergetar tidak teratur, plus napas berat. Tiap geraman sedikit berbeda.
  public playGrowl(pan = 0, vol = 1): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const len = 1.5 + Math.random() * 0.4;
    if (!this.claimVoice(t, t + len)) return;
    this.duckMusic(0.65, len * 0.7);
    if (this.samples.has('growl')) {
      this.playSample('growl', 0.9 * vol, pan);
      return;
    }
    const osc = ctx.createOscillator();
    const f1 = ctx.createBiquadFilter();
    const f2 = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const nodes: AudioNode[] = [osc, f1, f2, g];
    osc.type = 'sawtooth';
    const base = 46 + Math.random() * 14;
    osc.frequency.setValueAtTime(base * 0.8, t);
    for (let i = 1; i <= 8; i++) osc.frequency.linearRampToValueAtTime(base * (0.85 + Math.random() * 0.35), t + (len * i) / 8);
    f1.type = 'bandpass';
    f1.frequency.value = 260 + Math.random() * 60;
    f1.Q.value = 3;
    f2.type = 'bandpass';
    f2.frequency.value = 620 + Math.random() * 120;
    f2.Q.value = 5;
    const v = 0.3 * vol;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.6, t + 0.25);
    for (let i = 1; i < 12; i++) g.gain.linearRampToValueAtTime(v * (0.45 + Math.random() * 0.55), t + 0.25 + ((len - 0.55) * i) / 12);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    const out = this.dest(ctx, pan, nodes);
    osc.connect(f1).connect(g);
    osc.connect(f2).connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + len + 0.02);
    osc.onended = () => nodes.forEach((n) => n.disconnect());
    // napas berat + dada rendah
    this.burst(0.05, len, 0.09 * vol, 'lowpass', 90, 0.9, 0.3, pan);
    this.burst(0.1, len * 0.8, 0.04 * vol, 'bandpass', 1400, 1.2, 0.3, pan);
  }

  // Peringatan Cyclops: hantaman disonan rendah (tritone) lalu geraman.
  public playCyclopsWarn(): void {
    if (!this.ready()) return;
    if (this.playSample('warn', 0.85)) {
      this.playGrowl(0, 0.6);
      return;
    }
    this.tone('sawtooth', 98, 92, 0, 0.6, 0.035, 0.01);
    this.tone('sawtooth', 138.6, 130, 0, 0.6, 0.03, 0.01);
    this.tone('sine', 49, 40, 0, 0.7, 0.1, 0.01);
    this.burst(0, 0.12, 0.12, 'bandpass', 1800, 1.2, 0.002);
    this.playGrowl(0, 1);
  }

  // vol 0..1 = bahaya: makin dekat lava, gemuruh makin panjang, cerah, dan bergelembung.
  // Lava ada di bawah, jadi tanpa panning (gelembung saja yang sedikit menyebar).
  public playLavaRumble(vol = 1): void {
    if (!this.ready()) return;
    const d = clamp(vol, 0, 1);
    if (this.playSample('lava_rumble', 0.3 + 0.55 * d)) return;
    const len = 1.1 + d * 1.0;
    // sub bergoyang pelan + gemuruh noise yang cutoff-nya naik bersama bahaya
    this.tone('sine', 44 + Math.random() * 6, 36, 0, len, 0.11 * (0.45 + 0.55 * d), 0.25);
    this.burst(0, len, 0.11 * (0.4 + 0.6 * d), 'lowpass', 110 + d * 260 + Math.random() * 40, 1.1, 0.2);
    // gelembung "blub": jumlah naik dengan bahaya
    const n = 1 + Math.round(d * 5);
    for (let i = 0; i < n; i++) {
      const at = 0.15 + Math.random() * (len - 0.4);
      const f = 150 + Math.random() * 160;
      const pan = (Math.random() - 0.5) * 0.6;
      this.tone('sine', f, f * 0.45, at, 0.09, 0.045 * (0.6 + 0.4 * d), 0.004, pan);
    }
    // desis panas hanya saat sangat dekat
    if (d > 0.6) this.burst(0.1, len * 0.8, 0.025 * (d - 0.4), 'highpass', 3500, 0.5, 0.3);
  }

  // Terbakar: desis menyambar, letupan kecil, lalu dentum rendah yang tenggelam.
  public playLavaBurn(): void {
    if (!this.ready()) return;
    this.duckMusic(0.45, 0.8);
    if (this.playSample('lava_burn', 0.9)) return;
    this.burst(0, 0.9, 0.17, 'highpass', 2600, 0.6, 0.01);
    this.burst(0, 0.5, 0.13, 'bandpass', 900, 0.9, 0.01);
    this.tone('sawtooth', 150, 40, 0, 0.45, 0.08, 0.005);
    this.tone('sine', 80, 30, 0, 0.7, 0.18, 0.005);
    this.burst(0.02, 0.8, 0.16, 'lowpass', 160, 0.9, 0.02);
    for (let i = 0; i < 6; i++) {
      const at = 0.05 + Math.random() * 0.6;
      this.burst(at, 0.02, 0.1 * (1 - i / 8), 'bandpass', 1500 + Math.random() * 3000, 3, 0.001, (Math.random() - 0.5) * 0.7);
    }
  }

  public playShatter(): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0) return;
    if (this.playSample('rock_break', 0.7)) return;
    this.playNoise(0.2, 0.55, 'highpass', 1400, 1.2);
    this.playWoodTap(0.5);
  }

  public playOilPickup(): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0) return;
    if (this.playSample('oil', 0.8)) return;
    const ctx = this.unlock();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const notes = [392, 523.25];
    for (let i = 0; i < notes.length; i++) {
      const start = now + i * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.2, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
      osc.connect(gain).connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.16);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
    }
  }

  public playAchievement(): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0) return;
    if (this.playSample('achieve', 0.7)) return;
    const ctx = this.unlock();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    for (let i = 0; i < notes.length; i++) {
      const start = now + i * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(notes[i], start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
      osc.connect(gain).connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.2);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
    }
  }

  // ===== Musik ambient: zona menaikkan nada/kecerahan, minyak rendah menurunkan cutoff =====
  public setMusicState(on: boolean, tier: number, oilFrac: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const vol = this.settings.muted ? 0 : getPrefs().musicVol;
    // Jangan menumpuk event otomasi tiap frame: perbarui hanya bila parameter berubah berarti.
    const oilQ = Math.round(clamp(oilFrac, 0, 1) * 50);
    // Derit kayu jauh sesekali (ikut volume musik): pohon raksasa yang hidup.
    if (on && vol > 0 && this.music && ctx.currentTime >= this.nextCreakAt) {
      const first = this.nextCreakAt === 0;
      this.nextCreakAt = ctx.currentTime + 3 + Math.random() * 5;
      if (!first) this.creak(0, 1.6 + Math.random() * 0.8, 0, 0.5 + Math.random() * 0.6, this.music.gain);
    }
    const sig = `${on ? 1 : 0}|${tier}|${oilQ}|${vol.toFixed(2)}`;
    if (sig === this.musicSig) return;
    this.musicSig = sig;
    const wantOn = on && vol > 0;
    if (wantOn && !this.music) this.buildMusic(ctx);
    const m = this.music;
    if (!m) return;
    const t = ctx.currentTime;
    const base = 55 * Math.pow(1.122, tier); // nada dasar naik tiap zona
    m.oscA.frequency.setTargetAtTime(base, t, 1.5);
    m.oscB.frequency.setTargetAtTime(base * 1.5 + 0.6 + tier * 0.4, t, 1.5);
    m.oscC.frequency.setTargetAtTime(base * 4.24, t, 2.0); // sekunda kecil di atas 2 oktaf: dengung ganjil
    m.windF.frequency.setTargetAtTime(380 + tier * 90, t, 2.0);
    const cutoff = (260 + tier * 140) * (0.35 + 0.65 * clamp(oilFrac, 0, 1));
    m.filter.frequency.setTargetAtTime(cutoff, t, 1.2);
    // fade out saat jeda/game over (on=false) atau musik dimatikan.
    m.gain.gain.setTargetAtTime(wantOn ? vol * 0.09 : 0, t, wantOn ? 1.0 : 0.5);
  }

  private buildMusic(ctx: AudioContext): void {
    try {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const duck = ctx.createGain();
      gain.connect(duck).connect(ctx.destination);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 300;
      filter.Q.value = 1.2;
      filter.connect(gain);
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      oscA.type = 'sine';
      oscB.type = 'sine';
      oscA.frequency.value = 55;
      oscB.frequency.value = 82.9;
      oscA.connect(filter);
      oscB.connect(filter);
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.11;
      lfoGain.gain.value = 70;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      oscB.type = 'triangle'; // harmonik atas agar terdengar di speaker HP
      // Angin: noise berulang lewat bandpass yang pusatnya bergoyang pelan.
      const wind = ctx.createBufferSource();
      wind.buffer = this.noiseBuf;
      wind.loop = true;
      const windF = ctx.createBiquadFilter();
      windF.type = 'bandpass';
      windF.frequency.value = 380;
      windF.Q.value = 1.4;
      const windG = ctx.createGain();
      windG.gain.value = 1.5;
      wind.connect(windF).connect(windG).connect(gain);
      const lfoW = ctx.createOscillator();
      const lfoWG = ctx.createGain();
      lfoW.frequency.value = 0.063;
      lfoWG.gain.value = 220;
      lfoW.connect(lfoWG).connect(windF.frequency);
      const lfoA = ctx.createOscillator();
      const lfoAG = ctx.createGain();
      lfoA.frequency.value = 0.17;
      lfoAG.gain.value = 0.9;
      lfoA.connect(lfoAG).connect(windG.gain);
      // Dengung tinggi samar
      const oscC = ctx.createOscillator();
      const cG = ctx.createGain();
      oscC.type = 'sine';
      oscC.frequency.value = 233;
      cG.gain.value = 0.12;
      oscC.connect(cG).connect(gain);
      oscA.start();
      oscB.start();
      oscC.start();
      lfo.start();
      wind.start();
      lfoW.start();
      lfoA.start();
      this.music = { oscA, oscB, filter, gain, lfo, oscC, windF, duck };
    } catch {
      this.music = null;
    }
  }

  // ===== Detak jantung: 60 BPM di minyak 20%, naik ke 110 BPM di 0% =====
  public tickHeartbeat(active: boolean, oilPct: number): void {
    if (!active || oilPct >= 20 || this.settings.muted || this.settings.sfxVolume <= 0) {
      this.hbBpm = 0;
      return;
    }
    const ctx = this.ctx;
    if (!ctx || !this.masterGain) return;
    this.hbBpm = 60 + (110 - 60) * clamp(1 - oilPct / 20, 0, 1);
    const now = ctx.currentTime;
    if (now < this.nextBeatAt) return;
    this.nextBeatAt = now + 60 / this.hbBpm;
    if (this.playSample('heartbeat', 0.8, 0, clamp(this.hbBpm / 70, 0.9, 1.6))) return;
    this.thump(ctx, now, 0.16);
    this.thump(ctx, now + 0.17, 0.1);
  }

  private thump(ctx: AudioContext, at: number, vol: number): void {
    if (!this.masterGain) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(70, at);
    o.frequency.exponentialRampToValueAtTime(38, at + 0.12);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.14);
    o.connect(g);
    g.connect(this.masterGain);
    o.start(at);
    o.stop(at + 0.16);
  }

  // Untuk uji: keadaan musik/heartbeat saat ini.
  public debugState(): { musicGain: number; hbBpm: number; music: boolean } {
    return { musicGain: this.music?.gain.gain.value ?? 0, hbBpm: this.hbBpm, music: this.music !== null };
  }

  public dispose(): void {
    this.music = null;
    this.hbBpm = 0;
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuf = null;
  }
}
