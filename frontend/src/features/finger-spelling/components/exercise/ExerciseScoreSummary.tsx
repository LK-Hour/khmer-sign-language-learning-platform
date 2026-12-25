"use client";

import { useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Icon } from "@iconify/react";
import { KslColors, KslRadii, KslFontSizes } from "@/theme/theme";
import { fontFamilies } from "@/theme/fonts";
import { useTranslation } from "@/i18n/useTranslation";
import type {
  ExerciseAnswerResultData,
  ExerciseQuestionData,
  ExerciseSessionData,
} from "../../types/exercise";
import ExerciseMultipleChoice from "./ExerciseMultipleChoice";
import ExerciseTrueFalse from "./ExerciseTrueFalse";
import ExerciseMultipleAnswer from "./ExerciseMultipleAnswer";
import ExerciseMatching from "./ExerciseMatching";
import ExerciseActionButton from "./ExerciseActionButton";
import { EXERCISE_TYPE_META } from "./exerciseTypeMeta";

type Props = {
  session: ExerciseSessionData;
  unitId: number;
  unitTitle: string;
  onBackToList: () => void;
  onRetake?: () => void;
};

type Filter = "all" | "incorrect" | "correct";

const PASS_PERCENT = 60;
const TRACK = KslColors.track;
const ERROR_TINT = KslColors.errorLight;

/** Thin ring with the percentage in the middle. */
function ScoreRing({ pct, label }: { pct: number; label: string }) {
  const reduceMotion = useReducedMotion();
  const size = 136;
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;

  return (
    <Box sx={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={TRACK} strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={KslColors.primary}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: reduceMotion ? c * (1 - pct / 100) : c }}
          animate={{ strokeDashoffset: c * (1 - pct / 100) }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <Box
        sx={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Typography
          sx={{
            fontFamily: fontFamilies.english,
            fontWeight: 800,
            fontSize: 34,
            lineHeight: 1,
            color: KslColors.textPrimary,
            fontVariantNumeric: "tabular-nums",
            letterSpacing: "-0.02em",
          }}
        >
          {pct}%
        </Typography>
        <Typography sx={{ mt: 0.5, fontSize: KslFontSizes.xs, fontWeight: 600, color: KslColors.textSecondary }}>
          {label}
        </Typography>
      </Box>
    </Box>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography
        sx={{
          fontFamily: fontFamilies.english,
          fontWeight: 800,
          fontSize: KslFontSizes.lgPlus,
          lineHeight: 1.1,
          color: KslColors.textPrimary,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {value}
      </Typography>
      <Typography sx={{ fontSize: KslFontSizes.xsPlus, color: KslColors.textSecondary }}>{label}</Typography>
    </Box>
  );
}

function StatusMark({ correct }: { correct: boolean }) {
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        width: 28,
        height: 28,
        flexShrink: 0,
        borderRadius: "50%",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        bgcolor: correct ? KslColors.primaryLighter : ERROR_TINT,
        color: correct ? KslColors.primary : KslColors.error,
      }}
    >
      <Icon icon={correct ? "mdi:check-bold" : "mdi:close-thick"} width={14} />
    </Box>
  );
}

function ReviewBody({
  question,
  result,
}: {
  question: ExerciseQuestionData;
  result: ExerciseAnswerResultData | undefined;
}) {
  switch (question.exercise_type) {
    case "multiple_choice":
      return <ExerciseMultipleChoice question={question} selected={null} onSelect={() => {}} reviewResult={result} />;
    case "true_false":
      return <ExerciseTrueFalse question={question} selected={null} onSelect={() => {}} reviewResult={result} />;
    case "multiple_answer":
      return <ExerciseMultipleAnswer question={question} selected={[]} onToggle={() => {}} reviewResult={result} />;
    case "matching":
      return (
        <ExerciseMatching
          question={question}
          pairs={result?.matching_pairs ?? {}}
          onSetPairs={() => {}}
          reviewResult={result}
        />
      );
    default:
      return null;
  }
}

/**
 * Results screen shown after submitting: a quiet score card, then a
 * filterable list of questions that expand to show the marked answer.
 */
