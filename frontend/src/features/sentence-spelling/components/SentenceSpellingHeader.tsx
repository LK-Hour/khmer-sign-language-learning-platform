"use client";

import { Stack, Typography } from "@mui/material";

import { useTranslation } from "@/i18n/useTranslation";
import { fontFamilies } from "@/theme/fonts";
import { KslColors, KslFontSizes } from "@/theme/theme";
import { PageEyebrow, PageTitle } from "@/components/ui/PageHeading";

export default function SentenceSpellingHeader() {
  const { t } = useTranslation();

  return (
    <Stack spacing={1.5}>
      <PageEyebrow sx={{ fontFamily: fontFamilies.sans }}>{t("SENTENCE_SPELLING.TRACK.EYEBROW")}</PageEyebrow>
      <PageTitle size="xl" sx={{ fontFamily: fontFamilies.sans, textTransform: "capitalize" }}>{t("SENTENCE_SPELLING.TRACK.TITLE")}</PageTitle>
      <Typography
        sx={{
          color: KslColors.textSecondary,
          fontSize: { xs: KslFontSizes.sm, md: KslFontSizes.md },
          lineHeight: 1.5,
          maxWidth: 680,
        }}
      >
        {t("SENTENCE_SPELLING.TRACK.SUBTITLE")}
      </Typography>
    </Stack>
  );
}
