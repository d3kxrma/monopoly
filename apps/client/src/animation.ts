// Timings of the token movement on the board, all in one place.

// One step to the next tile.
export const STEP_MS = 500;
export const STEP_EASING = 'cubic-bezier(0.4, 0, 0.2, 1)';
// How much a token grows halfway through a step: its "height" in the air.
export const STEP_SCALE = 1.25;

// The little bounce after the last step (comes on top of the steps).
export const LAND_MS = 150;
export const LAND_EASING = 'cubic-bezier(0.34, 1.56, 0.64, 1)';

// Moves that skip the tiles in between (jail, "advance to" cards): one arc.
export const JUMP_MS = 600;
export const JUMP_SCALE = 1.6;

// With reduced motion: one quick slide to the end, no hops.
export const REDUCED_MS = 150;
