/**
 * Snapshot serialization. Pure: no fetch, DOM, or React.
 *
 * `serializeSnapshot` writes JSON with a fixed key order (record keys sorted),
 * so serialize -> parse -> serialize yields identical text. `parseSnapshot`
 * validates every field by hand and returns an IngestionError instead of a
 * partial snapshot.
 */

import { makeIngestionError } from "./errors";
import type {
  FileEntry,
  IngestionError,
  KiroFiles,
  LastChanged,
  RepoSnapshot,
  SpecDocs,
  TodoMarker,
} from "./types";

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

function sortedRecord<T>(rec: Record<string, T>, map: (v: T) => unknown): Record<string, unknown> {
  const keys = Object.keys(rec).sort();
  return Object.fromEntries(keys.map((k) => [k, map(rec[k] as T)]));
}

function canonLastChanged(lc: LastChanged): unknown {
  return lc.kind === "date" ? { kind: "date", value: lc.value } : { kind: "ancient" };
}

function canonEntry(e: FileEntry): unknown {
  const out: Record<string, unknown> = { path: e.path, type: e.type };
  if (e.size !== undefined) out.size = e.size;
  out.lastChanged = canonLastChanged(e.lastChanged);
  return out;
}

function canonSpec(s: SpecDocs): unknown {
  const out: Record<string, unknown> = {};
  if (s.requirementsMd !== undefined) out.requirementsMd = s.requirementsMd;
  if (s.designMd !== undefined) out.designMd = s.designMd;
  if (s.tasksMd !== undefined) out.tasksMd = s.tasksMd;
  return out;
}

function canonKiro(k: KiroFiles | null): unknown {
  if (k === null) return null;
  return {
    specs: sortedRecord(k.specs, canonSpec),
    steering: sortedRecord(k.steering, (v) => v),
    hookNames: [...k.hookNames],
  };
}

function canonTodo(t: TodoMarker): unknown {
  return { path: t.path, kind: t.kind, line: t.line, text: t.text };
}

export function serializeSnapshot(snapshot: RepoSnapshot): string {
  const canonical = {
    repoRef: { owner: snapshot.repoRef.owner, repo: snapshot.repoRef.repo },
    defaultBranch: snapshot.defaultBranch,
    fetchTime: snapshot.fetchTime,
    truncated: snapshot.truncated,
    entries: snapshot.entries.map(canonEntry),
    kiroFiles: canonKiro(snapshot.kiroFiles),
    todoMarkers: snapshot.todoMarkers.map(canonTodo),
  };
  return JSON.stringify(canonical, null, 2);
}

// ---------------------------------------------------------------------------
// Parsing and validation
// ---------------------------------------------------------------------------

class ValidationError extends Error {}

function fail(path: string, problem: string): never {
  throw new ValidationError(`${path}: ${problem}`);
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function asObject(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return fail(path, `expected object, got ${describe(value)}`);
  }
  return value as Record<string, unknown>;
}

function checkKeys(
  obj: Record<string, unknown>,
  path: string,
  required: readonly string[],
  optional: readonly string[] = [],
): void {
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(obj, key) || obj[key] === undefined) {
      fail(path, `missing field "${key}"`);
    }
  }
  for (const key of Object.keys(obj)) {
    if (!required.includes(key) && !optional.includes(key)) {
      fail(path, `unexpected field "${key}"`);
    }
  }
}

function asString(value: unknown, path: string): string {
  if (typeof value !== "string") return fail(path, `expected string, got ${describe(value)}`);
  return value;
}

function asNonEmptyString(value: unknown, path: string): string {
  const s = asString(value, path);
  if (s.length === 0) fail(path, "must not be empty");
  return s;
}

function asBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") return fail(path, `expected boolean, got ${describe(value)}`);
  return value;
}

function asDateString(value: unknown, path: string): string {
  const s = asString(value, path);
  if (Number.isNaN(Date.parse(s))) fail(path, "expected an ISO 8601 date string");
  return s;
}

function asArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) return fail(path, `expected array, got ${describe(value)}`);
  return value;
}

function parseLastChanged(value: unknown, path: string): LastChanged {
  const obj = asObject(value, path);
  const kind = obj.kind;
  if (kind === "ancient") {
    checkKeys(obj, path, ["kind"]);
    return { kind: "ancient" };
  }
  if (kind === "date") {
    checkKeys(obj, path, ["kind", "value"]);
    return { kind: "date", value: asDateString(obj.value, `${path}.value`) };
  }
  return fail(`${path}.kind`, 'expected "date" or "ancient"');
}

