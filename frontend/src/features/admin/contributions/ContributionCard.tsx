"use client";

import {
  Box,
  Button,
  Card,
  Divider,
  Stack,
  Typography,
} from "@mui/material";
import { alpha, type Theme } from "@mui/material/styles";
import AccessTimeRounded from "@mui/icons-material/AccessTimeRounded";
import ArrowForwardRounded from "@mui/icons-material/ArrowForwardRounded";
import CheckRounded from "@mui/icons-material/CheckRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import RestoreRounded from "@mui/icons-material/RestoreRounded";
import VideocamOffOutlined from "@mui/icons-material/VideocamOffOutlined";
import { useState, type ReactNode } from "react";

import type { ContributionDetail } from "../api/contributionsAdminApi";
import { statusTone, type StatusTone } from "../theme/tones";
import { daysUntilPurge } from "./contributionFilters";
import { resolveApiAssetUrl } from "@/features/finger-spelling/api/config";
import type { Locale } from "@/i18n/config";
import type { TranslationKey } from "@/i18n/translations";
import { useTranslation } from "@/i18n/useTranslation";
import { KslFontSizes, KslRadii } from "@/theme/theme";

// ── Types ────────────────────────────────────────────────────────────────────

export interface ContributionCardProps {
  contribution: ContributionDetail;
  onApprove: (id: string) => void;
  onReject: (id: string) => void;
  /** Move a rejected contribution back to pending (cancels its auto-delete). */
  onRestore?: (id: string) => void;
  onDetails?: (id: string) => void;
  /** True while an approve/reject/restore request for this card is in flight. */
  busy?: boolean;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_META: Record<
  ContributionDetail["status"],
  { labelKey: TranslationKey; tone: StatusTone }
> = {
  pending: { labelKey: "CONTRIBUTION.STATUS_PENDING", tone: "warning" },
  approved: { labelKey: "CONTRIBUTION.STATUS_APPROVED", tone: "success" },
  rejected: { labelKey: "CONTRIBUTION.STATUS_REJECTED", tone: "error" },
};

function formatDate(dateStr: string, locale: Locale): string {
  return new Date(dateStr).toLocaleDateString(locale === "kh" ? "km-KH" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
}

/** Small rounded pill used for the duration and status badges. */
function MetaPill({
  icon,
  dot,
  tone = "neutral",
  size = "sm",
  children,
}: {
  size?: "sm" | "md";
  icon?: ReactNode;
  dot?: boolean;
  tone?: StatusTone;
  children: ReactNode;
}) {
  return (
    <Box
      sx={(theme: Theme) => {
        const { bgcolor, color } = statusTone(theme, tone);
        return {
          display: "inline-flex",
          alignItems: "center",
          gap: 0.5,
          height: size === "md" ? 28 : 22,
          px: size === "md" ? 1.125 : 0.875,
          borderRadius: size === "md" ? "8px" : "6px",
          fontSize: size === "md" ? "0.75rem" : "0.6875rem",
          fontWeight: 600,
          lineHeight: 1,
          whiteSpace: "nowrap",
          bgcolor: tone === "neutral" ? "background.neutral" : bgcolor,
          color: tone === "neutral" ? "text.secondary" : color,
          border: `1px solid ${alpha(color, 0.24)}`,
        };
      }}
    >
      {icon}
      {dot && (
        <Box
          component="span"
          sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: "currentColor" }}
        />
      )}
      {children}
    </Box>
  );
}

// ── Component ────────────────────────────────────────────────────────────────

