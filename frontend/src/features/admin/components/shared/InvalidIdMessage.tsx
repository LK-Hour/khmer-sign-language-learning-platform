"use client";

import { Alert } from "@mui/material";

import { useTranslation } from "@/i18n/useTranslation";

/** Shown by the admin edit routes when the `[id]` segment is not a number. */
export default function InvalidIdMessage() {
  const { t } = useTranslation();
  return <Alert severity="error">{t("ADMIN.INVALID_ID")}</Alert>;
}
