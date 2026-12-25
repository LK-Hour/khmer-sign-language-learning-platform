// @vitest-environment jsdom

import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FaceCoverOverlay, { HOLD_MS, projectTrack, updateTracks } from "./FaceCoverOverlay";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  resolve: vi.fn(),
  detect: vi.fn(),
  close: vi.fn(),
}));
vi.mock("@mediapipe/tasks-vision", () => ({
  FaceLandmarker: { createFromOptions: mocks.create },
  FilesetResolver: { forVisionTasks: mocks.resolve },
}));

const context = {
  clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
  closePath: vi.fn(), save: vi.fn(), restore: vi.fn(), clip: vi.fn(),
  drawImage: vi.fn(), fill: vi.fn(), fillStyle: "", filter: "none", globalAlpha: 1,
  globalCompositeOperation: "source-over",
  imageSmoothingEnabled: true,
  createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  translate: vi.fn(), rotate: vi.fn(), ellipse: vi.fn(),
  quadraticCurveTo: vi.fn(), stroke: vi.fn(),
};
const layerContext = { ...context, drawImage: vi.fn(), fill: vi.fn(), save: vi.fn(), restore: vi.fn() };
let callbacks: Map<number, FrameRequestCallback>;
let nextId: number;

function source() {
  const video = document.createElement("video");
  Object.defineProperties(video, {
    readyState: { value: 4 }, videoWidth: { value: 640 }, videoHeight: { value: 480 },
    paused: { value: false }, ended: { value: false },
  });
  video.currentTime = 1;
  return { current: video };
}

