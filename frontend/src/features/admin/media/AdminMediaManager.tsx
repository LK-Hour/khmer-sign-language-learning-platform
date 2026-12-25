"use client";

import Add from "@mui/icons-material/Add";
import SearchRounded from "@mui/icons-material/SearchRounded";
import {
  Alert,
  Button,
  Chip,
  InputAdornment,
  Stack,
  TextField,
} from "@mui/material";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { useTranslation } from "@/i18n/useTranslation";
import { useLocale } from "@/i18n/locale-context";
import LostDatabaseConnectionView from "@/components/LostDatabaseConnectionView";
import { ApiError, isServiceUnavailable } from "@/utils/api/client";

import * as mediaApi from "../api/mediaAdminApi";
import type { MediaResponse, PaginatedMediaResponse } from "../api/mediaAdminApi";
import DataTable, { type DataTableColumn } from "../components/shared/DataTable";
import { navPathTo } from "../components/sidebar/navConfig";
import BilingualPageHeader, {
  type BilingualText,
} from "../components/shared/BilingualPageHeader";
import RowActionsMenu from "../components/shared/RowActionsMenu";
import ConfirmDialog from "../components/shared/ConfirmDialog";

import { filterMediaByType } from "./mediaFilterUtils";
import SuccessSnackbar from "../components/shared/SuccessSnackbar";
import { KslFontSizes } from "@/theme/theme";

export interface AdminMediaManagerProps {
  /** Optional type filter to restrict displayed assets to a specific media type */
  typeFilter?: "image" | "video";
}

// ── Helper: extract file name from URL ───────────────────────────────────────

function getFileName(fileUrl: string): string {
  const parts = fileUrl.split("/");
  return parts[parts.length - 1] || fileUrl;
}

// ── Helper: get associated name (letter or word) ─────────────────────────────

function getAssociatedName(associations: MediaResponse["associations"]): string {
  if (!associations || associations.length === 0) return "—";
  return associations.map((a) => a.target_name).join(", ");
}

