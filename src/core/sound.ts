import type { PetVoice, SoundEffectName, SoundRecipe, SoundSynth } from '../types';
import { DEFAULT_CUES, GENERIC_SOUNDS } from './sound-library';
import { clamp } from './spring';

/**
 * Zero-asset procedural sound synthesizer built on the Web Audio API.
 * Disabled by default; safely degrades to a no-op in SSR or browsers without AudioContext.
 *
 * The engine itself only knows how to make sound (tones, noise bursts, formant voices, a purr
 * loop) and ships the species-neutral effects in `sound-library.ts`. What an animal *sounds
 * like* is its `voice`: recipes built from the same blocks, handed in with `setVoice()`.
 * Everything is synthesized on the fly, so no two calls are identical. Voices are placed in the
 * stereo field at the pet's position and run through a gentle limiter so overlaps never clip.
 */

type Breakpoints = ReadonlyArray<readonly [time: number, value: number]>;

interface VoiceOptions {
  type: OscillatorType;
  /** [time (s), frequency (Hz)] breakpoints. */
  pitch: Breakpoints;
  /** Up to two band-pass "formants" sweeping over time: what turns a buzz into a vowel. */
  formants?: ReadonlyArray<{ sweep: Breakpoints; q: number; gain: number }>;
  duration: number;
  gain: number;
  attack: number;
  release: number;
  /** Pitch wobble: [rate (Hz), depth (fraction of pitch)]. */
  vibrato?: readonly [number, number];
  /** Amplitude chop: [rate (Hz), depth 0..1] (trills, growls). */
  tremolo?: readonly [number, number];
  /** Breathy noise mixed under the voice (0..1 of the voice gain). */
  breath?: number;
  startTime: number;
}

interface NoiseOptions {
  duration: number;
  gain: number;
  filter?: BiquadFilterType;
  /** Fixed cutoff/center or a sweep. */
  freq?: number | Breakpoints;
  q?: number;
  attack?: number;
  startTime: number;
}

/** Low-priority sounds are dropped first when a lot is already playing. */
const BACKGROUND: ReadonlySet<SoundEffectName> = new Set(['step', 'lick']);
const MAX_VOICES = 10;
/** Make-up gain for what the equal-power panner and the limiter take away. */
const BUS_GAIN = 2.2;
/** The purr is a soft background rumble that sits well under a meow. */
const PURR_GAIN = 0.05;

export class SoundEngine {
  enabled: boolean;
  volume: number;
  /** Where the pet is in the stereo field (-1 far left .. 1 far right); the host updates it as the pet moves. */
  pan = 0;

  private ctx: BaseAudioContext | null = null;
  private ownsContext = false;
  private bus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private voices = 0;
  private purr: { level: GainNode; stop: (at: number) => void } | null = null;
  private purrWanted = 0;
  private purrKickUntil = 0;
  private purrKickLevel = 0;
  private voiceBank: PetVoice | null = null;

  constructor(enabled = false, volume = 0.32, private readonly random: () => number = Math.random) {
    this.enabled = enabled;
    this.volume = clamp(volume, 0, 1);
  }

  configure(enabled: boolean, volume?: number): void {
    this.enabled = enabled;
    if (volume != null) {
      this.volume = clamp(volume, 0, 1);
    }
    if (this.bus && this.ctx) this.bus.gain.setTargetAtTime(this.volume * BUS_GAIN, this.ctx.currentTime, 0.03);
    if (!enabled) this.setPurr(0);
  }

  /** Renders into a caller-supplied context (offline rendering, tests, a host app's shared context). */
  useContext(ctx: BaseAudioContext): void {
    this.teardown();
    this.ctx = ctx;
    this.ownsContext = false;
  }

  /** The current species' voice: its own sounds, plus what it answers the core's cues with. */
  setVoice(voice: PetVoice | null | undefined): void {
    this.voiceBank = voice ?? null;
  }

  /**
   * Whether `name` would make a sound right now (a species recipe, a generic effect, or an
   * alias / cue that leads to one).
   */
  canPlay(name: SoundEffectName): boolean {
    return this.resolve(name) !== null;
  }

