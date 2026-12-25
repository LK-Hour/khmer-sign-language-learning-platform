"use client";

import { memo } from "react";
import { Box } from "@mui/material";
import { KslColors, KslRadii } from "@/theme/theme";
import { useTranslation } from "@/i18n/useTranslation";

type Props = {
  /** One flag per question, in display order. */
  answered: boolean[];
  /** Index of the question on screen, or null on the review step. */
  currentIndex: number | null;
  onSelect: (index: number) => void;
};

/**
 * Segmented progress bar (one pill per question), the same on every
 * breakpoint. Answered = filled green, current = light green with a green
 * outline, not yet answered = grey. Each segment jumps to its question.
 */
function ExerciseProgressBar({ answered, currentIndex, onSelect }: Props) {
  const { t } = useTranslation();

  return (
    <Box
      role="group"
      aria-label={t("FINGER_SPELLING.EXERCISE.QUESTIONS")}
      sx={{
        display: "grid",
        gridTemplateColumns: `repeat(${Math.max(answered.length, 1)}, minmax(0, 1fr))`,
        columnGap: { xs: 0.75, md: 1 },
      }}
    >
      {answered.map((done, index) => {
        const isCurrent = index === currentIndex;
        const label = t(done ? "A11Y.QUESTION_N_ANSWERED" : "A11Y.QUESTION_N").replace(
          "{n}",
          String(index + 1)
        );
        return (
          <Box
            key={index}
            component="button"
            type="button"
            onClick={() => onSelect(index)}
            aria-label={label}
            aria-current={isCurrent ? "step" : undefined}
            sx={{
              // Tall transparent hit area around a thin bar.
              position: "relative",
              height: 20,
              p: 0,
              border: 0,
              bgcolor: "transparent",
              cursor: "pointer",
              outline: "none",
              WebkitTapHighlightColor: "transparent",
              "&::before": {
                content: '""',
                position: "absolute",
                left: 0,
                right: 0,
                top: "50%",
                height: { xs: 8, md: 10 },
                transform: "translateY(-50%)",
                borderRadius: `${KslRadii.button}px`,
                boxSizing: "border-box",
                bgcolor: done
                  ? KslColors.primary
                  : isCurrent
                    ? KslColors.primaryLight
                    : KslColors.track,
                border: isCurrent
                  ? `2px solid ${done ? KslColors.primaryDark : KslColors.primary}`
                  : "none",
                transition: "background-color 0.2s ease, height 0.15s ease",
              },
              "@media (hover: hover) and (pointer: fine)": {
                "&:hover::before": {
                  bgcolor: done ? KslColors.primaryDark : KslColors.primaryLight,
                },
              },
              "&:focus-visible::before": {
                outline: `2px solid ${KslColors.secondary}`,
                outlineOffset: 2,
              },
              "@media (prefers-reduced-motion: reduce)": {
                "&::before": { transition: "none" },
              },
            }}
          />
        );
      })}
    </Box>
  );
}

export default memo(ExerciseProgressBar);
