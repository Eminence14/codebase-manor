import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { makeIngestionError } from "../core/errors";
import { API_REQUEST_BUDGET, ingestRepo, type IngestionClient } from "./ingestionService";

// repo-ingestion task 8.6.

interface Shape {
  /** Blob count per top-level folder; 0 means the folder holds only a sub-tree. */
  folders: number[];
  rootBlobs: number;
  withKiro: boolean;
  /** Per-request chance of a transient failure, in percent. */
  failPercent: number;
  /** Which failure a transient error turns into. */
  failKind: "not-found" | "server" | "throw";
  seed: number;
}

const shapeArb: fc.Arbitrary<Shape> = fc.record({
  folders: fc.array(fc.integer({ min: 0, max: 6 }), { maxLength: 50 }),
  rootBlobs: fc.integer({ min: 0, max: 5 }),
  withKiro: fc.boolean(),
  failPercent: fc.integer({ min: 0, max: 60 }),
  failKind: fc.constantFrom("not-found" as const, "server" as const, "throw" as const),
  seed: fc.nat(),
});

function treeFor(s: Shape) {
  const tree: Array<{ path: string; type: "blob" | "tree"; size?: number }> = [];
  s.folders.forEach((n, i) => {
    const dir = `folder${i}`;
    tree.push({ path: dir, type: "tree" });
    tree.push({ path: `${dir}/sub`, type: "tree" });
    for (let b = 0; b < n; b++) tree.push({ path: `${dir}/file${b}.ts`, type: "blob", size: 100 + b });
  });
  for (let b = 0; b < s.rootBlobs; b++) tree.push({ path: `root${b}.md`, type: "blob", size: 10 });
  if (s.withKiro) {
    tree.push({ path: ".kiro", type: "tree" });
    tree.push({ path: ".kiro/specs/a/tasks.md", type: "blob", size: 20 });
    tree.push({ path: ".kiro/steering/tech.md", type: "blob", size: 20 });
  }
  return tree;
}

/** A request-counting mock of the GitHub client with seeded transient failures. */
function mockClient(s: Shape) {
  const counts = { api: 0, commits: 0, folderCommits: 0, rootCommits: 0, raw: 0 };
  let rng = s.seed >>> 0;
  const flaky = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng % 100 < s.failPercent;
  };
  const client: IngestionClient = {
    async githubApiRequest(path) {
      counts.api++;
      const isCommits = path.includes("/commits");
      if (isCommits) {
        counts.commits++;
        if (path.includes("?path=")) counts.folderCommits++;
        else counts.rootCommits++;
      }
      // Metadata and tree succeed so the run reaches the commit phase; commit calls are flaky.
      if (isCommits && flaky()) {
        if (s.failKind === "throw") throw new Error("socket hang up");
        return makeIngestionError("not-found");
      }
      if (!isCommits && !path.includes("/git/trees/")) {
        return new Response(JSON.stringify({ default_branch: "main" }), { status: 200 });
      }
      if (path.includes("/git/trees/")) {
        return new Response(JSON.stringify({ tree: treeFor(s), truncated: false }), { status: 200 });
      }
      return new Response(JSON.stringify([{ commit: { committer: { date: "2024-01-01T00:00:00Z" } } }]), { status: 200 });
    },
    async rawHostRequest() {
      counts.raw++;
      return new Response("- [x] done\n- [ ] open\n// TODO: x\n", { status: 200 });
    },
  };
  return { client, counts };
}

describe("ingestRepo request budget", () => {
  it("never exceeds 16 API requests, 13 commits requests (12 folder + 1 root), raw uncounted (Property 24)", async () => {
    // Feature: repo-ingestion, Property 24: The API request budget holds for every repository shape
    // Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5
    await fc.assert(
      fc.asyncProperty(shapeArb, async (s) => {
        const { client, counts } = mockClient(s);
        const result = await ingestRepo("octo/repo", { client, token: undefined });
        expect(counts.api).toBeLessThanOrEqual(API_REQUEST_BUDGET);
        expect(counts.commits).toBeLessThanOrEqual(13);
        expect(counts.folderCommits).toBeLessThanOrEqual(12);
        expect(counts.rootCommits).toBeLessThanOrEqual(1);
        // A successful run makes exactly 2 + folders + root requests, independent of raw fetches.
        if (!("kind" in result)) {
          // Every top-level folder holding a blob is a candidate, .kiro included.
          const selected = Math.min(12, s.folders.filter((n) => n > 0).length + (s.withKiro ? 1 : 0));
          expect(counts.api).toBe(2 + selected + (s.rootBlobs > 0 ? 1 : 0));
        }
      }),
      { numRuns: 200 },
    );
  });
});
