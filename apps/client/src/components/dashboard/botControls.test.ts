import { describe, expect, it } from 'vitest';
import {
  canShowOfflineBotToggle,
  isOfflineBotToggleActive,
  shouldShowBotBadge,
} from './botControls';

describe('In-game bot control helpers', () => {
  it('shows robot takeover button iff host, target is offline human, game is active, and no winner', () => {
    const offlineHuman = { isBot: false, disconnectedAt: 1_700_000_000_000 };
    const onlineHuman = { isBot: false, disconnectedAt: undefined };
    const permanentBot = { isBot: true, disconnectedAt: undefined };
    const disconnectedBot = { isBot: true, disconnectedAt: 1_700_000_000_000 };

    expect(canShowOfflineBotToggle(true, offlineHuman, false)).toBe(true);
    expect(canShowOfflineBotToggle(false, offlineHuman, false)).toBe(false);
    expect(canShowOfflineBotToggle(true, onlineHuman, false)).toBe(false);
    expect(canShowOfflineBotToggle(true, permanentBot, false)).toBe(false);
    expect(canShowOfflineBotToggle(true, disconnectedBot, false)).toBe(false);
    expect(canShowOfflineBotToggle(true, offlineHuman, true)).toBe(false);
    expect(canShowOfflineBotToggle(true, offlineHuman, false, false)).toBe(false);
  });

  it('matches robot takeover button active state to target.botTakeover', () => {
    expect(isOfflineBotToggleActive({ botTakeover: true })).toBe(true);
    expect(isOfflineBotToggleActive({ botTakeover: false })).toBe(false);
    expect(isOfflineBotToggleActive({ botTakeover: undefined })).toBe(false);
  });

  it('shows BOT badge iff target is a permanent bot or under botTakeover', () => {
    expect(shouldShowBotBadge({ isBot: true, botTakeover: false })).toBe(true);
    expect(shouldShowBotBadge({ isBot: false, botTakeover: true })).toBe(true);
    expect(shouldShowBotBadge({ isBot: true, botTakeover: true })).toBe(true);
    expect(shouldShowBotBadge({ isBot: false, botTakeover: false })).toBe(false);
    expect(shouldShowBotBadge({})).toBe(false);
  });
});
