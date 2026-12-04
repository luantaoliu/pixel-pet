import type { ActivityTag, EyeState, PetActivity } from '../types';
import { clamp, randomRange } from './spring';

export type AttentionTarget = 'none' | 'cursor' | 'prop' | 'peer' | 'typing' | 'point';
export type EarSide = 'front' | 'back' | 'both';

/** Everything the gaze needs to know about this instant. */
export interface GazeInput {
  now: number;
  activity: PetActivity;
  tags: ReadonlySet<ActivityTag>;
  grounded: boolean;
  /** Feet position and facing on the stage. */
  x: number;
  facing: -1 | 1;
  /** Eye-level point of the head on the stage. */
  head: { x: number; y: number };
  pointer: { x: number | null; y: number | null };
  /** The toy it is busy with, if any (stage position of its middle). */
  prop: { x: number; y: number } | null;
  /** Mid-pounce at the cursor: keep watching it through the wind-up and the leap. */
  stalkingCursor: boolean;
  /** 0..1 — the more wired it is, the more its ears twitch. */
  arousal: number;
}

/**
 * What the pet notices and where it looks: attention, gaze, pupils, eyelids and ear tips.
 *
 * It knows nothing about species or behaviors — the brain feeds it the situation
 * (`GazeInput`) and reads back a continuous `EyeState` plus which ear is flicking.
 */
export class PetSenses {
  /** Smoothed eye state rendered on open-eyed poses. */
  readonly eyes: EyeState = { lookX: 0, lookY: 0, dilation: 0.4, lid: 0 };
  /** What currently holds its gaze. */
  attention: AttentionTarget = 'none';

  /** Legacy discrete horizontal gaze (-1 / 0 / 1 in sprite space). */
  private lookOffset = 0;
  private lookTargetX = 0;
  private lookTargetY = 0;
  private gazeHold: { x: number; y: number | null; until: number } | null = null;

  private cursorInterest = 0;
  private cursorHabituation = 0;
  private cursorWatching = false;
  private typingTargetX: number | null = null;
  private typingGazeUntil = 0;
  private peerX: number | null = null;

  private idleGlanceDir: -1 | 0 | 1 = 0;
  private idleGlanceY = 0;
  private nextIdleGlanceAt: number;

  private nextBlinkAt: number;
  private blinkUntil = 0;
  private blinkStartAt = -Infinity;
  private slowBlinkStartAt = -Infinity;
  private lidBase = 0;

  private earFlickSide: EarSide = 'back';
  private earFlickUntil = 0;
  private earFlickAgainAt = 0;
  private nextEarFlickAt: number;

  constructor(now: number) {
    this.nextBlinkAt = now + randomRange(2200, 5000);
    this.nextIdleGlanceAt = now + randomRange(3200, 6200);
    this.nextEarFlickAt = now + randomRange(2500, 6000);
  }

  get gaze(): number {
    return this.lookOffset;
  }

  /** The cursor or a toy has its undivided attention. */
  get focused(): boolean {
    return this.attention === 'cursor' || this.attention === 'prop';
  }

  // ---------------------------------------------------------------------------
  // Things that happen to it
  // ---------------------------------------------------------------------------

  /** Movement nearby is interesting; `amount` (0..1) already accounts for how much and how close. */
  noticeMotion(amount: number): void {
    this.cursorInterest = clamp(this.cursorInterest + amount, 0, 1);
  }

  /** Holds the gaze on a stage-space point until `until` (a behavior asked for it). */
  holdGaze(x: number, y: number | null, until: number): void {
    this.gazeHold = { x, y, until };
  }

  releaseGaze(): void {
    this.gazeHold = null;
  }

  /** Someone is typing over there: glance at it for a while. */
  watchTyping(x: number, until: number): void {
    this.typingTargetX = x;
    this.typingGazeUntil = until;
  }

  /** Another pet is at stage x (looked at while greeting it). */
  notePeer(x: number): void {
    this.peerX = x;
  }

  /** The affectionate slow blink. */
  startSlowBlink(now: number): void {
    this.slowBlinkStartAt = now;
  }

