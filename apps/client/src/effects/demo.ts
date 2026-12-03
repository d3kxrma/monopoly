import { playEffect, type EffectOptions } from './effects';

// Dev only (loaded for ?fx=name): plays one effect every few seconds with
// sample options taken from the board, so each can be looked at on its own.
const players = (): string[] => [...document.querySelectorAll<HTMLElement>('.token')].map(token => token.dataset.player ?? '');

const samples: Record<string, () => EffectOptions> = {
  dice: () => ({ double: Math.random() < 0.5 }),
  trail: () => ({ player: players()[0], color: '#5a93ff', ms: 1500 }),
  ripple: () => ({ cell: 3, color: '#5a93ff' }),
  land: () => ({ cell: 6, color: '#83d6f6' }),
  start: () => ({ amount: 200 }),
  buy: () => ({ cell: 6, player: players()[0] }),
  rent: () => ({ player: players()[0], to: players()[1] }),
  build: () => ({ cell: [...document.querySelectorAll('.tile__building')].length ? Number(document.querySelector('.tile__building')?.closest<HTMLElement>('.Tile')?.dataset.tile) : 1, hotel: Math.random() < 0.5 }),
  mortgage: () => ({ cell: 6 }),
  unmortgage: () => ({ cell: 6 }),
  jail: () => ({}),
  free: () => ({}),
  trade: () => ({ cell: 6, player: players()[0], to: players()[1] }),
  bankrupt: () => {
    const token = document.querySelector('.token')?.getBoundingClientRect();
    return {
      x: (token?.left ?? 0) + (token?.width ?? 0) / 2, y: (token?.top ?? 0) + (token?.height ?? 0) / 2, color: '#ff5f5f', cells: [1, 3],
    };
  },
  win: () => ({}),
};

export const runDemo = (name: string): (() => void) => {
  const play = () => playEffect(name, samples[name]?.() ?? { cell: 1, player: players()[0] });
  const timer = setInterval(play, 3500);
  const first = setTimeout(play, 800);
  return () => {
    clearInterval(timer);
    clearTimeout(first);
  };
};
