"use client";

import LoadError from "../components/shared/LoadError";
import {
  Box,
  Skeleton,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useCallback, useMemo, useState } from "react";

import type { ContributionListItem } from "../api/contributionsAdminApi";
import ContributionReviewCard from "./ContributionReviewCard";
import {
  filterContributionsByStatus,
  type ContributionStatusFilter as StatusFilter,
} from "./contributionFilters";
import { useTranslation } from "@/i18n/useTranslation";

// ── Types ────────────────────────────────────────────────────────────────────

interface ContributionReviewListProps {
  contributions: ContributionListItem[];
  loading: boolean;
  error: string | null;
  selectedWordId: number | null;
  onRetry: () => void;
  onReview?: (contributionId: string) => void;
}

// ── Component ────────────────────────────────────────────────────────────────

export default function ContributionReviewList({
  contributions,
  loading,
  error,
  selectedWordId,
  onRetry,
  onReview,
}: ContributionReviewListProps) {
  const { t } = useTranslation();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("pending");

  const handleFilterChange = useCallback(
    (_event: React.MouseEvent<HTMLElement>, newFilter: StatusFilter | null) => {
      if (newFilter !== null) {
        setStatusFilter(newFilter);
      }
    },
    [],
  );

  const filteredContributions = useMemo(
    () => filterContributionsByStatus(contributions, statusFilter),
    [contributions, statusFilter],
  );

  // ── No word selected state ─────────────────────────────────────────────

  if (!selectedWordId) {
    return (
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
          p: 4,
        }}
      >
        <Typography
          sx={{ fontSize: "0.875rem", color: "text.secondary" }}
        >
          {t("CONTRIBUTION.SELECT_WORD_HINT")}
        </Typography>
      </Box>
    );
  }

  // ── Loading state ──────────────────────────────────────────────────────

  if (loading) {
    return (
      <Stack spacing={2} sx={{ p: 2 }}>
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} variant="rounded" height={180} />
        ))}
      </Stack>
    );
  }

  // ── Error state ────────────────────────────────────────────────────────

  if (error) {
    return (
      <Box sx={{ p: 2 }}>
        <LoadError error={error} onRetry={onRetry} />
      </Box>
    );
  }

  // ── Main content ───────────────────────────────────────────────────────

  return (
    <Box sx={{ p: 2 }}>
      {/* Status filter tabs */}
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", mb: 2 }}
      >
        <ToggleButtonGroup
          value={statusFilter}
          exclusive
          onChange={handleFilterChange}
          size="small"
          aria-label={t("CONTRIBUTION.FILTER_BY_STATUS")}
        >
          <ToggleButton
            value="all"
            sx={{ textTransform: "none", fontSize: "0.75rem", px: 1.5 }}
          >
            {t("CONTRIBUTION.TAB_ALL")} ({contributions.length})
          </ToggleButton>
          <ToggleButton
            value="pending"
            sx={{ textTransform: "none", fontSize: "0.75rem", px: 1.5 }}
          >
            {t("CONTRIBUTION.STATUS_PENDING")} (
            {contributions.filter((c) => c.status === "pending").length})
          </ToggleButton>
          <ToggleButton
            value="approved"
            sx={{ textTransform: "none", fontSize: "0.75rem", px: 1.5 }}
          >
            {t("CONTRIBUTION.STATUS_APPROVED")} (
            {contributions.filter((c) => c.status === "approved").length})
          </ToggleButton>
          <ToggleButton
            value="rejected"
            sx={{ textTransform: "none", fontSize: "0.75rem", px: 1.5 }}
          >
            {t("CONTRIBUTION.STATUS_REJECTED")} (
            {contributions.filter((c) => c.status === "rejected").length})
          </ToggleButton>
        </ToggleButtonGroup>
      </Stack>

      {/* Contribution cards */}
      {filteredContributions.length === 0 ? (
        <Typography
          sx={{
            fontSize: "0.875rem",
            color: "text.secondary",
            textAlign: "center",
            py: 4,
          }}
        >
          {contributions.length === 0 || statusFilter === "all"
            ? t("CONTRIBUTION.EMPTY_WORD")
            : statusFilter === "pending"
              ? t("CONTRIBUTION.EMPTY_PENDING")
              : statusFilter === "approved"
                ? t("CONTRIBUTION.EMPTY_APPROVED")
                : t("CONTRIBUTION.EMPTY_REJECTED")}
        </Typography>
      ) : (
        <Stack spacing={2}>
          {filteredContributions.map((contribution) => (
            <ContributionReviewCard
              key={contribution.id}
              contribution={contribution}
              onReviewSuccess={onRetry}
              onReview={onReview}
            />
          ))}
        </Stack>
      )}
    </Box>
  );
}
