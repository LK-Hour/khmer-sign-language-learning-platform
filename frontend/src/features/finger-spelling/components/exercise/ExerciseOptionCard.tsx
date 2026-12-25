"use client";

import type { ReactNode } from "react";
import { Box, type SxProps, type Theme } from "@mui/material";
import { KslColors, KslRadii } from "@/theme/theme";

const OPTION_HOVER_SHADOW = "0 6px 16px rgba(20, 40, 76, 0.08)";

export type ExerciseOptionVisualState =
  | "neutral"
  | "selected"
  | "correct"
  | "incorrect"
  | "active"
  | "paired";

export const exerciseOptionStyleMap: Record<
  ExerciseOptionVisualState,
  { bg: string; border: string; color: string }
> = {
  neutral: {
    bg: KslColors.surface,
    border: KslColors.border,
    color: KslColors.textPrimary,
  },
  selected: {
    bg: KslColors.primaryLighter,
    border: KslColors.primary,
    color: KslColors.primaryDark,
  },
  active: {
    bg: KslColors.secondaryLight,
    border: KslColors.secondary,
    color: KslColors.secondary,
  },
  paired: {
    bg: KslColors.primaryLight,
    border: KslColors.primary,
    color: KslColors.primary,
  },
  correct: {
    bg: KslColors.primaryLight,
    border: KslColors.primary,
    color: KslColors.primary,
  },
  incorrect: {
    bg: KslColors.errorLighter,
    border: KslColors.error,
    color: KslColors.error,
  },
};

type Props = {
  state?: ExerciseOptionVisualState;
  interactive?: boolean;
  onClick?: () => void;
  children: ReactNode;
  sx?: SxProps<Theme>;
  ariaLabel?: string;
};

/**
 * Shared selectable option chrome for MC / TF / matching chips.
 * CSS hover/press only (no framer-motion) for snappy taps.
 */
export default function ExerciseOptionCard({
  state = "neutral",
  interactive = true,
  onClick,
  children,
  sx,
  ariaLabel,
}: Props) {
  const style = exerciseOptionStyleMap[state];
  const canInteract = interactive && Boolean(onClick);

  return (
    <Box
      component="button"
      type="button"
      aria-label={ariaLabel}
      onClick={canInteract ? onClick : undefined}
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: "100%",
        minHeight: 56,
        py: 1.5,
        px: 2,
        borderRadius: `${KslRadii.card - 2}px`,
        border: `2px solid ${style.border}`,
        bgcolor: style.bg,
        color: style.color,
        cursor: canInteract ? "pointer" : "default",
        textAlign: "center",
        transition:
          "border-color 0.12s ease, background-color 0.12s ease, box-shadow 0.12s ease, transform 0.08s ease",
        outline: "none",
        WebkitTapHighlightColor: "transparent",
        "@media (prefers-reduced-motion: reduce)": {
          transition: "none",
        },
        ...(canInteract && {
          "@media (hover: hover) and (pointer: fine)": {
            "&:hover": {
              transform: "translateY(-1px)",
              boxShadow: OPTION_HOVER_SHADOW,
              borderColor:
                state === "neutral" ? KslColors.primary : style.border,
              bgcolor:
                state === "neutral" ? KslColors.primaryLighter : style.bg,
            },
          },
          "&:active": {
            transform: "scale(0.97)",
          },
        }),
        "&:disabled": { cursor: "default" },
        "&:focus-visible": {
          outline: `2px solid ${KslColors.secondary}`,
          outlineOffset: 2,
        },
        ...sx,
      }}
    >
      {children}
    </Box>
  );
}
