"use client";

import NavigateNextIcon from "@mui/icons-material/NavigateNext";
import { Breadcrumbs, Link, Stack, Typography } from "@mui/material";
import { ROUTES } from "@/constants/routes";
import { useTranslation } from "@/i18n/useTranslation";
import { formatOrderIndex } from "@/features/shared/trackFormat";
import type { WdChapter, WdLessonDetail, WdUnit } from "@/features/word-detection/types";
import {
  useWordDetectionLandmarker,
  WORD_DETECTION_SEQUENCE_LENGTH,
  WORD_DETECTION_TOTAL_FEATURES,
  type WordDetectionLandmarks,
} from "@/features/word-detection/ml/useWordDetectionLandmarker";
import { useWordRealtimePredictor } from "@/features/word-detection/ml/useWordRealtimePredictor";
import { useWordLessonSave } from "@/features/word-detection/hooks/useWordLessonSave";
import { submitWdRecording } from "@/features/word-detection/api/practiceRecordings";
import { WordPredictionStability, WORD_HAND_WARMUP_FRAMES } from "@/features/word-detection/ml/wordPredictionStability";
import { labelsMatch, usePredictionRetry } from "@/features/shared/usePredictionRetry";
import { useWordContributionUpload } from "@/features/word-detection/hooks/useWordContributionUpload";
import { useWordRecording } from "@/features/word-detection/hooks/useWordRecording";
import { KslColors } from "@/theme/theme";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import PermissionRequestDialog from "@/components/custom-dialog/permission-request-dialog";
import { usePermissionStore } from "@/store/permission.store";
import WordDetectionLessonPracticeStep from "./WordDetectionLessonPracticeStep";
import WordRecordingPreview from "./WordRecordingPreview";
import { tNow } from "@/i18n/translateNow";

const WORD_PREDICTION_SAMPLE_INTERVAL_MS = 100;
const LIVE_PREDICTION_DISPLAY_MS = 1000;
const WORD_AUTO_RETRY_DELAY_MS = 1500;
const WORD_AUTO_RETRY_POLL_INTERVAL_MS = 33;
const WORD_DONATION_CONFIDENCE_THRESHOLD = 70;
const WORD_RECORDING_DURATION_MS = 4000;
const WORD_SEQUENCE_FEATURE_COUNT =
  WORD_DETECTION_SEQUENCE_LENGTH * WORD_DETECTION_TOTAL_FEATURES;

const EMPTY_WORD_DETECTION: WordDetectionLandmarks = {
  poseLandmarks: [],
  handLandmarks: [],
  handDetected: false,
  sequenceFeatures: null,
};

type DonationSession = {
  active: boolean;
  canceled: boolean;
  consented: boolean;
  recordingStarted: boolean;
  handled: boolean;
  blob: Blob | null;
  prediction: { label: string; confidence: number; seq: number } | null;
};
const newDonationSession = (): DonationSession => ({
  active: true, canceled: false, consented: false, recordingStarted: false,
  handled: false, blob: null, prediction: null,
});

type WordDetectionLessonLearningViewProps = {
  lesson: WdLessonDetail;
  unit: WdUnit;
  chapter: WdChapter;
  nextLessonId?: number;
};

