// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type WordDetectionLessonPracticeStep from "./WordDetectionLessonPracticeStep";
import type WordRecordingPreview from "./WordRecordingPreview";
import type PermissionRequestDialog from "@/components/custom-dialog/permission-request-dialog";
import type { WdLessonDetail, WdChapter, WdUnit } from "../../types";

const state = vi.hoisted(() => ({
  // The per-sign hook's latest options: tests deliver verdicts through onVerdict.
  sign: null as { listening: boolean; onVerdict: (v: { label: string; confidence: number; seq: number }) => void } | null,
  seq: 0,
  agreed: true,
  complete: vi.fn(), upload: vi.fn(), backgroundUpload: vi.fn(),
  connect: vi.fn(), disconnect: vi.fn(), reset: vi.fn(), predictSign: vi.fn(), feed: vi.fn(), signReset: vi.fn(),
  detect: vi.fn(), resetSequence: vi.fn(), push: vi.fn(), prefetch: vi.fn(),
  t: (key: string) => key,
  step: null as ComponentProps<typeof WordDetectionLessonPracticeStep> | null,
  preview: null as ComponentProps<typeof WordRecordingPreview> | null,
  permission: null as ComponentProps<typeof PermissionRequestDialog> | null,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: state.push, prefetch: state.prefetch }) }));
vi.mock("@/i18n/useTranslation", () => ({ useTranslation: () => ({ locale: "en", t: state.t }) }));
vi.mock("./WordDetectionLessonPracticeStep", () => ({ default: (props: ComponentProps<typeof WordDetectionLessonPracticeStep>) => { state.step = props; return null; } }));
vi.mock("./WordRecordingPreview", () => ({ default: (props: ComponentProps<typeof WordRecordingPreview>) => { state.preview = props; return null; } }));
vi.mock("@/components/custom-dialog/permission-request-dialog", () => ({ default: (props: ComponentProps<typeof PermissionRequestDialog>) => { state.permission = props; return null; } }));
vi.mock("@/store/permission.store", () => ({ usePermissionStore: Object.assign(
  (selector: (value: { hasAgreed: boolean }) => boolean) => selector({ hasAgreed: state.agreed }),
  { getState: () => ({ hasAgreed: state.agreed, setAgreed: () => { state.agreed = true; } }) },
) }));
vi.mock("@/features/word-detection/hooks/useWordDetectionPracticeActions", () => ({ useWordDetectionPracticeActions: () => ({ completePractice: state.complete }) }));
vi.mock("@/features/word-detection/hooks/useWordContributionUpload", () => ({ useWordContributionUpload: () => ({ isUploading: false, uploadContribution: state.upload }) }));
vi.mock("@/features/word-detection/api/practiceRecordings", () => ({ submitWdRecording: state.backgroundUpload }));
vi.mock("@/features/word-detection/ml/useWordDetectionLandmarker", () => ({ WORD_DETECTION_SEQUENCE_LENGTH: 30, WORD_DETECTION_TOTAL_FEATURES: 258, useWordDetectionLandmarker: () => ({ detectLandmarks: state.detect, resetSequence: state.resetSequence, isReady: true }) }));
vi.mock("@/features/word-detection/ml/useWordRealtimePredictor", () => ({ useWordRealtimePredictor: () => ({ connect: state.connect, disconnect: state.disconnect, resetLivePrediction: state.reset, predictSign: state.predictSign, connectionState: "ready" }) }));
vi.mock("@/features/word-detection/ml/useWordSignVerdict", () => ({ useWordSignVerdict: (options: NonNullable<typeof state.sign>) => {
  state.sign = options;
  return { feed: state.feed, reset: state.signReset, status: { state: "IDLE", progress: 0 }, hintKey: null };
} }));

