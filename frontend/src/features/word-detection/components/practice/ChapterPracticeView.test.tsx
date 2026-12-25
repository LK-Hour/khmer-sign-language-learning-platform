// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type ChapterPracticeStep from "./ChapterPracticeStep";
import type { WdChapterPractice } from "../../types";

const state = vi.hoisted(() => ({
  // The per-sign hook's latest options: tests deliver verdicts through onVerdict.
  sign: null as { listening: boolean; targetLabel: string; onVerdict: (v: { label: string; confidence: number; seq: number }) => void } | null,
  step: null as ComponentProps<typeof ChapterPracticeStep> | null,
  connect: vi.fn(), disconnect: vi.fn(), reset: vi.fn(), predictSign: vi.fn(), detect: vi.fn(), resetSequence: vi.fn(),
  feed: vi.fn(), signReset: vi.fn(),
  t: (key: string) => key,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/i18n/useTranslation", () => ({ useTranslation: () => ({ locale: "en", t: state.t }) }));
vi.mock("./ChapterPracticeStep", () => ({ default: (props: ComponentProps<typeof ChapterPracticeStep>) => { state.step = props; return null; } }));
vi.mock("@/features/shared/chapterPracticeSessionProgress", () => ({ loadChapterPracticeProgress: () => null, saveChapterPracticeProgress: vi.fn(), clearChapterPracticeProgress: vi.fn() }));
vi.mock("../../ml/useWordDetectionLandmarker", () => ({ useWordDetectionLandmarker: () => ({ detectLandmarks: state.detect, resetSequence: state.resetSequence, isReady: true }) }));
vi.mock("../../ml/useWordRealtimePredictor", () => ({ useWordRealtimePredictor: () => ({ connect: state.connect, disconnect: state.disconnect, resetLivePrediction: state.reset, predictSign: state.predictSign, connectionState: "ready" }) }));
vi.mock("../../ml/useWordSignVerdict", () => ({ useWordSignVerdict: (options: NonNullable<typeof state.sign>) => {
  state.sign = options;
  return { feed: state.feed, reset: state.signReset, status: { state: "IDLE", progress: 0 },
    hintKey: options.listening ? "WORD_DETECTION.LESSON.SIGN_IDLE" : null };
} }));
import ChapterPracticeView from "./ChapterPracticeView";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });

const practice = { chapterId: 1, items: [{ wordKh: "hello" }, { wordKh: "other" }] } as WdChapterPractice;
const detection = { handDetected: true, handLandmarks: [], poseLandmarks: [], sequenceFeatures: null };

it("passes the current word with one confident sign, even after the hands left", async () => {
  vi.useFakeTimers();
  render(<ChapterPracticeView practice={practice} />);
  await act(async () => {});
  act(() => state.step!.onDetection!(detection));
  expect(state.feed).toHaveBeenCalledWith(detection);
  expect(state.sign).toMatchObject({ listening: true, targetLabel: "hello" });
  expect(state.step!.signHint).toBe("WORD_DETECTION.LESSON.SIGN_IDLE");
  act(() => state.step!.onDetection!({ ...detection, handDetected: false }));
  await act(async () => { state.sign!.onVerdict({ label: "hello", confidence: 100, seq: 1 }); });
  expect(state.step!.continueEnabled).toBe(true);
  expect(state.step!.capturedConfidence).toBe(100);
  expect(state.sign!.listening).toBe(false);
});

it("moves on to the next word and listens for it", async () => {
  vi.useFakeTimers();
  render(<ChapterPracticeView practice={practice} />);
  await act(async () => {});
  await act(async () => { state.sign!.onVerdict({ label: "hello", confidence: 95, seq: 1 }); });
  await act(async () => { vi.advanceTimersByTime(2300); }); // ADVANCE_DELAY_MS
  await act(async () => {});
  expect(state.sign).toMatchObject({ listening: true, targetLabel: "other" });
  expect(state.signReset).toHaveBeenCalled();
});
