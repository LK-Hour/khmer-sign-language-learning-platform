"use client";

import { Box, Stack, Typography } from "@mui/material";
import { motion } from "framer-motion";
import { Icon } from "@iconify/react";
import { KslColors, KslRadii, KslFontSizes } from "@/theme/theme";
import { fontFamilies } from "@/theme/fonts";
import { useTranslation } from "@/i18n/useTranslation";
import type { ExerciseQuestionData } from "../../types/exercise";
import ExerciseActionButton from "./ExerciseActionButton";
import ExerciseSignMedia from "./ExerciseSignMedia";
import { EXERCISE_TYPE_META } from "./exerciseTypeMeta";
import { OPTION_LETTERS } from "./ExerciseMultipleChoice";

export type ExerciseAnswerState = {
  selectedOptionIds: number[];
  matchingPairs: Record<string, number>;
};

type Props = {
  questions: ExerciseQuestionData[];
  answers: Record<number, ExerciseAnswerState>;
  answeredFlags: Record<number, boolean>;
  onEdit: (index: number) => void;
  onBack: () => void;
  onSubmit: () => void;
  isSubmitting: boolean;
  submitError: string | null;
};

/** Unanswered rows stay neutral: a dashed outline instead of a warning colour. */
const PENDING = { bg: KslColors.fillSubtle, border: KslColors.borderStrong, fg: KslColors.textSecondary };

function StatChip({ label, bg, fg, dot }: { label: string; bg: string; fg: string; dot?: string }) {
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.75,
        px: 1.5,
        py: 0.625,
        borderRadius: `${KslRadii.button}px`,
        bgcolor: bg,
        color: fg,
        fontWeight: 700,
        fontSize: KslFontSizes.xsPlus,
      }}
    >
      {dot && <Box component="span" sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: dot }} />}
      {label}
    </Box>
  );
}

