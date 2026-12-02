import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { formatRepoRef, parseRepoInput } from "./input";
import type { RepoRef } from "./types";

// repo-ingestion task 2.5.
//
// A valid RepoRef (Requirement 1.4): owner and repo made only of letters,
// digits, hyphen, underscore and dot. Running this property surfaced three
// classes the spec's definition admits but the parser cannot round-trip
// (see .kiro/steering/kiro-usage-log.md):
//  - a repo ending in ".git": Requirement 1.3 strips that suffix;
//  - an owner equal to github.com or www.github.com: "github.com/x" is a URL;
//  - "." or "..": path segments, now rejected (they escaped /repos/ in the API URL).
// The definition below narrows "valid" to exclude exactly those.

const nameChar = fc.constantFrom(
  ..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.".split(""),
);
/** Random names, biased toward the edges a hand-written parser gets wrong. */
const nameArb = fc.oneof(
  { weight: 6, arbitrary: fc.stringOf(nameChar, { minLength: 1, maxLength: 20 }) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      ".", "..", "...", "-", "_", ".git", "x.git", "x.GIT", "git", "a.b", "github.com", "GitHub.com",
      "www.github.com", "x.com", "evil.github.com", "github", "com",
    ),
  },
);

const HOSTS = new Set(["github.com", "www.github.com"]);

/** The narrowed definition of a valid RepoRef (design Property 4). */
function isValidRepoRef(ref: RepoRef): boolean {
  const ok = (s: string) => /^[A-Za-z0-9_.-]+$/.test(s) && s !== "." && s !== "..";
  return ok(ref.owner) && ok(ref.repo) && !HOSTS.has(ref.owner.toLowerCase()) && !ref.repo.toLowerCase().endsWith(".git");
}

const repoRefArb: fc.Arbitrary<RepoRef> = fc.record({ owner: nameArb, repo: nameArb });

describe("parseRepoInput round trip", () => {
  it("formats then parses back to an equal RepoRef (Property 4)", () => {
    // Feature: repo-ingestion, Property 4: Input parsing round-trips through formatting
    // Validates: Requirements 1.7
    fc.assert(
      fc.property(repoRefArb.filter(isValidRepoRef), (ref) => {
        expect(parseRepoInput(formatRepoRef(ref))).toEqual(ref);
      }),
      { numRuns: 1000 },
    );
  });

  it("never returns a RepoRef whose API path escapes /repos/{owner}/{repo}", () => {
    // Added alongside Property 4: it caught "../x" being requested as https://api.github.com/x.
    fc.assert(
      fc.property(repoRefArb, fc.constantFrom("", "https://github.com/", "github.com/"), (ref, prefix) => {
        const parsed = parseRepoInput(prefix + formatRepoRef(ref));
        if ("kind" in parsed) return;
        const path = new URL(`https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`).pathname;
        expect(path).toBe(`/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`);
      }),
      { numRuns: 1000 },
    );
  });

  it("rejects the dot segments as owner or repo", () => {
    for (const s of ["../x", "./x", "a/..", "a/."]) expect(parseRepoInput(s)).toMatchObject({ kind: "invalid-input" });
  });

  it("still strips a .git suffix and reads github.com URLs (Requirement 1.3)", () => {
    expect(parseRepoInput("https://github.com/octo/repo.git")).toEqual({ owner: "octo", repo: "repo" });
    expect(parseRepoInput("octo/repo.git")).toEqual({ owner: "octo", repo: "repo" });
    expect(parseRepoInput("github.com/octo/repo")).toEqual({ owner: "octo", repo: "repo" });
    expect(parseRepoInput("www.github.com/octo/repo/tree/main")).toEqual({ owner: "octo", repo: "repo" });
  });
});
