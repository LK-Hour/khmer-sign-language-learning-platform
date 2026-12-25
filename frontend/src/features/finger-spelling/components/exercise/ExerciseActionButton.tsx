"use client";

import type { ReactNode } from "react";
import { Box, CircularProgress, type SxProps, type Theme } from "@mui/material";
import { Icon } from "@iconify/react";
import { KslColors, KslRadii } from "@/theme/theme";
import { fontFamilies } from "@/theme/fonts";

export type ExerciseActionButtonVariant = "primary" | "outline";
export type ExerciseActionButtonSize = "md" | "sm";

type Props = {
  variant?: ExerciseActionButtonVariant;
  size?: ExerciseActionButtonSize;
  startIcon?: string;
  endIcon?: string;
  /** Square icon-only button; `ariaLabel` is required in that case. */
  icon?: string;
  ariaLabel?: string;
  children?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  type?: "button" | "submit";
  sx?: SxProps<Theme>;
};

const HEIGHT: Record<ExerciseActionButtonSize, number> = { md: 48, sm: 38 };
const ICON: Record<ExerciseActionButtonSize, number> = { md: 20, sm: 18 };

/**
 * The one button used across the exercise flow. Every variant has the same
 * 1.5px border, radius, focus ring and icon sizing on every breakpoint, so
 * Previous / Next / Reset / Submit read as one family on desktop, tablet
 * and mobile.
 */
export default function ExerciseActionButton({
  variant = "outline",
  size = "md",
  startIcon,
  endIcon,
  icon,
  ariaLabel,
  children,
  onClick,
  disabled = false,
  loading = false,
  fullWidth = false,
  type = "button",
  sx,
}: Props) {
  const isPrimary = variant === "primary";
  const iconOnly = Boolean(icon) && !children;
  const height = HEIGHT[size];
  const iconSize = ICON[size];
  const inactive = disabled || loading;

  return (
    <Box
      component="button"
      type={type}
      aria-label={ariaLabel}
      aria-busy={loading || undefined}
      disabled={inactive}
      onClick={inactive ? undefined : onClick}
      sx={[
        {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 1,
          flexShrink: 0,
          height,
          minWidth: iconOnly ? height : undefined,
          width: iconOnly ? height : fullWidth ? "100%" : undefined,
          px: iconOnly ? 0 : size === "md" ? 2.5 : 1.75,
          borderRadius: `${size === "md" ? KslRadii.button - 4 : 10}px`,
          border: "1.5px solid",
          borderColor: isPrimary ? KslColors.primary : KslColors.border,
          bgcolor: isPrimary ? KslColors.primary : KslColors.surface,
          color: isPrimary ? KslColors.surface : KslColors.textPrimary,
          fontFamily: fontFamilies.sans,
          fontWeight: 700,
          fontSize: size === "md" ? 15 : 14,
          lineHeight: 1,
          whiteSpace: "nowrap",
          cursor: "pointer",
          userSelect: "none",
          outline: "none",
          WebkitTapHighlightColor: "transparent",
          boxShadow: isPrimary ? "0 6px 16px rgba(31, 159, 111, 0.24)" : "none",
          transition:
            "background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, transform 0.08s ease",
          "@media (hover: hover) and (pointer: fine)": {
            "&:hover:not(:disabled)": isPrimary
              ? { bgcolor: KslColors.primaryDark, borderColor: KslColors.primaryDark }
              : {
                  borderColor: KslColors.primary,
                  bgcolor: KslColors.primaryLighter,
                  color: KslColors.primaryDark,
                },
          },
          "&:active:not(:disabled)": { transform: "scale(0.98)" },
          "&:focus-visible": {
            outline: `2px solid ${KslColors.secondary}`,
            outlineOffset: 2,
          },
          "&:disabled": {
            cursor: "not-allowed",
            boxShadow: "none",
            bgcolor: isPrimary ? KslColors.border : KslColors.surface,
            borderColor: KslColors.border,
            color: isPrimary ? KslColors.textSecondary : KslColors.disabled,
          },
          "&[aria-busy='true']": { cursor: "progress" },
          "@media (prefers-reduced-motion: reduce)": { transition: "none" },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {loading ? (
        <CircularProgress size={iconSize} sx={{ color: "currentColor" }} />
      ) : (
        <>
          {icon && <Icon icon={icon} width={iconSize + 2} aria-hidden />}
          {startIcon && <Icon icon={startIcon} width={iconSize} aria-hidden />}
          {children}
          {endIcon && <Icon icon={endIcon} width={iconSize} aria-hidden />}
        </>
      )}
    </Box>
  );
}
