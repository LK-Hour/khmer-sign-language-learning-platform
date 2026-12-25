import { alpha, type SxProps, type Theme } from "@mui/material/styles";
import { KslFontSizes } from "@/theme/theme";

/**
 * Shared look for every admin table (DataTable and hand-built tables such as
 * the user manager) so headers, rows, and the footer stay consistent.
 */

export const tableHeadRowSx: SxProps<Theme> = {
  "& .MuiTableCell-head": {
    position: "sticky",
    top: 0,
    zIndex: 2,
    py: 1.5,
    fontSize: KslFontSizes["2xs"],
    fontWeight: 700,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    color: "text.secondary",
    bgcolor: "background.neutral",
    whiteSpace: "nowrap",
    overflow: "hidden",
    borderBottom: "none",
  },
};

export const tableBodyRowSx = (clickable: boolean): SxProps<Theme> => ({
  cursor: clickable ? "pointer" : undefined,
  transition: (t) => t.transitions.create("background-color", { duration: 120 }),
  "& .MuiTableCell-body": {
    py: 1.75,
    fontSize: KslFontSizes.sm,
    borderBottom: (t) => `1px solid ${t.palette.divider}`,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  // The footer draws the dashed end-of-table separator, so the last row
  // must not add a second line.
  "&:last-of-type .MuiTableCell-body": { borderBottom: "none" },
  "&:hover": { bgcolor: (t) => alpha(t.palette.text.secondary, 0.06) },
  "&.Mui-selected, &.Mui-selected:hover": {
    bgcolor: (t) => alpha(t.palette.primary.main, 0.06),
  },
  "&:focus-visible": {
    outline: "none",
    bgcolor: (t) => alpha(t.palette.primary.main, 0.08),
  },
});

/** Cell that holds the 3-dot menu: right-aligned and never triggers the row. */
export const tableActionsCellSx: SxProps<Theme> = {
  textAlign: "right",
  pr: 1.5,
  cursor: "default",
};

export const tableFooterSx: SxProps<Theme> = {
  borderTop: (t) => `1px dashed ${t.palette.divider}`,
  "& .MuiTablePagination-toolbar": { minHeight: 52 },
};

/** Clip the sticky header / hover backgrounds to the card's rounded corners. */
export const tableCardSx: SxProps<Theme> = { overflow: "hidden" };
