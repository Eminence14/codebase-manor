import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isoDateArb, kiroFilesArb } from "./hauntings.arbitraries";
import { parseSnapshot, serializeSnapshot } from "./snapshot";
import type { FileEntry, IngestionError, RepoSnapshot, TodoMarker } from "./types";

// repo-ingestion task 6.2.
const textArb = fc.oneof(fc.string({ maxLength: 30 }), fc.fullUnicodeString({ maxLength: 10 }));
const nonEmptyArb = fc.string({ minLength: 1, maxLength: 20 });

const validEntryArb: fc.Arbitrary<FileEntry> = fc.oneof(
  fc.record({
    path: textArb,
    type: fc.constant("blob" as const),
    size: fc.option(fc.oneof(fc.nat({ max: 10_000_000 }), fc.double({ min: 0, max: 1e9, noNaN: true })), { nil: undefined }),
    lastChanged: fc.oneof(
      fc.constant({ kind: "ancient" as const }),
      isoDateArb.map((value) => ({ kind: "date" as const, value })),
    ),
  }).map((e) => {
    const out: FileEntry = { path: e.path, type: e.type, lastChanged: e.lastChanged };
    if (e.size !== undefined) out.size = e.size;
    return out;
  }),
  fc.record({
    path: textArb,
    type: fc.constant("tree" as const),
    lastChanged: fc.constant({ kind: "ancient" as const }),
  }),
);

const todoArb: fc.Arbitrary<TodoMarker> = fc.record({
  path: textArb,
  kind: fc.constantFrom("TODO" as const, "FIXME" as const),
  line: fc.integer({ min: 1, max: 100_000 }),
  text: textArb,
});

/** Record keys a hand-written validator could trip on. */
const awkwardKeyArb = fc.oneof(
  fc.string({ maxLength: 12 }),
  fc.constantFrom("__proto__", "constructor", "toString", "hasOwnProperty", "", "a.b", "0", "10", "2"),
);

const validSnapshotArb: fc.Arbitrary<RepoSnapshot> = fc.record({
  repoRef: fc.record({ owner: nonEmptyArb, repo: nonEmptyArb }),
  defaultBranch: nonEmptyArb,
  fetchTime: isoDateArb,
  truncated: fc.boolean(),
  entries: fc.array(validEntryArb, { maxLength: 15 }),
  kiroFiles: fc.option(
    fc.oneof(
      kiroFilesArb,
      fc.record({
        specs: fc.dictionary(awkwardKeyArb, fc.record({ tasksMd: textArb }), { maxKeys: 4 }),
        steering: fc.dictionary(awkwardKeyArb, textArb, { maxKeys: 4 }),
        hookNames: fc.array(textArb, { maxLength: 4 }),
      }),
    ),
    { nil: null },
  ),
  todoMarkers: fc.array(todoArb, { maxLength: 10 }),
});

function isError(v: RepoSnapshot | IngestionError): v is IngestionError {
  return "kind" in v && "demoRepos" in v;
}

// ---------------------------------------------------------------------------
// Structural mutations of a valid serialized snapshot
// ---------------------------------------------------------------------------

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** Paths to every fixed-shape object (not the free-form specs/steering records). */
function shapedObjects(root: Json): Array<{ obj: { [k: string]: Json }; required: string[] }> {
  const out: Array<{ obj: { [k: string]: Json }; required: string[] }> = [];
  const r = root as { [k: string]: Json };
  out.push({ obj: r, required: ["repoRef", "defaultBranch", "fetchTime", "truncated", "entries", "kiroFiles", "todoMarkers"] });
  out.push({ obj: r.repoRef as { [k: string]: Json }, required: ["owner", "repo"] });
  for (const e of r.entries as Array<{ [k: string]: Json }>) {
    out.push({ obj: e, required: ["path", "type", "lastChanged"] });
    out.push({ obj: e.lastChanged as { [k: string]: Json }, required: ["kind"] });
  }
  for (const t of r.todoMarkers as Array<{ [k: string]: Json }>) out.push({ obj: t, required: ["path", "kind", "line", "text"] });
  if (r.kiroFiles) out.push({ obj: r.kiroFiles as { [k: string]: Json }, required: ["specs", "steering", "hookNames"] });
  return out;
}

function wrongType(v: Json): Json {
  if (typeof v === "string") return 7;
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return "true";
  if (v === null) return 5; // kiroFiles: null -> number
  if (Array.isArray(v)) return { not: "an array" };
  return [v];
}

type Mutation = { kind: "drop" | "retype" | "extra"; pick: number } | { kind: "garbage"; text: string };

const mutationArb: fc.Arbitrary<Mutation> = fc.oneof(
  fc.record({ kind: fc.constantFrom("drop" as const, "retype" as const, "extra" as const), pick: fc.nat() }),
  fc.record({ kind: fc.constant("garbage" as const), text: fc.constantFrom("}", "x", ",", "{}", "]", "\u0000", "null") }),
);

function mutate(serialized: string, m: Mutation): string {
  if (m.kind === "garbage") return serialized + m.text;
  const root = JSON.parse(serialized) as Json;
  const targets = shapedObjects(root);
  const t = targets[m.pick % targets.length];
  const key = t.required[m.pick % t.required.length];
  if (m.kind === "drop") delete t.obj[key];
  else if (m.kind === "retype") t.obj[key] = wrongType(t.obj[key]);
  else t.obj.unexpectedField = "garbage";
  return JSON.stringify(root);
}

describe("snapshot serialization", () => {
  it("round-trips, and reserializes to identical text (Property 23)", () => {
    // Feature: repo-ingestion, Property 23: Snapshot serialization round-trips
    // Validates: Requirements 9.5, 9.6
    fc.assert(
      fc.property(validSnapshotArb, (snap) => {
        const text = serializeSnapshot(snap);
        const parsed = parseSnapshot(text);
        if (isError(parsed)) throw new Error(parsed.message);
        expect(parsed).toEqual(snap);
        expect(serializeSnapshot(parsed)).toBe(text);
      }),
      { numRuns: 300 },
    );
  });

  it("rejects structurally mutated text with a descriptive error, never a partial snapshot (Property 23)", () => {
    // Feature: repo-ingestion, Property 23: Snapshot serialization round-trips (rejection half)
    // Validates: Requirements 9.7
    fc.assert(
      fc.property(validSnapshotArb, mutationArb, (snap, m) => {
        const bad = mutate(serializeSnapshot(snap), m);
        const result = parseSnapshot(bad);
        expect(isError(result)).toBe(true);
        const err = result as IngestionError;
        expect(err.message).toMatch(/^Snapshot is invalid: /);
        expect(err.message.length).toBeLessThanOrEqual(200);
        expect("entries" in err).toBe(false);
      }),
      { numRuns: 400 },
    );
  });
});
