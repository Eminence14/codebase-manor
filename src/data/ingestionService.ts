/**
 * Ingestion_Service: turns user input into a RepoSnapshot.
 * Never throws; every failure is returned as an IngestionError.
 */

import { makeIngestionError } from "../core/errors";
import { parseRepoInput } from "../core/input";
import {
  buildEntries,
  computeLastChanged,
  selectFolders,
  type TreeItem,
} from "../core/staleness";
import { collectTodoMarkers, selectCodeFiles } from "../core/todos";
import type {
  FileEntry,
  FolderCommitResult,
  IngestionError,
  KiroFiles,
  RepoRef,
  RepoSnapshot,
  SpecDocs,
} from "../core/types";
import {
  githubApiRequest,
  rawHostRequest,
  REQUEST_TIMEOUT_MS,
} from "./githubClient";
import { runPool } from "./pool";
import { getToken } from "./tokenHolder";

export const API_REQUEST_BUDGET = 16;
export const TREE_ENTRY_LIMIT = 50_000;
export const RAW_CONCURRENCY = 6;
export const RAW_HOST_BASE = "https://raw.githubusercontent.com";

export interface IngestionClient {
  githubApiRequest: typeof githubApiRequest;
  rawHostRequest: typeof rawHostRequest;
}

export interface IngestOptions {
  token?: string;
  signal?: AbortSignal;
  /** Injectable client functions (for tests). Defaults to ./githubClient. */
  client?: IngestionClient;
}

function isError(value: unknown): value is IngestionError {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    "demoRepos" in value &&
    !("ok" in value)
  );
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

function rawUrl(ref: RepoRef, branch: string, path: string): string {
  return `${RAW_HOST_BASE}/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/${encodePath(branch)}/${encodePath(path)}`;
}

const SPEC_DOC_FILES = [
  ["requirements.md", "requirementsMd"],
  ["design.md", "designMd"],
  ["tasks.md", "tasksMd"],
] as const;

export async function ingestRepo(
  input: string,
  options: IngestOptions = {},
): Promise<RepoSnapshot | IngestionError> {
  try {
    return await run(input, options);
  } catch {
    return makeIngestionError("not-found");
  }
}

