// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWordRealtimePredictor } from "./useWordRealtimePredictor";

vi.mock("@/store/auth.store", () => ({ useAuthStore: { getState: () => ({ user: { is_guest: true } }) } }));
vi.mock("@/utils/api/client", () => ({ refreshAuthSession: vi.fn() }));
vi.mock("@/utils/localGuest", () => ({ getOrCreateLocalGuestId: () => "guest_test" }));
class Socket {
  static OPEN = 1;
  static CONNECTING = 0;
  static instances: Socket[] = [];
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { Socket.instances.push(this); }
  send(value: string) { this.sent.push(JSON.parse(value)); }
  open() { this.readyState = 1; this.onopen?.(); }
  receive(data: object) { this.onmessage?.({ data: JSON.stringify(data) }); }
  close() { this.readyState = 3; this.onclose?.({ code: 1000 }); }
}
beforeEach(() => { vi.useFakeTimers(); Socket.instances = []; vi.stubGlobal("WebSocket", Socket); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
function ready() {
  const hook = renderHook(() => useWordRealtimePredictor());
  act(() => hook.result.current.connect());
  const socket = Socket.instances[0];
  act(() => { socket.open(); socket.receive({ type: "auth_ok" }); });
  return { ...hook, socket };
}
describe("word prediction flow", () => {
  it("does not send before authentication", async () => {
    const { result } = renderHook(() => useWordRealtimePredictor());
    act(() => result.current.connect());
    act(() => Socket.instances[0].open());
    await expect(result.current.predictSign([new Float32Array([1])], { domain: "education" })).rejects.toThrow();
    expect(Socket.instances[0].sent).toEqual([{ type: "auth", guestId: "guest_test" }]);
  });
  it("times out one sign without dropping the connection, and clears timers on unmount", async () => {
    const { result, socket, unmount } = ready();
    let pending!: Promise<unknown>;
    act(() => { pending = result.current.predictSign([new Float32Array([1])], { domain: "education" }); });
    const assertion = expect(pending).rejects.toThrow();
    act(() => vi.advanceTimersByTime(10500));
    await assertion;
    expect(Socket.instances).toHaveLength(1);
    expect(result.current.connectionState).toBe("ready");
    expect(socket.sent.every((message) => message.type !== "predict" && message.type !== "predict_label_match")).toBe(true);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("an uncorrelated server error fails the connection and every pending sign", async () => {
    const { result, socket } = ready();
    let pending!: Promise<unknown>;
    act(() => { pending = result.current.predictSign([new Float32Array([1])], { domain: "education" }); });
    const assertion = expect(pending).rejects.toThrow("Sign model not found");
    act(() => socket.receive({ type: "error", message: "Sign model not found" }));
    await assertion;
    expect(result.current.connectionState).toBe("error");
    expect(result.current.error).toBe("Sign model not found");
  });
  it("keeps several signs in flight and resolves each by requestId", async () => {
    const { result, socket } = ready();
    let first!: Promise<unknown>;
    let second!: Promise<unknown>;
    act(() => {
      first = result.current.predictSign([new Float32Array([0.123456, 0.5])], { domain: "education", targetLabel: "ក" });
      second = result.current.predictSign([new Float32Array([1])], { domain: "healthcare" });
    });
    const [a, b] = socket.sent.slice(-2);
    expect(a).toMatchObject({ type: "predict_sign", domain: "education", targetLabel: "ក", frames: [[0.1235, 0.5]] });
    expect(b).toMatchObject({ type: "predict_sign", domain: "healthcare" });
    act(() => socket.receive({ type: "sign_prediction", requestId: b.requestId, attemptId: b.attemptId,
      result: { label: "ខ", confidence: 40, top: [], frames_used: 1 } }));
    act(() => socket.receive({ type: "error", requestId: a.requestId, attemptId: a.attemptId, message: "bad" }));
    await expect(second).resolves.toMatchObject({ label: "ខ", confidence: 40, stale: false, rejected: null });
    await expect(first).rejects.toThrow("bad");
    expect(result.current.connectionState).toBe("ready");
  });
  it("marks a sign stale after a reset and rejects in-flight signs on close", async () => {
    const { result, socket } = ready();
    let stale!: Promise<unknown>;
    let dropped!: Promise<unknown>;
    act(() => { stale = result.current.predictSign([new Float32Array([1])], { domain: "education" }); });
    const request = socket.sent.at(-1)!;
    act(() => result.current.resetLivePrediction());
    act(() => socket.receive({ type: "sign_prediction", requestId: request.requestId, attemptId: request.attemptId,
      result: { rejected: "too_short" } }));
    await expect(stale).resolves.toMatchObject({ stale: true, rejected: "too_short", label: null });
    act(() => { dropped = result.current.predictSign([new Float32Array([1])], { domain: "education" }); });
    const assertion = expect(dropped).rejects.toThrow();
    act(() => socket.close());
    await assertion;
  });
});
