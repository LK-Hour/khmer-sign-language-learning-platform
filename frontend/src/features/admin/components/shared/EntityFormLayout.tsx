"use client";

import type { ReactNode } from "react";
import {
  Alert,
  Box,
  Breadcrumbs,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Divider,
  Link,
  Skeleton,
  Stack,
  Typography,
} from "@mui/material";
import NavigateNextIcon from "@mui/icons-material/NavigateNext";

import { formCardSx, stackedFieldsSx } from "./formStyles";
import { useTranslation } from "@/i18n/useTranslation";
import { KslRadii, KslFontSizes } from "@/theme/theme";

// ── Types ────────────────────────────────────────────────────────────────────

export interface BreadcrumbItem {
  label: string;
  href?: string; // Optional link; last item has no href
}

export interface EntityFormLayoutProps {
  title: string; // Page title (e.g., "Create Unit")
  breadcrumbs: BreadcrumbItem[]; // Navigation breadcrumb chain
  loading?: boolean; // Shows skeleton when loading edit data
  saving?: boolean; // Disables buttons during save
  serverError?: string | null; // Server-returned error displayed at top
  onSave: () => void | Promise<void>; // Save action
  onCancel: () => void; // Cancel/back navigation
  children: ReactNode; // Main form content (left/primary area)
  /** Right-hand column content-media preview (image/video), takes priority over `sidebar`. */
  previewPanel?: ReactNode;
  sidebar?: ReactNode; // Sidebar content (order_index, metadata-no toggles)
  /** Full-width section rendered below the main grid, above junctionSection-typically the publish/active toggle. */
  statusSection?: ReactNode;
  junctionSection?: ReactNode; // Below-form section for junction editors
  /**
   * Where the junction card goes: "full" (default) spans the page under the grid; "main"
   * stacks it in the left column, for forms whose right column is tall (media preview).
   */
  junctionPlacement?: "full" | "main";
}

const CARD_CONTENT_SX = { p: { xs: 2.5, sm: 3.5 }, "&:last-child": { pb: { xs: 2.5, sm: 3.5 } } };

const ACTION_BUTTON_SX = { minHeight: 48, borderRadius: `${KslRadii.button}px`, fontSize: KslFontSizes.smPlus };

// ── Loading Skeleton ─────────────────────────────────────────────────────────

function FormSkeleton() {
  return (
    <Stack spacing={3}>
      {/* Title skeleton */}
      <Skeleton variant="text" width={200} height={40} />

      {/* Two-column grid skeleton */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "2fr 1fr" },
          gap: 3,
        }}
      >
        {/* Main card skeleton */}
        <Card sx={formCardSx}>
          <CardContent sx={CARD_CONTENT_SX}>
            <Stack spacing={2}>
              <Skeleton variant="rounded" height={56} />
              <Skeleton variant="rounded" height={56} />
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
                  gap: 2,
                }}
              >
                <Skeleton variant="rounded" height={56} />
                <Skeleton variant="rounded" height={56} />
              </Box>
              <Skeleton variant="rounded" height={100} />
              <Skeleton variant="rounded" height={100} />
            </Stack>
          </CardContent>
        </Card>

        {/* Sidebar skeleton */}
        <Card sx={{ ...formCardSx, height: "fit-content" }}>
          <CardContent sx={CARD_CONTENT_SX}>
            <Stack spacing={2}>
              <Skeleton variant="rounded" height={160} />
              <Skeleton variant="rounded" height={40} />
            </Stack>
          </CardContent>
        </Card>
      </Box>
    </Stack>
  );
}

// ── Component ────────────────────────────────────────────────────────────────

