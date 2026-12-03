import { FX } from './config';
import { getCurrencySymbol } from '../i18n';

// Visual effects drawn on one canvas over the whole screen: particles, neon
// rings, trails, floating labels. Positions come from the DOM (tiles, tokens),
// in screen pixels. The frame loop runs only while something is playing.

// ---- Settings ----

const STORAGE_KEY = 'effects';
const listeners = new Set<() => void>();

// On unless switched off; reduced motion makes "off" the default.
export const effectsOn = (): boolean => {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) return saved === 'on';
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

export const setEffectsOn = (on: boolean): void => {
  localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  if (!on) clearAll();
  listeners.forEach(listener => listener());
};

export const subscribeEffects = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// Quiet from a reconnect until its first state has been taken in, so nothing
// (not even a balance counting up) replays what was missed.
let quiet = false;
export const setQuiet = (on: boolean): void => { quiet = on; };

// Effects play only when switched on, the tab is in front and not catching up.
export const canPlay = (): boolean => effectsOn() && !document.hidden && !quiet;

// ---- Where things are ----

export interface Point { x: number; y: number }

export const cellRect = (cell: number): DOMRect | undefined => document.querySelector(`.Tile[data-tile="${cell}"]`)?.getBoundingClientRect();
export const tokenRect = (player: string): DOMRect | undefined => document.querySelector(`.token[data-player="${player}"]`)?.getBoundingClientRect();
export const middle = (rect: DOMRect): Point => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });

// A theme colour ('--accent', or a player / group colour name) as a CSS colour.
// Colours too dark to glow are swapped for a light grey.
export const themeColor = (value: string): string => {
  const resolved = value.startsWith('--')
    ? getComputedStyle(document.documentElement).getPropertyValue(value).trim() || FX.darkFallback
    : value;
  const hex = /^#([0-9a-f]{6})$/i.exec(resolved);
  if (hex) {
    const n = parseInt(hex[1], 16);
    const light = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
    if (light < 60) return FX.darkFallback;
  }
  return resolved;
};
export const playerColor = (color: string): string => themeColor(`--player-${color}`);
export const groupColor = (color: string | undefined): string => (color && color !== 'railroad'
  ? themeColor(`--group-${color}`)
  : themeColor(FX.land.fallbackColor));

// ---- Things being drawn ----

type ParticleKind = 'dot' | 'spark' | 'coin' | 'dust';

interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  // Pull down per second², and the share of speed kept per second.
  gravity: number;
  drag: number;
  size: number;
  color: string;
  age: number;
  life: number;
  delay: number;
  // Coins flying along a curve from one spot to another instead of falling.
  path?: { from: Point; to: Point; control: Point };
}

interface Ring {
  x: number;
  y: number;
  // When set, draws an expanding rounded-rectangle contour around `rect`
  // (from/to are outward offsets in px) instead of a circle at (x, y).
  rect?: DOMRect;
  radius: number;
  from: number;
  to: number;
  color: string;
  width: number;
  age: number;
  life: number;
  delay: number;
  lock: boolean;
}

interface Trail {
  element: Element;
  color: string;
  until: number;
  points: { x: number; y: number; at: number }[];
}

interface Label {
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
  life: number;
  rise: number;
}

interface Outline {
  rect: DOMRect;
  color: string;
  age: number;
  life: number;
}

let canvas: HTMLCanvasElement | null = null;
let context: CanvasRenderingContext2D | null = null;
// Trails go on a second canvas inside the board, under the tokens.
let under: HTMLCanvasElement | null = null;
let underContext: CanvasRenderingContext2D | null = null;
let frame = 0;
let last = 0;
const particles: Particle[] = [];
const rings: Ring[] = [];
const trails: Trail[] = [];
const labels: Label[] = [];
const outlines: Outline[] = [];
const timers: { at: number; run: () => void }[] = [];

const clearAll = () => {
  particles.length = 0;
  rings.length = 0;
  trails.length = 0;
  labels.length = 0;
  outlines.length = 0;
  timers.length = 0;
};

