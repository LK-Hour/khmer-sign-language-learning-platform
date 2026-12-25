"use client";

import LoadError, { loadErrorState } from "../components/shared/LoadError";
import {
  Alert,
  Box,
  ButtonBase,
  Card,
  Grid,
  Skeleton,
  Stack,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import EmptyState from "@/components/ui/EmptyState";
import type { TranslationKey } from "@/i18n/translations";
import { useTranslation } from "@/i18n/useTranslation";
import { ApiError } from "@/utils/api/client";

import type { ContributionDetail } from "../api/contributionsAdminApi";
import * as contributionsApi from "../api/contributionsAdminApi";
import BilingualPageHeader from "../components/shared/BilingualPageHeader";
import ConfirmDialog from "../components/shared/ConfirmDialog";
import SuccessSnackbar from "../components/shared/SuccessSnackbar";
import SearchInput from "../components/shared/SearchInput";
import { statusTone, type StatusTone } from "../theme/tones";
import ContributionCard from "./ContributionCard";
import ContributionExportMenu from "./ContributionExportMenu";
import { contributionBreadcrumbs, useContributionTrail } from "./useContributionTrail";
import {
  filterContributionsByStatus,
  type ContributionStatusFilter as StatusFilter,
} from "./contributionFilters";
import { KslFontSizes, KslRadii } from "@/theme/theme";

// ── Types ────────────────────────────────────────────────────────────────────

export interface ContributionCardGridProps {
  wordId: number;
}

const STATUS_TABS: Array<{ value: StatusFilter; labelKey: TranslationKey; tone: StatusTone }> = [
  { value: "all", labelKey: "CONTRIBUTION.TAB_ALL", tone: "neutral" },
  { value: "pending", labelKey: "CONTRIBUTION.STATUS_PENDING", tone: "warning" },
  { value: "approved", labelKey: "CONTRIBUTION.STATUS_APPROVED", tone: "success" },
  { value: "rejected", labelKey: "CONTRIBUTION.STATUS_REJECTED", tone: "error" },
];

const EMPTY_STATUS_KEYS: Record<Exclude<StatusFilter, "all">, TranslationKey> = {
  pending: "CONTRIBUTION.EMPTY_PENDING",
  approved: "CONTRIBUTION.EMPTY_APPROVED",
  rejected: "CONTRIBUTION.EMPTY_REJECTED",
};

// ── Component ────────────────────────────────────────────────────────────────

export default function ContributionCardGrid({ wordId }: ContributionCardGridProps) {
  const [contributions, setContributions] = useState<ContributionDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [actionError, setActionError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  // Approve/reject waits for the admin to confirm in a dialog.
  const [pendingAction, setPendingAction] = useState<
    { id: string; action: "approve" | "reject"; name: string } | null
  >(null);
  const router = useRouter();
  const { t, locale } = useTranslation();
  const { trail, loading: trailLoading } = useContributionTrail(wordId);

  // ── Data fetching ────────────────────────────────────────────────────────

  const fetchContributions = useCallback(async (opts?: { silent?: boolean }) => {
    // Silent refreshes (after approve/reject) keep the grid on screen instead
    // of flashing back to skeletons.
    if (!opts?.silent) setLoading(true);
    setError(null);
    try {
      const data = await contributionsApi.listContributions({ word_id: wordId, status: "all" });
      // Fetch full detail for each contribution to get video_url
      const detailed: ContributionDetail[] = await Promise.all(
        data.map(async (item) => {
          try {
            const detail = await contributionsApi.getContribution(item.id);
            return detail;
          } catch {
            // Fallback: use list item data without video
            return {
              ...item,
              video_url: null,
              word_id: wordId,
              user_id: null,
              guest_id: null,
              reviewed_by: null,
              reviewer_name: null,
              reviewed_at: null,
              rejection_reason: null,
            };
          }
        }),
      );
      setContributions(detailed);
    } catch (err) {
      setError(loadErrorState(err, t("CONTRIBUTION.LOAD_FAILED")));
    } finally {
      setLoading(false);
    }
  }, [wordId, t]);

  useEffect(() => {
    fetchContributions();
  }, [fetchContributions]);

  // ── Handlers ─────────────────────────────────────────────────────────────

  const handleDetails = useCallback(
    (id: string) => {
      router.push(`/${locale}/admin/contributions/${id}/review`);
    },
    [router, locale],
  );

  const handleApprove = useCallback(
    async (id: string) => {
      setActionError(null);
      setBusyId(id);
      try {
        await contributionsApi.approveContribution(id);
        await fetchContributions({ silent: true });
      } catch (err) {
        setActionError(
          err instanceof ApiError
            ? err.message
            : t("CONTRIBUTION.APPROVE_FAILED"),
        );
      } finally {
        setBusyId(null);
      }
    },
    [fetchContributions, t],
  );

  const handleReject = useCallback(
    async (id: string) => {
      setActionError(null);
      setBusyId(id);
      try {
        await contributionsApi.rejectContribution(id, "Rejected by admin");
        await fetchContributions({ silent: true });
      } catch (err) {
        setActionError(
          err instanceof ApiError
            ? err.message
            : t("CONTRIBUTION.REJECT_FAILED"),
        );
      } finally {
        setBusyId(null);
      }
    },
    [fetchContributions, t],
  );

  const handleRestore = useCallback(
    async (id: string) => {
      setActionError(null);
      setBusyId(id);
      try {
        await contributionsApi.restoreContribution(id);
        await fetchContributions({ silent: true });
      } catch (err) {
        setActionError(
          err instanceof ApiError
            ? err.message
            : t("CONTRIBUTION.RESTORE_FAILED"),
        );
      } finally {
        setBusyId(null);
      }
    },
    [fetchContributions, t],
  );

  const requestApprove = useCallback(
    (id: string) => {
      const name = contributions.find((c) => c.id === id)?.contributor_name ?? "";
      setPendingAction({ id, action: "approve", name });
    },
    [contributions],
  );

  const requestReject = useCallback(
    (id: string) => {
      const name = contributions.find((c) => c.id === id)?.contributor_name ?? "";
      setPendingAction({ id, action: "reject", name });
    },
    [contributions],
  );

  const confirmPendingAction = useCallback(async () => {
    if (!pendingAction) return;
    const { id, action } = pendingAction;
    await (action === "approve" ? handleApprove(id) : handleReject(id));
    setPendingAction(null);
  }, [pendingAction, handleApprove, handleReject]);

  // ── Derived state ────────────────────────────────────────────────────────

  const searchedContributions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contributions;
    return contributions.filter((c) =>
      [c.contributor_name, c.word_kh, c.word_en ?? ""].some((field) =>
        field.toLowerCase().includes(q),
      ),
    );
  }, [contributions, search]);

  const counts = useMemo(() => {
    const result: Record<StatusFilter, number> = {
      all: searchedContributions.length,
      pending: 0,
      approved: 0,
      rejected: 0,
    };
    for (const c of searchedContributions) result[c.status] += 1;
    return result;
  }, [searchedContributions]);

  const filteredContributions = useMemo(
    () => filterContributionsByStatus(searchedContributions, statusFilter),
    [searchedContributions, statusFilter],
  );

  // ── Header: the word in both languages, under Data Contribution › Unit › Chapter ──

  const wordNode = trail[trail.length - 1];
  const sample = contributions[0];
  const fallbackWord = sample ? { id: wordId, en: sample.word_en, kh: sample.word_kh } : undefined;
  const header = (
    <BilingualPageHeader
      loading={trailLoading || (trail.length === 0 && loading)}
      title={
        wordNode
          ? { en: wordNode.name_en, kh: wordNode.name_kh }
          : fallbackWord
            ? { en: fallbackWord.en, kh: fallbackWord.kh }
            : "ADMIN.NAV_DATA_CONTRIBUTION"
      }
      breadcrumbs={contributionBreadcrumbs(trail, locale, { fallbackWord })}
    />
  );

  // ── Loading state ──────────────────────────────────────────────────────

  if (loading) {
    return (
      <Box>
        {header}
        <Skeleton variant="rounded" height={68} sx={{ mb: 3, borderRadius: `${KslRadii.xl}px` }} />
        <Grid container spacing={2.5}>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Grid key={i} size={{ xs: 12, sm: 6, md: 4 }}>
              <Skeleton variant="rounded" height={320} sx={{ borderRadius: `${KslRadii.xl}px` }} />
            </Grid>
          ))}
        </Grid>
      </Box>
    );
  }

  // ── Error state ────────────────────────────────────────────────────────

  if (error) {
    return (
      <Box>
        {header}
        <LoadError error={error} onRetry={() => fetchContributions()} />
      </Box>
    );
  }

  // ── Main content ───────────────────────────────────────────────────────

  return (
    <Box>
      {header}
      <SuccessSnackbar />
      <ConfirmDialog
        open={pendingAction !== null}
        onClose={() => setPendingAction(null)}
        onConfirm={confirmPendingAction}
        loading={pendingAction !== null && busyId === pendingAction.id}
        confirmColor={pendingAction?.action === "approve" ? "success" : "error"}
        title={t(
          pendingAction?.action === "approve"
            ? "CONTRIBUTION.CONFIRM_APPROVE_TITLE"
            : "CONTRIBUTION.CONFIRM_REJECT_TITLE",
        )}
        message={t(
          pendingAction?.action === "approve"
            ? "CONTRIBUTION.CONFIRM_APPROVE_MESSAGE"
            : "CONTRIBUTION.CONFIRM_REJECT_MESSAGE",
        ).replace("{name}", pendingAction?.name ?? "")}
        confirmLabel={t(
          pendingAction?.action === "approve" ? "CONTRIBUTION.APPROVE" : "CONTRIBUTION.REJECT",
        )}
      />
      {/* ── Toolbar: status tabs + search ─────────────────────────── */}
      <Card
        sx={(theme) => ({
          mb: 3,
          p: 1.5,
          borderRadius: `${KslRadii.xl}px`,
          border: `1px solid ${theme.palette.divider}`,
          boxShadow: "none",
          display: "flex",
          flexDirection: { xs: "column", md: "row" },
          alignItems: { xs: "stretch", md: "center" },
          justifyContent: "space-between",
          gap: 1.5,
        })}
      >
        <Box
          role="tablist"
          aria-label={t("CONTRIBUTION.FILTER_BY_STATUS")}
          sx={(theme) => ({
            display: "inline-flex",
            flexWrap: "wrap",
            gap: 0.5,
            p: 0.5,
            borderRadius: `${KslRadii.md}px`,
            bgcolor: "background.neutral",
            border: `1px solid ${theme.palette.divider}`,
            alignSelf: { xs: "flex-start", md: "center" },
          })}
        >
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <ButtonBase
                key={tab.value}
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(tab.value)}
                sx={(theme) => ({
                  gap: 1,
                  height: 32,
                  px: 1.5,
                  borderRadius: `${KslRadii.sm}px`,
                  fontSize: KslFontSizes.xsPlus,
                  fontWeight: active ? 700 : 500,
                  color: active ? "text.primary" : "text.secondary",
                  bgcolor: active ? "background.paper" : "transparent",
                  boxShadow: active
                    ? `0 1px 3px ${alpha(theme.palette.grey[500], 0.24)}`
                    : "none",
                  transition: theme.transitions.create(["background-color", "color"], {
                    duration: 120,
                  }),
                  "&:hover": { color: "text.primary" },
                  "&.Mui-focusVisible": {
                    outline: `2px solid ${theme.palette.primary.main}`,
                  },
                })}
              >
                {t(tab.labelKey)}
                <Box
                  component="span"
                  sx={(theme) => {
                    const tone = statusTone(theme, tab.tone);
                    return {
                      minWidth: 20,
                      height: 18,
                      px: 0.625,
                      borderRadius: `${KslRadii.xs}px`,
                      fontSize: KslFontSizes["2xs"],
                      fontWeight: 700,
                      lineHeight: "18px",
                      textAlign: "center",
                      ...(tab.tone === "neutral"
                        ? { bgcolor: "transparent", color: "text.secondary" }
                        : tone),
                    };
                  }}
                >
                  {counts[tab.value]}
                </Box>
              </ButtonBase>
            );
          })}
        </Box>

        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={t("CONTRIBUTION.SEARCH_PLACEHOLDER")}
            sx={{ width: { xs: "100%", md: 260 }, height: 40, bgcolor: "background.neutral" }}
          />
          <ContributionExportMenu lessonId={wordId} />
        </Stack>
      </Card>

      {actionError && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      )}

      {statusFilter === "rejected" && counts.rejected > 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {t("CONTRIBUTION.TRASH_NOTICE")}
        </Alert>
      )}

      {/* Contribution cards grid */}
      {filteredContributions.length === 0 ? (
        <EmptyState
          size="lg"
          title={
            contributions.length === 0
              ? t("CONTRIBUTION.EMPTY_WORD")
              : search.trim() || statusFilter === "all"
                ? t("CONTRIBUTION.EMPTY_SEARCH")
                : t(EMPTY_STATUS_KEYS[statusFilter])
          }
        />
      ) : (
        <Grid container spacing={2.5}>
          {filteredContributions.map((contribution) => (
            <Grid key={contribution.id} size={{ xs: 12, sm: 6, md: 4 }}>
              <ContributionCard
                contribution={contribution}
                onApprove={requestApprove}
                onReject={requestReject}
                onRestore={handleRestore}
                onDetails={handleDetails}
                busy={busyId === contribution.id}
              />
            </Grid>
          ))}
        </Grid>
      )}
    </Box>
  );
}