export default function EntityFormLayout({
  title,
  breadcrumbs,
  loading = false,
  saving = false,
  serverError,
  onSave,
  onCancel,
  children,
  previewPanel,
  sidebar,
  statusSection,
  junctionSection,
  junctionPlacement = "full",
}: EntityFormLayoutProps) {
  const { t } = useTranslation();
  const rightColumn = previewPanel ?? sidebar;
  const hasRightColumn = Boolean(previewPanel || sidebar);
  // When both previewPanel and sidebar are provided, stack them in the right column.
  const combinedRightColumn =
    previewPanel && sidebar ? (
      <Stack spacing={3} divider={<Divider flexItem />}>
        {previewPanel}
        {sidebar}
      </Stack>
    ) : (
      rightColumn
    );

  const junctionCard = junctionSection && (
    <Card sx={formCardSx}>
      <CardContent sx={CARD_CONTENT_SX}>{junctionSection}</CardContent>
    </Card>
  );

  return (
    <Box sx={stackedFieldsSx}>
      {/* ── Breadcrumbs ── */}
      <Breadcrumbs
        separator={<NavigateNextIcon fontSize="small" />}
        sx={{ mb: 1 }}
      >
        {breadcrumbs.map((crumb, index) =>
          crumb.href ? (
            <Link
              key={index}
              href={crumb.href}
              underline="hover"
              color="text.secondary"
              sx={{ fontSize: KslFontSizes.sm }}
            >
              {crumb.label}
            </Link>
          ) : (
            <Typography
              key={index}
              color="text.primary"
              sx={{ fontSize: KslFontSizes.sm }}
            >
              {crumb.label}
            </Typography>
          ),
        )}
      </Breadcrumbs>

      {/* ── Page Title ── */}
      <Typography variant="h4" sx={{ mb: 3, letterSpacing: "-0.01em" }}>
        {title}
      </Typography>

      {/* ── Server Error Alert ── */}
      {serverError && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {serverError}
        </Alert>
      )}

      {/* ── Loading Skeleton ── */}
      {loading ? (
        <FormSkeleton />
      ) : (
        <>
          {/* ── Two-Column Responsive Grid: form fields | media preview ── */}
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: hasRightColumn
                ? { xs: "minmax(0, 1fr)", md: "minmax(0, 2fr) minmax(0, 1fr)" }
                : "minmax(0, 1fr)",
              gap: 3,
              alignItems: "start",
            }}
          >
            {/* Left column: main card, then status (and the junction card when placed here) */}
            <Stack spacing={3}>
              <Card sx={formCardSx}>
                <CardContent sx={CARD_CONTENT_SX}>{children}</CardContent>
              </Card>

              {/* Status Section (publish/active toggle) */}
              {statusSection && (
                <Card sx={formCardSx}>
                  <CardContent sx={CARD_CONTENT_SX}>{statusSection}</CardContent>
                </Card>
              )}

              {junctionPlacement === "main" && junctionCard}
            </Stack>

            {/* Right column: media preview takes priority over generic sidebar */}
            {hasRightColumn && (
              <Card sx={{ ...formCardSx, position: { md: "sticky" }, top: { md: 24 } }}>
                <CardContent sx={CARD_CONTENT_SX}>{combinedRightColumn}</CardContent>
              </Card>
            )}
          </Box>

          {/* ── Junction/Relationship Section: full width under the grid ── */}
          {junctionPlacement === "full" && junctionCard && <Box sx={{ mt: 3 }}>{junctionCard}</Box>}

          {/* ── Action Buttons: bottom-right of the form, in normal page flow ── */}
          <Stack direction="row" spacing={1.5} sx={{ justifyContent: "flex-end", mt: 4 }}>
            <Button
              variant="outlined"
              color="inherit"
              size="large"
              onClick={onCancel}
              disabled={saving}
              sx={{
                ...ACTION_BUTTON_SX,
                minWidth: 120,
                bgcolor: "background.paper",
                borderColor: "divider",
              }}
            >
              {t("BUTTON.CANCEL")}
            </Button>
            <Button
              variant="contained"
              color="blackButton"
              size="large"
              onClick={onSave}
              disabled={saving}
              startIcon={
                saving ? (
                  <CircularProgress size={20} color="inherit" />
                ) : undefined
              }
              sx={{ ...ACTION_BUTTON_SX, minWidth: 140 }}
            >
              {saving ? t("BUTTON.SAVING") : t("BUTTON.SAVE")}
            </Button>
          </Stack>
        </>
      )}
    </Box>
  );
}
