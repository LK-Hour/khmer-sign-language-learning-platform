// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  listContributions: vi.fn(), approveContribution: vi.fn(),
  rejectContribution: vi.fn(), restoreContribution: vi.fn(), getContribution: vi.fn(),
}));
const t = vi.hoisted(() => (key: string) => key);
vi.mock("../api/contributionsAdminApi", () => api);
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/i18n/useTranslation", () => ({ useTranslation: () => ({ locale: "en", t }) }));
vi.mock("../components/shared/BilingualPageHeader", () => ({ default: () => null }));
vi.mock("../components/shared/SuccessSnackbar", () => ({ default: () => null }));
vi.mock("./ContributionExportMenu", () => ({ default: () => null }));
vi.mock("./useContributionTrail", () => ({
  contributionBreadcrumbs: () => [],
  useContributionTrail: () => ({ trail: [], loading: false }),
}));
vi.mock("./ContributionCard", () => ({
  default: ({ contribution, onApprove }: { contribution: { id: string }; onApprove: (id: string) => void }) => (
    <button onClick={() => onApprove(contribution.id)}>card {contribution.id}</button>
  ),
}));
import ContributionCardGrid from "./ContributionCardGrid";

const answer = (total: number, ...ids: string[]) => ({
  items: ids.map((id) => ({ id, contributor_name: id, word_en: "w", word_kh: "w" })),
  total,
  counts: { all: 40, pending: total, approved: 3, rejected: 2 },
});
const lastCall = () => api.listContributions.mock.lastCall![0];
const flush = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.resetAllMocks(); });

it("loads one page of one lesson, without a request per video", async () => {
  api.listContributions.mockResolvedValue(answer(30, "a", "b"));
  render(<ContributionCardGrid lessonId={7} />);
  await flush();
  expect(lastCall()).toEqual({ lesson_id: 7, status: "all", search: undefined, skip: 0, limit: 12 });
  expect(screen.getByText("card a")).toBeTruthy();
  expect(api.getContribution).not.toHaveBeenCalled();
  expect(screen.getByRole("tab", { name: /TAB_ALL/ }).textContent).toContain("40");

  fireEvent.click(screen.getByRole("button", { name: "Go to page 3" }));
  await flush();
  expect(lastCall()).toMatchObject({ skip: 24, limit: 12 });
});

it("asks the server for the status and the search, from the first page", async () => {
  api.listContributions.mockResolvedValue(answer(30, "a"));
  render(<ContributionCardGrid lessonId={7} />);
  await flush(400);
  fireEvent.click(screen.getByRole("button", { name: "Go to page 2" }));
  await flush();
  fireEvent.click(screen.getByRole("tab", { name: /STATUS_PENDING/ }));
  await flush();
  expect(lastCall()).toMatchObject({ status: "pending", skip: 0 });

  const calls = api.listContributions.mock.calls.length;
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "da" } });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "dara " } });
  await flush(400);
  expect(api.listContributions.mock.calls.length).toBe(calls + 1);
  expect(lastCall()).toMatchObject({ status: "pending", search: "dara", skip: 0 });
});

it("goes back a page when the last video of the last page was approved", async () => {
  api.listContributions.mockResolvedValue(answer(13, "a"));
  api.approveContribution.mockResolvedValue({});
  render(<ContributionCardGrid lessonId={7} />);
  await flush(400);
  fireEvent.click(screen.getByRole("button", { name: "Go to page 2" }));
  await flush();
  api.listContributions.mockImplementation(async ({ skip }) => (skip ? answer(12) : answer(12, "first")));
  fireEvent.click(screen.getByText("card a"));
  fireEvent.click(screen.getByRole("button", { name: "CONTRIBUTION.APPROVE" }));
  await flush();
  await flush();
  expect(api.approveContribution).toHaveBeenCalledWith("a");
  expect(lastCall()).toMatchObject({ skip: 0 });
  expect(screen.getByText("card first")).toBeTruthy();
});

it("ignores a slow answer for the tab that was left", async () => {
  let slow!: (value: unknown) => void;
  api.listContributions.mockImplementation(({ status }) =>
    status === "all" ? new Promise((resolve) => { slow = resolve; }) : Promise.resolve(answer(1, "pending")));
  render(<ContributionCardGrid lessonId={7} />);
  fireEvent.click(screen.getByRole("tab", { name: /STATUS_PENDING/ }));
  await flush();
  await act(async () => { slow(answer(1, "old")); });
  expect(screen.getByText("card pending")).toBeTruthy();
  expect(screen.queryByText("card old")).toBeNull();
});
