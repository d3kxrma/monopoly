import {
  useEffect, useReducer, useRef, useState,
} from 'react';
import { io } from 'socket.io-client';
import type { GameState, JoinedInfo, TradeResult } from '@monopoly/shared';
import Board from './components/Board';
import JoinForm from './components/JoinForm';
import { useToast } from './components/Toast';
import { t, useLocale } from './i18n';
import { setActivePack } from './packStore';
import { buildRoomInviteUrl, clearRoomFromUrl } from './roomLink';
import stateContext from './internal';
import type { AppSocket, SocketFunctions } from './types';
import './App.css';

// __SOCKET_URL__ is injected by Vite's `define` (see vite.config.ts) at build
// time. The `typeof` guard keeps this safe in dev too, where it resolves to
// same-origin (empty) and the Vite proxy forwards socket.io traffic.
const socketUrl = typeof __SOCKET_URL__ !== 'undefined' ? __SOCKET_URL__ : '';
// Connects on login: the handshake is refused without the team password.
const socket: AppSocket = io(socketUrl || undefined, { autoConnect: false });

const socketFunctions: SocketFunctions = {
  newPlayer: (name, roomId, playerToken, avatar, packName, mode) => (
    socket.emit('new player', name, roomId, playerToken, avatar, packName, mode)
  ),
  rollDice: () => socket.emit('roll dice'),
  buyProperty: () => socket.emit('buy property', true),
  chooseIncomeTax: (choice) => socket.emit('choose income tax', choice),
  drawCard: () => socket.emit('draw card'),
  sendChat: (message) => socket.emit('send chat', message),
  proposeTrade: (proposal) => socket.emit('propose trade', proposal),
  acceptTrade: (tradeId) => socket.emit('accept trade', tradeId),
  declineTrade: (tradeId) => socket.emit('decline trade', tradeId),
  cancelTrade: (tradeId) => socket.emit('cancel trade', tradeId),
  resolveMortgagedTransfer: (tileID, liftNow) => socket.emit('resolve mortgaged transfer', tileID, liftNow),
  payDebt: () => socket.emit('pay debt'),
  declareBankruptcy: () => socket.emit('declare bankruptcy'),
  startGame: () => socket.emit('start game', ''),
  restartLobby: () => socket.emit('restart lobby'),
  kickPlayer: (targetId) => socket.emit('kick player', targetId),
  becomeSpectator: () => socket.emit('become spectator'),
  leaveRoom: () => socket.emit('leave room'),
  buildHouse: (tileID) => socket.emit('build house', tileID),
  sellHouse: (tileID) => socket.emit('sell house', tileID),
  mortgageProperty: (tileID) => socket.emit('mortgage property', tileID),
  unmortgageProperty: (tileID) => socket.emit('unmortgage property', tileID),
  payBail: () => socket.emit('pay bail'),
  useJailCard: () => socket.emit('use jail card'),
  declineProperty: () => socket.emit('decline property'),
  joinAuction: () => socket.emit('join auction'),
  declineAuction: () => socket.emit('decline auction'),
  placeBid: (amount) => socket.emit('place bid', amount),
  passBid: () => socket.emit('pass bid'),
};

const initialState: GameState = {
  boardState: {
    gameStarted: false,
    players: [],
    finishedPlayers: {},
    currentPlayer: { id: '', hasMoved: false },
    logs: [],
    diceValue: { dice1: 0, dice2: 0 },
    ownedProps: {},
    winner: null,
    auction: null,
    auctionQueue: [],
    pendingDebts: [],
    pendingMortgageDecisions: [],
    pendingTrades: [],
    transactions: [],
  },
  players: {},
  turnInfo: {},
  loaded: false,
};

type Action = { type: 'updateGameState'; payload: GameState };

const reducer = (state: GameState, action: Action): GameState => {
  switch (action.type) {
    case 'updateGameState':
      return { ...action.payload };
    default:
      return state;
  }
};

