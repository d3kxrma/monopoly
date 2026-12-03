import {
  useEffect, useRef, useState, type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import type { GameState, LogEntry } from '@monopoly/shared';
import { getActivePack } from './packStore';
import type { AppSocket } from './types';
import type { Spot } from './components/boardLayout';
import {
  STEP_MS, STEP_EASING, STEP_SCALE, LAND_MS, LAND_EASING, JUMP_MS, JUMP_SCALE, REDUCED_MS,
} from './animation';
import { playEffect, playerColor, groupColor } from './effects/effects';

// A token goes to `tile` either step by step or in one jump over the board.
interface Move {
  tile: number;
  jump: boolean;
  // Money for passing Start on this step, if any.
  start?: number;
}

export interface TokenMoves {
  // The tile each token is shown on: it lags the server while a token walks.
  positions: Record<string, number>;
  // The tile each token element is placed at. During a walk it stays at the
  // start and the animation carries the token, so no step waits for a render.
  anchors: Record<string, number>;
  // Tokens still on their way, landing included. Anything that depends on where
  // a token stands (buy, card) waits for this to empty.
  moving: string[];
}

// The server sends only where a player ended up, so the way there is read from
// what this update logged for them: the roll walks forward tile by tile (over
// Start too), a "go back" card walks back, the rest (jail, "advance to" cards,
// a third double) jumps.
const movesOf = (from: number, to: number, entries: LogEntry[], dice: number): Move[] => {
  const moves: Move[] = [];
  if (entries.some(entry => entry.key === 'log.threeDoubles')) return [{ tile: to, jump: true }];
  const rolled = entries.find(entry => entry.key === 'log.rolled');
  const leftJail = entries.some(entry => entry.key === 'log.escapedJail' || entry.key === 'log.waitedOutJail');
  const steps = rolled ? Number(rolled.params.result) : leftJail ? dice : 0;
  const passedStart = entries.find(entry => entry.key === 'log.passedStart');
  let at = from;
  for (let step = 0; step < steps; step += 1) {
    at = (at + 1) % 40;
    moves.push({ tile: at, jump: false, start: at === 0 && passedStart ? Number(passedStart.params.price) || undefined : undefined });
  }
  // The "go back 3 tiles" card walks back; any other card move jumps.
  const back = (at - to + 40) % 40;
  const wentBack = entries.some(entry => entry.key === 'log.card' && entry.params.card === 'card.goBack3');
  if (wentBack && back > 0) {
    for (let step = 0; step < back; step += 1) {
      at = (at + 39) % 40;
      moves.push({ tile: at, jump: false });
    }
  } else if (at !== to) {
    moves.push({ tile: to, jump: true });
  }
  return moves;
};

// The token's own centring, then the move. Scale stands for height, so a hop
// looks the same on every side of the board.
const place = (x: number, y: number, scale: number): string => `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${scale})`;
// A moving token goes over the others.
const ABOVE = 2;
const shadow = (lift: number): string => `drop-shadow(0 ${1 + lift * 5}px ${1 + lift * 5}px rgb(0 0 0 / ${45 - lift * 15}%))`;

const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Walks every player's token from where it is shown to where the server says it
// is, one tile per STEP_MS, each player in their own queue. The game state itself
// is never held back; only the shown positions lag. On the first state, after a
// reconnect and in a background tab, tokens are put in place at once.
export default function useTokenMoves(
  state: GameState,
  socket: AppSocket,
  elements: RefObject<Record<string, HTMLElement | null>>,
  spotOf: (id: string, tile: number, anchors: Record<string, number>) => Spot | undefined,
): TokenMoves {
  const actual: Record<string, number> = {};
  Object.keys(state.players).forEach((id) => {
    actual[id] = state.players[id].currentTile;
  });

  const [positions, setPositions] = useState<Record<string, number>>(actual);
  const [anchors, setAnchors] = useState<Record<string, number>>(actual);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const shown = useRef(positions);
  const anchored = useRef(anchors);
  // Where each queue will end up, and the queues themselves.
  const targets = useRef<Record<string, number>>(actual);
  const queues = useRef<Record<string, Promise<void>>>({});
  // Bumped to drop every running and queued walk.
  const generation = useRef(0);
  const seenLogs = useRef<number | null>(null);
  const resync = useRef(false);
  const spotOfRef = useRef(spotOf);
  spotOfRef.current = spotOf;

  const show = (id: string, tile: number) => {
    shown.current = { ...shown.current, [id]: tile };
    setPositions(shown.current);
  };

  // Move the token element itself to `tile`, in the same frame as `after`
  // (which drops the animation that was holding it there).
  const anchor = (id: string, tile: number, after?: () => void) => {
    anchored.current = { ...anchored.current, [id]: tile };
    shown.current = { ...shown.current, [id]: tile };
    flushSync(() => {
      setAnchors(anchored.current);
      setPositions(shown.current);
    });
    after?.();
  };

  const walk = async (id: string, moves: Move[], gen: number, color: string) => {
    const reduced = reducedMotion();
    const path = reduced ? [{ tile: moves[moves.length - 1].tile, jump: false }] : moves;
    const end = moves[moves.length - 1].tile;
    const total = path.reduce((sum, move) => sum + (reduced ? REDUCED_MS : move.jump ? JUMP_MS : STEP_MS), 0);
    playEffect('trail', { player: id, color, ms: total });
    const element = elements.current[id];
    const origin = spotOfRef.current(id, anchored.current[id], anchored.current);
    // Offset from the start and size compared to the start: a token takes the
    // size it would have on each tile it passes.
    let at = { x: 0, y: 0, scale: 1 };
    let previous: Animation | undefined;
    let previousEnd = 0;
    for (const move of path) {
      if (gen !== generation.current) return;
      const to = spotOfRef.current(id, move.tile, anchored.current);
      if (!element || !origin || !to || document.hidden) break;
      const next = { x: to.x - origin.x, y: to.y - origin.y, scale: to.size / origin.size };
      const middle = (at.scale + next.scale) / 2;
      const lift = move.jump ? JUMP_SCALE : STEP_SCALE;
      const duration = reduced ? REDUCED_MS : move.jump ? JUMP_MS : STEP_MS;
      const animation = reduced
        ? element.animate([
          { transform: place(at.x, at.y, at.scale), zIndex: ABOVE },
          { transform: place(next.x, next.y, next.scale), zIndex: ABOVE },
        ], { duration, easing: STEP_EASING, fill: 'forwards' })
        : element.animate([
          { transform: place(at.x, at.y, at.scale), filter: shadow(0), zIndex: ABOVE },
          {
            transform: place((at.x + next.x) / 2, (at.y + next.y) / 2, middle * lift),
            filter: shadow(move.jump ? 1.6 : 1),
            zIndex: ABOVE,
            offset: 0.5,
          },
          { transform: place(next.x, next.y, next.scale), filter: shadow(0), zIndex: ABOVE },
        ], { duration, easing: STEP_EASING, fill: 'forwards' });
      // Start right where the last step ended, not when this code got to run,
      // so every step is exactly its length.
      if (previous) {
        animation.startTime = previousEnd;
        previous.cancel();
      }
      // A cancelled animation (reconnect, player gone) rejects; just stop then.
      await animation.finished.catch(() => undefined);
      if (gen !== generation.current) return;
      previousEnd = Number(animation.startTime ?? 0) + duration;
      previous = animation;
      at = next;
      show(id, move.tile);
      if (move !== path[path.length - 1]) playEffect('ripple', { cell: move.tile, color });
      if ('start' in move && move.start) playEffect('start', { amount: move.start });
    }
    if (gen !== generation.current) return;
    anchor(id, end, () => previous?.cancel());
    playEffect('land', { cell: end, color: groupColor(getActivePack().tiles[end]?.color) });
    if (element && !reduced && !document.hidden) {
      await element.animate([
        { transform: place(0, 0, 0.85), zIndex: ABOVE },
        { transform: place(0, 0, 1), zIndex: ABOVE },
      ], { duration: LAND_MS, easing: LAND_EASING }).finished.catch(() => undefined);
    }
  };

  // Put every token where the server says, dropping whatever was walking.
  const snap = () => {
    generation.current += 1;
    Object.values(elements.current).forEach(element => element?.getAnimations().forEach(animation => animation.cancel()));
    queues.current = {};
    targets.current = actual;
    shown.current = actual;
    anchored.current = actual;
    setPositions(actual);
    setAnchors(actual);
    setBusy({});
  };

  // A dropped connection may have missed moves: the next state is put in place.
  useEffect(() => {
    const onConnect = () => { resync.current = true; };
    socket.on('connect', onConnect);
    return () => { socket.off('connect', onConnect); };
  }, [socket]);

  // Going to the background ends the running steps at once; the walks then see
  // the hidden tab and put their tokens in place.
  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden) return;
      Object.values(elements.current).forEach(element => element?.getAnimations().forEach(animation => animation.finish()));
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [elements]);

  const { logs, diceValue } = state.boardState;
  useEffect(() => {
    if (!state.loaded) return;
    const fresh = seenLogs.current === null ? [] : logs.slice(seenLogs.current);
    const first = seenLogs.current === null;
    seenLogs.current = logs.length;
    if (first || resync.current || document.hidden) {
      resync.current = false;
      snap();
      return;
    }
    const gen = generation.current;
    Object.keys(actual).forEach((id) => {
      const to = actual[id];
      const from = targets.current[id];
      if (from === undefined) {
        // A new player: just put the token down.
        targets.current = { ...targets.current, [id]: to };
        shown.current = { ...shown.current, [id]: to };
        anchored.current = { ...anchored.current, [id]: to };
        setPositions(shown.current);
        setAnchors(anchored.current);
        return;
      }
      if (from === to) return;
      const { name } = state.players[id];
      const moves = movesOf(from, to, fresh.filter(entry => entry.params.name === name), diceValue.dice1 + diceValue.dice2);
      targets.current = { ...targets.current, [id]: to };
      setBusy(prev => ({ ...prev, [id]: true }));
      const color = playerColor(state.players[id].color);
      const queue = (queues.current[id] ?? Promise.resolve()).then(() => walk(id, moves, gen, color));
      queues.current[id] = queue;
      void queue.then(() => {
        if (queues.current[id] === queue && gen === generation.current) setBusy(prev => ({ ...prev, [id]: false }));
      });
    });
    // Players who left the game.
    Object.keys(shown.current).forEach((id) => {
      if (actual[id] !== undefined) return;
      const rest = { ...shown.current };
      delete rest[id];
      shown.current = rest;
      setPositions(rest);
      const restAnchors = { ...anchored.current };
      delete restAnchors[id];
      anchored.current = restAnchors;
      setAnchors(restAnchors);
    });
    // Runs once per new state from the server; the helpers only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const moving = Object.keys(actual).filter(id => busy[id] || (positions[id] !== undefined && positions[id] !== actual[id]));
  return { positions, anchors, moving };
}
