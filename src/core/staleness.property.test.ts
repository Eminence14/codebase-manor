import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { computeLastChanged } from "./staleness";
import type { FileEntry, FolderCommitResult, LastChanged } from "./types";

// repo-ingestion tasks 3.6 and 3.9.
const FETCH = "2030-01-01T00:00:00.000Z";
const FETCH_MS = Date.parse(FETCH);

const folderArb = fc.constantFrom("src", "lib", "docs", "test", ".github", "a", "Z");
const fileArb = fc.constantFrom("index.ts", "README.md", "x.json", "a");
const pastDateArb = fc
  .date({ min: new Date("1990-01-01T00:00:00Z"), max: new Date(FETCH_MS), noInvalidDate: true })
  .map((d) => d.toISOString());

/** Entries under top-level folders (nested to any depth), folder trees, and root blobs. */
const entriesArb: fc.Arbitrary<FileEntry[]> = fc
  .array(
    fc.oneof(
      fc
        .tuple(folderArb, fc.array(folderArb, { maxLength: 2 }), fileArb)
        .map(([top, mid, f]): FileEntry => ({ path: [top, ...mid, f].join("/"), type: "blob", size: 1, lastChanged: { kind: "ancient" } })),
      fc
        .tuple(folderArb, fc.array(folderArb, { maxLength: 2 }))
        .map(([top, mid]): FileEntry => ({ path: [top, ...mid].join("/"), type: "tree", lastChanged: { kind: "ancient" } })),
      fileArb.map((f): FileEntry => ({ path: f, type: "blob", size: 1, lastChanged: { kind: "ancient" } })),
    ),
    { maxLength: 30 },
  )
  .map((es) => {
    const seen = new Set<string>();
    return es.filter((e) => (seen.has(e.path) ? false : (seen.add(e.path), true)));
  });

/** A commit result per selected folder (or the Root_Bucket ""): dated, undated or unparsable. */
const resultsArb: fc.Arbitrary<FolderCommitResult[]> = fc.array(
  fc.record({
    folder: fc.oneof(folderArb, fc.constant("")),
    commitDate: fc.oneof(
      { weight: 4, arbitrary: pastDateArb },
      { weight: 1, arbitrary: fc.constant(undefined) },
      { weight: 1, arbitrary: fc.constantFrom("not-a-date", "", "2024-13-45") },
    ),
  }).map((r) => (r.commitDate === undefined ? { folder: r.folder } : r)),
  { maxLength: 10 },
);

/** Independent oracle: the newest parsable date among a folder's results, or ancient. */
function expectedFor(folder: string, results: readonly FolderCommitResult[]): LastChanged {
  let best: number | undefined;
  for (const r of results) {
    if (r.folder !== folder || r.commitDate === undefined) continue;
    const ms = Date.parse(r.commitDate);
    if (Number.isNaN(ms)) continue;
    const clamped = Math.min(ms, FETCH_MS);
    if (best === undefined || clamped > best) best = clamped;
  }
  return best === undefined ? { kind: "ancient" } : { kind: "date", value: new Date(best).toISOString() };
}

/** The Top_Level_Folder an entry sits in; "" (Root_Bucket) for a root blob. A top-level tree is its own folder. */
function folderOf(e: FileEntry): string {
  const slash = e.path.indexOf("/");
  if (slash >= 0) return e.path.slice(0, slash);
  return e.type === "tree" ? e.path : "";
}

describe("computeLastChanged", () => {
  it("dates only selected, committed folders; everything else is ancient (Property 8)", () => {
    // Feature: repo-ingestion, Property 8: Staleness computation assigns dates only to selected, committed folders
    // Validates: Requirements 3.4, 3.5, 3.6, 3.7
    fc.assert(
      fc.property(entriesArb, resultsArb, (entries, results) => {
        const out = computeLastChanged(entries, results, FETCH);
        expect(out.length).toBe(entries.length);
        const selected = new Set(results.map((r) => r.folder));
        out.forEach((e, i) => {
          expect(e.path).toBe(entries[i].path);
          const folder = folderOf(e);
          const exp = expectedFor(folder, results);
          if (!selected.has(folder) || exp.kind === "ancient") {
            expect(e.lastChanged).toEqual({ kind: "ancient" });
          } else {
            expect(e.lastChanged.kind).toBe("date");
            expect(Date.parse((e.lastChanged as { value: string }).value)).toBe(Date.parse((exp as { value: string }).value));
          }
          if (e.lastChanged.kind === "date") expect(Date.parse(e.lastChanged.value)).toBeLessThanOrEqual(FETCH_MS);
        });
      }),
      { numRuns: 300 },
    );
  });

  it("gives every entry exactly its top-level folder's (or the Root_Bucket's) value (Property 11)", () => {
    // Feature: repo-ingestion, Property 11: Folder-level Last_Changed inheritance
    // Validates: Requirements 3.12, 3.13
    fc.assert(
      fc.property(entriesArb, resultsArb, (entries, results) => {
        const out = computeLastChanged(entries, results, FETCH);
        // The value for each folder, computed once from a single probe entry.
        const byFolder = new Map<string, LastChanged>();
        for (const e of out) {
          const f = folderOf(e);
          const prev = byFolder.get(f);
          if (prev) expect(e.lastChanged).toEqual(prev);
          else byFolder.set(f, e.lastChanged);
        }
        for (const [folder, lc] of byFolder) {
          const probe: FileEntry =
            folder === ""
              ? { path: "probe-root-file", type: "blob", lastChanged: { kind: "ancient" } }
              : { path: `${folder}/probe`, type: "blob", lastChanged: { kind: "ancient" } };
          expect(computeLastChanged([probe], results, FETCH)[0].lastChanged).toEqual(lc);
        }
      }),
      { numRuns: 300 },
    );
  });
});
