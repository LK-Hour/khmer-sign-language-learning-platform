"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Skeleton, Stack } from "@mui/material";

import { listUnits } from "../../api/adminApi";
import type { AdminUnit } from "../../api/types";
import { ApiError } from "@/utils/api/client";
import type { NavTreeNodeConfig } from "./navTypes";
import NavTreeItem from "./NavTreeItem";
import { pillLeft } from "./treeGeometry";
import type { Locale } from "@/i18n/config";
import { useLocale } from "@/i18n/locale-context";
import { useTranslation } from "@/i18n/useTranslation";
import { KslFontSizes } from "@/theme/theme";

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Transform fetched units into NavTreeNodeConfig[] with quiz paths.
 */
function transformUnits(
  units: AdminUnit[],
  track: "finger" | "word_detection",
  locale: Locale,
): NavTreeNodeConfig[] {
  const pathSegment = track === "finger" ? "finger-spelling" : "word-detection";
  return units.map((unit) => ({
    id: `exercise-${track}-unit-${unit.id}`,
    title:
      locale === "kh"
        ? unit.name_kh || unit.name_en
        : unit.name_en || unit.name_kh,
    path: `/admin/learning/exercise/${pathSegment}/${unit.id}`,
  }));
}

// ── Props ────────────────────────────────────────────────────────────────────

export interface DynamicExerciseNavProps {
  track: "finger" | "word_detection";
  depth: number;
  /** IDs from the root down to the node that hosts this list */
  ancestorIds: string[];
  expandedIds: Set<string>;
  onToggle: (id: string, ancestorIds: string[]) => void;
  onNavigate?: () => void;
}

// ── Component ────────────────────────────────────────────────────────────────

export default function DynamicExerciseNav({
  track,
  depth,
  ancestorIds,
  expandedIds,
  onToggle,
  onNavigate,
}: DynamicExerciseNavProps) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [units, setUnits] = useState<AdminUnit[] | null>(null);
  const locale = useLocale();

  // Cache the raw units; titles are derived per render so switching language needs no refetch.
  const cacheRef = useRef<AdminUnit[] | null>(null);

  const nodes = useMemo(
    () => (units ? transformUnits(units, track, locale) : null),
    [units, track, locale],
  );

  const fetchUnits = useCallback(async () => {
    if (cacheRef.current) {
      setUnits(cacheRef.current);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await listUnits(track);
      cacheRef.current = data;
      setUnits(data);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ADMIN.LOAD_UNITS_FAILED"),
      );
    } finally {
      setLoading(false);
    }
  }, [track, t]);

  // Fetch on mount
  useEffect(() => {
    fetchUnits();
  }, [fetchUnits]);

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
            <Button size="small" onClick={fetchUnits}>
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
