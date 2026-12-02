import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildHauntingModel } from "./hauntings";
import { snapshotArb } from "./hauntings.arbitraries";
import type { RepoSnapshot } from "./types";

const clone = <T>(v: T): T => structuredClone(v);

describe("buildHauntingModel", () => {
  it("is independent of entries and todoMarkers order (Req 1.10)", () => {
    // Validates: Requirements 1.10
    fc.assert(
      fc.property(snapshotArb, fc.nat(), (snap, seed) => {
        const rotate = <T,>(a: T[]): T[] => {
          if (a.length === 0) return a;
          const k = seed % a.length;
          return [...a.slice(k), ...a.slice(0, k)].reverse();
        };
        const shuffled: RepoSnapshot = {
          ...snap,
          entries: rotate(snap.entries),
          todoMarkers: rotate(snap.todoMarkers),
        };
        expect(buildHauntingModel(shuffled)).toEqual(buildHauntingModel(snap));
      }),
    );
  });

  it("does not mutate input and survives a JSON round trip (Req 1.5, 1.6)", () => {
    // Validates: Requirements 1.5, 1.6
    fc.assert(
      fc.property(snapshotArb, (snap) => {
        const before = clone(snap);
        const model = buildHauntingModel(snap);
        expect(snap).toEqual(before);
        expect(JSON.parse(JSON.stringify(model))).toEqual(model);
      }),
    );
  });

  it("never throws on empty or malformed input (Req 1.8)", () => {
    const bad: unknown[] = [
      undefined,
      null,
      {},
      { entries: "x", todoMarkers: 3, kiroFiles: 5, repoRef: null },
      {
        repoRef: { owner: "o", repo: "r" },
        defaultBranch: "\uD800",
        fetchTime: "nope",
        entries: [
          null,
          { path: "a/\uD800.ts", type: "blob", size: NaN, lastChanged: null },
          { path: "b.ts", type: "blob", lastChanged: { kind: "date", value: "zzz" } },
        ],
        todoMarkers: [{ path: "a/\uD800.ts", kind: "TODO", line: NaN }, 7],
        kiroFiles: { specs: { "\uDC00": null, s: { tasksMd: 4 } }, steering: { x: 1 }, hookNames: "h" },
      },
    ];
    for (const b of bad) {
      const model = buildHauntingModel(b as RepoSnapshot);
      expect(JSON.parse(JSON.stringify(model))).toEqual(model);
    }
  });

  it("returns an empty-ish model for an empty snapshot", () => {
    const model = buildHauntingModel({
      repoRef: { owner: "o", repo: "r" },
      defaultBranch: "main",
      fetchTime: "2024-01-01T00:00:00Z",
      truncated: false,
      entries: [],
      kiroFiles: null,
      todoMarkers: [],
    });
    expect(model.rooms).toEqual([]);
    expect(model.ghosts).toEqual([]);
    expect(model.specWing).toEqual({ kind: "boarded" });
    expect(model.report).toHaveLength(1);
  });
});