export default function ContributionCard({
  contribution,
  onApprove,
  onReject,
  onRestore,
  onDetails,
  busy = false,
}: ContributionCardProps) {
  const { t, locale } = useTranslation();
  const daysLeft =
    contribution.status === "rejected" ? daysUntilPurge(contribution.purge_at) : null;
  const daysLeftLabel =
    daysLeft === null
      ? null
      : daysLeft === 0
        ? t("CONTRIBUTION.DELETES_TODAY")
        : daysLeft === 1
          ? t("CONTRIBUTION.DELETES_IN_ONE_DAY")
          : t("CONTRIBUTION.DELETES_IN_DAYS").replace("{days}", String(daysLeft));
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState<number | null>(null);
  const videoUrl = contribution.video_url
    ? resolveApiAssetUrl(contribution.video_url) ?? contribution.video_url
    : null;
  const status = STATUS_META[contribution.status] ?? STATUS_META.pending;
  const canPlay = Boolean(videoUrl) && !playing;

  return (
    <Card
      sx={(theme) => ({
        height: "100%",
        display: "flex",
        flexDirection: "column",
        p: 1.25,
        borderRadius: `${KslRadii.xl}px`,
        border: `1px solid ${theme.palette.divider}`,
        boxShadow: `0 1px 2px ${alpha(theme.palette.grey[500], 0.08)}`,
        transition: theme.transitions.create(["box-shadow", "transform"], {
          duration: 160,
        }),
        "&:hover": {
          boxShadow: `0 10px 24px -8px ${alpha(theme.palette.grey[500], 0.28)}`,
        },
      })}
    >
      {/* ── Video ─────────────────────────────────────────────────────── */}
      <Box
        role={canPlay ? "button" : undefined}
        tabIndex={canPlay ? 0 : undefined}
        aria-label={
          canPlay
            ? t("CONTRIBUTION.PLAY_VIDEO_FROM").replace("{name}", contribution.contributor_name)
            : undefined
        }
        onClick={canPlay ? () => setPlaying(true) : undefined}
        onKeyDown={
          canPlay
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setPlaying(true);
                }
              }
            : undefined
        }
        sx={{
          position: "relative",
          aspectRatio: "16 / 9",
          borderRadius: `${KslRadii.md}px`,
          overflow: "hidden",
          bgcolor: "grey.900",
          cursor: canPlay ? "pointer" : "default",
          "&:hover .play-button, &:focus-visible .play-button": {
            transform: "translate(-50%, -50%) scale(1.08)",
            bgcolor: "rgba(0, 0, 0, 0.5)",
          },
          "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: 2 },
        }}
      >
        {videoUrl ? (
          <video
            key={playing ? "player" : "thumb"}
            autoPlay={playing}
            controls={playing}
            preload={playing ? "auto" : "metadata"}
            src={playing ? videoUrl : `${videoUrl}#t=0.5`}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d)) setDuration(d);
            }}
            style={{
              width: "100%",
              height: "100%",
              objectFit: playing ? "contain" : "cover",
              display: "block",
            }}
          />
        ) : (
          <Stack
            spacing={0.5}
            sx={{
              height: "100%",
              alignItems: "center",
              justifyContent: "center",
              color: "grey.500",
            }}
          >
            <VideocamOffOutlined />
            <Typography sx={{ fontSize: KslFontSizes.xs }}>{t("CONTRIBUTION.NO_VIDEO")}</Typography>
          </Stack>
        )}

        {canPlay && (
          <Box
            className="play-button"
            sx={{
              position: "absolute",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              width: 44,
              height: 44,
              borderRadius: "50%",
              border: "2px solid rgba(255, 255, 255, 0.9)",
              bgcolor: "rgba(0, 0, 0, 0.32)",
              backdropFilter: "blur(2px)",
              color: "common.white",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
              transition: "transform 160ms ease, background-color 160ms ease",
            }}
          >
            <PlayArrowRounded sx={{ fontSize: 26 }} />
          </Box>
        )}
      </Box>

      {/* ── Meta ──────────────────────────────────────────────────────── */}
      <Stack sx={{ px: 0.5, pt: 1.5, flex: 1 }}>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", mb: 1.25 }}>
          {duration !== null && (
            <MetaPill icon={<AccessTimeRounded sx={{ fontSize: KslFontSizes.xsPlus }} />}>
              <span aria-label={t("CONTRIBUTION.VIDEO_DURATION")}>{formatDuration(duration)}</span>
            </MetaPill>
          )}
          <MetaPill dot tone={status.tone}>
            {t(status.labelKey)}
          </MetaPill>
          {daysLeftLabel && (
            <MetaPill
              tone={daysLeft !== null && daysLeft <= 7 ? "error" : "neutral"}
              icon={<DeleteOutlineRounded sx={{ fontSize: KslFontSizes.xsPlus }} />}
            >
              {daysLeftLabel}
            </MetaPill>
          )}
        </Stack>

        <Typography
          title={contribution.contributor_name}
          sx={{
            fontSize: KslFontSizes.smPlus,
            fontWeight: 700,
            color: "text.primary",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {contribution.contributor_name}
        </Typography>
        <Typography sx={{ fontSize: KslFontSizes.xs, color: "text.disabled", mt: 0.25 }}>
          {t("CONTRIBUTION.SUBMITTED_ON").replace(
            "{date}",
            formatDate(contribution.created_at, locale),
          )}
        </Typography>
      </Stack>

      <Divider sx={{ mx: 0.5, my: 1.5 }} />

      {/* ── Footer ────────────────────────────────────────────────────── */}
      {contribution.status === "pending" ? (
        <Stack direction="row" spacing={1} sx={{ px: 0.5, pb: 0.5 }}>
          <Button
            variant="outlined"
            color="inherit"
            size="small"
            disabled={busy}
            startIcon={<CloseRounded sx={{ fontSize: KslFontSizes.md }} />}
            onClick={() => onReject(contribution.id)}
            sx={(theme) => ({
              flex: 1,
              height: 36,
              borderRadius: `${KslRadii.sm}px`,
              textTransform: "none",
              fontWeight: 600,
              borderColor: theme.palette.divider,
              color: "text.primary",
              "&:hover": {
                borderColor: theme.palette.error.main,
                color: "error.main",
                bgcolor: alpha(theme.palette.error.main, 0.04),
              },
            })}
          >
            {t("CONTRIBUTION.REJECT")}
          </Button>
          <Button
            variant="contained"
            color="blackButton"
            size="small"
            disableElevation
            disabled={busy}
            startIcon={<CheckRounded sx={{ fontSize: KslFontSizes.md }} />}
            onClick={() => onApprove(contribution.id)}
            sx={{
              flex: 1,
              height: 36,
              borderRadius: `${KslRadii.sm}px`,
              textTransform: "none",
              fontWeight: 600,
            }}
          >
            {t("CONTRIBUTION.APPROVE")}
          </Button>
        </Stack>
      ) : (
        <Stack
          direction="row"
          sx={{ px: 0.5, pb: 0.5, alignItems: "center", justifyContent: "space-between" }}
        >
          {contribution.status === "approved" ? (
            // Approved is not final: the admin can still change it to rejected.
            <Button
              variant="outlined"
              color="inherit"
              size="small"
              disabled={busy}
              startIcon={<CloseRounded sx={{ fontSize: KslFontSizes.md }} />}
              onClick={() => onReject(contribution.id)}
              sx={(theme) => ({
                height: 30,
                borderRadius: `${KslRadii.sm}px`,
                textTransform: "none",
                fontWeight: 600,
                fontSize: KslFontSizes.xs,
                borderColor: theme.palette.divider,
                color: "text.primary",
                "&:hover": {
                  borderColor: theme.palette.error.main,
                  color: "error.main",
                  bgcolor: alpha(theme.palette.error.main, 0.04),
                },
              })}
            >
              {t("CONTRIBUTION.REJECT")}
            </Button>
          ) : onRestore ? (
            <Button
              variant="outlined"
              color="inherit"
              size="small"
              disabled={busy}
              title={t("CONTRIBUTION.TRASH_NOTICE")}
              startIcon={<RestoreRounded sx={{ fontSize: KslFontSizes.md }} />}
              onClick={() => onRestore(contribution.id)}
              sx={(theme) => ({
                height: 30,
                borderRadius: `${KslRadii.sm}px`,
                textTransform: "none",
                fontWeight: 600,
                fontSize: KslFontSizes.xs,
                borderColor: theme.palette.divider,
                color: "text.primary",
                "&:hover": {
                  borderColor: theme.palette.warning.main,
                  color: "warning.dark",
                  bgcolor: alpha(theme.palette.warning.main, 0.06),
                },
              })}
            >
              {t("CONTRIBUTION.RESTORE")}
            </Button>
          ) : (
            <span />
          )}
          {onDetails && (
            <Button
              size="small"
              color="inherit"
              endIcon={<ArrowForwardRounded sx={{ fontSize: KslFontSizes.smPlus }} />}
              onClick={() => onDetails(contribution.id)}
              sx={{
                textTransform: "none",
                fontWeight: 600,
                fontSize: KslFontSizes.xs,
                color: "text.secondary",
                "&:hover": { color: "text.primary", bgcolor: "action.hover" },
              }}
            >
              {t("CONTRIBUTION.DETAILS")}
            </Button>
          )}
        </Stack>
      )}
    </Card>
  );
}
