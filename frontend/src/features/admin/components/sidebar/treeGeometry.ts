// Pixel geometry of the sidebar tree lines, shared by NavTreeItem and the dynamic loaders.
//
//   [icon] Parent            <- pill; its trunk drops from under the icon / text start
//     │
//     ├── Child              <- elbow curves off the trunk into the child's pill
//     ╰── Last child         <- trunk ends in the curve

/** Row height; matches ListItemButton's minHeight so elbows stay centred on their row. */
export const ROW_HEIGHT = 40;
/** Horizontal run of the elbow, from the trunk to the left edge of the child's pill. */
export const ELBOW_WIDTH = 12;
/** Corner radius where the trunk bends into the branch. */
export const ELBOW_RADIUS = 8;
/** Thickness of every tree line. */
export const LINE_WIDTH = 1.5;

/** Trunk position under a top-level row: the centre of its 20px icon (12px padding + 10px). */
const ROOT_TRUNK_X = 22;
/** Trunk position under a nested row, measured from the left edge of that row's pill. */
const NESTED_TRUNK_INSET = 10;

/** X of the vertical line that items at `depth` hang from (depth >= 1). */
export function trunkX(depth: number): number {
  return ROOT_TRUNK_X + (depth - 1) * (ELBOW_WIDTH + NESTED_TRUNK_INSET);
}

/** Left edge of the pill for an item at `depth`: flush for top-level, after the elbow otherwise. */
export function pillLeft(depth: number): number {
  return depth === 0 ? 0 : trunkX(depth) + ELBOW_WIDTH;
}
