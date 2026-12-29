// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type WordDetectionLessonPracticeStep from "./WordDetectionLessonPracticeStep";
import type { WdLessonDetail, WdChapter, WdUnit } from "../../types";

const state = vi.hoisted(() => ({
  // The per-sign hook's latest options: tests deliver verdicts through onVerdict.
  sign: null as { listening: boolean; targetLabel: string; onVerdict: (v: { label: string; confidence: number; seq: number }) => void } | null,
  seq: 0,
  feed: vi.fn(), signReset: vi.fn(), predictSign: vi.fn(),
  complete: vi.fn(), push: vi.fn(), prefetch: vi.fn(),
  connect: vi.fn(), disconnect: vi.fn(), reset: vi.fn(),
  detect: vi.fn(), resetSequence: vi.fn(), stopRecording: vi.fn(),
  record: vi.fn((): Promise<unknown> => new Promise(() => {})), upload: vi.fn(),
  t: (key: string) => key,
  retryOpen: false,
  step: null as ComponentProps<typeof WordDetectionLessonPracticeStep> | null,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: state.push, prefetch: state.prefetch }) }));
vi.mock("@/store/permission.store", () => ({ usePermissionStore: Object.assign(
  (selector: (value: { hasAgreed: boolean }) => boolean) => selector({ hasAgreed: true }),
  { getState: () => ({ hasAgreed: true }) },
) }));
vi.mock("@/i18n/useTranslation", () => ({ useTranslation: () => ({ locale: "en", t: state.t }) }));
vi.mock("./WordDetectionLessonPracticeStep", () => ({ default: (props: ComponentProps<typeof WordDetectionLessonPracticeStep>) => { state.step = props; return null; } }));
vi.mock("./WordRecordingPreview", () => ({ default: (props: { open: boolean }) => { state.retryOpen = props.open; return null; } }));
vi.mock("@/components/custom-dialog/permission-request-dialog", () => ({ default: () => null }));
vi.mock("@/features/word-detection/hooks/useWordDetectionPracticeActions", () => ({ useWordDetectionPracticeActions: () => ({ completePractice: state.complete }) }));
vi.mock("@/features/word-detection/hooks/useWordRecording", () => ({ useWordRecording: () => ({ recordForDuration: state.record, stopRecording: state.stopRecording, isRecording: true }) }));
vi.mock("@/features/word-detection/hooks/useWordContributionUpload", () => ({ useWordContributionUpload: () => ({ isUploading: true, uploadContribution: state.upload }) }));
vi.mock("@/features/word-detection/ml/useWordDetectionLandmarker", () => ({ WORD_DETECTION_SEQUENCE_LENGTH: 30, WORD_DETECTION_TOTAL_FEATURES: 258, useWordDetectionLandmarker: () => ({ detectLandmarks: state.detect, resetSequence: state.resetSequence, isReady: true }) }));
vi.mock("@/features/word-detection/ml/useWordRealtimePredictor", () => ({ useWordRealtimePredictor: () => ({ connect: state.connect, disconnect: state.disconnect, resetLivePrediction: state.reset, predictSign: state.predictSign, connectionState: "ready" }) }));
vi.mock("@/features/word-detection/ml/useWordSignVerdict", () => ({ useWordSignVerdict: (options: NonNullable<typeof state.sign>) => {
  state.sign = options;
  return { feed: state.feed, reset: state.signReset, status: { state: "IDLE", progress: 0 },
    hintKey: options.listening ? "WORD_DETECTION.LESSON.SIGN_IDLE" : null };
} }));
import WordDetectionLessonLearningView from "./WordDetectionLessonLearningView";
import { ApiError } from "@/utils/api/client";
const lesson = { id: 1, word: "hello", orderIndex: 2 } as WdLessonDetail;
const props = { lesson, chapter: { orderIndex: 1 } as WdChapter, unit: { orderIndex: 1 } as WdUnit, nextLessonId: 2 };
beforeEach(() => { vi.useFakeTimers(); state.sign = null; });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });
const detection = { handDetected: true, handLandmarks: [], poseLandmarks: [], sequenceFeatures: null };
/** One recorded sign -> one verdict from the per-sign hook. */
async function verdict(label: string, confidence: number) {
  await act(async () => { state.sign!.onVerdict({ label, confidence, seq: ++state.seq }); });
}
async function pass() {
  const rendered = render(<WordDetectionLessonLearningView {...props} />);
  await act(async () => {}); // initial attempt reset
  act(() => state.step!.onDetection!(detection));
  await verdict("hello", 93);
  return rendered;
}
it("Continue waits for the auto-save, while recording/upload states do not block it", async () => {
  let finish!: (ok: boolean) => void;
  state.complete.mockImplementation(() => new Promise<boolean>((resolve) => { finish = resolve; }));
  await pass();
  expect(state.step!.continueEnabled).toBe(true);
  expect(state.step!.isContinuing).toBe(false);
  let continued!: void | Promise<void>;
  act(() => { continued = state.step!.onContinue(); });
  expect(state.step!.isContinuing).toBe(true);
  expect(state.push).not.toHaveBeenCalled();
  expect(state.complete).toHaveBeenCalledExactlyOnceWith(lesson, 93, true);
  await act(async () => { finish(true); await continued; });
  expect(state.push).toHaveBeenCalledWith("/en/words/lessons/2");
});
it("a failed auto-save stays on the lesson and Continue retries the successful score", async () => {
  state.complete.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(true);
  await pass();
  expect(state.step!.recError).toBe("WORD_DETECTION.LESSON.PROGRESS_SYNC_FAILED");
  expect(state.push).not.toHaveBeenCalled();
  await act(async () => { await state.step!.onContinue(); });
  expect(state.complete).toHaveBeenLastCalledWith(lesson, 93, true);
  expect(state.push).toHaveBeenCalledOnce();
});

