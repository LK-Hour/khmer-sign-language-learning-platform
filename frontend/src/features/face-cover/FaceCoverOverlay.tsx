"use client";

import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { KslColors } from "@/theme/theme";

export type FaceCoverStatus = "disabled" | "loading" | "searching" | "tracking" | "error";
export type FaceCoverAppearance = "solid" | "blur" | "avatar";

export type FaceCoverOverlayProps = {
  videoRef: RefObject<HTMLVideoElement | null>;
  enabled?: boolean;
  /** Match the source video's CSS transform. Detection uses unmirrored frames. */
  mirrored?: boolean;
  /** Match the source video's object-fit; both must use centered object-position. */
  objectFit?: "cover" | "contain";
  appearance?: FaceCoverAppearance;
  onStatusChange?: (status: FaceCoverStatus) => void;
};

export const COVER_COLOR = KslColors.mediaCover;
const WASM_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm";
// Ordered outer boundary of MediaPipe's face mesh: forehead, cheeks, chin.
const FACE_OUTLINE = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
  397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
  172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
/** Keep covering a lost face this long while the detector re-acquires it. */
export const HOLD_MS = 800;
/** Never extrapolate a lost face's motion further ahead than this. */
const MAX_EXTRAPOLATE_MS = 150;
/** Faces whose centers moved less than this (normalized) are the same person. */
const MATCH_DISTANCE = 0.3;
const BASE_MARGIN = 1.03;

type Point = { x: number; y: number };
type FaceTrack = { outline: Point[]; vx: number; vy: number; seenAt: number };

function centerOf(outline: Point[]): Point {
  return {
    x: outline.reduce((sum, point) => sum + point.x, 0) / outline.length,
    y: outline.reduce((sum, point) => sum + point.y, 0) / outline.length,
  };
}

/**
 * Pair new detections with existing tracks by nearest center, so a fast head
 * turn keeps its velocity and briefly missed faces stay covered for HOLD_MS.
 */
export function updateTracks(tracks: FaceTrack[], outlines: Point[][], now: number): FaceTrack[] {
  const unmatched = [...tracks];
  const next: FaceTrack[] = outlines.map((outline) => {
    const center = centerOf(outline);
    let best = -1;
    let bestDistance = MATCH_DISTANCE;
    unmatched.forEach((track, index) => {
      const previous = centerOf(track.outline);
      const distance = Math.hypot(center.x - previous.x, center.y - previous.y);
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    });
    if (best < 0) return { outline, vx: 0, vy: 0, seenAt: now };
    const [track] = unmatched.splice(best, 1);
    const previous = centerOf(track.outline);
    const elapsed = Math.max(1, now - track.seenAt);
    // Light smoothing so one jittery frame does not fling the held cover.
    return {
      outline,
      vx: track.vx * 0.4 + ((center.x - previous.x) / elapsed) * 0.6,
      vy: track.vy * 0.4 + ((center.y - previous.y) / elapsed) * 0.6,
      seenAt: now,
    };
  });
  return [...next, ...unmatched.filter((track) => now - track.seenAt < HOLD_MS)];
}

/** Where to draw a track now, and how much margin to add for its motion and age. */
export function projectTrack(track: FaceTrack, now: number): { outline: Point[]; margin: number } {
  const age = Math.max(0, now - track.seenAt);
  const lead = Math.min(age, MAX_EXTRAPOLATE_MS);
  const dx = track.vx * lead;
  const dy = track.vy * lead;
  // Speed in face-frame units per 30 fps frame; fast moves get a larger cover
  // because the mesh trails the head by about one detection frame.
  const speed = Math.hypot(track.vx, track.vy) * (1000 / 30);
  const margin = BASE_MARGIN + Math.min(0.25, speed * 2.5) + Math.min(1, age / HOLD_MS) * 0.3;
  return {
    outline: dx || dy ? track.outline.map((point) => ({ x: point.x + dx, y: point.y + dy })) : track.outline,
    margin,
  };
}

/**
 * Optional display-only layer. Mount in the same positioned container as the
 * video. It never changes the video, camera tracks, or recognition input.
 */
