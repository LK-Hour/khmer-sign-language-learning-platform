"use client";

import Search from "@mui/icons-material/Search";
import EmptyState from "@/components/ui/EmptyState";
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  FormControl,
  InputAdornment,
  InputLabel,
  MenuItem,
  Select,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
  type SelectChangeEvent,
} from "@mui/material";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useAuthStore } from "@/store/auth.store";

import {
  listUsers,
  deactivateUser,
  type ListUsersParams,
  type UserResponse,
} from "../api/userAdminApi";
import LostDatabaseConnectionView from "@/components/LostDatabaseConnectionView";
import { ApiError, isServiceUnavailable } from "@/utils/api/client";
import { navPathTo } from "../components/sidebar/navConfig";
import BilingualPageHeader, {
  type BilingualText,
} from "../components/shared/BilingualPageHeader";
import Scrollbar from "../components/shared/Scrollbar";
import StatusChip from "../components/shared/StatusChip";
import RowActionsMenu from "../components/shared/RowActionsMenu";
import {
  tableActionsCellSx,
  tableBodyRowSx,
  tableCardSx,
  tableFooterSx,
  tableHeadRowSx,
} from "../components/shared/tableStyles";
import ConfirmDialog from "../components/shared/ConfirmDialog";
import { useTranslation } from "@/i18n/useTranslation";
import { useAutoRefresh } from "../hooks/useAutoRefresh";

import UserDetailPanel from "./UserDetailPanel";
import { KslFontSizes, KslRadii } from "@/theme/theme";

// ── Exported helper functions ────────────────────────────────────────────────

/**
 * Filter users by role.
 * Returns only users whose account_type matches the given role.
 */
function filterUsersByRole(
  users: UserResponse[],
  role: "admin" | "student"
): UserResponse[] {
  return users.filter((user) => user.account_type === role);
}

/**
 * Filter users by search query (case-insensitive substring match on name or email).
 * Returns all users if query is empty.
 */
function filterUsersBySearch(
  users: UserResponse[],
  query: string
): UserResponse[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return users;
  return users.filter(
    (user) =>
      user.display_name.toLowerCase().includes(trimmed) ||
      (user.email?.toLowerCase().includes(trimmed) ?? false)
  );
}

/**
 * Returns true if destructive actions (delete, deactivate) should be disabled for a user.
 * Destructive actions are disabled for users with the "admin" role.
 */
function isDestructiveActionDisabled(user: UserResponse): boolean {
  return user.account_type === "admin";
}

// ── Types ────────────────────────────────────────────────────────────────────

export interface AdminUserManagerProps {
  /** Optional role filter to restrict displayed users to a specific role */
  roleFilter?: "admin" | "student";
}

type StatusFilter = "all" | "active" | "inactive";

// ── Component ────────────────────────────────────────────────────────────────

/**
 * Admin User Management page orchestrator.
 *
 * Manages pagination state, filter state, loading/error handling,
 * and displays a user table with search, status filter, and action menus.
 * Accepts a roleFilter prop to show only users of a specific role.
 */
