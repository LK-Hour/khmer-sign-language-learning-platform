"use client";

import { Box, Stack, Typography } from "@mui/material";
import Image from "next/image";
import { useTranslation } from "@/i18n/useTranslation";

export default function SidebarHeader() {
  const { t } = useTranslation();
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", px: 2.5, py: 2 }}>
      {/* Logo */}
      <Box
        sx={{
          width: 36,
          height: 36,
          flexShrink: 0,
          position: "relative",
        }}
      >
        <Image
          src="/assets/logo.png"
          alt={t("BRAND.LOGO_KSL_ALT")}
          fill
          style={{ objectFit: "contain" }}
          priority
        />
      </Box>

      <Typography variant="subtitle1" sx={{ fontWeight: 700, color: "text.primary" }}>
        KSL Admin
      </Typography>
    </Stack>
  );
}
