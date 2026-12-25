import { describe, expect, it } from "vitest";
import { SEGMENTER_DEFAULTS, SignSegmenter } from "./wordSignSegmenter";

const frame = (v: number) => new Float32Array([v]);
const DT = 1 / 30;

describe("SignSegmenter (realtime_sign_recognition.py port)", () => {
  it("records with pre-roll and drops the lowered tail", () => {
    const s = new SignSegmenter();
    let t = 0;
    let out = null;
    for (let i = 0; i < 5; i += 1) s.update(frame(-1), false, 0, (t += DT)); // idle
    for (let i = 0; i < 20; i += 1) s.update(frame(i), true, 0.1, (t += DT)); // signing
    expect(s.state).toBe("SIGNING");
    for (let i = 0; i < 30 && !out; i += 1) out = s.update(frame(99), false, 0, (t += DT));
    expect(out?.reason).toBe("hands lowered");
    expect(out?.frames.at(-1)?.[0]).toBe(19); // lowered frames removed
    expect(out?.frames[0]?.[0]).toBe(-1); // pre-roll kept
    expect(s.state).toBe("IDLE");
  });

  it("finishes on a held pose, keeps a short still tail, then waits", () => {
    const s = new SignSegmenter();
    let t = 0;
    let out = null;
    for (let i = 0; i < 10; i += 1) s.update(frame(i), true, 0.1, (t += DT));
    for (let i = 0; i < 60 && !out; i += 1) out = s.update(frame(100 + i), true, 0, (t += DT));
    expect(out?.reason).toBe("hands still");
    expect(out!.frames.filter((f) => f[0] >= 100)).toHaveLength(8);
    expect(s.state).toBe("WAIT");
    // the same held pose does not start a new sign
    for (let i = 0; i < 10; i += 1) s.update(frame(0), true, 0, (t += DT));
    expect(s.state).toBe("WAIT");
  });

  it("with hangcheav's rules, a pause at the start does not end the sign", () => {
    const s = new SignSegmenter({ ...SEGMENTER_DEFAULTS, stillTime: 1.3, minSignTime: 1.5, minMotionFrames: 8 });
    let t = 0;
    let out = null;
    for (let i = 0; i < 3; i += 1) s.update(frame(i), true, 0.1, (t += DT)); // starts recording
    for (let i = 0; i < 60 && !out; i += 1) out = s.update(frame(i), true, 0, (t += DT)); // 2 s still, no motion yet
    expect(out).toBeNull();
    for (let i = 0; i < 10; i += 1) s.update(frame(i), true, 0.1, (t += DT)); // real movement
    for (let i = 0; i < 60 && !out; i += 1) out = s.update(frame(i), true, 0, (t += DT));
    expect(out?.reason).toBe("hands still");
  });
});
