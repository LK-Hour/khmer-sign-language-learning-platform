"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthStore } from "@/store/auth.store";
import { refreshAuthSession } from "@/utils/api/client";
import { getOrCreateLocalGuestId } from "@/utils/localGuest";
import { tNow } from "@/i18n/translateNow";

export type WordSignDomain = "education" | "healthcare";

/** One verdict for one recorded sign (`predict_sign`). */
export type WordSignResult = {
  label: string | null;
  confidence: number;
  classIndex: number | null;
  top: { label: string; confidence: number }[];
  /** "too_short" / "no_hands": the sign failed the safety checks, no prediction. */
  rejected: string | null;
  targetLabel: string | null;
  labelMatches: boolean | null;
  framesUsed: number;
  processingMs: number | null;
  roundTripMs: number;
  requestId: number;
  /** The attempt was reset while this request was in flight: ignore the verdict. */
  stale: boolean;
};

type SignPending = {
  resolve: (result: WordSignResult) => void;
  reject: (error: Error) => void;
  attemptId: number;
  sentAt: number;
  timer: ReturnType<typeof setTimeout>;
};

/** Landmarks are 0..1; 4 decimals is < 0.1 px at 640 px and roughly halves the JSON. */
const roundCoordinate = (value: number) => Math.round(value * 1e4) / 1e4;

export type WordPredictionConnectionState =
  | "disconnected"
  | "connecting"
  | "authenticating"
  | "ready"
  | "error";

const WS_RECONNECT_DELAY_MS = 500;
const PREDICTION_TIMEOUT_MS = 10000;
const WS_MAX_RECONNECT_ATTEMPTS = 5;

function normalizeWordLabel(label: string | null | undefined): string | null {
  const trimmed = label?.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === "no_action" || lower === "no action" || lower === "none") {
    return "No Action";
  }
  return trimmed;
}

function normalizeWordConfidence(
  label: string | null | undefined,
  confidence: number | null | undefined,
): number {
  const normalizedLabel = normalizeWordLabel(label);
  if (!normalizedLabel || normalizedLabel === "No Action") {
    return 0;
  }
  return confidence ?? 0;
}

