import { getActivePack } from '../packStore';
import { FX } from './config';
import {
  effects, canPlay, cellRect, tokenRect, middle, ring, rectRing, burst, fly, trail, label, outline, later,
  themeColor, playerColor, groupColor,
} from './effects';
import { formatMoney } from '../components/dashboard/format';

// The effects themselves, registered by name for playEffect. Each takes its
// timings and counts from ./config.ts. Simple ones animate the DOM element
// itself (element.animate, so React re-renders don't cut them short); the rest
// draw on the canvas.

const cellOf = (cell: number | undefined) => (cell === undefined ? undefined : cellRect(cell));
const tileElement = (cell: number | undefined) => document.querySelector(`.Tile[data-tile="${cell}"]`);
// A player's colour, read from their token on the board.
const colorOfPlayer = (player: string | undefined) => playerColor(
  document.querySelector<HTMLElement>(`.token[data-player="${player}"] .disc`)?.dataset.color ?? 'grey',
);

// A short glow around a tile, in `color`.
const pulseTile = (cell: number | undefined, color: string, duration: number) => {
  tileElement(cell)?.animate([
    { boxShadow: `0 0 0 0 ${color}` },
    { boxShadow: `0 0 0 3px ${color}, 0 0 18px ${color}` },
    { boxShadow: `0 0 0 0 ${color}` },
  ], { duration, easing: 'ease-out' });
};

// 1. Dice: a bounce while the cubes tumble, then a small shake and dust; a
// double adds a neon ring around the dice and lights up "Double!".
effects.dice = ({ double }) => {
  const cubes = document.querySelector('.dice__cubes');
  if (!cubes) return;
  const {
    tumbleMs, bounceHeight, shakeMs, shakePx, dust, dustColor, doubleRingMs, doubleColor,
  } = FX.dice;
  cubes.animate([
    { transform: 'translateY(0)' },
    { transform: `translateY(${-bounceHeight}px)`, offset: 0.3 },
    { transform: 'translateY(0)', offset: 0.62 },
    { transform: `translateY(${-bounceHeight * 0.3}px)`, offset: 0.8 },
    { transform: 'translateY(0)' },
  ], { duration: tumbleMs, easing: 'ease-in-out' });
  later(tumbleMs, () => {
    if (!canPlay()) return;
    cubes.animate([
      { transform: 'translateX(0)' },
      { transform: `translateX(${-shakePx}px)` },
      { transform: `translateX(${shakePx}px)` },
      { transform: 'translateX(0)' },
    ], { duration: shakeMs });
    cubes.querySelectorAll('.die').forEach((die) => {
      const rect = die.getBoundingClientRect();
      burst({ x: rect.left + rect.width / 2, y: rect.bottom }, Math.round(dust / 2), {
        kind: 'dust', color: dustColor, speed: 70, gravity: -30, drag: 0.05, size: 5, life: 600,
      });
    });
    if (!double) return;
    const color = themeColor(doubleColor);
    const rect = cubes.getBoundingClientRect();
    ring(middle(rect), {
      from: rect.width * 0.35, to: rect.width * 0.7, color, width: 3, life: doubleRingMs,
    });
    document.querySelector('.dice__result .tag')?.animate([
      { boxShadow: `0 0 0 0 ${color}`, textShadow: 'none' },
      { boxShadow: `0 0 16px ${color}`, textShadow: `0 0 8px ${color}` },
      { boxShadow: `0 0 0 0 ${color}`, textShadow: 'none' },
    ], { duration: doubleRingMs });
  });
};

// 2. Token move: a thin trail behind the token, a ripple on each tile it
// passes, and on the last one a pulse and a neon ring in the tile's colour.
effects.trail = ({ player, color = '#fff', ms = 0 }) => {
  const token = document.querySelector(`.token[data-player="${player}"]`);
  if (token) trail(token, color, ms);
};

effects.ripple = ({ cell, color = '#fff' }) => {
  const rect = cellOf(cell);
  if (!rect) return;
  rectRing(rect, {
    from: 0, to: Math.min(rect.width, rect.height) * 0.16, color, width: FX.ripple.width, life: FX.ripple.ms,
  });
};

effects.land = ({ cell, color = '#fff' }) => {
  const rect = cellOf(cell);
  if (!rect) return;
  pulseTile(cell, color, FX.land.pulseMs);
  rectRing(rect, {
    from: 0, to: Math.min(rect.width, rect.height) * 0.28, color, width: 2.5, life: FX.land.ringMs,
  });
};

// 3. Passing Start: two golden neon rings from the Start tile, a spray of coins
// and "+N ₴" floating up.
effects.start = ({ amount = 0 }) => {
  const rect = cellOf(0);
  if (!rect) return;
  const at = middle(rect);
  const size = Math.min(rect.width, rect.height);
  const {
    ringMs, rings, coins, textMs, textRise, color,
  } = FX.start;
  for (let i = 0; i < rings; i += 1) {
    ring(at, {
      from: size * 0.2, to: size * (0.8 + i * 0.35), color, width: 3, life: ringMs, delay: i * 150,
    });
  }
  burst(at, coins, {
    kind: 'coin', size: 7, speed: 220, gravity: 500, drag: 0.6, life: ringMs,
  });
  label({ x: at.x, y: at.y - size * 0.3 }, `+${formatMoney(amount)}`, color, textMs, textRise);
};

