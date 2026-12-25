"use client";

import { Icon } from "@iconify/react";
import { Button } from "@mui/material";

import EmptyState from "@/components/ui/EmptyState";
import { useTranslation } from "@/i18n/useTranslation";

/** Shown when search/filters hide every unit on a track page. */
export default function TrackEmptyState({ onClear }: { onClear: () => void }) {
  const { t } = useTranslation();

  return (
    <EmptyState
      icon={<Icon icon="solar:magnifer-linear" width={22} />}
      title={t("TRACK_FILTER.NO_RESULTS")}
      description={t("TRACK_FILTER.NO_RESULTS_HINT")}
      action={
        <Button onClick={onClear} sx={{ fontWeight: 700 }}>
          {t("TRACK_FILTER.CLEAR")}
        </Button>
      }
    />
  );
}
