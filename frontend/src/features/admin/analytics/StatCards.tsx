"use client";

import GroupOutlinedIcon from "@mui/icons-material/GroupOutlined";
import PersonOutlineIcon from "@mui/icons-material/PersonOutlineOutlined";
import SchoolOutlinedIcon from "@mui/icons-material/SchoolOutlined";
import HelpOutlineIcon from "@mui/icons-material/HelpOutlineOutlined";
import StarBorderIcon from "@mui/icons-material/StarBorder";
import SmartToyOutlinedIcon from "@mui/icons-material/SmartToyOutlined";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";
import TrendingDownIcon from "@mui/icons-material/TrendingDown";
import { Box, Chip, Skeleton, Typography } from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import type { SvgIconComponent } from "@mui/icons-material";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";

import { useTranslation } from "@/i18n/useTranslation";
import type { TranslationKey } from "@/i18n/translations";

import { statusTone } from "../theme/tones";
import { KslRadii, KslFontSizes } from "@/theme/theme";

// ── Card definitions ─────────────────────────────────────────────────────────

/** Tint for one card: `main` drives fills, the rest keep text readable per mode. */
interface CardTone {
  main: string;
  /** Title/subtitle text in light mode. */
  dark: string;
  /** Title/subtitle text in dark mode. */
  light: string;
  /** Value text in light mode. */
  ink: string;
}

export type KpiKey =
  | "total_users"
  | "active_users_today"
  | "completed_lessons"
  | "quiz_attempts"
  | "avg_quiz_score"
  | "ai_recognition_accuracy";

interface KpiCardConfig {
  key: KpiKey;
  titleKey: TranslationKey;
  Icon: SvgIconComponent;
  tone: CardTone;
}

/**
 * The six KPI cards, in display order. Title, icon and tint are static, so the
 * cards render immediately and only the figures wait on the API.
 */
export const KPI_CARDS: KpiCardConfig[] = [
  {
    key: "total_users",
    titleKey: "ANALYTICS.TOTAL_USERS",
    Icon: GroupOutlinedIcon,
    tone: { main: "#2F6FED", dark: "#3B5BA9", light: "#9DBBFF", ink: "#14234B" },
  },
  {
    key: "active_users_today",
    titleKey: "ANALYTICS.ACTIVE_USERS_WEEK",
    Icon: PersonOutlineIcon,
    tone: { main: "#9B4DF0", dark: "#7A45B8", light: "#D0A8FF", ink: "#2E0F52" },
  },
  {
    key: "completed_lessons",
    titleKey: "ANALYTICS.COMPLETED_LESSONS",
    Icon: SchoolOutlinedIcon,
    tone: { main: "#D48806", dark: "#8A5A1A", light: "#F5C76B", ink: "#3A1F05" },
  },
  {
    key: "quiz_attempts",
    titleKey: "ANALYTICS.QUIZ_ATTEMPTS",
    Icon: HelpOutlineIcon,
    tone: { main: "#F26B1D", dark: "#9A5630", light: "#FFB48A", ink: "#3A1608" },
  },
  {
    key: "avg_quiz_score",
    titleKey: "ANALYTICS.AVG_QUIZ_SCORE",
    Icon: StarBorderIcon,
    tone: { main: "#5B5BF0", dark: "#55529E", light: "#B3B3FF", ink: "#1B1A4D" },
  },
  {
    key: "ai_recognition_accuracy",
    titleKey: "ANALYTICS.AI_RECOGNITION_ACCURACY",
    Icon: SmartToyOutlinedIcon,
    tone: { main: "#EF3E5C", dark: "#A8405A", light: "#FF9DB0", ink: "#4A0E20" },
  },
];

export interface KpiData {
  key: KpiKey;
  value: number;
  format: "number" | "percent";
  change: number | null; // positive = green, negative = red, null = no baseline
  changeUnit?: "percent" | "points";
  /** Shown as a chip when `change` is null (e.g. "New"). */
  newLabel?: string;
  subtitle?: string;
}

interface StatCardsProps {
  kpis: KpiData[] | null;
  loading?: boolean;
}

// ── Pieces ───────────────────────────────────────────────────────────────────

const EASE = [0.22, 1, 0.36, 1] as const;

function formatValue(value: number, format: KpiData["format"]): string {
  const rounded = Math.round(value);
  return format === "percent" ? `${rounded}%` : rounded.toLocaleString();
}

const COUNT_UP_MS = 900;

