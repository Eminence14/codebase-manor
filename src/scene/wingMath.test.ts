import { describe, expect, it } from "vitest";
import { ghostOffset, GHOST_MAX_OPACITY } from "./Ghost";
import { flameFlicker, wallFacingRotation, wallSideFor } from "./wingMath";

describe("ghostOffset", () => {
  it("is zero under Reduced_Motion", () => {
    expect(ghostOffset(1.2, 37, true)).toEqual({ x: 0, y: 0, z: 0 });
  });
  it("moves without Reduced_Motion and stays bounded", () => {
    const o = ghostOffset(1.2, 3, false);
    expect(Math.abs(o.x)).toBeLessThanOrEqual(0.15);
    expect(Math.abs(o.y)).toBeLessThanOrEqual(0.08);
    expect(o.x !== 0 || o.y !== 0 || o.z !== 0).toBe(true);
  });
  it("caps opacity at 0.6", () => {
    expect(GHOST_MAX_OPACITY).toBeLessThanOrEqual(0.6);
  });
});

describe("wing helpers", () => {
  it("keeps flicker bounded", () => {
    for (let t = 0; t < 20; t += 0.37) {
      const f = flameFlicker(3, t);
      expect(f.scaleY).toBeGreaterThan(0.8);
      expect(f.scaleY).toBeLessThan(1.2);
    }
  });
  it("tells back-wall and side-wall wall items apart", () => {
    const wing = { x: 10, width: 6 };
    expect(wallSideFor({ x: 15.9, z: 4 }, wing)).toBe("right");
    expect(wallSideFor({ x: 13, z: 4 }, wing)).toBe("back");
    expect(wallFacingRotation("back")).toBeCloseTo(Math.PI);
  });
});
