"use client";

import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import { Box, IconButton, Stack, Typography } from "@mui/material";
import { useState } from "react";

import { resolveApiAssetUrl } from "@/features/finger-spelling/api/config";
import type { MediaResponse } from "../../api/mediaAdminApi";
import { useTranslation } from "@/i18n/useTranslation";

// ── Types ────────────────────────────────────────────────────────────────────
import { KslRadii, KslFontSizes } from "@/theme/theme";

export interface MediaCarouselProps {
  /** Array of media items to cycle through. */
  medias: MediaResponse[];
  /** Fallback text shown when medias is empty. */
  emptyLabel?: string;
  /** Max height of the media display area. */
  maxHeight?: number;
}

// ── Component ────────────────────────────────────────────────────────────────

/**
 * Simple left/right carousel for previewing all media associated with a
 * letter or word. Shows a counter (e.g. "2 / 5") and chevron arrows.
 */
export function MediaCarousel({
  medias,
  emptyLabel,
  maxHeight = 300,
}: MediaCarouselProps) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);

  const count = medias.length;
  const current = medias[index] ?? null;
  const resolvedUrl = current ? resolveApiAssetUrl(current.file_url) : null;

  const handlePrev = () => setIndex((prev) => (prev - 1 + count) % count);
  const handleNext = () => setIndex((prev) => (prev + 1) % count);

  if (count === 0) {
    return (
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: 160,
          borderRadius: "12px",
          bgcolor: "background.neutral",
          border: "1px dashed",
          borderColor: "divider",
        }}
      >
        <Typography variant="body2" color="text.secondary" sx={{ p: 3, textAlign: "center" }}>
          {emptyLabel ?? t("FORM.NO_MEDIA_YET")}
        </Typography>
      </Box>
    );
  }

  return (
    <Stack spacing={1.5}>
      {/* Media display with chevron overlay */}
      <Box
        sx={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: 160,
          maxHeight,
          borderRadius: `${KslRadii.button}px`,
          overflow: "hidden",
          bgcolor: "background.neutral",
          border: "1px solid",
          borderColor: "divider",
        }}
      >
        {/* Left chevron */}
        {count > 1 && (
          <IconButton
            onClick={handlePrev}
            size="small"
            sx={{
              position: "absolute",
              left: 4,
              top: "50%",
              transform: "translateY(-50%)",
              zIndex: 2,
              // Light overlay in both modes, so the icon must not inherit the (light) dark-mode action color.
              bgcolor: "rgba(255,255,255,0.85)",
              color: "grey.800",
              "&:hover": { bgcolor: "rgba(255,255,255,1)" },
              boxShadow: 1,
            }}
          >
            <ChevronLeftRounded />
          </IconButton>
        )}

        {/* Media content */}
        {resolvedUrl && current?.media_type === "video" ? (
          <video
            key={resolvedUrl}
            controls
            crossOrigin="anonymous"
            preload="metadata"
            src={resolvedUrl}
            style={{ maxWidth: "100%", maxHeight, objectFit: "contain" }}
          />
        ) : resolvedUrl ? (
          <Box
            component="img"
            key={resolvedUrl}
            src={resolvedUrl}
            alt={t("FORM.MEDIA_ITEM_ALT").replace("{n}", String(index + 1))}
            sx={{ maxWidth: "100%", maxHeight, objectFit: "contain" }}
          />
        ) : null}

        {/* Right chevron */}
        {count > 1 && (
          <IconButton
            onClick={handleNext}
            size="small"
            sx={{
              position: "absolute",
              right: 4,
              top: "50%",
              transform: "translateY(-50%)",
              zIndex: 2,
              // Light overlay in both modes, so the icon must not inherit the (light) dark-mode action color.
              bgcolor: "rgba(255,255,255,0.85)",
              color: "grey.800",
              "&:hover": { bgcolor: "rgba(255,255,255,1)" },
              boxShadow: 1,
            }}
          >
            <ChevronRightRounded />
          </IconButton>
        )}
      </Box>

      {/* Counter + file URL */}
      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
        <Typography
          variant="caption"
          sx={{
            px: 1.25,
            py: 0.5,
            borderRadius: `${KslRadii.sm}px`,
            bgcolor: "background.neutral",
            fontWeight: 700,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {index + 1} / {count}
        </Typography>
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{
            maxWidth: 180,
            px: 1.25,
            py: 0.5,
            borderRadius: `${KslRadii.sm}px`,
            border: "1px solid",
            borderColor: "divider",
            bgcolor: "background.neutral",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            fontSize: KslFontSizes["2xs"],
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {current?.file_url?.split("/").pop() ?? ""}
        </Typography>
      </Stack>
    </Stack>
  );
}
