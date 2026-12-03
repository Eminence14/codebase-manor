import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { furnitureParts } from "./furnitureParts";

describe("furnitureParts", () => {
  it("keeps every part inside the slot footprint and height (with a 0.02 strap overhang)", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("bookshelf" as const, "desk" as const, "chest" as const),
        fc.double({ min: 0.4, max: 3, noNaN: true }),
        fc.double({ min: 0.4, max: 3, noNaN: true }),
        fc.double({ min: 0.3, max: 2, noNaN: true }),
        (kind, w, h, d) => {
          const parts = furnitureParts(kind, w, h, d);
          expect(parts.length).toBe(kind === "bookshelf" ? 8 : kind === "desk" ? 6 : 5);
          for (const p of parts) {
            expect(p.w > 0 && p.h > 0 && p.d > 0).toBe(true);
            expect(Math.abs(p.x) + p.w / 2).toBeLessThanOrEqual(w / 2 + 1e-9);
            expect(Math.abs(p.z) + p.d / 2).toBeLessThanOrEqual(d / 2 + 0.011);
            expect(p.y - p.h / 2).toBeGreaterThanOrEqual(-1e-9);
            expect(p.y + p.h / 2).toBeLessThanOrEqual(h + 0.011);
          }
        },
      ),
    );
  });

  it("returns nothing for a degenerate slot", () => {
    expect(furnitureParts("desk", 0, 1, 1)).toEqual([]);
    expect(furnitureParts("chest", 1, Number.NaN, 1)).toEqual([]);
  });
});
