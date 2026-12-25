"use client";

import {
  Alert,
  Chip,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import DataTable, {
  type DataTableColumn,
} from "../components/shared/DataTable";
import BilingualPageHeader from "../components/shared/BilingualPageHeader";
import RowActionsMenu from "../components/shared/RowActionsMenu";
import PreviewDrawer from "../components/shared/PreviewDrawer";
import ConfirmDialog from "../components/shared/ConfirmDialog";
import { statusTone, type StatusTone } from "../theme/tones";
import LostDatabaseConnectionView from "@/components/LostDatabaseConnectionView";
import { ApiError, isServiceUnavailable } from "@/utils/api/client";
import {
  listFeedback,
  deleteFeedback,
  type FeedbackItem,
  type PaginatedFeedbackResponse,
} from "../api/feedbackAdminApi";
import { useTranslation } from "@/i18n/useTranslation";
import type { TranslationKey } from "@/i18n/translations";
import { KslFontSizes, KslRadii } from "@/theme/theme";

// ── Types ────────────────────────────────────────────────────────────────────

type MoodFilter = "all" | "very_bad" | "bad" | "okay" | "good" | "excellent";
type TypeFilter = "all" | "finger_spelling" | "words";

// ── Mood chip color mapping ──────────────────────────────────────────────────

const MOOD_CHIP_TONES: Record<string, StatusTone> = {
  very_bad: "error",
  bad: "warning",
  okay: "warning",
  good: "success",
  excellent: "info",
};

const TYPE_CHIP_TONES: Record<string, StatusTone> = {
  finger_spelling: "info",
  words: "neutral",
};

// ── Helpers ──────────────────────────────────────────────────────────────────

const MOOD_LABEL_KEYS: Record<string, TranslationKey> = {
  very_bad: "FEEDBACK.MOOD_VERY_BAD",
  bad: "FEEDBACK.MOOD_BAD",
  okay: "FEEDBACK.MOOD_OKAY",
  good: "FEEDBACK.MOOD_GOOD",
  excellent: "FEEDBACK.MOOD_EXCELLENT",
};

const TYPE_LABEL_KEYS: Record<string, TranslationKey> = {
  finger_spelling: "ADMIN.TRACK_FINGER",
  words: "FORM.WORDS",
};

type Translate = (key: TranslationKey) => string;

function formatMoodLabel(mood: string, t: Translate): string {
  const key = MOOD_LABEL_KEYS[mood];
  return key ? t(key) : mood;
}

function formatTypeLabel(type: string, t: Translate): string {
  const key = TYPE_LABEL_KEYS[type];
  return key ? t(key) : type;
}

function truncate(text: string | null, maxLen = 60): string {
  if (!text) return "—";
  return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text;
}

// ── Component ────────────────────────────────────────────────────────────────

export default function FeedbackPage() {
  const { t } = useTranslation();
  // ── Filter state ─────────────────────────────────────────────────────────
  const [moodFilter, setMoodFilter] = useState<MoodFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  // ── Pagination state ─────────────────────────────────────────────────────
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(20);

  // ── Data state ───────────────────────────────────────────────────────────
  const [data, setData] = useState<PaginatedFeedbackResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const [previewItem, setPreviewItem] = useState<FeedbackItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FeedbackItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // ── Debounce search ──────────────────────────────────────────────────────
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(0);
    }, 400);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [searchInput]);

  // ── Fetch data ───────────────────────────────────────────────────────────
  const fetchFeedback = useCallback(() => {
    setLoading(true);
    setError(null);
    setLoadFailed(false);

    return listFeedback({
      page: page + 1, // API is 1-indexed
      size: rowsPerPage,
      mood: moodFilter !== "all" ? moodFilter : undefined,
      type: typeFilter !== "all" ? typeFilter : undefined,
      search: debouncedSearch || undefined,
    })
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch((err) => {
        if (isServiceUnavailable(err)) {
          setLoadFailed(true);
        } else {
          setError(err?.message ?? t("FEEDBACK_ADMIN.LOAD_FAILED"));
        }
        setLoading(false);
      });
  }, [page, rowsPerPage, moodFilter, typeFilter, debouncedSearch]);

  useEffect(() => {
    void fetchFeedback();
  }, [fetchFeedback]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteFeedback(deleteTarget.id);
      setDeleteTarget(null);
      void fetchFeedback();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("FEEDBACK_ADMIN.DELETE_FAILED"));
    } finally {
      setDeleting(false);
    }
  };

  // ── Table columns ────────────────────────────────────────────────────────
  const columns: DataTableColumn<FeedbackItem>[] = useMemo(
    () => [
      {
        id: "id",
        label: "ID",
        width: 70,
        render: (row) => row.id,
      },
      {
        id: "type",
        label: t("ADMIN.TYPE"),
        width: 140,
        render: (row) => {
          if (!row.type) return "—";
          const tone = TYPE_CHIP_TONES[row.type] ?? TYPE_CHIP_TONES.words;
          return (
            <Chip
              label={formatTypeLabel(row.type, t)}
              size="small"
              sx={(theme) => ({
                ...statusTone(theme, tone),
                borderRadius: `${KslRadii.xs}px`,
                fontWeight: 700,
                fontSize: KslFontSizes.xs,
                height: 24,
              })}
            />
          );
        },
      },
      {
        id: "category",
        label: t("FEEDBACK_ADMIN.CATEGORY"),
        width: 140,
        render: (row) => row.category,
      },
      {
        id: "characteristic",
        label: t("FEEDBACK_ADMIN.CHARACTERISTIC"),
        width: 160,
        render: (row) => row.characteristic,
      },
      {
        id: "mood",
        label: t("FEEDBACK_ADMIN.MOOD"),
        width: 120,
        render: (row) => {
          if (!row.mood) return "—";
          const tone = MOOD_CHIP_TONES[row.mood] ?? MOOD_CHIP_TONES.okay;
          return (
            <Chip
              label={formatMoodLabel(row.mood, t)}
              size="small"
              sx={(theme) => ({
                ...statusTone(theme, tone),
                borderRadius: `${KslRadii.xs}px`,
                fontWeight: 700,
                fontSize: KslFontSizes.xs,
                height: 24,
              })}
            />
          );
        },
      },
      {
        id: "comment",
        label: t("FEEDBACK.COMMENT_LABEL"),
        width: 220,
        render: (row) => (
          <Typography
            variant="body2"
            sx={{
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {truncate(row.comment)}
          </Typography>
        ),
      },
      {
        id: "created_at",
        label: t("ADMIN.CREATED_AT"),
        width: 140,
        render: (row) =>
          row.created_at
            ? new Date(row.created_at).toLocaleDateString("en-US", {
                year: "numeric",
                month: "short",
                day: "numeric",
              })
            : "—",
      },
      {
        id: "actions",
        label: t("ADMIN.ACTIONS"),
        width: 80,
        sortable: false,
        render: (row) => (
          <RowActionsMenu
            onPreview={() => setPreviewItem(row)}
            onDelete={() => setDeleteTarget(row)}
          />
        ),
      },
    ],
    [t],
  );

  // ── Handlers ─────────────────────────────────────────────────────────────
  const handlePageChange = useCallback((newPage: number) => {
    setPage(newPage);
  }, []);

  const handleRowsPerPageChange = useCallback((rpp: number) => {
    setRowsPerPage(rpp);
    setPage(0);
  }, []);

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <Stack spacing={3}>
      <BilingualPageHeader
        title="ADMIN.NAV_FEEDBACK"
        breadcrumbs={[{ label: "ADMIN.NAV_FEEDBACK" }]}
        subtitle={t("FEEDBACK_ADMIN.SUBTITLE")}
      />

      {/* Filters */}
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
        <TextField
          size="small"
          label={t("FEEDBACK_ADMIN.SEARCH")}
          placeholder={t("FEEDBACK_ADMIN.SEARCH_PLACEHOLDER")}
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          sx={{ minWidth: 220 }}
        />

        <TextField
          select
          size="small"
          label={t("FEEDBACK_ADMIN.MOOD")}
          value={moodFilter}
          onChange={(e) => {
            setMoodFilter(e.target.value as MoodFilter);
            setPage(0);
          }}
          sx={{ minWidth: 160 }}
        >
          <MenuItem value="all">{t("ADMIN.FILTER_ALL")}</MenuItem>
          <MenuItem value="very_bad">{t("FEEDBACK.MOOD_VERY_BAD")}</MenuItem>
          <MenuItem value="bad">{t("FEEDBACK.MOOD_BAD")}</MenuItem>
          <MenuItem value="okay">{t("FEEDBACK.MOOD_OKAY")}</MenuItem>
          <MenuItem value="good">{t("FEEDBACK.MOOD_GOOD")}</MenuItem>
          <MenuItem value="excellent">{t("FEEDBACK.MOOD_EXCELLENT")}</MenuItem>
        </TextField>

        <TextField
          select
          size="small"
          label={t("ADMIN.TYPE")}
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value as TypeFilter);
            setPage(0);
          }}
          sx={{ minWidth: 160 }}
        >
          <MenuItem value="all">{t("ADMIN.FILTER_ALL")}</MenuItem>
          <MenuItem value="finger_spelling">{t("ADMIN.TRACK_FINGER")}</MenuItem>
          <MenuItem value="words">{t("FORM.WORDS")}</MenuItem>
        </TextField>
      </Stack>

      {/* Error */}
      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {loadFailed ? (
        <LostDatabaseConnectionView onRetry={fetchFeedback} />
      ) : (
        <DataTable<FeedbackItem>
          entityLabel={t("ADMIN.NAV_FEEDBACK")}
          columns={columns}
          rows={data?.items ?? []}
          loading={loading}
          onRowClick={(row) => setPreviewItem(row)}
          pagination={{
            page,
            rowsPerPage,
            total: data?.total ?? 0,
          }}
          onPageChange={handlePageChange}
          onRowsPerPageChange={handleRowsPerPageChange}
        />
      )}

      {/* Preview drawer */}
      <PreviewDrawer
        open={previewItem !== null}
        onClose={() => setPreviewItem(null)}
        title={t("FEEDBACK_ADMIN.DETAIL_TITLE").replace("{id}", String(previewItem?.id ?? ""))}
        subtitle={previewItem?.category}
        fields={
          previewItem
            ? [
                { label: t("ADMIN.TYPE"), value: previewItem.type ? formatTypeLabel(previewItem.type, t) : "—" },
                { label: t("FEEDBACK_ADMIN.CATEGORY"), value: previewItem.category },
                { label: t("FEEDBACK_ADMIN.CHARACTERISTIC"), value: previewItem.characteristic },
                { label: t("FEEDBACK_ADMIN.MOOD"), value: previewItem.mood ? formatMoodLabel(previewItem.mood, t) : "—" },
                { label: t("FEEDBACK.COMMENT_LABEL"), value: previewItem.comment ?? "—" },
                {
                  label: t("ADMIN.CREATED_AT"),
                  value: previewItem.created_at
                    ? new Date(previewItem.created_at).toLocaleString()
                    : "—",
                },
              ]
            : []
        }
      />

      {/* Delete confirmation */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={t("FEEDBACK_ADMIN.DELETE_TITLE")}
        message={t("FEEDBACK_ADMIN.DELETE_MESSAGE")}
        confirmLabel={t("BUTTON.DELETE")}
        loading={deleting}
      />
    </Stack>
  );
}
