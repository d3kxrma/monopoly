import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { deleteRoom, getOrCreateRoom, type Room } from '../rooms';
import type { AppServer } from '../socket/types';
import { broadcastRoomUpdate } from '../actions/broadcast';
import { BOT_CONFIGS } from './config';
import {
  CARD_FLIP_MS,
  DICE_TUMBLE_MS,
  estimateCardReadDelayMs,
  estimateJailStayAnimationMs,
  estimateMoveAnimationMs,
  estimateThinkDelayMs,
} from './timing';

const makeIo = () => {
  const roomEmit = vi.fn();
  const io = {
    to: vi.fn(() => ({ emit: roomEmit })),
    sockets: { adapter: { rooms: new Map<string, Set<string>>() } },
  } as unknown as AppServer;
  return { io, roomEmit };
};

const createdRooms: Room[] = [];

afterEach(() => {
  vi.useRealTimers();
  createdRooms.splice(0).forEach((room) => deleteRoom(room.id));
});

describe('bot timing calculator', () => {
  it('computes expected animation durations for walk, jump, jail stay, and card flip', () => {
    expect(estimateMoveAnimationMs(7, false)).toBeGreaterThanOrEqual(3650);
    expect(estimateMoveAnimationMs(0, true)).toBeGreaterThanOrEqual(750);
    expect(CARD_FLIP_MS).toBeGreaterThanOrEqual(600);
    expect(estimateJailStayAnimationMs()).toBeGreaterThanOrEqual(DICE_TUMBLE_MS + 300);
  });

  it('returns 0 delays in instant mode and bounded delays in normal mode', () => {
    const config = BOT_CONFIGS.medium;
    expect(estimateThinkDelayMs(config, 1, true)).toBe(0);
    expect(estimateCardReadDelayMs(config, true)).toBe(0);

    expect(estimateThinkDelayMs(config, 1, false, () => 0)).toBe(config.thinkDelayMinMs);
    expect(estimateThinkDelayMs(config, 1, false, () => 1)).toBe(config.thinkDelayMaxMs);
    expect(estimateCardReadDelayMs(config, false)).toBe(config.cardReadDelayMs);
  });

  it('never shrinks botWaitUntil when a shorter update arrives during a longer animation', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const { io } = makeIo();
    const room = getOrCreateRoom('TIMING-MONOTONIC');
    createdRooms.push(room);

    const walkMs = estimateMoveAnimationMs(8, false); // 4400 ms
    broadcastRoomUpdate(io, room, walkMs);
    const deadlineAfterWalk = room.botWaitUntil;
    expect(deadlineAfterWalk).toBe(Date.now() + walkMs);

    // 500ms later, a shorter update (e.g. 600ms card flip) arrives.
    vi.advanceTimersByTime(500);
    broadcastRoomUpdate(io, room, CARD_FLIP_MS);
    expect(room.botWaitUntil).toBe(deadlineAfterWalk);

    // An update without animMs also preserves the existing deadline.
    broadcastRoomUpdate(io, room);
    expect(room.botWaitUntil).toBe(deadlineAfterWalk);
  });

  it('does not extend botWaitUntil when botInstantMode is enabled', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const { io } = makeIo();
    const room = getOrCreateRoom('TIMING-INSTANT');
    room.botInstantMode = true;
    createdRooms.push(room);

    broadcastRoomUpdate(io, room, estimateMoveAnimationMs(10, false));
    expect(room.botWaitUntil).toBe(0);
  });
});