export default function ExerciseScoreSummary({ session, unitTitle, onBackToList, onRetake }: Props) {
  const { locale, t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const [filter, setFilter] = useState<Filter>("all");
  const [openIds, setOpenIds] = useState<Set<number>>(() => new Set());

  const pct = Math.round((session.score / Math.max(session.max_score, 1)) * 100);
  const passed = pct >= PASS_PERCENT;

  const resultById = new Map(session.per_question_results.map((r) => [r.exercise_id, r]));
  const rows = session.questions.map((q, index) => ({
    q,
    index,
    result: resultById.get(q.exercise_id),
    correct: resultById.get(q.exercise_id)?.is_correct === true,
  }));
  const correctCount = rows.filter((r) => r.correct).length;
  const incorrectCount = rows.length - correctCount;
  const visible = rows.filter((r) =>
    filter === "all" ? true : filter === "correct" ? r.correct : !r.correct
  );

  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: t("FINGER_SPELLING.EXERCISE.FILTER_ALL"), count: rows.length },
    { id: "incorrect", label: t("FINGER_SPELLING.EXERCISE.INCORRECT"), count: incorrectCount },
    { id: "correct", label: t("FINGER_SPELLING.EXERCISE.CORRECT"), count: correctCount },
  ];

  function toggle(id: number) {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const cardSx = {
    bgcolor: KslColors.surface,
    border: `1px solid ${KslColors.border}`,
    borderRadius: `${KslRadii.card + 4}px`,
  } as const;

  return (
    <Stack spacing={{ xs: 2.5, md: 3 }} sx={{ width: "100%", maxWidth: 880, mx: "auto", pb: 6 }}>
      {/* Score card */}
      <Box
        component={motion.section}
        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: "easeOut" }}
        sx={{ ...cardSx, p: { xs: 2.5, sm: 4 } }}
      >
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={{ xs: 2.5, sm: 4 }}
          sx={{ alignItems: { xs: "center", sm: "center" }, textAlign: { xs: "center", sm: "left" } }}
        >
          <ScoreRing pct={pct} label={t("FINGER_SPELLING.EXERCISE.SCORE")} />

          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography
              noWrap
              sx={{ fontSize: KslFontSizes.xsPlus, fontWeight: 600, color: KslColors.textSecondary, mb: 0.5 }}
            >
              {unitTitle}
            </Typography>
            <Typography
              component="h1"
              sx={{
                fontFamily: fontFamilies.sans,
                fontWeight: 800,
                fontSize: { xs: KslFontSizes.xl, md: 28 },
                lineHeight: 1.2,
                letterSpacing: "-0.02em",
                color: KslColors.textPrimary,
              }}
            >
              {passed
                ? t("FINGER_SPELLING.EXERCISE.COMPLETE_TITLE")
                : t("FINGER_SPELLING.EXERCISE.KEEP_PRACTICING")}
            </Typography>
            <Typography sx={{ mt: 0.75, fontSize: KslFontSizes.smPlus, color: KslColors.textSecondary, maxWidth: 460, mx: { xs: "auto", sm: 0 } }}>
              {passed
                ? t("FINGER_SPELLING.EXERCISE.RESULT_PASS_NOTE")
                : t("FINGER_SPELLING.EXERCISE.RESULT_FAIL_NOTE").replace("{{pass}}", String(PASS_PERCENT))}
            </Typography>

            <Stack
              direction="row"
              sx={{
                mt: 2.5,
                gap: { xs: 3, sm: 4 },
                justifyContent: { xs: "center", sm: "flex-start" },
              }}
            >
              <Stat value={correctCount} label={t("FINGER_SPELLING.EXERCISE.CORRECT")} />
              <Stat value={incorrectCount} label={t("FINGER_SPELLING.EXERCISE.INCORRECT")} />
              <Stat value={rows.length} label={t("FINGER_SPELLING.EXERCISE.QUESTIONS")} />
            </Stack>
          </Box>
        </Stack>

        <Box
          sx={{
            mt: { xs: 3, sm: 3.5 },
            pt: 2.5,
            borderTop: `1px solid ${KslColors.border}`,
            display: "flex",
            flexDirection: { xs: "column-reverse", sm: "row" },
            justifyContent: "flex-end",
            gap: 1.25,
          }}
        >
          <ExerciseActionButton startIcon="solar:arrow-left-linear" onClick={onBackToList}>
            {t("FINGER_SPELLING.EXERCISE.BACK_TO_EXERCISE_LIST")}
          </ExerciseActionButton>
          {onRetake && (
            <ExerciseActionButton variant="primary" startIcon="solar:restart-linear" onClick={onRetake}>
              {t("FINGER_SPELLING.EXERCISE.TRY_AGAIN")}
            </ExerciseActionButton>
          )}
        </Box>
      </Box>

      {/* Answer review */}
      <Box component="section" sx={{ ...cardSx, p: { xs: 2, sm: 3 } }}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1.5}
          sx={{ alignItems: { xs: "stretch", sm: "center" }, justifyContent: "space-between", mb: 2 }}
        >
          <Typography
            component="h2"
            sx={{ fontFamily: fontFamilies.sans, fontWeight: 800, fontSize: KslFontSizes.mdPlus, color: KslColors.textPrimary }}
          >
            {t("FINGER_SPELLING.EXERCISE.ANSWER_REVIEW")}
          </Typography>

          <Box
            role="tablist"
            sx={{
              display: "inline-grid",
              gridTemplateColumns: "repeat(3, auto)",
              p: 0.5,
              borderRadius: `${KslRadii.button}px`,
              bgcolor: KslColors.fillMuted,
              alignSelf: { xs: "flex-start", sm: "auto" },
            }}
          >
            {filters.map((f) => {
              const active = filter === f.id;
              return (
                <Box
                  key={f.id}
                  component="button"
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(f.id)}
                  sx={{
                    all: "unset",
                    cursor: "pointer",
                    px: 1.5,
                    py: 0.75,
                    borderRadius: `${KslRadii.button}px`,
                    fontSize: KslFontSizes.xsPlus,
                    fontWeight: 700,
                    whiteSpace: "nowrap",
                    color: active ? KslColors.primaryDark : KslColors.textSecondary,
                    bgcolor: active ? KslColors.surface : "transparent",
                    boxShadow: active ? "0 1px 3px rgba(20,40,76,0.12)" : "none",
                    transition: "background-color .15s ease, color .15s ease",
                    "&:focus-visible": { outline: `2px solid ${KslColors.secondary}`, outlineOffset: 2 },
                  }}
                >
                  {f.label}{" "}
                  <Box component="span" sx={{ fontWeight: 600, opacity: 0.7, fontVariantNumeric: "tabular-nums" }}>
                    {f.count}
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Stack>

        <Stack component="ol" sx={{ listStyle: "none", p: 0, m: 0 }}>
          {visible.map(({ q, index, result, correct }, i) => {
            const open = openIds.has(q.exercise_id);
            const meta = EXERCISE_TYPE_META[q.exercise_type];
            const panelId = `exercise-result-${q.exercise_id}`;
            return (
              <Box
                component="li"
                key={q.exercise_id}
                sx={{ borderTop: i === 0 ? "none" : `1px solid ${KslColors.border}` }}
              >
                <Box
                  component="button"
                  type="button"
                  aria-expanded={open}
                  aria-controls={panelId}
                  aria-label={t("FINGER_SPELLING.EXERCISE.SHOW_ANSWER").replace("{{n}}", String(index + 1))}
                  onClick={() => toggle(q.exercise_id)}
                  sx={{
                    all: "unset",
                    boxSizing: "border-box",
                    width: "100%",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 1.5,
                    py: 1.75,
                    px: 1,
                    borderRadius: `${KslRadii.card - 4}px`,
                    "&:hover": { bgcolor: KslColors.fillSubtle },
                    "&:focus-visible": { outline: `2px solid ${KslColors.secondary}`, outlineOffset: -2 },
                  }}
                >
                  <StatusMark correct={correct} />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography
                      sx={{
                        fontWeight: 600,
                        fontSize: KslFontSizes.smPlus,
                        color: KslColors.textPrimary,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {locale === "kh" ? q.question_kh : q.question_en}
                    </Typography>
                    <Typography sx={{ fontSize: KslFontSizes.xsPlus, color: KslColors.textSecondary }}>
                      {t("FINGER_SPELLING.EXERCISE.QUESTION_LABEL").replace("{{n}}", String(index + 1))} · {t(meta.labelKey)}
                    </Typography>
                  </Box>
                  <Typography
                    component="span"
                    sx={{
                      display: { xs: "none", sm: "inline" },
                      fontSize: KslFontSizes.xsPlus,
                      fontWeight: 700,
                      color: correct ? KslColors.primaryDark : KslColors.error,
                    }}
                  >
                    {correct ? t("FINGER_SPELLING.EXERCISE.CORRECT") : t("FINGER_SPELLING.EXERCISE.INCORRECT")}
                  </Typography>
                  <Box
                    component="span"
                    aria-hidden
                    sx={{
                      display: "inline-flex",
                      color: KslColors.textSecondary,
                      transition: "transform .2s ease",
                      transform: open ? "rotate(180deg)" : "none",
                    }}
                  >
                    <Icon icon="solar:alt-arrow-down-linear" width={20} />
                  </Box>
                </Box>

                <AnimatePresence initial={false}>
                  {open && (
                    <Box
                      component={motion.div}
                      id={panelId}
                      key="panel"
                      initial={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                      animate={reduceMotion ? { opacity: 1 } : { height: "auto", opacity: 1 }}
                      exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: "easeOut" }}
                      sx={{ overflow: "hidden" }}
                    >
                      <Box sx={{ px: { xs: 0, sm: 1 }, pt: 0.5, pb: 2.5 }}>
                        <ReviewBody question={q} result={result} />
                      </Box>
                    </Box>
                  )}
                </AnimatePresence>
              </Box>
            );
          })}
        </Stack>
      </Box>
    </Stack>
  );
}
