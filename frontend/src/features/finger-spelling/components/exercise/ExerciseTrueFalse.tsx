"use client";

import { memo, useEffect } from "react";
import { Box, Typography } from "@mui/material";
import { Icon } from "@iconify/react";
import { KslColors, KslFontSizes } from "@/theme/theme";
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
  /** Listen for T / F key presses (only for the question on screen). */
  keyboardShortcuts?: boolean;
};

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

function ExerciseTrueFalse({
  question,
  selected,
  onSelect,
  reviewResult,
  keyboardShortcuts = false,
}: Props) {
  const { t, locale } = useTranslation();
  const isReview = reviewResult != null;

  const trueOption = question.options.find((o) => o.option_text_en === "True");
  const falseOption = question.options.find((o) => o.option_text_en !== "True");

  useEffect(() => {
    if (!keyboardShortcuts || isReview) return;
    function onKey(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || isTypingTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === "t" && trueOption) onSelect(trueOption.id);
      else if (key === "f" && falseOption) onSelect(falseOption.id);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keyboardShortcuts, isReview, trueOption, falseOption, onSelect]);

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
        <Box sx={{ width: "100%", maxWidth: { xs: "100%", sm: 440, md: 480 } }}>
          <ExerciseSignMedia
            url={question.media_url}
            alt={t("A11Y.SIGN")}
            size="fluid"
            radius={16}
            elevated={false}
          />
        </Box>
      )}

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gap: 1.5,
          width: "100%",
          maxWidth: 560,
        }}
      >
        {question.options.map((opt) => {
          const state = optionState(opt.id);
          const isTrue = opt.option_text_en === "True";
          const fallback = isTrue ? t("A11Y.TRUE") : t("A11Y.FALSE");
          const en = opt.option_text_en || fallback;
          const kh = opt.option_text_kh || fallback;
          const main = locale === "kh" ? kh : en;
          const sub = locale === "kh" ? en : kh;
          const highlighted = state !== "neutral";
          const iconColor =
            state === "incorrect"
              ? KslColors.error
              : highlighted
                ? KslColors.primary
                : isTrue
                  ? KslColors.primary
                  : KslColors.textSecondary;

          return (
            <ExerciseOptionCard
              key={opt.id}
              state={state}
              interactive={!isReview}
              onClick={() => onSelect(opt.id)}
              ariaLabel={main}
              sx={{
                flexDirection: "column",
                gap: 0.75,
                minHeight: { xs: 112, sm: 120 },
                py: 2,
              }}
            >
              <Icon
                icon={isTrue ? "solar:check-circle-bold" : "solar:close-circle-bold"}
                width={34}
                aria-hidden
                style={{ color: iconColor, opacity: highlighted ? 1 : 0.85 }}
              />
              <Typography
                component="span"
                sx={{
                  fontFamily: locale === "kh" ? fontFamilies.khmer : fontFamilies.english,
                  fontWeight: 800,
                  fontSize: KslFontSizes.mdPlus,
                  lineHeight: 1.3,
                  color: KslColors.textPrimary,
                }}
              >
                {main}
              </Typography>
              {sub !== main && (
                <Typography
                  component="span"
                  sx={{
                    fontFamily: locale === "kh" ? fontFamilies.english : fontFamilies.khmer,
                    fontWeight: 600,
                    fontSize: KslFontSizes.xsPlus,
                    lineHeight: 1.3,
                    color: KslColors.textSecondary,
                  }}
                >
                  {sub}
                </Typography>
              )}
            </ExerciseOptionCard>
          );
        })}
      </Box>

      {keyboardShortcuts && !isReview && (
        <Box
          sx={{
            display: "none",
            alignItems: "center",
            gap: 0.75,
            color: KslColors.textSecondary,
            fontSize: KslFontSizes.xsPlus,
            fontWeight: 600,
            "@media (hover: hover) and (pointer: fine)": { display: "inline-flex" },
          }}
        >
          <Icon icon="solar:keyboard-linear" width={16} aria-hidden />
          {t("FINGER_SPELLING.EXERCISE.PRESS_T_OR_F")}
        </Box>
      )}
    </Box>
  );
}

export default memo(ExerciseTrueFalse);
