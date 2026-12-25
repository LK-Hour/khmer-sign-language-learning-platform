"use client";

import { memo } from "react";
import { Box, Typography } from "@mui/material";
import { Icon } from "@iconify/react";
import { KslColors, KslFontSizes, KslRadii } from "@/theme/theme";
import { fontFamilies } from "@/theme/fonts";
import type { ExerciseQuestionData, ExerciseAnswerResultData } from "../../types/exercise";
import ExerciseOptionCard, {
  type ExerciseOptionVisualState,
} from "./ExerciseOptionCard";
import ExerciseSignMedia from "./ExerciseSignMedia";
import { useTranslation } from "@/i18n/useTranslation";

type Props = {
  question: ExerciseQuestionData;
  selected: number | null;
  onSelect: (optionId: number) => void;
  reviewResult?: ExerciseAnswerResultData | null;
};

export const OPTION_LETTERS = "ABCDEFGHIJ";

const BADGE_STYLE: Record<ExerciseOptionVisualState, { bg: string; color: string }> = {
  neutral: { bg: KslColors.fill, color: KslColors.textSecondary },
  selected: { bg: KslColors.primary, color: KslColors.surface },
  active: { bg: KslColors.secondary, color: KslColors.surface },
  paired: { bg: KslColors.primary, color: KslColors.surface },
  correct: { bg: KslColors.primary, color: KslColors.surface },
  incorrect: { bg: KslColors.error, color: KslColors.surface },
};

function ExerciseMultipleChoice({
  question,
  selected,
  onSelect,
  reviewResult,
}: Props) {
  const { t } = useTranslation();
  const isReview = reviewResult != null;

  function optionState(optId: number): ExerciseOptionVisualState {
    if (!isReview) return selected === optId ? "selected" : "neutral";
    const isCorrect = reviewResult!.correct_option_ids.includes(optId);
    const wasSelected = reviewResult!.selected_option_ids.includes(optId);
    if (isCorrect) return "correct";
    if (wasSelected && !isCorrect) return "incorrect";
    return "neutral";
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2.5 }}>
      {question.media_url && (
        <Box sx={{ width: "100%", maxWidth: { xs: "100%", sm: 460, md: 520 } }}>
          <ExerciseSignMedia
            url={question.media_url}
            alt={t("A11Y.SIGN_PROMPT")}
            size="fluid"
            radius={16}
            elevated={false}
          />
        </Box>
      )}

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" },
          gap: 1.5,
          width: "100%",
        }}
      >
        {question.options.map((opt, index) => {
          const state = optionState(opt.id);
          const badge = BADGE_STYLE[state];
          const khmer = opt.option_text_kh || opt.option_text_en || "";
          const roman =
            opt.option_text_en && opt.option_text_en !== khmer ? opt.option_text_en : null;
          const trailingIcon =
            state === "incorrect"
              ? "solar:close-circle-bold"
              : state === "selected" || state === "correct"
                ? "solar:check-circle-bold"
                : null;

          return (
            <ExerciseOptionCard
              key={opt.id}
              state={state}
              interactive={!isReview}
              onClick={() => onSelect(opt.id)}
              ariaLabel={`${OPTION_LETTERS[index] ?? ""} ${khmer}`.trim()}
              sx={{ justifyContent: "flex-start", gap: 1.5, minHeight: 64, textAlign: "left" }}
            >
              <Box
                component="span"
                aria-hidden
                sx={{
                  width: 32,
                  height: 32,
                  flexShrink: 0,
                  borderRadius: `${KslRadii.md}px`,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  bgcolor: badge.bg,
                  color: badge.color,
                  fontFamily: fontFamilies.english,
                  fontWeight: 800,
                  fontSize: KslFontSizes.xsPlus,
                  transition: "background-color 0.12s ease, color 0.12s ease",
                }}
              >
                {OPTION_LETTERS[index]}
              </Box>
              <Box sx={{ display: "flex", alignItems: "baseline", gap: 1, flex: 1, minWidth: 0 }}>
                <Typography
                  component="span"
                  sx={{
                    fontFamily: fontFamilies.khmer,
                    fontSize: KslFontSizes.xl,
                    fontWeight: 700,
                    lineHeight: 1.4,
                    color: KslColors.textPrimary,
                  }}
                >
                  {khmer}
                </Typography>
                {roman && (
                  <Typography
                    component="span"
                    noWrap
                    sx={{
                      fontFamily: fontFamilies.english,
                      fontSize: KslFontSizes.sm,
                      fontWeight: 500,
                      color: KslColors.textSecondary,
                    }}
                  >
                    {roman}
                  </Typography>
                )}
              </Box>
              {trailingIcon && (
                <Icon
                  icon={trailingIcon}
                  width={22}
                  aria-hidden
                  style={{
                    flexShrink: 0,
                    color: state === "incorrect" ? KslColors.error : KslColors.primary,
                  }}
                />
              )}
            </ExerciseOptionCard>
          );
        })}
      </Box>
    </Box>
  );
}

export default memo(ExerciseMultipleChoice);
