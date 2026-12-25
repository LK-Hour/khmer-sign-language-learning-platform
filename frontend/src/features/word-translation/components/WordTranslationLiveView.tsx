"use client";

import { alpha, Box, LinearProgress, Paper, Stack, Typography } from "@mui/material";
import { useCallback, useEffect, useRef, useState } from "react";

import WordDetectionCameraPanel from "@/features/word-detection/components/learning/WordDetectionCameraPanel";
import { useWordDetectionLandmarker } from "@/features/word-detection/ml/useWordDetectionLandmarker";
import { useWordRealtimePredictor } from "@/features/word-detection/ml/useWordRealtimePredictor";
import { useWordSignCapture } from "@/features/word-detection/ml/useWordSignCapture";
import type { CapturedSign } from "@/features/word-detection/ml/wordSignCapture";
import { SEGMENTER_PRESETS } from "@/features/word-detection/ml/wordSignSegmenter";
import { useTranslation } from "@/i18n/useTranslation";
import { KslColors, KslFontSizes, KslRadii } from "@/theme/theme";

import { getTranslationDomain, type TranslationDomain } from "../domains";
import { TranscriptQueue } from "../transcriptQueue";
import TranslationOutputPanel, { type TranslatedWord } from "./TranslationOutputPanel";

type CurrentPrediction = { label: string; confidence: number; sure: boolean };

const ACCEPT_CONFIDENCE = SEGMENTER_PRESETS.translation.threshold * 100;

/**
 * Continuous translation: the "translation" segmenter preset ends a sign only
 * when the hands are lowered (>= 0.3 s), each finished sign is predicted once
 * by the selected domain's model, and accepted words (>= 70%) are appended to
 * the transcript in signing order.
 */
