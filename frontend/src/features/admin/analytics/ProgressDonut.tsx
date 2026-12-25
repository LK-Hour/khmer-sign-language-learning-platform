"use client";

import { Box, Divider, Stack, Tooltip, Typography } from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import { KslRadii } from "@/theme/theme";

export interface ProgressDonutProps {
  completed: number;
  remaining: number;
  /** Caption above the centre figure. */
  label: string;
  completedLabel: string;
  remainingLabel: string;
  height?: number;
}

const SIZE = 240;
const STROKE = 20;
const RADIUS = (SIZE - STROKE) / 2;

function formatPercent(value: number): string {
  return `${value.toFixed(1)}%`;
}

/** Completion ring with the share in the centre and a two-row legend underneath. */
export default function ProgressDonut({
  completed,
  remaining,
  label,
  completedLabel,
  remainingLabel,
  height = 340,
}: ProgressDonutProps) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  // Segment under the pointer (ring or legend row): it is emphasised and shown in the centre.
  const [hovered, setHovered] = useState<"completed" | "remaining" | null>(
    null,
  );

  const total = completed + remaining;
  const completedShare = total > 0 ? (completed / total) * 100 : 0;
  const remainingShare = total > 0 ? 100 - completedShare : 0;

  const fill = theme.palette.primary.main;
  const track = alpha(
    theme.palette.grey[500],
    theme.palette.mode === "dark" ? 0.24 : 0.16,
  );

  const rows = [
    {
      id: "completed" as const,
      name: completedLabel,
      value: completedShare,
      color: fill,
      emphasised: true,
    },
    {
      id: "remaining" as const,
      name: remainingLabel,
      value: remainingShare,
      color: track,
      emphasised: false,
    },
  ];

  return (
    <Stack sx={{ height: "100%", minHeight: height }} spacing={2}>
      {/* Ring takes the free space and centres itself in it, whatever the card height. */}
      <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}>
        <Box
          sx={{
            position: "relative",
            width: SIZE,
            maxWidth: "100%",
            aspectRatio: "1 / 1",
          }}
        >
          <svg
            width="100%"
            height="100%"
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            role="img"
            aria-label={`${completedLabel} ${formatPercent(completedShare)}, ${remainingLabel} ${formatPercent(remainingShare)}`}
          >
            <Tooltip
              followCursor
              title={`${remainingLabel}: ${formatPercent(remainingShare)}`}
            >
              <circle
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                fill="none"
                stroke={track}
                strokeWidth={STROKE}
                pointerEvents="stroke"
                onMouseEnter={() => setHovered("remaining")}
                onMouseLeave={() => setHovered(null)}
                style={{
                  transition: "opacity 0.2s ease",
                  opacity: hovered === "completed" ? 0.5 : 1,
                }}
              />
            </Tooltip>
            {/* Skipped at 0 so the round cap doesn't leave a stray dot. */}
            {completedShare > 0 && (
              <Tooltip
                followCursor
                title={`${completedLabel}: ${formatPercent(completedShare)}`}
              >
                <motion.circle
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke={fill}
                  strokeWidth={STROKE}
                  strokeLinecap="round"
                  pointerEvents="stroke"
                  onMouseEnter={() => setHovered("completed")}
                  onMouseLeave={() => setHovered(null)}
                  style={{
                    transition: "opacity 0.2s ease",
                    opacity: hovered === "remaining" ? 0.45 : 1,
                  }}
                  transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
                  initial={{
                    pathLength: reduceMotion ? completedShare / 100 : 0,
                  }}
                  animate={{ pathLength: completedShare / 100 }}
                  transition={{
                    duration: 1,
                    ease: [0.22, 1, 0.36, 1],
                    delay: 0.15,
                  }}
                />
              </Tooltip>
            )}
          </svg>
          <Stack
            sx={{
              position: "absolute",
              inset: 0,
              alignItems: "center",
              justifyContent: "center",
              // Purely a readout: let the pointer reach the ring underneath.
              pointerEvents: "none",
            }}
            spacing={0.5}
          >
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              {hovered === "remaining"
                ? remainingLabel
                : hovered === "completed"
                  ? completedLabel
                  : label}
            </Typography>
            <Typography
              sx={{
                fontSize: "2.125rem",
                fontWeight: 700,
                lineHeight: 1.1,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {formatPercent(
                hovered === "remaining" ? remainingShare : completedShare,
              )}
            </Typography>
          </Stack>
        </Box>
      </Box>

      <Box>
        <Divider sx={{ mb: 1.5 }} />
        <Stack spacing={1}>
          {rows.map((row) => (
            <Stack
              key={row.name}
              direction="row"
              onMouseEnter={() => setHovered(row.id)}
              onMouseLeave={() => setHovered(null)}
              sx={{
                alignItems: "center",
                justifyContent: "space-between",
                mx: -1,
                px: 1,
                py: 0.25,
                borderRadius: `${KslRadii.sm}px`,
                transition: "background-color 0.2s ease",
                bgcolor: hovered === row.id ? "action.hover" : "transparent",
              }}
            >
              <Stack
                direction="row"
                spacing={1.25}
                sx={{ alignItems: "center", minWidth: 0 }}
              >
                <Box
                  sx={{
                    width: 12,
                    height: 12,
                    borderRadius: "50%",
                    bgcolor: row.color,
                    flexShrink: 0,
                  }}
                />
                <Typography
                  variant="body2"
                  noWrap
                  sx={{
                    color: row.emphasised ? "text.primary" : "text.secondary",
                  }}
                >
                  {row.name}
                </Typography>
              </Stack>
              <Typography
                variant="body2"
                sx={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}
              >
                {formatPercent(row.value)}
              </Typography>
            </Stack>
          ))}
        </Stack>
      </Box>
    </Stack>
  );
}
