/** Shared status-filter helpers for the admin contribution review views. */

export type ContributionStatusFilter = "all" | "pending" | "approved" | "rejected";

/** Filter contributions by status. When filter is "all", all contributions pass. */
export function filterContributionsByStatus<T extends { status: string }>(
  contributions: T[],
  status: ContributionStatusFilter,
): T[] {
  if (status === "all") return contributions;
  return contributions.filter((c) => c.status === status);
}

/** Whole days left before a rejected contribution is auto-deleted (0 = today). */
export function daysUntilPurge(purgeAt: string | null | undefined, now: number = Date.now()): number | null {
  if (!purgeAt) return null;
  const ms = new Date(purgeAt).getTime() - now;
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.ceil(ms / 86_400_000));
}