export default function WordDetectionLessonLearningView({
  lesson,
  unit,
  chapter,
  nextLessonId,
}: WordDetectionLessonLearningViewProps) {
  const { locale, t } = useTranslation();
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const latestDetectionRef = useRef<WordDetectionLandmarks>(EMPTY_WORD_DETECTION);
  const stabilityRef = useRef(new WordPredictionStability());
  const handPresentCountRef = useRef(0);
  const samplingLoopRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoRetryPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingInFlightRef = useRef(false);
  const recordingSessionRef = useRef<DonationSession>(newDonationSession());
  const rememberedConsent = usePermissionStore((state) => state.hasAgreed);
  const [consentedLessonId, setConsentedLessonId] = useState<number | null>(null);
  const hasDonationConsent = rememberedConsent || consentedLessonId === lesson.id;
  const navigatingRef = useRef(false);
  const capturedPredictionRef = useRef<typeof capturedPrediction>(null);
  const [recError, setRecError] = useState<string | null>(null);
  const [isCompleting, setIsCompleting] = useState(false);
  const [retryWaiting, setRetryWaiting] = useState(false);
  const [rawStream, setRawStream] = useState<MediaStream | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [isRecordingPreviewOpen, setIsRecordingPreviewOpen] = useState(false);
  const [isPermissionOpen, setIsPermissionOpen] = useState(false);
  const [handDetected, setHandDetected] = useState(false);
  const [manualRetryListening, setManualRetryListening] = useState(false);
  const [expiredLivePredictionSeq, setExpiredLivePredictionSeq] = useState<number | null>(null);
  const [capturedPrediction, setCapturedPrediction] = useState<{
    label: string;
    confidence: number;
    seq: number;
  } | null>(null);
  const { save: saveProgress, status: saveStatus } = useWordLessonSave(lesson);
  const {
    stopRecording,
    error: recordingError,
    recordForDuration,
  } = useWordRecording();
  const {
    isUploading,
    error: uploadError,
    uploadContribution,
  } = useWordContributionUpload();
  const {
    detectLandmarks,
    resetSequence,
    isReady: isLandmarkerReady,
    error: landmarkerError,
  } = useWordDetectionLandmarker();
  const {
    connect: connectPredictor,
    disconnect: disconnectPredictor,
    resetLivePrediction,
    sendFeatures,
    livePrediction,
    connectionState: predictorState,
    error: predictorError,
  } = useWordRealtimePredictor();

  const tip =
    locale === "kh"
      ? lesson.descriptionKh || lesson.description
      : lesson.description || lesson.descriptionKh;

  const unitStep = formatOrderIndex(unit.orderIndex, locale);
  const chapterStep = formatOrderIndex(chapter.orderIndex, locale);
  const lessonStep = formatOrderIndex(lesson.orderIndex, locale);

  const trackHref = ROUTES.words.root;
  const retryState = usePredictionRetry({
    targetLabel: lesson.word,
    predictedLabel: capturedPrediction?.label ?? null,
    confidence: capturedPrediction?.confidence ?? null,
    predictionSeq: capturedPrediction?.seq ?? null,
    tryAgainLabel: t("BUTTON.TRY_AGAIN"),
    noActionLabel: t("PREDICTION.NO_ACTION"),
  });
  const {
    continueEnabled,
    displayConfidence,
    displayLabel,
    labelMatches,
    resetAttempts,
    resetForAutoRetry,
    shouldAutoRetry,
  } = retryState;

  const handlePermissionClose = useCallback(() => {
    setIsPermissionOpen(false);
  }, []);

  const handlePermissionSkip = useCallback(() => {
    setIsPermissionOpen(false);
  }, []);

  const handlePermissionAgree = useCallback((doNotShowAgain: boolean) => {
    setConsentedLessonId(lesson.id);
    if (doNotShowAgain) {
      usePermissionStore.getState().setAgreed();
    }
    setIsPermissionOpen(false);
  }, [lesson.id]);

  const handleDetection = useCallback((detection: WordDetectionLandmarks) => {
    latestDetectionRef.current = detection;
  }, []);

  // A single live response is only provisional. Clear its label and score if
  // another response does not arrive soon, while keeping delayed responses
  // eligible for the existing stability check.
  useEffect(() => {
    if (!livePrediction.seq || capturedPrediction) return;
    const seq = livePrediction.seq;
    const timer = window.setTimeout(() => setExpiredLivePredictionSeq(seq), LIVE_PREDICTION_DISPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [capturedPrediction, livePrediction.seq]);

  // Both recording and inference may finish first. Keep one clip per attempt
  // until both are available; claim it synchronously to prevent duplicate upload.
  const processDonation = useCallback(async (session: DonationSession) => {
    if (session.canceled || !session.consented || session.handled || !session.blob || !session.prediction) return;
    const prediction = session.prediction;
    const blob = session.blob;
    session.handled = true;
    session.blob = null;
    if (!labelsMatch(prediction.label, lesson.word) ||
        prediction.confidence < WORD_DONATION_CONFIDENCE_THRESHOLD) return;

    if (!usePermissionStore.getState().hasAgreed) {
      // One-lesson consent allows capture, then explicit review before upload.
      if (session.active) {
        setRecordedBlob(blob);
        setIsRecordingPreviewOpen(true);
      }
      return;
    }
    try {
      const upload = session.active ? uploadContribution : submitWdRecording;
      await upload({
        video: blob, lessonId: lesson.id, word: lesson.word,
        predictedLabel: prediction.label, confidence: prediction.confidence,
      });
    } catch (error) {
      if (session.canceled) return;
      if (!session.active) {
        console.warn("Background word contribution upload failed", error);
        return;
      }
      // Retain failed uploads for explicit retry without recording the sign again.
      setRecordedBlob(blob);
      setIsRecordingPreviewOpen(true);
      setRecError(error instanceof Error ? error.message : tNow("RUNTIME.UPLOAD_FAILED"));
    }
  }, [lesson.id, lesson.word, uploadContribution]);

  // Continue shares this pending write and never navigates before confirmation.
  useEffect(() => {
    if (!continueEnabled || !labelMatches || !capturedPrediction) return;
    void saveProgress(capturedPrediction.confidence, true).catch(() => {
      // The save hook exposes the error. Continue retries the same result.
    });
  }, [capturedPrediction, continueEnabled, labelMatches, saveProgress]);

  const nextHref = `/${locale}${nextLessonId != null ? ROUTES.words.lesson(nextLessonId) : ROUTES.words.root}`;
  useEffect(() => {
    // Prefetch after saving so unlock/progress data reflects the confirmed write.
    if (saveStatus === "saved") router.prefetch(nextHref);
  }, [nextHref, router, saveStatus]);

  const handleContinue = useCallback(async () => {
    if (!continueEnabled || navigatingRef.current) return;
    navigatingRef.current = true;
    setIsCompleting(true);
    try {
      await saveProgress(labelMatches ? capturedPrediction?.confidence ?? 0 : 0, labelMatches);
      router.push(nextHref);
    } catch {
      navigatingRef.current = false;
      setIsCompleting(false);
    }
  }, [capturedPrediction, continueEnabled, labelMatches, nextHref, router, saveProgress]);

  useEffect(() => {
    recordingSessionRef.current.active = true;
    return () => {
      const session = recordingSessionRef.current;
      session.active = false;
      // Only previously agreed, successful donations may outlive the page.
      if (!usePermissionStore.getState().hasAgreed || !session.prediction ||
          session.prediction.confidence < WORD_DONATION_CONFIDENCE_THRESHOLD ||
          !labelsMatch(session.prediction.label, lesson.word)) {
        session.canceled = true;
        session.blob = null;
        stopRecording();
      }
    };
  }, [lesson.word, stopRecording]);

  const resetPredictionState = useCallback(() => {
    latestDetectionRef.current = EMPTY_WORD_DETECTION;
    stabilityRef.current.reset();
    handPresentCountRef.current = 0;
    setHandDetected(false);
    setExpiredLivePredictionSeq(null);
    setCapturedPrediction(null);
    capturedPredictionRef.current = null;
    setRecError(null);
    setRecordedBlob(null);
    setIsRecordingPreviewOpen(false);
    recordingInFlightRef.current = false;
    recordingSessionRef.current.canceled = true;
    recordingSessionRef.current.blob = null;
    stopRecording();
    recordingSessionRef.current = newDonationSession();
    setRetryWaiting(false);
    resetSequence();
    resetLivePrediction();
  }, [resetLivePrediction, resetSequence, stopRecording]);

  useEffect(() => {
    resetAttempts();
    queueMicrotask(() => {
      setManualRetryListening(false);
      resetPredictionState();
    });
  }, [lesson.id, resetAttempts, resetPredictionState]);

  useEffect(() => {
    queueMicrotask(() => setIsPermissionOpen(!hasDonationConsent));
  }, [hasDonationConsent, lesson.id]);

  useEffect(() => {
    // Authenticate in parallel with loading the browser landmark models.
    connectPredictor();
    return () => {
      disconnectPredictor();
    };
  }, [connectPredictor, disconnectPredictor]);

  useEffect(() => {
    if (!isLandmarkerReady || predictorState !== "ready") {
      if (samplingLoopRef.current) {
        clearInterval(samplingLoopRef.current);
        samplingLoopRef.current = null;
      }
      return;
    }

    samplingLoopRef.current = setInterval(() => {
      // Prediction already passed: stop streaming so the server is free for
      // the progress save and next-lesson load.
      if ((continueEnabled && !manualRetryListening) || retryWaiting || capturedPredictionRef.current) return;

      const detection = latestDetectionRef.current;

      // Require the hand to be present for a few consecutive samples before
      // streaming, so a single flicker frame can't trigger a phantom result.
      if (!detection.handDetected || (detection.detectedAt != null && performance.now() - detection.detectedAt > 250)) {
        handPresentCountRef.current = 0;
        setHandDetected(false);
        return;
      }
      handPresentCountRef.current += 1;

      setHandDetected(true);

      if (handPresentCountRef.current < WORD_HAND_WARMUP_FRAMES) {
        return;
      }

      sendFeatures(() => {
        const sequence = detection.sequenceFeatures;
        return sequence?.length === WORD_SEQUENCE_FEATURE_COUNT ? sequence : null;
      }, lesson.word);
    }, WORD_PREDICTION_SAMPLE_INTERVAL_MS);

    return () => {
      if (samplingLoopRef.current) {
        clearInterval(samplingLoopRef.current);
        samplingLoopRef.current = null;
      }
    };
  }, [isLandmarkerReady, lesson.word, predictorState, sendFeatures, continueEnabled, manualRetryListening, retryWaiting]);

  useEffect(() => {
    if ((continueEnabled && !manualRetryListening) || retryWaiting || capturedPredictionRef.current) return;
    // Responses describe the hand-present frames submitted earlier, not the
    // current camera frame. The predictor correlates responses to this attempt;
    // stability uses their sampledAt timestamps, so lowering a hand while the
    // server responds must not discard otherwise valid matching evidence.
    const prediction = livePrediction;
    if (stabilityRef.current.accept(prediction)) {
      const captured = { label: prediction.label!, confidence: prediction.confidence, seq: prediction.seq };
      capturedPredictionRef.current = captured;
      const session = recordingSessionRef.current;
      session.prediction = captured;
      void processDonation(session);
      setCapturedPrediction(captured);
      setManualRetryListening(false);
      stabilityRef.current.reset();
    }
  }, [continueEnabled, livePrediction, manualRetryListening, processDonation, retryWaiting]);

  const clearAutoRetryTimers = useCallback(() => {
    if (autoRetryTimerRef.current) {
      clearTimeout(autoRetryTimerRef.current);
      autoRetryTimerRef.current = null;
    }
    if (autoRetryPollRef.current) {
      clearInterval(autoRetryPollRef.current);
      autoRetryPollRef.current = null;
    }
  }, []);

  const handleAutoRetry = useCallback(() => {
    clearAutoRetryTimers();
    setRetryWaiting(false);
    resetForAutoRetry();
    resetPredictionState();
    setManualRetryListening(true);
  }, [clearAutoRetryTimers, resetForAutoRetry, resetPredictionState]);

  const handleRetry = useCallback(() => {
    clearAutoRetryTimers();
    setRetryWaiting(false);
    resetAttempts();
    resetPredictionState();
    setManualRetryListening(true);
  }, [clearAutoRetryTimers, resetAttempts, resetPredictionState]);

  const hasHandInFrame = useCallback(() => latestDetectionRef.current.handDetected, []);

  const waitForHandThenRetry = useCallback(() => {
    if (autoRetryPollRef.current) return;

    autoRetryPollRef.current = setInterval(() => {
      if (hasHandInFrame()) {
        handleAutoRetry();
      }
    }, WORD_AUTO_RETRY_POLL_INTERVAL_MS);
  }, [handleAutoRetry, hasHandInFrame]);

  const retryWhenHandIsReady = useCallback(() => {
    if (hasHandInFrame()) {
      handleAutoRetry();
      return;
    }

    waitForHandThenRetry();
  }, [handleAutoRetry, hasHandInFrame, waitForHandThenRetry]);

  useEffect(() => {
    if (!shouldAutoRetry || isCompleting) return;

    queueMicrotask(() => {
      setRetryWaiting(true);
    });
    autoRetryTimerRef.current = setTimeout(() => {
      retryWhenHandIsReady();
    }, WORD_AUTO_RETRY_DELAY_MS);

    return () => {
      clearAutoRetryTimers();
    };
  }, [clearAutoRetryTimers, isCompleting, retryWhenHandIsReady, shouldAutoRetry]);

  useEffect(() => {
    capturedPredictionRef.current = capturedPrediction;
  }, [capturedPrediction]);

  useEffect(() => {
    // Camera access is required for recognition, but does not authorize a video
    // donation. Do not clone tracks or construct MediaRecorder before agreement.
    if (!hasDonationConsent || !rawStream || recordingInFlightRef.current || !handDetected) return;
    if (recordedBlob || isRecordingPreviewOpen || continueEnabled) return;
    const session = recordingSessionRef.current;
    if (session.canceled || session.recordingStarted) return;
    session.consented = true;
    session.recordingStarted = true;
    recordingInFlightRef.current = true;

    recordForDuration(rawStream, WORD_RECORDING_DURATION_MS)
      .then(({ blob }) => {
        if (session.canceled) return;
        session.blob = blob;
        return processDonation(session);
      })
      .catch((error) => {
        if (session.canceled) return;
        if (!session.active) {
          console.warn("Background word recording failed", error);
          return;
        }
        setRecError(error instanceof Error ? error.message : tNow("RUNTIME.REC_FAILED"));
      })
      .finally(() => {
        if (recordingSessionRef.current === session) recordingInFlightRef.current = false;
      });
  }, [hasDonationConsent, rawStream, recordForDuration, recordedBlob, isRecordingPreviewOpen, handDetected, continueEnabled, processDonation]);

  // Agreed donations keep their full duration without blocking Continue.

  useEffect(() => {
    if (
      labelMatches &&
      capturedPrediction &&
      capturedPrediction.confidence >= WORD_DONATION_CONFIDENCE_THRESHOLD
    ) {
      clearAutoRetryTimers();
      queueMicrotask(() => {
        setRetryWaiting(false);
        setRecError(null);
      });
    }
  }, [capturedPrediction, clearAutoRetryTimers, labelMatches]);

  useEffect(() => {
    if (recordingError) {
      queueMicrotask(() => {
        setRecError(recordingError);
      });
    }
  }, [recordingError]);

  const handleDiscardRecording = useCallback(() => {
    setIsRecordingPreviewOpen(false);
    setRecordedBlob(null);
  }, []);

  const handleUploadRecording = useCallback(
    async (doNotShowAgain: boolean) => {
      if (!hasDonationConsent || !recordedBlob || !capturedPrediction) return;

      try {
        await uploadContribution({
          video: recordedBlob,
          lessonId: lesson.id,
          word: lesson.word,
          predictedLabel: capturedPrediction.label,
          confidence: capturedPrediction.confidence,
        });
        if (doNotShowAgain) {
          usePermissionStore.getState().setAgreed();
        }
        setIsRecordingPreviewOpen(false);
        setRecordedBlob(null);
      } catch {
        // The upload hook owns the visible error state and keeps the blob for retry.
      }
    },
    [capturedPrediction, hasDonationConsent, lesson.id, lesson.word, recordedBlob, uploadContribution],
  );

  return (
    <Stack spacing={3} sx={{ pb: 6 }}>
      {/* ── Breadcrumbs ─────────────────────────────────────────────── */}
      <Breadcrumbs
        separator={<NavigateNextIcon fontSize="small" />}
        aria-label="breadcrumb"
      >
        <Link underline="hover" color="inherit" href={`/${locale}${trackHref}`}>
          {t("NAV.WORD_DETECTION")}
        </Link>
        <Typography sx={{ color: KslColors.textSecondary, fontWeight: 600 }}>
          {t("WORD_DETECTION.LABELS.UNIT")} {unitStep}
        </Typography>
        <Typography sx={{ color: KslColors.textSecondary, fontWeight: 600 }}>
          {t("WORD_DETECTION.LABELS.CHAPTER")} {chapterStep}
        </Typography>
        <Typography sx={{ color: KslColors.textSecondary, fontWeight: 600 }}>
          {t("WORD_DETECTION.LABELS.LESSON")} {lessonStep}
        </Typography>
        <Typography sx={{ color: KslColors.textPrimary, fontWeight: 700 }}>
          {lesson.word}
        </Typography>
      </Breadcrumbs>
      {/* ── Main practice layout ─────────────────────────────────────── */}
      <WordDetectionLessonPracticeStep
        word={lesson.word}
        videoUrl={lesson.videoUrl}
        tip={tip}
        locale={locale}
        nextLessonId={nextLessonId}
        orderIndex={lesson.orderIndex}
        lessonStep={lessonStep}
        predictedLabel={capturedPrediction?.label ?? null}
        predictedConfidence={capturedPrediction?.confidence ?? null}
        displayConfidence={displayConfidence}
        displayLabel={displayLabel}
        continueEnabled={continueEnabled}
        retryWaiting={retryWaiting}
        liveLabel={livePrediction.label}
        liveConfidence={livePrediction.confidence}
        liveLabelMatches={livePrediction.labelMatches}
        livePredictionVisible={expiredLivePredictionSeq !== livePrediction.seq}
        predictorReady={predictorState === "ready"}
        recError={saveStatus === "error" ? t("WORD_DETECTION.LESSON.PROGRESS_SYNC_FAILED") : recError ?? landmarkerError ?? predictorError}
        isContinuing={isCompleting}
        progressSaveStatus={saveStatus}
        showRetryButton={continueEnabled && capturedPrediction != null}
        onRetry={handleRetry}
        onContinue={handleContinue}
        videoRef={videoRef}
        detectLandmarks={detectLandmarks}
        isLandmarkerReady={isLandmarkerReady}
        onDetection={handleDetection}
        onRawStreamReady={setRawStream}
      />
      <WordRecordingPreview
        open={isRecordingPreviewOpen}
        videoBlob={recordedBlob}
        word={lesson.word}
        confidence={capturedPrediction?.confidence ?? null}
        isUploading={isUploading}
        uploadError={uploadError}
        onDiscard={handleDiscardRecording}
        onUpload={handleUploadRecording}
      />

      <PermissionRequestDialog
        open={isPermissionOpen}
        description={`${t("DONATION.DESCRIPTION")}\n\n${t("WORD_DETECTION.LESSON.RECORDING_CONSENT")}`}
        onClose={handlePermissionClose}
        onSkip={handlePermissionSkip}
        onAgree={handlePermissionAgree}
      />
    </Stack>
  );
}
