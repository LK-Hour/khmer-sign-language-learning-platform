"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Box, Button, CircularProgress, Typography } from "@mui/material";
import { Icon } from "@iconify/react";
import EmptyState from "@/components/ui/EmptyState";
import { ROUTES } from "@/constants/routes";
import { KslColors, KslFontSizes } from "@/theme/theme";
import { useTranslation } from "@/i18n/useTranslation";
import { useAuthStore } from "@/store/auth.store";
import {
  fetchFsExerciseSession,
  fetchFsGuestExerciseSession,
  fetchFsTree,
  fetchFsUnits,
} from "../../api/curriculum";
import { useGuestProgressStore } from "../../store/guestProgress.store";
import type { ExerciseSessionData } from "../../types/exercise";
import { applyGuestProgress } from "../../utils/guestProgressMerge";
import ExerciseAttemptView from "./ExerciseAttemptView";

type Props = {
  unitId: number;
};

export default function FingerSpellingExerciseAttemptContainer({ unitId }: Props) {
  const router = useRouter();
  const { locale, t } = useTranslation();
  const isGuest = useAuthStore((state) => state.user?.is_guest === true);
  const [session, setSession] = useState<ExerciseSessionData | null>(null);
  const [unitTitle, setUnitTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Bumped by "Try again" to fetch a fresh, re-randomised attempt. */
  const [attemptKey, setAttemptKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        if (isGuest) {
          const trackUnits = applyGuestProgress(await fetchFsTree());
          const unit = trackUnits.find((u) => u.id === unitId);
          if (!unit?.isExerciseUnlocked) {
            if (!cancelled) {
              setError(
                t("RUNTIME.EXERCISE_LOCKED")
              );
            }
            return;
          }
          const sess = await fetchFsGuestExerciseSession(unitId);
          if (cancelled) return;
          setSession(sess);
          setUnitTitle(
            locale === "kh"
              ? unit.titleKh || unit.title
              : unit.title
          );
          return;
        }

        const [sess, unit] = await Promise.all([
          fetchFsExerciseSession(unitId),
          fetchFsUnits().then((units) => units.find((u) => u.id === unitId)),
        ]);
        if (cancelled) return;
        setSession(sess);
        setUnitTitle(
          unit
            ? locale === "kh"
              ? unit.titleKh || unit.title
              : unit.title
            : t("RUNTIME.UNIT_EXERCISE")
        );
      } catch (e: unknown) {
        if (cancelled) return;
        const status = (e as { status?: number })?.status;
        if (status === 403) {
          setError(
            t("RUNTIME.EXERCISE_LOCKED")
          );
        } else {
          setError(t("RUNTIME.EXERCISE_LOAD_FAILED"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [unitId, locale, isGuest, t, attemptKey]);

  if (loading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
        <CircularProgress sx={{ color: KslColors.primary }} />
      </Box>
    );
  }

  if (error || !session) {
    return (
      <Box sx={{ textAlign: "center", py: 8 }}>
        <Typography sx={{ fontSize: KslFontSizes.md, color: KslColors.textSecondary, mb: 3 }}>
          {error ?? t("RUNTIME.EXERCISE_UNAVAILABLE")}
        </Typography>
        <Button
          variant="outlined"
          startIcon={<Icon icon="solar:arrow-left-linear" />}
          onClick={() => router.push(ROUTES.fingerSpelling.exercises)}
          sx={{ borderColor: KslColors.border, color: KslColors.textPrimary }}
        >
          {t("FINGER_SPELLING.EXERCISE.BACK_TO_EXERCISE_LIST")}
        </Button>
      </Box>
    );
  }

  if (session.questions.length === 0) {
    return (
      <Box sx={{ textAlign: "center", py: 4 }}>
        <EmptyState
          size="lg"
          title={t("TRACK_FILTER.NO_EXERCISES")}
          description={t("TRACK_FILTER.NO_EXERCISES_HINT")}
        />
        <Button
          variant="outlined"
          startIcon={<Icon icon="solar:arrow-left-linear" />}
          onClick={() => router.push(ROUTES.fingerSpelling.exercises)}
          sx={{ mt: 2, borderColor: KslColors.border, color: KslColors.textPrimary }}
        >
          {t("FINGER_SPELLING.EXERCISE.BACK_TO_EXERCISE_LIST")}
        </Button>
      </Box>
    );
  }

  return (
    <ExerciseAttemptView
      key={session.attempt_id}
      session={session}
      unitId={unitId}
      unitTitle={unitTitle}
      isGuest={isGuest}
      onGuestCompleted={(result) => {
        useGuestProgressStore.getState().recordUnitExerciseCompletion({
          unitId,
          score: result.score,
          maxScore: result.max_score,
          questionIds: result.questions.map((q) => q.exercise_id),
        });
      }}
      onRetake={() => {
        setLoading(true);
        setSession(null);
        setAttemptKey((k) => k + 1);
        window.scrollTo({ top: 0 });
      }}
    />
  );
}