  play(name: SoundEffectName, intensity = 1): void {
    if (!this.enabled || this.volume <= 0) return;
    const sound = this.resolve(name);
    if (!sound) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.reapPurr(ctx);
    if (this.voices >= (BACKGROUND.has(sound.name) ? MAX_VOICES - 4 : MAX_VOICES)) return;

    const vol = clamp(intensity, 0.2, 1.5);
    if (sound.recipe) sound.recipe(this.synth(ctx, ctx.currentTime), vol);
    else this.kickPurr(vol);
  }

  /**
   * Follows the species' voice (recipes, aliases, silences), then the default cues, down to
   * something that can be synthesized. `recipe: null` stands for the built-in purr loop.
   */
  private resolve(name: SoundEffectName): { name: string; recipe: SoundRecipe | null } | null {
    let current: string = name;
    for (let hop = 0; hop < 5; hop++) {
      const voice = this.voiceBank;
      if (voice && Object.prototype.hasOwnProperty.call(voice, current)) {
        const entry = voice[current];
        if (entry === null) return null;
        if (typeof entry === 'function') return { name: current, recipe: entry };
        current = entry;
        continue;
      }
      if (current === 'purr') return { name: current, recipe: null };
      const generic = Object.prototype.hasOwnProperty.call(GENERIC_SOUNDS, current) ? GENERIC_SOUNDS[current] : null;
      if (generic) return { name: current, recipe: generic };
      const cue = Object.prototype.hasOwnProperty.call(DEFAULT_CUES, current) ? DEFAULT_CUES[current] : null;
      if (!cue) return null;
      current = cue;
    }
    return null;
  }

  /** The building blocks a recipe works with, bound to this moment on the audio clock. */
  private synth(ctx: BaseAudioContext, now: number): SoundSynth {
    return {
      random: () => this.random(),
      vary: (center, spread) => center * (1 + (this.random() * 2 - 1) * spread),
      tone: o => this.tone(ctx, o.type ?? 'sine', o.from, o.to ?? o.from, o.duration, o.gain, now + (o.delay ?? 0)),
      noise: o => this.noise(ctx, { ...o, startTime: now + (o.delay ?? 0) }),
      voice: o => this.voice(ctx, { ...o, startTime: now + (o.delay ?? 0) }),
    };
  }

  /**
   * Continuous purr level (0 = silent .. 1 = full rumble). Call it every frame while the pet is
   * content; the loop starts, follows the level and fades out on its own.
   */
  setPurr(level: number): void {
    this.purrWanted = this.enabled && this.volume > 0 ? clamp(level, 0, 1) : 0;
    const ctx = this.ctx;
    const now = ctx ? ctx.currentTime : 0;
    const kick = now < this.purrKickUntil ? this.purrKickLevel : 0;
    const target = Math.max(this.purrWanted, kick);

    if (target > 0.02) {
      const live = this.ensureContext();
      if (!live) return;
      if (!this.purr) this.purr = this.startPurr(live);
      this.purr.level.gain.cancelScheduledValues(live.currentTime);
      this.purr.level.gain.setTargetAtTime(target * PURR_GAIN, live.currentTime, 0.09);
    } else if (this.purr && ctx) {
      this.purr.level.gain.setTargetAtTime(0, now, 0.12);
      this.purr.stop(now + 0.7);
      this.purr = null;
    }
  }

  destroy(): void {
    this.teardown();
  }

  // ---------------------------------------------------------------------------
  // Graph plumbing
  // ---------------------------------------------------------------------------

  private teardown(): void {
    if (this.purr && this.ctx) this.purr.stop(this.ctx.currentTime);
    this.purr = null;
    if (this.ctx && this.ownsContext) {
      const closable = this.ctx as AudioContext;
      if (typeof closable.close === 'function') void closable.close().catch(() => undefined);
    }
    this.ctx = null;
    this.bus = null;
    this.noiseBuffer = null;
    this.voices = 0;
  }

