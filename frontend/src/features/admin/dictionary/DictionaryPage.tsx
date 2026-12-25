"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Add from "@mui/icons-material/Add";
import { Alert, Box, Button } from "@mui/material";
import LostDatabaseConnectionView from "@/components/LostDatabaseConnectionView";
import BilingualCell from "../components/shared/BilingualCell";
import { navPathTo } from "../components/sidebar/navConfig";
import BilingualPageHeader from "../components/shared/BilingualPageHeader";
import SearchInput from "../components/shared/SearchInput";
import DataTable, { type DataTableColumn } from "../components/shared/DataTable";
import StatusChip from "../components/shared/StatusChip";
import RowActionsMenu from "../components/shared/RowActionsMenu";
import {
  listCharacters,
  listWords,
  type DictionaryItem,
  type PaginatedDictionaryResponse,
} from "../api/dictionaryAdminApi";
import { ApiError, isServiceUnavailable } from "@/utils/api/client";
import { useLocale } from "@/i18n/locale-context";
import SuccessSnackbar from "../components/shared/SuccessSnackbar";
import { useTranslation } from "@/i18n/useTranslation";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DictionaryPageProps {
  type: "characters" | "words";
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function DictionaryPage({ type }: DictionaryPageProps) {
  const router = useRouter();
  const locale = useLocale();
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [data, setData] = useState<PaginatedDictionaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const titleKey = type === "characters" ? "FORM.CHARACTERS" : "FORM.WORDS";
  const title = t(titleKey);
  const basePath = `/${locale}/admin/dictionary/${type}`;

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(0);
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  // Fetch data from API
  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setLoadFailed(false);
    try {
      const params = {
        page: page + 1, // API is 1-indexed
        size: rowsPerPage,
        ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
      };
      const fetcher = type === "characters" ? listCharacters : listWords;
      const result = await fetcher(params);
      setData(result);
    } catch (err) {
      if (isServiceUnavailable(err)) {
        setLoadFailed(true);
      } else {
        setError(err instanceof ApiError ? err.message : t("ADMIN.LOAD_FAILED"));
      }
    } finally {
      setLoading(false);
    }
  }, [page, rowsPerPage, debouncedSearch, type, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Table columns
  const columns: DataTableColumn<DictionaryItem>[] = [
    { id: "id", label: "ID", width: 80 },
    {
      id: "name_kh",
      label: t("ADMIN.NAME_KH"),
      render: (row) => <BilingualCell kh={row.name_kh} en={row.name_en} />,
    },
    { id: "media_count", label: t("DICT_ADMIN.MEDIA_COUNT"), width: 120 },
    {
      id: "is_active",
      label: t("ADMIN.STATUS"),
      width: 120,
      render: (row) => (
        <StatusChip variant={row.is_active ? "published" : "draft"} />
      ),
    },
    {
      id: "created_at",
      label: t("ADMIN.CREATED_AT"),
      width: 180,
      render: (row) =>
        row.created_at
          ? new Date(row.created_at).toLocaleDateString()
          : "—",
    },
    {
      id: "actions",
      label: t("ADMIN.ACTIONS"),
      width: 80,
      sortable: false,
      render: (row) => (
        <RowActionsMenu
          onEdit={() => router.push(`${basePath}/${row.id}/edit`)}
        />
      ),
    },
  ];

  return (
    <Box>
      <BilingualPageHeader
        title={titleKey}
        breadcrumbs={[
          { label: "FORM.DICTIONARY", navPath: navPathTo("dictionary") },
          { label: titleKey },
        ]}
        action={
          <Button
            variant="contained"
            startIcon={<Add />}
            onClick={() => router.push(`${basePath}/create`)}
          >
            {type === "characters" ? t("PAGE.CREATE_CHARACTER") : t("PAGE.CREATE_WORD")}
          </Button>
        }
      />

      {/* Search row */}
      <Box sx={{ display: "flex", gap: 2, mb: 3 }}>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={
            type === "characters" ? t("DICT_ADMIN.SEARCH_CHARACTERS") : t("DICT_ADMIN.SEARCH_WORDS")
          }
          sx={{ width: { xs: "100%", sm: 260 } }}
        />
      </Box>

      {/* Error */}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {loadFailed ? (
        <LostDatabaseConnectionView onRetry={loadData} />
      ) : (
        <DataTable<DictionaryItem>
          entityLabel={title}
          columns={columns}
          rows={data?.items ?? []}
          loading={loading}
          onRowClick={(row) => router.push(`${basePath}/${row.id}/edit`)}
          pagination={{
            page,
            rowsPerPage,
            total: data?.total ?? 0,
          }}
          onPageChange={setPage}
          onRowsPerPageChange={(rpp) => {
            setRowsPerPage(rpp);
            setPage(0);
          }}
        />
      )}

      {/* Success notification from form submission */}
      <SuccessSnackbar />
    </Box>
  );
}
