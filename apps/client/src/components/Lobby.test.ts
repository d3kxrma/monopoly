import { describe, expect, it } from 'vitest';
import type { Player } from '@monopoly/shared';
import enLocale from '../../../../locales/en.json';
import ukLocale from '../../../../locales/uk.json';
import {
  canShowAddBotButton,
  getLobbyHostId,
  MAX_LOBBY_PLAYERS,
} from './lobbyHelpers';

const makePlayer = (overrides: Partial<Player> = {}): Player => ({
  name: 'Player',
  currentTile: 0,
  color: 'red',
  accountBalance: 1500,
  isJail: false,
  jailRounds: 0,
  getOutOfJailCards: 0,
  ...overrides,
});

describe('Lobby helpers', () => {
  it('returns the first human player even when a bot is listed first', () => {
    const players: Record<string, Player> = {
      'bot-1': makePlayer({ name: 'Bot Alex', isBot: true, botDifficulty: 'medium' }),
      'human-1': makePlayer({ name: 'Alice' }),
      'human-2': makePlayer({ name: 'Bob' }),
    };

    expect(getLobbyHostId(['bot-1', 'human-1', 'human-2'], players)).toBe('human-1');
  });

  it('respects explicit hostId when that player is an active online human', () => {
    const players: Record<string, Player> = {
      'human-1': makePlayer({ name: 'Alice' }),
      'human-2': makePlayer({ name: 'Bob' }),
    };

    expect(getLobbyHostId(['human-1', 'human-2'], players, 'human-2')).toBe('human-2');
    expect(
      getLobbyHostId(['human-1', 'human-2'], {
        ...players,
        'human-2': makePlayer({ name: 'Bob', disconnectedAt: Date.now() }),
      }, 'human-2'),
    ).toBe('human-1');
  });

  it('never picks a bot as host and returns undefined when only bots remain', () => {
    const players: Record<string, Player> = {
      'bot-1': makePlayer({ name: 'Bot Alex', isBot: true }),
      'bot-2': makePlayer({ name: 'Bot Vika', isBot: true }),
    };

    expect(getLobbyHostId(['bot-1', 'bot-2'], players, 'bot-1')).toBeUndefined();
  });

  it('shows the + Add Bot button iff the user is host and room has fewer than 8 players', () => {
    expect(canShowAddBotButton(true, 1)).toBe(true);
    expect(canShowAddBotButton(true, MAX_LOBBY_PLAYERS - 1)).toBe(true);
    expect(canShowAddBotButton(true, MAX_LOBBY_PLAYERS)).toBe(false);
    expect(canShowAddBotButton(true, MAX_LOBBY_PLAYERS + 1)).toBe(false);
    expect(canShowAddBotButton(false, 1)).toBe(false);
    expect(canShowAddBotButton(false, 7)).toBe(false);
  });

  it('has all bot and lobby i18n keys in both en.json and uk.json', () => {
    const requiredKeys = [
      'lobby.addBot',
      'bot.badge',
      'bot.difficulty.label',
      'bot.difficulty.easy',
      'bot.difficulty.medium',
      'bot.difficulty.hard',
      'bot.takeover.enable',
      'bot.takeover.disable',
      'bot.takeover.active',
      'log.offlineBotEnabled',
      'log.offlineBotDisabled',
    ] as const;

    const enMessages = enLocale.messages as Record<string, string>;
    const ukMessages = ukLocale.messages as Record<string, string>;

    for (const key of requiredKeys) {
      expect(typeof enMessages[key]).toBe('string');
      expect(enMessages[key].trim().length).toBeGreaterThan(0);
      expect(typeof ukMessages[key]).toBe('string');
      expect(ukMessages[key].trim().length).toBeGreaterThan(0);
    }
  });
});