// Use the real recording hook and its real four-second timer; substitute only
// browser media primitives, so no webcam permission or external upload is used.
class Track {
  stop = vi.fn();
  clone = vi.fn(() => new Track());
}
class Stream {
  active = true;
  constructor(private tracks = [new Track()]) {}
  getVideoTracks() { return this.tracks; }
  getTracks() { return this.tracks; }
}
class Recorder {
  static instances: Recorder[] = [];
  static isTypeSupported = () => true;
  state = "inactive";
  mimeType = "video/webm";
  startedAt = 0;
  stoppedAt: number | null = null;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: Stream) { Recorder.instances.push(this); }
  start() { this.startedAt = performance.now(); this.state = "recording"; }
  stop() {
    this.stoppedAt = performance.now();
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["test video"], { type: this.mimeType }) });
    this.onstop?.();
  }
}
import WordDetectionLessonLearningView from "./WordDetectionLessonLearningView";
const lesson = { id: 1, word: "hello", orderIndex: 2 } as WdLessonDetail;
const props = { lesson, chapter: { orderIndex: 1 } as WdChapter, unit: { orderIndex: 1 } as WdUnit, nextLessonId: 2 };
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  Recorder.instances = [];
  state.sign = null;
  state.agreed = true;
  state.complete.mockResolvedValue(true);
  state.upload.mockResolvedValue(undefined);
  state.backgroundUpload.mockResolvedValue(undefined);
  vi.stubGlobal("MediaStream", Stream);
  vi.stubGlobal("MediaRecorder", Recorder);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

async function start() {
  const view = render(<WordDetectionLessonLearningView {...props} />);
  await act(async () => {});
  const source = new Stream();
  await act(async () => {
    state.step!.onRawStreamReady!(source as unknown as MediaStream);
    state.step!.onDetection!({ handDetected: true, handLandmarks: [], poseLandmarks: [], sequenceFeatures: null });
    vi.advanceTimersByTime(100);
  });
  expect(Recorder.instances).toHaveLength(state.agreed ? 1 : 0);
  return { view, source, recorder: Recorder.instances[0] };
}
/** One recorded sign recognized as the lesson word (the per-sign verdict). */
async function predict(view: ReturnType<typeof render>) {
  void view;
  await act(async () => { state.sign!.onVerdict({ label: "hello", confidence: 100, seq: ++state.seq }); });
}
async function advance(ms: number) { await act(async () => { vi.advanceTimersByTime(ms); }); }

it("records for 4000 ms and uploads only after recording ends when prediction arrives first", async () => {
  const { view, recorder, source } = await start();
  await advance(900);
  await predict(view);
  expect(state.complete).toHaveBeenCalledExactlyOnceWith(lesson, 100, true);
  await advance(3099);
  expect(recorder.state).toBe("recording");
  expect(state.upload).not.toHaveBeenCalled();
  await advance(1);
  expect(recorder.stoppedAt! - recorder.startedAt).toBe(4000);
  expect(state.upload).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ lessonId: 1, word: "hello", confidence: 100, video: expect.any(Blob) }));
  expect(source.getVideoTracks()[0].stop).not.toHaveBeenCalled();
});

it("retains a completed clip and uploads once when prediction arrives after recording", async () => {
  const { view, recorder } = await start();
  await advance(4000);
  expect(recorder.stoppedAt! - recorder.startedAt).toBe(4000);
  await predict(view);
  await advance(1000);
  expect(state.step!.progressSaveStatus).toBe("saved");
  expect(state.upload).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ lessonId: 1, confidence: 100 }));
  expect(state.backgroundUpload).not.toHaveBeenCalled();
  expect(state.preview!.open).toBe(false);
  expect(Recorder.instances).toHaveLength(1);
});

it("finishes the full agreed recording after Continue and uploads in the background", async () => {
  const { view, recorder, source } = await start();
  await advance(900);
  await predict(view);
  await act(async () => { await state.step!.onContinue(); });
  view.unmount();
  expect(recorder.state).toBe("recording");
  // The camera panel would stop the source; the recording owns cloned tracks.
  source.getTracks().forEach((track) => track.stop());
  await advance(3100);
  expect(recorder.stoppedAt! - recorder.startedAt).toBe(4000);
  expect(state.backgroundUpload).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ lessonId: 1, confidence: 100 }));
  expect(recorder.stream.getTracks()[0].stop).toHaveBeenCalledOnce();
});

