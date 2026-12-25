"use client";

import Link from "next/link";
import { Box, Typography } from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { useTranslation } from "@/i18n/useTranslation";
import { useLocale } from "@/i18n/locale-context";
import { KslFontSizes } from "@/theme/theme";

export default function SidebarFooter() {
  const { t } = useTranslation();
  const locale = useLocale();

  return (
    <Box sx={{ px: 2.5, py: 2, borderTop: (theme) => `1px dashed ${theme.palette.divider}` }}>
      <Box
        component={Link}
        href={`/${locale}`}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          textDecoration: "none",
          color: "text.secondary",
          borderRadius: 1,
          px: 1,
          py: 0.75,
          "&:hover": { bgcolor: "action.hover", color: "text.primary" },
        }}
      >
        <ArrowBackIcon sx={{ fontSize: KslFontSizes.mdPlus }} />
        <Typography variant="body2" sx={{ fontWeight: 500 }}>
          {t("ADMIN.BACK_TO_SITE")}
        </Typography>
      </Box>
    </Box>
  );
}
