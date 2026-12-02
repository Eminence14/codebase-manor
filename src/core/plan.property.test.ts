import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildHauntingModel } from "./hauntings";
import { snapshotArb, todoMarkerArb } from "./hauntings.arbitraries";
import { Wall_Margin } from "./layout";
import { CANDLE_CAP, buildManorPlan } from "./plan";
import type { Box, ManorPlan, RepoSnapshot } from "./types";

// manor-generator tasks 2.8, 2.12, 4.5, 4.10 and 4.12, checked on whole ManorPlans.

const EPS = 1e-6;

/** Repos with more folders and markers than the shared arbitrary, so upper Floors, caps and Ghosts appear. */
const busySnapshotArb: fc.Arbitrary<RepoSnapshot> = fc
  .record({
    base: snapshotArb,
    folders: fc.array(fc.constantFrom("a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n"), { minLength: 3, maxLength: 14 }),
    perFolder: fc.integer({ min: 1, max: 30 }),
    stale: fc.boolean(),
  })
  .chain(({ base, folders, perFolder, stale }) => {
    const entries = [...new Set(folders)].flatMap((f, i) =>
      Array.from({ length: 1 + ((i * 7 + perFolder) % perFolder) }, (_, k) => ({
        path: `${f}/file${k}.ts`,
        type: "blob" as const,
        size: (k * 37_731) % 400_000,
        lastChanged: stale ? { kind: "ancient" as const } : { kind: "date" as const, value: "2024-06-01T00:00:00.000Z" },
      })),
    );
    entries.push({ path: "README.md", type: "blob", size: 100, lastChanged: { kind: "ancient" } });
    const paths = entries.map((e) => e.path);
    return fc
      .array(todoMarkerArb(fc.constantFrom(...paths)), { maxLength: 60 })
      .map((todoMarkers): RepoSnapshot => ({ ...base, fetchTime: "2025-01-01T00:00:00.000Z", entries, todoMarkers }));
  });

const anySnapshot = fc.oneof(snapshotArb, busySnapshotArb);

function planOf(snap: RepoSnapshot): ManorPlan {
  return buildManorPlan(snap, buildHauntingModel(snap));
}

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width - EPS && b.x < a.x + a.width - EPS &&
    a.y < b.y + b.height - EPS && b.y < a.y + a.height - EPS &&
    a.z < b.z + b.depth - EPS && b.z < a.z + a.depth - EPS
  );
}

/** Point inside a Box, horizontally within the Wall_Margin when `margin` is set. */
function pointIn(p: { x: number; y: number; z: number }, b: Box, margin = 0): boolean {
  return (
    p.x >= b.x + margin - EPS && p.x <= b.x + b.width - margin + EPS &&
    p.z >= b.z + margin - EPS && p.z <= b.z + b.depth - margin + EPS &&
    p.y >= b.y - EPS && p.y <= b.y + b.height + EPS
  );
}