export default function ExerciseReviewPanel({
  questions,
  answers,
  answeredFlags,
  onEdit,
  onBack,
  onSubmit,
  isSubmitting,
  submitError,
}: Props) {
  const { t, locale } = useTranslation();
  const answeredCount = questions.filter((q) => answeredFlags[q.exercise_id]).length;
  const unanswered = questions.length - answeredCount;
  const allAnswered = unanswered === 0 && questions.length > 0;

  function answerSummary(q: ExerciseQuestionData): string {
    const ans = answers[q.exercise_id];
    if (!ans) return "";
    if (q.exercise_type === "matching") {
      return t("FINGER_SPELLING.EXERCISE.MATCHED_OF")
        .replace("{{count}}", String(Object.keys(ans.matchingPairs).length))
        .replace("{{total}}", String(q.options.length));
    }
    return q.options
      .map((opt, index) => ({ opt, index }))
      .filter(({ opt }) => ans.selectedOptionIds.includes(opt.id))
      .map(({ opt, index }) => {
        if (q.exercise_type === "true_false") {
          return (locale === "kh" ? opt.option_text_kh : opt.option_text_en) ||
            opt.option_text_en ||
            "";
        }
        return opt.option_text_kh || opt.option_text_en || OPTION_LETTERS[index] || "";
      })
      .join(", ");
  }

  return (
    <Box
      component={motion.section}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      sx={{
        bgcolor: KslColors.surface,
        border: `1px solid ${KslColors.border}`,
        borderRadius: `${KslRadii.card + 4}px`,
        p: { xs: 2, sm: 3, md: 4 },
      }}
    >
      <Typography
        component="h2"
        sx={{
          fontFamily: fontFamilies.sans,
          fontWeight: 800,
          fontSize: { xs: KslFontSizes.lgPlus, md: 26 },
          color: KslColors.textPrimary,
          letterSpacing: "-0.02em",
        }}
      >
        {t("FINGER_SPELLING.EXERCISE.REVIEW_TITLE")}
      </Typography>
      <Typography sx={{ mt: 0.5, fontSize: KslFontSizes.smPlus, color: KslColors.textSecondary }}>
        {t("FINGER_SPELLING.EXERCISE.REVIEW_SUBTITLE")}
      </Typography>

      <Stack direction="row" sx={{ mt: 2, gap: 1, flexWrap: "wrap" }}>
        <StatChip
          label={t("FINGER_SPELLING.EXERCISE.ANSWERED_N").replace("{{count}}", String(answeredCount))}
          bg={KslColors.primaryLight}
          fg={KslColors.primaryDark}
          dot={KslColors.primary}
        />
        {unanswered > 0 && (
          <StatChip
            label={t("FINGER_SPELLING.EXERCISE.UNANSWERED_N").replace("{{count}}", String(unanswered))}
            bg={PENDING.bg}
            fg={PENDING.fg}
            dot={PENDING.border}
          />
        )}
        <StatChip
          label={t("FINGER_SPELLING.EXERCISE.TOTAL_N").replace("{{count}}", String(questions.length))}
          bg={KslColors.fill}
          fg={KslColors.textSecondary}
        />
      </Stack>

      <Stack component="ol" spacing={1.25} sx={{ listStyle: "none", p: 0, m: 0, mt: 2.5 }}>
        {questions.map((q, index) => {
          const done = answeredFlags[q.exercise_id];
          const meta = EXERCISE_TYPE_META[q.exercise_type];
          const thumb = q.media_url ?? q.options.find((o) => o.media_url)?.media_url ?? null;
          const summary = done ? answerSummary(q) : "";

          return (
            <Box
              component="li"
              key={q.exercise_id}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: { xs: 1.25, sm: 1.75 },
                p: { xs: 1.25, sm: 1.5 },
                borderRadius: `${KslRadii.card - 2}px`,
                border: `1.5px ${done ? "solid" : "dashed"} ${done ? KslColors.border : PENDING.border}`,
                bgcolor: done ? KslColors.surface : PENDING.bg,
              }}
            >
              <Box
                aria-hidden
                sx={{
                  width: 30,
                  height: 30,
                  flexShrink: 0,
                  borderRadius: "50%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  bgcolor: done ? KslColors.primaryLight : "transparent",
                  border: done ? "none" : `1.5px dashed ${PENDING.border}`,
                  color: done ? KslColors.primaryDark : PENDING.fg,
                  fontWeight: 800,
                  fontSize: KslFontSizes.xsPlus,
                  fontFamily: fontFamilies.english,
                }}
              >
                {index + 1}
              </Box>
              <Box sx={{ width: 52, flexShrink: 0, display: { xs: "none", sm: "block" } }}>
                <ExerciseSignMedia url={thumb} alt="" size="fluid" radius={8} elevated={false} />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                  sx={{
                    fontWeight: 700,
                    fontSize: KslFontSizes.smPlus,
                    color: KslColors.textPrimary,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                  }}
                >
                  {locale === "kh" ? q.question_kh : q.question_en}
                </Typography>
                <Box
                  sx={{
                    mt: 0.25,
                    display: "flex",
                    alignItems: "center",
                    flexWrap: "wrap",
                    columnGap: 1,
                    rowGap: 0.25,
                    fontSize: KslFontSizes.xsPlus,
                    color: KslColors.textSecondary,
                  }}
                >
                  <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
                    <Icon icon={meta.icon} width={14} style={{ color: meta.fg }} aria-hidden />
                    {t(meta.labelKey)}
                  </Box>
                  <Box component="span" aria-hidden>·</Box>
                  {done ? (
                    <Box component="span">
                      {t("FINGER_SPELLING.EXERCISE.YOUR_ANSWER")}:{" "}
                      <Box
                        component="span"
                        sx={{ fontWeight: 700, color: KslColors.primaryDark, fontFamily: fontFamilies.sans }}
                      >
                        {summary}
                      </Box>
                    </Box>
                  ) : (
                    <Box component="span" sx={{ fontWeight: 700, color: PENDING.fg }}>
                      {t("FINGER_SPELLING.EXERCISE.NOT_ANSWERED")}
                    </Box>
                  )}
                </Box>
              </Box>
              <ExerciseActionButton
                size="sm"
                variant={done ? "outline" : "primary"}
                startIcon={done ? "solar:pen-linear" : undefined}
                onClick={() => onEdit(index)}
              >
                {done ? t("FINGER_SPELLING.EXERCISE.EDIT") : t("FINGER_SPELLING.EXERCISE.ANSWER_NOW")}
              </ExerciseActionButton>
            </Box>
          );
        })}
      </Stack>

      <Box
        sx={{
          mt: 3,
          pt: 2.5,
          borderTop: `1px solid ${KslColors.border}`,
          display: "flex",
          flexDirection: { xs: "column-reverse", sm: "row" },
          alignItems: { xs: "stretch", sm: "center" },
          justifyContent: "space-between",
          gap: 1.5,
        }}
      >
        <ExerciseActionButton startIcon="solar:arrow-left-linear" onClick={onBack}>
          {t("FINGER_SPELLING.EXERCISE.BACK_TO_QUESTIONS")}
        </ExerciseActionButton>
        <ExerciseActionButton
          variant="primary"
          endIcon="solar:check-circle-bold"
          onClick={onSubmit}
          disabled={!allAnswered}
          loading={isSubmitting}
          sx={{ minWidth: { sm: 200 } }}
        >
          {t("FINGER_SPELLING.EXERCISE.SUBMIT")}
        </ExerciseActionButton>
      </Box>

      <Typography
        role={submitError ? "alert" : undefined}
        sx={{
          mt: 1.5,
          textAlign: { xs: "center", sm: "right" },
          fontSize: KslFontSizes.xsPlus,
          fontWeight: submitError ? 600 : 400,
          color: submitError ? KslColors.error : KslColors.textSecondary,
        }}
      >
        {submitError ??
          (allAnswered
            ? t("FINGER_SPELLING.EXERCISE.RETAKE_NOTE")
            : t("FINGER_SPELLING.EXERCISE.ANSWER_ALL_TO_SUBMIT"))}
      </Typography>
    </Box>
  );
}