async function tick(now: number) {
  await waitFor(() => expect(callbacks.size).toBeGreaterThan(0));
  act(() => {
    const pending = [...callbacks.values()];
    callbacks.clear();
    pending.forEach((callback) => callback(now));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  context.globalAlpha = 1;
  context.imageSmoothingEnabled = true;
  callbacks = new Map();
  nextId = 0;
  vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => {
    callbacks.set(++nextId, callback);
    return nextId;
  }));
  vi.stubGlobal("cancelAnimationFrame", vi.fn((id: number) => callbacks.delete(id)));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return (this.hasAttribute("aria-hidden") ? context : layerContext) as unknown as CanvasRenderingContext2D;
  });
  mocks.resolve.mockResolvedValue({});
  mocks.create.mockResolvedValue({ detectForVideo: mocks.detect, close: mocks.close });
  const face = Array.from({ length: 478 }, (_, index) => ({
    x: 0.2 + (index % 20) * 0.01,
    y: 0.2 + Math.floor(index / 20) * 0.01,
    z: 0,
  }));
  mocks.detect.mockReturnValue({ faceLandmarks: [face] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("FaceCoverOverlay", () => {
  it("does not load a detector while disabled", () => {
    const onStatusChange = vi.fn();
    const { container } = render(<FaceCoverOverlay videoRef={source()} enabled={false} onStatusChange={onStatusChange} />);
    expect(mocks.resolve).not.toHaveBeenCalled();
    expect(container.querySelector("canvas")?.style.display).toBe("none");
    expect(onStatusChange).toHaveBeenCalledWith("disabled");
  });

  it("covers detected faces in native video coordinates and mirrors the overlay", async () => {
    const videoRef = source();
    const onStatusChange = vi.fn();
    const { container, rerender } = render(<FaceCoverOverlay videoRef={videoRef} onStatusChange={onStatusChange} />);
    const canvas = container.querySelector("canvas")!;
    expect(canvas.style.backgroundColor).toBe("");
    await tick(100);
    expect(mocks.detect).toHaveBeenCalledWith(videoRef.current, 100);
    expect(canvas.width).toBe(640);
    expect(canvas.height).toBe(480);
    expect(context.moveTo).toHaveBeenCalledTimes(1);
    expect(context.lineTo).toHaveBeenCalledTimes(35);
    expect(context.closePath).toHaveBeenCalledTimes(1);
    // Forehead (10) followed by the adjacent mesh boundary point (338).
    expect(context.moveTo.mock.calls[0][0]).toBeCloseTo(192, -1);
    expect(context.moveTo.mock.calls[0][1]).toBeCloseTo(96, -1);
    expect(context.lineTo.mock.calls[0][0]).toBeGreaterThan(context.moveTo.mock.calls[0][0]);
    expect(context.fill).toHaveBeenCalledTimes(1);
    expect(context.drawImage).not.toHaveBeenCalled();
    expect(canvas.style.transform).toBe("scaleX(-1)");
    expect(onStatusChange).toHaveBeenLastCalledWith("tracking");
    rerender(<FaceCoverOverlay videoRef={videoRef} mirrored={false} />);
    expect(canvas.style.transform).toBe("");
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("feathers translucent blur along the mesh and switches appearance without reloading the model", async () => {
    const videoRef = source();
    const { rerender } = render(<FaceCoverOverlay videoRef={videoRef} appearance="blur" />);
    await tick(100);
    expect(layerContext.drawImage).toHaveBeenCalledWith(videoRef.current, 0, 0, 640, 480);
    expect(layerContext.globalCompositeOperation).toBe("destination-in");
    expect(layerContext.filter).toMatch(/^blur\([\d.]+px\)$/);
    expect(layerContext.fill).toHaveBeenCalledTimes(1);
    expect(context.drawImage).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), 0, 0);
    expect(context.globalAlpha).toBe(0.94);
    expect(context.clip).not.toHaveBeenCalled();
    expect(context.fill).not.toHaveBeenCalled();
    expect(context.restore).toHaveBeenCalledTimes(1);
    rerender(<FaceCoverOverlay videoRef={videoRef} appearance="solid" />);
    videoRef.current.currentTime = 2;
    await tick(200);
    expect(context.fill).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("keeps the camera visible if a mesh has missing boundary landmarks", async () => {
    mocks.detect.mockReturnValue({ faceLandmarks: [[{ x: 0.5, y: 0.5 }]] });
    const onStatusChange = vi.fn();
    const { container } = render(<FaceCoverOverlay videoRef={source()} onStatusChange={onStatusChange} />);
    await tick(100);
    expect(onStatusChange).toHaveBeenLastCalledWith("searching");
    expect(container.querySelector("canvas")?.style.backgroundColor).toBe("");
    expect(context.fill).not.toHaveBeenCalled();
  });

  it("draws an opaque avatar with head tilt and switches back to blur", async () => {
    const videoRef = source();
    const { rerender } = render(<FaceCoverOverlay videoRef={videoRef} appearance="avatar" />);
    await tick(100);
    expect(context.fill).toHaveBeenCalledTimes(3); // Silhouette and two eyes.
    expect(context.ellipse).toHaveBeenCalledTimes(2);
    expect(context.rotate).toHaveBeenCalledWith(expect.any(Number));
    expect(context.quadraticCurveTo).toHaveBeenCalledTimes(1);
    expect(context.globalAlpha).toBe(1);
    expect(context.drawImage).not.toHaveBeenCalled();
    expect(layerContext.drawImage).not.toHaveBeenCalled();
    rerender(<FaceCoverOverlay videoRef={videoRef} appearance="blur" />);
    videoRef.current.currentTime = 2;
    await tick(200);
    expect(layerContext.drawImage).toHaveBeenCalledWith(videoRef.current, 0, 0, 640, 480);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("holds a lost face briefly, then shows the camera, and closes the detector when disabled", async () => {
    const videoRef = source();
    const onStatusChange = vi.fn();
    const { container, rerender } = render(<FaceCoverOverlay videoRef={videoRef} onStatusChange={onStatusChange} />);
    await tick(100);
    mocks.detect.mockReturnValue({ faceLandmarks: [] });
    videoRef.current.currentTime = 2;
    await tick(200);
    // A short miss (e.g. motion blur) keeps the last cover in place.
    expect(context.fill).toHaveBeenCalledTimes(2);
    expect(onStatusChange).toHaveBeenLastCalledWith("tracking");
    videoRef.current.currentTime = 3;
    await tick(100 + HOLD_MS + 50);
    expect(context.fill).toHaveBeenCalledTimes(2);
    expect(container.querySelector("canvas")?.style.backgroundColor).toBe("");
    expect(onStatusChange).toHaveBeenLastCalledWith("searching");
    rerender(<FaceCoverOverlay videoRef={videoRef} enabled={false} />);
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(callbacks.size).toBe(0);
  });

  it("leaves the camera visible and reports initialization errors", async () => {
    mocks.create.mockRejectedValue(new Error("Model unavailable"));
    const onStatusChange = vi.fn();
    const { container } = render(<FaceCoverOverlay videoRef={source()} onStatusChange={onStatusChange} />);
    await waitFor(() => expect(onStatusChange).toHaveBeenLastCalledWith("error"));
    expect(container.querySelector("canvas")?.style.backgroundColor).toBe("");
    expect(callbacks.size).toBe(0);
  });

  it("closes a detector that finishes loading after unmount", async () => {
    let finish!: (value: unknown) => void;
    mocks.create.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { unmount } = render(<FaceCoverOverlay videoRef={source()} />);
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    unmount();
    await act(async () => finish({ detectForVideo: mocks.detect, close: mocks.close }));
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(callbacks.size).toBe(0);
  });

  describe("tracking across fast motion", () => {
    const square = (cx: number, cy: number) => [
      { x: cx - 0.1, y: cy - 0.1 }, { x: cx + 0.1, y: cy - 0.1 },
      { x: cx + 0.1, y: cy + 0.1 }, { x: cx - 0.1, y: cy + 0.1 },
    ];

    it("matches a fast-moving face to its track and records its velocity", () => {
      let tracks = updateTracks([], [square(0.3, 0.5)], 0);
      tracks = updateTracks(tracks, [square(0.5, 0.5)], 33);
      expect(tracks).toHaveLength(1);
      expect(tracks[0].vx).toBeGreaterThan(0);
      expect(tracks[0].seenAt).toBe(33);
    });

    it("extrapolates and enlarges a lost face, then drops it after the hold", () => {
      let tracks = updateTracks([], [square(0.3, 0.5)], 0);
      tracks = updateTracks(tracks, [square(0.4, 0.5)], 33);
      const live = projectTrack(tracks[0], 33);
      tracks = updateTracks(tracks, [], 133);
      expect(tracks).toHaveLength(1);
      const held = projectTrack(tracks[0], 133);
      expect(held.outline[0].x).toBeGreaterThan(live.outline[0].x);
      expect(held.margin).toBeGreaterThan(live.margin);
      expect(updateTracks(tracks, [], 33 + HOLD_MS)).toHaveLength(0);
    });

    it("keeps separate faces apart instead of merging them", () => {
      const tracks = updateTracks(updateTracks([], [square(0.2, 0.5), square(0.8, 0.5)], 0), [square(0.8, 0.5)], 33);
      expect(tracks).toHaveLength(2);
      expect(tracks[0].vx).toBe(0);
      expect(tracks[1].seenAt).toBe(0);
    });
  });
});
