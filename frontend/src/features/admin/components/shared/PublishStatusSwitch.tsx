"use client";

import { Box, Stack, Typography } from "@mui/material";
import { useId } from "react";

import { useTranslation } from "@/i18n/useTranslation";

import { statusTone } from "../../theme/tones";
import { fieldLabelSx } from "./formStyles";
import IosSwitch from "./IosSwitch";
import { KslFontSizes } from "@/theme/theme";

export interface PublishStatusSwitchProps {
  /** true = Published, false = Draft. */
  checked: boolean;
  onChange: (published: boolean) => void;
  /** Soft-deleted rows can't be published (the backend rejects it), so the switch is locked off. */
  inactive?: boolean;
  disabled?: boolean;
  /**
   * "stacked" (default) fits a narrow sidebar: heading, toggle, help text.
   * "inline" is a full-width row: heading + help on the left, toggle on the right.
   */
  layout?: "stacked" | "inline";
}

/**
 * Single control for a content row's publish state, shown on the curriculum forms.
 * The chosen state is applied on Save: the form saves the row (which always lands as a
 * draft) and, when this is on, follows up with the publish call.
 */
export default function PublishStatusSwitch({
  checked,
  onChange,
  inactive = false,
  disabled = false,
  layout = "stacked",
}: PublishStatusSwitchProps) {
  const { t } = useTranslation();
  const id = useId();

  const help = inactive
    ? t("FORM.PUBLISH_HELP_INACTIVE")
    : checked
      ? t("FORM.PUBLISH_HELP_LIVE")
      : t("FORM.PUBLISH_HELP_DRAFT");

  const heading = (
    <Typography sx={layout === "inline" ? fieldLabelSx : { fontSize: KslFontSizes.sm, fontWeight: 600 }}>
      {t("FORM.PUBLISH_STATUS")}
    </Typography>
  );

  const helpText = (
    <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>
      {help}
    </Typography>
  );

  const stateLabel = (
    <Typography
      component="label"
      htmlFor={id}
      sx={(theme) => ({
        fontSize: KslFontSizes.sm,
        fontWeight: 600,
        cursor: disabled || inactive ? "default" : "pointer",
        color: checked ? statusTone(theme, "success").color : "text.secondary",
      })}
    >
      {checked ? t("ADMIN.PUBLISHED") : t("ADMIN.DRAFT")}
    </Typography>
  );

  const toggle = (
    <IosSwitch
      id={id}
      checked={checked}
      disabled={disabled || inactive}
      onChange={(e) => onChange(e.target.checked)}
    />
  );

  if (layout === "inline") {
    return (
      <Stack
        direction="row"
        spacing={2}
        sx={{ alignItems: "center", justifyContent: "space-between" }}
      >
        <Box sx={{ minWidth: 0 }}>
          {heading}
          <Box sx={{ mt: 0.5 }}>{helpText}</Box>
        </Box>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", flexShrink: 0 }}>
          {stateLabel}
          {toggle}
        </Stack>
      </Stack>
    );
  }

  return (
    <Stack spacing={1.25}>
      {heading}
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
        {toggle}
        {stateLabel}
      </Stack>
      {helpText}
    </Stack>
  );
}
