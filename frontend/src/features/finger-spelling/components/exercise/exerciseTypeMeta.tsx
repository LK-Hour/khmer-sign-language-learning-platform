"use client";

import { Box } from "@mui/material";
import { Icon } from "@iconify/react";
import { KslColors, KslFontSizes, KslRadii } from "@/theme/theme";
import { fontFamilies } from "@/theme/fonts";
import type { TranslationKey } from "@/i18n/translations";
import { useTranslation } from "@/i18n/useTranslation";
import type { ExerciseQuestionData } from "../../types/exercise";

export type ExerciseType = ExerciseQuestionData["exercise_type"];

type TypeMeta = {
  labelKey: TranslationKey;
  icon: string;
  bg: string;
  fg: string;
};

/** One brand tint for every type: types are told apart by icon and label, not colour. */
const TYPE_TONE = { bg: KslColors.primaryLighter, fg: KslColors.primaryDark };

/** Icon + label per question type, shared by the badge, sidebar and review list. */
export const EXERCISE_TYPE_META: Record<ExerciseType, TypeMeta> = {
  multiple_choice: {
    labelKey: "FINGER_SPELLING.EXERCISE.TYPE_MULTIPLE_CHOICE",
    icon: "solar:record-circle-bold",
    ...TYPE_TONE,
  },
  true_false: {
    labelKey: "FINGER_SPELLING.EXERCISE.TYPE_TRUE_FALSE",
    icon: "solar:question-circle-bold",
    ...TYPE_TONE,
  },
  multiple_answer: {
    labelKey: "FINGER_SPELLING.EXERCISE.TYPE_MULTIPLE_ANSWER",
    icon: "solar:checklist-minimalistic-bold",
    ...TYPE_TONE,
  },
  matching: {
    labelKey: "FINGER_SPELLING.EXERCISE.TYPE_MATCHING",
    icon: "solar:link-round-bold",
    ...TYPE_TONE,
  },
};

export const EXERCISE_TYPE_ORDER: ExerciseType[] = [
  "multiple_choice",
  "true_false",
  "multiple_answer",
  "matching",
];

export function ExerciseTypeBadge({ type }: { type: ExerciseType }) {
  const { t } = useTranslation();
  const meta = EXERCISE_TYPE_META[type];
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
        bgcolor: meta.bg,
        color: meta.fg,
        fontFamily: fontFamilies.sans,
        fontWeight: 700,
        fontSize: KslFontSizes.xsPlus,
        lineHeight: 1.2,
        whiteSpace: "nowrap",
      }}
    >
      <Icon icon={meta.icon} width={16} aria-hidden />
      {t(meta.labelKey)}
    </Box>
  );
}
