/**
 * Shared types for repo ingestion. Pure type definitions: no runtime code.
 */

export interface RepoRef {
  owner: string;
  repo: string;
}

export type FileEntryType = "blob" | "tree";

export type LastChanged =
  | { kind: "date"; value: string /* ISO 8601 */ }
  | { kind: "ancient" };

export interface FileEntry {
  path: string;
  type: FileEntryType;
  size?: number; // present only for type === "blob"
  lastChanged: LastChanged;
}

export interface TodoMarker {
  path: string;
  kind: "TODO" | "FIXME";
  line: number; // 1-based
  text: string; // trimmed, truncated to 200 chars
}

export interface SpecDocs {
  requirementsMd?: string; // undefined when unavailable
  designMd?: string;
  tasksMd?: string;
}

export interface KiroFiles {
  specs: Record<string, SpecDocs>; // keyed by spec folder name
  steering: Record<string, string>; // keyed by filename -> text
  hookNames: string[];
}

export interface RepoSnapshot {
  repoRef: RepoRef;
  defaultBranch: string;
  fetchTime: string; // ISO 8601
  truncated: boolean;
  entries: FileEntry[];
  kiroFiles: KiroFiles | null; // null when no .kiro folder
  todoMarkers: TodoMarker[];
}

export type IngestionErrorKind =
  | "invalid-input"
  | "not-found"
  | "private-repo"
  | "rate-limited"
  | "timeout"
  | "too-large";

export interface DemoRepoRef {
  id: string;
  label: string;
  owner: string;
  repo: string;
}

export interface IngestionError {
  kind: IngestionErrorKind;
  message: string; // plain language, <= 200 chars
  demoRepos: DemoRepoRef[];
  resetTime?: string; // ISO 8601, only for "rate-limited"
}

// Internal, used between staleness.ts and ingestionService.ts
export interface FolderCommitResult {
  folder: string; // Top_Level_Folder name, or "" for Root_Bucket
  commitDate?: string; // ISO 8601, absent when no commit / unparsable
}

// Result of counting checkbox items in a tasks.md document
export interface TaskCounts {
  done: number;
  open: number;
  total: number; // done + open
}
