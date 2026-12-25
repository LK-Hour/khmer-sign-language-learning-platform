// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/useTranslation", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const PENDING_KEY = "ksl-logout-pending";
const session = (id = "u1", is_guest = false) => ({
  access_token: "token",
  token_type: "bearer",
  expires_in: 1800,
  user: { id, email: null, first_name: "A", last_name: null, picture: null, provider: "email", is_guest },
});

let store: Map<string, string>;
let calls: string[];
let logoutReply: () => Promise<Response>;
const ok = () => Promise.resolve(new Response('{"detail":"ok"}', { status: 200 }));
const down = () => Promise.reject(new TypeError("network down"));

async function load() {
  const [{ performLogout }, { useAuthStore }, client, auth, { default: Notice }] = await Promise.all([
    import("./performLogout"),
    import("@/store/auth.store"),
    import("@/utils/api/client"),
    import("./api/auth"),
    import("./components/PendingLogoutNotice"),
  ]);
  return { performLogout, useAuthStore, client, auth, Notice };
}

describe("logout", () => {
  beforeEach(() => {
    vi.resetModules();
    store = new Map();
    calls = [];
    logoutReply = ok;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      const path = new URL(url).pathname;
      calls.push(path);
      if (path === "/api/auth/logout") return logoutReply();
      return Promise.resolve(new Response(JSON.stringify(session("u2")), { status: 200 }));
    }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("tells the server and clears this browser", async () => {
    const { performLogout, useAuthStore } = await load();
    useAuthStore.getState().setAuth(session());
    await performLogout();
    expect(calls).toEqual(["/api/auth/logout"]);
    expect(useAuthStore.getState().user).toBeNull();
    expect(store.has(PENDING_KEY)).toBe(false);
  });

  it("does not call the server for a guest", async () => {
    const { performLogout, useAuthStore } = await load();
    useAuthStore.getState().setAuth(session("guest_1", true));
    await performLogout();
    expect(calls).toEqual([]);
    expect(useAuthStore.getState().user).toBeNull();
  });

  it.each([
    ["the network is down", down],
    ["the server fails", () => Promise.resolve(new Response("", { status: 503 }))],
  ])("clears this browser but keeps the logout pending when %s", async (_, reply) => {
    logoutReply = reply;
    const { performLogout, useAuthStore } = await load();
    useAuthStore.getState().setAuth(session());
    await performLogout();
    expect(useAuthStore.getState().user).toBeNull();
    expect(store.get(PENDING_KEY)).toBe("1");
  });

  it("warns after a failure and stops once a retry works", async () => {
    logoutReply = down;
    const { performLogout, useAuthStore, Notice } = await load();
    render(<Notice />);
    expect(screen.queryByText("NAV.LOGOUT_PENDING")).toBeNull();
    useAuthStore.getState().setAuth(session());
    await act(() => performLogout());
    expect(screen.getByText("NAV.LOGOUT_PENDING")).toBeTruthy();

    logoutReply = ok;
    fireEvent.click(screen.getByRole("button", { name: "NAV.LOGOUT_RETRY" }));
    await waitFor(() => expect(screen.queryByText("NAV.LOGOUT_PENDING")).toBeNull());
    expect(store.has(PENDING_KEY)).toBe(false);
  });

  it("finishes an old logout on the next visit and when the network returns", async () => {
    store.set(PENDING_KEY, "1");
    logoutReply = down;
    const { Notice } = await load();
    render(<Notice />);
    await waitFor(() => expect(screen.getByText("NAV.LOGOUT_PENDING")).toBeTruthy());
    logoutReply = ok;
    window.dispatchEvent(new Event("online"));
    await waitFor(() => expect(store.has(PENDING_KEY)).toBe(false));
    expect(calls).toEqual(["/api/auth/logout", "/api/auth/logout"]);
  });

  it("never ends the new session of a Telegram login on its way back", async () => {
    store.set(PENDING_KEY, "1");
    window.history.replaceState(null, "", "/en/login?exchange_code=abc&provider=telegram");
    const { Notice } = await load();
    render(<Notice />);
    await act(async () => {});
    expect(calls).toEqual([]);
    window.history.replaceState(null, "", "/");
  });

  it("sends the logout instead of refreshing, also from another tab", async () => {
    const { useAuthStore, client } = await load();
    useAuthStore.getState().setAuth(session());
    store.set(PENDING_KEY, "1"); // set by the tab where the user logged out
    expect(await client.refreshAuthSession({ force: true })).toBeNull();
    expect(calls).toEqual(["/api/auth/logout"]);
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("sends the logout before a new login, which then stays signed in", async () => {
    const { useAuthStore, auth, client } = await load();
    store.set(PENDING_KEY, "1");
    logoutReply = down;
    useAuthStore.getState().setAuth(await auth.loginWithEmail("a@example.com", "x"));
    expect(calls).toEqual(["/api/auth/logout", "/api/auth/login/email"]);
    expect(store.has(PENDING_KEY)).toBe(false); // the old cookie is gone, nothing left to end
    expect(await client.refreshAuthSession({ force: true })).toBe("token");
    expect(calls.at(-1)).toBe("/api/auth/refresh");
  });
});
