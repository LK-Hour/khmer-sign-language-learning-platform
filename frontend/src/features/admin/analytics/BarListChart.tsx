"use client";

import InboxOutlinedIcon from "@mui/icons-material/InboxOutlined";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { alpha, useTheme } from "@mui/material/styles";
import { motion, useReducedMotion } from "framer-motion";

import { useTranslation } from "@/i18n/useTranslation";
import { KslFontSizes, KslRadii } from "@/theme/theme";

export interface BarListItem {
  label: string;
  value: number; // percentage 0-100
}

interface BarListChartProps {
  items: BarListItem[];
  /**
   * "labeled" (default): name above a thick bar, percentage in a chip. For named categories.
   * "ranked": glyph tile, bar and percentage on one line, first row emphasised. For sign rankings.
   */
  variant?: "labeled" | "ranked";
  /** If true, bars use the warm palette (e.g. "most difficult" lists). */
  danger?: boolean;
  /** Empty-state heading; defaults to a generic "No data yet". */
  emptyTitle?: string;
  emptyDescription?: string;
}

// Bar fills. `strong` is the emphasised gradient, `soft` the flat fill for the other rows.
const PALETTES = {
  success: {
    strong: ["#34D399", "#047857"],
    soft: "#34D399",
    base: "#10B981",
    ink: "#065F46",
  },
  warning: {
    strong: ["#F59E0B", "#F43F5E"],
    soft: "#FBBF24",
    base: "#F59E0B",
    ink: "#7A3E00",
  },
} as const;

const EASE = [0.22, 1, 0.36, 1] as const;

/** Soft highlight behind the row under the pointer. */
const ROW_HOVER_SX = {
  mx: -1,
  px: 1,
  py: 0.5,
  borderRadius: `${KslRadii.sm}px`,
  transition: "background-color 0.2s ease",
  "&:hover": { bgcolor: "action.hover" },
} as const;

function clampPercent(value: number): number {
  return Math.min(Math.max(value, 0), 100);
}

function Bar({
  label,
  percent,
  fill,
  track,
  height,
  delay,
}: {
  label: string;
  percent: number;
  fill: string;
  track: string;
  height: number;
  delay: number;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <Box
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      sx={{
        flex: 1,
        height,
        borderRadius: height,
        overflow: "hidden",
        bgcolor: track,
      }}
    >
      <Box
        component={motion.div}
        initial={{ width: reduceMotion ? `${percent}%` : 0 }}
        animate={{ width: `${percent}%` }}
        transition={{ duration: 0.8, ease: EASE, delay }}
        // A sliver stays visible for tiny non-zero values so 1% doesn't look like 0%.
        sx={{
          height: "100%",
          minWidth: percent > 0 ? height : 0,
          borderRadius: height,
          background: fill,
        }}
      />
    </Box>
  );
}

/** Dashed placeholder shown when a list has nothing to show yet. */
function EmptyState({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <Stack
      spacing={0.75}
      sx={{
        minHeight: 196,
        px: 3,
        py: 3,
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        borderRadius: "12px",
        border: "1px dashed",
        borderColor: "divider",
        bgcolor: "background.neutral",
      }}
    >
      <Box
        sx={{
          width: 44,
          height: 44,
          mb: 1,
          display: "grid",
          placeItems: "center",
          borderRadius: "12px",
          border: "1px solid",
          borderColor: "divider",
          bgcolor: "background.paper",
          color: "text.disabled",
        }}
      >
        <InboxOutlinedIcon sx={{ fontSize: 22 }} />
      </Box>
      <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
        {title}
      </Typography>
      {description && (
        <Typography
          variant="caption"
          sx={{ color: "text.secondary", maxWidth: 300 }}
        >
          {description}
        </Typography>
      )}
    </Stack>
  );
}

