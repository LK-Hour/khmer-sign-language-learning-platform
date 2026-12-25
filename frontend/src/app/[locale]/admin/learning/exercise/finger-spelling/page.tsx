"use client";

import { Box, Typography } from "@mui/material";
import { useTranslation } from "@/i18n/useTranslation";

export default function ExerciseFingerSpellingPage() {
  const { t } = useTranslation();
  return (
    <Box sx={{ p: 4, textAlign: "center" }}>
      <Typography color="text.secondary">
        {t("QUIZ_ADMIN.SELECT_UNIT_HINT")}
      </Typography>
    </Box>
  );
}
