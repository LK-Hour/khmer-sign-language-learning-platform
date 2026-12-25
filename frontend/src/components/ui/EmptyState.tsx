"use client";

import InboxOutlinedIcon from "@mui/icons-material/InboxOutlined";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { SxProps, Theme } from "@mui/material/styles";
import type { ReactNode } from "react";
import { KslRadii, KslFontSizes } from "@/theme/theme";

const NO_DATA_ILLUSTRATION = "/assets/no-data.svg";

export interface EmptyStateProps {
  /** Icon for the compact ("sm") tile. Defaults to an inbox. The "md" size shows the illustration instead. */
  icon?: ReactNode;
  title: string;
  description?: string;
  /** Optional call to action, e.g. a "Clear filters" or "Create unit" button. */
  action?: ReactNode;
  /**
   * "md" (default): illustration + text, for a page section, table or card grid.
   * "lg": larger illustration, for when the empty state fills a whole page.
   * "sm": compact icon tile + text, for carousels and small panels.
   */
  size?: "sm" | "md" | "lg";
  /** Drop the dashed border, e.g. when rendered inside a table cell or a bordered card. */
  bare?: boolean;
  sx?: SxProps<Theme>;
}

/**
 * Shared "nothing here yet" placeholder: no contributions, no draft units, no search results...
 * Pass an icon + title (+ optional description / action) and it handles layout and theming.
 */
export default function EmptyState({
  icon,
  title,
  description,
  action,
  size = "md",
  bare = false,
  sx,
}: EmptyStateProps) {
  const compact = size === "sm";

  return (
    <Stack
      role="status"
      spacing={0.75}
      sx={[
        {
          minHeight: compact ? 0 : size === "lg" ? 360 : 220,
          px: 3,
          py: compact ? 3 : size === "lg" ? 6 : 4,
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          borderRadius: `${KslRadii.button}px`,
          ...(bare
            ? {}
            : {
                border: "1px dashed",
                borderColor: "divider",
                bgcolor: "background.neutral",
              }),
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {compact ? (
        <Box
          sx={{
            width: 36,
            height: 36,
            mb: 1,
            display: "grid",
            placeItems: "center",
            borderRadius: `${KslRadii.button}px`,
            border: "1px solid",
            borderColor: "divider",
            bgcolor: "background.paper",
            color: "text.disabled",
            "& svg": { fontSize: KslFontSizes.mdPlus },
          }}
        >
          {icon ?? <InboxOutlinedIcon />}
        </Box>
      ) : (
        <Box
          component="img"
          src={NO_DATA_ILLUSTRATION}
          alt=""
          aria-hidden
          loading="lazy"
          decoding="async"
          sx={{ width: "100%", maxWidth: size === "lg" ? 340 : 220, height: "auto", mb: 1 }}
        />
      )}
      <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
        {title}
      </Typography>
      {description && (
        <Typography
          variant="caption"
          sx={{ color: "text.secondary", maxWidth: 360 }}
        >
          {description}
        </Typography>
      )}
      {action && <Box sx={{ pt: 1 }}>{action}</Box>}
    </Stack>
  );
}