/** Bar list: each row shows a label, its percentage, and a bar that fills in on mount. */
export default function BarListChart({
  items,
  variant = "labeled",
  danger = false,
  emptyTitle,
  emptyDescription,
}: BarListChartProps) {
  const theme = useTheme();
  const { t } = useTranslation();
  const dark = theme.palette.mode === "dark";
  const palette = danger ? PALETTES.warning : PALETTES.success;
  const track = alpha(theme.palette.grey[500], dark ? 0.2 : 0.12);
  const gradient = `linear-gradient(90deg, ${palette.strong[0]}, ${palette.strong[1]})`;
  // Readable accent text on a tinted surface in either mode.
  const accentText = dark ? palette.soft : palette.ink;

  if (items.length === 0) {
    return (
      <EmptyState
        title={emptyTitle ?? t("ANALYTICS.NO_DATA")}
        description={emptyDescription}
      />
    );
  }

  if (variant === "ranked") {
    return (
      <Stack spacing={1.5}>
        {items.map((item, index) => {
          const percent = clampPercent(item.value);
          const top = index === 0 && percent > 0;
          return (
            <Tooltip
              key={item.label}
              followCursor
              title={`${item.label}: ${item.value}%`}
            >
              <Stack
                direction="row"
                spacing={1.5}
                sx={{ alignItems: "center", ...ROW_HOVER_SX }}
              >
                <Box
                  title={item.label}
                  sx={{
                    flexShrink: 0,
                    minWidth: 34,
                    maxWidth: 112,
                    height: 34,
                    px: 1,
                    display: "grid",
                    placeItems: "center",
                    borderRadius: `${KslRadii.sm}px`,
                    border: "1px solid",
                    borderColor: top ? alpha(palette.base, 0.4) : "transparent",
                    bgcolor: top
                      ? alpha(palette.base, dark ? 0.22 : 0.14)
                      : track,
                    color: top ? accentText : "text.primary",
                  }}
                >
                  <Typography
                    noWrap
                    sx={{
                      maxWidth: "100%",
                      fontSize: KslFontSizes.smPlus,
                      fontWeight: 600,
                      lineHeight: 1,
                    }}
                  >
                    {item.label}
                  </Typography>
                </Box>
                <Bar
                  label={item.label}
                  percent={percent}
                  fill={top ? gradient : palette.soft}
                  track={track}
                  height={12}
                  delay={0.1 + index * 0.06}
                />
                <Typography
                  sx={{
                    flexShrink: 0,
                    width: 44,
                    textAlign: "right",
                    fontSize: KslFontSizes.xsPlus,
                    fontWeight: top ? 800 : 600,
                    fontVariantNumeric: "tabular-nums",
                    color: top
                      ? danger
                        ? accentText
                        : "text.primary"
                      : "text.secondary",
                  }}
                >
                  {item.value}%
                </Typography>
              </Stack>
            </Tooltip>
          );
        })}
      </Stack>
    );
  }

  return (
    <Stack spacing={2.5}>
      {items.map((item, index) => {
        const percent = clampPercent(item.value);
        const active = percent > 0;
        return (
          <Tooltip
            key={item.label}
            followCursor
            title={`${item.label}: ${item.value}%`}
          >
            <Box sx={ROW_HOVER_SX}>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 2,
                  mb: 1,
                }}
              >
                <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                  {item.label}
                </Typography>
                <Typography
                  sx={{
                    flexShrink: 0,
                    px: 1,
                    py: 0.25,
                    borderRadius: `${KslRadii.xs}px`,
                    fontSize: KslFontSizes.xsPlus,
                    fontWeight: 700,
                    fontVariantNumeric: "tabular-nums",
                    bgcolor: active
                      ? alpha(palette.base, dark ? 0.2 : 0.12)
                      : track,
                    color: active ? accentText : "text.disabled",
                  }}
                >
                  {item.value}%
                </Typography>
              </Box>
              <Box sx={{ display: "flex" }}>
                <Bar
                  label={item.label}
                  percent={percent}
                  fill={gradient}
                  track={track}
                  height={12}
                  delay={0.1 + index * 0.06}
                />
              </Box>
            </Box>
          </Tooltip>
        );
      })}
    </Stack>
  );
}