describe("buildManorPlan properties", () => {
  it("is deterministic: same input, deeply equal plan (Property 1)", () => {
    // Feature: manor-generator, Property 1: Determinism
    // Validates: Requirements 1.4, 1.9
    fc.assert(
      fc.property(anySnapshot, (snap) => {
        const model = buildHauntingModel(snap);
        const a = buildManorPlan(snap, model);
        const b = buildManorPlan(snap, model);
        expect(b).toEqual(a);
        expect(JSON.stringify(b)).toBe(JSON.stringify(a));
        // A model rebuilt from the same snapshot gives the same plan too.
        expect(JSON.stringify(buildManorPlan(snap, buildHauntingModel(snap)))).toBe(JSON.stringify(a));
      }),
      { numRuns: 100 },
    );
  });

  it("never overlaps two structural Boxes (Property 6)", () => {
    // Feature: manor-generator, Property 6: No two Boxes overlap
    // Validates: Requirements 2.7
    fc.assert(
      fc.property(anySnapshot, (snap) => {
        const plan = planOf(snap);
        const boxes: Array<Box & { id: string }> = [...plan.roomBoxes, plan.hallBox, plan.wingBox, ...plan.corridorBoxes];
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++)
            expect(overlaps(boxes[i], boxes[j]), `${boxes[i].id} vs ${boxes[j].id}`).toBe(false);
      }),
      { numRuns: 150 },
    );
  });

  it("lets every Room reach the Grand Hall (Property 10)", () => {
    // Feature: manor-generator, Property 10: Every Room reaches the Grand Hall
    // Validates: Requirements 4.6, 4.7
    fc.assert(
      fc.property(anySnapshot, (snap) => {
        const plan = planOf(snap);
        const known = new Set([plan.hallBox.id, ...plan.corridorBoxes.map((c) => c.id)]);
        const adj = new Map<string, Set<string>>();
        const link = (a: string, b: string) => {
          (adj.get(a) ?? adj.set(a, new Set()).get(a)!).add(b);
          (adj.get(b) ?? adj.set(b, new Set()).get(b)!).add(a);
        };
        for (const d of plan.doors) {
          expect(known.has(d.opensInto), `door ${d.id} opens into ${d.opensInto}`).toBe(true);
          link(d.roomId, d.opensInto);
        }
        for (const c of plan.corridorBoxes) for (const k of c.connects) link(c.id, k);
        link(plan.staircase.id, plan.hallBox.id);
        for (const l of plan.staircase.landingIds) link(plan.staircase.id, l);
        const seen = new Set([plan.hallBox.id]);
        const queue = [plan.hallBox.id];
        while (queue.length) for (const m of adj.get(queue.shift()!) ?? []) if (!seen.has(m)) (seen.add(m), queue.push(m));
        for (const r of plan.roomBoxes) expect(seen.has(r.id), `${r.id} cut off`).toBe(true);
      }),
      { numRuns: 150 },
    );
  });

  it("keeps File_Objects inside their own Room, capped and apart (Property 13)", () => {
    // Feature: manor-generator, Property 13: File_Object cap, no-overlap and containment
    // Validates: Requirements 6.8, 6.9, 6.10
    fc.assert(
      fc.property(anySnapshot, (snap) => {
        const plan = planOf(snap);
        const model = plan.hauntingModel;
        const roomPlacements = plan.placements.filter((p) => (p.kind === "room" || p.kind === "hall") && p.box);
        for (const room of model.rooms) {
          const placement = roomPlacements.find((p) => p.subjectId === room.subjectId);
          if (!placement?.box) continue;
          const box = placement.box;
          const files = plan.placements.filter(
            (p) => p.kind === "file" && p.id.startsWith(`file:${room.subjectId}:`),
          );
          expect(files.length).toBeLessThanOrEqual(25);
          expect(files.length).toBe(room.fileCount - room.hiddenFileCount);
          for (const f of files) {
            const s = f.slot!;
            expect(s.x).toBeGreaterThanOrEqual(box.x + Wall_Margin - EPS);
            expect(s.z).toBeGreaterThanOrEqual(box.z + Wall_Margin - EPS);
            expect(s.x + s.width).toBeLessThanOrEqual(box.x + box.width - Wall_Margin + EPS);
            expect(s.z + s.depth).toBeLessThanOrEqual(box.z + box.depth - Wall_Margin + EPS);
          }
          for (let i = 0; i < files.length; i++)
            for (let j = i + 1; j < files.length; j++) {
              const a = files[i].slot!;
              const b = files[j].slot!;
              const hit = a.x < b.x + b.width - EPS && b.x < a.x + a.width - EPS && a.z < b.z + b.depth - EPS && b.z < a.z + a.depth - EPS;
              expect(hit).toBe(false);
            }
        }
      }),
      { numRuns: 150 },
    );
  });

  it("keeps Ghosts, Candles, Portraits and Clocks inside their own container (Property 15)", () => {
    // Feature: manor-generator, Property 15: Ghosts, Candles, Portraits and Clocks lie inside their own container
    // Validates: Requirements 7.6, 7.7, 7.8
    fc.assert(
      fc.property(anySnapshot, (snap) => {
        const plan = planOf(snap);
        const model = plan.hauntingModel;
        const roomBox = new Map<string, Box>();
        for (const p of plan.placements) if ((p.kind === "room" || p.kind === "hall") && p.box && p.subjectId) roomBox.set(p.subjectId, p.box);
        const roomByFolder = new Map(model.rooms.map((r) => [r.folder, r.subjectId]));
        for (const p of plan.placements) {
          if (p.kind === "ghost") {
            const g = model.ghosts.find((x) => x.subjectId === p.subjectId)!;
            const box = roomBox.get(roomByFolder.get(g.roomFolder)!)!;
            expect(pointIn(p.position!, box, Wall_Margin), `ghost ${p.id}`).toBe(true);
            expect(p.position!.y - box.y).toBeGreaterThanOrEqual(1 - EPS);
            expect(p.position!.y - box.y).toBeLessThanOrEqual(2.2 + EPS);
          }
          if (p.kind === "portrait" || p.kind === "clock") {
            expect(pointIn(p.position!, plan.wingBox), `${p.kind} ${p.id}`).toBe(true);
          }
        }
        if (model.specWing.kind === "lit") {
          model.specWing.alcoves.forEach((a, i) => {
            const box = plan.alcoveBoxes[i];
            const candles = plan.placements.filter((p) => p.kind === "candle" && a.candles.some((c) => c.subjectId === p.subjectId));
            expect(candles.length).toBeLessThanOrEqual(CANDLE_CAP);
            for (const c of candles) expect(pointIn(c.position!, box), `candle ${c.id}`).toBe(true);
          });
        }
      }),
      { numRuns: 150 },
    );
  });
});
