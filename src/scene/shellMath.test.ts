import { describe, expect, it } from "vitest";
import { Room_Height } from "../core/layout";
import { SLAB, floorSlabs, roofRise, shellBox } from "./shellMath";

describe("house shell geometry", () => {
  it("keeps the roof rise between 2 and 5 units", () => {
    for (const w of [0, 4, 12, 30, 100, Number.NaN]) {
      const r = roofRise(w);
      expect(r).toBeGreaterThanOrEqual(2);
      expect(r).toBeLessThanOrEqual(5);
    }
  });

  it("puts one thin floor slab under each upper floor and no ceilings", () => {
    const slabs = floorSlabs([
      { y: 0, top: Room_Height },
      { y: 4, top: 4 + Room_Height },
      { y: 8, top: 8 + Room_Height },
    ]);
    expect(slabs).toEqual([
      { y0: 4 - SLAB, y1: 4 },
      { y0: 8 - SLAB, y1: 8 },
    ]);
    expect(floorSlabs([{ y: 0, top: 3 }])).toEqual([]);
  });

  it("grows the frame box around the House_Bounds", () => {
    const b = { x: 0, y: 0, z: 0, width: 30, height: 3, depth: 30 };
    const s = shellBox(b);
    expect(s.x).toBeLessThan(b.x);
    expect(s.z).toBeLessThan(b.z);
    expect(s.y + s.height).toBeGreaterThan(b.y + b.height + 2);
    expect(s.x + s.width).toBeGreaterThan(b.x + b.width);
    expect(s.z + s.depth).toBeGreaterThan(b.z + b.depth);
  });
});