it.each(["no answer", "skip", "close"])("never records without consent: %s", async (choice) => {
  state.agreed = false;
  const { view, source } = await start();
  expect(state.permission!.open).toBe(true);
  act(() => {
    if (choice === "skip") state.permission!.onSkip(false);
    if (choice === "close") state.permission!.onClose(false, "escapeKeyDown");
  });
  await advance(900);
  await predict(view);
  await advance(5000);
  expect(Recorder.instances).toHaveLength(0);
  expect(source.getVideoTracks()[0].clone).not.toHaveBeenCalled();
  expect(state.upload).not.toHaveBeenCalled();
  expect(state.preview!.open).toBe(false);
  expect(state.step!.progressSaveStatus).toBe("saved");
  await act(async () => { await state.step!.onContinue(); });
  view.unmount();
  expect(state.backgroundUpload).not.toHaveBeenCalled();
});

it("starts recording only after one-lesson agreement, then offers review", async () => {
  state.agreed = false;
  const { view } = await start();
  await advance(500);
  expect(Recorder.instances).toHaveLength(0);
  await act(async () => { state.permission!.onAgree(false); });
  expect(Recorder.instances).toHaveLength(1);
  const recorder = Recorder.instances[0];
  await advance(900);
  await predict(view);
  await advance(3100);
  expect(recorder.stoppedAt! - recorder.startedAt).toBe(4000);
  expect(state.agreed).toBe(false); // One-lesson consent is not persisted.
  expect(state.preview!.open).toBe(true);
  expect(state.preview!.videoBlob!.size).toBeGreaterThan(0);
  expect(state.upload).not.toHaveBeenCalled();
});

it("remembers agreement when requested and uploads the qualifying clip", async () => {
  state.agreed = false;
  const { view } = await start();
  await act(async () => { state.permission!.onAgree(true); });
  expect(state.agreed).toBe(true);
  expect(Recorder.instances).toHaveLength(1);
  await advance(4000);
  await predict(view);
  expect(state.upload).toHaveBeenCalledOnce();
});

it("does not carry one-lesson consent into a different lesson", async () => {
  state.agreed = false;
  const { view } = await start();
  await act(async () => { state.permission!.onAgree(false); });
  expect(Recorder.instances).toHaveLength(1);
  view.rerender(<WordDetectionLessonLearningView {...props} lesson={{ ...lesson, id: 2 }} />);
  await act(async () => {});
  act(() => state.step!.onDetection!({ handDetected: true, handLandmarks: [], poseLandmarks: [], sequenceFeatures: null }));
  await advance(1000);
  expect(Recorder.instances).toHaveLength(1);
  expect(Recorder.instances[0].state).toBe("inactive");
  expect(state.permission!.open).toBe(true);
  expect(state.upload).not.toHaveBeenCalled();
});

it("cancels a one-lesson recording on navigation without remembered agreement", async () => {
  state.agreed = false;
  const { view } = await start();
  await act(async () => { state.permission!.onAgree(false); });
  const recorder = Recorder.instances[0];
  await advance(900);
  await predict(view);
  view.unmount();
  expect(recorder.state).toBe("inactive");
  expect(recorder.stoppedAt! - recorder.startedAt).toBe(900);
  await advance(4000);
  expect(state.upload).not.toHaveBeenCalled();
  expect(state.backgroundUpload).not.toHaveBeenCalled();
});

it("clears a waiting clip on retry and never uploads it with a later attempt's prediction", async () => {
  const { view } = await start();
  await advance(4000);
  await act(async () => { state.step!.onRetry!(); });
  await predict(view);
  expect(state.upload).not.toHaveBeenCalled();
});

it("retains a failed upload for explicit retry without recording again", async () => {
  state.upload.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(undefined);
  const { view } = await start();
  await advance(4000);
  await predict(view);
  expect(state.preview!.open).toBe(true);
  expect(state.preview!.videoBlob!.size).toBeGreaterThan(0);
  await act(async () => { await state.preview!.onUpload(false); });
  expect(state.upload).toHaveBeenCalledTimes(2);
  expect(Recorder.instances).toHaveLength(1);
  expect(state.preview!.open).toBe(false);
});
