"use client";

import {
  Alert,
  Button,
  CircularProgress,
  Divider,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem,
  Snackbar,
} from "@mui/material";
import AccountTreeRounded from "@mui/icons-material/AccountTreeRounded";
import FileDownloadRounded from "@mui/icons-material/FileDownloadRounded";
import FolderZipRounded from "@mui/icons-material/FolderZipRounded";
import KeyboardArrowDownRounded from "@mui/icons-material/KeyboardArrowDownRounded";
import LayersRounded from "@mui/icons-material/LayersRounded";
import SignLanguageRounded from "@mui/icons-material/SignLanguageRounded";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import type { Locale } from "@/i18n/config";
import type { TranslationKey } from "@/i18n/translations";
import { useTranslation } from "@/i18n/useTranslation";
import { ApiError } from "@/utils/api/client";

import {
  exportContributions,
  getContributionTree,
  type ContributionExportScope,
  type ContributionTreeNode,
} from "../api/contributionsAdminApi";
import { KslFontSizes, KslRadii } from "@/theme/theme";

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Unit → chapter (level) → lesson (class) path down to `lessonId`, or null. */
function findLessonPath(
  nodes: ContributionTreeNode[],
  lessonId: number,
): ContributionTreeNode[] | null {
  for (const node of nodes) {
    if (node.node_type === "lesson" && node.id === lessonId) return [node];
    const rest = findLessonPath(node.children, lessonId);
    if (rest) return [node, ...rest];
  }
  return null;
}

function localizedName(node: ContributionTreeNode, locale: Locale): string {
  return locale === "kh" ? node.name_kh || node.name_en : node.name_en || node.name_kh;
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before freeing the blob.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface ScopeOption {
  key: string;
  target: ContributionExportScope;
  labelKey: TranslationKey;
  secondary: string;
  icon: ReactNode;
}

type Notice = { severity: "success" | "warning" | "error"; message: string };

// ── Component ────────────────────────────────────────────────────────────────

export interface ContributionExportMenuProps {
  /** The class (lesson) the admin is viewing; unit and level scopes are its ancestors. */
  lessonId: number;
}

/**
 * "Export" button that downloads approved contribution videos as a ZIP, for
 * everything or for the unit / level / class the admin is currently in.
 */
export default function ContributionExportMenu({ lessonId }: ContributionExportMenuProps) {
  const { t, locale } = useTranslation();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [path, setPath] = useState<ContributionTreeNode[] | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  // The tree is only needed to name and scope the current unit/level/class.
  // If it fails, "All contributions" still works.
  useEffect(() => {
    let cancelled = false;
    getContributionTree()
      .then((tree) => {
        if (!cancelled) setPath(findLessonPath(tree, lessonId));
      })
      .catch(() => {
        if (!cancelled) setPath(null);
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId]);

  const options = useMemo<ScopeOption[]>(() => {
    const result: ScopeOption[] = [
      {
        key: "all",
        target: { scope: "all" },
        labelKey: "CONTRIBUTION.EXPORT_ALL",
        secondary: t("CONTRIBUTION.EXPORT_ALL_HINT"),
        icon: <FolderZipRounded fontSize="small" />,
      },
    ];
    const [unit, chapter, lesson] = path ?? [];
    if (unit) {
      result.push({
        key: `unit-${unit.id}`,
        target: { scope: "unit", scopeId: unit.id },
        labelKey: "CONTRIBUTION.EXPORT_UNIT",
        secondary: localizedName(unit, locale),
        icon: <AccountTreeRounded fontSize="small" />,
      });
    }
    if (chapter) {
      result.push({
        key: `chapter-${chapter.id}`,
        target: { scope: "chapter", scopeId: chapter.id },
        labelKey: "CONTRIBUTION.EXPORT_LEVEL",
        secondary: localizedName(chapter, locale),
        icon: <LayersRounded fontSize="small" />,
      });
    }
    if (lesson) {
      result.push({
        key: `lesson-${lesson.id}`,
        target: { scope: "lesson", scopeId: lesson.id },
        labelKey: "CONTRIBUTION.EXPORT_CLASS",
        secondary: localizedName(lesson, locale),
        icon: <SignLanguageRounded fontSize="small" />,
      });
    }
    return result;
  }, [path, locale, t]);

  const handleExport = async (option: ScopeOption) => {
    setAnchorEl(null);
    setBusyKey(option.key);
    try {
      const result = await exportContributions(option.target);
      saveBlob(result.blob, result.filename);
      setNotice(
        result.missingCount > 0
          ? {
              severity: "warning",
              message: t("CONTRIBUTION.EXPORT_MISSING").replace(
                "{missing}",
                String(result.missingCount),
              ),
            }
          : {
              severity: "success",
              message: t("CONTRIBUTION.EXPORT_SUCCESS").replace(
                "{count}",
                String(result.videoCount),
              ),
            },
      );
    } catch (err) {
      setNotice({
        severity: "error",
        message: err instanceof ApiError && err.message ? err.message : t("CONTRIBUTION.EXPORT_FAILED"),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const busy = busyKey !== null;
  const open = Boolean(anchorEl);

  return (
    <>
      <Button
        variant="outlined"
        color="inherit"
        onClick={(e) => setAnchorEl(e.currentTarget)}
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={open || undefined}
        startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <FileDownloadRounded />}
        endIcon={busy ? undefined : <KeyboardArrowDownRounded />}
        sx={(theme) => ({
          height: 40,
          flexShrink: 0,
          px: 1.75,
          borderRadius: `${KslRadii.md}px`,
          borderColor: theme.palette.divider,
          fontWeight: 600,
          whiteSpace: "nowrap",
        })}
      >
        {busy ? t("CONTRIBUTION.EXPORT_PREPARING") : t("CONTRIBUTION.EXPORT")}
      </Button>

      <Menu
        anchorEl={anchorEl}
        open={open}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ horizontal: "right", vertical: "bottom" }}
        transformOrigin={{ horizontal: "right", vertical: "top" }}
        slotProps={{ paper: { sx: { minWidth: 260, mt: 0.75 } } }}
      >
        <ListSubheader sx={{ lineHeight: "32px", fontSize: KslFontSizes.xs, fontWeight: 600 }}>
          {t("CONTRIBUTION.EXPORT_MENU_TITLE")}
        </ListSubheader>
        {options.flatMap((option, index) => [
          // Separate the global export from the scoped ones.
          index === 1 ? <Divider key="divider" /> : null,
          <MenuItem key={option.key} onClick={() => handleExport(option)}>
            <ListItemIcon>{option.icon}</ListItemIcon>
            <ListItemText
              primary={t(option.labelKey)}
              secondary={option.secondary}
              slotProps={{
                primary: { sx: { fontSize: KslFontSizes.sm, fontWeight: 600 } },
                secondary: { noWrap: true, sx: { maxWidth: 220 } },
              }}
            />
          </MenuItem>,
        ])}
      </Menu>

      <Snackbar
        open={notice !== null}
        autoHideDuration={notice?.severity === "success" ? 4000 : 8000}
        onClose={() => setNotice(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        {notice ? (
          <Alert
            onClose={() => setNotice(null)}
            severity={notice.severity}
            variant="filled"
            sx={{ width: "100%" }}
          >
            {notice.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </>
  );
}
