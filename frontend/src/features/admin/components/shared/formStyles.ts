// Shared look for the admin entity forms (unit / chapter / lesson and friends).

import type { SxProps, Theme } from "@mui/material/styles";
import { KslRadii, KslFontSizes } from "@/theme/theme";

/** Small uppercase caption used above fields and form sub-sections. */
export const fieldLabelSx = {
  fontSize: KslFontSizes.xs,
  fontWeight: 600,
  lineHeight: 1.5,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  color: "text.secondary",
} as const;

/** Rounded, lightly bordered card the forms are built from. */
export const formCardSx: SxProps<Theme> = {
  borderRadius: "20px",
  border: "1px solid",
  borderColor: "divider",
  boxShadow: "0 1px 2px rgba(16, 24, 40, 0.04)",
};

/** Pill-ish chip used for parents, children and junction items. */
export const relationChipSx = {
  height: 34,
  px: 0.5,
  borderRadius: `${KslRadii.md}px`,
  fontSize: KslFontSizes.xsPlus,
  fontWeight: 500,
  bgcolor: "background.paper",
} as const;

/**
 * Applied to a form container: turns MUI's floating outlined labels into static captions
 * above each field, and rounds the inputs. Works for TextField, Autocomplete and Select
 * without touching the individual fields (labels stay real <label>s for a11y and tests).
 */
export const stackedFieldsSx: SxProps<Theme> = {
  "& .MuiFormControl-root > .MuiInputLabel-root": {
    ...fieldLabelSx,
    position: "static",
    transform: "none",
    maxWidth: "100%",
    mb: 1,
    whiteSpace: "normal",
    "&.Mui-focused": { color: "text.secondary" },
    "&.Mui-error": { color: "error.main" },
  },
  "& .MuiInputLabel-asterisk": { color: "error.main" },
  "& .MuiOutlinedInput-root": {
    borderRadius: `${KslRadii.button}px`,
    fontSize: KslFontSizes.smPlus,
    bgcolor: "background.paper",
  },
  // The label no longer sits in the border, so close the notch.
  "& .MuiOutlinedInput-notchedOutline": {
    top: 0,
    "& legend": { display: "none" },
  },
  // MUI hides placeholders until the label floats; ours never floats.
  "& .MuiInputBase-input::placeholder": {
    opacity: "1 !important",
    color: "text.disabled",
  },
};
