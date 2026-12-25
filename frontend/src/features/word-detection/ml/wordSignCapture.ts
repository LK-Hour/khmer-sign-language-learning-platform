/**
 * Camera detections -> finished signs for the per-sign word models.
 *
 * Each detection goes through `HandActivity` (hands up? moving?) and the
 * `SignSegmenter` with a production preset. A finished sign is resampled onto
 * the 30 fps grid (`resampleSign`) and handed to `onSign`, ready to send as one
 * `predict_sign` message.
 */

import type { WordDetectionLandmarks } from "./useWordDetectionLandmarker";
import { buildRawFrame, resampleSign } from "./wordSequence";
import {
  HandActivity,
  SEGMENTER_PRESETS,
  SignSegmenter,
  type SegmenterOptions,
  type SegmenterPreset,
  type SegmenterState,
} from "./wordSignSegmenter";

export type CapturedSign = {
  /** Raw (N, 258) frames on the 30 fps grid. */
  frames: Float32Array[];
  reason: string;
  durationMs: number;
};

export type SignCaptureStatus = {
  state: SegmenterState;
  /** 0..1 towards finishing the sign (hands lowered / held still). */
  progress: number;
};

export const IDLE_CAPTURE_STATUS: SignCaptureStatus = { state: "IDLE", progress: 0 };

export class SignCapture {
  readonly options: SegmenterOptions;
  private activity: HandActivity;
  private segmenter: SignSegmenter;
  private times = new WeakMap<Float32Array, number>();
  private lastFrameTime = -Infinity;

  constructor(preset: SegmenterPreset) {
    this.options = SEGMENTER_PRESETS[preset];
    this.activity = new HandActivity(this.options.dropRatio);
    this.segmenter = new SignSegmenter(this.options);
  }

  get status(): SignCaptureStatus {
    return { state: this.segmenter.state, progress: this.segmenter.progress };
  }

  reset() {
    this.segmenter.reset();
    this.activity.reset();
    this.lastFrameTime = -Infinity;
  }

  /** Feed one camera detection; returns the sign when it has just finished. */
  feed(detection: WordDetectionLandmarks): CapturedSign | null {
    const { frameTime, frameWidth, frameHeight } = detection;
    if (frameTime == null || !frameWidth || !frameHeight || frameTime <= this.lastFrameTime) return null;
    this.lastFrameTime = frameTime;
    const [left = [], right = []] = detection.handLandmarks;
    const { up, motion } = this.activity.update(detection.poseLandmarks, left, right, frameWidth, frameHeight);
    const frame = buildRawFrame(detection.poseLandmarks, left, right);
    this.times.set(frame, frameTime);
    const finished = this.segmenter.update(frame, up, motion, frameTime / 1000);
    if (!finished || finished.frames.length === 0) return null;
    const timed = finished.frames.map((values) => ({ time: this.times.get(values) ?? frameTime, values }));
    return {
      frames: resampleSign(timed),
      reason: finished.reason,
      durationMs: timed[timed.length - 1].time - timed[0].time,
    };
  }
}
