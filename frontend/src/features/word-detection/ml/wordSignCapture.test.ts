import { describe, expect, it } from "vitest";

import type { WordDetectionLandmarks } from "./useWordDetectionLandmarker";
import { SignCapture } from "./wordSignCapture";
import { resampleSign, WORD_RAW_FRAME_FEATURES } from "./wordSequence";
import { SEGMENTER_PRESETS, SignSegmenter } from "./wordSignSegmenter";

const W = 640;
const H = 480;
// Shoulders at y = 0.4 (0.25 apart): rest line = 0.4 * 480 + 1.1 * 160 = 368 px (y ~ 0.77).
const pose = Array.from({ length: 33 }, (_, i) => ({
  x: i === 11 ? 0.375 : i === 12 ? 0.625 : 0.5, y: 0.4, z: 0, visibility: 0.99,
}));
const hand = (x: number, y: number) =>
  Array.from({ length: 21 }, (_, i) => ({ x: x + i * 0.002, y: y + i * 0.002, z: 0, visibility: 0 }));

/** Hands up (y 0.5) moving, hands up held still, or lowered out of view. */
function detection(t: number, kind: "moving" | "still" | "down", frameTime: number): WordDetectionLandmarks {
  const right = kind === "down" ? [] : hand(kind === "moving" ? 0.5 + 0.05 * Math.sin(t * 0.8) : 0.5, 0.5);
  return { poseLandmarks: pose, handLandmarks: [[], right], handDetected: right.length > 0, sequenceFeatures: null,
    frameTime, frameWidth: W, frameHeight: H };
}

/** Feed a script of [kind, frames] at `fps`; returns the finished signs. */
function run(capture: SignCapture, script: [("moving" | "still" | "down"), number][], fps = 30) {
  const signs = [];
  let i = 0;
  for (const [kind, n] of script) {
    for (let k = 0; k < n; k += 1, i += 1) {
      const sign = capture.feed(detection(i, kind, (i * 1000) / fps));
      if (sign) signs.push(sign);
    }
  }
  return signs;
}

describe("SignCapture", () => {
  it("learning: a short pause does not end the sign, lowering the hands does", () => {
    const capture = new SignCapture("learning");
    // 0.8 s moving, 0.8 s still (pause before 1.5 s: not allowed to end), 0.8 s moving, then down.
    const signs = run(capture, [["down", 10], ["moving", 24], ["still", 24], ["moving", 24], ["down", 40]]);
    expect(signs).toHaveLength(1);
    expect(signs[0].reason).toBe("hands lowered");
    expect(signs[0].frames.length).toBeGreaterThan(70);
    expect(signs[0].frames[0]).toHaveLength(WORD_RAW_FRAME_FEATURES);
  });

  it("learning: holding still after enough signing ends the sign", () => {
    const signs = run(new SignCapture("learning"), [["down", 5], ["moving", 60], ["still", 60]]);
    expect(signs.map((s) => s.reason)).toEqual(["hands still"]);
  });

  it("translation: holding still never ends a sign; each lowering ends one word", () => {
    const signs = run(new SignCapture("translation"), [
      ["down", 10], ["moving", 30], ["still", 60], ["moving", 20], ["down", 12], // word 1 with a long hold inside
      ["moving", 40], ["down", 12], // word 2
    ]);
    expect(signs.map((s) => s.reason)).toEqual(["hands lowered", "hands lowered"]);
  });

  it("resamples slow cameras onto the 30 fps grid", () => {
    const [sign] = run(new SignCapture("translation"), [["down", 5], ["moving", 30], ["down", 10]], 15);
    // ~2 s of signing at 15 fps -> ~60 frames at 30 fps (+ pre-roll)
    expect(sign.frames.length).toBeGreaterThan(55);
    expect(sign.durationMs).toBeGreaterThan(1900);
  });

  it("ignores frames without size or time and repeated timestamps", () => {
    const capture = new SignCapture("translation");
    expect(capture.feed({ ...detection(0, "moving", 0), frameWidth: undefined })).toBeNull();
    capture.feed(detection(0, "moving", 100));
    capture.feed(detection(1, "moving", 100));
    expect(capture.status.state).toBe("IDLE"); // only one frame counted
  });
});

describe("SEGMENTER_PRESETS", () => {
  it("translation never finishes on stillness", () => {
    const s = new SignSegmenter(SEGMENTER_PRESETS.translation);
    let t = 0;
    for (let i = 0; i < 5; i += 1) s.update(new Float32Array([i]), true, 0.1, (t += 1 / 30));
    for (let i = 0; i < 120; i += 1) expect(s.update(new Float32Array([i]), true, 0, (t += 1 / 30))).toBeNull();
    expect(s.state).toBe("SIGNING");
  });
});

describe("resampleSign", () => {
  it("covers the sign on a 1/30 s grid and interpolates between detections", () => {
    const frame = (v: number) => new Float32Array(WORD_RAW_FRAME_FEATURES).fill(v);
    const out = resampleSign([{ time: 0, values: frame(1) }, { time: 100, values: frame(4) }]);
    expect(out).toHaveLength(4); // 0, 33, 67, 100 ms
    expect(out[1][0]).toBeCloseTo(2, 1);
    expect(resampleSign([{ time: 5, values: frame(7) }])).toHaveLength(1);
  });
});
