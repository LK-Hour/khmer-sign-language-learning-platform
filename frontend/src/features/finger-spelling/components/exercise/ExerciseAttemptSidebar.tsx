"use client";

import { memo } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { Icon } from "@iconify/react";
import { KslColors, KslRadii, KslFontSizes } from "@/theme/theme";
import { fontFamilies } from "@/theme/fonts";
import { useTranslation } from "@/i18n/useTranslation";
import type { ExerciseQuestionData } from "../../types/exercise";
import ExerciseActionButton from "./ExerciseActionButton";
import { EXERCISE_TYPE_META, EXERCISE_TYPE_ORDER } from "./exerciseTypeMeta";

type Props = {
  questions: ExerciseQuestionData[];
  answeredFlags: Record<number, boolean>;
  currentIndex: number | null;
  onSelect: (index: number) => void;
  onReview: () => void;
};

const cardSx = {
  bgcolor: KslColors.surface,
  border: `1px solid ${KslColors.border}`,
  borderRadius: `${KslRadii.card + 4}px`,
  p: 2.5,
} as const;

function LegendDot({ variant }: { variant: "answered" | "current" | "todo" }) {
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        width: 10,
        height: 10,
        borderRadius: "50%",
        boxSizing: "border-box",
        bgcolor:
          variant === "answered"
            ? KslColors.primary
            : variant === "current"
              ? KslColors.primaryLight
              : KslColors.surface,
        border:
          variant === "answered"
            ? "none"
            : `1.5px solid ${variant === "current" ? KslColors.primary : KslColors.border}`,
      }}
    />
  );
}

/** Desktop-only (lg+) companion panel next to the question card. */
function ExerciseAttemptSidebar({
  questions,
  answeredFlags,
  currentIndex,
  onSelect,
  onReview,
}: Props) {
  const { t } = useTranslation();
  const answered = questions.filter((q) => answeredFlags[q.exercise_id]).length;
  const remaining = questions.length - answered;
  const typeCounts = EXERCISE_TYPE_ORDER.map((type) => ({
    type,
    count: questions.filter((q) => q.exercise_type === type).length,
  })).filter((row) => row.count > 0);

  return (
    <Stack spacing={2}>
      <Box sx={cardSx}>
        <Stack direction="row" sx={{ alignItems: "baseline", justifyContent: "space-between", mb: 2 }}>
          <Typography sx={{ fontWeight: 800, fontSize: KslFontSizes.md, color: KslColors.textPrimary }}>
            {t("FINGER_SPELLING.EXERCISE.QUESTIONS")}
          </Typography>
          <Typography sx={{ fontSize: KslFontSizes.xsPlus, color: KslColors.textSecondary }}>
            {t("FINGER_SPELLING.EXERCISE.TOTAL_N").replace("{{count}}", String(questions.length))}
          </Typography>
        </Stack>

        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 1 }}>
          {questions.map((q, index) => {
            const done = answeredFlags[q.exercise_id];
            const isCurrent = index === currentIndex;
            return (
              <Box
                key={q.exercise_id}
                component="button"
                type="button"
                onClick={() => onSelect(index)}
                aria-current={isCurrent ? "step" : undefined}
                aria-label={t(done ? "A11Y.QUESTION_N_ANSWERED" : "A11Y.QUESTION_N").replace(
                  "{n}",
                  String(index + 1)
                )}
                sx={{
                  justifySelf: "center",
                  width: 40,
                  height: 40,
                  borderRadius: "50%",
                  boxSizing: "border-box",
                  border: `2px solid ${
                    isCurrent ? (done ? KslColors.primaryDark : KslColors.primary) : done ? KslColors.primary : KslColors.border
                  }`,
                  bgcolor: done ? KslColors.primary : isCurrent ? KslColors.primaryLight : KslColors.surface,
                  color: done ? KslColors.surface : isCurrent ? KslColors.primaryDark : KslColors.textSecondary,
                  boxShadow: isCurrent ? "0 0 0 3px rgba(31, 159, 111, 0.18)" : "none",
                  fontFamily: fontFamilies.english,
                  fontWeight: 800,
                  fontSize: KslFontSizes.sm,
                  cursor: "pointer",
                  outline: "none",
                  transition: "background-color 0.12s ease, border-color 0.12s ease, transform 0.08s ease",
                  "&:hover": { borderColor: KslColors.primary },
                  "&:active": { transform: "scale(0.94)" },
                  "&:focus-visible": { outline: `2px solid ${KslColors.secondary}`, outlineOffset: 2 },
                }}
              >
                {index + 1}
              </Box>
            );
          })}
        </Box>

        <Stack
          direction="row"
          sx={{ mt: 2, gap: 1.5, flexWrap: "wrap", fontSize: KslFontSizes.xs, color: KslColors.textSecondary }}
        >
          {(
            [
              ["answered", "FINGER_SPELLING.EXERCISE.ANSWERED_N"],
              ["current", "FINGER_SPELLING.EXERCISE.CURRENT"],
              ["todo", "FINGER_SPELLING.EXERCISE.NOT_ANSWERED"],
            ] as const
          ).map(([variant, key]) => (
            <Stack key={variant} direction="row" sx={{ alignItems: "center", gap: 0.75 }}>
              <LegendDot variant={variant} />
              {variant === "answered"
                ? t(key).replace("{{count}}", String(answered))
                : t(key)}
            </Stack>
          ))}
        </Stack>
      </Box>

      {typeCounts.length > 0 && (
        <Box sx={cardSx}>
          <Typography sx={{ fontWeight: 800, fontSize: KslFontSizes.md, color: KslColors.textPrimary, mb: 1.5 }}>
            {t("FINGER_SPELLING.EXERCISE.QUESTION_TYPES")}
          </Typography>
          <Stack spacing={1.25}>
            {typeCounts.map(({ type, count }) => {
              const meta = EXERCISE_TYPE_META[type];
              return (
                <Stack key={type} direction="row" sx={{ alignItems: "center", gap: 1.25 }}>
                  <Box
                    sx={{
                      width: 30,
                      height: 30,
                      borderRadius: "9px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      bgcolor: meta.bg,
                      color: meta.fg,
                      flexShrink: 0,
                    }}
                  >
                    <Icon icon={meta.icon} width={17} aria-hidden />
                  </Box>
                  <Typography sx={{ flex: 1, fontSize: KslFontSizes.sm, fontWeight: 600, color: KslColors.textPrimary }}>
                    {t(meta.labelKey)}
                  </Typography>
                  <Typography sx={{ fontSize: KslFontSizes.sm, fontWeight: 800, color: KslColors.textSecondary }}>
                    {count}
                  </Typography>
                </Stack>
              );
            })}
          </Stack>
        </Box>
      )}

      <Box>
        <ExerciseActionButton
          variant={remaining === 0 ? "primary" : "outline"}
          endIcon="solar:clipboard-check-bold"
          onClick={onReview}
          fullWidth
        >
          {t("FINGER_SPELLING.EXERCISE.REVIEW_AND_SUBMIT")}
        </ExerciseActionButton>
        <Typography sx={{ mt: 1, textAlign: "center", fontSize: KslFontSizes.xs, color: KslColors.textSecondary }}>
          {remaining === 0
            ? t("FINGER_SPELLING.EXERCISE.READY_TO_SUBMIT")
            : t("FINGER_SPELLING.EXERCISE.ANSWER_ALL_TO_SUBMIT")}
        </Typography>
      </Box>
    </Stack>
  );
}

export default memo(ExerciseAttemptSidebar);