// 4. Buying: concentric neon rings in the buyer's colour, sparks, and the tile's
// border drawn on around it.
effects.buy = ({ cell, player }) => {
  const rect = cellOf(cell);
  if (!rect) return;
  const color = colorOfPlayer(player);
  const at = middle(rect);
  const size = Math.min(rect.width, rect.height);
  const {
    ringMs, rings, sparks, frameMs,
  } = FX.buy;
  for (let i = 0; i < rings; i += 1) {
    ring(at, {
      from: size * 0.2, to: size * (0.6 + i * 0.3), color, width: 2.5, life: ringMs, delay: i * 120,
    });
  }
  burst(at, sparks, {
    kind: 'spark', color, size: 3, speed: 260, drag: 0.05, life: 500,
  });
  outline(rect, color, frameMs);
};

// 5. Rent: coins fly in an arc from the payer's token to the owner's. (The
// balances count up and down in the players panel by themselves.)
effects.rent = ({ player, to }) => {
  const from = player ? tokenRect(player) : undefined;
  const target = to ? tokenRect(to) : undefined;
  if (!from || !target) return;
  fly(middle(from), middle(target), FX.rent.coins);
};

// 6. Building: the new house (or hotel) pops in, with a few sparks; more for a
// hotel.
effects.build = ({ cell, hotel }) => {
  const buildings = tileElement(cell)?.querySelectorAll('.tile__building');
  const built = buildings?.[buildings.length - 1];
  if (!built) return;
  built.animate([
    { transform: 'scale(0)' },
    { transform: 'scale(1.6)', offset: 0.6 },
    { transform: 'scale(1)' },
  ], { duration: FX.build.bounceMs, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
  burst(middle(built.getBoundingClientRect()), hotel ? FX.build.sparksHotel : FX.build.sparksHouse, {
    kind: 'spark', color: '#fff3c4', size: hotel ? 3 : 2, speed: hotel ? 180 : 110, drag: 0.05, life: 450,
  });
};

// 7. Mortgage: the tile fades to grey under a grey "locked" ring. Paying it off:
// the colour comes back with a ring in the group's colour.
const recolour = (cell: number | undefined, from: number, to: number) => {
  tileElement(cell)?.querySelectorAll('.tile__body, .tile__strip').forEach(part => part.animate([
    { filter: `grayscale(${from})` },
    { filter: `grayscale(${to})` },
  ], { duration: FX.mortgage.ms, easing: 'ease-out' }));
};

const tileRing = (cell: number | undefined, color: string, life: number, lock = false) => {
  const rect = cellOf(cell);
  if (!rect) return;
  const size = Math.min(rect.width, rect.height);
  ring(middle(rect), {
    from: size * 0.3, to: size * 0.55, color, width: 2.5, life, lock,
  });
};

effects.mortgage = ({ cell }) => {
  recolour(cell, 0, 1);
  tileRing(cell, FX.mortgage.color, FX.mortgage.ms, true);
};

effects.unmortgage = ({ cell }) => {
  recolour(cell, 1, 0);
  tileRing(cell, groupColor(cell === undefined ? undefined : getActivePack().tiles[cell]?.color), FX.mortgage.ms);
};

// 8. Jail: a red neon ring from the jail tile and a short shake of the board.
// Getting out: a green ring.
effects.jail = () => {
  tileRing(10, FX.jail.color, FX.jail.ringMs);
  const { shakeMs, shakePx } = FX.jail;
  document.querySelector('.Board')?.animate([
    { transform: 'translate(0, 0)' },
    { transform: `translate(${-shakePx}px, ${shakePx / 2}px)` },
    { transform: `translate(${shakePx}px, ${-shakePx / 2}px)` },
    { transform: `translate(${-shakePx / 2}px, 0)` },
    { transform: 'translate(0, 0)' },
  ], { duration: shakeMs });
};

effects.free = () => tileRing(10, FX.jail.freeColor, FX.jail.ringMs);

// 10. Trade accepted: sparks fly from the tile to both players.
effects.trade = ({ cell, player, to }) => {
  const rect = cellOf(cell);
  if (!rect) return;
  const at = middle(rect);
  [player, to].forEach((id) => {
    const target = id ? tokenRect(id) : undefined;
    if (!target) return;
    fly(at, middle(target), FX.trade.sparks, {
      kind: 'dot', color: colorOfPlayer(id), size: 3, life: FX.trade.ms, height: 40, spread: 20,
    });
  });
};

// 11. Bankruptcy: the token bursts into particles of its colour, the tiles it
// owned flicker out and the player fades into the bankrupt list.
effects.bankrupt = ({
  player, x = 0, y = 0, color = '#fff', cells = [],
}) => {
  burst({ x, y }, FX.bankrupt.particles, {
    kind: 'dot', color, size: 3, speed: 140, gravity: 120, drag: 0.3, life: FX.bankrupt.ms,
  });
  cells.forEach(cell => tileElement(cell)?.animate([
    { opacity: 1 },
    { opacity: 0.3 },
    { opacity: 1 },
  ], { duration: FX.bankrupt.fadeMs, easing: 'ease-out' }));
  document.querySelector(`[data-finished="${player}"]`)?.animate([
    { opacity: 1, filter: 'none' },
    { opacity: 0.5, filter: 'grayscale(1)' },
  ], { duration: FX.bankrupt.fadeMs, easing: 'ease-out' });
};

// 12. Win: fireworks over the winner's screen.
effects.win = () => {
  const { ms, bursts, particlesPerBurst } = FX.win;
  const colours = ['#ffc44d', '#4dff9a', '#5a93ff', '#ff5f9e', '#f4f6fa'];
  for (let i = 0; i < bursts; i += 1) {
    later((i * (ms - 800)) / bursts, () => {
      if (!canPlay()) return;
      const at = {
        x: window.innerWidth * (0.2 + Math.random() * 0.6),
        y: window.innerHeight * (0.15 + Math.random() * 0.45),
      };
      burst(at, particlesPerBurst, {
        kind: 'spark', color: colours[i % colours.length], size: 3, speed: 260, gravity: 160, drag: 0.4, life: 1100,
      });
    });
  }
};
