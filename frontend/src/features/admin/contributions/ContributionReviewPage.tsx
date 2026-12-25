"use client";

import LoadError, { loadErrorState } from "../components/shared/LoadError";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import ArrowBack from "@mui/icons-material/ArrowBack";
import Check from "@mui/icons-material/Check";
import Close from "@mui/icons-material/Close";
import RestoreRounded from "@mui/icons-material/RestoreRounded";

import { ApiError } from "@/utils/api/client";
import { resolveApiAssetUrl } from "@/features/finger-spelling/api/config";
import type { Locale } from "@/i18n/config";
import type { TranslationKey } from "@/i18n/translations";
import { useTranslation } from "@/i18n/useTranslation";

import type { ContributionDetail } from "../api/contributionsAdminApi";
import * as contributionsApi from "../api/contributionsAdminApi";
import BilingualPageHeader from "../components/shared/BilingualPageHeader";
import ConfirmDialog from "../components/shared/ConfirmDialog";
import { daysUntilPurge } from "./contributionFilters";
import { contributionBreadcrumbs, useContributionTrail } from "./useContributionTrail";
import { KslFontSizes, KslRadii } from "@/theme/theme";

// ── Types ────────────────────────────────────────────────────────────────────

interface ContributionReviewPageProps {
  contributionId: string;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_LABEL_KEYS: Record<string, TranslationKey> = {
  pending: "CONTRIBUTION.STATUS_PENDING",
  approved: "CONTRIBUTION.STATUS_APPROVED",
  rejected: "CONTRIBUTION.STATUS_REJECTED",
};

function formatDateTime(dateStr: string | null | undefined, locale: Locale): string {
  if (!dateStr) return "—";
  const date = new Date(dateStr);
  return date.toLocaleString(locale === "kh" ? "km-KH" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getStatusColor(status: string): "warning" | "success" | "error" | "default" {
  switch (status) {
    case "pending":
      return "warning";
    case "approved":
      return "success";
    case "rejected":
      return "error";
    default:
      return "default";
  }
}

// ── Component ────────────────────────────────────────────────────────────────

export default function ContributionReviewPage({
  contributionId,
}: ContributionReviewPageProps) {
  const router = useRouter();
  const { t, locale } = useTranslation();
  const statusLabel = (status: string) =>
    STATUS_LABEL_KEYS[status] ? t(STATUS_LABEL_KEYS[status]) : status;

  // Data state
  const [contribution, setContribution] = useState<ContributionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Action state
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Reject form state
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");

  // Approve/reject asks for confirmation first.
  const [confirmAction, setConfirmAction] = useState<"approve" | "reject" | null>(null);

  // Media state
  const [videoError, setVideoError] = useState(false);

  const { trail, loading: trailLoading } = useContributionTrail(contribution?.word_id ?? null);

  // ── Fetch contribution detail ────────────────────────────────────────────

  const fetchContribution = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await contributionsApi.getContribution(contributionId);
      setContribution(data);
    } catch (err) {
      setError(loadErrorState(err, t("CONTRIBUTION.DETAIL_LOAD_FAILED")));
    } finally {
      setLoading(false);
    }
  }, [contributionId, t]);

  useEffect(() => {
    fetchContribution();
  }, [fetchContribution]);

  // ── Handlers ─────────────────────────────────────────────────────────────

  // Back to the word's contribution list; if the contribution hasn't loaded, fall back to history.
  const wordListPath = contribution
    ? `/${locale}/admin/contributions/${contribution.word_id}`
    : null;

  const handleBack = () => {
    if (wordListPath) router.push(wordListPath);
    else router.back();
  };

