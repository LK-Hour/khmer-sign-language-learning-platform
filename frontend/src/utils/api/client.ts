import { useAuthStore, type RefreshResponse } from "@/store/auth.store";
import { API_BASE_URL, CSRF_HEADER_VALUE } from "./config";
import { flushPendingLogout, isLogoutPending } from "./pendingLogout";

/** Give up on a silent backend instead of leaving the UI loading forever. */
const REQUEST_TIMEOUT_MS = 30_000;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly path: string,
    message = `API ${status}: ${path}`,
    public readonly detail?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The backend could not be reached at all (offline, refused, DNS, CORS-level failure). */
export class ApiUnavailableError extends Error {
  constructor(
    public readonly path: string,
    options?: { cause?: unknown }
  ) {
    super(`API unreachable: ${path}`, options);
    this.name = "ApiUnavailableError";
  }
}

/** True when the failure means the service/database is down rather than a bad request. */
export function isServiceUnavailable(err: unknown): boolean {
  if (err instanceof ApiUnavailableError) return true;
  return err instanceof ApiError && (err.status === 502 || err.status === 503 || err.status === 504);
}

export function isNotFoundError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}

/**
 * Extract a human-readable message from a failed response body.
 *
 * FastAPI reports errors as `{ "detail": ... }` where `detail` is either a
 * string or, for validation failures, an array of `{ loc, msg, ... }` objects.
 * The raw `detail` is preserved on {@link ApiError.detail} so callers can
 * inspect it, while the derived string becomes the error message instead of
 * being silently discarded.
 */
async function extractResponseError(
  res: Response
): Promise<{ message?: string; detail?: unknown }> {
  let raw: string;
  try {
    raw = await res.text();
  } catch {
    return {};
  }
  if (!raw) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Non-JSON body (e.g. an HTML error page)-surface it verbatim.
    return { message: raw };
  }

  const detail =
    parsed && typeof parsed === "object" && "detail" in parsed
      ? (parsed as { detail: unknown }).detail
      : parsed;

  if (typeof detail === "string") {
    return { message: detail, detail };
  }

  if (Array.isArray(detail)) {
    const message = detail
      .map((item) => {
        if (item && typeof item === "object" && "msg" in item) {
          return String((item as { msg: unknown }).msg);
        }
        return typeof item === "string" ? item : JSON.stringify(item);
      })
      .filter(Boolean)
      .join("; ");
    return { message: message || undefined, detail };
  }

  return { detail };
}

export type ApiFetchOptions = RequestInit & {
  accessToken?: string;
  skipAuth?: boolean;
  retryOnUnauthorized?: boolean;
  /** "response" hands back the raw Response (for file downloads) instead of parsed JSON. */
  responseType?: "json" | "response";
};

let refreshPromise: Promise<string | null> | null = null;

/** After a non-401 failure (backend/database down), skip refreshes for a while. */
const REFRESH_FAILURE_COOLDOWN_MS = 15_000;
let lastRefreshFailureAt = 0;

type AuthStoreState = ReturnType<typeof useAuthStore.getState>;

function markRefreshFailed(store: AuthStoreState) {
  lastRefreshFailureAt = Date.now();
  store.setSessionCheckFailed(true);
}

function markRefreshSucceeded(store: AuthStoreState) {
  lastRefreshFailureAt = 0;
  store.setSessionCheckFailed(false);
}

/** The user id saved in this browser, which another tab may have changed. */
function savedUserId(): string | undefined {
  try {
    const { name } = useAuthStore.persist.getOptions();
    return JSON.parse(localStorage.getItem(name ?? "") ?? "null")?.state?.user?.id;
  } catch {
    return undefined;
  }
}

/**
 * Accept a refreshed token, but only for the user this page belongs to. The
 * cookie is shared by the whole browser, so it can turn out to be someone else's.
 */
function applyRefresh(userId: string, response: RefreshResponse): string | null {
  const store = useAuthStore.getState();
  // Someone logged in or out here while the request was on its way.
  if (store.user?.id !== userId) return null;

  if (store.setAccessToken(response)) {
    markRefreshSucceeded(store);
    return response.access_token;
  }

  store.clear();
  return null;
}

