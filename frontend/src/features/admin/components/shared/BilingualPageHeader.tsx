"use client";

import { Box, Link, Skeleton, Stack, Typography } from "@mui/material";
import type { SxProps, Theme } from "@mui/material/styles";
import { Fragment, type ReactNode } from "react";

import type { Locale } from "@/i18n/config";
import type { TranslationKey } from "@/i18n/translations";
import { useTranslation } from "@/i18n/useTranslation";

import { useAdminUiStore } from "../../store/adminUi.store";
import { KslFontSizes } from "@/theme/theme";

type Translate = (key: TranslationKey) => string;

/**
 * Text that can be shown in either locale:
 * - a translation key,
 * - text from the database in both languages (`{ en, kh }`),
 * - or a builder that composes keys, e.g. `(tr) => `${tr("A")}-${tr("B")}``.
 */
export type BilingualText =
  | TranslationKey
  | { en: string | null | undefined; kh: string | null | undefined }
  | ((translate: Translate) => string);

export interface BilingualBreadcrumb {
  label: BilingualText;
  /** Page to open. */
  href?: string;
  /**
   * For a section with no page of its own: the sidebar path (root → node, see
   * `navPathTo`) to open and focus when the crumb is clicked.
   */
  navPath?: string[];
}

export interface BilingualPageHeaderProps {
  /** Shown in the active locale, followed by the other locale in grey. */
  title: BilingualText;
  /** Rendered beside the title, e.g. a status chip. */
  titleAdornment?: ReactNode;
  /** Shown under the title; the last crumb is the current page and is bold. */
  breadcrumbs?: BilingualBreadcrumb[];
  subtitle?: string;
  action?: ReactNode;
  /** Show placeholders while the title's data is loading. */
  loading?: boolean;
  sx?: SxProps<Theme>;
}

function resolveText(text: BilingualText, locale: Locale, translate: Translate): string {
  if (typeof text === "function") return text(translate);
  if (typeof text === "object") {
    const [first, second] = locale === "kh" ? [text.kh, text.en] : [text.en, text.kh];
    return first || second || "";
  }
  return translate(text);
}

export default function BilingualPageHeader({
  title,
  titleAdornment,
  breadcrumbs,
  subtitle,
  action,
  loading = false,
  sx,
}: BilingualPageHeaderProps) {
  const { locale, t, tAlt } = useTranslation();
  const revealNavNode = useAdminUiStore((state) => state.revealNavNode);
  const altLocale: Locale = locale === "kh" ? "en" : "kh";
  const primaryTitle = resolveText(title, locale, t);
  const altTitle = resolveText(title, altLocale, tAlt);

  return (
    <Stack
      direction="row"
      sx={{ alignItems: "flex-start", justifyContent: "space-between", gap: 2, mb: 3, ...sx }}
    >
      <Box sx={{ minWidth: 0 }}>
        {loading ? (
          <Skeleton variant="text" width={280} sx={{ typography: "h4" }} />
        ) : (
          <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", columnGap: 2 }}>
            <Typography variant="h4">
              {primaryTitle}
              {altTitle && altTitle !== primaryTitle && (
                <Typography
                  component="span"
                  variant="h4"
                  sx={{ color: "text.secondary", fontWeight: 500, ml: 1.5 }}
                >
                  {altTitle}
                </Typography>
              )}
            </Typography>
            {titleAdornment}
          </Stack>
        )}

        {breadcrumbs && breadcrumbs.length > 0 && (
          <Stack
            component="nav"
            aria-label="breadcrumb"
            direction="row"
            sx={{ mt: 0.5, alignItems: "center", flexWrap: "wrap" }}
          >
            {loading ? (
              <Skeleton variant="text" width={200} />
            ) : (
              breadcrumbs.map((crumb, index) => {
                const isCurrent = index === breadcrumbs.length - 1;
                const isLink = Boolean(crumb.href) && !isCurrent;
                const navPath = crumb.navPath;
                const isNavButton = !isLink && !isCurrent && Boolean(navPath?.length);
                const isClickable = isLink || isNavButton;
                return (
                  <Fragment key={index}>
                    <Typography
                      variant="overline"
                      component={isLink ? Link : isNavButton ? "button" : "span"}
                      href={isLink ? crumb.href : undefined}
                      type={isNavButton ? "button" : undefined}
                      onClick={isNavButton && navPath ? () => revealNavNode(navPath) : undefined}
                      aria-current={isCurrent ? "page" : undefined}
                      sx={{
                        color: isCurrent ? "text.primary" : isClickable ? "primary.main" : "text.secondary",
                        fontWeight: isCurrent ? 700 : undefined,
                        textDecoration: "none",
                        ...(isNavButton && {
                          border: 0,
                          p: 0,
                          bgcolor: "transparent",
                          cursor: "pointer",
                        }),
                        "&:hover": isClickable ? { textDecoration: "underline" } : undefined,
                        "&:focus-visible": isClickable
                          ? { outline: "2px solid", outlineColor: "primary.main", outlineOffset: 2, borderRadius: 0.5 }
                          : undefined,
                      }}
                    >
                      {resolveText(crumb.label, locale, t)}
                    </Typography>
                    {!isCurrent && (
                      <Box
                        component="span"
                        aria-hidden
                        sx={{
                          display: "flex",
                          alignItems: "center",
                          mx: 0.75,
                          color: "text.disabled",
                          fontSize: KslFontSizes.lg,
                          lineHeight: 1,
                          // The glyph sits slightly low in its em box.
                          transform: "translateY(-1px)",
                        }}
                      >
                        ›
                      </Box>
                    )}
                  </Fragment>
                );
              })
            )}
          </Stack>
        )}

        {subtitle && (
          <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>
            {subtitle}
          </Typography>
        )}
      </Box>

      {action && <Box sx={{ flexShrink: 0 }}>{action}</Box>}
    </Stack>
  );
}
