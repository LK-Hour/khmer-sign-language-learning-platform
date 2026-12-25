"use client";

import LoadError, { loadErrorState } from "../components/shared/LoadError";
import { useState, useMemo, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import Add from "@mui/icons-material/Add";
import { alpha, type Theme } from "@mui/material/styles";
import {
  Button,
  Chip,
  CircularProgress,
  Box,
} from "@mui/material";
import { navPathTo } from "../components/sidebar/navConfig";
import BilingualPageHeader, {
  type BilingualPageHeaderProps,
} from "../components/shared/BilingualPageHeader";
import BilingualCell from "../components/shared/BilingualCell";
import DataTable, { type DataTableColumn } from "../components/shared/DataTable";
import StatusChip from "../components/shared/StatusChip";
import RowActionsMenu from "../components/shared/RowActionsMenu";
import ConfirmDialog from "../components/shared/ConfirmDialog";
import { listExercises, deleteExercise } from "../api/adminApi";
import type { AdminExercise, AdminTrack, PublishStatus } from "../api/types";
import { ApiError } from "@/utils/api/client";
import type { Locale } from "@/i18n/config";
import { useLocale } from "@/i18n/locale-context";
import { useTranslation } from "@/i18n/useTranslation";
import type { TranslationKey } from "@/i18n/translations";
import { KslFontSizes } from "@/theme/theme";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface QuizExercise {
  id: number;
  question: string;
  question_kh: string;
  question_en: string;
  type: string;
  options_count: number;
  status: PublishStatus;
}

export interface UnitExercisePageProps {
  unitId: number;
  track: AdminTrack;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TYPE_LABEL_KEYS: Record<string, TranslationKey> = {
  multiple_choice: "QUIZ_ADMIN.TYPE_MULTIPLE_CHOICE",
  image_select: "QUIZ_ADMIN.TYPE_IMAGE_SELECT",
  free_form: "QUIZ_ADMIN.TYPE_FREE_FORM",
  matching: "QUIZ_ADMIN.TYPE_MATCHING",
  true_false: "QUIZ_ADMIN.TYPE_TRUE_FALSE",
  multiple_answer: "QUIZ_ADMIN.TYPE_MULTIPLE_ANSWER",
};

function typeLabel(type: string, t: (key: TranslationKey) => string): string {
  const key = TYPE_LABEL_KEYS[type];
  return key ? t(key) : type;
}

// [base color, lighter text shade used in dark mode where the base is < 4.5:1 on the surface]
function typeChipColors(type: string): [string, string] {
  switch (type) {
    case "multiple_choice":
      return ["#4f46e5", "#a5b4fc"];
    case "image_select":
      return ["#d97706", "#fcd34d"];
    case "matching":
      return ["#ec4899", "#f9a8d4"];
    default:
      return ["#059669", "#6ee7b7"];
  }
}

function typeChipColor(theme: Theme, type: string) {
  const dark = theme.palette.mode === "dark";
  const [base, darkText] = typeChipColors(type);
  return { bgcolor: alpha(base, dark ? 0.16 : 0.08), color: dark ? darkText : base };
}

function mapExercises(data: AdminExercise[], locale: Locale): QuizExercise[] {
  return data.map((ex) => ({
    id: ex.id,
    question:
      locale === "kh"
        ? ex.question_kh || ex.question_en
        : ex.question_en || ex.question_kh,
    question_kh: ex.question_kh,
    question_en: ex.question_en,
    type: ex.exercise_type,
    options_count: ex.options?.length ?? 0,
    status: ex.publish_status,
  }));
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function UnitExercisePage({ unitId, track }: UnitExercisePageProps) {
  const router = useRouter();
  const locale = useLocale();
  const { t } = useTranslation();
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // Data fetching state
  const [exercises, setExercises] = useState<QuizExercise[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<QuizExercise | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchExercises = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listExercises(track, { unit_id: unitId });
      setExercises(mapExercises(data, locale));
    } catch (err) {
      setError(loadErrorState(err, "Failed to load exercises"));
    } finally {
      setLoading(false);
    }
  }, [track, unitId, locale]);

  useEffect(() => {
    fetchExercises();
  }, [fetchExercises]);

  const pagedRows = useMemo(
    () => exercises.slice(page * rowsPerPage, (page + 1) * rowsPerPage),
    [exercises, page, rowsPerPage],
  );

  const trackSegment = track === "finger" ? "finger-spelling" : "word-detection";

  const handleCreate = useCallback(() => {
    router.push(`/${locale}/admin/learning/exercise/${trackSegment}/exercises/create`);
  }, [router, locale, trackSegment]);

  const handleEdit = useCallback((exerciseId: number) => {
    router.push(`/${locale}/admin/learning/exercise/${trackSegment}/exercises/${exerciseId}/edit`);
  }, [router, locale, trackSegment]);

  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteExercise(track, deleteTarget.id);
      setDeleteTarget(null);
      await fetchExercises();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("QUIZ_ADMIN.DELETE_FAILED"));
    } finally {
      setDeleting(false);
    }
  }, [deleteTarget, track, fetchExercises, t]);

  // Table columns: ID, Question, Type, Options count, Status, Actions
  const columns: DataTableColumn<QuizExercise>[] = useMemo(
    () => [
      { id: "id", label: "ID", width: 60 },
      {
        id: "question",
        label: t("QUIZ_ADMIN.QUESTION"),
        render: (row) => <BilingualCell kh={row.question_kh} en={row.question_en} />,
      },
      {
        id: "type",
        label: t("ADMIN.TYPE"),
        width: 150,
        render: (row) => (
          <Chip
            label={typeLabel(row.type, t)}
            size="small"
            sx={(theme) => ({
              ...typeChipColor(theme, row.type),
              height: 22,
              fontSize: KslFontSizes["2xs"],
              fontWeight: 700,
              textTransform: "uppercase",
            })}
          />
        ),
      },
      {
        id: "options_count",
        label: t("QUIZ_ADMIN.OPTIONS_COUNT"),
        width: 120,
        render: (row) => row.options_count,
      },
      {
        id: "status",
        label: t("ADMIN.STATUS"),
        width: 120,
        render: (row) => <StatusChip variant={row.status} />,
      },
      {
        id: "actions",
        label: t("ADMIN.ACTIONS"),
        sortable: false,
        width: 80,
        render: (row) => (
          <RowActionsMenu
            onEdit={() => handleEdit(row.id)}
            onDelete={() => setDeleteTarget(row)}
          />
        ),
      },
    ],
    [handleEdit, t],
  );

  const unitTitle = (key: "QUIZ_ADMIN.TITLE" | "QUIZ_ADMIN.UNIT_N") =>
    (tr: (k: TranslationKey) => string) => tr(key).replace("{id}", String(unitId));
  const headerProps: BilingualPageHeaderProps = {
    title: unitTitle("QUIZ_ADMIN.TITLE"),
    breadcrumbs: [
      { label: "ADMIN.NAV_LEARNING_MANAGEMENT", navPath: navPathTo("learning-mgmt") },
      { label: "ADMIN.NAV_UNIT_EXERCISE", navPath: navPathTo("unit-exercise") },
      track === "finger"
        ? { label: "ADMIN.NAV_FINGER_SPELLING", navPath: navPathTo("exercise-fs") }
        : { label: "ADMIN.NAV_WORD_DETECTION", navPath: navPathTo("exercise-wd") },
      { label: unitTitle("QUIZ_ADMIN.UNIT_N") },
    ],
  };

  // ── Loading state ──────────────────────────────────────────────────────────

  if (loading) {
    return (
      <>
        <BilingualPageHeader {...headerProps} />
        <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
          <CircularProgress />
        </Box>
      </>
    );
  }

  // ── Error state ────────────────────────────────────────────────────────────

  if (error) {
    return (
      <>
        <BilingualPageHeader {...headerProps} />
        <Box sx={{ mx: 3, mt: 2 }}>
          <LoadError error={error} onRetry={fetchExercises} />
        </Box>
      </>
    );
  }

  // ── Main render ────────────────────────────────────────────────────────────

  return (
    <>
      <BilingualPageHeader
        {...headerProps}
        action={
          <Button
            variant="contained"
            startIcon={<Add />}
            onClick={handleCreate}
          >
            {t("QUIZ_ADMIN.ADD_EXERCISE")}
          </Button>
        }
      />

      <DataTable<QuizExercise>
        entityLabel={t("ADMIN.NAV_UNIT_EXERCISE")}
        columns={columns}
        rows={pagedRows}
        onRowClick={(row) => handleEdit(row.id)}
        pagination={{
          page,
          rowsPerPage,
          total: exercises.length,
        }}
        onPageChange={setPage}
        onRowsPerPageChange={setRowsPerPage}
      />


      {/* Delete confirmation */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={t("QUIZ_ADMIN.DELETE_TITLE")}
        message={t("QUIZ_ADMIN.DELETE_MESSAGE").replace("{name}", deleteTarget?.question ?? "")}
        confirmLabel={t("BUTTON.DELETE")}
        loading={deleting}
      />
    </>
  );
}
