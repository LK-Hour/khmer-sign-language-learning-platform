"use client";

import { Stack, Typography } from "@mui/material";
import type { TranslationKey } from "@/i18n/translations";
import { useTranslation } from "@/i18n/useTranslation";
import { KslFontSizes, KslRadii } from "@/theme/theme";
import { COVER_COLOR, type FaceCoverStatus } from "./FaceCoverOverlay";
import type { FaceMaskOption } from "./useFaceMaskPreference";

const STATUS_KEYS: Partial<Record<FaceCoverStatus, TranslationKey>> = {
  loading: "FACE_MASK.STATUS_LOADING",
  searching: "FACE_MASK.STATUS_SEARCHING",
  error: "FACE_MASK.STATUS_ERROR",
};

type FaceMaskLayersProps = {
  value: FaceMaskOption;
  status: FaceCoverStatus;
};

/**
 * Layers drawn inside the camera frame: the plain cover for "skeleton" (below
 * the landmark canvas at zIndex 2) and a small status hint while the face
 * detector is loading, searching, or unavailable; the camera stays visible. Display only: recognition input is unchanged.
 */
export default function FaceMaskLayers({ value, status }: FaceMaskLayersProps) {
  const { t } = useTranslation();
  const statusKey = value !== "off" && value !== "skeleton" ? STATUS_KEYS[status] : undefined;

  return (
    <>
      {value === "skeleton" ? (
        <Stack
          aria-hidden="true"
          sx={{ position: "absolute", inset: 0, zIndex: 1, bgcolor: COVER_COLOR, pointerEvents: "none" }}
        />
      ) : null}
      {statusKey ? (
        <Stack
          role="status"
          sx={{
            position: "absolute",
            top: 12,
            left: 12,
            right: 12,
            zIndex: 2,
            alignItems: "center",
            pointerEvents: "none",
          }}
        >
          <Typography
            sx={{
              color: "common.white",
              bgcolor: "rgba(23, 32, 42, 0.72)",
              borderRadius: `${KslRadii.button}px`,
              px: 1.5,
              py: 0.5,
              fontSize: KslFontSizes.sm,
              textAlign: "center",
            }}
          >
            {t(statusKey)}
          </Typography>
        </Stack>
      ) : null}
    </>
  );
}
