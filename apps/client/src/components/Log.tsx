import {
  useContext, useRef, useEffect, useState, type FormEvent,
} from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import './style/Log.css';
import type { LogEntry } from '@monopoly/shared';
import stateContext from '../internal';
import displayPositionsContext from '../displayPositionsContext';
import Disc from './Disc';
import Icon from './Icon';
import { formatMoney } from './dashboard/format';
import {
  cardText, plural, t, tileName,
} from '../i18n';

// Turn a log entry's raw params (tile index, colour, counts, sums) into words.
const logText = ({ key, params }: LogEntry): string => t(key, {
  ...params,
  tile: tileName(Number(params.tile)),
  color: t(`color.${params.color}`),
  card: cardText(String(params.card)),
  price: formatMoney(Number(params.price)),
  railroads: plural(Number(params.railroads), 'plural.railroad'),
});

function LogLine({ entry }: { entry: LogEntry }) {
  const { state } = useContext(stateContext);
  const { key, params } = entry;
  if (key !== 'log.chat') return <span className="log__text">{logText(entry)}</span>;
  const rawName = String(params.name || t('log.spectator'));
  const displayName = params.spectator && params.name
    ? t('log.spectatorName', { name: rawName })
    : rawName;
  const senderId = params.playerId ? String(params.playerId) : '';
  const avatar = senderId
    ? (state.players[senderId]?.avatar ?? state.boardState.finishedPlayers[senderId]?.avatar)
    : undefined;
  return (
    <span className="log__text">
      <Disc name={rawName} color={String(params.color)} avatar={avatar} />
      <b>{displayName}</b>
      {`: ${params.message}`}
    </span>
  );
}

// Chat messages and big moments stand out from the routine events.
const lineClass = (key: string): string => {
  if (key === 'log.chat') return 'log__line log__line--chat';
  if (
    key === 'log.bankrupt'
    || key === 'log.disqualified'
    || key === 'log.wins'
    || key === 'log.monopolyCompleted'
  ) return 'log__line log__line--major';
  return 'log__line';
};

export default function Log() {
  const { state, socketFunctions } = useContext(stateContext);
  const { moving } = useContext(displayPositionsContext);
  const reduced = useReducedMotion() ?? false;
  const [chat, setChat] = useState('');
  const [shownLogs, setShownLogs] = useState<LogEntry[]>(state.boardState.logs);
  const scrollRef = useRef<HTMLElement>(null);

  // Buffer newly arrived game log entries until tokens finish walking so the log
  // does not spoil the landing outcome, while showing live chat immediately.
  useEffect(() => {
    const allLogs = state.boardState.logs;
    if (moving.length === 0 || shownLogs.length === 0 || allLogs.length < shownLogs.length) {
      setShownLogs(allLogs);
      return;
    }
    const newChats = allLogs.slice(shownLogs.length).filter((entry) => entry.key === 'log.chat');
    if (newChats.length > 0) {
      setShownLogs((prev) => [...prev, ...newChats]);
    }
  }, [moving.length, state.boardState.logs, shownLogs.length]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [shownLogs]);

  const sendChat = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (chat) socketFunctions.sendChat(chat);
    setChat('');
    e.currentTarget.reset();
  };

  return (
    <section className="panel log">
      <h2 className="panel__title">{t('log.title')}</h2>
      <section ref={scrollRef} className="log__list">
        {state.loaded
          ? shownLogs.map((e, i) => (
            <motion.p
              key={i}
              className={lineClass(e.key)}
              initial={reduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
            >
              <time className="log__time" title={e.time}>{e.time.slice(0, 5)}</time>
              <LogLine entry={e} />
            </motion.p>
          ))
          : <p>{t('loading')}</p>}
      </section>
      <form className="log__form" onSubmit={sendChat}>
        <input className="field" onChange={e => setChat(e.target.value)} type="text" name="chat" id="chat" autoComplete="off" placeholder={t('chat.placeholder')} aria-label={t('chat.placeholder')} />
        <button className="btn" type="submit" aria-label={t('chat.send')} title={t('chat.send')}><Icon name="send" /></button>
      </form>
    </section>
  );
}
