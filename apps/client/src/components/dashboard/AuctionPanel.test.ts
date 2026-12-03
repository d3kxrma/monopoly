import { describe, expect, it } from 'vitest';
import { QUICK_BID_DELTAS, canPlaceQuickBid } from './AuctionPanel';

describe('canPlaceQuickBid', () => {
  it('exposes +10, +20, +50 quick-bid deltas', () => {
    expect(QUICK_BID_DELTAS).toEqual([10, 20, 50]);
  });

  it('allows bidding when highestBid + delta <= balance and player is not leading', () => {
    const auction = { highestBid: 100, highestBidder: 'p2' };
    expect(canPlaceQuickBid(auction, 'p1', 110, 10)).toBe(true);
    expect(canPlaceQuickBid(auction, 'p1', 150, 20)).toBe(true);
    expect(canPlaceQuickBid(auction, 'p1', 150, 50)).toBe(true);
  });

  it('disallows bidding when highestBid + delta exceeds balance', () => {
    const auction = { highestBid: 100, highestBidder: 'p2' };
    expect(canPlaceQuickBid(auction, 'p1', 109, 10)).toBe(false);
    expect(canPlaceQuickBid(auction, 'p1', 115, 20)).toBe(false);
    expect(canPlaceQuickBid(auction, 'p1', 149, 50)).toBe(false);
  });

  it('disallows bidding when player is already the highest bidder', () => {
    const auction = { highestBid: 100, highestBidder: 'p1' };
    expect(canPlaceQuickBid(auction, 'p1', 1500, 10)).toBe(false);
    expect(canPlaceQuickBid(auction, 'p1', 1500, 20)).toBe(false);
    expect(canPlaceQuickBid(auction, 'p1', 1500, 50)).toBe(false);
  });

  it('allows opening bid when there is no highest bidder yet', () => {
    const auction = { highestBid: 0, highestBidder: null };
    expect(canPlaceQuickBid(auction, 'p1', 50, 10)).toBe(true);
    expect(canPlaceQuickBid(auction, 'p1', 50, 50)).toBe(true);
    expect(canPlaceQuickBid(auction, 'p1', 49, 50)).toBe(false);
  });

  it('returns false for spectator or missing balance', () => {
    const auction = { highestBid: 0, highestBidder: null };
    expect(canPlaceQuickBid(auction, false, 1500, 10)).toBe(false);
    expect(canPlaceQuickBid(auction, 'p1', undefined, 10)).toBe(false);
  });
});
