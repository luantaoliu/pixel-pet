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
        // A real purr is a ~25Hz rumble: a low carrier chopped by a slow tremolo
        this.voice(ctx, {
          type: 'triangle',
          pitch: [[0, 104], [0.5, 112], [0.95, 100]],
          duration: 0.95,
          gain: vol * 0.2,
          tremoloHz: 25,
          tremoloDepth: 0.85,
          attack: 0.12,
          release: 0.3,
          startTime: now,
        });
        break;
      case 'meow':
        // "Mi-aow": pitch rises then falls while the vowel closes (band-pass sweep fakes the formant)
        this.voice(ctx, {
          type: 'sawtooth',
          pitch: [[0, 540], [0.12, 780], [0.3, 700], [0.52, 470]],
          formant: [[0, 1500], [0.14, 2500], [0.34, 1700], [0.52, 900]],
          duration: 0.52,
          gain: vol * 0.22,
          attack: 0.035,
          release: 0.2,
          startTime: now,
        });
        break;
      case 'trill':
        // "Brrrp?": the rising, rolled greeting chirp
        this.voice(ctx, {
          type: 'triangle',
          pitch: [[0, 430], [0.26, 700]],
          formant: [[0, 1200], [0.26, 2100]],
          duration: 0.28,
          gain: vol * 0.24,
          tremoloHz: 30,
          tremoloDepth: 0.7,
          attack: 0.02,
          release: 0.1,
          startTime: now,
        });
        break;
      case 'chirp':
        // One tooth-click of a chatter burst
        this.noise(ctx, 0.018, vol * 0.14, now);
        this.tone(ctx, 'triangle', 1250, 880, 0.05, vol * 0.16, now);
        break;
      case 'hiss':
        this.noise(ctx, 0.42, vol * 0.3, now, 3200);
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

  /** Pitched voice with optional formant sweep (band-pass) and tremolo: meows, trills and purrs. */
  private voice(
    ctx: AudioContext,
    opts: {
      type: OscillatorType;
      /** [time (s), frequency (Hz)] breakpoints. */
      pitch: ReadonlyArray<readonly [number, number]>;
      formant?: ReadonlyArray<readonly [number, number]>;
      duration: number;
      gain: number;
      tremoloHz?: number;
      tremoloDepth?: number;
      attack: number;
      release: number;
      startTime: number;
    }
  ): void {
    const { startTime, duration } = opts;
    const endTime = startTime + duration;
    const osc = ctx.createOscillator();
    osc.type = opts.type;
    osc.frequency.setValueAtTime(opts.pitch[0][1], startTime);
    for (const [t, f] of opts.pitch.slice(1)) {
      osc.frequency.linearRampToValueAtTime(f, startTime + t);
    }

    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, startTime);
    envelope.gain.linearRampToValueAtTime(opts.gain, startTime + opts.attack);
    envelope.gain.setValueAtTime(opts.gain, Math.max(startTime + opts.attack, endTime - opts.release));
    envelope.gain.exponentialRampToValueAtTime(0.0001, endTime);

    let tail: AudioNode = osc;
    if (opts.formant?.length) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 3.2;
      filter.frequency.setValueAtTime(opts.formant[0][1], startTime);
      for (const [t, f] of opts.formant.slice(1)) {
        filter.frequency.linearRampToValueAtTime(f, startTime + t);
      }
      tail.connect(filter);
      tail = filter;
    }

    let lfo: OscillatorNode | null = null;
    if (opts.tremoloHz) {
      const depth = opts.tremoloDepth ?? 0.5;
      const chop = ctx.createGain();
      chop.gain.value = 1 - depth / 2;
      lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = opts.tremoloHz;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = depth / 2;
      lfo.connect(lfoDepth);
      lfoDepth.connect(chop.gain);
      tail.connect(chop);
      tail = chop;
    }

    tail.connect(envelope);
    envelope.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(endTime + 0.02);
    if (lfo) {
      lfo.start(startTime);
      lfo.stop(endTime + 0.02);
    }
  }

  private noise(
    ctx: AudioContext,
    duration: number,
    gainPeak: number,
    startTime: number,
    highpassHz?: number
  ): void {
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

    if (highpassHz) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = highpassHz;
      src.connect(filter);
      filter.connect(gain);
    } else {
      src.connect(gain);
    }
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
