"use client";

import { Box, Skeleton, Stack } from "@mui/material";

// Keep in sync with AdminShell / Sidebar / Header.
const SIDEBAR_WIDTH = 280;
const HEADER_HEIGHT = 64;

/**
 * Empty admin frame shown while the admin session is being verified. It has the same
 * sidebar and header footprint as AdminShell, so when the real shell mounts nothing moves.
 * The content area is deliberately left blank: each page brings its own loading skeleton,
 * and showing a generic one here first made every hard load flash two different skeletons.
 */
export default function AdminShellFallback() {
  return (
    <Box
      aria-busy="true"
      sx={{
        display: "flex",
        minHeight: "100dvh",
        bgcolor: "background.default",
        color: "text.primary",
      }}
    >
      {/* Sidebar placeholder (desktop only, like the real one) */}
      <Box
        sx={{
          display: { xs: "none", lg: "block" },
          width: SIDEBAR_WIDTH,
          height: "100vh",
          position: "fixed",
          top: 0,
          left: 0,
          px: 2,
          py: 2.5,
          bgcolor: "background.paper",
          borderRight: (theme) => `1px dashed ${theme.palette.divider}`,
        }}
      >
        <Skeleton variant="rounded" width={132} height={32} sx={{ mb: 4 }} />
        <Stack spacing={1.5}>
          {[72, 88, 64, 80, 56, 76].map((width, index) => (
            <Skeleton key={index} variant="rounded" width={`${width}%`} height={20} />
          ))}
        </Stack>
      </Box>

      <Box sx={{ flex: 1, minWidth: 0, ml: { xs: 0, lg: `${SIDEBAR_WIDTH}px` } }}>
        {/* Header placeholder */}
        <Box
          sx={{
            height: HEADER_HEIGHT,
            bgcolor: "background.paper",
            borderBottom: (theme) => `1px dashed ${theme.palette.divider}`,
          }}
        />
      </Box>
    </Box>
  );
}
