// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const user = (id: string) => ({
  id, email: null, first_name: id, last_name: null, picture: null, provider: "email", is_guest: false,
});
const login = (id: string) => ({ access_token: `token-${id}`, token_type: "bearer", expires_in: 1800, user: user(id) });
const reply = (id: string) => new Response(JSON.stringify(login(id)), { status: 200 });

let saved: Map<string, string>;
let respond: () => Promise<Response>;

async function load() {
  const { useAuthStore } = await import("@/store/auth.store");
  const { refreshAuthSession } = await import("@/utils/api/client");
  return { useAuthStore, refreshAuthSession };
}

describe("a refresh that answers with a different user", () => {
  beforeEach(() => {
    vi.resetModules();
    saved = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
      removeItem: (key: string) => void saved.delete(key),
    });
    vi.stubGlobal("fetch", vi.fn(() => respond()));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the session when the user is the same", async () => {
    respond = async () => reply("a");
    const { useAuthStore, refreshAuthSession } = await load();
    useAuthStore.getState().setAuth(login("a"));
    expect(await refreshAuthSession()).toBe("token-a");
    expect(useAuthStore.getState().user?.id).toBe("a");
  });

  it.each([false, true])("signs out here and hands out no token (on the retry: %s)", async (onRetry) => {
    const answers = [...(onRetry ? [new Response("{}", { status: 401 })] : []), reply("attacker")];
    respond = async () => answers.shift()!;
    const { useAuthStore, refreshAuthSession } = await load();
    useAuthStore.getState().setAuth(login("a"));
    expect(await refreshAuthSession()).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({ user: null, token: null, isAuthenticated: false });
  });

  it("switches to a person who logged in normally in another tab", async () => {
    respond = async () => reply("b");
    const { useAuthStore, refreshAuthSession } = await load();
    useAuthStore.getState().setAuth(login("a"));
    const entry = JSON.parse(saved.get("ksl-auth")!);
    Object.assign(entry.state, { user: user("b"), token: "token-b" });
    saved.set("ksl-auth", JSON.stringify(entry));

    expect(await refreshAuthSession()).toBeNull(); // the old request is not resent as "b"
    expect(useAuthStore.getState()).toMatchObject({ token: "token-b", user: { id: "b" } });
    expect(JSON.parse(saved.get("ksl-auth")!).state.user.id).toBe("b");
  });

  it("leaves a login alone that finished while the refresh was running", async () => {
    let answer!: (response: Response) => void;
    respond = () => new Promise((resolve) => (answer = resolve));
    const { useAuthStore, refreshAuthSession } = await load();
    useAuthStore.getState().setAuth(login("a"));
    const refresh = refreshAuthSession();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    useAuthStore.getState().setAuth(login("b"));
    answer(reply("a"));
    expect(await refresh).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({ token: "token-b", user: { id: "b" } });
  });
});
