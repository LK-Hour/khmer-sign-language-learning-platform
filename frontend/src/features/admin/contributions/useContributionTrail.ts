"use client";

import { useEffect, useState } from "react";

import type { BilingualBreadcrumb } from "../components/shared/BilingualPageHeader";
import { navPathTo } from "../components/sidebar/navConfig";
import * as contributionsApi from "../api/contributionsAdminApi";
import type { ContributionTreeNode } from "../api/contributionsAdminApi";

/** Path from the root of the contribution tree down to the node with `id` (unit → chapter → lesson). */
function findTrail(
  nodes: ContributionTreeNode[],
  id: number,
): ContributionTreeNode[] | null {
  for (const node of nodes) {
    if (node.node_type === "lesson" && node.id === id) return [node];
    const rest = findTrail(node.children, id);
    if (rest) return [node, ...rest];
  }
  return null;
}

/**
 * The unit / chapter / word a contribution page belongs to, looked up in the same
 * tree the sidebar shows. `trail` is empty when the word is not in the tree or the
 * tree failed to load; the page then falls back to its own data.
 */
export function useContributionTrail(lessonId: number | null) {
  const [result, setResult] = useState<{ lessonId: number; trail: ContributionTreeNode[] } | null>(
    null,
  );

  useEffect(() => {
    if (lessonId === null) return;
    let cancelled = false;
    contributionsApi
      .getContributionTree()
      .then((tree) => findTrail(tree, lessonId) ?? [])
      .catch(() => [])
      .then((trail) => {
        if (!cancelled) setResult({ lessonId, trail });
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId]);

  const ready = result !== null && result.lessonId === lessonId;
  return { trail: ready ? result.trail : [], loading: lessonId !== null && !ready };
}

/** Breadcrumbs for a contribution page: Data Contribution › Unit › Chapter › Word. */
export function contributionBreadcrumbs(
  trail: ContributionTreeNode[],
  locale: string,
  options: {
    /** Link the word crumb back to the word's contribution list (for pages below it). */
    linkWord?: boolean;
    /** Used when the word is not in the tree. */
    fallbackWord?: { id: number | null; en: string | null; kh: string };
  } = {},
): BilingualBreadcrumb[] {
  // Sidebar IDs mirror DynamicContributionNav: contrib-unit-{id} › contrib-chapter-{id}.
  const navPath = navPathTo("data-contribution");
  const crumbs: BilingualBreadcrumb[] = [{ label: "ADMIN.NAV_DATA_CONTRIBUTION", navPath: [...navPath] }];
  for (const node of trail) {
    const label = { en: node.name_en, kh: node.name_kh };
    if (node.node_type === "lesson") {
      crumbs.push({
        label,
        href: options.linkWord ? `/${locale}/admin/contributions/${node.id}` : undefined,
      });
    } else {
      navPath.push(`contrib-${node.node_type}-${node.id}`);
      crumbs.push({ label, navPath: [...navPath] });
    }
  }
  const fallback = options.fallbackWord;
  if (trail.length === 0 && fallback) {
    crumbs.push({
      label: { en: fallback.en, kh: fallback.kh },
      href:
        options.linkWord && fallback.id !== null
          ? `/${locale}/admin/contributions/${fallback.id}`
          : undefined,
    });
  }
  return crumbs;
}