  /** Swivels an ear tip for a moment (toward a sound, or just because). */
  flickEar(side: EarSide, now: number, twice = false): void {
    this.earFlickSide = side;
    this.earFlickUntil = now + randomRange(110, 170);
    this.earFlickAgainAt = twice ? this.earFlickUntil + 130 : 0;
  }

  // ---------------------------------------------------------------------------
  // Read-outs
  // ---------------------------------------------------------------------------

  /** True for the few frames of an ordinary blink (eye-less sprites swap to a blink frame). */
  blinking(now: number): boolean {
    return now < this.blinkUntil;
  }

  /** Which ear tip is flicked outward right now, if any. */
  earFlick(now: number): EarSide | null {
    return now < this.earFlickUntil ? this.earFlickSide : null;
  }

  // ---------------------------------------------------------------------------
  // Per-frame
  // ---------------------------------------------------------------------------

  /** Fast-fading perception: interest in the cursor wears off, and so does being bored of it. */
  decay(dt: number): void {
    this.cursorInterest *= Math.pow(0.5, dt / 1.5);
    const watching = this.cursorWatching && this.attention === 'cursor';
    this.cursorHabituation = clamp(this.cursorHabituation + (watching ? dt * 0.14 : -dt * 0.035), 0, 0.9);
  }

  /**
   * Decides where to look, and schedules blinks and idle ear flicks.
   * Returns true on the frame a fluttering cursor first catches its attention.
   */
  observe(input: GazeInput): boolean {
    const { now } = input;
    const noticedCursor = this.updateGaze(input);

    if (now >= this.nextBlinkAt) {
      this.blinkUntil = now + 135;
      this.blinkStartAt = now;
      // Now and then a quick double blink
      this.nextBlinkAt = now + (Math.random() < 0.16 ? 300 : randomRange(2600, 5600));
    }

    // Ears never quite rest: random flicks (rarer in deep sleep), plus the second half of a double flick
    if (this.earFlickAgainAt && now >= this.earFlickAgainAt) {
      this.earFlickAgainAt = 0;
      this.earFlickUntil = now + 120;
    }
    if (now >= this.nextEarFlickAt) {
      const resting = input.tags.has('deep-rest');
      this.nextEarFlickAt = now + randomRange(3200, 9000) * (resting ? 2.2 : 1) * (1 - input.arousal * 0.5);
      const roll = Math.random();
      this.flickEar(roll < 0.55 ? 'back' : roll < 0.85 ? 'front' : 'both', now, Math.random() < 0.3);
    }
    return noticedCursor;
  }

  /** Eases gaze, pupils and eyelids toward what the current state calls for. */
  updateEyes(dt: number, now: number, dilation: number, restingLid: number): void {
    const gazeEase = 1 - Math.exp(-dt * 15);
    this.eyes.lookX += (this.lookTargetX - this.eyes.lookX) * gazeEase;
    this.eyes.lookY += (this.lookTargetY - this.eyes.lookY) * gazeEase;
    this.eyes.dilation += (dilation - this.eyes.dilation) * (1 - Math.exp(-dt * 7));
    this.lidBase += (restingLid - this.lidBase) * (1 - Math.exp(-dt * 5));

    let lid = this.lidBase;
    const blinkT = now - this.blinkStartAt;
    if (blinkT >= 0 && blinkT < 170) {
      lid = Math.max(lid, blinkT < 60 ? blinkT / 60 : blinkT < 95 ? 1 : 1 - (blinkT - 95) / 75);
    }
    const slowT = now - this.slowBlinkStartAt;
    if (slowT >= 0 && slowT < 1500) {
      lid = Math.max(lid, slowT < 400 ? slowT / 400 : slowT < 880 ? 1 : 1 - (slowT - 880) / 620);
    }
    this.eyes.lid = clamp(lid, 0, 1);
  }

