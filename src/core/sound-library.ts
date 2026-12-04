import type { SoundRecipe } from '../types';

/**
 * Sounds every species gets: the physical ones (a bounce, a thump, a crunch, a footstep) and a
 * few plain reactions. Anything with a recognizable animal voice lives with the species instead
 * (`species.voice`, e.g. `felineVoice`), which may also replace or silence any of these.
 */
export const GENERIC_SOUNDS: Readonly<Record<string, SoundRecipe>> = {
  boing(s, vol) {
    const f = s.vary(340, 0.06);
    s.tone({ from: f, to: f * 1.82, duration: 0.11, gain: vol * 0.28 });
  },
  swat(s, vol) {
    s.noise({ duration: 0.06, gain: vol * 0.3, filter: 'bandpass', freq: s.vary(1900, 0.15), q: 0.8 });
    s.tone({ type: 'triangle', from: s.vary(520, 0.08), to: 180, duration: 0.09, gain: vol * 0.24 });
  },
  land(s, vol) {
    s.tone({ from: s.vary(150, 0.08), to: 58, duration: 0.09, gain: vol * 0.3 });
    s.noise({ duration: 0.05, gain: vol * 0.12, filter: 'lowpass', freq: 420 });
  },
  step(s, vol) {
    // A soft paw pat: barely there at a stroll, a proper thump at a gallop
    s.noise({ duration: 0.03, gain: vol * 0.6, filter: 'lowpass', freq: s.vary(520, 0.25), attack: 0.004 });
  },
  crunch(s, vol) {
    s.noise({ duration: 0.04, gain: vol * 0.24, filter: 'highpass', freq: s.vary(1500, 0.2) });
    s.noise({ duration: 0.03, gain: vol * 0.16, filter: 'highpass', freq: 2400, delay: 0.055 });
    s.tone({ type: 'square', from: s.vary(280, 0.1), to: 190, duration: 0.04, gain: vol * 0.1 });
  },
  lick(s, vol) {
    // Tiny wet "tk"
    s.noise({ duration: 0.022, gain: vol * 0.16, filter: 'bandpass', freq: s.vary(2600, 0.2), q: 2.5 });
    s.tone({ from: s.vary(900, 0.15), to: 560, duration: 0.03, gain: vol * 0.1 });
  },
  startle(s, vol) {
    // A plain surprised blip (species with a voice replace it with a yelp of their own)
    const f = s.vary(540, 0.08);
    s.tone({ type: 'triangle', from: f, to: f * 1.8, duration: 0.1, gain: vol * 0.3 });
  },
  angry(s, vol) {
    // A plain cross buzz
    s.tone({ type: 'sawtooth', from: s.vary(230, 0.06), to: 120, duration: 0.22, gain: vol * 0.16 });
    s.noise({ duration: 0.16, gain: vol * 0.1, filter: 'bandpass', freq: 1800, q: 0.8, attack: 0.02 });
  },
  growl(s, vol) {
    // Low warning rumble
    const f = s.vary(92, 0.08);
    const d = s.vary(0.6, 0.12);
    s.voice({
      type: 'sawtooth',
      pitch: [[0, f], [d * 0.6, f * 1.12], [d, f * 0.94]],
      formants: [{ sweep: [[0, 380], [d, 520]], q: 1.2, gain: 1 }],
      duration: d,
      gain: vol * 0.13,
      attack: 0.09,
      release: 0.2,
      tremolo: [s.vary(23, 0.1), 0.6],
      breath: 0.06,
    });
  },
  yawn(s, vol) {
    // Breathy "aaah-oh": mostly air, with a faint falling voice inside
    const d = s.vary(0.95, 0.1);
    s.noise({
      duration: d,
      gain: vol * 0.11,
      filter: 'bandpass',
      freq: [[0, 650], [d * 0.4, 1150], [d, 520]],
      q: 1.4,
      attack: d * 0.35,
    });
    const f = s.vary(430, 0.08);
    s.voice({
      type: 'triangle',
      pitch: [[0, f], [d * 0.35, f * 1.12], [d, f * 0.68]],
      formants: [{ sweep: [[0, 700], [d * 0.4, 1100], [d, 560]], q: 2, gain: 1 }],
      duration: d,
      gain: vol * 0.11,
      attack: d * 0.3,
      release: d * 0.45,
    });
  },
  sneeze(s, vol) {
    // "Tchoo": a sharp burst of air and a tiny squeak
    s.noise({ duration: 0.09, gain: vol * 0.3, filter: 'highpass', freq: 1900, attack: 0.004 });
    s.tone({ type: 'triangle', from: s.vary(1500, 0.1), to: 700, duration: 0.07, gain: vol * 0.12, delay: 0.01 });
  },
  celebrate(s, vol) {
    s.tone({ type: 'triangle', from: 523, duration: 0.08, gain: vol * 0.22 });
    s.tone({ type: 'triangle', from: 659, duration: 0.08, gain: vol * 0.22, delay: 0.08 });
    s.tone({ type: 'triangle', from: 784, to: 988, duration: 0.16, gain: vol * 0.24, delay: 0.16 });
  },
};

/**
 * Cues the core plays at certain moments. They are silent unless a species' voice answers them —
 * except the ones mapped here to a generic sound.
 */
export const DEFAULT_CUES: Readonly<Record<string, string>> = {
  warn: 'growl',
};
