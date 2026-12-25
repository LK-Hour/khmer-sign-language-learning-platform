"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Skeleton, Stack } from "@mui/material";

import {
  getContributionTree,
  type ContributionTreeNode,
} from "../../api/contributionsAdminApi";
import { ApiError } from "@/utils/api/client";
import type { Locale } from "@/i18n/config";
import { useLocale } from "@/i18n/locale-context";
import type { NavTreeNodeConfig } from "./navTypes";
import NavTreeItem from "./NavTreeItem";
import { pillLeft } from "./treeGeometry";
import { useTranslation } from "@/i18n/useTranslation";
import { KslFontSizes } from "@/theme/theme";

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Transform the API contribution tree into NavTreeNodeConfig[].
 * - unit nodes → parent with id: `contrib-unit-{id}`
 * - chapter nodes → parent with id: `contrib-chapter-{id}`
 * - lesson/word nodes → leaf with path: `/admin/contributions/{id}`
 */
function localizedName(node: ContributionTreeNode, locale: Locale): string {
  return locale === "kh"
    ? node.name_kh || node.name_en
    : node.name_en || node.name_kh;
}

function transformTree(
  nodes: ContributionTreeNode[],
  locale: Locale,
): NavTreeNodeConfig[] {
  return nodes.map((node) => {
    const title = localizedName(node, locale);
    switch (node.node_type) {
      case "unit":
        return {
          id: `contrib-unit-${node.id}`,
          title,
          badge: node.pending_count,
          children: transformTree(node.children, locale),
        };
      case "chapter":
        return {
          id: `contrib-chapter-${node.id}`,
          title,
          badge: node.pending_count,
          children: transformTree(node.children, locale),
        };
      case "lesson":
      default:
        return {
          id: `contrib-lesson-${node.id}`,
          title,
          badge: node.pending_count,
          path: `/admin/contributions/${node.id}`,
        };
    }
  });
}

// ── Props ────────────────────────────────────────────────────────────────────

export interface DynamicContributionNavProps {
  depth: number;
  /** IDs from the root down to the "Data Contribution" node that hosts this tree */
  ancestorIds: string[];
  expandedIds: Set<string>;
  onToggle: (id: string, ancestorIds: string[]) => void;
  onNavigate?: () => void;
}

// ── Component ────────────────────────────────────────────────────────────────

export default function DynamicContributionNav({
  depth,
  ancestorIds,
  expandedIds,
  onToggle,
  onNavigate,
}: DynamicContributionNavProps) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tree, setTree] = useState<ContributionTreeNode[] | null>(null);
  const locale = useLocale();

  // Cache the raw API result to avoid re-fetching on expand/collapse cycles.
  // Titles are derived per render so switching language needs no refetch.
  const cacheRef = useRef<ContributionTreeNode[] | null>(null);

  const nodes = useMemo(
    () => (tree ? transformTree(tree, locale) : null),
    [tree, locale],
  );

  const fetchTree = useCallback(async () => {
    // Use cache if available
    if (cacheRef.current) {
      setTree(cacheRef.current);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await getContributionTree();
      cacheRef.current = data;
      setTree(data);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ADMIN.LOAD_CONTRIBUTION_TREE_FAILED"),
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  // Fetch on mount
  useEffect(() => {
    fetchTree();
  }, [fetchTree]);

  // ── Loading state ────────────────────────────────────────────────────────

  if (loading) {
    return (
      <Stack spacing={0.5} sx={{ pl: `${pillLeft(depth)}px`, pr: 1.5, py: 0.5 }}>
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} variant="rounded" height={28} />
        ))}
      </Stack>
    );
  }

  // ── Error state ──────────────────────────────────────────────────────────

  if (error) {
    return (
      <Stack spacing={1} sx={{ pl: `${pillLeft(depth)}px`, pr: 1.5, py: 0.5 }}>
        <Alert
          severity="error"
          variant="outlined"
          sx={{ fontSize: KslFontSizes.xs, py: 0.5 }}
          action={
            <Button size="small" onClick={fetchTree}>
              {t("BUTTON.RETRY")}
            </Button>
          }
        >
          {error}
        </Alert>
      </Stack>
    );
  }

  // ── Empty state ──────────────────────────────────────────────────────────

  if (!nodes || nodes.length === 0) {
    return null;
  }

  // ── Render tree nodes ────────────────────────────────────────────────────

  return (
    <>
      {nodes.map((node, index) => (
        <NavTreeItem
          key={node.id}
          node={node}
          depth={depth}
          ancestorIds={ancestorIds}
          expandedIds={expandedIds}
          onToggle={onToggle}
          onNavigate={onNavigate}
          isLast={index === nodes.length - 1}
        />
      ))}
    </>
  );
}
