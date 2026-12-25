"use client";

import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Box, Stack, Typography } from "@mui/material";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ROUTES } from "@/constants/routes";
import { MAIN_HEADER_HEIGHT } from "@/components/layout/header-nav";
import { KslColors, KslRadii, KslFontSizes } from "@/theme/theme";
import { fontFamilies } from "@/theme/fonts";
import { useTranslation } from "@/i18n/useTranslation";
import ConfirmDialog from "@/features/admin/components/shared/ConfirmDialog";
import { submitFsExercise, submitFsGuestExercise } from "../../api/curriculum";
import type { ExerciseSessionData, ExerciseAnswerSubmit } from "../../types/exercise";
import ExerciseMultipleChoice from "./ExerciseMultipleChoice";
import ExerciseTrueFalse from "./ExerciseTrueFalse";
import ExerciseMultipleAnswer from "./ExerciseMultipleAnswer";
import ExerciseMatching from "./ExerciseMatching";
import ExerciseScoreSummary from "./ExerciseScoreSummary";
import ExerciseActionButton from "./ExerciseActionButton";
import ExerciseProgressBar from "./ExerciseProgressBar";
import ExerciseAttemptSidebar from "./ExerciseAttemptSidebar";
import ExerciseReviewPanel, { type ExerciseAnswerState } from "./ExerciseReviewPanel";
import { ExerciseTypeBadge } from "./exerciseTypeMeta";

type Props = {
  session: ExerciseSessionData;
  unitId: number;
  unitTitle: string;
  isGuest?: boolean;
  onGuestCompleted?: (result: ExerciseSessionData) => void;
  onRetake?: () => void;
};

type AnswerState = ExerciseAnswerState;

/** Approximate height of the sticky exercise header, for sticky offsets. */
const EXERCISE_HEADER_HEIGHT = 112;

const EMPTY_PAIRS: Record<string, number> = {};
const EMPTY_IDS: number[] = [];