function parseEntry(value: unknown, path: string): FileEntry {
  const obj = asObject(value, path);
  checkKeys(obj, path, ["path", "type", "lastChanged"], ["size"]);
  const entryPath = asString(obj.path, `${path}.path`);
  const type = obj.type;
  if (type !== "blob" && type !== "tree") {
    return fail(`${path}.type`, 'expected "blob" or "tree"');
  }
  const entry: FileEntry = {
    path: entryPath,
    type,
    lastChanged: parseLastChanged(obj.lastChanged, `${path}.lastChanged`),
  };
  if (obj.size !== undefined) {
    const size = obj.size;
    if (typeof size !== "number" || !Number.isFinite(size) || size < 0) {
      return fail(`${path}.size`, "expected a non-negative number");
    }
    if (type === "tree") return fail(`${path}.size`, "tree entries must not have a size");
    entry.size = size;
  }
  // Canonical key order for the in-memory value too.
  const ordered: FileEntry = { path: entry.path, type: entry.type } as FileEntry;
  if (entry.size !== undefined) ordered.size = entry.size;
  ordered.lastChanged = entry.lastChanged;
  return ordered;
}

function parseSpec(value: unknown, path: string): SpecDocs {
  const obj = asObject(value, path);
  checkKeys(obj, path, [], ["requirementsMd", "designMd", "tasksMd"]);
  const spec: SpecDocs = {};
  if (obj.requirementsMd !== undefined) {
    spec.requirementsMd = asString(obj.requirementsMd, `${path}.requirementsMd`);
  }
  if (obj.designMd !== undefined) spec.designMd = asString(obj.designMd, `${path}.designMd`);
  if (obj.tasksMd !== undefined) spec.tasksMd = asString(obj.tasksMd, `${path}.tasksMd`);
  return spec;
}

function parseRecord<T>(
  value: unknown,
  path: string,
  parseValue: (v: unknown, p: string) => T,
): Record<string, T> {
  const obj = asObject(value, path);
  const entries = Object.keys(obj)
    .sort()
    .map((k) => [k, parseValue(obj[k], `${path}.${k}`)] as const);
  return Object.fromEntries(entries);
}

function parseKiro(value: unknown, path: string): KiroFiles | null {
  if (value === null) return null;
  const obj = asObject(value, path);
  checkKeys(obj, path, ["specs", "steering", "hookNames"]);
  return {
    specs: parseRecord(obj.specs, `${path}.specs`, parseSpec),
    steering: parseRecord(obj.steering, `${path}.steering`, asString),
    hookNames: asArray(obj.hookNames, `${path}.hookNames`).map((h, i) =>
      asString(h, `${path}.hookNames[${i}]`),
    ),
  };
}

function parseTodo(value: unknown, path: string): TodoMarker {
  const obj = asObject(value, path);
  checkKeys(obj, path, ["path", "kind", "line", "text"]);
  const kind = obj.kind;
  if (kind !== "TODO" && kind !== "FIXME") {
    return fail(`${path}.kind`, 'expected "TODO" or "FIXME"');
  }
  const line = obj.line;
  if (typeof line !== "number" || !Number.isInteger(line) || line < 1) {
    return fail(`${path}.line`, "expected an integer >= 1");
  }
  return {
    path: asString(obj.path, `${path}.path`),
    kind,
    line,
    text: asString(obj.text, `${path}.text`),
  };
}

function parseSnapshotValue(root: unknown): RepoSnapshot {
  const obj = asObject(root, "snapshot");
  checkKeys(obj, "snapshot", [
    "repoRef",
    "defaultBranch",
    "fetchTime",
    "truncated",
    "entries",
    "kiroFiles",
    "todoMarkers",
  ]);
  const ref = asObject(obj.repoRef, "repoRef");
  checkKeys(ref, "repoRef", ["owner", "repo"]);
  return {
    repoRef: {
      owner: asNonEmptyString(ref.owner, "repoRef.owner"),
      repo: asNonEmptyString(ref.repo, "repoRef.repo"),
    },
    defaultBranch: asNonEmptyString(obj.defaultBranch, "defaultBranch"),
    fetchTime: asDateString(obj.fetchTime, "fetchTime"),
    truncated: asBoolean(obj.truncated, "truncated"),
    entries: asArray(obj.entries, "entries").map((e, i) => parseEntry(e, `entries[${i}]`)),
    kiroFiles: parseKiro(obj.kiroFiles, "kiroFiles"),
    todoMarkers: asArray(obj.todoMarkers, "todoMarkers").map((t, i) =>
      parseTodo(t, `todoMarkers[${i}]`),
    ),
  };
}

const MAX_MESSAGE = 200;

function snapshotError(detail: string): IngestionError {
  const error = makeIngestionError("not-found");
  const message = `Snapshot is invalid: ${detail}`;
  error.message = message.length <= MAX_MESSAGE ? message : message.slice(0, MAX_MESSAGE - 3) + "...";
  return error;
}

/**
 * Parse JSON text into a RepoSnapshot. Returns an IngestionError with a
 * descriptive message when the text is not valid JSON or not a valid snapshot.
 * Never throws and never returns a partial snapshot.
 */
export function parseSnapshot(text: string): RepoSnapshot | IngestionError {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return snapshotError("text is not valid JSON");
  }
  try {
    return parseSnapshotValue(raw);
  } catch (e) {
    if (e instanceof ValidationError) return snapshotError(e.message);
    return snapshotError("unexpected structure");
  }
}