/** Counts from the previously shown figure to the new one (from 0 on first load). */
function CountUp({ value, format }: Pick<KpiData, "value" | "format">) {
  const reduceMotion = useReducedMotion();
  const [shown, setShown] = useState(0);
  // Where the next run starts from; tracks the last painted figure.
  const fromRef = useRef(0);

  useEffect(() => {
    if (reduceMotion) return;
    const from = fromRef.current;
    const startedAt = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const progress = Math.min((now - startedAt) / COUNT_UP_MS, 1);
      const eased = 1 - Math.pow(1 - progress, 4); // ease-out
      const next = progress === 1 ? value : from + (value - from) * eased;
      fromRef.current = next;
      setShown(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [value, reduceMotion]);

  return <span aria-label={formatValue(value, format)}>{formatValue(reduceMotion ? value : shown, format)}</span>;
}

function KpiCard({
  config,
  kpi,
  index,
}: {
  config: KpiCardConfig;
  kpi: KpiData | null;
  index: number;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const dark = theme.palette.mode === "dark";
  const { tone, Icon } = config;

  const accent = dark ? tone.light : tone.dark;
  const valueColor = dark ? theme.palette.text.primary : tone.ink;
  const shimmer = alpha(tone.main, dark ? 0.2 : 0.14);
  const unit = kpi?.changeUnit === "points" ? " pts" : "%";

  return (
    <Box
      component={motion.div}
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EASE, delay: index * 0.05 }}
      aria-busy={!kpi}
      sx={{
        position: "relative",
        minHeight: 164,
        p: 2.5,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: 1.5,
        borderRadius: "18px",
        border: `1px solid ${alpha(tone.main, dark ? 0.36 : 0.26)}`,
        backgroundColor: "background.paper",
        // Tint is strongest in the top-left corner and fades toward the bottom-right.
        backgroundImage: `linear-gradient(to bottom right, ${alpha(tone.main, dark ? 0.34 : 0.26)} 0%, ${alpha(
          tone.main,
          dark ? 0.16 : 0.11,
        )} 55%, ${alpha(tone.main, dark ? 0.06 : 0.03)} 100%)`,
        transition: "box-shadow 0.25s ease, transform 0.25s ease",
        "&:hover": {
          boxShadow: `0 12px 28px -12px ${alpha(tone.main, 0.45)}`,
        },
      }}
    >
      {/* Title + icon: static, visible while loading */}
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 1.5 }}>
        <Typography
          component="h3"
          sx={{
            color: accent,
            fontSize: KslFontSizes.xsPlus,
            fontWeight: 600,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            lineHeight: 1.4,
            pt: 0.5,
          }}
        >
          {t(config.titleKey)}
        </Typography>
        <Box
          sx={{
            flexShrink: 0,
            width: 38,
            height: 38,
            borderRadius: `${KslRadii.button}px`,
            display: "grid",
            placeItems: "center",
            bgcolor: alpha(tone.main, dark ? 0.22 : 0.14),
            color: dark ? tone.light : tone.main,
          }}
        >
          <Icon sx={{ fontSize: KslFontSizes.lgPlus }} />
        </Box>
      </Box>

      {/* Figures: placeholder and content share one fixed-height slot, so nothing shifts */}
      <Box sx={{ position: "relative", height: 70 }}>
        <AnimatePresence initial={false}>
          {kpi ? (
            <Box
              key="content"
              component={motion.div}
              initial={reduceMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.4, ease: EASE }}
              sx={{
                position: "absolute",
                inset: 0,
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "space-between",
                gap: 1.5,
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, height: 46 }}>
                  <Typography
                    sx={{
                      color: valueColor,
                      fontSize: KslFontSizes["3xl"],
                      fontWeight: 800,
                      lineHeight: 1,
                      letterSpacing: "-0.02em",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <CountUp value={kpi.value} format={kpi.format} />
                  </Typography>

                  {kpi.change === null && kpi.newLabel && (
                    <Chip
                      size="small"
                      label={kpi.newLabel}
                      sx={{
                        height: 24,
                        px: 0.25,
                        fontWeight: 700,
                        fontSize: KslFontSizes.xsPlus,
                        borderRadius: `${KslRadii.button}px`,
                        bgcolor: alpha(tone.main, dark ? 0.24 : 0.16),
                        color: dark ? tone.light : tone.ink,
                      }}
                    />
                  )}

                  {kpi.change !== null && (
                    <Chip
                      size="small"
                      icon={kpi.change >= 0 ? <TrendingUpIcon /> : <TrendingDownIcon />}
                      label={`${kpi.change >= 0 ? "+" : ""}${kpi.change}${unit}`}
                      sx={{
                        ...statusTone(theme, kpi.change >= 0 ? "success" : "error"),
                        height: 24,
                        px: 0.25,
                        fontWeight: 700,
                        fontSize: KslFontSizes.xsPlus,
                        borderRadius: `${KslRadii.button}px`,
                        "& .MuiChip-icon": { color: "inherit", fontSize: KslFontSizes.mdPlus },
                      }}
                    />
                  )}
                </Box>

                <Typography
                  noWrap
                  sx={{ color: accent, fontSize: KslFontSizes.sm, lineHeight: "24px", minHeight: 24 }}
                >
                  {kpi.subtitle}
                </Typography>
              </Box>
            </Box>
          ) : (
            <Box
              key="placeholder"
              component={motion.div}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              sx={{
                position: "absolute",
                inset: 0,
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "space-between",
                gap: 1.5,
                "& .MuiSkeleton-root": { bgcolor: shimmer },
              }}
            >
              <Box>
                <Box sx={{ display: "flex", alignItems: "center", height: 46 }}>
                  <Skeleton variant="rounded" animation="wave" width={84} height={34} sx={{ borderRadius: `${KslRadii.md}px` }} />
                </Box>
                <Box sx={{ display: "flex", alignItems: "center", height: 24 }}>
                  <Skeleton variant="rounded" animation="wave" width={132} height={14} sx={{ borderRadius: "7px" }} />
                </Box>
              </Box>
            </Box>
          )}
        </AnimatePresence>
      </Box>
    </Box>
  );
}

// ── Grid ─────────────────────────────────────────────────────────────────────

/** KPI summary: six tinted cards in a fixed 3 × 2 grid (single column on phones). */
export default function StatCards({ kpis, loading }: StatCardsProps) {
  const ready = !loading && kpis !== null;

  return (
    <Box
      sx={{
        display: "grid",
        gap: 2.5,
        gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(3, minmax(0, 1fr))" },
      }}
    >
      {KPI_CARDS.map((config, index) => (
        <KpiCard
          key={config.key}
          config={config}
          index={index}
          kpi={ready ? (kpis.find((k) => k.key === config.key) ?? null) : null}
        />
      ))}
    </Box>
  );
}
