"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import ArrowUpwardRoundedIcon from "@mui/icons-material/ArrowUpwardRounded";
import { Box, Chip, Divider, Stack, Typography } from "@mui/material";

import { useTranslation } from "@/i18n/useTranslation";

import { fieldLabelSx, relationChipSx } from "./formStyles";
import { KslFontSizes } from "@/theme/theme";

interface RelationshipParent {
  /** What the parent is, e.g. "Unit". */
  typeLabel: string;
  /** Name in the active language. */
  name: string;
  /** Opens the parent's edit page. */
  href?: string;
}

export interface RelationshipSectionProps {
  /**
   * The parent this row belongs to. Pass `null` when none is chosen yet: chapters and
   * lessons always need one, and it is picked in the main form above.
   */
  parent?: RelationshipParent | null;
  /** One line under the heading saying what is managed here. */
  description?: string;
  /** Children editor(s). */
  children: ReactNode;
}

/**
 * "Relationships" block shown above Save/Cancel on the curriculum forms: a link up to the
 * parent, then the children below it. Pass `parent={undefined}` for top-level rows (units).
 */
export default function RelationshipSection({
  parent,
  description,
  children,
}: RelationshipSectionProps) {
  const { t } = useTranslation();

  return (
    <Box>
      <Typography variant="h6" sx={{ fontSize: "1.0625rem", fontWeight: 700 }}>
        {t("FORM.RELATIONSHIPS")}
      </Typography>
      {description && (
        <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>
          {description}
        </Typography>
      )}
      <Divider sx={{ mt: 2, mb: 3 }} />

      <Stack spacing={3}>
        {parent !== undefined && (
          <Stack spacing={1.25}>
            <Typography sx={fieldLabelSx}>{t("FORM.PARENT")}</Typography>
            {parent ? (
              <Chip
                variant="outlined"
                icon={<ArrowUpwardRoundedIcon />}
                label={`${parent.typeLabel} · ${parent.name}`}
                {...(parent.href ? { component: Link, href: parent.href, clickable: true } : {})}
                sx={{
                  ...relationChipSx,
                  alignSelf: "flex-start",
                  bgcolor: "background.neutral",
                  "& .MuiChip-icon": { fontSize: KslFontSizes.md, ml: 1 },
                }}
              />
            ) : (
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {t("FORM.PARENT_NOT_CHOSEN")}
              </Typography>
            )}
          </Stack>
        )}

        {children}
      </Stack>
    </Box>
  );
}
