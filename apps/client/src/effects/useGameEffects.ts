import { useEffect, useRef } from 'react';
import type { GameState, LogEntry } from '@monopoly/shared';
import type { AppSocket } from '../types';
import {
  canPlay, playEffect, playerColor, tokenRect, middle, setQuiet,
} from './effects';
import { playSound } from '../sound/soundManager';

// Effects waiting for the tokens to land, at most this many (oldest dropped).
const MAX_PENDING = 30;

// Turns what happens in the game into effects. Events come from the new log
// lines and from comparing states; anything tied to a tile waits until every
// token has landed, the dice play at once. Nothing plays for the first state,
// after a reconnect or in a background tab: the history is not replayed.
export default function useGameEffects(state: GameState, socket: AppSocket, moving: string[]): void {
  const seenLogs = useRef<number | null>(null);
  const previous = useRef<GameState | null>(null);
  const resync = useRef(false);
  const pending = useRef<(() => void)[]>([]);
  // Where each token was last seen, for the one that vanishes on bankruptcy.
  const lastTokens = useRef<Record<string, DOMRect>>({});

  useEffect(() => {
    const onConnect = () => {
      resync.current = true;
      setQuiet(true);
    };
    socket.on('connect', onConnect);
    return () => { socket.off('connect', onConnect); };
  }, [socket]);

  const rememberTokens = () => {
    Object.keys(state.players).forEach((id) => {
      const rect = tokenRect(id);
      if (rect) lastTokens.current[id] = rect;
    });
  };

  useEffect(() => {
    if (!state.loaded) return;
    const { logs } = state.boardState;
    const first = seenLogs.current === null;
    const fresh = first ? [] : logs.slice(seenLogs.current ?? 0);
    seenLogs.current = logs.length;
    const before = previous.current;
    previous.current = state;
    if (first || resync.current || !before) {
      resync.current = false;
      setQuiet(false);
      pending.current = [];
      rememberTokens();
      return;
    }
    const visualsOn = canPlay();

    const players = { ...before.players, ...state.players };
    const idOf = (name: unknown): string | undefined => {
      const ids = Object.keys(players).filter(id => players[id].name === name);
      // Two players with one name: better no effect than the wrong one.
      return ids.length === 1 ? ids[0] : undefined;
    };
    const later = (run: () => void) => {
      pending.current.push(run);
      if (pending.current.length > MAX_PENDING) pending.current.shift();
    };

    fresh.forEach((entry: LogEntry) => {
      const { key, params } = entry;
      const tile = Number(params.tile);
      const player = idOf(params.name);
      switch (key) {
        case 'log.rolled':
          playSound('dice');
          if (visualsOn) playEffect('dice', { double: state.boardState.diceValue.dice1 === state.boardState.diceValue.dice2 });
          break;
        case 'log.bought':
          later(() => {
            playSound('buy');
            if (visualsOn) playEffect('buy', { cell: tile, player });
          });
          break;
        case 'log.wonAuction':
          later(() => {
            playSound('auctionWin');
            if (visualsOn) playEffect('buy', { cell: tile, player });
          });
          break;
        case 'log.bid':
          playSound('bid');
          break;
        case 'log.passedStart':
          later(() => playSound('collect'));
          break;
        case 'log.paidTax':
          later(() => playSound('pay'));
          break;
        case 'log.paidRent':
        case 'log.paidRailroads':
          later(() => {
            playSound('pay');
            if (visualsOn) playEffect('rent', { player, to: idOf(params.owner), amount: Number(params.price) });
          });
          break;
        case 'log.card':
          later(() => playSound('card'));
          break;
        case 'log.monopolyCompleted':
          later(() => playSound('monopoly'));
          break;
        case 'log.builtHouse':
        case 'log.builtHotel':
          later(() => {
            playSound('build');
            if (visualsOn) playEffect('build', { cell: tile, hotel: key === 'log.builtHotel' });
          });
          break;
        case 'log.mortgaged':
          later(() => {
            playSound('collect');
            if (visualsOn) playEffect('mortgage', { cell: tile });
          });
          break;
        case 'log.unmortgaged':
          later(() => {
            playSound('pay');
            if (visualsOn) playEffect('unmortgage', { cell: tile });
          });
          break;
        case 'log.privateSale':
        case 'log.boughtFrom':
        case 'log.tradeCompleted':
          later(() => {
            playSound('collect');
            if (visualsOn && key !== 'log.tradeCompleted') {
              playEffect('trade', { cell: tile, player, to: idOf(params.seller) });
            }
          });
          break;
        case 'log.bankrupt':
        case 'log.bankruptToPlayer': {
          const rect = player ? lastTokens.current[player] : undefined;
          const cells = Object.keys(before.boardState.ownedProps)
            .map(Number)
            .filter(cell => before.boardState.ownedProps[cell].id === player);
          later(() => {
            playSound('bankrupt');
            if (visualsOn && player && rect) {
              const at = middle(rect);
              playEffect('bankrupt', {
                player, x: at.x, y: at.y, color: playerColor(players[player].color), cells,
              });
            }
          });
          break;
        }
        default:
          break;
      }
    });

    // Going to jail and getting out, however it happened.
    Object.keys(state.players).forEach((id) => {
      const was = before.players[id]?.isJail;
      const is = state.players[id].isJail;
      if (was === undefined || was === is) return;
      later(() => {
        if (is) playSound('jail');
        if (visualsOn) playEffect(is ? 'jail' : 'free', { player: id });
      });
    });

    if (state.boardState.winner && !before.boardState.winner) {
      later(() => {
        playSound('victory');
        if (visualsOn) playEffect('win');
      });
    }
    rememberTokens();
    // Runs once per new state from the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Play what waited once every token has landed.
  const settled = moving.length === 0;
  useEffect(() => {
    if (!settled || pending.current.length === 0) return;
    const runs = pending.current;
    pending.current = [];
    runs.forEach(run => run());
    rememberTokens();
    // Only the landing matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, state]);
}
