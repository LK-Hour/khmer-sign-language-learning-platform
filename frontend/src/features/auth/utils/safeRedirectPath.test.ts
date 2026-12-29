// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "./safeRedirectPath";

const FALLBACK = "/kh/home";
const go = (target: string | null, locale = "kh") => safeRedirectPath(target, locale, FALLBACK);

describe("safeRedirectPath", () => {
  it.each([
    ["/kh", "/kh"],
    ["/kh/finger-spelling/1?tab=2#top", "/kh/finger-spelling/1?tab=2#top"],
    ["/kh/a/../b", "/kh/b"],
    [`${window.location.origin}/kh/word`, "/kh/word"],
  ])("accepts %s", (target, expected) => {
    expect(go(target)).toBe(expected);
  });

  it.each([
    null,
    "",
    "/",
    "/en/home",
    "/khmer",
    "kh/home/../../x",
    "//evil.com",
    "//evil.com/kh/",
    "/kh/..//evil.com",
    "/kh/../\\evil.com",
    "/kh/%2e%2e//evil.com",
    "/kh/.\t.//evil.com",
    "\\\\evil.com/kh/",
    "https://evil.com/kh/home",
    "https:evil.com/kh/",
    "javascript:alert(1)//kh/",
    "http://[bad",
  ])("refuses %s", (target) => {
    expect(go(target)).toBe(FALLBACK);
  });

  it("never returns an address of another site", () => {
    const parts = ["/kh/", "..", "/", "//", "\\", "%2e%2e", "evil.com", "@", ":", "\t", "?", "#", "."];
    for (let n = 0; n < parts.length ** 4; n++) {
      let target = "/kh/";
      for (let i = n, k = 0; k < 4; k++, i = Math.floor(i / parts.length)) target += parts[i % parts.length];
      const url = new URL(go(target), window.location.origin);
      if (url.origin !== window.location.origin) throw new Error(target);
    }
  });
});
