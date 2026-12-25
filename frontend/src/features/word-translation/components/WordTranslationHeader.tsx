"use client";

import { Stack } from "@mui/material";

import { PageEyebrow, PageTitle } from "@/components/ui/PageHeading";
import { useTranslation } from "@/i18n/useTranslation";

export default function WordTranslationHeader() {
  const { t } = useTranslation();

  return (
    <Stack spacing={1.5} sx={{ alignItems: "flex-start" }}>
      <PageEyebrow>{t("WORD_TRANSLATION.EYEBROW")}</PageEyebrow>
      <PageTitle>{t("WORD_TRANSLATION.TITLE")}</PageTitle>
    </Stack>
  );
}
