// Every knob of the visual effects in one place: durations (ms), particle
// counts, sizes and colours. Colours named after a CSS variable ('--accent')
// are read from the theme.

export const FX = {
  // Canvas
  maxParticles: 300,
  maxRings: 40,
  // Neon: how wide (px) the glow around rings, trails and outlines is.
  glow: 10,
  // Used instead of a player/group colour that is too dark to glow.
  darkFallback: '#c8d0dc',

  // 1. Dice roll
  dice: {
    tumbleMs: 700,
    bounceHeight: 18,
    shakeMs: 180,
    shakePx: 3,
    dust: 14,
    dustColor: 'rgb(200 200 210 / 70%)',
    doubleRingMs: 700,
    doubleColor: '--accent',
  },

  // 2. Token move
  trail: { fadeMs: 400, width: 3 },
  ripple: { ms: 250, width: 1.5 },
  land: { pulseMs: 500, ringMs: 600, fallbackColor: '--accent' },

  // 3. Passing Start
  start: {
    ringMs: 800, rings: 2, coins: 14, textMs: 900, textRise: 40, color: '#ffc44d',
  },

  // 4. Buying a property
  buy: {
    ringMs: 700, rings: 3, sparks: 18, frameMs: 400,
  },

  // 5. Rent
  rent: {
    coins: 10, flightMs: 800, spreadMs: 25, arcHeight: 80,
  },
  // Balances in the players panel count up/down and flash.
  money: { countMs: 500, flashMs: 600, gain: '--good', loss: '--bad' },

  // 6. Building
  build: {
    bounceMs: 450, sparksHouse: 5, sparksHotel: 16,
  },

  // 7. Mortgage / unmortgage
  mortgage: { ms: 600, color: '#8a93a6' },

  // 8. Jail
  jail: {
    ringMs: 700, color: '#ff4d6d', shakeMs: 200, shakePx: 3, freeColor: '#4dff9a',
  },

  // 9. Chance / Chest card
  card: { flipMs: 600 },

  // 10. Trade and auction
  trade: { sparks: 12, ms: 700 },
  bid: { pulseMs: 400 },

  // 11. Bankruptcy
  bankrupt: { particles: 60, ms: 900, fadeMs: 800 },

  // 12. Win
  win: {
    ms: 3000, bursts: 7, particlesPerBurst: 30,
  },
};
