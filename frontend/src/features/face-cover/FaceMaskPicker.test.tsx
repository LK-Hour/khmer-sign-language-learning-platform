// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FaceMaskPicker from "./FaceMaskPicker";

vi.mock("@/i18n/useTranslation", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const saved = () => window.localStorage.getItem("ksl.faceMask");
const openMenu = () => fireEvent.click(screen.getByRole("button", { name: "FACE_MASK.LABEL" }));
const toggle = () => screen.getByRole("menuitemcheckbox", { name: "FACE_MASK.TOGGLE" });

describe("FaceMaskPicker", () => {
  beforeEach(() => {
    // Node's own localStorage global hides jsdom's, so use an in-memory one.
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("turns the cover off and restores the last style", () => {
    window.localStorage.setItem("ksl.faceMask", "avatar");
    render(<FaceMaskPicker />);
    openMenu();
    expect(toggle().getAttribute("aria-checked")).toBe("true");

    fireEvent.click(toggle());
    expect(saved()).toBe("off");
    expect(toggle().getAttribute("aria-checked")).toBe("false");

    fireEvent.click(toggle());
    expect(saved()).toBe("avatar");
  });

  it("keeps a style on when it is chosen again", () => {
    window.localStorage.setItem("ksl.faceMask", "solid");
    render(<FaceMaskPicker />);
    openMenu();
    fireEvent.click(screen.getByRole("menuitemradio", { name: "FACE_MASK.SOLID" }));
    expect(saved()).toBe("solid");
  });
});
