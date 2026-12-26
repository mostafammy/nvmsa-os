import { describe, expect, it } from 'vitest';
import { computeDockMagnification } from './dock-magnify';

describe('dock-magnify', () => {
  it('peaks at 1 + maxBoost when distance is 0', () => {
    expect(computeDockMagnification(0, 120, 0.18)).toBeCloseTo(1.18, 6);
  });

  it('decays smoothly across the radius and hits 1 at or beyond the edge', () => {
    const mid = computeDockMagnification(60, 120, 0.18);
    expect(mid).toBeCloseTo(1.09, 6);
    expect(computeDockMagnification(120, 120, 0.18)).toBe(1);
    expect(computeDockMagnification(200, 120, 0.18)).toBe(1);
  });

  it('handles zero or negative bounds safely', () => {
    expect(computeDockMagnification(-10, 120, 0.18)).toBe(1);
    expect(computeDockMagnification(10, 0, 0.18)).toBe(1);
    expect(computeDockMagnification(10, 120, 0)).toBe(1);
  });
});
