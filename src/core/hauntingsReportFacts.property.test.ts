import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildHauntingModel } from "./hauntings";
import { snapshotArb, todoMarkerArb } from "./hauntings.arbitraries";
import type { HauntingModel, RepoSnapshot } from "./types";

// haunting-rules task 7.3.

/** Snapshots with many markers on few paths, so Ghost and Candle caps are hit. */
const crowdedSnapshotArb: fc.Arbitrary<RepoSnapshot> = snapshotArb.chain((s) => {
  const blobs = s.entries.filter((e) => e.type === "blob").map((e) => e.path);
  if (blobs.length === 0) return fc.constant(s);
  return fc
    .array(todoMarkerArb(fc.constantFrom(...blobs)), { minLength: 20, maxLength: 120 })
    .map((todoMarkers) => ({ ...s, todoMarkers }));
});

/** Every Subject_Id the rule of meaning says must be explained by some Report_Entry. */
function notableSubjects(model: HauntingModel): string[] {
  const ids: string[] = [];
  for (const g of model.ghosts) ids.push(g.subjectId);
  for (const r of model.rooms) if (r.dustLevel !== "none" || r.lightLevel < 1) ids.push(r.subjectId);
  if (model.specWing.kind === "boarded") ids.push("boarded-wing");
  else {
    for (const a of model.specWing.alcoves) for (const c of a.candles) ids.push(c.subjectId);
    for (const p of model.specWing.portraits) ids.push(p.subjectId);
    for (const c of model.specWing.clocks) ids.push(c.subjectId);
  }
  return ids;
}

describe("the rule of meaning", () => {
  it("explains every Ghost, Candle, Portrait, Clock, dim or dusty Room and the Boarded_Wing in the report (Property 23)", () => {
    // Feature: haunting-rules, Property 23: The rule of meaning: every notable fact is explained in the report
    // Validates: Requirements 9.11
    fc.assert(
      fc.property(fc.oneof(snapshotArb, crowdedSnapshotArb), (snap) => {
        const model = buildHauntingModel(snap);
        const explained = new Set(model.report.flatMap((e) => e.subjectIds));
        for (const id of notableSubjects(model)) expect(explained.has(id), id).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});
