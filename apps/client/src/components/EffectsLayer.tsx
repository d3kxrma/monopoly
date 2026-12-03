import { useEffect, useRef } from 'react';
import { mountEffects, mountUnder } from '../effects/effects';
import '../effects/list';

// The one canvas the effects draw on, over the whole screen, never in the way.
export default function EffectsLayer() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvasRef.current) return undefined;
    const unmount = mountEffects(canvasRef.current);
    // Dev only: ?fx=name plays one effect over and over (see effects/demo.ts).
    const demo = new URLSearchParams(window.location.search).get('fx');
    let stop: (() => void) | undefined;
    if (import.meta.env.DEV && demo) {
      void import('../effects/demo').then(({ runDemo }) => { stop = runDemo(demo); });
    }
    return () => {
      stop?.();
      unmount();
    };
  }, []);

  return <canvas ref={canvasRef} className="effects" aria-hidden="true" />;
}

// The board's canvas under the tokens, where trails are drawn.
export function TrailLayer() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => (canvasRef.current ? mountUnder(canvasRef.current) : undefined), []);
  return <canvas ref={canvasRef} className="effects-under" aria-hidden="true" />;
}
