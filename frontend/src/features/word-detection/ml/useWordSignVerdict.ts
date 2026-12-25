"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { TranslationKey } from "@/i18n/translations";

import type { WordSignDomain, WordSignResult } from "./useWordRealtimePredictor";
import { useWordSignCapture } from "./useWordSignCapture";
import type { CapturedSign } from "./wordSignCapture";
import { SEGMENTER_PRESETS } from "./wordSignSegmenter";

/** One accepted sign: the same shape the lesson/practice retry logic already uses. */
export type WordSignVerdict = { label: string; confidence: number; seq: number };

export type WordSignOutcome = "idle" | "analyzing" | "not_sure" | "too_short" | "no_hands" | "accepted";

export type WordSignFeedback = {
  outcome: WordSignOutcome;
  label: string | null;
  confidence: number;
  labelMatches: boolean | null;
  seq: number;
};

const EMPTY_FEEDBACK: WordSignFeedback = { outcome: "idle", label: null, confidence: 0, labelMatches: null, seq: 0 };
const ACCEPT_CONFIDENCE = SEGMENTER_PRESETS.learning.threshold * 100;

type Options = {
  /** Signs finished while false are dropped (verdict pending, retry wait, passed). */
  listening: boolean;
  targetLabel: string;
  domain?: WordSignDomain;
  predictSign: (
    frames: Float32Array[], options: { domain: WordSignDomain; targetLabel?: string },
  ) => Promise<WordSignResult>;
  onVerdict: (verdict: WordSignVerdict) => void;
};

/**
 * Lessons and chapter practice: one sign, one verdict. The "learning" segmenter
 * preset records each sign; the education model predicts it once. A verdict at
 * >= 70% goes to `onVerdict` (right or wrong word: the retry logic decides);
 * below that the learner is asked to sign again.
 */
export function useWordSignVerdict({
  listening, targetLabel, domain = "education", predictSign, onVerdict,
}: Options) {
  const [feedback, setFeedback] = useState<WordSignFeedback>(EMPTY_FEEDBACK);
  const listeningRef = useRef(listening);
  const targetRef = useRef(targetLabel);
  const onVerdictRef = useRef(onVerdict);
  const seqRef = useRef(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    listeningRef.current = listening;
    targetRef.current = targetLabel;
    onVerdictRef.current = onVerdict;
  }, [listening, onVerdict, targetLabel]);

  const onSign = useCallback((sign: CapturedSign) => {
    // One sign at a time: a verdict is pending or the attempt is not open.
    if (!listeningRef.current || inFlightRef.current) return;
    inFlightRef.current = true;
    setFeedback((prev) => ({ ...prev, outcome: "analyzing" }));
    predictSign(sign.frames, { domain, targetLabel: targetRef.current })
      .then((result) => {
        if (result.stale) return;
        const seq = ++seqRef.current;
        if (result.rejected || !result.label) {
          const outcome = result.rejected === "no_hands" ? "no_hands" : "too_short";
          setFeedback({ ...EMPTY_FEEDBACK, outcome, seq });
          return;
        }
        const accepted = result.confidence >= ACCEPT_CONFIDENCE;
        setFeedback({
          outcome: accepted ? "accepted" : "not_sure",
          label: result.label,
          confidence: result.confidence,
          labelMatches: result.labelMatches,
          seq,
        });
        if (accepted && listeningRef.current) {
          onVerdictRef.current({ label: result.label, confidence: result.confidence, seq });
        }
      })
      .catch(() => setFeedback((prev) => ({ ...prev, outcome: "idle" })))
      .finally(() => {
        inFlightRef.current = false;
      });
  }, [domain, predictSign]);

  const { feed, reset: resetCapture, status } = useWordSignCapture("learning", onSign);

  const reset = useCallback(() => {
    resetCapture();
    inFlightRef.current = false;
    setFeedback(EMPTY_FEEDBACK);
  }, [resetCapture]);

  let hintKey: TranslationKey | null = null;
  if (listening) {
    if (feedback.outcome === "analyzing") hintKey = "WORD_DETECTION.LESSON.SIGN_ANALYZING";
    else if (status.state === "SIGNING") hintKey = "WORD_DETECTION.LESSON.SIGN_RECORDING";
    else if (status.state === "WAIT") hintKey = "WORD_DETECTION.LESSON.SIGN_WAIT";
    else if (feedback.outcome === "not_sure") hintKey = "WORD_DETECTION.LESSON.SIGN_NOT_SURE";
    else if (feedback.outcome === "too_short") hintKey = "WORD_DETECTION.LESSON.SIGN_TOO_SHORT";
    else if (feedback.outcome === "no_hands") hintKey = "WORD_DETECTION.LESSON.SIGN_NO_HANDS";
    else hintKey = "WORD_DETECTION.LESSON.SIGN_IDLE";
  }

  return { feed, reset, status, feedback, hintKey };
}
