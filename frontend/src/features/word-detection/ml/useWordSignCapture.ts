"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { WordDetectionLandmarks } from "./useWordDetectionLandmarker";
import { IDLE_CAPTURE_STATUS, SignCapture, type CapturedSign, type SignCaptureStatus } from "./wordSignCapture";
import { SEGMENTER_PRESETS, type SegmenterPreset } from "./wordSignSegmenter";

/**
 * React wrapper around `SignCapture`. Call `feed` from the camera panel's
 * `onDetection`; `onSign` fires once per finished sign. `status` re-renders only
 * when the state or the (10%-rounded) finish progress changes.
 */
export function useWordSignCapture(preset: SegmenterPreset, onSign: (sign: CapturedSign) => void) {
  const captureRef = useRef<{ preset: SegmenterPreset; capture: SignCapture } | null>(null);
  const onSignRef = useRef(onSign);
  const [status, setStatus] = useState<SignCaptureStatus>(IDLE_CAPTURE_STATUS);
  const statusRef = useRef(status);

  useEffect(() => {
    onSignRef.current = onSign;
  }, [onSign]);

  const publish = useCallback((next: SignCaptureStatus) => {
    const rounded = { state: next.state, progress: Math.round(next.progress * 10) / 10 };
    const prev = statusRef.current;
    if (prev.state === rounded.state && prev.progress === rounded.progress) return;
    statusRef.current = rounded;
    setStatus(rounded);
  }, []);

  const feed = useCallback((detection: WordDetectionLandmarks) => {
    // Created lazily (and again if the preset changes) so no effect has to set state.
    if (captureRef.current?.preset !== preset) captureRef.current = { preset, capture: new SignCapture(preset) };
    const { capture } = captureRef.current;
    const sign = capture.feed(detection);
    publish(capture.status);
    if (sign) onSignRef.current(sign);
  }, [preset, publish]);

  const reset = useCallback(() => {
    captureRef.current?.capture.reset();
    publish(IDLE_CAPTURE_STATUS);
  }, [publish]);

  return { feed, reset, status, options: SEGMENTER_PRESETS[preset] };
}
