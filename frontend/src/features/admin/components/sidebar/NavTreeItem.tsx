"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Box,
  Collapse,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import type { NavTreeNodeConfig } from "./navTypes";
import { alpha, keyframes, type Theme } from "@mui/material/styles";
import { primaryTint } from "../../theme/tones";
import { useTranslation } from "@/i18n/useTranslation";
import { useLocale } from "@/i18n/locale-context";

import DynamicContributionNav from "./DynamicContributionNav";
import {
  ELBOW_RADIUS,
  ELBOW_WIDTH,
  LINE_WIDTH,
  ROW_HEIGHT,
  pillLeft,
  trunkX,
} from "./treeGeometry";
import DynamicExerciseNav from "./DynamicExerciseNav";
import { useAdminUiStore } from "../../store/adminUi.store";
import { KslFontSizes } from "@/theme/theme";

/** Wait for the parent's Collapse to finish opening before scrolling to the row. */
const REVEAL_DELAY_MS = 300;
const FLASH_MS = 1400;

// Brief glow on a row revealed from elsewhere (e.g. a breadcrumb), so the eye finds it.
const revealFlash = keyframes`
  0%, 100% { box-shadow: 0 0 0 0 transparent; }
  25%, 60% { box-shadow: 0 0 0 2px var(--reveal-color); }
`;

export interface NavTreeItemProps {
  node: NavTreeNodeConfig;
  depth: number;
  expandedIds: Set<string>;
  /** `ancestorIds` lets the store keep the path to this node open and close its siblings. */
  onToggle: (id: string, ancestorIds: string[]) => void;
  onNavigate?: () => void;
  /** Whether this item is the last sibling in its group */
  isLast?: boolean;
  /** IDs from the root down to this node's parent (empty for top-level items) */
  ancestorIds?: string[];
}

const activeStyles = {
  bgcolor: (theme: Theme) => primaryTint(theme),
  color: "primary.main",
  fontWeight: 700,
  "&:hover": { bgcolor: (theme: Theme) => primaryTint(theme, "hover") },
};

const expandedStyles = {
  bgcolor: "action.hover",
  color: "text.primary",
  fontWeight: 600,
  "&:hover": { bgcolor: "action.selected" },
};

const inactiveStyles = {
  color: "text.secondary",
  "&:hover": { bgcolor: "action.hover", color: "text.primary" },
};

/**
 * Tree lines use an opaque colour: the elbow's curve starts on top of the trunk, and with a
 * translucent colour (like `divider`) that overlap shows up as a darker patch.
 */
const lineColor = (theme: Theme) =>
  theme.palette.mode === "dark" ? theme.palette.grey[700] : theme.palette.grey[300];

/** A straight vertical piece of tree line. */
const trunkSx = {
  position: "absolute",
  width: 0,
  borderLeft: `${LINE_WIDTH}px solid`,
  borderColor: lineColor,
} as const;

const NO_ANCESTORS: string[] = [];

