import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildHauntingModel } from "./hauntings";
import { snapshotArb } from "./hauntings.arbitraries";
import type { ReportEntry, RepoSnapshot } from "./types";

// haunting-rules task 7.9.

const SEVERITY = ["problem", "in-progress", "done", "info"] as const;
const CATEGORY = ["room", "ghost", "alcove", "portrait", "clock", "boarded-wing"] as const;

/** Snapshots whose names collide after encoding or differ only in case, to stress ids and ordering. */
const awkwardNamesArb: fc.Arbitrary<RepoSnapshot> = snapshotArb.chain((s) =>
  fc
    .record({
      specs: fc.array(fc.constantFrom("a", "A", "a:b", "a%3Ab", "a#1", "a b", "\u00e9", "e\u0301", "z"), { maxLength: 6 }),
      hooks: fc.array(fc.constantFrom("h", "H", "h#1", "h:1", "h%231", ""), { maxLength: 6 }),
    })
    .map(({ specs, hooks }) => ({
      ...s,
      kiroFiles: {
        specs: Object.fromEntries(specs.map((n) => [n, { tasksMd: "- [x] one\n- [ ] two\n" }])),
        steering: {},
        hookNames: hooks,
      },
    })),
);

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortKey(a: ReportEntry, b: ReportEntry): number {
  return (
    SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity) ||
    CATEGORY.indexOf(a.category) - CATEGORY.indexOf(b.category) ||
    compareCodeUnits(a.subject, b.subject)
  );
}

describe("report ordering", () => {
  it("sorts by severity, then category, then subject, with unique ids (Property 29)", () => {
    // Feature: haunting-rules, Property 29: The report is sorted by severity, then category, then subject, with unique ids
    // Validates: Requirements 10.1, 10.2, 10.3, 10.10
    fc.assert(
      fc.property(fc.oneof(snapshotArb, awkwardNamesArb), (snap) => {
        const report = buildHauntingModel(snap).report;
        for (let i = 1; i < report.length; i++) {
          expect(sortKey(report[i - 1], report[i]), `${report[i - 1].id} before ${report[i].id}`).toBeLessThanOrEqual(0);
        }
        const ids = report.map((e) => e.id);
        expect(new Set(ids).size).toBe(ids.length);
      }),
      { numRuns: 300 },
    );
  });
});
