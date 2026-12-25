"use client";

import { recordWordTiming } from "./wordTiming";
import {
  FilesetResolver,
  HandLandmarker,
  type NormalizedLandmark,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  WORD_RAW_FRAME_FEATURES,
  WORD_SEQUENCE_LENGTH,
  buildRawFrame,
  pruneHistory,
  resampleSequence,
  type TimedFrame,
} from "./wordSequence";
import { tNow } from "@/i18n/translateNow";

/** 30 consecutive frames at 30 fps, as in training. */
export const WORD_DETECTION_SEQUENCE_LENGTH = WORD_SEQUENCE_LENGTH;
/** Raw landmark values per frame (pose 132 + two hands 126); the backend builds the model features. */
export const WORD_DETECTION_TOTAL_FEATURES = WORD_RAW_FRAME_FEATURES;

const WASM_BASE =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm";
/** "full" is the equivalent of the live test's Holistic model_complexity=1. */
const POSE_MODEL_PATH = "/models/pose_landmarker_full.task";
const HAND_MODEL_PATH = "/models/hand_landmarker.task";
const POSE_LEFT_WRIST = 15;
const POSE_RIGHT_WRIST = 16;

type Landmarkers = { pose: PoseLandmarker; hand: HandLandmarker };

let landmarkersPromise: Promise<Landmarkers> | null = null;

const EMPTY_DETECTION: WordDetectionLandmarks = {
  poseLandmarks: [],
  handLandmarks: [],
  handDetected: false,
  sequenceFeatures: null,
};

export type WordDetectionLandmarks = {
  /** Pose landmarks (33) when a body was detected, for the overlay. */
  poseLandmarks: NormalizedLandmark[];
  /** Always [left, right] in the live test's (Holistic) sense; an empty array when that hand is missing. */
  handLandmarks: NormalizedLandmark[][];
  /** True when at least one hand was detected in this frame. */
  handDetected: boolean;
  /** Flattened row-major (30, 258) raw sequence on a 30 fps grid, or null before any valid frame. */
  sequenceFeatures: Float32Array | null;
  /** Timestamp of an actual camera detection, used to reject frozen frames. */
  detectedAt?: number;
  /** Capture time of this frame (ms, `frameTimeMs` or now): the per-sign 30 fps grid. */
  frameTime?: number;
  /** Source size in pixels: the sign segmenter measures motion and the rest line in pixels. */
  frameWidth?: number;
  frameHeight?: number;
};

/**
 * Pose + hands -- the parts of Holistic the word model uses, as two calls.
 * A dedicated hand detector finds hands anywhere in the frame; Holistic only
 * looks around the pose wrists and loses hands when a wrist is misplaced. It
 * also skips Holistic's face mesh, which the model never reads.
 * Settings mirror the live test (confidence 0.5, model complexity "full").
 * VIDEO mode tracks across frames like the live test's static_image_mode=False.
 */
async function createLandmarkers(): Promise<Landmarkers> {
  const vision = await FilesetResolver.forVisionTasks(WASM_BASE);
  const [pose, hand] = await Promise.all([
    PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: POSE_MODEL_PATH, delegate: "GPU" },
      runningMode: "VIDEO",
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    }),
    HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: HAND_MODEL_PATH, delegate: "GPU" },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    }),
  ]);
  return { pose, hand };
}

async function loadLandmarkers(): Promise<Landmarkers> {
  if (!landmarkersPromise) {
    // A failed load (e.g. "kGpuService": the browser has no WebGL, which
    // MediaPipe needs even on the CPU delegate) is not cached: a later mount
    // retries instead of reusing the rejected promise.
    landmarkersPromise = createLandmarkers().catch((error: unknown) => {
      landmarkersPromise = null;
      throw error;
    });
  }
  return landmarkersPromise;
}

function squaredDistance(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

/**
 * Put detected hands into Holistic's [left, right] slots. Holistic attaches
 * each hand to the pose wrist it belongs to, so match every hand's wrist to the
 * nearest pose wrist (15 = left, 16 = right). Without a pose, fall back to image
 * position: the pose's left side always has the larger x, because the model assumes
 * the person faces the camera (true of a mirrored image too).
 */
export function assignHands(
  hands: NormalizedLandmark[][],
  pose: NormalizedLandmark[],
): [NormalizedLandmark[], NormalizedLandmark[]] {
  const detected = hands.filter((hand) => hand.length > 0).slice(0, 2);
  if (detected.length === 0) return [[], []];

  if (pose.length > POSE_RIGHT_WRIST) {
    const leftWrist = pose[POSE_LEFT_WRIST];
    const rightWrist = pose[POSE_RIGHT_WRIST];
    const leftScore = (hand: NormalizedLandmark[]) =>
      squaredDistance(hand[0], leftWrist) - squaredDistance(hand[0], rightWrist);

    if (detected.length === 1) {
      return leftScore(detected[0]) <= 0 ? [detected[0], []] : [[], detected[0]];
    }
    const [a, b] = detected;
    return leftScore(a) <= leftScore(b) ? [a, b] : [b, a];
  }

  const byX = [...detected].sort((a, b) => b[0].x - a[0].x);
  if (byX.length === 1) return byX[0][0].x >= 0.5 ? [byX[0], []] : [[], byX[0]];
  return [byX[0], byX[1]];
}

function createOffscreenCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.style.position = "fixed";
  canvas.style.top = "-9999px";
  canvas.style.left = "-9999px";
  canvas.style.width = "1px";
  canvas.style.height = "1px";
  return canvas;
}