export async function refreshAuthSession(
  options: { force?: boolean } = {}
): Promise<string | null> {
  // Deduplicate: if a refresh is already in-flight, reuse that same promise.
  if (refreshPromise) return refreshPromise;
  // Avoid hammering a backend that just failed; the user can retry explicitly.
  if (!options.force && Date.now() - lastRefreshFailureAt < REFRESH_FAILURE_COOLDOWN_MS) {
    return null;
  }

  refreshPromise = (async () => {
    const store = useAuthStore.getState();
    const user = store.user;
    if (!user || user?.is_guest) return null;

    // The user logged out, perhaps in another tab, and the server may not know
    // yet. Refreshing now would bring that session back to life.
    if (isLogoutPending()) {
      store.clear();
      await flushPendingLogout();
      return null;
    }

    // Someone else logged in normally in another tab. Show their session here
    // too, without sending the previous user's request under the new name.
    // Checked before the store changes: every change overwrites the saved user.
    const savedId = savedUserId();
    if (savedId && savedId !== user.id) {
      await useAuthStore.persist.rehydrate();
      return null;
    }

    store.setRefreshing(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Cache-Control": "no-store",
          "X-Requested-With": CSRF_HEADER_VALUE,
        },
      });

      if (!res.ok) {
        if (res.status === 401) {
          // The refresh failed-possibly a stale cookie race condition.
          // Wait briefly for the browser cookie jar to settle, then retry
          // once before concluding the session is truly invalid.
          await new Promise((r) => setTimeout(r, 500));
          const retryRes = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
            method: "POST",
            credentials: "include",
            headers: {
              "Cache-Control": "no-store",
              "X-Requested-With": CSRF_HEADER_VALUE,
            },
          });
          if (retryRes.ok) {
            return applyRefresh(user.id, (await retryRes.json()) as RefreshResponse);
          }
          // Only a second 401 means the session is gone; anything else
          // (e.g. 5xx while the database is down) must not log the user out.
          if (retryRes.status === 401) {
            store.clear();
          } else {
            markRefreshFailed(store);
          }
        } else {
          markRefreshFailed(store);
        }
        return null;
      }

      return applyRefresh(user.id, (await res.json()) as RefreshResponse);
    } catch (err) {
      // Transient failure (e.g. the network is down). The caller treats a null
      // result as "could not refresh"; log so the failure isn't invisible.
      console.warn("Auth session refresh failed:", err);
      markRefreshFailed(store);
      return null;
    } finally {
      store.setRefreshing(false);
    }
  })().finally(() => {
    // Clear immediately after resolution so future calls can do a fresh refresh
    // with the newly-rotated cookie instead of reusing a stale result.
    refreshPromise = null;
  });

  return refreshPromise;
}

async function getFreshTokenIfNeeded(): Promise<string | null> {
  const store = useAuthStore.getState();
  if (!store.user || store.user?.is_guest) return store.token;
  if (store.token && !store.isTokenExpired()) return store.token;
  return refreshAuthSession();
}

export async function apiFetch<T>(
  path: string,
  init: ApiFetchOptions = {}
): Promise<T> {
  const {
    accessToken,
    skipAuth,
    retryOnUnauthorized = true,
    responseType = "json",
    headers: initHeaders,
    ...requestInit
  } = init;

  const headers = new Headers(initHeaders);
  const bodyIsFormData =
    typeof FormData !== "undefined" && requestInit.body instanceof FormData;
  if (requestInit.body && !bodyIsFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (!skipAuth) {
    const token = accessToken ?? (await getFreshTokenIfNeeded());
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      // Uploads can legitimately take long, and callers may bring their own signal.
      ...(!requestInit.signal && !bodyIsFormData && typeof AbortSignal.timeout === "function"
        ? { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
        : {}),
      ...requestInit,
      headers,
      cache: requestInit.cache ?? "no-store",
      credentials: "include",
    });
  } catch (err) {
    // Aborts are the caller's own doing; everything else is a network failure.
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiUnavailableError(path, { cause: err });
  }

  if (res.status === 401 && !skipAuth && retryOnUnauthorized) {
    const newToken = await refreshAuthSession();
    if (newToken) {
      return apiFetch<T>(path, {
        ...init,
        accessToken: newToken,
        retryOnUnauthorized: false,
      });
    }
  }

  if (!res.ok) {
    // No redundant store.clear() here-refreshAuthSession() already handles
    // clearing auth on confirmed 401 (revoked token). Clearing here would
    // double-clear or incorrectly clear when refresh returned null due to a
    // transient error.
    const { message, detail } = await extractResponseError(res);
    throw new ApiError(res.status, path, message, detail);
  }

  if (responseType === "response") {
    return res as T;
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return res.json() as Promise<T>;
}
