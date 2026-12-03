// Where each of the 40 tiles sits on the 11x11 board (grid cells), and the ring
// of token slots just inside the tiles (pixels, measured from the board).

// Corner tracks are this many times larger than the rest; keep in sync with the
// grid-template in Board.css.
const CORNER = 1.25;
const TOTAL = 9 + 2 * CORNER;

export type Side = 'bottom' | 'left' | 'top' | 'right' | 'corner';

export const tileSide = (id: number): Side => {
  if (id % 10 === 0) return 'corner';
  return (['bottom', 'left', 'top', 'right'] as const)[Math.floor(id / 10)];
};

export const tileCell = (id: number): { row: number; column: number } => {
  if (id <= 10) return { row: 11, column: 11 - id };
  if (id <= 20) return { row: 21 - id, column: 1 };
  if (id <= 30) return { row: 1, column: id - 19 };
  return { row: id - 29, column: 11 };
};

// ---- The token track: a ring just inside the tiles, one segment per tile ----

// Tokens sharing a tile stand in the order the server hands out colours
// (apps/server/src/rooms.ts), so they keep their order when others come and go.
const colorOrder = ['yellow', 'green', 'blue', 'red', 'orange', 'white', 'black', 'purple'];

export const orderOf = (color: string, index: number): number => {
  const order = colorOrder.indexOf(color);
  return order >= 0 ? order : colorOrder.length + index;
};

export interface Rect { x: number; y: number; w: number; h: number }
// Where a token stands: its middle and its diameter, in board pixels.
export interface Spot { x: number; y: number; size: number }

export interface TrackLayout {
  // The area inside the tiles, and how thick the ring is across / along it.
  outer: Rect;
  trackX: number;
  trackY: number;
  segments: Rect[];
}

const segmentRect = (id: number, outer: Rect, trackX: number, trackY: number, unitX: number, unitY: number): Rect => {
  const right = outer.x + outer.w;
  const bottom = outer.y + outer.h;
  // Corner tiles get the inner corner of the ring.
  if (id === 0) return { x: right - trackX, y: bottom - trackY, w: trackX, h: trackY };
  if (id === 10) return { x: outer.x, y: bottom - trackY, w: trackX, h: trackY };
  if (id === 20) return { x: outer.x, y: outer.y, w: trackX, h: trackY };
  if (id === 30) return { x: right - trackX, y: outer.y, w: trackX, h: trackY };
  const { row, column } = tileCell(id);
  const side = tileSide(id);
  if (side === 'bottom' || side === 'top') {
    // The tile's own column, minus the corner squares at the ends.
    const start = Math.max((CORNER + column - 2) * unitX, outer.x + trackX);
    const end = Math.min((CORNER + column - 1) * unitX, right - trackX);
    return { x: start, y: side === 'bottom' ? bottom - trackY : outer.y, w: end - start, h: trackY };
  }
  const start = Math.max((CORNER + row - 2) * unitY, outer.y + trackY);
  const end = Math.min((CORNER + row - 1) * unitY, bottom - trackY);
  return { x: side === 'left' ? outer.x : right - trackX, y: start, w: trackX, h: end - start };
};

// Lay the track out for a board of this size (in pixels).
export const trackLayout = (width: number, height: number): TrackLayout => {
  const unitX = width / TOTAL;
  const unitY = height / TOTAL;
  const outer = {
    x: CORNER * unitX, y: CORNER * unitY, w: 9 * unitX, h: 9 * unitY,
  };
  // Half a tile thick: then the corner squares and the shortened segments next
  // to them are all the same size.
  const trackX = unitX / 2;
  const trackY = unitY / 2;
  const segments = Array.from({ length: 40 }, (_unused, id) => segmentRect(id, outer, trackX, trackY, unitX, unitY));
  return {
    outer, trackX, trackY, segments,
  };
};

// Room left around a token, as a share of its cell.
const TOKEN_FILL = 0.84;
const MAX_TOKEN = 48;

// Spots for `count` tokens on one tile: as big as fits. A lone token takes the
// whole segment; more share it in the grid that leaves them biggest, centred,
// with a short last row centred too.
export const tileSpots = ({ segments }: TrackLayout, tile: number, count: number): Spot[] => {
  const rect = segments[tile];
  if (!rect || count < 1) return [];
  let best = { cols: 1, rows: 1, pitch: 0 };
  for (let cols = 1; cols <= count; cols += 1) {
    const rows = Math.ceil(count / cols);
    const pitch = Math.min(rect.w / cols, rect.h / rows);
    if (pitch > best.pitch) best = { cols, rows, pitch };
  }
  const { cols, rows, pitch } = best;
  const size = Math.min(MAX_TOKEN, pitch * TOKEN_FILL);
  const left = rect.x + (rect.w - cols * pitch) / 2;
  const top = rect.y + (rect.h - rows * pitch) / 2;
  return Array.from({ length: count }, (_unused, index) => {
    const row = Math.floor(index / cols);
    const inRow = row === rows - 1 ? count - cols * (rows - 1) : cols;
    const col = index % cols + (cols - inRow) / 2;
    return { x: left + (col + 0.5) * pitch, y: top + (row + 0.5) * pitch, size };
  });
};

// Spot for a bankrupt player's token: shifted inward from their last tile toward
// the board centre so it stays visible without overlapping the active token track.
export const bankruptTokenSpot = (
  layout: TrackLayout,
  tile: number,
  count: number,
  index: number,
): Spot | undefined => {
  const base = tileSpots(layout, tile, count)[index];
  if (!base) return undefined;
  const side = tileSide(tile);
  let dx = 0;
  let dy = 0;
  if (side === 'bottom') dy = -layout.trackY * 0.95;
  else if (side === 'top') dy = layout.trackY * 0.95;
  else if (side === 'left') dx = layout.trackX * 0.95;
  else if (side === 'right') dx = -layout.trackX * 0.95;
  else if (tile === 0) { dx = -layout.trackX * 0.85; dy = -layout.trackY * 0.85; }
  else if (tile === 10) { dx = layout.trackX * 0.85; dy = -layout.trackY * 0.85; }
  else if (tile === 20) { dx = layout.trackX * 0.85; dy = layout.trackY * 0.85; }
  else if (tile === 30) { dx = -layout.trackX * 0.85; dy = layout.trackY * 0.85; }
  return {
    x: base.x + dx,
    y: base.y + dy,
    size: base.size * 0.8,
  };
};
