/**
 * Sign segmentation ported from the GRU model's `realtime_sign_recognition.py`
 * (`HandActivity` + `SignSegmenter`): record while the hands are up, finish the
 * sign when they are lowered or held still, then predict once on the whole sign.
 * Production uses `SEGMENTER_PRESETS` (lessons/practice: "learning", word
 * translation: "translation").
 *
 * `minSignTime` / `minMotionFrames` come from hangcheav's `testing.py`: "hands
 * still" may only end a sign once it has lasted that long and moved that much
 * (0 = off, the GRU / PyTorch scripts' behaviour).
 */

type Point = { x: number; y: number; visibility?: number };

export const SEGMENTER_DEFAULTS = {
  stillTime: 0.7, // s held still that finish a sign
  dropTime: 0.5, // s with hands lowered / gone that finish a sign
  dropRatio: 1.1, // rest line = shoulders + this many shoulder-widths down
  stillThresh: 0.02, // motion (shoulder-widths/frame) below this = still
  moveThresh: 0.04, // motion above this restarts after a held pose
  startFrames: 3,
  preRoll: 4,
  keepStill: 8,
  minFrames: 8,
  maxFrames: 180,
  maxMissing: 0.6, // reject a sign whose frames lack hands more than this
  threshold: 0.5,
  minSignTime: 0, // s of recording before "hands still" may end a sign
  minMotionFrames: 0, // frames of movement before "hands still" may end a sign
};
export type SegmenterOptions = typeof SEGMENTER_DEFAULTS;

/**
 * Production triggers, chosen by offline tests on the demo clips (per-sign
 * models, real segmentation):
 *
 * - learning (T3): one sign at a time. A pause may end the sign only after
 *   1.5 s and 8 moving frames, so a hesitation never cuts a sign in half
 *   (healthcare 47/50 vs 40/50 with the scripts' 0.7 s rule).
 * - translation (T7): signs back to back. Only lowering the hands (>= 0.3 s)
 *   ends a sign, so pauses inside a sign never split it (~11% word error on
 *   synthetic sentences vs 28%+ for any rule that also ends on "hands still").
 */
export const SEGMENTER_PRESETS = {
  learning: {
    ...SEGMENTER_DEFAULTS,
    stillTime: 1.3,
    dropTime: 0.8,
    stillThresh: 0.015,
    minFrames: 10,
    minSignTime: 1.5,
    minMotionFrames: 8,
    threshold: 0.7,
  },
  translation: {
    ...SEGMENTER_DEFAULTS,
    stillTime: Number.POSITIVE_INFINITY,
    dropTime: 0.3,
    minFrames: 10,
    threshold: 0.7,
  },
} satisfies Record<string, SegmenterOptions>;
export type SegmenterPreset = keyof typeof SEGMENTER_PRESETS;

/** Are the hands up in the signing zone, and how much are they moving? */
export class HandActivity {
  private prev: Record<string, number[][]> = {};
  private hist: number[] = [];
  /** Rest line in pixels, for drawing. */
  restY: number | null = null;

  constructor(private dropRatio: number, private smooth = 5) {}

  reset() {
    this.prev = {};
    this.hist = [];
  }

  update(pose: Point[], left: Point[], right: Point[], W: number, H: number): { up: boolean; motion: number } {
    let sw = 0.25 * W;
    let restY = 0.85 * H;
    const ls = pose[11];
    const rs = pose[12];
    if (ls && rs && (ls.visibility ?? 0) > 0.3 && (rs.visibility ?? 0) > 0.3) {
      const px = Math.hypot((ls.x - rs.x) * W, (ls.y - rs.y) * H);
      if (px > 20) {
        sw = px;
        restY = ((ls.y + rs.y) / 2) * H + this.dropRatio * sw;
      }
    }
    this.restY = restY;

    const pts: Record<string, number[][]> = {};
    let up = false;
    for (const [key, hand] of [["L", left], ["R", right]] as const) {
      if (hand.length === 0) continue;
      pts[key] = hand.map((q) => [q.x * W, q.y * H]);
      if (pts[key][0][1] < restY) up = true; // wrist above the rest line
    }

    const common = Object.keys(pts).filter((k) => k in this.prev);
    let m = 0;
    if (common.length) {
      m = Math.max(...common.map((k) => {
        const a = pts[k], b = this.prev[k];
        let sum = 0;
        a.forEach((p, i) => { sum += Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]); });
        return sum / (a.length * 2) / sw;
      }));
    } else if (Object.keys(pts).length) {
      m = 1; // a hand just appeared -> moving
    }
    this.prev = pts;
    this.hist = [...this.hist, m].slice(-this.smooth);
    return { up, motion: this.hist.reduce((s, v) => s + v, 0) / this.hist.length };
  }
}