export default function NavTreeItem({
  node,
  depth,
  expandedIds,
  onToggle,
  onNavigate,
  isLast = false,
  ancestorIds = NO_ANCESTORS,
}: NavTreeItemProps) {
  const pathname = usePathname();
  const { t } = useTranslation();
  const locale = useLocale();
  const buttonRef = useRef<HTMLDivElement>(null);
  const [flashing, setFlashing] = useState(false);
  const focusRequest = useAdminUiStore((state) =>
    state.navFocusRequest?.id === node.id ? state.navFocusRequest : null,
  );
  const clearNavFocusRequest = useAdminUiStore((state) => state.clearNavFocusRequest);

  // Asked to reveal this row (from a breadcrumb): scroll to it, focus it and flash it.
  useEffect(() => {
    if (!focusRequest) return;
    const timer = window.setTimeout(() => {
      const button = buttonRef.current;
      if (!button) return;
      button.scrollIntoView({ block: "nearest", behavior: "smooth" });
      button.focus({ preventScroll: true });
      setFlashing(true);
      clearNavFocusRequest();
    }, REVEAL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [focusRequest, clearNavFocusRequest]);

  useEffect(() => {
    if (!flashing) return;
    const timer = window.setTimeout(() => setFlashing(false), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [flashing]);

  const isLeaf = Boolean(node.path) && !node.children && !node.dynamic;
  const isParent = Boolean(node.children) || Boolean(node.dynamic);
  const isExpanded = expandedIds.has(node.id);
  const localizedPath = node.path ? `/${locale}${node.path}` : undefined;
  const isActive = isLeaf && pathname === localizedPath;

  const Icon = node.icon;
  const translatedTitle = t(node.title as Parameters<typeof t>[0]);

  // Items below the top level hang off their parent's trunk line.
  const showConnector = depth > 0;
  const lineX = trunkX(depth);
  const ROW_CENTER = ROW_HEIGHT / 2;
  // Gap between an expanded parent's row and its children; the trunk reaches back across it
  // so the line visibly starts at the parent instead of floating below it.
  const PARENT_GAP = 4;

  // Path passed to descendants so their toggles know which branch to keep open.
  const childAncestorIds = [...ancestorIds, node.id];

  const handleClick = () => {
    if (isParent) {
      onToggle(node.id, ancestorIds);
      // If the parent has its own path, also navigate to it
      if (node.path) {
        onNavigate?.();
      }
    } else if (isLeaf) {
      onNavigate?.();
    }
  };

  // For leaf nodes, wrap in next/link for client-side navigation
  // For parent nodes with a path, also wrap in link so clicking navigates + expands
  const linkProps = isLeaf
    ? { component: Link, href: localizedPath! }
    : isParent && localizedPath
      ? { component: Link, href: localizedPath }
      : {};

  return (
    // Outer container wraps BOTH this item's row and its expanded children,
    // so the trunk line for a non-last sibling stretches across the entire
    // expanded subtree height instead of stopping at the row's own bottom.
    <Box sx={{ position: "relative" }}>
      {/* Trunk: for a non-last sibling it runs the full height of this item and its expanded
          children, so it reaches the next sibling. For the last sibling it stops where the
          elbow's curve takes over. */}
      {showConnector && (
        <Box
          aria-hidden
          sx={{
            ...trunkSx,
            left: lineX,
            top: 0,
            ...(isLast ? { height: ROW_CENTER - ELBOW_RADIUS } : { bottom: 0 }),
          }}
        />
      )}

      {/* Elbow: leaves the trunk with a rounded corner and runs into this item's pill. */}
      {showConnector && (
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            left: lineX,
            top: ROW_CENTER - ELBOW_RADIUS,
            width: ELBOW_WIDTH,
            height: ELBOW_RADIUS,
            borderLeft: `${LINE_WIDTH}px solid`,
            borderBottom: `${LINE_WIDTH}px solid`,
            borderColor: lineColor,
            borderBottomLeftRadius: ELBOW_RADIUS,
          }}
        />
      )}

      <Box
        sx={{
          position: "relative",
          ml: `${pillLeft(depth)}px`,
          pb: isParent && isExpanded ? `${PARENT_GAP}px` : 0,
        }}
      >
        {/* Bridges the gap under an expanded parent, so its children's trunk starts at the row. */}
        {isParent && isExpanded && (
          <Box
            aria-hidden
            sx={{
              ...trunkSx,
              left: trunkX(depth + 1) - pillLeft(depth),
              bottom: 0,
              height: PARENT_GAP,
            }}
          />
        )}
        <ListItemButton
          {...linkProps}
          ref={buttonRef}
          onClick={handleClick}
          sx={{
            minHeight: ROW_HEIGHT,
            borderRadius: 1,
            px: 1.5,
            py: 0.25,
            pl: showConnector ? 1.25 : 1.5,
            ...(isActive ? activeStyles : isParent && isExpanded ? expandedStyles : inactiveStyles),
            ...(flashing && {
              "--reveal-color": (theme: Theme) => alpha(theme.palette.primary.main, 0.55),
              animation: `${revealFlash} ${FLASH_MS}ms ease-in-out`,
              "@media (prefers-reduced-motion: reduce)": { animation: "none" },
            }),
          }}
        >
          {Icon && (
            <ListItemIcon
              sx={{
                minWidth: 0,
                mr: 1.5,
                color: "inherit",
              }}
            >
              <Icon sx={{ fontSize: KslFontSizes.lg }} />
            </ListItemIcon>
          )}
          <ListItemText
            primary={translatedTitle}
            slotProps={{
              primary: {
                sx: {
                  fontSize: KslFontSizes.sm,
                  fontWeight: isActive ? 700 : 500,
                },
              },
            }}
          />
          {node.badge != null && node.badge > 0 && (
            <Box
              component="span"
              sx={(theme) => {
                const dark = theme.palette.mode === "dark";
                return {
                  mx: 1,
                  px: 0.875,
                  minWidth: 22,
                  height: 20,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 10,
                  fontSize: KslFontSizes["2xs"],
                  fontWeight: 600,
                  lineHeight: 1,
                  bgcolor: alpha(theme.palette.warning.main, dark ? 0.16 : 0.12),
                  color: dark ? theme.palette.warning.light : theme.palette.warning.dark,
                };
              }}
            >
              {node.badge > 99 ? "99+" : node.badge}
            </Box>
          )}
          {isParent && (
            <Box component="span" sx={{ color: "text.disabled", display: "flex" }}>
              {isExpanded ? (
                <ExpandMoreIcon sx={{ fontSize: KslFontSizes.mdPlus }} />
              ) : (
                <ChevronRightIcon sx={{ fontSize: KslFontSizes.mdPlus }} />
              )}
            </Box>
          )}
        </ListItemButton>
      </Box>

      {/* Render children for parent nodes, inside the same relative container
          as the trunk line above so the trunk spans across them. */}
      {isParent && (
        <Collapse in={isExpanded} timeout="auto" unmountOnExit>
          <List disablePadding>
            {node.dynamic === "contribution-tree" ? (
              <DynamicContributionNav
                depth={depth + 1}
                ancestorIds={childAncestorIds}
                expandedIds={expandedIds}
                onToggle={onToggle}
                onNavigate={onNavigate}
              />
            ) : node.dynamic === "exercise-finger" ? (
              <DynamicExerciseNav
                track="finger"
                depth={depth + 1}
                ancestorIds={childAncestorIds}
                expandedIds={expandedIds}
                onToggle={onToggle}
                onNavigate={onNavigate}
              />
            ) : node.dynamic === "exercise-word" ? (
              <DynamicExerciseNav
                track="word_detection"
                depth={depth + 1}
                ancestorIds={childAncestorIds}
                expandedIds={expandedIds}
                onToggle={onToggle}
                onNavigate={onNavigate}
              />
            ) : (
              node.children?.map((child, index) => (
                <NavTreeItem
                  key={child.id}
                  node={child}
                  depth={depth + 1}
                  ancestorIds={childAncestorIds}
                  expandedIds={expandedIds}
                  onToggle={onToggle}
                  onNavigate={onNavigate}
                  isLast={index === (node.children!.length - 1)}
                />
              ))
            )}
          </List>
        </Collapse>
      )}
    </Box>
  );
}
