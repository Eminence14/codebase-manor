import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  EXTERIOR_DIRECTION,
  SWOOP_SECONDS,
  RETURN_SECONDS,
  WALK_SPEED,
  buildWalkWorld,
  cornersInView,
  easeInOutCubic,
  exteriorPose,
  moveSeconds,
  moveVector,
  shouldDefaultToOrbitOnly,
  stepWalk,
  type WalkWorld,
} from "./cameraMath";

const bounds = { x: -3, y: 0, z: 2, width: 40, height: 11, depth: 25 };

describe("exterior framing", () => {
  it("keeps all eight corners in view for aspect ratios 0.5 to 2.5", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 2.5, noNaN: true }), (aspect) => {
        const p = exteriorPose(bounds, aspect, 45);
        expect(EXTERIOR_DIRECTION.y).toBeGreaterThan(0);
        expect(cornersInView(bounds, p.position, p.target, 45, aspect)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});

describe("timing", () => {
  it("swoops in 1 to 2 seconds, returns in at most 2, and cuts under Reduced_Motion", () => {
    expect(SWOOP_SECONDS).toBeGreaterThanOrEqual(1);
    expect(SWOOP_SECONDS).toBeLessThanOrEqual(2);
    expect(RETURN_SECONDS).toBeLessThanOrEqual(2);
    expect(moveSeconds("swoop", true)).toBe(0);
    expect(moveSeconds("return", true)).toBe(0);
  });
  it("eases from 0 to 1", () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5);
  });
});

describe("orbit-only default", () => {
  it("is on for coarse pointers or no pointer lock", () => {
    expect(shouldDefaultToOrbitOnly(true, true)).toBe(true);
    expect(shouldDefaultToOrbitOnly(false, false)).toBe(true);
    expect(shouldDefaultToOrbitOnly(false, true)).toBe(false);
  });
});

describe("moveVector", () => {
  it("moves at 3 units per second, also on diagonals", () => {
    const f = { x: 0, z: -1 };
    const a = moveVector({ forward: true, back: false, left: false, right: false }, f, 1);
    expect(a.dz).toBeCloseTo(-WALK_SPEED);
    const d = moveVector({ forward: true, back: false, left: false, right: true }, f, 1);
    expect(Math.hypot(d.dx, d.dz)).toBeCloseTo(WALK_SPEED);
    expect(d.dx).toBeGreaterThan(0);
  });
});

describe("stepWalk", () => {
  const box = (x: number, y: number, z: number, w: number, h: number, d: number) => ({ x, y, z, width: w, height: h, depth: d });
  const world: WalkWorld = {
    houseBounds: box(0, 0, 0, 10, 3, 10),
    regions: [{ floor: 0, box: box(0, 0, 0, 10, 3, 10) }],
    walls: [
      // wall across z = 5 with a gap from x = 4 to 6
      { floor: 0, x1: 0, z1: 5, x2: 4, z2: 5 },
      { floor: 0, x1: 6, z1: 5, x2: 10, z2: 5 },
    ],
    obstacles: [{ floor: 0, cx: 8, cz: 2, hw: 0.8, hd: 0.5, rotationY: 0 }],
    stairs: { box: box(0, 0, 8, 1, 3, 2), topY: 4 },
  };

  it("blocks walls, passes Doors, stops at File_Objects and the House_Bounds", () => {
    expect(stepWalk(world, { x: 2, z: 4, y: 0 }, 0, 1)).toEqual({ x: 2, z: 4, y: 0 });
    expect(stepWalk(world, { x: 5, z: 4, y: 0 }, 0, 1).z).toBe(5);
    expect(stepWalk(world, { x: 8, z: 3, y: 0 }, 0, -1.5)).toEqual({ x: 8, z: 3, y: 0 });
    expect(stepWalk(world, { x: 5, z: 1, y: 0 }, 0, -2)).toEqual({ x: 5, z: 1, y: 0 });
  });

  it("raises the height when walking up the Staircase", () => {
    const s = stepWalk(world, { x: 0.5, z: 8, y: 0 }, 0, 1);
    expect(s.y).toBeCloseTo(2);
  });
});

describe("buildWalkWorld", () => {
  it("builds from a minimal plan without throwing", () => {
    const b = { x: 0, y: 0, z: 0, width: 4, height: 3, depth: 4 };
    const plan = {
      houseBounds: b,
      roomBoxes: [],
      hallBox: { ...b, id: "hall" },
      wingBox: { ...b, id: "wing", x: 4 },
      corridorBoxes: [],
      staircase: { id: "s", footprint: b, start: { x: 0, y: 0, z: 0 }, end: { x: 0, y: 0, z: 1 }, landingIds: [] },
      alcoveBoxes: [],
      doors: [],
      placements: [],
    };
    const w = buildWalkWorld(plan as never);
    expect(w.regions.length).toBe(2);
  });
});
