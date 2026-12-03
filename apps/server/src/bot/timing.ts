import type { BotConfig } from './config';

// Mirrored from apps/client/src/animation.ts and apps/client/src/effects/config.ts
// so bots wait for client animations to settle before taking their next action.
export const STEP_MS = 500;
export const LAND_MS = 150;
export const JUMP_MS = 600;
export const DICE_TUMBLE_MS = 700;
export const CARD_FLIP_MS = 600;
export const MOVE_SETTLE_BUFFER_MS = 250;
export const JAIL_STAY_BUFFER_MS = 300;

export const estimateMoveAnimationMs = (steps: number, isJump: boolean): number => (
  isJump
    ? JUMP_MS + LAND_MS + MOVE_SETTLE_BUFFER_MS
    : Math.max(0, steps) * STEP_MS + LAND_MS + MOVE_SETTLE_BUFFER_MS
);

export const estimateJailStayAnimationMs = (): number => DICE_TUMBLE_MS + JAIL_STAY_BUFFER_MS;

export const estimateThinkDelayMs = (
  config: BotConfig,
  multiplier = 1,
  instantMode = false,
  randomFn: () => number = Math.random,
): number => {
  if (instantMode) return 0;
  const min = Math.max(0, config.thinkDelayMinMs);
  const max = Math.max(min, config.thinkDelayMaxMs);
  const raw = min + randomFn() * (max - min);
  return Math.round(raw * multiplier);
};

export const estimateCardReadDelayMs = (
  config: BotConfig,
  instantMode = false,
): number => (instantMode ? 0 : Math.max(0, config.cardReadDelayMs));
