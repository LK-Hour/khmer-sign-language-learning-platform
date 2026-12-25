"use client";

import { Chip } from "@mui/material";
import type { SxProps, Theme } from "@mui/material/styles";

import type { TranslationKey } from "@/i18n/translations";
import { statusTone, type StatusTone } from "../../theme/tones";
import { useTranslation } from "@/i18n/useTranslation";
import { KslFontSizes, KslRadii } from "@/theme/theme";

export type StatusVariant = "published" | "draft" | "active" | "inactive" | "pending";

export interface StatusChipProps {
  variant: StatusVariant;
  label?: string;
  sx?: SxProps<Theme>;
}

const STATUS_TONES: Record<StatusVariant, StatusTone> = {
  published: "success",
  draft: "warning",
  active: "success",
  inactive: "neutral",
  pending: "info",
};

const DEFAULT_LABEL_KEYS: Record<StatusVariant, TranslationKey> = {
  published: "ADMIN.PUBLISHED",
  draft: "ADMIN.DRAFT",
  active: "ADMIN.ACTIVE",
  inactive: "ADMIN.INACTIVE",
  pending: "CONTRIBUTION.STATUS_PENDING",
};

export default function StatusChip({ variant, label, sx }: StatusChipProps) {
  const { t } = useTranslation();
  return (
    <Chip
      label={label ?? t(DEFAULT_LABEL_KEYS[variant])}
      size="small"
      sx={[
        (theme) => ({
          ...statusTone(theme, STATUS_TONES[variant]),
          borderRadius: `${KslRadii.xs}px`,
          fontWeight: 700,
          fontSize: KslFontSizes.xs,
          height: 24,
        }),
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}
