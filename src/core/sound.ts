import type { SoundEffectName } from '../types';
import { clamp } from './spring';

/**
 * Zero-asset procedural 8-bit / cozy sound synthesizer built on Web Audio API.
 * Disabled by default; safely degrades to a no-op in SSR or browsers without AudioContext.
 */
export class SoundEngine {
  enabled: boolean;
  volume: number;
  private ctx: AudioContext | null = null;

  constructor(enabled = false, volume = 0.32) {
    this.enabled = enabled;
    this.volume = clamp(volume, 0, 1);
  }

  configure(enabled: boolean, volume?: number): void {
    this.enabled = enabled;
    if (volume != null) {
      this.volume = clamp(volume, 0, 1);
    }
  }

  play(name: SoundEffectName, intensity = 1): void {
    if (!this.enabled || this.volume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const vol = this.volume * clamp(intensity, 0.3, 1.4);

    switch (name) {
      case 'boing':
        this.tone(ctx, 'sine', 340, 620, 0.11, vol * 0.28, now);
        break;
      case 'swat':
        this.noise(ctx, 0.06, vol * 0.35, now);
        this.tone(ctx, 'triangle', 520, 180, 0.09, vol * 0.24, now);
        break;
      case 'land':
        this.tone(ctx, 'sine', 150, 58, 0.09, vol * 0.32, now);
        break;
      case 'crunch':
        this.noise(ctx, 0.045, vol * 0.25, now);
        this.tone(ctx, 'square', 280, 190, 0.04, vol * 0.12, now);
        break;
      case 'purr':
        this.tone(ctx, 'sine', 118, 132, 0.18, vol * 0.12, now);
        break;
      case 'startle':
        this.tone(ctx, 'square', 460, 820, 0.08, vol * 0.16, now);
        break;
      case 'angry':
        this.noise(ctx, 0.11, vol * 0.28, now);
        this.tone(ctx, 'sawtooth', 260, 160, 0.12, vol * 0.14, now);
        break;
      case 'celebrate':
        this.tone(ctx, 'triangle', 523, 523, 0.08, vol * 0.22, now);
        this.tone(ctx, 'triangle', 659, 659, 0.08, vol * 0.22, now + 0.08);
        this.tone(ctx, 'triangle', 784, 988, 0.16, vol * 0.24, now + 0.16);
        break;
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;

    try {
      if (!this.ctx) {
        this.ctx = new AudioCtor();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => undefined);
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(
    ctx: AudioContext,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    gainPeak: number,
    startTime: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  private noise(ctx: AudioContext, duration: number, gainPeak: number, startTime: number): void {
    const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(startTime);
  }

  destroy(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}
