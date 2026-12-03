import { describe, expect, it } from 'vitest';
import { bankruptTokenSpot, tileSpots, trackLayout } from './boardLayout';

describe('bankruptTokenSpot', () => {
  const layout = trackLayout(1000, 1000);
  const centerX = layout.outer.x + layout.outer.w / 2;
  const centerY = layout.outer.y + layout.outer.h / 2;

  const distToCenter = (x: number, y: number) => Math.hypot(x - centerX, y - centerY);

  it('shifts bankrupt tokens toward the board center on all 4 sides', () => {
    // Bottom (tile 5), Left (tile 15), Top (tile 25), Right (tile 35)
    const sideTiles = [5, 15, 25, 35];
    sideTiles.forEach((tile) => {
      const normal = tileSpots(layout, tile, 1)[0];
      const bankrupt = bankruptTokenSpot(layout, tile, 1, 0)!;
      expect(bankrupt).toBeDefined();
      expect(distToCenter(bankrupt.x, bankrupt.y)).toBeLessThan(distToCenter(normal.x, normal.y));
      expect(bankrupt.size).toBeLessThan(normal.size);
    });

    // Check explicit axis directions
    expect(bankruptTokenSpot(layout, 5, 1, 0)!.y).toBeLessThan(tileSpots(layout, 5, 1)[0].y);
    expect(bankruptTokenSpot(layout, 15, 1, 0)!.x).toBeGreaterThan(tileSpots(layout, 15, 1)[0].x);
    expect(bankruptTokenSpot(layout, 25, 1, 0)!.y).toBeGreaterThan(tileSpots(layout, 25, 1)[0].y);
    expect(bankruptTokenSpot(layout, 35, 1, 0)!.x).toBeLessThan(tileSpots(layout, 35, 1)[0].x);
  });

  it('shifts corner tiles diagonally inward toward the board center', () => {
    [0, 10, 20, 30].forEach((tile) => {
      const normal = tileSpots(layout, tile, 1)[0];
      const bankrupt = bankruptTokenSpot(layout, tile, 1, 0)!;
      expect(distToCenter(bankrupt.x, bankrupt.y)).toBeLessThan(distToCenter(normal.x, normal.y));
    });
  });
});
