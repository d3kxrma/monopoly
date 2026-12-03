import { describe, expect, it } from 'vitest';
import { buildRoomInviteUrl, parseRoomFromSearch } from './roomLink';

describe('roomLink helpers', () => {
  it('parses and normalizes ?room= query parameter', () => {
    expect(parseRoomFromSearch('?room=game-1234')).toBe('GAME-1234');
    expect(parseRoomFromSearch('?foo=bar&room=  ab_cd!99 ')).toBe('ABCD99');
    expect(parseRoomFromSearch('')).toBe('');
    expect(parseRoomFromSearch('?other=1')).toBe('');
  });

  it('truncates room codes to 20 characters', () => {
    expect(parseRoomFromSearch('?room=ABCDEFGHIJKLMNOPQRSTUVWXYZ')).toBe('ABCDEFGHIJKLMNOPQRST');
  });

  it('builds a shareable room invite URL', () => {
    expect(buildRoomInviteUrl('https://monopoly.example', '/', 'GAME-42')).toBe(
      'https://monopoly.example/?room=GAME-42',
    );
    expect(buildRoomInviteUrl('http://localhost:5173', '/play', 'ROOM 1')).toBe(
      'http://localhost:5173/play?room=ROOM%201',
    );
  });
});
