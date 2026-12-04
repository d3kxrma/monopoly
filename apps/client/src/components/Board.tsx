import {
  useState,
  useEffect,
  useContext,
  useReducer,
  useMemo,
  useRef,
  type CSSProperties,
} from 'react';
import './style/Board.css';
import stateContext from '../internal';
import displayPositionsContext from '../displayPositionsContext';
import useTokenMoves from '../useTokenMoves';
import useGameEffects from '../effects/useGameEffects';
import EffectsLayer, { TrailLayer } from './EffectsLayer';
import Tile from './Tile';
import Tokens from './Tokens';
import Track from './Track';
import {
  bankruptTokenSpot, orderOf, tileSpots, trackLayout,
} from './boardLayout';
import getBoardInitState from './BoardInitState';
import Dice from './Dice';
import Lobby from './Lobby';
import Log from './Log';
import Dashboard from './Dashboard';
import JailPanel from './dashboard/JailPanel';
import cardFlipContext, { type CardFlipAction } from '../cardFlipContext';
import sellPromptContext from '../sellPromptContext';
import { getBackOfCards, type BackCard } from './backOfCards';
import { t, useLocale } from '../i18n';
import { useActivePack } from '../packStore';
import { useToast } from './Toast';
import { loadMusicStyles, soundManager } from '../sound/soundManager';
import type { TradeDraftTarget } from '../types';

const reducer = (state: BackCard[], action: CardFlipAction): BackCard[] => {
  switch (action.type) {
    case 'FLIP_CARD':
      return [...action.payload];
    default:
      return state;
  }
};