export default function FaceCoverOverlay({
  videoRef,
  enabled = true,
  mirrored = true,
  objectFit = "cover",
  appearance = "solid",
  onStatusChange,
}: FaceCoverOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const blurLayerRef = useRef<HTMLCanvasElement | null>(null);
  const notify = useEffectEvent((status: FaceCoverStatus) => onStatusChange?.(status));
  const paintFace = useEffectEvent((
    context: CanvasRenderingContext2D,
    video: HTMLVideoElement,
    outline: Point[],
    margin: number,
  ) => {
    // Expand the actual contour to cover edge pixels without changing the
    // shape into a bounding ellipse; margin grows with motion and track age.
    const centerX = outline.reduce((sum, point) => sum + point.x, 0) / outline.length;
    const centerY = outline.reduce((sum, point) => sum + point.y, 0) / outline.length;
    const minX = Math.min(...outline.map((point) => point.x));
    const maxX = Math.max(...outline.map((point) => point.x));
    const minY = Math.min(...outline.map((point) => point.y));
    const maxY = Math.max(...outline.map((point) => point.y));
    const faceWidth = (maxX - minX) * video.videoWidth;
    const faceHeight = (maxY - minY) * video.videoHeight;
    const traceOutline = (target: CanvasRenderingContext2D) => {
      target.beginPath();
      outline.forEach((point, index) => {
        const x = (centerX + (point.x - centerX) * margin) * video.videoWidth;
        const y = (centerY + (point.y - centerY) * margin) * video.videoHeight;
        if (index === 0) target.moveTo(x, y);
        else target.lineTo(x, y);
      });
      target.closePath();
    };
    context.save();
    context.globalAlpha = 1;
    if (appearance === "blur") {
      const layer = blurLayerRef.current ?? document.createElement("canvas");
      blurLayerRef.current = layer;
      if (layer.width !== video.videoWidth || layer.height !== video.videoHeight) {
        layer.width = video.videoWidth;
        layer.height = video.videoHeight;
      }
      const layerContext = layer.getContext("2d");
      if (!layerContext) throw new Error("Blur canvas is unavailable");
      layerContext.clearRect(0, 0, layer.width, layer.height);
      layerContext.save();
      // Scale blur to the face, rather than flattening a small face into one color.
      layerContext.filter = `blur(${Math.max(4, Math.min(18, faceWidth * 0.07))}px)`;
      layerContext.drawImage(video, 0, 0, layer.width, layer.height);
      // A softly blurred alpha mask blends the contour into the original frame.
      layerContext.globalCompositeOperation = "destination-in";
      layerContext.filter = `blur(${Math.max(2, Math.min(6, faceWidth * 0.025))}px)`;
      traceOutline(layerContext);
      layerContext.fillStyle = "#fff";
      layerContext.fill();
      layerContext.restore();
      context.globalAlpha = 0.94;
      context.drawImage(layer, 0, 0);
    } else if (appearance === "avatar") {
      // A canvas cartoon uses the tracked silhouette and head tilt, without
      // rendering any original facial pixels or loading additional assets.
      traceOutline(context);
      const gradient = context.createLinearGradient(0, minY * video.videoHeight, 0, maxY * video.videoHeight);
      gradient.addColorStop(0, "#fde68a");
      gradient.addColorStop(1, "#f59e0b");
      context.fillStyle = gradient;
      context.fill();
      context.clip();
      context.translate(centerX * video.videoWidth, centerY * video.videoHeight);
      const forehead = outline[0];
      const chin = outline[18];
      context.rotate(Math.atan2((chin.y - forehead.y) * video.videoHeight, (chin.x - forehead.x) * video.videoWidth) - Math.PI / 2);
      context.fillStyle = COVER_COLOR;
      for (const direction of [-1, 1]) {
        context.beginPath();
        context.ellipse(direction * faceWidth * 0.19, -faceHeight * 0.08, faceWidth * 0.055, faceHeight * 0.065, 0, 0, Math.PI * 2);
        context.fill();
      }
      context.strokeStyle = COVER_COLOR;
      context.lineWidth = Math.max(2, faceWidth * 0.025);
      context.lineCap = "round";
      context.beginPath();
      context.moveTo(-faceWidth * 0.2, faceHeight * 0.16);
      context.quadraticCurveTo(0, faceHeight * 0.38, faceWidth * 0.2, faceHeight * 0.16);
      context.stroke();
    } else {
      traceOutline(context);
      context.fillStyle = COVER_COLOR;
      context.fill();
    }
    context.restore();
  });

  useEffect(() => {
    if (!enabled) {
      notify("disabled");
      return;
    }

    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) {
      notify("error");
      return;
    }

    let disposed = false;
    let detector: FaceLandmarker | null = null;
    let frame = 0;
    let previousTime = -1;
    let previousDetectionAt = -Infinity;
    let tracks: FaceTrack[] = [];
    let status: FaceCoverStatus = "loading";

    const report = (next: FaceCoverStatus) => {
      if (status !== next) {
        status = next;
        notify(next);
      }
    };
    // The camera stays visible whenever no face is tracked: only face regions
    // are ever painted over.
    const clear = () => context.clearRect(0, 0, canvas.width, canvas.height);

    clear();
    notify("loading");

    const draw = (now: number) => {
      if (disposed || !detector) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || video.paused || video.ended) {
        clear();
        tracks = [];
        report("searching");
      } else if (video.currentTime !== previousTime && now - previousDetectionAt >= 1000 / 30) {
        previousTime = video.currentTime;
        previousDetectionAt = now;
        try {
          if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
          }
          const { faceLandmarks } = detector.detectForVideo(video, now);
          const outlines = faceLandmarks.map((face) => FACE_OUTLINE.map((index) => face[index]));
          const validOutlines = outlines.filter((outline) => outline.every(
            (point) => point && Number.isFinite(point.x) && Number.isFinite(point.y),
          ));
          tracks = updateTracks(tracks, validOutlines, now);
          clear();
          for (const track of tracks) {
            const { outline, margin } = projectTrack(track, now);
            paintFace(context, video, outline, margin);
          }
          report(tracks.length > 0 ? "tracking" : "searching");
        } catch {
          clear();
          report("error");
          // Leave the cover in place. Toggle off/on to retry initialization.
          return;
        }
      }
      frame = requestAnimationFrame(draw);
    };

    async function initialize() {
      try {
        const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
        const vision = await FilesetResolver.forVisionTasks(WASM_BASE);
        if (disposed) return;
        const instance = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: "/models/face_landmarker.task" },
          runningMode: "VIDEO",
          numFaces: 2,
          minFaceDetectionConfidence: 0.5,
          // Lower presence/tracking thresholds keep the same face locked
          // through motion blur instead of dropping to full re-detection.
          minFacePresenceConfidence: 0.4,
          minTrackingConfidence: 0.3,
        });
        if (disposed) {
          instance.close();
          return;
        }
        detector = instance;
        frame = requestAnimationFrame(draw);
      } catch {
        if (!disposed) {
          clear();
          report("error");
        }
      }
    }
    void initialize();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      detector?.close();
      clear();
    };
  }, [enabled, videoRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        objectFit,
        objectPosition: "center",
        transform: mirrored ? "scaleX(-1)" : undefined,
        pointerEvents: "none",
        display: enabled ? "block" : "none",
        zIndex: 1,
      }}
    />
  );
}