  const handleApprove = async () => {
    setConfirmAction(null);
    setActionLoading(true);
    setActionError(null);
    try {
      await contributionsApi.approveContribution(contributionId);
      router.push(`${wordListPath ?? `/${locale}/admin`}?success=approved`);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : t("CONTRIBUTION.APPROVE_FAILED"),
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    setConfirmAction(null);
    if (!rejectionReason.trim()) {
      setActionError(t("CONTRIBUTION.REJECTION_REQUIRED"));
      return;
    }
    setActionLoading(true);
    setActionError(null);
    try {
      await contributionsApi.rejectContribution(
        contributionId,
        rejectionReason.trim(),
      );
      router.push(`${wordListPath ?? `/${locale}/admin`}?success=rejected`);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : t("CONTRIBUTION.REJECT_FAILED"),
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleRestore = async () => {
    setActionLoading(true);
    setActionError(null);
    try {
      const restored = await contributionsApi.restoreContribution(contributionId);
      setContribution(restored);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : t("CONTRIBUTION.RESTORE_FAILED"),
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelReject = () => {
    setShowRejectForm(false);
    setRejectionReason("");
    setActionError(null);
  };

  // ── Loading state ──────────────────────────────────────────────────────

  if (loading) {
    return (
      <Box>
        <Stack direction="row" sx={{ alignItems: "center", mb: 3 }}>
          <Skeleton variant="rounded" width={100} height={36} />
        </Stack>
        <Skeleton variant="text" width={300} height={40} sx={{ mb: 2 }} />
        <Skeleton variant="rounded" height={300} sx={{ mb: 3 }} />
        <Skeleton variant="rounded" height={200} />
      </Box>
    );
  }

  // ── Error state ────────────────────────────────────────────────────────

  if (error || !contribution) {
    return (
      <Box>
        <Button
          startIcon={<ArrowBack />}
          onClick={handleBack}
          sx={{ mb: 2, textTransform: "none" }}
        >
          {t("CONTRIBUTION.BACK_TO_LIST")}
        </Button>
        <LoadError error={error || t("CONTRIBUTION.NOT_FOUND")}
          onRetry={() => fetchContribution()} />
      </Box>
    );
  }

  // ── Resolve media URL ──────────────────────────────────────────────────

  const mediaUrl = contribution.video_url
    ? resolveApiAssetUrl(contribution.video_url) ?? contribution.video_url
    : null;

  const isVideo = contribution.video_url
    ? /\.(mp4|webm|ogg|mov)$/i.test(contribution.video_url) ||
      contribution.video_url.includes("video")
    : false;

  // ── Main content ───────────────────────────────────────────────────────

  return (
    <Box sx={{ pb: 4 }}>
      {/* Back button */}
      <Button
        startIcon={<ArrowBack />}
        onClick={handleBack}
        sx={{ mb: 3, textTransform: "none" }}
      >
        {t("CONTRIBUTION.BACK_TO_LIST")}
      </Button>

      <BilingualPageHeader
        title="CONTRIBUTION.REVIEW_TITLE"
        titleAdornment={
          <Chip
            label={statusLabel(contribution.status)}
            color={getStatusColor(contribution.status)}
            size="small"
            sx={{ fontWeight: 600 }}
          />
        }
        breadcrumbs={
          trailLoading
            ? undefined
            : [
                ...contributionBreadcrumbs(trail, locale, {
                  linkWord: true,
                  fallbackWord: {
                    id: contribution.word_id,
                    en: contribution.word_en,
                    kh: contribution.word_kh,
                  },
                }),
                { label: "CONTRIBUTION.REVIEW_TITLE" },
              ]
        }
      />

      {/* Action Error */}
      {actionError && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {actionError}
        </Alert>
      )}

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
          gap: 3,
        }}
      >
        {/* Left Column: Media */}
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 2 }}>
              {t("CONTRIBUTION.CONTRIBUTED_MEDIA")}
            </Typography>

            {mediaUrl && !videoError ? (
              <Box
                sx={{
                  borderRadius: `${KslRadii.sm}px`,
                  overflow: "hidden",
                  bgcolor: "#000",
                }}
              >
                {isVideo ? (
                  <video
                    controls
                    crossOrigin="anonymous"
                    preload="metadata"
                    onError={() => setVideoError(true)}
                    style={{
                      width: "100%",
                      maxHeight: 400,
                      display: "block",
                    }}
                    src={mediaUrl}
                  >
                    {t("CONTRIBUTION.VIDEO_NOT_SUPPORTED")}
                  </video>
                ) : (
                  <Box
                    component="img"
                    src={mediaUrl}
                    alt={t("CONTRIBUTION.MEDIA_ALT").replace("{name}", contribution.contributor_name)}
                    onError={() => setVideoError(true)}
                    sx={{
                      width: "100%",
                      maxHeight: 400,
                      objectFit: "contain",
                      display: "block",
                    }}
                  />
                )}
              </Box>
            ) : (
              <Box
                sx={{
                  p: 4,
                  borderRadius: `${KslRadii.sm}px`,
                  bgcolor: "action.hover",
                  textAlign: "center",
                }}
              >
                <Typography sx={{ fontSize: KslFontSizes.sm, color: "text.secondary" }}>
                  {videoError
                    ? t("CONTRIBUTION.MEDIA_FAILED")
                    : t("CONTRIBUTION.MEDIA_NONE")}
                </Typography>
              </Box>
            )}
          </CardContent>
        </Card>

        {/* Right Column: Details */}
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 2 }}>
              {t("CONTRIBUTION.DETAILS_TITLE")}
            </Typography>

            <Stack spacing={2}>
              {/* Contributor Info */}
              <DetailRow label={t("CONTRIBUTION.FIELD_CONTRIBUTOR")} value={contribution.contributor_name} />
              <DetailRow
                label={t("CONTRIBUTION.FIELD_USER_ID")}
                value={contribution.user_id ?? t("CONTRIBUTION.GUEST")}
              />
              {contribution.guest_id && (
                <DetailRow label={t("CONTRIBUTION.FIELD_GUEST_ID")} value={contribution.guest_id} />
              )}

              <Divider />

              {/* Word Reference */}
              <DetailRow label={t("CONTRIBUTION.FIELD_WORD_KH")} value={contribution.word_kh} />
              <DetailRow label={t("CONTRIBUTION.FIELD_WORD_EN")} value={contribution.word_en ?? "—"} />
              <DetailRow label={t("CONTRIBUTION.FIELD_WORD_ID")} value={String(contribution.word_id)} />

              <Divider />

              {/* Status & Review */}
              <DetailRow
                label={t("CONTRIBUTION.FIELD_STATUS")}
                value={statusLabel(contribution.status)}
              />
              {contribution.reviewed_by && (
                <DetailRow
                  label={t("CONTRIBUTION.FIELD_REVIEWED_BY")}
                  value={contribution.reviewer_name ?? t("CONTRIBUTION.UNKNOWN_ADMIN")}
                />
              )}
              {contribution.reviewed_at && (
                <DetailRow
                  label={t("CONTRIBUTION.FIELD_REVIEWED_AT")}
                  value={formatDateTime(contribution.reviewed_at, locale)}
                />
              )}
              {contribution.rejection_reason && (
                <DetailRow
                  label={t("CONTRIBUTION.FIELD_REJECTION_REASON")}
                  value={contribution.rejection_reason}
                />
              )}
              {contribution.status === "rejected" && contribution.purge_at && (
                <DetailRow
                  label={t("CONTRIBUTION.FIELD_DELETES_ON")}
                  value={`${formatDateTime(contribution.purge_at, locale)} · ${
                    (() => {
                      const days = daysUntilPurge(contribution.purge_at) ?? 0;
                      return days === 0
                        ? t("CONTRIBUTION.DELETES_TODAY")
                        : days === 1
                          ? t("CONTRIBUTION.DELETES_IN_ONE_DAY")
                          : t("CONTRIBUTION.DELETES_IN_DAYS").replace("{days}", String(days));
                    })()
                  }`}
                />
              )}

              <Divider />

              {/* Timestamps */}
              <DetailRow
                label={t("CONTRIBUTION.FIELD_CREATED_AT")}
                value={formatDateTime(contribution.created_at, locale)}
              />
            </Stack>
          </CardContent>
        </Card>
      </Box>

      {/* Restore Section-rejected contributions await auto-deletion */}
      {contribution.status === "rejected" && (
        <Card sx={{ mt: 3 }}>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
              {t("CONTRIBUTION.REVIEW_ACTIONS")}
            </Typography>
            <Typography sx={{ fontSize: KslFontSizes.sm, color: "text.secondary", mb: 2 }}>
              {t("CONTRIBUTION.TRASH_NOTICE")}
            </Typography>
            <Button
              variant="outlined"
              color="warning"
              startIcon={
                actionLoading ? (
                  <CircularProgress size={18} color="inherit" />
                ) : (
                  <RestoreRounded />
                )
              }
              disabled={actionLoading}
              onClick={handleRestore}
              sx={{ textTransform: "none", fontWeight: 600 }}
            >
              {t("CONTRIBUTION.RESTORE")}
            </Button>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        onConfirm={confirmAction === "approve" ? handleApprove : handleReject}
        confirmColor={confirmAction === "approve" ? "success" : "error"}
        title={t(
          confirmAction === "approve"
            ? "CONTRIBUTION.CONFIRM_APPROVE_TITLE"
            : "CONTRIBUTION.CONFIRM_REJECT_TITLE",
        )}
        message={t(
          confirmAction === "approve"
            ? "CONTRIBUTION.CONFIRM_APPROVE_MESSAGE"
            : "CONTRIBUTION.CONFIRM_REJECT_MESSAGE",
        ).replace("{name}", contribution.contributor_name)}
        confirmLabel={t(
          confirmAction === "approve" ? "CONTRIBUTION.APPROVE" : "CONTRIBUTION.REJECT",
        )}
      />

      {/* Action Section-pending can be approved/rejected; approved can still be rejected */}
      {(contribution.status === "pending" || contribution.status === "approved") && (
        <Card sx={{ mt: 3 }}>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 2 }}>
              {t("CONTRIBUTION.REVIEW_ACTIONS")}
            </Typography>

            {!showRejectForm ? (
              <Stack direction="row" spacing={2}>
                {contribution.status === "pending" && (
                  <Button
                    variant="contained"
                    color="success"
                    startIcon={
                      actionLoading ? (
                        <CircularProgress size={18} color="inherit" />
                      ) : (
                        <Check />
                      )
                    }
                    disabled={actionLoading}
                    onClick={() => setConfirmAction("approve")}
                    sx={{ textTransform: "none", fontWeight: 600 }}
                  >
                    {t("CONTRIBUTION.APPROVE")}
                  </Button>
                )}
                <Button
                  variant="contained"
                  color="error"
                  startIcon={<Close />}
                  disabled={actionLoading}
                  onClick={() => setShowRejectForm(true)}
                  sx={{ textTransform: "none", fontWeight: 600 }}
                >
                  {t("CONTRIBUTION.REJECT")}
                </Button>
              </Stack>
            ) : (
              <Stack spacing={2}>
                <TextField
                  label={t("CONTRIBUTION.FIELD_REJECTION_REASON")}
                  placeholder={t("CONTRIBUTION.REJECTION_PLACEHOLDER")}
                  multiline
                  minRows={3}
                  maxRows={6}
                  fullWidth
                  required
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  disabled={actionLoading}
                  error={Boolean(actionError && !rejectionReason.trim())}
                  helperText={
                    !rejectionReason.trim() && actionError
                      ? t("CONTRIBUTION.REJECTION_REQUIRED")
                      : undefined
                  }
                />
                <Stack direction="row" spacing={2}>
                  <Button
                    variant="contained"
                    color="error"
                    startIcon={
                      actionLoading ? (
                        <CircularProgress size={18} color="inherit" />
                      ) : (
                        <Close />
                      )
                    }
                    disabled={actionLoading || !rejectionReason.trim()}
                    onClick={() => setConfirmAction("reject")}
                    sx={{ textTransform: "none", fontWeight: 600 }}
                  >
                    {t("CONTRIBUTION.CONFIRM_REJECTION")}
                  </Button>
                  <Button
                    variant="outlined"
                    color="inherit"
                    disabled={actionLoading}
                    onClick={handleCancelReject}
                    sx={{ textTransform: "none", fontWeight: 600 }}
                  >
                    {t("CONTRIBUTION.CANCEL")}
                  </Button>
                </Stack>
              </Stack>
            )}
          </CardContent>
        </Card>
      )}
    </Box>
  );
}

// ── Sub-Components ───────────────────────────────────────────────────────────

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" spacing={2} sx={{ alignItems: "flex-start" }}>
      <Typography
        sx={{
          fontSize: KslFontSizes.xsPlus,
          fontWeight: 600,
          color: "text.secondary",
          minWidth: 120,
          flexShrink: 0,
        }}
      >
        {label}
      </Typography>
      <Typography
        sx={{
          fontSize: KslFontSizes.sm,
          color: "text.primary",
          wordBreak: "break-word",
        }}
      >
        {value}
      </Typography>
    </Stack>
  );
}
