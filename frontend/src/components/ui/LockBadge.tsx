"use client";

import LockIcon from "@mui/icons-material/Lock";
import Box from "@mui/material/Box";
import { KslColors } from "@/theme/theme";
import { useTranslation } from "@/i18n/useTranslation";

type LockBadgeProps = {
  size?: number;
};

export default function LockBadge({ size = 44 }: LockBadgeProps) {
  const { t } = useTranslation();
  return (
    <Box
      sx={{
        width: size,
        height: size,
        borderRadius: "50%",
        bgcolor: KslColors.locked,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "white",
        flexShrink: 0,
        opacity: 0.85,
      }}
      aria-label={t("A11Y.LOCKED")}
    >
      <LockIcon sx={{ fontSize: size * 0.45 }} />
    </Box>
  );
}