async function run(
  input: string,
  options: IngestOptions,
): Promise<RepoSnapshot | IngestionError> {
  const parsed = parseRepoInput(input);
  if (isError(parsed)) return parsed;
  const ref: RepoRef = parsed;
  const repoName = `${ref.owner}/${ref.repo}`;

  const client = options.client ?? { githubApiRequest, rawHostRequest };
  const token = options.token ?? getToken();
  const hasToken = typeof token === "string" && token.length > 0;
  const signal = options.signal;

  // Request budget: every API_Host request (including retries) is counted.
  let apiRequests = 0;
  async function api(path: string): Promise<Response | IngestionError | null> {
    if (apiRequests >= API_REQUEST_BUDGET) return null;
    apiRequests++;
    return client.githubApiRequest(path, {
      token,
      timeoutMs: REQUEST_TIMEOUT_MS,
      signal,
    });
  }

  const repoPath = `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;

  // 1. Repository metadata.
  const metaRes = await api(repoPath);
  if (metaRes === null) return makeIngestionError("rate-limited", { repo: repoName, hasToken });
  if (isError(metaRes)) return metaRes;
  const meta = (await metaRes.json()) as { default_branch?: unknown };
  if (typeof meta.default_branch !== "string" || meta.default_branch === "") {
    return makeIngestionError("not-found", { repo: repoName });
  }
  const defaultBranch = meta.default_branch;

  // 2. Recursive tree.
  const treeRes = await api(
    `${repoPath}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`,
  );
  if (treeRes === null) return makeIngestionError("rate-limited", { repo: repoName, hasToken });
  if (isError(treeRes)) return treeRes;
  const tree = (await treeRes.json()) as { tree?: unknown; truncated?: unknown };
  const rawItems = Array.isArray(tree.tree) ? (tree.tree as unknown[]) : [];
  const truncated = tree.truncated === true;

  // 3. Too-large check, before any commit request.
  if (rawItems.length > TREE_ENTRY_LIMIT) {
    return makeIngestionError("too-large", { repo: repoName });
  }

  // 4. Entries (only blobs and trees; submodules etc. are dropped).
  const items: TreeItem[] = [];
  for (const raw of rawItems) {
    if (typeof raw !== "object" || raw === null) continue;
    const r = raw as { path?: unknown; type?: unknown; size?: unknown };
    if (typeof r.path !== "string") continue;
    if (r.type !== "blob" && r.type !== "tree") continue;
    const item: TreeItem = { path: r.path, type: r.type };
    if (r.type === "blob" && typeof r.size === "number") item.size = r.size;
    items.push(item);
  }
  const baseEntries = buildEntries(items);

  // 5-7. Commit lookups.
  const folders = selectFolders(baseEntries);
  const hasRootBlobs = baseEntries.some((e) => e.type === "blob" && !e.path.includes("/"));
  const branchParam = encodeURIComponent(defaultBranch);
  const lookups: Array<{ folder: string; path: string }> = folders.map((folder) => ({
    folder,
    path: `${repoPath}/commits?path=${encodeURIComponent(folder)}&sha=${branchParam}&per_page=1`,
  }));
  if (hasRootBlobs) {
    lookups.push({ folder: "", path: `${repoPath}/commits?sha=${branchParam}&per_page=1` });
  }

  const commitResults: FolderCommitResult[] = [];
  for (const lookup of lookups) {
    const res = await api(lookup.path);
    if (res === null) break; // budget exhausted: remaining folders stay ancient
    if (isError(res)) {
      if (res.kind === "rate-limited" || res.kind === "timeout") return res;
      commitResults.push({ folder: lookup.folder });
      continue;
    }
    let commitDate: string | undefined;
    try {
      const body = (await res.json()) as unknown;
      const first = Array.isArray(body) ? (body[0] as Record<string, unknown> | undefined) : undefined;
      const commit = first?.commit as Record<string, unknown> | undefined;
      const committer = commit?.committer as Record<string, unknown> | undefined;
      const author = commit?.author as Record<string, unknown> | undefined;
      const d = committer?.date ?? author?.date;
      if (typeof d === "string") commitDate = d;
    } catch {
      commitDate = undefined;
    }
    commitResults.push(
      commitDate === undefined ? { folder: lookup.folder } : { folder: lookup.folder, commitDate },
    );
  }

  const fetchTime = new Date().toISOString();
  const entries: FileEntry[] = computeLastChanged(baseEntries, commitResults, fetchTime);

  // Raw host text fetch; unavailable files resolve to undefined.
  async function fetchText(path: string): Promise<string | undefined> {
    try {
      const res = await client.rawHostRequest(rawUrl(ref, defaultBranch, path), {
        timeoutMs: REQUEST_TIMEOUT_MS,
      });
      if (isError(res) || !res.ok) return undefined;
      return await res.text();
    } catch {
      return undefined;
    }
  }

  // 9. .kiro files.
  let kiroFiles: KiroFiles | null = null;
  if (entries.some((e) => e.path === ".kiro" || e.path.startsWith(".kiro/"))) {
    const specs: Record<string, SpecDocs> = {};
    const steering: Record<string, string> = {};
    const hookNames: string[] = [];
    const jobs: Array<() => Promise<void>> = [];

    for (const e of entries) {
      const parts = e.path.split("/");
      if (parts[0] !== ".kiro") continue;
      if (parts[1] === "specs" && parts.length >= 3) {
        const name = parts[2];
        if (!(name in specs)) specs[name] = {};
        if (e.type === "blob" && parts.length === 4) {
          const match = SPEC_DOC_FILES.find(([file]) => file === parts[3]);
          if (match) {
            const key = match[1];
            jobs.push(async () => {
              const text = await fetchText(e.path);
              if (text !== undefined) specs[name][key] = text;
            });
          }
        }
      } else if (
        parts[1] === "steering" &&
        parts.length === 3 &&
        e.type === "blob" &&
        parts[2].endsWith(".md")
      ) {
        jobs.push(async () => {
          const text = await fetchText(e.path);
          if (text !== undefined) steering[parts[2]] = text;
        });
      } else if (parts[1] === "hooks" && parts.length === 3 && e.type === "blob") {
        hookNames.push(parts[2]);
      }
    }
    await runPool(jobs, RAW_CONCURRENCY);
    kiroFiles = { specs, steering, hookNames };
  }

  // 10. TODO / FIXME scan.
  const candidates = selectCodeFiles(entries);
  const texts = new Map<string, string>();
  await runPool(
    candidates.map((c) => async () => {
      const text = await fetchText(c.path);
      if (text !== undefined) texts.set(c.path, text);
    }),
    RAW_CONCURRENCY,
  );
  const todoMarkers = collectTodoMarkers(entries, texts);

  return {
    repoRef: ref,
    defaultBranch,
    fetchTime,
    truncated,
    entries,
    kiroFiles,
    todoMarkers,
  };
}