export default function AdminMediaManager(props?: AdminMediaManagerProps) {
  const { typeFilter } = props ?? {};
  const { t } = useTranslation();
  const router = useRouter();
  const locale = useLocale();

  // ── Pagination State ───────────────────────────────────────────────────────
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // ── Data State ─────────────────────────────────────────────────────────────
  const [mediaData, setMediaData] = useState<PaginatedMediaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  // ── Search State ───────────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState("");

  const handleSearchChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
    setPage(0); // Reset to first page on new search
  }, []);
  const [debouncedSearch, setDebouncedSearch] = useState("");

  // Debounce search input so we don't fire API calls on every keystroke
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setPage(0); // Reset to first page on new search
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // ── Delete Confirmation State ──────────────────────────────────────────────
  const [deleteTarget, setDeleteTarget] = useState<MediaResponse | null>(null);
  const [deleting, setDeleting] = useState(false);

  // ── Data Fetching ──────────────────────────────────────────────────────────
  const loadMedia = useCallback(async () => {
    setLoading(true);
    setError(null);
    setLoadFailed(false);
    try {
      const params: mediaApi.ListMediaParams = {
        page: page + 1, // API is 1-indexed
        size: rowsPerPage,
      };
      // If typeFilter prop is provided, use it for the API query
      if (typeFilter) {
        params.media_type = typeFilter;
      }
      // Pass search query to the API for server-side filtering
      if (debouncedSearch.trim()) {
        params.search = debouncedSearch.trim();
      }
      const data = await mediaApi.listMedia(params);
      setMediaData(data);
    } catch (err) {
      if (isServiceUnavailable(err)) {
        setLoadFailed(true);
      } else {
        setError(err instanceof ApiError ? err.message : t("MEDIA_ADMIN.LOAD_FAILED"));
      }
    } finally {
      setLoading(false);
    }
  }, [page, rowsPerPage, typeFilter, debouncedSearch]);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  // ── Client-side filtering by typeFilter (fallback if API doesn't filter) ───
  const filteredItems = useMemo(() => {
    if (!mediaData) return [];
    let result = mediaData.items;
    if (typeFilter) {
      result = filterMediaByType(result, typeFilter);
    }
    return result;
  }, [mediaData, typeFilter]);

  const totalCount = mediaData?.total ?? 0;

  // ── Handlers ───────────────────────────────────────────────────────────────
  const handleRetry = () => {
    void loadMedia();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await mediaApi.deleteMedia(deleteTarget.id);
      setDeleteTarget(null);
      void loadMedia();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("MEDIA_ADMIN.DELETE_FAILED"));
    } finally {
      setDeleting(false);
    }
  };

  // ── Table Columns: ID, Name (letter/word), File URL, Type, Size, Actions ────
  const columns: DataTableColumn<MediaResponse>[] = useMemo(
    () => [
      { id: "id", label: "ID", width: 60 },
      {
        id: "name",
        label: typeFilter === "image" ? t("FORM.CHARACTER") : t("FORM.WORD"),
        width: 180,
        render: (row) => getAssociatedName(row.associations),
      },
      {
        id: "file_url",
        label: t("ANALYTICS.FILE_URL"),
        sortable: false,
        render: (row) => getFileName(row.file_url),
      },
      {
        id: "media_type",
        label: t("ADMIN.TYPE"),
        width: 100,
        sortable: false,
        render: (row) => (
          <Chip
            label={row.media_type}
            size="small"
            color={row.media_type === "video" ? "info" : "default"}
            variant="outlined"
          />
        ),
      },
      {
        id: "size",
        label: t("MEDIA_ADMIN.SIZE"),
        width: 80,
        render: () => "—",
      },
      {
        id: "actions",
        label: t("ADMIN.ACTIONS"),
        width: 70,
        sortable: false,
        render: (row) => (
          <RowActionsMenu
            onEdit={() => router.push(`/${locale}/admin/media/${row.id}/edit`)}
            onDelete={() => setDeleteTarget(row)}
          />
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [typeFilter, t],
  );

  // ── Page title based on typeFilter ─────────────────────────────────────────
  const typeKey = typeFilter === "image" ? ("ADMIN.NAV_IMAGES" as const) : ("ADMIN.NAV_VIDEOS" as const);
  const pageTitle: BilingualText = typeFilter
    ? (tr) => `${tr("ADMIN.MEDIA_LIBRARY")} – ${tr(typeKey)}`
    : "ADMIN.MEDIA_LIBRARY";

  return (
    <>
      <BilingualPageHeader
        title={pageTitle}
        breadcrumbs={[
          { label: "ADMIN.NAV_MEDIA_LIBRARY", navPath: navPathTo("media-library") },
          ...(typeFilter ? [{ label: typeKey }] : []),
        ]}
        action={
          <Button
            variant="contained"
            startIcon={<Add />}
            onClick={() => router.push(`/${locale}/admin/media/upload`)}
          >
            {t("MEDIA_ADMIN.UPLOAD")}
          </Button>
        }
      />

      <Stack spacing={2}>
        {/* Search */}
        <TextField
          placeholder={
            typeFilter === "image"
              ? t("MEDIA_ADMIN.SEARCH_IMAGES")
              : typeFilter === "video"
                ? t("MEDIA_ADMIN.SEARCH_VIDEOS")
                : t("MEDIA_ADMIN.SEARCH_MEDIA")
          }
          size="small"
          value={searchQuery}
          onChange={handleSearchChange}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchRounded sx={{ fontSize: KslFontSizes.lg, color: "text.disabled" }} />
                </InputAdornment>
              ),
            },
          }}
          sx={{ maxWidth: 320 }}
        />

        {/* Error State */}
        {error && (
          <Alert
            severity="error"
            onClose={() => setError(null)}
            action={
              <Button color="inherit" size="small" onClick={handleRetry}>
                {t("BUTTON.RETRY")}
              </Button>
            }
          >
            {error}
          </Alert>
        )}

        {/* Data Table with columns: ID, File name, Type, Linked To, Size, Actions */}
        {loadFailed ? (
          <LostDatabaseConnectionView onRetry={loadMedia} />
        ) : (
          <DataTable<MediaResponse>
            entityLabel={t("FORM.MEDIA")}
            columns={columns}
            rows={filteredItems}
            loading={loading}
            onRowClick={(row) => router.push(`/${locale}/admin/media/${row.id}/edit`)}
            pagination={{
              page,
              rowsPerPage,
              total: totalCount,
            }}
            onPageChange={(newPage) => setPage(newPage)}
            onRowsPerPageChange={(rpp) => {
              setRowsPerPage(rpp);
              setPage(0);
            }}
          />
        )}
      </Stack>

      {/* Delete confirmation */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={t("MEDIA_ADMIN.DELETE_TITLE")}
        message={t("MEDIA_ADMIN.DELETE_MESSAGE")}
        confirmLabel={t("BUTTON.DELETE")}
        loading={deleting}
      />


      {/* Success notification from form submission */}
      <SuccessSnackbar />
    </>
  );
}
