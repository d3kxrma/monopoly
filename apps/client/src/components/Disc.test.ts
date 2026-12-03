import { describe, expect, it } from 'vitest';
import { getDiscInitial } from './Disc';

describe('getDiscInitial', () => {
  it('uses the first letter for normal player names', () => {
    expect(getDiscInitial('QA Host')).toBe('Q');
    expect(getDiscInitial('Олексій')).toBe('О');
  });

  it('skips the leading "Bot " or "Бот " prefix so bots get distinct initials', () => {
    expect(getDiscInitial('Bot Alex')).toBe('A');
    expect(getDiscInitial('Bot Vika')).toBe('V');
    expect(getDiscInitial('Bot Max')).toBe('M');
    expect(getDiscInitial('Бот Тарас')).toBe('Т');
  });

  it('falls back safely when the name is just "Bot" or whitespace', () => {
    expect(getDiscInitial('Bot')).toBe('B');
    expect(getDiscInitial('  bot  ')).toBe('B');
  });
});
