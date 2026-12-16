import { clamp } from './constants';
import type { AudioSettings } from './types';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private settings: AudioSettings;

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
        this.masterGain.connect(this.ctx.destination);
        this.syncGain();

        const buf = this.ctx.createBuffer(
          1,
          Math.floor(this.ctx.sampleRate * 0.8),
          this.ctx.sampleRate,
        );
        const channel = buf.getChannelData(0);
        for (let i = 0; i < channel.length; i++) {
          channel[i] = Math.random() * 2 - 1;
        }
        this.noiseBuf = buf;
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
    src.start(now, Math.random() * 0.2, dur + 0.05);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
      if (panner) panner.disconnect();
    };
  }

  public playStep(): void {
    this.playNoise(0.085, 0.36, 'lowpass', 520 + Math.random() * 340, 0.7);
  }

  public playWoodTap(volume = 0.6): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0) return;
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
    this.playNoise(0.22, 0.42, 'bandpass', 880, 0.85);
    this.playNoise(0.12, 0.32, 'lowpass', 290, 0.7);
  }

  public playGrowl(pan = 0, vol = 1): void {
    this.playNoise(1.5, 0.45 * vol, 'lowpass', 72, 0.85, pan);
    this.playNoise(1.1, 0.16 * vol, 'bandpass', 135, 2.8, pan);
  }

  public playCyclopsWarn(): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0) return;
    this.playGrowl();
    const ctx = this.unlock();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const start = now + i * 0.18;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(i === 0 ? 440 : 587, start);
      osc.frequency.exponentialRampToValueAtTime(i === 0 ? 330 : 415, start + 0.12);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
      osc.connect(gain).connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.15);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
    }
  }

  // vol 0..1: makin dekat lava, makin keras. Lava ada di bawah, jadi tanpa panning.
  public playLavaRumble(vol = 1): void {
    this.playNoise(0.55, 0.22 * vol, 'lowpass', 95 + Math.random() * 45, 1.4);
  }

  public playLavaBurn(): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0) return;
    this.playNoise(0.45, 0.52, 'bandpass', 1100, 0.7);
    this.playNoise(0.65, 0.48, 'lowpass', 140, 0.9);
    const ctx = this.unlock();
    if (!ctx || !this.masterGain) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.36);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }

  public playShatter(): void {
    this.playNoise(0.2, 0.55, 'highpass', 1400, 1.2);
    this.playWoodTap(0.5);
  }

  public playOilPickup(): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0) return;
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

  public dispose(): void {
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuf = null;
  }
}
