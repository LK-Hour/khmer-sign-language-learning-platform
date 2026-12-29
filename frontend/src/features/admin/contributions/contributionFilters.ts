/** Shared helpers for the admin contribution review views. */

/** Days left before we warn that nobody has reviewed a pending contribution. */
const PENDING_WARNING_DAYS = 14;

/** Whole days left before a contribution is auto-deleted (0 = today). */
export function daysUntilPurge(purgeAt: string | null | undefined, now: number = Date.now()): number | null {
  if (!purgeAt) return null;
  const ms = new Date(purgeAt).getTime() - now;
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.ceil(ms / 86_400_000));
}

/** Days left, when they are worth showing: always in the trash, near the end while pending. */
export function visibleDaysLeft(
  contribution: { status: string; purge_at: string | null },
  now?: number,
): number | null {
  const days = daysUntilPurge(contribution.purge_at, now);
  if (contribution.status === "rejected") return days;
  if (contribution.status === "pending" && days !== null && days <= PENDING_WARNING_DAYS) return days;
  return null;
}
