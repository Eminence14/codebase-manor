/**
 * Loads bundled demo snapshots from the app's own origin. Never throws.
 */

import { DEMO_REPOS, makeIngestionError } from "../core/errors";
import { parseSnapshot } from "../core/snapshot";
import type { IngestionError, RepoSnapshot } from "../core/types";

export { DEMO_REPOS };

export async function loadDemoRepo(id: string): Promise<RepoSnapshot | IngestionError> {
  try {
    const known = DEMO_REPOS.find((d) => d.id === id);
    if (!known) {
      return makeIngestionError("not-found", { repo: String(id) });
    }
    const repo = `${known.owner}/${known.repo}`;
    // Relative path keeps the request on the same origin.
    const response = await fetch(`/demo/${known.id}.json`, { credentials: "omit" });
    if (!response.ok) {
      return makeIngestionError("not-found", { repo });
    }
    const parsed = parseSnapshot(await response.text());
    if ("kind" in parsed && "demoRepos" in parsed) {
      return makeIngestionError("not-found", { repo });
    }
    return parsed;
  } catch {
    return makeIngestionError("not-found", { repo: "the demo repository" });
  }
}
