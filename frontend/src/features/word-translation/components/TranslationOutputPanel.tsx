"use client";

import ContentCopyRoundedIcon from "@mui/icons-material/ContentCopyRounded";
import DeleteSweepOutlinedIcon from "@mui/icons-material/DeleteSweepOutlined";
import { Box, Button, LinearProgress, Paper, Stack, Typography } from "@mui/material";
import { useEffect, useState } from "react";

import { useTranslation } from "@/i18n/useTranslation";
import { fontFamilies } from "@/theme/fonts";
import { KslColors, KslFontSizes, KslRadii } from "@/theme/theme";

export type TranslatedWord = { id: number; label: string; confidence: number };

type TranslationOutputPanelProps = {
  accent: string;
  accentSoft: string;
  currentLabel: string | null;
  currentConfidence: number | null;
  transcript: TranslatedWord[];
  onClear: () => void;
};

const COPIED_RESET_MS = 1500;

export default function TranslationOutputPanel({
  accent,
  accentSoft,
  currentLabel,
  currentConfidence,
  transcript,
  onClear,
}: TranslationOutputPanelProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const transcriptText = transcript.map((word) => word.label).join(" ");

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = async () => {
    if (!transcriptText) return;
    try {
      await navigator.clipboard.writeText(transcriptText);
      setCopied(true);
    } catch {
      // Clipboard can be blocked by browser permissions; nothing else to do.
    }
  };

  const confidence = currentConfidence != null ? Math.round(currentConfidence) : null;

  return (
    <Paper
      elevation={0}
      sx={{
        display: "flex",
        flexDirection: { xs: "column", md: "row" },
        border: `1px solid ${KslColors.border}`,
        borderRadius: `${KslRadii.card}px`,
        overflow: "hidden",
      }}
    >
      {/* ── Current sign ─────────────────────────────────────────────── */}
      <Stack
        spacing={1}
        sx={{
          width: { xs: "100%", md: 300 },
          flexShrink: 0,
          p: 2,
          bgcolor: accentSoft,
          justifyContent: "center",
        }}
      >
        <Typography sx={{ color: KslColors.textSecondary, fontSize: KslFontSizes.sm, fontWeight: 600 }}>
          {t("WORD_TRANSLATION.LIVE.CURRENT_SIGN")}
        </Typography>
        <Typography
          aria-live="polite"
          sx={{
            color: currentLabel ? KslColors.textPrimary : KslColors.textSecondary,
            fontFamily: currentLabel ? "niradei" : fontFamilies.sans,
            fontSize: currentLabel ? 34 : KslFontSizes.md,
            fontWeight: currentLabel ? 700 : 500,
            lineHeight: 1.3,
            minHeight: 44,
            display: "flex",
            alignItems: "center",
          }}
        >
          {currentLabel ?? t("WORD_TRANSLATION.LIVE.WAITING")}
        </Typography>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
          <LinearProgress
            variant="determinate"
            value={confidence ?? 0}
            aria-label={t("WORD_TRANSLATION.LIVE.CONFIDENCE")}
            sx={{
              flex: 1,
              height: 6,
              borderRadius: `${KslRadii.button}px`,
              bgcolor: KslColors.white,
              "& .MuiLinearProgress-bar": { bgcolor: accent, borderRadius: `${KslRadii.button}px` },
            }}
          />
          <Typography
            sx={{
              minWidth: 40,
              textAlign: "right",
              color: KslColors.textPrimary,
              fontFamily: fontFamilies.english,
              fontSize: KslFontSizes.md,
              fontWeight: 700,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {confidence != null ? `${confidence}%` : "—"}
          </Typography>
        </Stack>
      </Stack>

      {/* ── Transcript ───────────────────────────────────────────────── */}
      <Stack spacing={1} sx={{ flex: 1, minWidth: 0, p: 2 }}>
        <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", gap: 1 }}>
          <Typography sx={{ color: KslColors.textPrimary, fontSize: KslFontSizes.md, fontWeight: 700 }}>
            {t("WORD_TRANSLATION.LIVE.TRANSCRIPT")}
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              startIcon={<ContentCopyRoundedIcon fontSize="small" />}
              onClick={handleCopy}
              disabled={!transcriptText}
              sx={{ borderRadius: `${KslRadii.md}px`, fontWeight: 700, minHeight: 32 }}
            >
              {copied ? t("WORD_TRANSLATION.LIVE.COPIED") : t("WORD_TRANSLATION.LIVE.COPY")}
            </Button>
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              startIcon={<DeleteSweepOutlinedIcon fontSize="small" />}
              onClick={onClear}
              disabled={transcript.length === 0}
              sx={{ borderRadius: `${KslRadii.md}px`, fontWeight: 700, minHeight: 32 }}
            >
              {t("WORD_TRANSLATION.LIVE.CLEAR")}
            </Button>
          </Stack>
        </Stack>

        <Box
          sx={{
            flex: 1,
            minHeight: 72,
            maxHeight: 96,
            overflowY: "auto",
            p: 1.5,
            borderRadius: `${KslRadii.button}px`,
            border: `1px dashed ${transcript.length ? "transparent" : KslColors.border}`,
            bgcolor: transcript.length ? KslColors.primaryLighter : "transparent",
            display: "flex",
            flexWrap: "wrap",
            alignContent: transcript.length ? "flex-start" : "center",
            alignItems: "center",
            gap: 1,
          }}
        >
          {transcript.length === 0 ? (
            <Typography sx={{ color: KslColors.textSecondary, fontSize: KslFontSizes.sm, m: "auto" }}>
              {t("WORD_TRANSLATION.LIVE.TRANSCRIPT_EMPTY")}
            </Typography>
          ) : (
            transcript.map((word) => (
              <Box
                key={word.id}
                component="span"
                title={`${Math.round(word.confidence)}%`}
                sx={{
                  px: 1.25,
                  py: 0.25,
                  borderRadius: `${KslRadii.md}px`,
                  bgcolor: KslColors.surface,
                  border: `1px solid ${KslColors.border}`,
                  color: KslColors.textPrimary,
                  fontFamily: "niradei",
                  fontSize: KslFontSizes.lg,
                  lineHeight: 1.5,
                }}
              >
                {word.label}
              </Box>
            ))
          )}
        </Box>
      </Stack>
    </Paper>
  );
}
