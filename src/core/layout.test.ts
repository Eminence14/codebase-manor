import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildHauntingModel } from "./hauntings";
import { snapshotArb } from "./hauntings.arbitraries";
import {
  Door_Clearance,
  Door_Width,
  Floor_Height,
  Max_Room_Side,
  Min_Room_Side,
  Room_Height,
  Rooms_Per_Floor,
  Wall_Margin,
  boundingBox,
  layoutManor,
  type LayoutInput,
  type LayoutResult,
} from "./layout";
import { buildManorPlan } from "./plan";
import type { Box } from "./types";

const EPS = 1e-6;

const inputArb: fc.Arbitrary<LayoutInput> = fc
  .record({
    slotCounts: fc.array(fc.integer({ min: 0, max: 25 }), { maxLength: 12 }),
    hasGrandHall: fc.boolean(),
    hallSlots: fc.integer({ min: 0, max: 25 }),
    wing: fc.oneof(
      fc.constant({ kind: "boarded" as const }),
      fc.record({ kind: fc.constant("lit" as const), alcoveCount: fc.integer({ min: 0, max: 20 }) }),
    ),
  })
  .map(({ slotCounts, hasGrandHall, hallSlots, wing }) => ({
    rooms: [
      ...(hasGrandHall ? [{ id: "", objectSlotCount: hallSlots }] : []),
      ...slotCounts.map((n, i) => ({ id: `room-${i}`, objectSlotCount: n })),
    ],
    hasGrandHall,
    specWing: wing.kind === "lit" ? { ...wing, portraitCount: 0, clockCount: 0 } : wing,
  }));

function structural(l: LayoutResult): Array<Box & { id: string }> {
  return [...l.roomBoxes, l.hallBox, l.wingBox, ...l.corridorBoxes];
}

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width - EPS && b.x < a.x + a.width - EPS &&
    a.y < b.y + b.height - EPS && b.y < a.y + a.height - EPS &&
    a.z < b.z + b.depth - EPS && b.z < a.z + a.depth - EPS
  );
}

function inside(inner: Box, outer: Box): boolean {
  return (
    inner.x >= outer.x - EPS && inner.x + inner.width <= outer.x + outer.width + EPS &&
    inner.y >= outer.y - EPS && inner.y + inner.height <= outer.y + outer.height + EPS &&
    inner.z >= outer.z - EPS && inner.z + inner.depth <= outer.z + outer.depth + EPS
  );
}

const run = (check: (l: LayoutResult, input: LayoutInput) => void) =>
  fc.assert(
    fc.property(inputArb, (input) => check(layoutManor(input), input)),
    { numRuns: 150 },
  );

