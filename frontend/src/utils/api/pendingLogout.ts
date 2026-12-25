/**
 * Logout that survives a failed request.
 *
 * The session lives in an HttpOnly cookie only the server can end. If that call
 * fails, the page looks signed out while the next person on this browser could
 * still refresh the session. So the wish to log out is stored first, and stays
 * stored until the server confirms it. The flag is in localStorage: it has to
 * survive a reload and be seen by other tabs.
 */
import { API_BASE_URL, CSRF_HEADER_VALUE } from "./config";

const STORAGE_KEY = "ksl-logout-pending";
/** Logging out must feel quick; a failed attempt is retried anyway. */
const LOGOUT_TIMEOUT_MS = 8_000;

let pendingInMemory = false; // when localStorage is blocked
let lastAttemptFailed = false;
let inFlight: Promise<boolean> | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

export function isLogoutPending(): boolean {
  if (pendingInMemory) return true;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setLogoutPending(pending: boolean) {
  pendingInMemory = pending;
  if (!pending) lastAttemptFailed = false;
  try {
    if (pending) window.localStorage.setItem(STORAGE_KEY, "1");
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked or no browser: the in-memory flag still covers this tab.
  }
  notify();
}

/** Tell the server to end this browser's session. True once it confirmed. */
export function sendLogout(): Promise<boolean> {
  inFlight ??= (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "X-Requested-With": CSRF_HEADER_VALUE },
        signal: AbortSignal.timeout(LOGOUT_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Logout failed with status ${res.status}`);
      setLogoutPending(false);
      return true;
    } catch (err) {
      console.warn("Logout did not reach the server:", err);
      lastAttemptFailed = true;
      return false;
    }
  })().finally(() => {
    inFlight = null;
    notify();
  });
  return inFlight;
}

/** Finish an earlier logout, if there is one. True when none is left. */
export function flushPendingLogout(): Promise<boolean> {
  return isLogoutPending() ? sendLogout() : Promise.resolve(true);
}

/** For the warning: a logout is still open and the last attempt failed. */
export function hasLogoutFailed(): boolean {
  return lastAttemptFailed && isLogoutPending();
}

export function subscribeToLogout(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab may finish the logout for us.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
