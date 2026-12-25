import { Typography, type SxProps, type Theme } from "@mui/material";
import type { ReactNode } from "react";

import { fontFamilies } from "@/theme/fonts";
import { KslColors, KslFontSizes } from "@/theme/theme";

type HeadingProps = {
  children: ReactNode;
  sx?: SxProps<Theme>;
};

/** Small uppercase label above a page title, e.g. "FINGER SPELLING TRACK". */
export function PageEyebrow({ children, sx }: HeadingProps) {
  return (
    <Typography
      sx={[
        {
          color: KslColors.primaryDark,
          fontFamily: fontFamilies.english,
          fontSize: KslFontSizes.md,
          fontWeight: 700,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {children}
    </Typography>
  );
}

const TITLE_SIZES = {
  /** Track pages (finger spelling, word detection, word translation). */
  md: {
    fontFamily: fontFamilies.english,
    fontSize: { xs: 26, md: 32 },
    letterSpacing: "-0.03em",
    lineHeight: 1.05,
    textTransform: "capitalize",
  },
  /** Lesson and practice pages. */
  lg: { fontSize: { xs: 28, md: KslFontSizes["3xl"] }, lineHeight: 1.15 },
  /** Exercise lists and the sentence-spelling track. */
  xl: {
    fontFamily: fontFamilies.english,
    fontSize: { xs: KslFontSizes["2xl"], md: KslFontSizes["4xl"] },
    letterSpacing: "-0.04em",
    lineHeight: 1.05,
  },
} as const;

/** The page's h1. */
export function PageTitle({
  children,
  size = "md",
  sx,
}: HeadingProps & { size?: keyof typeof TITLE_SIZES }) {
  return (
    <Typography
      component="h1"
      sx={[
        { color: KslColors.textPrimary, fontWeight: 700, ...TITLE_SIZES[size] },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {children}
    </Typography>
  );
}
