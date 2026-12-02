/**
 * Tree mapping, folder selection and staleness derivation.
 * Pure TypeScript: no fetch, DOM or React.
 */

import type {
  FileEntry,
  FileEntryType,
  FolderCommitResult,
  LastChanged,
} from "./types";

/** One item of the GitHub git/trees response, reduced to the fields we use. */
export interface TreeItem {
  path: string;
  type: FileEntryType;
  size?: number;
}

/**
 * Maps tree response items to FileEntry[].
 * - `lastChanged` starts as `ancient`.
 * - `size` is kept for blobs (when provided) and omitted for trees.
 * - Duplicate paths are dropped; the first occurrence wins.
 */
export function buildEntries(items: readonly TreeItem[]): FileEntry[] {
  const seen = new Set<string>();
  const entries: FileEntry[] = [];
  for (const item of items) {
    if (seen.has(item.path)) continue;
    seen.add(item.path);
    const entry: FileEntry = {
      path: item.path,
      type: item.type,
      lastChanged: { kind: "ancient" },
    };
    if (item.type === "blob" && typeof item.size === "number") {
      entry.size = item.size;
    }
    entries.push(entry);
  }
  return entries;
}

/** Maximum number of Top_Level_Folder values that receive a commit lookup. */
export const Folder_Cap = 12;

/**
 * Chooses the Selected_Folders: groups blobs whose path contains `/` by their
 * first path segment, ranks by blob count descending then folder name
 * ascending, and returns at most Folder_Cap folder names.
 */
export function selectFolders(entries: readonly FileEntry[]): string[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    if (entry.type !== "blob") continue;
    const slash = entry.path.indexOf("/");
    if (slash < 0) continue;
    const folder = entry.path.slice(0, slash);
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([nameA, countA], [nameB, countB]) => {
      if (countA !== countB) return countB - countA;
      return nameA < nameB ? -1 : nameA > nameB ? 1 : 0;
    })
    .slice(0, Folder_Cap)
    .map(([name]) => name);
}

/**
 * Derives `lastChanged` for every entry from the per-folder commit results.
 * - An entry takes the value of its Top_Level_Folder (first path segment), or
 *   of the Root_Bucket (folder "") for blobs without `/`.
 * - Unselected folders, missing commits and unparsable dates give `ancient`.
 * - Dates later than `fetchTime` are clamped to `fetchTime`.
 * - If several results exist for one folder, the newest valid date wins, so
 *   the output does not depend on result order.
 * Returns new entries; the input is not mutated.
 */
export function computeLastChanged(
  entries: readonly FileEntry[],
  folderCommitResults: readonly FolderCommitResult[],
  fetchTime: string,
): FileEntry[] {
  const fetchMs = Date.parse(fetchTime);
  const byFolder = new Map<string, number>();
  if (!Number.isNaN(fetchMs)) {
    for (const result of folderCommitResults) {
      if (result.commitDate === undefined) continue;
      const ms = Date.parse(result.commitDate);
      if (Number.isNaN(ms)) continue;
      const clamped = Math.min(ms, fetchMs);
      const prev = byFolder.get(result.folder);
      if (prev === undefined || clamped > prev) byFolder.set(result.folder, clamped);
    }
  }

  return entries.map((entry) => {
    const slash = entry.path.indexOf("/");
    let folder: string;
    if (slash >= 0) folder = entry.path.slice(0, slash);
    else folder = entry.type === "tree" ? entry.path : "";
    const ms = byFolder.get(folder);
    const lastChanged: LastChanged =
      ms === undefined
        ? { kind: "ancient" }
        : { kind: "date", value: new Date(ms).toISOString() };
    return { ...entry, lastChanged };
  });
}