function getWsBaseUrl(): string {
  const restBase =
    process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "http://localhost:8000";
  const proto = restBase.startsWith("https") ? "wss:" : "ws:";
  const hostAndPort = restBase.replace(/^https?:\/\//, "");
  return `${proto}//${hostAndPort}`;
}

/**
 * WebSocket client for word prediction. The browser segments each sign
 * (wordSignCapture.ts) and sends it whole with `predictSign`; the server answers
 * once per sign.
 */
export function useWordRealtimePredictor() {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectRef = useRef<() => void>(() => undefined);
  const requestIdRef = useRef(0);
  const attemptIdRef = useRef(0);
  const authenticatedRef = useRef(false);
  // Several signs can be in flight at once (translation signs back to back).
  const signPendingRef = useRef(new Map<number, SignPending>());
  const rejectPendingSigns = useCallback((message: string) => {
    for (const pending of signPendingRef.current.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(message));
    }
    signPendingRef.current.clear();
  }, []);
  const shouldReconnectRef = useRef(false);
  const [connectionState, setConnectionState] =
    useState<WordPredictionConnectionState>("disconnected");
  const [error, setError] = useState<string | null>(null);

  const connect = useCallback(() => {
    shouldReconnectRef.current = true;
    const currentSocket = wsRef.current;
    if (
      currentSocket?.readyState === WebSocket.OPEN ||
      currentSocket?.readyState === WebSocket.CONNECTING
    ) {
      return;
    }

    authenticatedRef.current = false;
    setConnectionState("connecting");
    setError(null);

    const ws = new WebSocket(`${getWsBaseUrl()}/api/word_detection/ws/predict`);
    wsRef.current = ws;

    ws.onopen = async () => {
      if (wsRef.current !== ws) return;
      setConnectionState("authenticating");
      reconnectAttemptRef.current = 0;

      const { user, token } = useAuthStore.getState();
      if (user?.is_guest) {
        ws.send(JSON.stringify({ type: "auth", guestId: getOrCreateLocalGuestId() }));
        return;
      }

      const freshToken = token && !useAuthStore.getState().isTokenExpired()
        ? token
        : await refreshAuthSession();

      if (wsRef.current !== ws) return;
      if (!freshToken || ws.readyState !== WebSocket.OPEN) {
        shouldReconnectRef.current = false;
        setConnectionState("error");
        setError(tNow("RUNTIME.NO_AUTH"));
        ws.close();
        return;
      }

      ws.send(JSON.stringify({ type: "auth", token: freshToken }));
    };

    ws.onmessage = (event) => {
      if (wsRef.current !== ws) return;
      try {
        const data = JSON.parse(event.data);

        if (data.type === "auth_ok") {
          authenticatedRef.current = true;
          setError(null);
          setConnectionState("ready");
          return;
        }

        if (data.type === "sign_prediction") {
          const pending = signPendingRef.current.get(data.requestId);
          if (!pending) return;
          signPendingRef.current.delete(data.requestId);
          clearTimeout(pending.timer);
          const result = data.result ?? {};
          const label = normalizeWordLabel(result.label ?? null);
          pending.resolve({
            label,
            confidence: normalizeWordConfidence(label, result.confidence),
            classIndex: typeof result.class_index === "number" ? result.class_index : null,
            top: Array.isArray(result.top) ? result.top : [],
            rejected: result.rejected ?? null,
            targetLabel: normalizeWordLabel(result.target_label ?? null),
            labelMatches: typeof result.label_matches === "boolean" ? result.label_matches : null,
            framesUsed: result.frames_used ?? 0,
            processingMs: result.processing_ms ?? null,
            roundTripMs: performance.now() - pending.sentAt,
            requestId: data.requestId,
            stale: pending.attemptId !== attemptIdRef.current,
          });
          return;
        }

        if (data.type === "error") {
          const signPending = data.requestId != null ? signPendingRef.current.get(data.requestId) : undefined;
          if (signPending) {
            signPendingRef.current.delete(data.requestId);
            clearTimeout(signPending.timer);
            signPending.reject(new Error(data.message));
            return;
          }
          // A correlated error for a request we no longer track: nothing to do.
          if (data.requestId != null) return;
          rejectPendingSigns(data.message);
          shouldReconnectRef.current = false;
          setConnectionState("error");
          setError(data.message);
          return;
        }
      } catch {
        // Ignore malformed messages.
      }
    };

    ws.onerror = () => {
      if (wsRef.current !== ws) return;
      setConnectionState("error");
      setError(tNow("RUNTIME.CONNECTION_ERROR"));
    };

    ws.onclose = (event) => {
      if (wsRef.current !== ws) return;
      authenticatedRef.current = false;
      rejectPendingSigns(tNow("RUNTIME.CONNECTION_ERROR"));
      if (wsRef.current === ws) {
        setConnectionState("disconnected");
        wsRef.current = null;
      }

      if (event.code === 1008 || event.code === 1011) {
        shouldReconnectRef.current = false;
        setConnectionState("error");
        return;
      }

      if (shouldReconnectRef.current) {
        reconnectAttemptRef.current += 1;
        if (reconnectAttemptRef.current >= WS_MAX_RECONNECT_ATTEMPTS) {
          setConnectionState("error");
          setError(tNow("RUNTIME.RECONNECT_FAILED"));
          return;
        }
        reconnectTimerRef.current = setTimeout(() => {
          connectRef.current();
        }, WS_RECONNECT_DELAY_MS);
      }
    };
  }, [rejectPendingSigns]);

  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);

  const disconnect = useCallback(() => {
    shouldReconnectRef.current = false;
    authenticatedRef.current = false;
    rejectPendingSigns(tNow("RUNTIME.CONNECTION_ERROR"));
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    reconnectAttemptRef.current = 0;
    const ws = wsRef.current;
    if (ws) {
      ws.onclose = null;
      ws.close();
    }
    wsRef.current = null;
    setConnectionState("disconnected");
  }, [rejectPendingSigns]);

  /** Start a new attempt: answers to signs sent before this come back `stale`. */
  const resetLivePrediction = useCallback(() => {
    attemptIdRef.current += 1;
  }, []);

  /**
   * Send one finished sign (raw (N, 258) frames on the 30 fps grid). Requests
   * do not wait for each other, so signs made back to back are all predicted;
   * callers order results by `requestId`.
   */
  const predictSign = useCallback((
    frames: Float32Array[],
    { domain, targetLabel }: { domain: WordSignDomain; targetLabel?: string },
  ): Promise<WordSignResult> => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !authenticatedRef.current) {
      return Promise.reject(new Error(tNow("RUNTIME.CONNECTION_ERROR")));
    }
    const requestId = ++requestIdRef.current;
    const attemptId = attemptIdRef.current;
    return new Promise<WordSignResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!signPendingRef.current.delete(requestId)) return;
        reject(new Error(tNow("RUNTIME.PREDICTION_TIMEOUT")));
      }, PREDICTION_TIMEOUT_MS);
      signPendingRef.current.set(requestId, { resolve, reject, attemptId, sentAt: performance.now(), timer });
      try {
        ws.send(JSON.stringify({
          type: "predict_sign",
          frames: frames.map((frame) => Array.from(frame, roundCoordinate)),
          domain, targetLabel, requestId, attemptId,
        }));
      } catch {
        clearTimeout(timer);
        signPendingRef.current.delete(requestId);
        reject(new Error(tNow("RUNTIME.CONNECTION_ERROR")));
      }
    });
  }, []);

  const reconnect = useCallback(() => {
    disconnect();
    connect();
  }, [connect, disconnect]);

  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  return {
    connect,
    disconnect,
    reconnect,
    resetLivePrediction,
    predictSign,
    connectionState,
    error,
  };
}
