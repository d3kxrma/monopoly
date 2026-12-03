import { useEffect, useState } from 'react';

// Pure helper for animation-gated state updates: returns `next` when animations
// have settled (or on bypass such as initial load/resync), otherwise holds `prev`.
export const resolveSettledValue = <T,>(
  prev: T,
  next: T,
  settled: boolean,
  bypass = false,
): T => (settled || bypass ? next : prev);

// Holds back visual state updates until token animations settle (`settled === true`),
// preventing balances, badges, or modals from spoiling move outcomes early.
export function useSettledState<T>(value: T, settled: boolean, bypass = false): T {
  const [shown, setShown] = useState<T>(value);

  useEffect(() => {
    setShown((prev) => resolveSettledValue(prev, value, settled, bypass));
  }, [value, settled, bypass]);

  return settled || bypass ? value : shown;
}