  private ensureContext(): BaseAudioContext | null {
    if (!this.ctx) {
      if (typeof window === 'undefined') return null;
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      try {
        this.ctx = new AudioCtor();
        this.ownsContext = true;
      } catch {
        return null;
      }
    }
    const live = this.ctx as AudioContext;
    if (live.state === 'suspended' && typeof live.resume === 'function') {
      void live.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  /** Master bus: volume -> soft limiter -> speakers (so stacked sounds duck instead of clipping). */
  private output(ctx: BaseAudioContext): GainNode {
    if (this.bus) return this.bus;
    const bus = ctx.createGain();
    bus.gain.value = this.volume * BUS_GAIN;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.knee.value = 10;
    limiter.ratio.value = 5;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.14;
    bus.connect(limiter);
    limiter.connect(ctx.destination);
    this.bus = bus;
    return bus;
  }

  /** A voice's own output, panned to wherever the pet is right now. */
  private channel(ctx: BaseAudioContext): AudioNode {
    const bus = this.output(ctx);
    if (typeof ctx.createStereoPanner !== 'function') return bus;
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(this.pan, -1, 1);
    panner.connect(bus);
    return panner;
  }

  private track(source: AudioScheduledSourceNode): void {
    this.voices++;
    source.onended = () => {
      this.voices = Math.max(0, this.voices - 1);
    };
  }

  private noiseSource(ctx: BaseAudioContext, loop = false): AudioBufferSourceNode {
    if (!this.noiseBuffer) {
      const length = Math.floor(ctx.sampleRate * 1.5);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = this.random() * 2 - 1;
      this.noiseBuffer = buffer;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = loop;
    return src;
  }

  private sweep(param: AudioParam, points: Breakpoints, startTime: number): void {
    param.setValueAtTime(points[0][1], startTime);
    for (let i = 1; i < points.length; i++) {
      param.linearRampToValueAtTime(points[i][1], startTime + points[i][0]);
    }
  }

  // ---------------------------------------------------------------------------
  // Building blocks
  // ---------------------------------------------------------------------------

  private tone(
    ctx: BaseAudioContext,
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
    gain.connect(this.channel(ctx));
    this.track(osc);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  private noise(ctx: BaseAudioContext, opts: NoiseOptions): void {
    const { startTime, duration } = opts;
    const src = this.noiseSource(ctx);
    const gain = ctx.createGain();
    const attack = Math.min(opts.attack ?? 0.002, duration * 0.6);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(opts.gain, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    let tail: AudioNode = src;
    if (opts.filter && opts.freq !== undefined) {
      const filter = ctx.createBiquadFilter();
      filter.type = opts.filter;
      filter.Q.value = opts.q ?? 0.7;
      if (typeof opts.freq === 'number') filter.frequency.value = opts.freq;
      else this.sweep(filter.frequency, opts.freq, startTime);
      tail.connect(filter);
      tail = filter;
    }
    tail.connect(gain);
    gain.connect(this.channel(ctx));
    this.track(src);
    // Random offset into the shared buffer so repeated bursts never sound identical
    src.start(startTime, this.random() * 1.2, duration + 0.02);
  }

  /** Pitched voice with formant sweeps, vibrato, tremolo and breath: meows, squeaks, growls. */
  private voice(ctx: BaseAudioContext, opts: VoiceOptions): void {
    const { startTime, duration } = opts;
    const endTime = startTime + duration;
    const extras: AudioScheduledSourceNode[] = [];

    const osc = ctx.createOscillator();
    osc.type = opts.type;
    this.sweep(osc.frequency, opts.pitch, startTime);
    if (opts.vibrato) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = opts.vibrato[0];
      const depth = ctx.createGain();
      depth.gain.value = opts.pitch[0][1] * opts.vibrato[1];
      lfo.connect(depth);
      depth.connect(osc.frequency);
      extras.push(lfo);
    }

    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, startTime);
    envelope.gain.linearRampToValueAtTime(opts.gain, startTime + opts.attack);
    envelope.gain.setValueAtTime(opts.gain, Math.max(startTime + opts.attack, endTime - opts.release));
    envelope.gain.exponentialRampToValueAtTime(0.0001, endTime);

    // Formants run in parallel and are summed (a buzz through two moving band-passes ~ a vowel)
    const mix = ctx.createGain();
    if (opts.formants?.length) {
      for (const formant of opts.formants) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = formant.q;
        this.sweep(filter.frequency, formant.sweep, startTime);
        const level = ctx.createGain();
        level.gain.value = formant.gain;
        osc.connect(filter);
        filter.connect(level);
        level.connect(mix);
      }
    } else {
      osc.connect(mix);
    }

    if (opts.breath) {
      const air = this.noiseSource(ctx);
      const airFilter = ctx.createBiquadFilter();
      airFilter.type = 'bandpass';
      airFilter.frequency.value = 3000;
      airFilter.Q.value = 0.8;
      const airLevel = ctx.createGain();
      airLevel.gain.value = opts.breath;
      air.connect(airFilter);
      airFilter.connect(airLevel);
      airLevel.connect(mix);
      air.start(startTime, this.random(), duration + 0.02);
    }

    let tail: AudioNode = mix;
    if (opts.tremolo) {
      const [rate, depth] = opts.tremolo;
      const chop = ctx.createGain();
      chop.gain.value = 1 - depth / 2;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = depth / 2;
      lfo.connect(lfoDepth);
      lfoDepth.connect(chop.gain);
      tail.connect(chop);
      tail = chop;
      extras.push(lfo);
    }

    tail.connect(envelope);
    envelope.connect(this.channel(ctx));
    this.track(osc);
    osc.start(startTime);
    osc.stop(endTime + 0.02);
    for (const extra of extras) {
      extra.start(startTime);
      extra.stop(endTime + 0.02);
    }
  }

  /** One-off purr: nudges the continuous loop on for about a second (no stacking with `setPurr`). */
  private kickPurr(level: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.purrKickLevel = clamp(level, 0.2, 1);
    this.purrKickUntil = ctx.currentTime + 1.0;
    if (!this.purr) this.purr = this.startPurr(ctx);
    const gain = this.purr.level.gain;
    gain.cancelScheduledValues(ctx.currentTime);
    gain.setTargetAtTime(Math.max(this.purrWanted, this.purrKickLevel) * PURR_GAIN, ctx.currentTime, 0.09);
    // Dies away by itself afterwards, even if nobody is driving setPurr() every frame
    if (this.purrWanted <= 0.02) gain.setTargetAtTime(0, this.purrKickUntil, 0.14);
  }

  /** Stops a purr loop that has faded out and is no longer wanted. */
  private reapPurr(ctx: BaseAudioContext): void {
    if (this.purr && this.purrWanted <= 0.02 && ctx.currentTime > this.purrKickUntil + 0.9) {
      this.purr.stop(ctx.currentTime);
      this.purr = null;
    }
  }

  /**
   * The purr loop: a ~26Hz pulse train (so it rumbles even on small speakers, through its
   * harmonics) plus breath noise chopped at the same rate, swelling and easing like breathing.
   */
  private startPurr(ctx: BaseAudioContext): { level: GainNode; stop: (at: number) => void } {
    const now = ctx.currentTime;
    const level = ctx.createGain();
    level.gain.value = 0;
    level.connect(this.channel(ctx));

    // Everything below feeds `swell`, which breathes in and out
    const swell = ctx.createGain();
    swell.gain.value = 0.75;
    swell.connect(level);

    const pulse = ctx.createOscillator();
    pulse.type = 'sawtooth';
    pulse.frequency.value = 25 + this.random() * 3;
    const rumble = ctx.createBiquadFilter();
    rumble.type = 'lowpass';
    rumble.frequency.value = 260;
    rumble.Q.value = 0.8;
    pulse.connect(rumble);
    rumble.connect(swell);

    // Breath: band-passed noise whose loudness is driven by the very same pulses
    const air = this.noiseSource(ctx, true);
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'bandpass';
    airFilter.frequency.value = 480;
    airFilter.Q.value = 0.9;
    const airChop = ctx.createGain();
    airChop.gain.value = 0.22;
    const chopDepth = ctx.createGain();
    chopDepth.gain.value = 0.22;
    pulse.connect(chopDepth);
    chopDepth.connect(airChop.gain);
    air.connect(airFilter);
    airFilter.connect(airChop);
    airChop.connect(swell);

    // In... and out: slightly faster, lighter pulses on the inhale
    const breath = ctx.createOscillator();
    breath.frequency.value = 0.42 + this.random() * 0.1;
    const breathPitch = ctx.createGain();
    breathPitch.gain.value = 1.6;
    breath.connect(breathPitch);
    breathPitch.connect(pulse.frequency);
    const breathSwell = ctx.createGain();
    breathSwell.gain.value = 0.25;
    breath.connect(breathSwell);
    breathSwell.connect(swell.gain);

    this.track(pulse);
    pulse.start(now);
    air.start(now, this.random());
    breath.start(now);
    return {
      level,
      stop: at => {
        pulse.stop(at);
        air.stop(at);
        breath.stop(at);
      },
    };
  }
}
