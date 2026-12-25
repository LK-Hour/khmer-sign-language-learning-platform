"use client";

import { useEffect, useMemo } from "react";
import { usePathname } from "next/navigation";
import { List, ListSubheader } from "@mui/material";
import NavTreeItem from "./NavTreeItem";
import { findAncestorIds, stripLocalePrefix } from "./navUtils";
import { NAV_CONFIG } from "./navConfig";
import type { NavSectionConfig } from "./navConfig";
import { useAdminUiStore } from "../../store/adminUi.store";
import { useTranslation } from "@/i18n/useTranslation";
import { KslFontSizes } from "@/theme/theme";

interface NavSectionProps {
  section: NavSectionConfig;
  onNavigate?: () => void;
}

export default function NavSection({ section, onNavigate }: NavSectionProps) {
  const pathname = usePathname();
  const expandedNavIds = useAdminUiStore((state) => state.expandedNavIds);
  const toggleNavNode = useAdminUiStore((state) => state.toggleNavNode);
  const expandNavNodes = useAdminUiStore((state) => state.expandNavNodes);
  const { t } = useTranslation();

  // Convert string[] to Set<string> for efficient lookup by NavTreeItem
  const expandedIds = useMemo(() => new Set(expandedNavIds), [expandedNavIds]);

  // Reveal the active leaf when the route changes. The sidebar is an accordion (one open
  // branch per level), so this replaces the expanded set with just the leaf's ancestors
  // rather than adding to it, which also tidies up any older state with several branches open.
  useEffect(() => {
    // Collect all items across all sections for full tree traversal
    const allItems = NAV_CONFIG.flatMap((s) => s.items);
    // Nav paths have no locale segment, but usePathname() always does.
    const ancestors = findAncestorIds(allItems, stripLocalePrefix(pathname));
    if (ancestors.length > 0) {
      expandNavNodes(ancestors);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return (
    <List
      disablePadding
      subheader={
        <ListSubheader
          disableSticky
          disableGutters
          sx={{
            fontSize: KslFontSizes["2xs"],
            fontWeight: 700,
            lineHeight: 1.5,
            textTransform: "uppercase",
            letterSpacing: "0.08em",
            color: "text.secondary",
            px: 1,
            pt: 2.5,
            pb: 1,
          }}
        >
          {t(section.title as Parameters<typeof t>[0])}
        </ListSubheader>
      }
    >
      {section.items.map((item) => (
        <NavTreeItem
          key={item.id}
          node={item}
          depth={0}
          expandedIds={expandedIds}
          onToggle={toggleNavNode}
          onNavigate={onNavigate}
        />
      ))}
    </List>
  );
}
