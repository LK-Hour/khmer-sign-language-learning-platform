// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const getContribution = vi.hoisted(() => vi.fn());
vi.mock("../api/contributionsAdminApi", () => ({ getContribution }));
import { visibleDaysLeft } from "./contributionFilters";
import { useContributionVideo } from "./useContributionVideo";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });

it("gets a new link when the old one expired, again and again", async () => {
  const { result } = renderHook(() => useContributionVideo("c1", "/v?signature=1"));
  for (const n of [2, 3]) {
    getContribution.mockResolvedValueOnce({ video_url: `/v?signature=${n}` });
    await act(async () => { await result.current.onError(); });
    expect(result.current.url).toContain(`signature=${n}`);
    expect(result.current.failed).toBe(false);
    vi.advanceTimersByTime(11 * 60_000);
  }
});

it("stops when the new link does not play either", async () => {
  getContribution.mockResolvedValue({ video_url: "/v?signature=2" });
  const { result } = renderHook(() => useContributionVideo("c1", "/v?signature=1"));
  await act(async () => { await result.current.onError(); });
  await act(async () => { await result.current.onError(); });
  expect(result.current.failed).toBe(true);
  expect(getContribution).toHaveBeenCalledOnce();
});

it("shows the days left always in the trash, and only near the end while pending", () => {
  const now = Date.parse("2026-12-29T00:00:00Z");
  const inDays = (n: number) => new Date(now + n * 86_400_000).toISOString();
  expect(visibleDaysLeft({ status: "rejected", purge_at: inDays(29) }, now)).toBe(29);
  expect(visibleDaysLeft({ status: "pending", purge_at: inDays(80) }, now)).toBeNull();
  expect(visibleDaysLeft({ status: "pending", purge_at: inDays(5) }, now)).toBe(5);
  expect(visibleDaysLeft({ status: "approved", purge_at: null }, now)).toBeNull();
});