// A small gold coin with the active currency sign, drawn once per symbol and stamped per particle.
let coinSprite: HTMLCanvasElement | null = null;
let coinSpriteSymbol = '';
const coin = (): HTMLCanvasElement => {
  const symbol = getCurrencySymbol();
  if (coinSprite && coinSpriteSymbol === symbol) return coinSprite;
  coinSpriteSymbol = symbol;
  coinSprite = document.createElement('canvas');
  coinSprite.width = 32;
  coinSprite.height = 32;
  const draw = coinSprite.getContext('2d');
  if (draw) {
    draw.fillStyle = '#ffc44d';
    draw.beginPath();
    draw.arc(16, 16, 14, 0, Math.PI * 2);
    draw.fill();
    draw.strokeStyle = '#a8740f';
    draw.lineWidth = 2;
    draw.stroke();
    draw.fillStyle = '#6b4a08';
    draw.font = `700 ${symbol.length > 1 ? 11 : 18}px Onest, sans-serif`;
    draw.textAlign = 'center';
    draw.textBaseline = 'middle';
    draw.fillText(symbol, 16, 17);
  }
  return coinSprite;
};

// ---- Adding things (the pools drop the oldest when full) ----

const pushCapped = <T>(list: T[], item: T, cap: number) => {
  if (list.length >= cap) list.shift();
  list.push(item);
};

export const addParticle = (particle: Partial<Particle> & { x: number; y: number }): void => {
  pushCapped(particles, {
    kind: 'dot', vx: 0, vy: 0, gravity: 0, drag: 1, size: 3, color: '#fff', age: 0, life: 600, delay: 0, ...particle,
  }, FX.maxParticles);
  start();
};

// Particles flying out of a point in every direction.
export const burst = (at: Point, count: number, options: Partial<Particle> & { speed?: number } = {}): void => {
  const { speed = 160, ...rest } = options;
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const velocity = speed * (0.4 + Math.random() * 0.8);
    addParticle({
      x: at.x, y: at.y, vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity, ...rest,
    });
  }
};

// Coins (or sparks) flying in an arc from one point to another.
export const fly = (from: Point, to: Point, count: number, options: Partial<Particle> & { height?: number; spread?: number } = {}): void => {
  const { height = FX.rent.arcHeight, spread = FX.rent.spreadMs, ...rest } = options;
  for (let i = 0; i < count; i += 1) {
    const control = {
      x: (from.x + to.x) / 2 + (Math.random() - 0.5) * 30,
      y: Math.min(from.y, to.y) - height * (0.7 + Math.random() * 0.6),
    };
    addParticle({
      x: from.x, y: from.y, kind: 'coin', size: 9, life: FX.rent.flightMs, delay: i * spread, path: { from, to, control }, ...rest,
    });
  }
};

export const ring = (at: Point, options: Partial<Ring> = {}): void => {
  pushCapped(rings, {
    x: at.x, y: at.y, radius: 0, from: 6, to: 40, color: '#fff', width: 2, age: 0, life: 500, delay: 0, lock: false, ...options,
  }, FX.maxRings);
  start();
};

// An expanding neon contour matching a tile's rounded-rectangle outline.
export const rectRing = (rect: DOMRect, options: Partial<Ring> = {}): void => {
  const center = middle(rect);
  pushCapped(rings, {
    x: center.x,
    y: center.y,
    rect,
    radius: 6,
    from: 0,
    to: 18,
    color: '#fff',
    width: 2,
    age: 0,
    life: 500,
    delay: 0,
    lock: false,
    ...options,
  }, FX.maxRings);
  start();
};

// A fading line behind a moving element, for `ms`.
export const trail = (element: Element, color: string, ms: number): void => {
  trails.push({
    element, color, until: performance.now() + ms, points: [],
  });
  start();
};

export const label = (at: Point, text: string, color: string, life: number, rise: number): void => {
  labels.push({
    x: at.x, y: at.y, text, color, age: 0, life, rise,
  });
  start();
};

// A rectangle's border drawn on clockwise, then fading.
export const outline = (rect: DOMRect, color: string, life: number): void => {
  outlines.push({
    rect, color, age: 0, life,
  });
  start();
};

export const later = (ms: number, run: () => void): void => {
  timers.push({ at: performance.now() + ms, run });
  start();
};

// ---- Drawing ----

const easeOut = (t: number) => 1 - (1 - t) ** 3;

