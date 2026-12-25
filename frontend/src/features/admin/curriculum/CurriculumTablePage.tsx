"use client";

import Add from "@mui/icons-material/Add";
import Publish from "@mui/icons-material/Publish";
import RestoreFromTrash from "@mui/icons-material/RestoreFromTrash";
import {
  Alert,
  Button,
  Stack,
  Typography,
} from "@mui/material";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import LostDatabaseConnectionView from "@/components/LostDatabaseConnectionView";
import { ApiError, isServiceUnavailable } from "@/utils/api/client";
import { useLocale } from "@/i18n/locale-context";

import * as adminApi from "../api/adminApi";
import type {
  AdminChapter,
  AdminEntity,
  AdminLesson,
  AdminTrack,
  AdminUnit,
} from "../api/types";
import PageHeader from "../components/shared/PageHeader";
import DataTable from "../components/shared/DataTable";
import type { DataTableColumn } from "../components/shared/DataTable";
import StatusChip from "../components/shared/StatusChip";
import ConfirmDialog from "../components/shared/ConfirmDialog";
import SuccessSnackbar from "../components/shared/SuccessSnackbar";
import RowActionsMenu from "../components/shared/RowActionsMenu";
import { useTranslation } from "@/i18n/useTranslation";

// ---------------------------------------------------------------------------
import { KslFontSizes } from "@/theme/theme";
// Helpers
// ---------------------------------------------------------------------------

function getTrackPathSegment(track: AdminTrack): string {
  return track === "finger" ? "finger-spelling" : "word-detection";
}