export type SegmenterState = "IDLE" | "SIGNING" | "WAIT";
export type FinishedSign = { frames: Float32Array[]; reason: string };

/** IDLE -> SIGNING (recording) -> finished; WAIT stops a held pose repeating. */
export class SignSegmenter {
  state: SegmenterState = "IDLE";
  progress = 0;
  seg: Float32Array[] = [];
  private pre: Float32Array[] = [];
  private act: boolean[] = [];
  private still: boolean[] = [];
  private upRun = 0;
  private moveRun = 0;
  private inactiveSince: number | null = null;
  private stillSince: number | null = null;
  private beginTime = 0;
  private moveCount = 0;

  constructor(private o: SegmenterOptions = SEGMENTER_DEFAULTS) {}

  reset() {
    this.state = "IDLE";
    this.pre = [];
    this.clearRecording();
    this.upRun = 0;
  }

  private clearRecording() {
    this.seg = [];
    this.act = [];
    this.still = [];
    this.moveRun = 0;
    this.inactiveSince = null;
    this.stillSince = null;
    this.progress = 0;
  }

  private pushPre(frame: Float32Array) {
    this.pre = [...this.pre, frame].slice(-(this.o.preRoll + this.o.startFrames));
  }

  private begin(now = 0) {
    this.state = "SIGNING";
    this.beginTime = now;
    this.moveCount = 0;
    this.seg = [...this.pre];
    this.act = this.seg.map(() => true);
    this.still = this.seg.map(() => false);
    this.inactiveSince = null;
    this.stillSince = null;
    this.upRun = 0;
    this.moveRun = 0;
  }

  /** Feed one frame (`now` in seconds). Returns the sign when it is finished. */
  update(frame: Float32Array, up: boolean, motion: number, now: number): FinishedSign | null {
    const o = this.o;
    const still = up && motion < o.stillThresh;
    const moving = up && motion >= o.moveThresh;
    this.progress = 0;

    if (this.state === "IDLE") {
      this.pushPre(frame);
      this.upRun = up ? this.upRun + 1 : 0;
      if (this.upRun >= o.startFrames) this.begin(now);
      return null;
    }

    if (this.state === "WAIT") {
      this.pushPre(frame);
      if (up) this.inactiveSince = null;
      else this.inactiveSince ??= now;
      if (this.inactiveSince !== null && now - this.inactiveSince >= o.dropTime) {
        this.reset();
        return null;
      }
      this.moveRun = moving ? this.moveRun + 1 : 0;
      if (this.moveRun >= o.startFrames) this.begin(now);
      return null;
    }

    this.seg.push(frame);
    this.act.push(up);
    this.still.push(still);
    if (up) this.inactiveSince = null;
    else this.inactiveSince ??= now;
    if (still) this.stillSince ??= now;
    else this.stillSince = null;
    if (moving) this.moveCount += 1;
    const stillAllowed = this.moveCount >= o.minMotionFrames && now - this.beginTime >= o.minSignTime;

    const tDrop = this.inactiveSince === null ? 0 : (now - this.inactiveSince) / o.dropTime;
    const tStill = this.stillSince === null || !stillAllowed ? 0 : (now - this.stillSince) / o.stillTime;
    this.progress = Math.min(1, Math.max(tDrop, tStill));

    if (tDrop >= 1) return this.finish("hands lowered");
    if (tStill >= 1) return this.finish("hands still");
    if (this.seg.length >= o.maxFrames) return this.finish("max length");
    return null;
  }

  private finish(reason: string): FinishedSign {
    let frames = [...this.seg];
    if (reason === "hands lowered") {
      // Drop the empty tail.
      let end = this.act.length;
      while (end > 0 && !this.act[end - 1]) end -= 1;
      frames = frames.slice(0, end);
      this.reset();
    } else {
      // Keep only a short held tail.
      let k = 0;
      while (k < this.still.length && this.still[this.still.length - 1 - k]) k += 1;
      const extra = Math.max(0, k - this.o.keepStill);
      if (extra) frames = frames.slice(0, -extra);
      this.state = "WAIT";
      this.pre = [];
      this.clearRecording();
    }
    return { frames, reason };
  }
}