it("accepts a verdict that arrives after the hands left the frame", async () => {
  state.complete.mockResolvedValue(true);
  render(<WordDetectionLessonLearningView {...props} />);
  await act(async () => {});
  await act(async () => {
    state.step!.onRawStreamReady!({ active: true } as MediaStream);
    state.step!.onDetection!(detection);
    vi.advanceTimersByTime(300);
  });
  expect(state.record).toHaveBeenCalled(); // Recording is still pending.
  // The sign ends by lowering the hands; its verdict comes back afterwards.
  await act(async () => {
    state.step!.onDetection!({ ...detection, handDetected: false });
    vi.advanceTimersByTime(300);
  });
  await verdict("hello", 100);
  expect(state.step!.continueEnabled).toBe(true);
  expect(state.complete).toHaveBeenCalledExactlyOnceWith(lesson, 100, true);
  expect(state.step!.progressSaveStatus).toBe("saved");
});

it("feeds camera detections to the sign hook and listens for the lesson word", async () => {
  render(<WordDetectionLessonLearningView {...props} />);
  await act(async () => {});
  act(() => state.step!.onDetection!(detection));
  expect(state.feed).toHaveBeenCalledWith(detection);
  expect(state.sign).toMatchObject({ listening: true, targetLabel: "hello" });
  expect(state.step!.signHint).toBe("WORD_DETECTION.LESSON.SIGN_IDLE");
});

it("a wrong word is one failed attempt; listening resumes after the automatic retry", async () => {
  render(<WordDetectionLessonLearningView {...props} />);
  await act(async () => {});
  act(() => state.step!.onDetection!(detection));
  await verdict("other", 95);
  expect(state.step!.continueEnabled).toBe(false);
  expect(state.complete).not.toHaveBeenCalled();
  expect(state.sign!.listening).toBe(false); // verdict shown, retry pending
  await act(async () => { vi.advanceTimersByTime(1600); });
  expect(state.sign!.listening).toBe(true);
  expect(state.signReset).toHaveBeenCalled();
  await verdict("hello", 90);
  expect(state.step!.continueEnabled).toBe(true);
});

it("ignores further verdicts once the lesson is passed", async () => {
  state.complete.mockResolvedValue(true);
  await pass();
  expect(state.sign!.listening).toBe(false);
  await verdict("other", 99);
  expect(state.step!.predictedLabel).toBe("hello");
  expect(state.complete).toHaveBeenCalledOnce();
});

it("keeps a confirmed prediction visible while progress is saving", async () => {
  state.complete.mockImplementation(() => new Promise(() => {}));
  await pass();
  expect(state.step!.predictedLabel).toBe("hello");
  expect(state.step!.progressSaveStatus).toBe("saving");
  await act(async () => { vi.advanceTimersByTime(2000); });
  expect(state.step!.predictedLabel).toBe("hello");
  expect(state.step!.displayConfidence).toBe(93);
});

it.each([
  [429, false],
  [507, false],
  [500, true],
])("a donation refused with %i opens the retry dialog: %s", async (status, opens) => {
  state.complete.mockResolvedValue(true);
  state.record.mockResolvedValueOnce({ blob: new Blob(["clip"]) });
  state.upload.mockRejectedValueOnce(new ApiError(status, "/upload", "failed"));
  render(<WordDetectionLessonLearningView {...props} />);
  await act(async () => {});
  await act(async () => {
    state.step!.onRawStreamReady!({ active: true } as MediaStream);
    state.step!.onDetection!(detection);
    vi.advanceTimersByTime(300);
  });
  await verdict("hello", 100);
  await act(async () => {});
  expect(state.upload).toHaveBeenCalledOnce();
  expect(state.retryOpen).toBe(opens);
});