// Neon without shadowBlur (too slow on big shapes): a wide faint stroke for the
// glow under the bright line, added up with 'lighter'.
const neon = (draw: CanvasRenderingContext2D, color: string, width: number, alpha: number) => {
  draw.strokeStyle = color;
  draw.globalAlpha = alpha * 0.22;
  draw.lineWidth = width + FX.glow;
  draw.stroke();
  draw.globalAlpha = alpha * 0.35;
  draw.lineWidth = width + FX.glow / 3;
  draw.stroke();
  draw.globalAlpha = alpha;
  draw.lineWidth = width;
  draw.stroke();
};

const drawParticle = (draw: CanvasRenderingContext2D, p: Particle) => {
  const fade = 1 - p.age / p.life;
  if (p.kind === 'coin') {
    draw.globalAlpha = Math.min(1, fade * 3);
    draw.drawImage(coin(), p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
    return;
  }
  draw.globalAlpha = fade;
  draw.fillStyle = p.color;
  if (p.kind === 'spark') {
    // A short streak along its direction.
    draw.strokeStyle = p.color;
    draw.lineWidth = p.size / 2;
    draw.beginPath();
    draw.moveTo(p.x, p.y);
    draw.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
    draw.stroke();
    return;
  }
  draw.beginPath();
  draw.arc(p.x, p.y, p.size * (p.kind === 'dust' ? 0.6 + p.age / p.life : fade), 0, Math.PI * 2);
  draw.fill();
};

const drawLock = (draw: CanvasRenderingContext2D, x: number, y: number) => {
  draw.beginPath();
  draw.rect(x - 6, y - 2, 12, 9);
  draw.moveTo(x - 3.5, y - 2);
  draw.arc(x, y - 4, 3.5, Math.PI, 0);
  draw.lineTo(x + 3.5, y - 2);
  draw.stroke();
};

const tick = (now: number) => {
  frame = 0;
  if (!canvas || !context) return;
  const dt = Math.min(64, now - last);
  last = now;
  const draw = context;
  const ratio = window.devicePixelRatio || 1;
  draw.setTransform(ratio, 0, 0, ratio, 0, 0);
  draw.clearRect(0, 0, canvas.width, canvas.height);

  for (let i = timers.length - 1; i >= 0; i -= 1) {
    if (timers[i].at <= now) timers.splice(i, 1)[0].run();
  }

  // Dust is plain; everything else adds up into light.
  draw.globalCompositeOperation = 'source-over';
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    if (p.delay > 0) { p.delay -= dt; continue; }
    p.age += dt;
    if (p.age >= p.life) { particles.splice(i, 1); continue; }
    const s = dt / 1000;
    if (p.path) {
      const t = easeOut(p.age / p.life);
      const u = 1 - t;
      p.x = u * u * p.path.from.x + 2 * u * t * p.path.control.x + t * t * p.path.to.x;
      p.y = u * u * p.path.from.y + 2 * u * t * p.path.control.y + t * t * p.path.to.y;
    } else {
      p.vy += p.gravity * s;
      p.vx *= p.drag ** s;
      p.vy *= p.drag ** s;
      p.x += p.vx * s;
      p.y += p.vy * s;
    }
    if (p.kind === 'dust' || p.kind === 'coin') drawParticle(draw, p);
  }
  draw.globalCompositeOperation = 'lighter';
  particles.forEach((p) => {
    if (p.delay <= 0 && p.kind !== 'dust' && p.kind !== 'coin') drawParticle(draw, p);
  });

  // Neon rings, trails and outlines.
  for (let i = rings.length - 1; i >= 0; i -= 1) {
    const r = rings[i];
    if (r.delay > 0) { r.delay -= dt; continue; }
    r.age += dt;
    if (r.age >= r.life) { rings.splice(i, 1); continue; }
    const t = r.age / r.life;
    const progress = r.from + (r.to - r.from) * easeOut(t);
    draw.beginPath();
    if (r.rect) {
      const x = r.rect.left - progress;
      const y = r.rect.top - progress;
      const w = r.rect.width + progress * 2;
      const h = r.rect.height + progress * 2;
      const corner = Math.max(0, r.radius + progress * 0.5);
      draw.roundRect(x, y, w, h, corner);
    } else {
      draw.arc(r.x, r.y, progress, 0, Math.PI * 2);
    }
    neon(draw, r.color, r.width, 1 - t);
    if (r.lock) {
      draw.lineWidth = 2;
      drawLock(draw, r.x, r.y);
    }
  }

  // Trails, on the canvas under the tokens (in its own coordinates).
  const below = underContext;
  const origin = under?.getBoundingClientRect();
  if (below && under && origin) {
    below.setTransform(ratio, 0, 0, ratio, -origin.left * ratio, -origin.top * ratio);
    below.clearRect(origin.left, origin.top, origin.width, origin.height);
    below.globalCompositeOperation = 'lighter';
  }
  for (let i = trails.length - 1; i >= 0; i -= 1) {
    const tr = trails[i];
    if (now < tr.until) {
      const rect = tr.element.getBoundingClientRect();
      if (rect.width) tr.points.push({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, at: now });
    }
    tr.points = tr.points.filter(point => now - point.at < FX.trail.fadeMs);
    if (now >= tr.until && tr.points.length === 0) { trails.splice(i, 1); continue; }
    if (!below) continue;
    below.lineCap = 'round';
    for (let j = 1; j < tr.points.length; j += 1) {
      below.beginPath();
      below.moveTo(tr.points[j - 1].x, tr.points[j - 1].y);
      below.lineTo(tr.points[j].x, tr.points[j].y);
      neon(below, tr.color, FX.trail.width, 1 - (now - tr.points[j].at) / FX.trail.fadeMs);
    }
  }
  if (below) below.globalAlpha = 1;

  for (let i = outlines.length - 1; i >= 0; i -= 1) {
    const o = outlines[i];
    o.age += dt;
    // Drawn on in the first two thirds, faded in the last third.
    if (o.age >= o.life * 1.5) { outlines.splice(i, 1); continue; }
    const { left, top, width, height } = o.rect;
    const perimeter = 2 * (width + height);
    draw.setLineDash([perimeter * Math.min(1, o.age / o.life), perimeter]);
    draw.beginPath();
    draw.rect(left + 1, top + 1, width - 2, height - 2);
    neon(draw, o.color, 2.5, o.age < o.life ? 1 : 1 - (o.age - o.life) / (o.life / 2));
    draw.setLineDash([]);
  }

  draw.globalCompositeOperation = 'source-over';
  for (let i = labels.length - 1; i >= 0; i -= 1) {
    const l = labels[i];
    l.age += dt;
    if (l.age >= l.life) { labels.splice(i, 1); continue; }
    const t = l.age / l.life;
    draw.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
    draw.fillStyle = l.color;
    draw.shadowColor = l.color;
    draw.shadowBlur = 10;
    draw.font = '800 20px Onest, sans-serif';
    draw.textAlign = 'center';
    draw.fillText(l.text, l.x, l.y - l.rise * easeOut(t));
    draw.shadowBlur = 0;
  }
  draw.globalAlpha = 1;

  if (particles.length || rings.length || trails.length || labels.length || outlines.length || timers.length) {
    frame = requestAnimationFrame(tick);
  }
};