export default function ExerciseAttemptView({
  session,
  unitId,
  unitTitle,
  isGuest = false,
  onGuestCompleted,
  onRetake,
}: Props) {
  const router = useRouter();
  const { locale, t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [step, setStep] = useState<"question" | "review">("question");

  const [answers, setAnswers] = useState<Record<number, AnswerState>>(() => {
    const init: Record<number, AnswerState> = {};
    for (const q of session.questions) {
      init[q.exercise_id] = { selectedOptionIds: [], matchingPairs: {} };
    }
    return init;
  });
  const [submittedSession, setSubmittedSession] = useState<ExerciseSessionData | null>(
    null
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);

  const questions = session.questions;

  const isAnswered = useCallback(
    (q: (typeof questions)[number], ans: AnswerState | undefined) => {
      if (!ans) return false;
      if (q.exercise_type === "matching") {
        return Object.keys(ans.matchingPairs).length === q.options.length;
      }
      if (q.exercise_type === "multiple_answer") {
        const required = q.required_selection_count;
        if (required != null && required > 0) {
          return ans.selectedOptionIds.length === required;
        }
        return ans.selectedOptionIds.length > 0;
      }
      return ans.selectedOptionIds.length === 1;
    },
    []
  );

  const answeredFlags = useMemo(() => {
    const flags: Record<number, boolean> = {};
    for (const q of questions) {
      flags[q.exercise_id] = isAnswered(q, answers[q.exercise_id]);
    }
    return flags;
  }, [answers, isAnswered, questions]);

  const totalAnswered = useMemo(
    () => questions.reduce((n, q) => n + (answeredFlags[q.exercise_id] ? 1 : 0), 0),
    [answeredFlags, questions]
  );
  const allAnswered = totalAnswered === questions.length && questions.length > 0;

  const selectOption = useCallback((exerciseId: number, optionId: number) => {
    setAnswers((prev) => ({
      ...prev,
      [exerciseId]: {
        ...prev[exerciseId],
        selectedOptionIds: [optionId],
      },
    }));
  }, []);

  const toggleOptionId = useCallback(
    (exerciseId: number, optId: number, maxSelections?: number | null) => {
      setAnswers((prev) => {
        const cur = prev[exerciseId]?.selectedOptionIds ?? [];
        if (cur.includes(optId)) {
          return {
            ...prev,
            [exerciseId]: {
              ...prev[exerciseId],
              selectedOptionIds: cur.filter((id) => id !== optId),
            },
          };
        }
        if (maxSelections != null && cur.length >= maxSelections) {
          return prev;
        }
        return {
          ...prev,
          [exerciseId]: {
            ...prev[exerciseId],
            selectedOptionIds: [...cur, optId],
          },
        };
      });
    },
    []
  );

  const setMatchingPairs = useCallback(
    (exerciseId: number, pairs: Record<string, number>) => {
      setAnswers((prev) => ({
        ...prev,
        [exerciseId]: { ...prev[exerciseId], matchingPairs: pairs },
      }));
    },
    []
  );

  const matchingHandlers = useMemo(() => {
    const map = new Map<number, (pairs: Record<string, number>) => void>();
    for (const q of questions) {
      if (q.exercise_type !== "matching") continue;
      const exerciseId = q.exercise_id;
      map.set(exerciseId, (pairs) => setMatchingPairs(exerciseId, pairs));
    }
    return map;
  }, [questions, setMatchingPairs]);

  const selectHandlers = useMemo(() => {
    const map = new Map<number, (optionId: number) => void>();
    for (const q of questions) {
      if (
        q.exercise_type !== "multiple_choice" &&
        q.exercise_type !== "true_false"
      ) {
        continue;
      }
      const exerciseId = q.exercise_id;
      map.set(exerciseId, (optionId) => selectOption(exerciseId, optionId));
    }
    return map;
  }, [questions, selectOption]);

  const toggleHandlers = useMemo(() => {
    const map = new Map<number, (optionId: number) => void>();
    for (const q of questions) {
      if (q.exercise_type !== "multiple_answer") continue;
      const exerciseId = q.exercise_id;
      const max = q.required_selection_count;
      map.set(exerciseId, (optionId) => toggleOptionId(exerciseId, optionId, max));
    }
    return map;
  }, [questions, toggleOptionId]);

  const answeredList = useMemo(
    () => questions.map((q) => Boolean(answeredFlags[q.exercise_id])),
    [answeredFlags, questions]
  );

  // Bring the top of the card back into view when the question changes.
  const scrollKey = step === "review" ? "review" : currentIndex;
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const el = contentRef.current;
    if (!el) return;
    const target =
      el.getBoundingClientRect().top +
      window.scrollY -
      MAIN_HEADER_HEIGHT -
      EXERCISE_HEADER_HEIGHT -
      16;
    if (window.scrollY > target) {
      window.scrollTo({ top: Math.max(target, 0), behavior: reduceMotion ? "auto" : "smooth" });
    }
  }, [scrollKey, reduceMotion]);

  const goToQuestion = useCallback(
    (index: number) => {
      setCurrentIndex(Math.min(Math.max(index, 0), questions.length - 1));
      setStep("question");
    },
    [questions.length]
  );

  const openReview = useCallback(() => setStep("review"), []);

  function requestExit() {
    setExitConfirmOpen(true);
  }

  function confirmExit() {
    setExitConfirmOpen(false);
    router.push(ROUTES.fingerSpelling.exercises);
  }

  async function handleSubmit() {
    if (!allAnswered || isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const submitAnswers: ExerciseAnswerSubmit[] = questions.map((q) => {
        const ans = answers[q.exercise_id];
        return {
          exercise_id: q.exercise_id,
          selected_option_ids: ans?.selectedOptionIds ?? [],
          matching_pairs:
            q.exercise_type === "matching" && Object.keys(ans?.matchingPairs ?? {}).length > 0
              ? ans.matchingPairs
              : null,
        };
      });
      const questionIds = questions.map((q) => q.exercise_id);
      const payload = {
        attempt_id: session.attempt_id,
        question_ids: questionIds,
        answers: submitAnswers,
      };
      const result = isGuest
        ? await submitFsGuestExercise(unitId, payload)
        : await submitFsExercise(unitId, payload);
      if (isGuest) {
        onGuestCompleted?.(result);
      }
      setSubmittedSession(result);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setSubmitError(t("FINGER_SPELLING.EXERCISE.SUBMIT_ERROR"));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (submittedSession) {
    return (
      <ExerciseScoreSummary
        session={submittedSession}
        unitId={unitId}
        unitTitle={unitTitle}
        onBackToList={() => router.push(ROUTES.fingerSpelling.exercises)}
        onRetake={onRetake}
      />
    );
  }

  const isReview = step === "review";
  const question = questions[currentIndex];
  const isLast = currentIndex === questions.length - 1;
  const answer = question ? answers[question.exercise_id] : undefined;
  const selectedIds = answer?.selectedOptionIds ?? EMPTY_IDS;
  const pairs = answer?.matchingPairs ?? EMPTY_PAIRS;
  const slide = reduceMotion ? 0 : 16;

  return (
    <Box sx={{ position: "relative", pb: 4 }}>
      <ConfirmDialog
        open={exitConfirmOpen}
        onClose={() => setExitConfirmOpen(false)}
        onConfirm={confirmExit}
        title={t("FINGER_SPELLING.EXERCISE.EXIT_CONFIRM_TITLE")}
        message={t("FINGER_SPELLING.EXERCISE.EXIT_CONFIRM_MESSAGE")}
        confirmLabel={t("FINGER_SPELLING.EXERCISE.EXIT_CONFIRM")}
        cancelLabel={t("FINGER_SPELLING.EXERCISE.EXIT_STAY")}
      />

      {/* Sticky header: back, title, answered count, segmented progress */}
      <Box
        component={motion.header}
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        sx={{
          position: "sticky",
          top: { xs: MAIN_HEADER_HEIGHT, md: MAIN_HEADER_HEIGHT + 8 },
          zIndex: 20,
          mx: { xs: -2, md: 0 },
          mb: { xs: 2, md: 3 },
          px: { xs: 2, md: 2.5 },
          pt: 1.5,
          pb: 1,
          bgcolor: "rgba(255,255,255,0.96)",
          backdropFilter: "blur(16px)",
          WebkitBackdropFilter: "blur(16px)",
          border: { xs: 0, md: `1px solid ${KslColors.border}` },
          borderBottom: `1px solid ${KslColors.border}`,
          borderRadius: { xs: 0, md: `${KslRadii.card + 4}px` },
          boxShadow: "0 8px 28px rgba(20, 40, 76, 0.06)",
        }}
      >
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", mb: 1 }}>
          <ExerciseActionButton
            icon="solar:arrow-left-linear"
            ariaLabel={t("FINGER_SPELLING.EXERCISE.BACK")}
            onClick={requestExit}
            size="sm"
          />

          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography
              component="h1"
              noWrap
              sx={{
                fontFamily: fontFamilies.sans,
                fontWeight: 800,
                fontSize: { xs: KslFontSizes.md, sm: KslFontSizes.mdPlus },
                color: KslColors.textPrimary,
                letterSpacing: "-0.01em",
                lineHeight: 1.3,
              }}
            >
              {unitTitle}
            </Typography>
            <Typography noWrap sx={{ fontSize: KslFontSizes.xsPlus, color: KslColors.textSecondary, lineHeight: 1.3 }}>
              {isReview
                ? t("FINGER_SPELLING.EXERCISE.REVIEW_STEP")
                : t("FINGER_SPELLING.EXERCISE.QUESTION_OF")
                    .replace("{{n}}", String(currentIndex + 1))
                    .replace("{{total}}", String(questions.length))}
            </Typography>
          </Box>

          {/* Answered count: plain number + label, no status dot */}
          <Box
            aria-live="polite"
            sx={{
              display: "flex",
              alignItems: "baseline",
              gap: 0.75,
              flexShrink: 0,
              px: { xs: 1.5, sm: 2 },
              py: { xs: 0.75, sm: 0.875 },
              borderRadius: `${KslRadii.button}px`,
              bgcolor: allAnswered ? KslColors.primaryLight : KslColors.primaryLighter,
              transition: "background-color 0.2s ease",
            }}
          >
            <Box
              component={motion.span}
              key={totalAnswered}
              initial={reduceMotion ? false : { scale: 0.85, opacity: 0.6 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 420, damping: 22 }}
              sx={{
                display: "inline-block",
                fontFamily: fontFamilies.english,
                fontWeight: 800,
                fontSize: { xs: KslFontSizes.mdPlus, sm: KslFontSizes.lg },
                lineHeight: 1,
                color: KslColors.primaryDark,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {totalAnswered}/{questions.length}
            </Box>
            <Typography
              component="span"
              sx={{
                fontWeight: 600,
                fontSize: { xs: KslFontSizes.sm, sm: KslFontSizes.smPlus },
                lineHeight: 1,
                color: KslColors.primaryDark,
              }}
            >
              {t("FINGER_SPELLING.EXERCISE.ANSWERED")}
            </Typography>
          </Box>
        </Stack>

        <ExerciseProgressBar
          answered={answeredList}
          currentIndex={isReview ? null : currentIndex}
          onSelect={goToQuestion}
        />
      </Box>

      <Box
        ref={contentRef}
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 1fr) 320px" },
          gap: 3,
          alignItems: "start",
          maxWidth: { xs: 760, lg: "none" },
          mx: "auto",
        }}
      >
        <AnimatePresence mode="wait" initial={false}>
          {isReview ? (
            <ExerciseReviewPanel
              key="review"
              questions={questions}
              answers={answers}
              answeredFlags={answeredFlags}
              onEdit={goToQuestion}
              onBack={() => goToQuestion(currentIndex)}
              onSubmit={handleSubmit}
              isSubmitting={isSubmitting}
              submitError={submitError}
            />
          ) : question ? (
            <Box
              key={question.exercise_id}
              component={motion.section}
              aria-labelledby={`exercise-q-${question.exercise_id}`}
              initial={{ opacity: 0, x: slide }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -slide }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              sx={{
                position: "relative",
                bgcolor: KslColors.surface,
                border: `1px solid ${KslColors.border}`,
                borderRadius: `${KslRadii.card + 4}px`,
                px: { xs: 2, sm: 3, md: 10 },
                pt: { xs: 2, sm: 3, md: 3.5 },
                minWidth: 0,
              }}
            >
              {/* Desktop: Previous / Next sit on either side of the question */}
              <ExerciseActionButton
                icon="solar:arrow-left-linear"
                ariaLabel={t("FINGER_SPELLING.EXERCISE.PREVIOUS")}
                onClick={() => goToQuestion(currentIndex - 1)}
                disabled={currentIndex === 0}
                sx={{
                  display: { xs: "none", md: "inline-flex" },
                  position: "absolute",
                  top: "50%",
                  left: 16,
                  zIndex: 2,
                  width: 52,
                  height: 52,
                  borderRadius: "50%",
                  transform: "translateY(-50%)",
                  "&:active:not(:disabled)": { transform: "translateY(-50%) scale(0.96)" },
                }}
              />
              {!isLast && (
                <ExerciseActionButton
                  variant="primary"
                  icon="solar:arrow-right-linear"
                  ariaLabel={t("FINGER_SPELLING.EXERCISE.NEXT")}
                  onClick={() => goToQuestion(currentIndex + 1)}
                  sx={{
                    display: { xs: "none", md: "inline-flex" },
                    position: "absolute",
                    top: "50%",
                    right: 16,
                    zIndex: 2,
                    width: 52,
                    height: 52,
                    borderRadius: "50%",
                    transform: "translateY(-50%)",
                    "&:active:not(:disabled)": { transform: "translateY(-50%) scale(0.96)" },
                  }}
                />
              )}

              <Stack
                direction="row"
                sx={{ alignItems: "center", justifyContent: "space-between", gap: 1, mb: 1.5 }}
              >
                <ExerciseTypeBadge type={question.exercise_type} />
                <Typography sx={{ fontSize: KslFontSizes.xsPlus, fontWeight: 600, color: KslColors.textSecondary }}>
                  {t("FINGER_SPELLING.EXERCISE.QUESTION_LABEL").replace(
                    "{{n}}",
                    String(currentIndex + 1)
                  )}
                </Typography>
              </Stack>

              <Typography
                id={`exercise-q-${question.exercise_id}`}
                component="h2"
                sx={{
                  fontFamily: locale === "kh" ? fontFamilies.khmer : fontFamilies.sans,
                  fontWeight: 500,
                  fontSize: { xs: KslFontSizes.lg, md: KslFontSizes.xl },
                  lineHeight: 1.35,
                  letterSpacing: locale === "kh" ? 0 : "-0.015em",
                  color: KslColors.textPrimary,
                  mb: { xs: 2, md: 2.5 },
                }}
              >
                {locale === "kh" ? question.question_kh : question.question_en}
              </Typography>

              {question.exercise_type === "multiple_choice" && (
                <ExerciseMultipleChoice
                  question={question}
                  selected={selectedIds[0] ?? null}
                  onSelect={selectHandlers.get(question.exercise_id)!}
                />
              )}
              {question.exercise_type === "true_false" && (
                <ExerciseTrueFalse
                  question={question}
                  selected={selectedIds[0] ?? null}
                  onSelect={selectHandlers.get(question.exercise_id)!}
                  keyboardShortcuts
                />
              )}
              {question.exercise_type === "multiple_answer" && (
                <ExerciseMultipleAnswer
                  question={question}
                  selected={selectedIds}
                  onToggle={toggleHandlers.get(question.exercise_id)!}
                />
              )}
              {question.exercise_type === "matching" && (
                <ExerciseMatching
                  question={question}
                  pairs={pairs}
                  onSetPairs={matchingHandlers.get(question.exercise_id)!}
                />
              )}

              {/* Card footer (mobile/tablet): sticks to the bottom of the viewport.
                  On desktop the arrows sit beside the question instead, so the
                  footer only appears there for the final Review & submit step. */}
              <Box
                sx={{
                  display: { xs: "flex", md: isLast ? "flex" : "none" },
                  position: { xs: "sticky", md: "static" },
                  bottom: 0,
                  zIndex: 5,
                  mt: { xs: 2.5, md: 3.5 },
                  mx: { xs: -2, sm: -3, md: 0 },
                  px: { xs: 2, sm: 3, md: 0 },
                  py: 2,
                  alignItems: "center",
                  gap: 1.5,
                  bgcolor: KslColors.surface,
                  borderTop: `1px solid ${KslColors.border}`,
                  borderBottomLeftRadius: `${KslRadii.card + 4}px`,
                  borderBottomRightRadius: `${KslRadii.card + 4}px`,
                }}
              >
                <ExerciseActionButton
                  startIcon="solar:arrow-left-linear"
                  onClick={() => goToQuestion(currentIndex - 1)}
                  disabled={currentIndex === 0}
                  sx={{ display: { md: "none" } }}
                >
                  {t("FINGER_SPELLING.EXERCISE.PREVIOUS")}
                </ExerciseActionButton>
                <Box sx={{ flex: 1, display: { xs: "none", md: "block" } }} />
                <ExerciseActionButton
                  variant="primary"
                  endIcon={isLast ? "solar:clipboard-check-bold" : "solar:arrow-right-linear"}
                  onClick={isLast ? openReview : () => goToQuestion(currentIndex + 1)}
                  sx={{ flex: { xs: 1, md: "0 0 auto" }, minWidth: { md: 180 } }}
                >
                  {isLast
                    ? t("FINGER_SPELLING.EXERCISE.REVIEW_AND_SUBMIT")
                    : t("FINGER_SPELLING.EXERCISE.NEXT")}
                </ExerciseActionButton>
              </Box>
            </Box>
          ) : null}
        </AnimatePresence>

        <Box
          component="aside"
          sx={{
            display: { xs: "none", lg: "block" },
            position: "sticky",
            top: MAIN_HEADER_HEIGHT + EXERCISE_HEADER_HEIGHT + 24,
          }}
        >
          <ExerciseAttemptSidebar
            questions={questions}
            answeredFlags={answeredFlags}
            currentIndex={isReview ? null : currentIndex}
            onSelect={goToQuestion}
            onReview={openReview}
          />
        </Box>
      </Box>
    </Box>
  );
}
