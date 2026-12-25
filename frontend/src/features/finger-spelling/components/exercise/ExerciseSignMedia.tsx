"use client";

import { Box } from "@mui/material";
import Image from "next/image";
import { KslColors, KslRadii, KslShadows } from "@/theme/theme";
import { resolveApiAssetUrl } from "../../api/config";

type ExerciseSignMediaProps = {
  url: string | null;
  alt?: string;
  /** Width in px, or "fluid" to fill the parent. Height follows a 4:3 ratio. */
  size?: number | "fluid";
  reviewState?: "correct" | "incorrect" | "neutral";
  /** Drop shadow around the frame (default true). */
  elevated?: boolean;
  /** Corner radius in px (default: KslRadii.wordCard). */
  radius?: number;
};

export default function ExerciseSignMedia({
  url,
  alt = "Sign",
  size = 200,
  reviewState = "neutral",
  elevated = true,
  radius = KslRadii.wordCard,
}: ExerciseSignMediaProps) {
  const resolved = url ? resolveApiAssetUrl(url) ?? url : null;

  const borderColor =
    reviewState === "correct"
      ? KslColors.primary
      : reviewState === "incorrect"
        ? KslColors.error
        : "transparent";

  return (
    <Box
      sx={{
        position: "relative",
        width: size === "fluid" ? "100%" : size,
        maxWidth: "100%",
        aspectRatio: "4 / 3",
        borderRadius: `${radius}px`,
        overflow: "hidden",
        boxShadow: elevated ? KslShadows.drop : "none",
        border: `2px solid ${borderColor}`,
        bgcolor: KslColors.primaryLighter,
        flexShrink: 0,
      }}
    >
      {resolved ? (
        <Image
          src={resolved}
          alt={alt}
          fill
          sizes={size === "fluid" ? "(max-width: 600px) 100vw, 520px" : `${size}px`}
          style={{ objectFit: "cover" }}
          draggable={false}
          unoptimized
        />
      ) : (
        <Box
          sx={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "text.disabled",
            fontSize: 40,
          }}
        >
          🤟
        </Box>
      )}
    </Box>
  );
}