function start() {
  if (frame || !canvas) return;
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

const resize = () => {
  const ratio = window.devicePixelRatio || 1;
  if (canvas) {
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
  }
  if (under) {
    under.width = Math.round(under.clientWidth * ratio);
    under.height = Math.round(under.clientHeight * ratio);
  }
};

// The board's own canvas for trails, sized with the board.
export const mountUnder = (element: HTMLCanvasElement): (() => void) => {
  under = element;
  underContext = element.getContext('2d');
  const observer = new ResizeObserver(resize);
  observer.observe(element);
  resize();
  return () => {
    observer.disconnect();
    under = null;
    underContext = null;
  };
};

// A hidden tab drops whatever was playing.
const onVisibility = () => {
  if (document.hidden) clearAll();
};

export const mountEffects = (element: HTMLCanvasElement): (() => void) => {
  canvas = element;
  context = element.getContext('2d');
  resize();
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibility);
    cancelAnimationFrame(frame);
    frame = 0;
    clearAll();
    canvas = null;
    context = null;
  };
};

// ---- Effects by name ----

export interface EffectOptions {
  cell?: number;
  x?: number;
  y?: number;
  // A CSS colour, already resolved.
  color?: string;
  player?: string;
  to?: string;
  amount?: number;
  double?: boolean;
  hotel?: boolean;
  ms?: number;
  cells?: number[];
}

// Filled by the effect modules (see ./list.ts).
export const effects: Record<string, (options: EffectOptions) => void> = {};

export const playEffect = (name: string, options: EffectOptions = {}): void => {
  if (!canPlay()) return;
  effects[name]?.(options);
};
