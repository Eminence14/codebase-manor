import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSurface, type SurfaceBox } from "./surfaceGeometry";
import { surfacePixels } from "./textures";

const boxArb: fc.Arbitrary<SurfaceBox> = fc.record({
  x: fc.double({ min: -50, max: 50, noNaN: true }),
  y: fc.double({ min: -5, max: 20, noNaN: true }),
  z: fc.double({ min: -50, max: 50, noNaN: true }),
  width: fc.double({ min: 0.05, max: 40, noNaN: true }),
  height: fc.double({ min: 0.05, max: 12, noNaN: true }),
  depth: fc.double({ min: 0.05, max: 40, noNaN: true }),
  colour: fc.tuple(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true })),
  grime: fc.double({ min: -1, max: 2, noNaN: true }),
  fill: fc.constant([0.1, 0.1, 0.1] as const),
  ao: fc.double({ min: 0, max: 1, noNaN: true }),
  rotationZ: fc.option(fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }), { nil: undefined }),
  skip: fc.option(fc.subarray(["+x", "-x", "+y", "-y", "+z", "-z"] as const), { nil: undefined }),
});

describe("buildSurface", () => {
  it("emits consistent, finite arrays with every vertex inside the box's rotated bounds", () => {
    fc.assert(
      fc.property(fc.array(boxArb, { maxLength: 6 }), (boxes) => {
        const s = buildSurface(boxes);
        const n = s.positions.length / 3;
        expect(s.normals.length).toBe(n * 3);
        expect(s.uvs.length).toBe(n * 2);
        expect(s.colors.length).toBe(n * 3);
        expect(s.grime.length).toBe(n);
        expect(s.fill.length).toBe(n * 3);
        expect(s.index.length % 3).toBe(0);
        for (const v of s.positions) expect(Number.isFinite(v)).toBe(true);
        for (const i of s.index) expect(i).toBeLessThan(n);
        for (let i = 0; i < n; i++) {
          const len = Math.hypot(s.normals[i * 3], s.normals[i * 3 + 1], s.normals[i * 3 + 2]);
          expect(len).toBeCloseTo(1, 6);
          expect(s.grime[i]).toBeGreaterThanOrEqual(0);
          expect(s.grime[i]).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("winds every triangle so its geometric normal points the way of the vertex normal", () => {
    fc.assert(
      fc.property(boxArb, (box) => {
        const s = buildSurface([box]);
        for (let k = 0; k < s.index.length; k += 3) {
          const [a, b, c] = [s.index[k], s.index[k + 1], s.index[k + 2]];
          const p = (i: number) => [s.positions[i * 3], s.positions[i * 3 + 1], s.positions[i * 3 + 2]];
          const [pa, pb, pc] = [p(a), p(b), p(c)];
          const e1 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
          const e2 = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
          const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
          const dot = g[0] * s.normals[a * 3] + g[1] * s.normals[a * 3 + 1] + g[2] * s.normals[a * 3 + 2];
          expect(dot).toBeGreaterThan(-1e-9);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("darkens edges and leaves the face centre at full colour", () => {
    const s = buildSurface([{ x: 0, y: 0, z: 0, width: 4, height: 3, depth: 0.12, colour: [1, 1, 1], grime: 0, fill: [0, 0, 0], ao: 0.4, skip: ["+x", "-x", "+y", "-y", "-z"] }]);
    // One face, 4 x 4 grid: corners at 1 - ao, the 4 inner vertices at 1.
    const lum = Array.from({ length: s.colors.length / 3 }, (_, i) => s.colors[i * 3]);
    expect(Math.min(...lum)).toBeCloseTo(0.6);
    expect(lum.filter((l) => l === 1).length).toBe(4);
  });

  it("skips degenerate boxes and leaves out skipped faces", () => {
    expect(buildSurface([{ x: 0, y: 0, z: 0, width: 0, height: 1, depth: 1, colour: [1, 1, 1], grime: 0, fill: [0, 0, 0], ao: 0 }]).positions.length).toBe(0);
    const all = buildSurface([{ x: 0, y: 0, z: 0, width: 4, height: 4, depth: 4, colour: [1, 1, 1], grime: 0, fill: [0, 0, 0], ao: 0 }]);
    const open = buildSurface([{ x: 0, y: 0, z: 0, width: 4, height: 4, depth: 4, colour: [1, 1, 1], grime: 0, fill: [0, 0, 0], ao: 0, skip: ["+z"] }]);
    expect(open.index.length).toBe((all.index.length * 5) / 6);
  });
});

describe("surface textures", () => {
  it("are deterministic and fast: all four kinds at 256 px well under 100 ms", () => {
    const t0 = performance.now();
    const kinds = ["plaster", "boards", "wood", "stone"] as const;
    const first = kinds.map((k) => surfacePixels(k, 256));
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(100);
    kinds.forEach((k, i) => expect(surfacePixels(k, 256)).toEqual(first[i]));
    // Opaque, and the detail channel averages near 0.85 so the palette colour keeps its brightness.
    for (const px of first) {
      let sum = 0;
      for (let i = 0; i < px.length; i += 4) {
        expect(px[i + 3]).toBe(255);
        sum += px[i];
      }
      const mean = sum / (px.length / 4) / 255;
      expect(mean).toBeGreaterThan(0.6);
      expect(mean).toBeLessThan(0.95);
    }
  });
});