export default function App() {
  useLocale();
  const [state, dispatch] = useReducer(reducer, initialState);
  const [playerId, setPlayerId] = useState<string | false>(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  const seenLogCountRef = useRef<number | null>(null);
  // What this tab joined with, so it can rejoin by itself after a dropped
  // connection. Kept apart from localStorage, which other tabs may overwrite.
  const session = useRef<{
    name: string;
    roomId: string;
    playerToken: string;
    password: string;
    avatar?: string;
    packName?: string;
    mode?: 'join' | 'create';
  } | null>(null);

  const handleJoin = (
    name: string,
    roomId: string,
    password: string,
    avatar?: string,
    packName?: string,
    mode?: 'join' | 'create',
  ) => {
    const playerToken = localStorage.getItem('playerToken') ?? '';
    session.current = {
      name, roomId, playerToken, password, avatar, packName, mode,
    };
    setError('');
    // `onConnect` joins the room as soon as the password is accepted.
    socket.auth = { password };
    // Already connecting (e.g. a double click): the pending attempt will do.
    if (!socket.active) socket.connect();
  };

  const handleLeaveRoom = () => {
    if (socket.connected) socketFunctions.leaveRoom();
    session.current = null;
    socket.disconnect();
    try {
      localStorage.removeItem('playerToken');
      localStorage.removeItem('roomId');
    } catch {
      // Ignore storage errors.
    }
    try {
      const cleanUrl = clearRoomFromUrl(
        window.location.origin,
        window.location.pathname,
        window.location.search,
      );
      window.history.replaceState(null, '', cleanUrl);
    } catch {
      // Ignore history API restrictions.
    }
    dispatch({ type: 'updateGameState', payload: initialState });
    setPlayerId(false);
    setJoined(false);
    setError('');
  };

  useEffect(() => {
    const onConnect = () => {
      if (!session.current) return;
      const {
        name, roomId, playerToken, avatar, packName, mode,
      } = session.current;
      socketFunctions.newPlayer(name, roomId, playerToken, avatar, packName, mode);
    };
    const onJoined = (info: JoinedInfo) => {
      if (info.pack) {
        setActivePack(info.pack);
        localStorage.setItem('packName', info.pack.name);
      }
      setPlayerId(info.playerId);
      setJoined(true);
      setError('');
      if (info.spectator) {
        toast.show(t('toast.spectator'));
        localStorage.removeItem('playerToken');
        if (session.current) session.current.playerToken = '';
      }
      if (!session.current) return;
      // Clear uploaded data once joined so silent reconnects keep the server's copy.
      session.current.avatar = undefined;
      sessionStorage.setItem('teamPassword', session.current.password);
      if (!info.playerToken) return;
      session.current.playerToken = info.playerToken;
      localStorage.setItem('playerName', session.current.name);
      localStorage.setItem('roomId', info.roomId);
      localStorage.setItem('playerToken', info.playerToken);
      session.current.roomId = info.roomId;
      session.current.mode = 'join';
      try {
        const inviteUrl = buildRoomInviteUrl(window.location.origin, window.location.pathname, info.roomId);
        window.history.replaceState(null, '', inviteUrl);
      } catch {
        // Ignore history API restrictions.
      }
    };
    const onConnectError = (err: Error) => {
      // An active socket keeps retrying by itself; otherwise the server refused it.
      if (socket.active) {
        setError(t('error.noConnection'));
        return;
      }
      session.current = null;
      setJoined(false);
      setError(t(err.message));
    };
    // The server only drops a socket when its seat is taken over elsewhere.
    const onDisconnect = (reason: string) => {
      if (reason !== 'io server disconnect') return;
      session.current = null;
      setJoined(false);
      toast.show(t('toast.otherTab'));
    };
    const onUpdate = (newState: GameState) => dispatch({ type: 'updateGameState', payload: newState });
    // The server refused to let this player join the room (e.g. duplicate name).
    const onJoinError = (reason: string) => {
      session.current = null;
      setJoined(false);
      setError(t(reason));
      socket.disconnect();
    };
    // The server says why it refused something this player tried.
    const onRejected = (reason: string) => toast.show(t(reason));
    const onTradeAccepted = (info: TradeResult) => (
      toast.show(t('toast.tradeAccepted', { name: info.otherPlayerName }))
    );
    const onTradeDeclined = (info: TradeResult) => (
      toast.show(t('toast.tradeDeclined', { name: info.otherPlayerName }))
    );

    socket.on('connect', onConnect);
    socket.on('connect_error', onConnectError);
    socket.on('joined', onJoined);
    socket.on('join error', onJoinError);
    socket.on('disconnect', onDisconnect);
    socket.on('update', onUpdate);
    socket.on('rejected', onRejected);
    socket.on('trade accepted', onTradeAccepted);
    socket.on('trade declined', onTradeDeclined);

    const preventUnload = () => false;
    window.onbeforeunload = preventUnload;

    return () => {
      socket.off('connect', onConnect);
      socket.off('connect_error', onConnectError);
      socket.off('joined', onJoined);
      socket.off('join error', onJoinError);
      socket.off('disconnect', onDisconnect);
      socket.off('update', onUpdate);
      socket.off('rejected', onRejected);
      socket.off('trade accepted', onTradeAccepted);
      socket.off('trade declined', onTradeDeclined);
      if (window.onbeforeunload === preventUnload) window.onbeforeunload = null;
    };
  }, [toast]);

  // Show a toast to every connected player/spectator whenever a new monopoly
  // completion entry arrives in the log.
  useEffect(() => {
    if (!state.loaded) {
      seenLogCountRef.current = null;
      return;
    }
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
  }, [state.loaded, state.boardState, toast]);

  return (
    <stateContext.Provider value={{
      state, socketFunctions, playerId, socket, onLeaveRoom: handleLeaveRoom,
    }}
    >
      <main className="App">
        {joined ? <Board /> : <JoinForm onJoin={handleJoin} error={error} />}
      </main>
    </stateContext.Provider>
  );
}
