import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { KslFontSizes } from "@/theme/theme";

interface BilingualCellProps {
  /** Khmer text, shown large as the main text. */
  kh?: string | null;
  /** English text, shown as a small superscript (like a math exponent). */
  en?: string | null;
  muted?: boolean;
}

/** Table cell showing large Khmer with the English gloss raised and small, e.g. កៅអី^chair. */
export default function BilingualCell({ kh, en, muted = false }: BilingualCellProps) {
  const primary = kh || en;
  const secondary = kh && en ? en : null;
  return (
    <Typography
      component="div"
      noWrap
      sx={{
        opacity: muted ? 0.55 : 1,
        fontSize: KslFontSizes.mdPlus,
        fontWeight: 700,
        lineHeight: 1.8,
      }}
    >
      {primary}
      {secondary && (
        <Box
          component="sup"
          sx={{
            ml: 0.5,
            fontSize: KslFontSizes["2xs"],
            fontWeight: 500,
            color: "text.secondary",
            lineHeight: 0,
          }}
        >
          {secondary}
        </Box>
      )}
    </Typography>
  );
}