  /** Looks at a stage-space point: sets both the legacy discrete gaze and the smooth 2D eye target. */
  private lookToward(input: GazeInput, x: number, y: number | null, deadZone: number, attention: AttentionTarget): void {
    const dx = x - input.x;
    const worldDir = Math.abs(dx) < deadZone ? 0 : Math.sign(dx);
    this.lookOffset = input.facing < 0 ? worldDir : -worldDir;
    const spriteDx = (x - input.head.x) * (input.facing < 0 ? 1 : -1);
    this.lookTargetX = clamp(spriteDx / 80, -1, 1);
    this.lookTargetY = y == null ? 0 : clamp((y - input.head.y) / 80, -1, 1);
    this.attention = attention;
  }

  private lookAhead(): void {
    this.lookOffset = 0;
    this.lookTargetX = 0;
    this.lookTargetY = 0;
    this.attention = 'none';
  }

  private updateGaze(input: GazeInput): boolean {
    const { now, activity, tags, pointer } = input;
    const wasWatchingCursor = this.cursorWatching;
    this.cursorWatching = false;

    // 0. A behavior asked to hold the gaze on something
    if (this.gazeHold) {
      if (now < this.gazeHold.until) {
        this.lookToward(input, this.gazeHold.x, this.gazeHold.y, 12, 'point');
        return false;
      }
      this.gazeHold = null;
    }

    if (input.prop) {
      this.lookToward(input, input.prop.x, input.prop.y, 16, 'prop');
      return false;
    }

    // 1. Greeting another pet: look at it
    if (activity === 'peer-greet' && this.peerX != null) {
      this.lookToward(input, this.peerX, null, 16, 'peer');
      return false;
    }

    // 2. Sulking: pointedly looks away from the cursor
    if (activity === 'sulk' || activity === 'angry') {
      if (pointer.x != null) {
        const awayDir = pointer.x - input.x >= 0 ? -1 : 1;
        this.lookOffset = input.facing < 0 ? awayDir : -awayDir;
      } else {
        this.lookOffset = 0;
      }
      this.lookTargetX = this.lookOffset;
      this.lookTargetY = 0;
      this.attention = 'none';
      return false;
    }

    // 3. Someone typing nearby, or an activity that is all about the cursor
    if (now < this.typingGazeUntil && this.typingTargetX != null) {
      this.lookToward(input, this.typingTargetX, null, 18, 'typing');
      return false;
    }
    if ((tags.has('watch-cursor') || input.stalkingCursor) && pointer.x != null) {
      this.lookToward(input, pointer.x, pointer.y, 18, 'cursor');
      return false;
    }

    // 4. Airborne, or absorbed in what it is doing: eyes front
    if (!input.grounded || tags.has('eyes-ahead')) {
      this.lookAhead();
      return false;
    }

    // 5. Idle: a cursor that keeps fluttering nearby draws the eye (until it gets boring)
    const interest = this.cursorInterest * (1 - this.cursorHabituation);
    if (pointer.x != null && pointer.y != null && interest > (wasWatchingCursor ? 0.2 : 0.5)) {
      this.cursorWatching = true;
      this.lookToward(input, pointer.x, pointer.y, 18, 'cursor');
      return !wasWatchingCursor;
    }

    // 6. Otherwise mostly eyes front, with the odd glance around (and the odd stare at nothing)
    if (now >= this.nextIdleGlanceAt) {
      const roll = Math.random();
      if (roll < 0.66) {
        this.idleGlanceDir = 0;
        this.idleGlanceY = 0;
        this.nextIdleGlanceAt = now + randomRange(2800, 5600);
      } else if (roll < 0.94) {
        this.idleGlanceDir = roll < 0.8 ? -1 : 1;
        this.idleGlanceY = randomRange(-0.5, 0.35);
        this.nextIdleGlanceAt = now + randomRange(2000, 4600);
      } else {
        // Staring intently at... nothing a human can see
        this.idleGlanceDir = -1;
        this.idleGlanceY = -1;
        this.nextIdleGlanceAt = now + randomRange(3200, 5200);
      }
    }
    this.lookOffset = this.idleGlanceDir;
    this.lookTargetX = this.idleGlanceDir;
    this.lookTargetY = this.idleGlanceY;
    this.attention = 'none';
    return false;
  }
}