function getBasePath(track: AdminTrack, entity: "units" | "chapters" | "lessons"): string {
  return `/admin/learning/${getTrackPathSegment(track)}/${entity}`;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CurriculumTablePageProps {
  track: AdminTrack;
  entity: "units" | "chapters" | "lessons";
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function CurriculumTablePage({
  track,
  entity,
}: CurriculumTablePageProps) {

  const router = useRouter();
  const locale = useLocale();
  const { t } = useTranslation();

  const [units, setUnits] = useState<AdminUnit[]>([]);
  const [chapters, setChapters] = useState<AdminChapter[]>([]);
  const [lessons, setLessons] = useState<AdminLesson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<number>(0);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [busy, setBusy] = useState(false);

  const [publishTarget, setPublishTarget] = useState<AdminEntity | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminEntity | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<AdminEntity | null>(null);

  const isWordDetection = track === "word_detection";

  // ── Data Loading ──────────────────────────────────────────────────────────

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setLoadFailed(false);
    try {
      const [unitRows, chapterRows, lessonRows] = await Promise.all([
        adminApi.listUnits(track),
        adminApi.listChapters(track),
        adminApi.listLessons(track),
      ]);
      setUnits(unitRows);
      setChapters(chapterRows);
      setLessons(lessonRows);
    } catch (err) {
      if (isServiceUnavailable(err)) {
        setLoadFailed(true);
      } else {
        setError(err instanceof ApiError ? err.message : t("ADMIN.LOAD_FAILED"));
      }
    } finally {
      setLoading(false);
    }
  }, [track, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    setPage(0);
  }, [track, entity, search, statusFilter]);

  // ── Derived Data ──────────────────────────────────────────────────────────

  const rows: AdminEntity[] =
    entity === "units" ? units : entity === "chapters" ? chapters : lessons;

  const filteredRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter === 1 && row.publish_status !== "draft") return false;
      if (statusFilter === 2 && row.publish_status !== "published") return false;
      if (statusFilter === 3 && !row.is_active) return false;
      if (statusFilter === 4 && row.is_active) return false;
      if (
        needle &&
        !row.name_en.toLowerCase().includes(needle) &&
        !row.name_kh.toLowerCase().includes(needle)
      ) {
        return false;
      }
      return true;
    });
  }, [rows, search, statusFilter]);

  const pagedRows = useMemo(
    () => filteredRows.slice(page * rowsPerPage, (page + 1) * rowsPerPage),
    [filteredRows, page, rowsPerPage],
  );

  // ── Title & Labels ────────────────────────────────────────────────────────

  const trackLabel = isWordDetection ? t("ADMIN.TRACK_WORD_DETECTION") : t("ADMIN.TRACK_FINGER");
  const entityLabel =
    entity === "units"
      ? t("ADMIN.NAV_UNITS")
      : entity === "chapters"
        ? t("ADMIN.CHAPTERS")
        : t("ADMIN.LESSONS");
  // Singular name, used in the delete / restore dialog titles.
  const entitySingular =
    entity === "units"
      ? t("FINGER_SPELLING.LABELS.UNIT")
      : entity === "chapters"
        ? t("ADMIN.CHAPTER")
        : t("ADMIN.LESSON");
  const pageTitle = `${trackLabel}-${entityLabel}`;


  // ── Helpers ───────────────────────────────────────────────────────────────

  const getChapterCount = (unit: AdminUnit): number => unit.chapter_count;

  const getLessonCount = (row: AdminEntity): number => {
    if (entity === "units") {
      // Sum lessons across chapters belonging to this unit
      return chapters
        .filter((ch) => ch.unit_id === row.id)
        .reduce((sum, ch) => sum + ch.lesson_count, 0);
    }
    if (entity === "chapters") {
      return (row as AdminChapter).lesson_count;
    }
    return 0;
  };

  const getChapterName = (lesson: AdminLesson): string => {
    const chapter = chapters.find((ch) => ch.id === lesson.chapter_id);
    return chapter?.name_en ?? `#${lesson.chapter_id}`;
  };

  const getVideoCount = (_lesson: AdminLesson): number => {
    // Video count not directly available on lesson entity; use exercise_count as proxy
    return _lesson.exercise_count;
  };

  // ── Actions ───────────────────────────────────────────────────────────────

  const basePath = `/${locale}${getBasePath(track, entity)}`;

  const openCreate = () => {
    router.push(`${basePath}/create`);
  };

  const openEdit = (row: AdminEntity) => {
    router.push(`${basePath}/${row.id}/edit`);
  };

  const runAction = async (action: () => Promise<unknown>, successNotice: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setNotice(successNotice);
      await loadAll();
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("ADMIN.ACTION_FAILED"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handlePublish = async () => {
    if (!publishTarget) return;
    const id = publishTarget.id;
    const publish = () =>
      entity === "units"
        ? adminApi.publishUnit(track, id)
        : entity === "chapters"
          ? adminApi.publishChapter(track, id)
          : adminApi.publishLesson(track, id);
    const ok = await runAction(publish, t("ADMIN.PUBLISH_SUCCESS"));
    if (ok) setPublishTarget(null);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    const remove = () =>
      entity === "units"
        ? adminApi.deleteUnit(track, id)
        : entity === "chapters"
          ? adminApi.deleteChapter(track, id)
          : adminApi.deleteLesson(track, id);
    const ok = await runAction(remove, t("ADMIN.DELETE_SUCCESS"));
    if (ok) setDeleteTarget(null);
  };

  const handleRestore = async () => {
    if (!restoreTarget) return;
    const id = restoreTarget.id;
    const restore = () =>
      entity === "units"
        ? adminApi.restoreUnit(track, id)
        : entity === "chapters"
          ? adminApi.restoreChapter(track, id)
          : adminApi.restoreLesson(track, id);
    const ok = await runAction(restore, t("ADMIN.RESTORE_SUCCESS"));
    if (ok) setRestoreTarget(null);
  };

  // ── Column Definitions ────────────────────────────────────────────────────

  const columns: DataTableColumn<AdminEntity>[] = useMemo(() => {
    const cols: DataTableColumn<AdminEntity>[] = [
      {
        id: "row_number",
        label: "#",
        width: 60,
        sortable: false,
        render: (row) => {
          const idx = rows.findIndex((r) => r.id === row.id);
          return idx + 1;
        },
      },
    ];

    if (entity === "units") {
      cols.push(
        {
          id: "name_en",
          label: t("ADMIN.UNIT_NAME"),
          render: (row) => (
            <Stack sx={{ opacity: row.is_active ? 1 : 0.55 }}>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 700 }}>
                {row.name_en}
              </Typography>
              <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>
                {row.name_kh}
              </Typography>
            </Stack>
          ),
        },
        {
          id: "chapters",
          label: t("ADMIN.CHAPTERS"),
          width: 100,
          render: (row) => getChapterCount(row as AdminUnit),
        },
        {
          id: "lessons",
          label: t("ADMIN.LESSONS"),
          width: 100,
          render: (row) => getLessonCount(row),
        },
      );
    }

    if (entity === "chapters") {
      cols.push(
        {
          id: "name_en",
          label: t("ADMIN.CHAPTER_NAME"),
          render: (row) => (
            <Stack sx={{ opacity: row.is_active ? 1 : 0.55 }}>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 700 }}>
                {row.name_en}
              </Typography>
              <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>
                {row.name_kh}
              </Typography>
            </Stack>
          ),
        },
        {
          id: "lessons",
          label: t("ADMIN.LESSONS"),
          width: 100,
          render: (row) => (row as AdminChapter).lesson_count,
        },
      );
    }

    if (entity === "lessons") {
      cols.push(
        {
          id: "name_en",
          label: isWordDetection ? t("ADMIN.WORD_EN") : t("ADMIN.LETTER_EN"),
          render: (row) => (
            <Stack sx={{ opacity: row.is_active ? 1 : 0.55 }}>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 700 }}>
                {row.name_en}
              </Typography>
              <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>
                {row.name_kh}
              </Typography>
            </Stack>
          ),
        },
        {
          id: "chapter",
          label: t("ADMIN.CHAPTER"),
          render: (row) => (
            <Typography sx={{ fontSize: KslFontSizes.xsPlus, color: "text.secondary" }}>
              {getChapterName(row as AdminLesson)}
            </Typography>
          ),
        },
        {
          id: "videos",
          label: t("ADMIN.VIDEOS"),
          width: 90,
          render: (row) => getVideoCount(row as AdminLesson),
        },
      );
    }

    // Status column (shared)
    cols.push({
      id: "status",
      label: t("ADMIN.STATUS"),
      sortable: false,
      width: 160,
      render: (row) => (
        <Stack direction="row" spacing={0.5}>
          <StatusChip variant={row.publish_status === "published" ? "published" : "draft"} />
        </Stack>
      ),
    });

    // Actions column (shared)
    cols.push({
      id: "actions",
      label: t("ADMIN.ACTIONS"),
      sortable: false,
      width: 80,
      render: (row) => (
        <RowActionsMenu
          onEdit={() => openEdit(row)}
          onDelete={row.is_active ? () => setDeleteTarget(row) : undefined}
          extraActions={[
            ...(row.is_active && row.publish_status === "draft"
              ? [
                  {
                    label: t("ADMIN.PUBLISH"),
                    icon: <Publish fontSize="small" />,
                    color: "success.main",
                    onClick: () => setPublishTarget(row),
                  },
                ]
              : []),
            ...(!row.is_active
              ? [
                  {
                    label: t("ADMIN.RESTORE"),
                    icon: <RestoreFromTrash fontSize="small" />,
                    color: "success.main",
                    onClick: () => setRestoreTarget(row),
                  },
                ]
              : []),
          ]}
        />
      ),
    });

    return cols;
  }, [entity, rows, chapters, units, t, isWordDetection]);

  // ── Filter Tabs ───────────────────────────────────────────────────────────

  const filterTabs = [
    { label: t("ADMIN.FILTER_ALL"), count: rows.length },
    { label: t("ADMIN.DRAFT") },
    { label: t("ADMIN.PUBLISHED") },
    { label: t("ADMIN.ACTIVE") },
    { label: t("ADMIN.INACTIVE") },
  ];

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <>
      <PageHeader
        title={pageTitle}
        action={
          <Button variant="contained" startIcon={<Add />} onClick={openCreate}>
            {entity === "units"
              ? t("ADMIN.CREATE_UNIT")
              : entity === "chapters"
                ? t("ADMIN.CREATE_CHAPTER")
                : t("ADMIN.CREATE_LESSON")}
          </Button>
        }
      />

      <Stack spacing={2}>
        {error && (
          <Alert severity="error" onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {notice && (
          <Alert severity="info" onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        )}

        {loadFailed ? (
          <LostDatabaseConnectionView onRetry={loadAll} />
        ) : (
          <DataTable<AdminEntity>
            entityLabel={entityLabel}
            columns={columns}
            rows={pagedRows}
            loading={loading}
            onRowClick={(row) => openEdit(row)}
            searchValue={search}
            onSearchChange={setSearch}
            filterTabs={filterTabs}
            activeFilterIndex={statusFilter}
            onFilterChange={setStatusFilter}
            pagination={{
              page,
              rowsPerPage,
              total: filteredRows.length,
            }}
            onPageChange={setPage}
            onRowsPerPageChange={(rpp) => {
              setRowsPerPage(rpp);
              setPage(0);
            }}
          />
        )}
      </Stack>

      {/* Publish Confirmation */}
      <ConfirmDialog
        open={publishTarget !== null}
        onClose={() => setPublishTarget(null)}
        onConfirm={handlePublish}
        title={t("ADMIN.PUBLISH")}
        message={t("ADMIN.PUBLISH_CONFIRM").replace("{name}", publishTarget?.name_en ?? "")}
        confirmLabel={t("ADMIN.PUBLISH")}
        loading={busy}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={t("ADMIN.DELETE_TITLE").replace("{entity}", entitySingular)}
        message={t("ADMIN.DELETE_CONFIRM").replace("{name}", deleteTarget?.name_en ?? "")}
        confirmLabel={t("BUTTON.DELETE")}
        loading={busy}
      />

      {/* Restore Confirmation */}
      <ConfirmDialog
        open={restoreTarget !== null}
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleRestore}
        title={t("ADMIN.RESTORE_TITLE").replace("{entity}", entitySingular)}
        message={t("ADMIN.RESTORE_CONFIRM").replace("{name}", restoreTarget?.name_en ?? "")}
        confirmLabel={t("ADMIN.RESTORE")}
        loading={busy}
      />

      {/* Success notification from form submission */}
      <SuccessSnackbar />

    </>
  );
}