function Board() {
  const locale = useLocale();
  const pack = useActivePack();
  const [cardsBack, dispatch] = useReducer(reducer, undefined, getBackOfCards);
  const { playerId, state, socket } = useContext(stateContext);

  // Rebuild localized card back labels whenever the active language or pack changes.
  useEffect(() => {
    dispatch({
      type: 'FLIP_CARD',
      payload: getBackOfCards().map((card, i) => (
        cardsBack[i]?.clicked ? { ...card, clicked: true } : card
      )),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, pack]);

  // Start/stop background music while the player is inside a room.
  useEffect(() => {
    const apiBase = typeof __SOCKET_URL__ !== 'undefined' ? __SOCKET_URL__.replace(/\/$/, '') : '';
    void loadMusicStyles(apiBase);
    soundManager.setMusicActive(true);
    return () => soundManager.setMusicActive(false);
  }, []);

  // The track is laid out in pixels, so follow the board's size.
  const boardRef = useRef<HTMLElement>(null);
  const [boardSize, setBoardSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      setBoardSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(board);
    return () => observer.disconnect();
  }, []);
  const layout = useMemo(() => trackLayout(boardSize.width, boardSize.height), [boardSize]);
  const playerIds = Object.keys(state.players);
  const orderOfPlayer = (id: string) => orderOf(state.players[id]?.color ?? '', playerIds.indexOf(id));

  // Tokens walk to the server's positions tile by tile; the shown tiles lag.
  const tokenElements = useRef<Record<string, HTMLElement | null>>({});
  // Where token `id` stands on `tile`, sharing it with the tokens placed there.
  const spotOf = (id: string, tile: number, anchors: Record<string, number>) => {
    const here = playerIds
      .filter(other => other === id || (anchors[other] ?? state.players[other].currentTile) === tile)
      .sort((a, b) => orderOfPlayer(a) - orderOfPlayer(b));
    return tileSpots(layout, tile, here.length)[here.indexOf(id)];
  };
  const tokenMoves = useTokenMoves(state, socket, tokenElements, spotOf);
  const displayPositions = tokenMoves.positions;
  useGameEffects(state, socket, tokenMoves.moving);

  // Show monopoly completion toasts only after token animations settle.
  const toast = useToast();
  const seenLogCountRef = useRef<number | null>(null);
  const tokensSettled = tokenMoves.moving.length === 0;
  useEffect(() => {
    if (!state.loaded) {
      seenLogCountRef.current = null;
      return;
    }
    if (!tokensSettled) return;
    const { logs } = state.boardState;
    if (seenLogCountRef.current === null || logs.length < seenLogCountRef.current) {
      seenLogCountRef.current = logs.length;
      return;
    }
    if (logs.length === seenLogCountRef.current) return;
    const added = logs.slice(seenLogCountRef.current);
    seenLogCountRef.current = logs.length;
    added.forEach((entry) => {
      if (entry.key !== 'log.monopolyCompleted') return;
      toast.show(t('toast.monopolyCompleted', {
        name: String(entry.params.name ?? ''),
        color: t(`color.${entry.params.color}`),
      }));
    });
  }, [state.loaded, state.boardState, tokensSettled, toast]);
  // Highlight the tile of the walking token, or of whoever's turn it is.
  const highlightedId = tokenMoves.moving[0] ?? state.boardState.currentPlayer.id;
  const tokenSpots = playerIds.flatMap((id) => {
    const spot = spotOf(id, tokenMoves.anchors[id] ?? state.players[id].currentTile, tokenMoves.anchors);
    return spot ? [{ id, spot }] : [];
  });
  const bankruptEntries = Object.entries(state.boardState.finishedPlayers)
    .filter(([, fp]) => typeof fp.lastTile === 'number');
  const bankruptSpots = bankruptEntries.flatMap(([id, player]) => {
    const tile = player.lastTile!;
    const sameTile = bankruptEntries.filter(([, fp]) => fp.lastTile === tile);
    const index = sameTile.findIndex(([otherId]) => otherId === id);
    const spot = bankruptTokenSpot(layout, tile, sameTile.length, index);
    return spot ? [{ id, spot, player }] : [];
  });

  const tiles = useMemo(() => getBoardInitState(pack.tiles), [pack]);
  const [tradeDraft, setTradeDraft] = useState<TradeDraftTarget | null>(null);

  // Unflip any open card when the user clicks anywhere that isn't a tile or the
  // flipped card itself (e.g. the centre panel, dashboard, log).
  useEffect(() => {
    const anyFlipped = cardsBack.some(card => card.clicked);
    if (!anyFlipped) return undefined;
    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest('.Tile, .property-card, .modal__overlay')) return;
      dispatch({
        type: 'FLIP_CARD',
        payload: cardsBack.map(card => (card.clicked ? { ...card, clicked: false } : card)),
      });
    };
    document.addEventListener('click', onDocumentClick);
    return () => document.removeEventListener('click', onDocumentClick);
  }, [cardsBack]);

  const openTrade = (draft: TradeDraftTarget = {}) => {
    if (typeof playerId === 'string') setTradeDraft(draft);
  };
  const closeTrade = () => setTradeDraft(null);

  return (
    <sellPromptContext.Provider value={{
      tradeDraft,
      openTrade,
      closeTrade,
    }}
    >
      <cardFlipContext.Provider value={{ cardsBack, dispatch }}>
        <displayPositionsContext.Provider value={tokenMoves}>
          <div className="game">
            <section
              className="Board"
              ref={boardRef}
              style={{ '--track-x': `${layout.trackX}px`, '--track-y': `${layout.trackY}px` } as CSSProperties}
            >
              {tiles.map((tile, index) => (
                <Tile
                  key={index}
                  id={index}
                  initState={tile}
                  occupied={Object.values(displayPositions).includes(index)}
                  current={displayPositions[highlightedId] === index}
                />
              ))}
              <section className={`center${state.boardState.auction?.phase === 'preparing' ? ' center--auction-prep' : ''}`}>
                {state.boardState.gameStarted
                  ? (
                    <>
                      <Dice />
                      <JailPanel />
                    </>
                  )
                  : <Lobby />}
              </section>
              <div className="board-notifications" aria-live="polite">
                <div id="board-notifications-top" className="board-notifications__slot" />
                <div id="board-notifications-center" className="board-notifications__slot" />
                <div id="board-notifications-bottom" className="board-notifications__slot" />
              </div>
              {boardSize.width > 0
                ? (
                  <>
                    <Track layout={layout} currentTile={displayPositions[highlightedId] ?? -1} />
                    <TrailLayer />
                    <Tokens
                      spots={tokenSpots}
                      bankruptSpots={bankruptSpots}
                      moving={tokenMoves.moving}
                      elements={tokenElements}
                    />
                  </>
                )
                : null}
            </section>
            <EffectsLayer />
            <aside className="game__side">
              <Dashboard />
              <Log />
            </aside>
          </div>
        </displayPositionsContext.Provider>
      </cardFlipContext.Provider>
    </sellPromptContext.Provider>
  );
}

export default Board;
