// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { WordSignResult } from "./useWordRealtimePredictor";
import { useWordSignVerdict } from "./useWordSignVerdict";

const capture = vi.hoisted(() => ({
  onSign: null as ((sign: { frames: Float32Array[]; reason: string; durationMs: number }) => void) | null,
  state: "IDLE",
}));
vi.mock("./useWordSignCapture", () => ({
  useWordSignCapture: (preset: string, onSign: typeof capture.onSign) => {
    expect(preset).toBe("learning");
    capture.onSign = onSign;
    return { feed: vi.fn(), reset: vi.fn(), status: { state: capture.state, progress: 0 } };
  },
}));
afterEach(() => { cleanup(); capture.state = "IDLE"; });

const sign = { frames: [new Float32Array(258)], reason: "hands lowered", durationMs: 1000 };
const result = (extra: Partial<WordSignResult>): WordSignResult => ({
  label: "hello", confidence: 90, classIndex: 1, top: [], rejected: null, targetLabel: "hello", labelMatches: true,
  framesUsed: 30, processingMs: 5, roundTripMs: 20, requestId: 1, stale: false, ...extra,
});

function setup(listening = true) {
  let resolve!: (value: WordSignResult) => void;
  const predictSign = vi.fn(() => new Promise<WordSignResult>((r) => { resolve = r; }));
  const onVerdict = vi.fn();
  const hook = renderHook((props: { listening: boolean }) => useWordSignVerdict({
    listening: props.listening, targetLabel: "hello", predictSign, onVerdict,
  }), { initialProps: { listening } });
  return { hook, predictSign, onVerdict, answer: (r: WordSignResult) => act(async () => { resolve(r); }) };
}

it("sends one sign at a time and accepts a confident verdict", async () => {
  const { hook, predictSign, onVerdict, answer } = setup();
  act(() => { capture.onSign!(sign); capture.onSign!(sign); });
  expect(predictSign).toHaveBeenCalledOnce();
  expect(predictSign).toHaveBeenCalledWith(sign.frames, { domain: "education", targetLabel: "hello" });
  expect(hook.result.current.hintKey).toBe("WORD_DETECTION.LESSON.SIGN_ANALYZING");
  await answer(result({ confidence: 88 }));
  expect(onVerdict).toHaveBeenCalledWith({ label: "hello", confidence: 88, seq: 1 });
});

it("asks to sign again below 70% and explains rejected signs", async () => {
  const low = setup();
  act(() => capture.onSign!(sign));
  await low.answer(result({ confidence: 55 }));
  expect(low.onVerdict).not.toHaveBeenCalled();
  expect(low.hook.result.current.hintKey).toBe("WORD_DETECTION.LESSON.SIGN_NOT_SURE");
  act(() => capture.onSign!(sign));
  await low.answer(result({ rejected: "no_hands", label: null }));
  expect(low.hook.result.current.hintKey).toBe("WORD_DETECTION.LESSON.SIGN_NO_HANDS");
});

it("drops stale answers and signs finished while not listening", async () => {
  const { hook, predictSign, onVerdict, answer } = setup(false);
  act(() => capture.onSign!(sign));
  expect(predictSign).not.toHaveBeenCalled();
  expect(hook.result.current.hintKey).toBeNull();
  hook.rerender({ listening: true });
  act(() => capture.onSign!(sign));
  await answer(result({ stale: true }));
  expect(onVerdict).not.toHaveBeenCalled();
});

it("shows recording while the segmenter records", () => {
  capture.state = "SIGNING";
  const { hook } = setup();
  expect(hook.result.current.hintKey).toBe("WORD_DETECTION.LESSON.SIGN_RECORDING");
});
