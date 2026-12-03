import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { FX } from '../../effects/config';
import { canPlay } from '../../effects/effects';
import { formatMoney } from './format';

// A balance that counts up or down to a new value and flashes green (got money)
// or red (paid), when effects are on. The first value just shows.
export default function Balance({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const [flash, setFlash] = useState<'gain' | 'loss' | null>(null);
  const target = useRef(value);

  useEffect(() => {
    const from = target.current;
    if (value === from) return undefined;
    target.current = value;
    if (!canPlay()) {
      setShown(value);
      setFlash(null);
      return undefined;
    }
    setFlash(value > from ? 'gain' : 'loss');
    const started = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const progress = Math.min(1, (now - started) / FX.money.countMs);
      setShown(Math.round(from + (value - from) * progress));
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    const timer = setTimeout(() => setFlash(null), FX.money.flashMs);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      setShown(value);
    };
  }, [value]);

  return (
    <span
      className={`player-card__balance${flash ? ` balance--${flash}` : ''}`}
      style={{
        '--flash': `var(${flash === 'loss' ? FX.money.loss : FX.money.gain})`,
        '--flash-ms': `${FX.money.flashMs}ms`,
      } as CSSProperties}
    >
      {formatMoney(shown)}
    </span>
  );
}
