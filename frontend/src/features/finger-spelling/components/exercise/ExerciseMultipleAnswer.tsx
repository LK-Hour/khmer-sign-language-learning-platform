"use client";

import { memo } from "react";
import { Box, Typography } from "@mui/material";
import { Icon } from "@iconify/react";
import { KslColors, KslFontSizes, KslRadii } from "@/theme/theme";
import { fontFamilies } from "@/theme/fonts";
import { useTranslation } from "@/i18n/useTranslation";
import type { ExerciseQuestionData, ExerciseAnswerResultData } from "../../types/exercise";
import { exerciseOptionStyleMap } from "./ExerciseOptionCard";
import ExerciseSignMedia from "./ExerciseSignMedia";
import { OPTION_LETTERS } from "./ExerciseMultipleChoice";

type Props = {
  question: ExerciseQuestionData;
  selected: number[];
  onToggle: (optionId: number) => void;
  reviewResult?: ExerciseAnswerResultData | null;
};

type VisualState = "selected" | "correct" | "incorrect" | "missed" | "neutral";

const missedStyle = {
  bg: KslColors.primaryLighter,
  border: KslColors.primary,
  color: KslColors.primary,
};

function ExerciseMultipleAnswer({
  question,
  selected,
  onToggle,
  reviewResult,
}: Props) {
  const { t } = useTranslation();
  const isReview = reviewResult != null;
  const requiredCount = question.required_selection_count ?? null;
  const hasRequired = requiredCount != null && requiredCount > 0;
  const atLimit = hasRequired && selected.length >= requiredCount;
  const complete = hasRequired && selected.length === requiredCount;

  function optionState(optId: number): VisualState {
    if (!isReview) return selected.includes(optId) ? "selected" : "neutral";
    const isCorrect = reviewResult!.correct_option_ids.includes(optId);
    const wasSelected = reviewResult!.selected_option_ids.includes(optId);
    if (isCorrect && wasSelected) return "correct";
    if (wasSelected && !isCorrect) return "incorrect";
    if (isCorrect && !wasSelected) return "missed";
    return "neutral";
  }

  function wasPicked(optId: number) {
    return isReview
      ? reviewResult!.selected_option_ids.includes(optId)
      : selected.includes(optId);
  }

  const columns =
    question.options.length <= 4
      ? { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" }
      : { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))" };

  return (
    <Box sx={{ width: "100%", display: "flex", flexDirection: "column", gap: 1.5 }}>
      {!isReview && hasRequired && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 1,
          }}
        >
          <Typography sx={{ fontSize: KslFontSizes.sm, color: KslColors.textSecondary }}>
            {t("FINGER_SPELLING.EXERCISE.PICK_EXACTLY").replace(
              "{{count}}",
              String(requiredCount)
            )}
          </Typography>
          <Box
            component="span"
            aria-live="polite"
            sx={{
              display: "inline-flex",
              alignItems: "center",
              px: 1.25,
              py: 0.5,
              borderRadius: `${KslRadii.button}px`,
              bgcolor: complete ? KslColors.primaryLight : KslColors.primaryLighter,
              color: KslColors.primaryDark,
              fontFamily: fontFamilies.english,
              fontWeight: 700,
              fontSize: KslFontSizes.xsPlus,
              whiteSpace: "nowrap",
            }}
          >
            {t("FINGER_SPELLING.EXERCISE.SELECTED_OF")
              .replace("{{count}}", String(selected.length))
              .replace("{{total}}", String(requiredCount))}
          </Box>
        </Box>
      )}

      <Box sx={{ display: "grid", gridTemplateColumns: columns, gap: 1.5, width: "100%", maxWidth: 760, mx: "auto" }}>
        {question.options.map((opt, index) => {
          const state = optionState(opt.id);
          const style =
            state === "missed" ? missedStyle : exerciseOptionStyleMap[state];
          const isSelected = wasPicked(opt.id);
          const blocked = !isReview && atLimit && !selected.includes(opt.id);
          const letter = OPTION_LETTERS[index] ?? "";
          const label = opt.option_text_kh || opt.option_text_en || letter;

          return (
            <Box
              key={opt.id}
              component="button"
              type="button"
              role="checkbox"
              aria-checked={isSelected}
              aria-disabled={blocked || isReview || undefined}
              aria-label={label}
              onClick={() => {
                if (isReview || blocked) return;
                onToggle(opt.id);
              }}
              sx={{
                position: "relative",
                width: "100%",
                display: "flex",
                flexDirection: "column",
                alignItems: "stretch",
                gap: 1,
                p: 0.75,
                borderRadius: `${KslRadii.card}px`,
                border: `2px ${state === "missed" ? "dashed" : "solid"} ${style.border}`,
                bgcolor: style.bg,
                cursor: isReview ? "default" : blocked ? "not-allowed" : "pointer",
                opacity: blocked ? 0.5 : 1,
                transition:
                  "border-color 0.12s ease, background-color 0.12s ease, box-shadow 0.12s ease, transform 0.08s ease, opacity 0.12s ease",
                outline: "none",
                WebkitTapHighlightColor: "transparent",
                "@media (prefers-reduced-motion: reduce)": { transition: "none" },
                "&:focus-visible": {
                  outline: `2px solid ${KslColors.secondary}`,
                  outlineOffset: 2,
                },
                ...(!isReview &&
                  !blocked && {
                    "@media (hover: hover) and (pointer: fine)": {
                      "&:hover": {
                        transform: "translateY(-1px)",
                        boxShadow: "0 6px 16px rgba(20, 40, 76, 0.08)",
                        borderColor:
                          state === "neutral" ? KslColors.primary : style.border,
                      },
                    },
                    "&:active": { transform: "scale(0.98)" },
                  }),
              }}
            >
              <ExerciseSignMedia
                url={opt.media_url}
                alt={label}
                size="fluid"
                radius={11}
                elevated={false}
                reviewState={
                  state === "correct" ? "correct" : state === "incorrect" ? "incorrect" : "neutral"
                }
              />

              {/* Checkbox */}
              <Box
                aria-hidden
                sx={{
                  position: "absolute",
                  top: 14,
                  left: 14,
                  width: 26,
                  height: 26,
                  borderRadius: `${KslRadii.sm}px`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  bgcolor: isSelected
                    ? state === "incorrect"
                      ? KslColors.error
                      : KslColors.primary
                    : "rgba(255,255,255,0.92)",
                  border: isSelected ? "none" : `1.5px solid ${KslColors.border}`,
                  color: KslColors.surface,
                  boxShadow: "0 1px 4px rgba(20, 40, 76, 0.12)",
                }}
              >
                {isSelected && (
                  <Icon
                    icon={state === "incorrect" ? "mingcute:close-line" : "mdi:check-bold"}
                    width={16}
                  />
                )}
              </Box>

              {/* Letter tag */}
              <Box
                aria-hidden
                sx={{
                  position: "absolute",
                  left: 14,
                  bottom: isReview && label !== letter ? 46 : 14,
                  minWidth: 24,
                  height: 24,
                  px: 0.75,
                  borderRadius: "7px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  bgcolor: isSelected ? KslColors.primary : "rgba(255,255,255,0.92)",
                  color: isSelected ? KslColors.surface : KslColors.textPrimary,
                  fontFamily: fontFamilies.english,
                  fontWeight: 800,
                  fontSize: KslFontSizes.xs,
                }}
              >
                {letter}
              </Box>

              {isReview && label !== letter && (
                <Typography
                  sx={{
                    fontFamily: fontFamilies.khmer,
                    fontSize: KslFontSizes.md,
                    fontWeight: 700,
                    color: style.color,
                    lineHeight: 1.2,
                    textAlign: "center",
                    pb: 0.5,
                  }}
                >
                  {label}
                </Typography>
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

export default memo(ExerciseMultipleAnswer);