export default function AdminUserManager({ roleFilter }: AdminUserManagerProps) {
  const { t } = useTranslation();
  // ── Auth ─────────────────────────────────────────────────────────────────
  const currentUser = useAuthStore((s) => s.user);

  // ── Pagination state ─────────────────────────────────────────────────────
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);

  // ── Filter state ─────────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  // ── Data state ───────────────────────────────────────────────────────────
  const [users, setUsers] = useState<UserResponse[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  // ── Detail panel state ───────────────────────────────────────────────────
  const [selectedUser, setSelectedUser] = useState<UserResponse | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // ── Deactivate confirmation state ────────────────────────────────────────
  const [deactivateTarget, setDeactivateTarget] = useState<UserResponse | null>(null);
  const [deactivating, setDeactivating] = useState(false);

  // ── Fetch users ──────────────────────────────────────────────────────────
  // `silent` skips the loading/error state changes so background auto-refresh
  // (see useAutoRefresh below) doesn't flash a skeleton over the table.
  const fetchUsers = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent ?? false;
    if (!silent) {
      setLoading(true);
      setError(null);
      setLoadFailed(false);
    }

    try {
      const params: ListUsersParams = {
        skip: page * pageSize,
        limit: pageSize,
      };

      // Apply role filter at API level when possible
      if (roleFilter) {
        params.account_type = roleFilter;
      }

      // Apply search at API level
      if (searchQuery.trim()) {
        params.q = searchQuery.trim();
      }

      // Apply status filter at API level
      if (statusFilter === "active") {
        params.is_active = true;
      } else if (statusFilter === "inactive") {
        params.is_active = false;
      }

      const data = await listUsers(params);
      setUsers(data);
      setTotalCount(
        data.length < pageSize
          ? page * pageSize + data.length
          : (page + 1) * pageSize + 1
      );
    } catch (err) {
      if (!silent) {
        if (isServiceUnavailable(err)) {
          setLoadFailed(true);
        } else {
          setError(err instanceof Error ? err.message : t("USERS_ADMIN.FETCH_FAILED"));
        }
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [page, pageSize, roleFilter, searchQuery, statusFilter]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  useAutoRefresh(() => fetchUsers({ silent: true }));

  // ── Client-side filtering (for additional safety) ────────────────────────
  const filteredUsers = useMemo(() => {
    let result = users;

    // Apply role filter client-side as well (in case API doesn't filter)
    if (roleFilter) {
      result = filterUsersByRole(result, roleFilter);
    }

    // Apply search filter client-side
    if (searchQuery.trim()) {
      result = filterUsersBySearch(result, searchQuery);
    }

    // Apply status filter client-side
    if (statusFilter === "active") {
      result = result.filter((u) => u.is_active);
    } else if (statusFilter === "inactive") {
      result = result.filter((u) => !u.is_active);
    }

    return result;
  }, [users, roleFilter, searchQuery, statusFilter]);

  // ── Handlers ─────────────────────────────────────────────────────────────
  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setPage(0);
  };

  const handleStatusFilterChange = (e: SelectChangeEvent) => {
    setStatusFilter(e.target.value as StatusFilter);
    setPage(0);
  };

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
  };

  const handlePageSizeChange = (newPageSize: number) => {
    setPageSize(newPageSize);
    setPage(0);
  };

  const handleRowClick = (user: UserResponse) => {
    setSelectedUser(user);
    setDetailOpen(true);
  };

  const handleDetailClose = () => {
    setDetailOpen(false);
  };

  const handleDeactivate = async () => {
    if (!deactivateTarget) return;
    setDeactivating(true);
    try {
      await deactivateUser(deactivateTarget.id);
      setDeactivateTarget(null);
      void fetchUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("USERS_ADMIN.DEACTIVATE_FAILED"));
    } finally {
      setDeactivating(false);
    }
  };

  // ── Derive page title ────────────────────────────────────────────────────
  const roleKey = roleFilter === "admin" ? ("ADMIN.NAV_ADMIN" as const) : ("ADMIN.NAV_STUDENT" as const);
  const pageTitle: BilingualText = roleFilter
    ? (tr) =>
        `${tr(roleFilter === "admin" ? "PAGE.FILTER_ADMIN" : "PAGE.FILTER_STUDENT")} ${tr("PAGE.USERS")}`
    : "PAGE.USER_MANAGEMENT";

  const pageSubtitle = roleFilter
    ? roleFilter === "admin"
      ? t("PAGE.MANAGE_ADMIN")
      : t("PAGE.MANAGE_STUDENT")
    : t("USERS_ADMIN.MANAGE_ALL");

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <Stack spacing={2}>
      <BilingualPageHeader
        title={pageTitle}
        breadcrumbs={[
          { label: "ADMIN.NAV_USERS", navPath: navPathTo("users") },
          ...(roleFilter ? [{ label: roleKey }] : []),
        ]}
        subtitle={pageSubtitle}
      />

      {/* Search and Status Filters */}
      <Stack
        direction={{ xs: "column", md: "row" }}
        spacing={1.5}
        sx={{ alignItems: { md: "center" } }}
      >
        <TextField
          size="small"
          value={searchQuery}
          onChange={(e) => handleSearchChange(e.target.value)}
          placeholder={t("PAGE.SEARCH_BY_NAME_EMAIL")}
          sx={{ minWidth: { md: 280 }, bgcolor: "background.paper" }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <Search sx={{ fontSize: KslFontSizes.mdPlus, color: "text.secondary" }} />
                </InputAdornment>
              ),
            },
          }}
        />

        <FormControl size="small" sx={{ minWidth: 140 }}>
          <InputLabel>{t("PAGE.FILTER_STATUS")}</InputLabel>
          <Select
            value={statusFilter}
            label={t("ADMIN.STATUS")}
            onChange={handleStatusFilterChange}
          >
            <MenuItem value="all">{t("PAGE.FILTER_ALL")}</MenuItem>
            <MenuItem value="active">{t("PAGE.FILTER_ACTIVE")}</MenuItem>
            <MenuItem value="inactive">{t("PAGE.FILTER_INACTIVE")}</MenuItem>
          </Select>
        </FormControl>
      </Stack>

      {/* Error state */}
      {error && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={() => fetchUsers()}>
              {t("PAGE.RETRY")}
            </Button>
          }
        >
          {error}
        </Alert>
      )}

      {/* Table */}
      {loadFailed ? (
        <LostDatabaseConnectionView onRetry={() => fetchUsers()} />
      ) : loading ? (
        <Card>
          <Box sx={{ p: 2 }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} height={48} sx={{ mb: 1 }} />
            ))}
          </Box>
        </Card>
      ) : (
        <Card sx={tableCardSx}>
          <TableContainer component={Scrollbar}>
            <Table sx={{ minWidth: 860 }}>
              <TableHead>
                <TableRow sx={tableHeadRowSx}>
                  <TableCell>{t("PAGE.NAME")}</TableCell>
                  <TableCell>{t("PAGE.EMAIL")}</TableCell>
                  <TableCell>{t("PAGE.ROLE")}</TableCell>
                  <TableCell>{t("PAGE.PROVIDER")}</TableCell>
                  <TableCell>{t("PAGE.FILTER_ACTIVE")}</TableCell>
                  <TableCell>{t("PAGE.JOINED")}</TableCell>
                  <TableCell align="right">{t("PAGE.ACTIONS")}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredUsers.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center" sx={{ py: 6, borderBottom: "none" }}>
                      <EmptyState
                        bare
                        title={t("PAGE.NO_USERS_FOUND")}
                      />
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredUsers.map((user) => (
                    <TableRow
                      key={user.id}
                      hover
                      tabIndex={0}
                      sx={tableBodyRowSx(true)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleRowClick(user);
                        }
                      }}
                      onClick={() => handleRowClick(user)}
                    >
                      <TableCell>
                        <Typography
                          sx={{ fontWeight: 600, fontSize: KslFontSizes.sm }}
                        >
                          {user.display_name}
                        </Typography>
                      </TableCell>
                      <TableCell>{user.email ?? "—"}</TableCell>
                      <TableCell>
                        <Chip
                          label={user.account_type}
                          size="small"
                          sx={{
                            textTransform: "capitalize",
                            fontWeight: 700,
                            fontSize: KslFontSizes.xs,
                            borderRadius: `${KslRadii.xs}px`,
                          }}
                        />
                      </TableCell>
                      <TableCell sx={{ textTransform: "capitalize" }}>
                        {user.auth_provider}
                      </TableCell>
                      <TableCell>
                        <StatusChip
                          variant={user.is_active ? "active" : "inactive"}
                        />
                      </TableCell>
                      <TableCell>
                        {new Date(user.created_at).toLocaleDateString()}
                      </TableCell>
                      <TableCell
                        onClick={(e) => e.stopPropagation()}
                        sx={tableActionsCellSx}
                      >
                        <RowActionsMenu
                          onPreview={() => handleRowClick(user)}
                          onDelete={
                            isDestructiveActionDisabled(user)
                              ? undefined
                              : () => setDeactivateTarget(user)
                          }
                          disabled={isDestructiveActionDisabled(user)}
                          disabledReason={t("PAGE.ACTIONS_DISABLED_ADMIN")}
                          deleteLabel={t("PAGE.DEACTIVATE")}
                        />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <Box sx={tableFooterSx}>
            <TablePagination
              component="div"
              count={totalCount}
              page={page}
              rowsPerPage={pageSize}
              onPageChange={(_, newPage) => handlePageChange(newPage)}
              onRowsPerPageChange={(e) =>
                handlePageSizeChange(parseInt(e.target.value, 10))
              }
              rowsPerPageOptions={[5, 10, 25, 50]}
            />
          </Box>
        </Card>
      )}

      {/* Deactivate confirmation */}
      <ConfirmDialog
        open={deactivateTarget !== null}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={handleDeactivate}
        title={t("PAGE.DEACTIVATE")}
        message={t("USERS_ADMIN.DEACTIVATE_CONFIRM").replace("{name}", deactivateTarget?.display_name ?? "")}
        confirmLabel={t("PAGE.DEACTIVATE")}
        loading={deactivating}
      />

      {/* Detail panel */}
      <UserDetailPanel
        user={selectedUser}
        open={detailOpen}
        onClose={handleDetailClose}
        currentAdminId={currentUser?.id ?? null}
      />
    </Stack>
  );
}
