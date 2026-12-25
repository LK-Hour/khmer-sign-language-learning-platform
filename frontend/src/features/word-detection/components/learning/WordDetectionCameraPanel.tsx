"use client";

import { cameraErrorKey } from "@/features/shared/cameraError";
import FaceCoverOverlay, { type FaceCoverStatus } from "@/features/face-cover/FaceCoverOverlay";
import FaceMaskLayers from "@/features/face-cover/FaceMaskLayers";
import FaceMaskPicker from "@/features/face-cover/FaceMaskPicker";
import { toFaceCoverAppearance, useFaceMaskPreference } from "@/features/face-cover/useFaceMaskPreference";
import { DrawingUtils, HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import { Stack, Typography } from "@mui/material";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { WordDetectionLandmarks } from "@/features/word-detection/ml/useWordDetectionLandmarker";
import { useTranslation } from "@/i18n/useTranslation";
import { KslColors, KslFontSizes, KslRadii } from "@/theme/theme";
import {
  HAND_CONNECTOR_STYLE,
  HAND_POINT_STYLE,
  POSE_CONNECTOR_STYLE,
  POSE_POINT_STYLE,
} from "@/features/shared/landmarkStyles";

/** Detect at 30 fps, the model's frame rate; the overlay still redraws every animation frame. */
const OVERLAY_DETECTION_INTERVAL_MS = 1000 / 30;

const EMPTY_DETECTION: WordDetectionLandmarks = {
  poseLandmarks: [],
  handLandmarks: [],
  handDetected: false,
  sequenceFeatures: null,
};

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

function landmarkKey(detection: WordDetectionLandmarks): string {
  const poseKey = detection.poseLandmarks
    .map((point) => `${point.x.toFixed(3)},${point.y.toFixed(3)}`)
    .join("|");
  const handKey = detection.handLandmarks
    .map((hand) => hand.map((point) => `${point.x.toFixed(3)},${point.y.toFixed(3)}`).join("|"))
    .join("~");
  return `${poseKey}::${handKey}`;
}

type WordDetectionCameraPanelProps = {
  videoRef?: RefObject<HTMLVideoElement | null>;
  detectLandmarks: (video: HTMLVideoElement) => WordDetectionLandmarks;
  isLandmarkerReady: boolean;
  onDetection?: (detection: WordDetectionLandmarks) => void;
  /** Show the privacy menu (top-right) and apply the learner's choice. Display only. */
  showFaceMask?: boolean;
  onRawStreamReady?: (stream: MediaStream | null) => void;
  /** Corner radius of the camera frame in px. Defaults to the lesson style. */
  borderRadius?: number;
  /** "cover" fills the frame (may crop); "contain" shows the whole image (may letterbox). */
  objectFit?: "cover" | "contain";
};

export default function WordDetectionCameraPanel({
  videoRef: externalVideoRef,
  detectLandmarks,
  isLandmarkerReady,
  onDetection,
  onRawStreamReady,
  showFaceMask = false,
  borderRadius = KslRadii.signImage,
  objectFit = "cover",
}: WordDetectionCameraPanelProps) {
  const { t } = useTranslation();
  const internalVideoRef = useRef<HTMLVideoElement>(null);
  const videoRef = externalVideoRef ?? internalVideoRef;
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const lastDetectionRef = useRef<WordDetectionLandmarks>(EMPTY_DETECTION);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [faceMask] = useFaceMaskPreference();
  const [faceMaskStatus, setFaceMaskStatus] = useState<FaceCoverStatus>("disabled");
  const faceCoverAppearance = showFaceMask ? toFaceCoverAppearance(faceMask) : null;

  const startCamera = useCallback(async () => {
    setCameraError(null);
    stopStream(streamRef.current);
    streamRef.current = null;
    onRawStreamReady?.(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(t("FINGER_SPELLING.LESSON.CAMERA_UNAVAILABLE"));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      onRawStreamReady?.(stream);

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
    } catch (err) {
      onRawStreamReady?.(null);
      setCameraError(t(cameraErrorKey(err)));
    }
  }, [onRawStreamReady, t, videoRef]);

  useEffect(() => {
    const timer = window.setTimeout(() => void startCamera(), 0);
    return () => {
      window.clearTimeout(timer);
      stopStream(streamRef.current);
      onRawStreamReady?.(null);
    };
  }, [onRawStreamReady, startCamera]);

  useEffect(() => {
    if (!isLandmarkerReady || cameraError) return;

    let animationFrame = 0;
    let lastDetectionAt = 0;
    let lastVideoTime = -1;
    let lastDrawnKey = "";
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const drawingUtils = new DrawingUtils(ctx);

    const drawOverlay = (now: number) => {
      const video = videoRef.current;

      if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) {
        animationFrame = window.requestAnimationFrame(drawOverlay);
        return;
      }

      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }

      // Small tolerance so 60 Hz animation frames (16.7 ms) land on every 2nd frame.
      if (video.currentTime !== lastVideoTime && now - lastDetectionAt >= OVERLAY_DETECTION_INTERVAL_MS - 4) {
        lastDetectionAt = now;
        lastVideoTime = video.currentTime;
        const detection = detectLandmarks(video);
        lastDetectionRef.current = detection;
        onDetection?.(detection);
      }

      const detection = lastDetectionRef.current;
      const key = landmarkKey(detection);

      if (key !== lastDrawnKey) {
        lastDrawnKey = key;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const pose = detection.poseLandmarks;
        // Every point the word models read: all 33 pose points (face, arms, hips, legs)
        // and 21 per hand. Points outside the picture (usually the legs) fall off the canvas.
        if (pose.length > 0) {
          drawingUtils.drawConnectors(pose, PoseLandmarker.POSE_CONNECTIONS, POSE_CONNECTOR_STYLE);
          drawingUtils.drawLandmarks(pose, POSE_POINT_STYLE);
        }

        for (const hand of detection.handLandmarks) {
          drawingUtils.drawConnectors(hand, HandLandmarker.HAND_CONNECTIONS, HAND_CONNECTOR_STYLE);
          drawingUtils.drawLandmarks(hand, HAND_POINT_STYLE);
        }
      }

      animationFrame = window.requestAnimationFrame(drawOverlay);
    };

    animationFrame = window.requestAnimationFrame(drawOverlay);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      lastDrawnKey = "";
    };
  }, [cameraError, detectLandmarks, isLandmarkerReady, onDetection, videoRef]);

  return (
    <Stack
      sx={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        border: `1px solid ${KslColors.border}`,
        borderRadius: `${borderRadius}px`,
        bgcolor: KslColors.primaryLighter,
      }}
    >
      {!cameraError ? (
        <>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            style={{
              width: "100%",
              height: "100%",
              objectFit,
              display: "block",
              transform: "scaleX(-1)",
            }}
          />
          <canvas
            ref={overlayCanvasRef}
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit,
              pointerEvents: "none",
              zIndex: 2,
              // Landmarks are in the camera's own (unmirrored) view, see
              // useWordDetectionLandmarker: flip them like the video above.
              transform: "scaleX(-1)",
            }}
          />
          {showFaceMask ? (
            <>
              <FaceCoverOverlay
                videoRef={videoRef}
                enabled={faceCoverAppearance !== null}
                appearance={faceCoverAppearance ?? undefined}
                onStatusChange={setFaceMaskStatus}
                objectFit={objectFit}
              />
              <FaceMaskLayers value={faceMask} status={faceMaskStatus} />
            </>
          ) : null}
        </>
      ) : (
        <Stack
          sx={{
            width: "100%",
            height: "100%",
            alignItems: "center",
            justifyContent: "center",
            px: 3,
          }}
        >
          <Typography
            variant="body2"
            color="common.white"
            sx={{ fontSize: KslFontSizes.md, textAlign: "center" }}
          >
            {cameraError}
          </Typography>
        </Stack>
      )}
      {/* Outside the camera branch so the choice can be set before a camera exists. */}
      {showFaceMask ? <FaceMaskPicker /> : null}
    </Stack>
  );
}
