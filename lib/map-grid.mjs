// Scale changes the number of tiles, never the coordinates of existing items.
export const GRID_SCALES = [1, 2, 4];
export const BASE_COLUMNS = 40;
export const BASE_ROWS = 28;
export const MAX_COLUMNS = BASE_COLUMNS * 4;
export const MAX_ROWS = BASE_ROWS * 4;
export const MAX_TILES = MAX_COLUMNS * MAX_ROWS;

export function mapGrid(map) {
  const scale = map?.gridScale ?? 1;
  return { scale, columns: BASE_COLUMNS * scale, rows: BASE_ROWS * scale };
}

// Preserve painted holes. Only the new area beyond the previous bounds opens.
export function resizeGrid(map, cells, gridScale) {
  if (!GRID_SCALES.includes(gridScale)) throw Error("Choose a supported map size.");
  const { columns, rows } = mapGrid({ gridScale });
  const previous = map.bounds;
  const grow = gridScale > (map.gridScale ?? 1);
  const bounds = {
    ...previous,
    right: grow ? columns - 1 : Math.min(columns - 1, previous.right),
    bottom: grow ? rows - 1 : Math.min(rows - 1, previous.bottom),
  };
  const ground = new Set();
  for (let y = bounds.top; y <= bounds.bottom; y++)
    for (let x = bounds.left; x <= bounds.right; x++) {
      const key = x + "," + y;
      if (x > previous.right || y > previous.bottom || cells.has(key)) ground.add(key);
    }
  return { bounds, ground };
}

// The map and every overlay share one 10:7 coordinate plane. Keep the
// original artwork framing for illustrated rooms and fit compact bare rooms.
export function mapView(map, overview = false, narrow = false) {
  const { columns, rows } = mapGrid(map);
  const b = map?.bounds;
  const { left, top, right, bottom } = !b || map.background
    ? { left: 0, top: 0, right: columns - 1, bottom: rows - 1 } : b;
  const w = right - left + 1, h = bottom - top + 1;
  const fit = Math.min(columns, Math.max(14, w + 1, (h + 1) * BASE_COLUMNS / BASE_ROWS));
  const limit = narrow ? 18 : BASE_COLUMNS;
  const canFollow = w > limit || h > limit * BASE_ROWS / BASE_COLUMNS;
  const width = overview || !canFollow ? fit : limit;
  const height = width * BASE_ROWS / BASE_COLUMNS;
  return { columns, rows, width, height, left, top, w, h, canFollow };
}

export function cameraOrigin(view, point) {
  const axis = (position, start, length, span) => length <= span
    ? start + (length - span) / 2
    : Math.max(start, Math.min(start + length - span, position + 0.5 - span / 2));
  return {
    x: axis(point.x, view.left, view.w, view.width),
    y: axis(point.y, view.top, view.h, view.height),
  };
}

// CSS percentages are relative to the full canvas, including in overview.
export const tileX = x => `calc(${x} * var(--tile-x))`;
export const tileY = y => `calc(${y} * var(--tile-y))`;
export function gridStyle({ columns, rows }) {
  return { "--tile-x": 100 / columns + "%", "--tile-y": 100 / rows + "%" };
}
export function gridViewBox({ columns, rows }) {
  return `0 0 ${columns * 25} ${rows * 25}`;
}
