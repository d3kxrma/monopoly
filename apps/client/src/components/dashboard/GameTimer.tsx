import { useContext, useEffect, useState } from 'react';
import stateContext from '../../internal';
import Icon from '../Icon';
import { t } from '../../i18n';

export const formatGameDuration = (ms: number): string => {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
};

export default function GameTimer() {
  const { state } = useContext(stateContext);
  const {
    gameStarted, gameStartedAt, gameEndedAt, winner,
  } = state.boardState;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!gameStarted || !gameStartedAt || winner || gameEndedAt) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [gameStarted, gameStartedAt, winner, gameEndedAt]);

  if (!state.loaded || !gameStarted || !gameStartedAt) return null;

  const endTime = gameEndedAt ?? now;
  const formatted = formatGameDuration(endTime - gameStartedAt);

  return (
    <span className="game-timer" title={t('timer.label')} aria-label={`${t('timer.label')}: ${formatted}`}>
      <Icon name="clock" />
      {formatted}
    </span>
  );
}