describe("layoutManor properties", () => {
  it("no two structural Boxes overlap (Property 6)", () => {
    run((l) => {
      const boxes = structural(l);
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++)
          expect(overlaps(boxes[i], boxes[j]), `${boxes[i].id} vs ${boxes[j].id}`).toBe(false);
    });
  });

  it("every Box lies inside a minimal House_Bounds (Property 7)", () => {
    run((l) => {
      for (const b of structural(l)) expect(inside(b, l.houseBounds)).toBe(true);
      expect(l.houseBounds).toEqual(boundingBox(structural(l)));
    });
  });

  it("fills floors in order, at most 3 floors, sizes rooms in range (Property 8)", () => {
    run((l, input) => {
      const n = input.rooms.filter((r) => r.id !== "").length;
      const perFloor = new Map<number, number>();
      for (const r of l.roomBoxes) perFloor.set(r.floor, (perFloor.get(r.floor) ?? 0) + 1);
      const top = Math.max(0, ...perFloor.keys());
      expect(top).toBeLessThanOrEqual(2);
      for (let f = 0; f <= top; f++) {
        const count = perFloor.get(f) ?? 0;
        expect(count).toBeLessThanOrEqual(Rooms_Per_Floor);
        if (f < top) expect(count).toBe(Rooms_Per_Floor);
      }
      expect(l.roomBoxes.length).toBe(n);
      for (const r of l.roomBoxes) {
        expect(r.y).toBe(r.floor * Floor_Height);
        expect(r.height).toBe(Room_Height);
        expect(r.width).toBeGreaterThanOrEqual(Min_Room_Side);
        expect(r.width).toBeLessThanOrEqual(Max_Room_Side);
      }
    });
  });

  it("keeps every Room_Box Front_Face (max z) unhidden (Property 8, Requirement 2.11)", () => {
    run((l) => {
      for (const r of l.roomBoxes) {
        for (const o of structural(l)) {
          if (o === r) continue;
          const xOverlap = o.x < r.x + r.width - EPS && r.x < o.x + o.width - EPS;
          const yOverlap = o.y < r.y + r.height - EPS && r.y < o.y + o.height - EPS;
          if (xOverlap && yOverlap) expect(o.z, `${o.id} in front of ${r.id}`).toBeLessThan(r.z + r.depth - EPS);
        }
      }
    });
  });

  it("centres the Hall_Box in the middle third, on Floor 0 (Requirements 3.1, 3.2)", () => {
    run((l) => {
      const b = l.houseBounds;
      const h = l.hallBox;
      expect(h.y).toBe(0);
      const cx = h.x + h.width / 2;
      const cz = h.z + h.depth / 2;
      expect(cx).toBeGreaterThanOrEqual(b.x + b.width / 3 - EPS);
      expect(cx).toBeLessThanOrEqual(b.x + (2 * b.width) / 3 + EPS);
      expect(cz).toBeGreaterThanOrEqual(b.z + b.depth / 3 - EPS);
      expect(cz).toBeLessThanOrEqual(b.z + (2 * b.depth) / 3 + EPS);
    });
  });

  it("links the Staircase and Landings and keeps the footprint in the Hall (Property 9)", () => {
    run((l) => {
      const fp = l.staircase.footprint;
      const h = l.hallBox;
      expect(fp.x).toBeGreaterThanOrEqual(h.x + Wall_Margin - EPS);
      expect(fp.z).toBeGreaterThanOrEqual(h.z + Wall_Margin - EPS);
      expect(fp.x + fp.width).toBeLessThanOrEqual(h.x + h.width - Wall_Margin + EPS);
      expect(fp.z + fp.depth).toBeLessThanOrEqual(h.z + h.depth - Wall_Margin + EPS);
      const floors = new Set(l.roomBoxes.map((r) => r.floor));
      const landings = l.corridorBoxes.filter((c) => c.isLanding);
      expect(landings.length).toBe(Math.max(0, Math.max(0, ...floors)));
      for (const land of landings) {
        expect(land.x).toBeCloseTo(fp.x);
        expect(land.z).toBeCloseTo(fp.z);
        expect(land.connects).toContain(l.staircase.id);
        expect(l.staircase.landingIds).toContain(land.id);
      }
    });
  });

  it("gives every room one Door that reaches the Hall (Property 10)", () => {
    run((l) => {
      const ids = new Set<string>([l.hallBox.id, ...l.corridorBoxes.map((c) => c.id)]);
      const adj = new Map<string, Set<string>>();
      const link = (a: string, b: string) => {
        if (!adj.has(a)) adj.set(a, new Set());
        if (!adj.has(b)) adj.set(b, new Set());
        adj.get(a)!.add(b);
        adj.get(b)!.add(a);
      };
      for (const c of l.corridorBoxes) for (const k of c.connects) link(c.id, k);
      for (const d of l.doors) {
        expect(ids.has(d.opensInto), d.opensInto).toBe(true);
        link(d.roomId, d.opensInto);
      }
      for (const landing of l.staircase.landingIds) link(l.staircase.id, landing);
      link(l.staircase.id, l.hallBox.id);
      const seen = new Set<string>([l.hallBox.id]);
      const queue = [l.hallBox.id];
      while (queue.length) {
        const n = queue.shift()!;
        for (const m of adj.get(n) ?? []) if (!seen.has(m)) (seen.add(m), queue.push(m));
      }
      for (const r of l.roomBoxes) {
        expect(l.doors.filter((d) => d.roomId === r.id).length).toBe(1);
        expect(seen.has(r.id), r.id).toBe(true);
      }
      for (const c of l.corridorBoxes) expect(seen.has(c.id), c.id).toBe(true);
      expect(seen.has(l.wingBox.id)).toBe(true);
    });
  });

  it("fits Doors in their walls and keeps the doorway clear (Property 11)", () => {
    run((l) => {
      for (const r of l.roomBoxes) {
        const d = l.doors.find((x) => x.roomId === r.id)!;
        expect(d.width).toBe(Door_Width);
        expect(d.position.z).toBeCloseTo(r.z); // back wall
        expect(d.position.x - d.width / 2).toBeGreaterThanOrEqual(r.x + Wall_Margin - EPS);
        expect(d.position.x + d.width / 2).toBeLessThanOrEqual(r.x + r.width - Wall_Margin + EPS);
        const target = l.corridorBoxes.find((c) => c.id === d.opensInto)!;
        expect(target.z + target.depth).toBeCloseTo(r.z);
        const clear = { x: d.position.x - Door_Clearance / 2, z: r.z, width: Door_Clearance, depth: Door_Clearance };
        for (const s of r.objectSlots) {
          const hit = s.x < clear.x + clear.width - EPS && clear.x < s.x + s.width - EPS && s.z < clear.z + clear.depth - EPS && clear.z < s.z + s.depth - EPS;
          expect(hit).toBe(false);
        }
      }
    });
  });

  it("puts Alcoves inside the Wing and marks a boarded Door (Property 12)", () => {
    run((l, input) => {
      for (const a of l.alcoveBoxes) expect(inside(a, l.wingBox)).toBe(true);
      const door = l.doors.find((d) => d.roomId === l.wingBox.id)!;
      expect(door.boarded).toBe(input.specWing.kind === "boarded");
      expect(l.wingBox.y).toBe(0);
    });
  });
});

describe("buildManorPlan wing contents", () => {
  it("keeps Portraits and Clocks inside the Wing_Box (Property 15)", () => {
    fc.assert(
      fc.property(snapshotArb, (snap) => {
        const plan = buildManorPlan(snap, buildHauntingModel(snap));
        const w = plan.wingBox;
        for (const p of plan.placements) {
          if ((p.kind !== "portrait" && p.kind !== "clock") || !p.position) continue;
          expect(p.position.x).toBeGreaterThanOrEqual(w.x - EPS);
          expect(p.position.x).toBeLessThanOrEqual(w.x + w.width + EPS);
          expect(p.position.z).toBeGreaterThanOrEqual(w.z - EPS);
          expect(p.position.z).toBeLessThanOrEqual(w.z + w.depth + EPS);
        }
      }),
      { numRuns: 60 },
    );
  });
});
