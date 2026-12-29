// @vitest-environment jsdom
import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/utils/api/client";

vi.hoisted(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  });
});

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => {
  const router = { push: (path: string) => push(path) };
  let cached = new URLSearchParams();
  return {
    useRouter: () => router,
    useSearchParams: () => {
      if (cached.toString() !== new URLSearchParams(search).toString()) cached = new URLSearchParams(search);
      return cached;
    },
  };
});
vi.mock("next/script", () => ({ default: () => null }));
const t = (key: string) => key;
vi.mock("@/i18n/useTranslation", () => ({ useTranslation: () => ({ t }) }));
const api = vi.hoisted(() => ({
  startTelegramLogin: vi.fn(),
  exchangeTelegramCode: vi.fn(),
}));
vi.mock("@/features/auth/api/auth", async (original) => ({ ...(await original<object>()), ...api }));

import { useAuthStore } from "@/store/auth.store";
import { useLocaleStore } from "@/store/locale.store";
import { LoginView } from "./LoginView";

const widgets = () =>
  [...document.querySelectorAll<HTMLScriptElement>("script[data-telegram-login]")];

describe("LoginView", () => {
  beforeEach(() => {
    search = "";
    push.mockReset();
    useLocaleStore.setState({ locale: "kh" });
    useAuthStore.setState({ user: null, hasHydrated: true });
    api.startTelegramLogin.mockReset().mockResolvedValue({ state: "the-state" });
    api.exchangeTelegramCode.mockReset();
  });
  afterEach(cleanup);

  it("adds one Telegram button, carrying the state", async () => {
    render(<StrictMode><LoginView /></StrictMode>);
    await waitFor(() => expect(widgets()).toHaveLength(1));
    const url = new URL(widgets()[0].getAttribute("data-auth-url")!, "http://api.test");
    expect(url.pathname).toBe("/api/auth/login/telegram");
    expect(url.searchParams.get("state")).toBe("the-state");
    expect(url.searchParams.get("redirect_to")).toBe(`${window.location.origin}/kh/login`);
  });

  it("adds the button again after a visit to the Management tab", async () => {
    render(<LoginView />);
    await waitFor(() => expect(widgets()).toHaveLength(1));
    fireEvent.click(screen.getByText("LOGIN.ADMIN_TAB"));
    expect(widgets()).toHaveLength(0);
    fireEvent.click(screen.getByText("LOGIN.LEARNER_TAB"));
    await waitFor(() => expect(widgets()).toHaveLength(1));
  });

  it("shows no button without a state", async () => {
    api.startTelegramLogin.mockRejectedValue(new ApiError(503, "/start"));
    render(<LoginView />);
    expect((await screen.findByRole("alert")).textContent).toBe("LOGIN.TELEGRAM_LOAD_ERROR");
    expect(widgets()).toHaveLength(0);
  });

  it.each([
    ["telegram_failed", "LOGIN.TELEGRAM_FAILED"],
    ["telegram_expired", "LOGIN.TELEGRAM_EXPIRED"],
    ["service_unavailable", "LOGIN.SERVICE_UNAVAILABLE"],
    ["Your account is locked, call 012 345 678", "LOGIN.LOGIN_FAILED"],
    ["constructor", "LOGIN.LOGIN_FAILED"],
    ["%", "LOGIN.LOGIN_FAILED"],
  ])("turns ?error=%s into our own text", async (code, expected) => {
    search = new URLSearchParams({ error: code }).toString();
    render(<LoginView />);
    expect((await screen.findByRole("alert")).textContent).toBe(expected);
  });

  it("does not follow redirect_to to another site", async () => {
    search = new URLSearchParams({
      exchange_code: "c", provider: "telegram", redirect_to: "/kh/..//evil.com",
    }).toString();
    api.exchangeTelegramCode.mockResolvedValue({
      access_token: "t", token_type: "bearer",
      user: { id: "u1", email: null, first_name: "A", last_name: null, picture: null, provider: "telegram" },
    });
    render(<LoginView />);
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(push.mock.calls[0][0]).toMatch(/^\/kh(\/[^/]|$)/);
  });
});