export default function WordTranslationLiveView({ domain }: { domain: TranslationDomain }) {
  const { t } = useTranslation();
  const config = getTranslationDomain(domain);
  const { detectLandmarks, isReady: isLandmarkerReady, error: landmarkerError } = useWordDetectionLandmarker();
  const {
    connect,
    disconnect,
    predictSign,
    resetLivePrediction,
    connectionState,
    error: predictorError,
  } = useWordRealtimePredictor();

  const [currentPrediction, setCurrentPrediction] = useState<CurrentPrediction | null>(null);
  const [transcript, setTranscript] = useState<TranslatedWord[]>([]);
  const queueRef = useRef(new TranscriptQueue<TranslatedWord>());
  const domainRef = useRef(domain);
  const connectionRef = useRef(connectionState);
  const wordIdRef = useRef(0);

  useEffect(() => {
    connectionRef.current = connectionState;
  }, [connectionState]);

  useEffect(() => {
    connect();
    return () => disconnect();
  }, [connect, disconnect]);

  const onSign = useCallback((sign: CapturedSign) => {
    if (connectionRef.current !== "ready") return;
    const queue = queueRef.current;
    const slot = queue.reserve();
    const release = (word: TranslatedWord | null) => {
      const words = queue.settle(slot, word);
      if (words.length) setTranscript((prev) => [...prev, ...words]);
    };
    predictSign(sign.frames, { domain: domainRef.current })
      .then((result) => {
        if (result.stale) return release(null);
        if (result.rejected || !result.label) return release(null);
        const sure = result.confidence >= ACCEPT_CONFIDENCE;
        setCurrentPrediction({ label: result.label, confidence: result.confidence, sure });
        release(sure ? { id: ++wordIdRef.current, label: result.label, confidence: result.confidence } : null);
      })
      .catch(() => release(null));
  }, [predictSign]);

  const { feed, reset: resetCapture, status: captureStatus } = useWordSignCapture("translation", onSign);

  // Words from one model's vocabulary must not mix with the other's, so the
  // output resets when the domain changes (without remounting the camera).
  const [prevDomain, setPrevDomain] = useState(domain);
  if (prevDomain !== domain) {
    setPrevDomain(domain);
    setCurrentPrediction(null);
    setTranscript([]);
  }
  useEffect(() => {
    domainRef.current = domain;
    queueRef.current.clear();
    resetLivePrediction(); // in-flight signs of the old domain come back stale
    resetCapture();
  }, [domain, resetCapture, resetLivePrediction]);

  const handleClear = useCallback(() => {
    queueRef.current.clear();
    resetLivePrediction();
    setTranscript([]);
    setCurrentPrediction(null);
  }, [resetLivePrediction]);

  const ready = connectionState === "ready";
  const statusText = !ready
    ? t("WORD_TRANSLATION.LIVE.CONNECTING")
    : captureStatus.state === "SIGNING"
      ? t("WORD_TRANSLATION.LIVE.SIGN_RECORDING")
      : captureStatus.state === "WAIT"
        ? t("WORD_TRANSLATION.LIVE.SIGN_WAIT")
        : currentPrediction && !currentPrediction.sure
          ? t("WORD_TRANSLATION.LIVE.NOT_SURE")
          : t("WORD_TRANSLATION.LIVE.SIGN_IDLE");
  const problem = landmarkerError ?? (connectionState === "error" ? predictorError : null);

  return (
    <Stack spacing={1.5}>
      {problem ? (
        <Paper
          elevation={0}
          sx={{
            p: 1.5,
            border: `1px solid ${KslColors.warning}`,
            borderRadius: `${KslRadii.card}px`,
            bgcolor: KslColors.errorLighter,
          }}
        >
          <Typography sx={{ color: KslColors.warning, fontSize: KslFontSizes.sm }}>{problem}</Typography>
        </Paper>
      ) : null}

      {/* ── Camera ───────────────────────────────────────────────────── */}
      {/* Full width at the stream's 4:3, capped in height; "contain" keeps the whole frame visible. */}
      <Box
        sx={{
          position: "relative",
          width: "100%",
          aspectRatio: "4 / 3",
          maxHeight: { xs: 360, md: 560 },
        }}
      >
        <WordDetectionCameraPanel
          detectLandmarks={detectLandmarks}
          isLandmarkerReady={isLandmarkerReady}
          onDetection={feed}
          showFaceMask
          borderRadius={KslRadii.card}
          objectFit="contain"
        />
        <Paper
          elevation={0}
          role="status"
          aria-live="polite"
          sx={{
            position: "absolute",
            top: 12,
            left: 12,
            right: 12,
            maxWidth: 420,
            px: 1.5,
            py: 1,
            borderRadius: `${KslRadii.md}px`,
            bgcolor: alpha(KslColors.white, 0.92),
            pointerEvents: "none",
          }}
        >
          <Typography sx={{ color: KslColors.textPrimary, fontSize: KslFontSizes.sm, fontWeight: 700 }}>
            {statusText}
          </Typography>
          <Typography sx={{ color: KslColors.textSecondary, fontSize: KslFontSizes.xs }}>
            {t("WORD_TRANSLATION.LIVE.PAUSE_HINT")}
          </Typography>
          {captureStatus.state === "SIGNING" ? (
            <LinearProgress
              variant="determinate"
              value={captureStatus.progress * 100}
              sx={{
                mt: 0.75,
                height: 4,
                borderRadius: `${KslRadii.button}px`,
                bgcolor: config.accentLighter,
                "& .MuiLinearProgress-bar": { bgcolor: config.accent },
              }}
            />
          ) : null}
        </Paper>
      </Box>

      {/* ── Translation response ─────────────────────────────────────── */}
      <TranslationOutputPanel
        accent={config.accent}
        accentSoft={config.accentSoft}
        currentLabel={currentPrediction?.label ?? null}
        currentConfidence={currentPrediction?.confidence ?? null}
        transcript={transcript}
        onClear={handleClear}
      />
    </Stack>
  );
}