function copyFrameToCanvas(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
): void {
  const { videoWidth: width, videoHeight: height } = video;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
}

/**
 * Detection runs on the unmirrored camera frame: the word models were trained on the
 * camera's own view, like the trainers' realtime scripts ("detection is never
 * mirrored"). Mirroring puts the right hand in the model's left-hand slot. Flip
 * the preview and the overlay with CSS instead.
 */
export function useWordDetectionLandmarker() {
  const landmarkersRef = useRef<Landmarkers | null>(null);
  const runtimeFailedRef = useRef(false);
  const loggedDetectErrorRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const framesRef = useRef<TimedFrame[]>([]);
  const lastTimestampRef = useRef(0);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const canvas = createOffscreenCanvas();
    document.body.appendChild(canvas);
    canvasRef.current = canvas;
    ctxRef.current = canvas.getContext("2d")!;

    loadLandmarkers()
      .then((landmarkers) => {
        if (cancelled) return;
        landmarkersRef.current = landmarkers;
        setIsReady(true);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : tNow("RUNTIME.WORD_MODELS_LOAD_FAILED"),
        );
      });

    return () => {
      cancelled = true;
      document.body.removeChild(canvas);
      canvasRef.current = null;
      ctxRef.current = null;
    };
  }, []);

  const resetSequence = useCallback(() => {
    framesRef.current = [];
  }, []);

  /**
   * `frameTimeMs` timestamps the frame for 30 fps resampling; defaults to now.
   * Pass the video's media time when playing a file (possibly slowed down).
   */
  const detectLandmarks = useCallback((video: HTMLVideoElement, frameTimeMs?: number): WordDetectionLandmarks => {
    const landmarkers = landmarkersRef.current;
    const canvas = canvasRef.current;
    const ctx = ctxRef.current;

    if (runtimeFailedRef.current || !landmarkers || !canvas || !ctx) {
      return EMPTY_DETECTION;
    }

    const { videoWidth: sourceWidth, videoHeight: sourceHeight } = video;
    if (sourceWidth <= 0 || sourceHeight <= 0) {
      return EMPTY_DETECTION;
    }

    const started = performance.now();
    copyFrameToCanvas(video, canvas, ctx);
    const now = performance.now();
    // VIDEO mode needs strictly increasing timestamps.
    const timestamp = Math.max(now, lastTimestampRef.current + 1);
    lastTimestampRef.current = timestamp;

    try {
      // Pass the canvas directly: no getImageData GPU->CPU readback.
      const poseResult = landmarkers.pose.detectForVideo(canvas, timestamp);
      const handResult = landmarkers.hand.detectForVideo(canvas, timestamp);
      const pose = poseResult.landmarks?.[0] ?? [];
      const [left, right] = assignHands(handResult.landmarks ?? [], pose);
      const handLandmarks = [left, right];
      const handDetected = left.length > 0 || right.length > 0;
      const frameTime = frameTimeMs ?? now;
      const frameInfo = { frameTime, frameWidth: sourceWidth, frameHeight: sourceHeight };

      // Only accumulate frames with a hand: all-zero frames make the model emit
      // a phantom default prediction.
      if (!handDetected) {
        framesRef.current = [];
        recordWordTiming("landmarks", started);
        return {
          poseLandmarks: pose,
          handLandmarks,
          handDetected: false,
          detectedAt: performance.now(),
          sequenceFeatures: null,
          ...frameInfo,
        };
      }

      const frame = buildRawFrame(pose, left, right);
      framesRef.current = pruneHistory([...framesRef.current, { time: frameTime, values: frame }], frameTime);

      const frames = framesRef.current;
      let sequence: Float32Array | null = null;
      recordWordTiming("landmarks", started);
      return {
        detectedAt: performance.now(),
        poseLandmarks: pose,
        handLandmarks,
        handDetected: true,
        ...frameInfo,
        // Lazy: overlays run at 30 fps; sequences are needed only on sends.
        get sequenceFeatures() {
          sequence ??= resampleSequence(frames);
          return sequence;
        },
      };
    } catch (detectError) {
      if (!loggedDetectErrorRef.current) {
        loggedDetectErrorRef.current = true;
        console.warn("Landmark detection failed", detectError);
      }
      return EMPTY_DETECTION;
    }
  }, []);

  return {
    isReady,
    error,
    detectLandmarks,
    resetSequence,
  };
}
