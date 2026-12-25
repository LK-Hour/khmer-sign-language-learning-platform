import { Box, Typography } from "@mui/material";

import { KslColors, KslFontSizes } from "@/theme/theme";

/** Marks modes aimed at interpreters and sector professionals rather than learners. */
export default function ProfessionalBadge({
  label,
  color = KslColors.textSecondary,
  fontSize = KslFontSizes.xs,
}: {
  label: string;
  color?: string;
  fontSize?: number;
}) {
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.5,
        flexShrink: 0,
      }}
    >
      <Typography
        component="span"
        sx={{
          color,
          fontSize,
          fontWeight: 700,
          textTransform: "capitalize",
          lineHeight: 1.4,
        }}
      >
        {label}
      </Typography>
    </Box>
  );
}
