// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import WordDetectionLessonPracticeStep from "./WordDetectionLessonPracticeStep";

vi.mock("@/i18n/useTranslation", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("./WordDetectionCameraPanel", () => ({ default: () => null }));
vi.mock("./WordDetectionWordCard", () => ({ default: () => null }));
afterEach(cleanup);

const props: ComponentProps<typeof WordDetectionLessonPracticeStep> = {
  word: "hello", locale: "en", orderIndex: 1, lessonStep: "1", onContinue: vi.fn(),
  detectLandmarks: vi.fn(), isLandmarkerReady: true,
};

it("clears an unconfirmed live score and label so the user can try again", async () => {
  const { rerender } = render(<WordDetectionLessonPracticeStep {...props} predictorReady liveLabel="hello" liveConfidence={100} liveLabelMatches />);
  await act(async () => {});
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByText("100%")).toBeTruthy();
  expect(screen.getByRole("button").hasAttribute("disabled")).toBe(true);
  rerender(<WordDetectionLessonPracticeStep {...props} predictorReady liveLabel="hello" liveConfidence={100} liveLabelMatches livePredictionVisible={false} />);
  expect(screen.queryByText("100%")).toBeNull();
  expect(screen.getAllByText("—")).toHaveLength(2);
  expect(screen.getByRole("button").hasAttribute("disabled")).toBe(true);
});

it("distinguishes a confirmed match being saved from a completed save", async () => {
  const confirmed = { ...props, predictedLabel: "hello", displayLabel: "hello", displayConfidence: 100, continueEnabled: true };
  const { rerender } = render(<WordDetectionLessonPracticeStep {...confirmed} progressSaveStatus="saving" />);
  await act(async () => {});
  expect(screen.getByRole("status").textContent).toBe("PREDICTION.SAVING_PROGRESS");
  rerender(<WordDetectionLessonPracticeStep {...confirmed} progressSaveStatus="saved" />);
  expect(screen.getByRole("status").textContent).toBe("PREDICTION.PROGRESS_SAVED");
});
