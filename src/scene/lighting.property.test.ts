import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { grimeLevel, roomFill, wingGrime } from "./lighting";

describe("grime follows staleness only", () => {
  it("is 0 for a Fresh room, 1 for an Ancient one, and never rises as a room gets fresher", () => {
    expect(grimeLevel(1)).toBe(0);
    expect(grimeLevel(0.1)).toBeCloseTo(1);
    fc.assert(
      fc.property(fc.double({ min: -1, max: 2, noNaN: true }), fc.double({ min: -1, max: 2, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(grimeLevel(hi)).toBeLessThanOrEqual(grimeLevel(lo));
        expect(grimeLevel(a)).toBeGreaterThanOrEqual(0);
        expect(grimeLevel(a)).toBeLessThanOrEqual(1);
        // Grimier rooms are never brighter.
        if (grimeLevel(lo) > grimeLevel(hi)) expect(roomFill(lo)).toBeLessThan(roomFill(hi));
      }),
    );
    expect(grimeLevel(Number.NaN)).toBe(1);
  });

  it("puts the boarded wing at full grime and a lit wing in [0, 0.6] by its share of open tasks", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 500 }), fc.integer({ min: 0, max: 500 }), (open, extra) => {
        expect(wingGrime(true, open, open + extra)).toBe(1);
        const g = wingGrime(false, open, open + extra);
        expect(g).toBeGreaterThanOrEqual(0);
        expect(g).toBeLessThanOrEqual(0.6);
        if (open + extra > 0) expect(wingGrime(false, open + 1, open + extra + 1)).toBeGreaterThanOrEqual(g);
      }),
    );
  });
});
