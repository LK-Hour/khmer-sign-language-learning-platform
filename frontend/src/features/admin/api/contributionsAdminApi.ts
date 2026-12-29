/** Client for the contributions admin API (/api/admin/contributions/...).
 *
 * Provides functions for browsing the curriculum tree with pending counts,
 * listing/filtering contributions, and performing approve/reject actions.
 */

import { apiFetch } from "@/utils/api/client";

// ── Types ────────────────────────────────────────────────────────────────────

export interface ContributionTreeNode {
  id: number;
  name_en: string;
  name_kh: string;
  node_type: "unit" | "chapter" | "lesson";
  pending_count: number;
  children: ContributionTreeNode[];
}

export interface ContributionListItem {
  id: string;
  contributor_name: string;
  word_kh: string;
  word_en: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  /** When the contribution was rejected (its auto-delete countdown start). */
  trashed_at: string | null;
  /** When a rejected or never-reviewed contribution will be permanently deleted. */
  purge_at: string | null;
}

export interface ContributionDetail extends ContributionListItem {
  /** Signed link that stops working after 10 minutes. */
  video_url: string | null;
  word_id: number;
  /** The lesson it was recorded in. The review screens are per lesson. */
  lesson_id: number | null;
  user_id: string | null;
  guest_id: string | null;
  reviewed_by: string | null;
  /** Display name of the admin who reviewed it (null if unreviewed or deleted). */
  reviewer_name: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
}

export type ContributionStatusFilter = "all" | ContributionListItem["status"];

export interface ContributionPage {
  items: ContributionDetail[];
  /** How many match the open status, on all pages together. */
  total: number;
  counts: Record<ContributionStatusFilter, number>;
}

export interface ContributionListParams {
  status?: ContributionStatusFilter;
  lesson_id?: number;
  search?: string;
  skip?: number;
  limit?: number;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function buildQuery(params: Record<string, unknown>): string {
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== null,
  );
  if (entries.length === 0) return "";
  return "?" + entries.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");
}

// ── API Functions ────────────────────────────────────────────────────────────

/** Fetch the curriculum tree with pending contribution counts per node. */
export const getContributionTree = () =>
  apiFetch<ContributionTreeNode[]>("/api/admin/contributions/tree");

/** One page of contributions, newest first, with the number in each status. */
export const listContributions = (params: ContributionListParams = {}) =>
  apiFetch<ContributionPage>(
    `/api/admin/contributions${buildQuery(params as Record<string, unknown>)}`,
  );

/** Get detailed information about a single contribution. */
export const getContribution = (id: string) =>
  apiFetch<ContributionDetail>(`/api/admin/contributions/${id}`);

/** Approve a pending contribution. */
export const approveContribution = (id: string) =>
  apiFetch<ContributionDetail>(`/api/admin/contributions/${id}/approve`, {
    method: "PUT",
  });

/** Reject a pending contribution with a required reason. */
export const rejectContribution = (id: string, rejectionReason: string) =>
  apiFetch<ContributionDetail>(`/api/admin/contributions/${id}/reject`, {
    method: "PUT",
    body: JSON.stringify({ rejection_reason: rejectionReason }),
  });

/** Restore a rejected contribution back to pending review (cancels auto-delete). */
export const restoreContribution = (id: string) =>
  apiFetch<ContributionDetail>(`/api/admin/contributions/${id}/restore`, {
    method: "PUT",
  });

// ── Export ───────────────────────────────────────────────────────────────────

/** Curriculum branch to export: everything, or one unit / level (chapter) / class (lesson). */
export type ContributionExportScope =
  | { scope: "all" }
  | { scope: "unit" | "chapter" | "lesson"; scopeId: number };

export interface ContributionExportResult {
  blob: Blob;
  filename: string;
  /** Videos written to the archive. */
  videoCount: number;
  /** Approved contributions whose video file was missing on disk. */
  missingCount: number;
}

/** Building a large archive can outlast the default request timeout. */
const EXPORT_TIMEOUT_MS = 10 * 60_000;

function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8) return decodeURIComponent(utf8[1]);
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1] : null;
}

/** Download approved contribution videos in scope as a ZIP (one folder per word + manifest.csv). */
export async function exportContributions(
  target: ContributionExportScope,
): Promise<ContributionExportResult> {
  const query = buildQuery({
    scope: target.scope,
    scope_id: target.scope === "all" ? undefined : target.scopeId,
  });
  const res = await apiFetch<Response>(`/api/admin/contributions/export${query}`, {
    responseType: "response",
    signal: AbortSignal.timeout(EXPORT_TIMEOUT_MS),
  });
  return {
    blob: await res.blob(),
    filename:
      filenameFromDisposition(res.headers.get("Content-Disposition")) ??
      "contributions-approved.zip",
    videoCount: Number(res.headers.get("X-Export-Video-Count") ?? 0),
    missingCount: Number(res.headers.get("X-Export-Missing-Count") ?? 0),
  };
}
