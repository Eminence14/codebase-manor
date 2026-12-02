/**
 * Code file selection and TODO/FIXME scanning. Pure: no I/O.
 */

import type { FileEntry, LastChanged, TodoMarker } from "./types";

/** Maximum number of code files scanned for markers. */
export const SCAN_LIMIT = 40;

/** Largest file size (bytes) eligible for scanning. */
export const SCAN_SIZE_CAP = 200_000;

const BINARY_EXTENSIONS: ReadonlySet<string> = new Set([
  "png", "jpg", "jpeg", "gif", "bmp", "ico", "webp", "avif", "tiff", "tif", "psd",
  "svgz", "pdf", "zip", "gz", "tgz", "bz2", "xz", "7z", "rar", "tar", "jar", "war",
  "woff", "woff2", "ttf", "otf", "eot", "mp3", "mp4", "wav", "ogg", "flac", "avi",
  "mov", "mkv", "webm", "exe", "dll", "so", "dylib", "bin", "o", "a", "class",
  "pyc", "wasm", "glb", "gltf", "fbx", "obj", "blend", "db", "sqlite", "sqlite3",
  "iso", "dmg", "apk", "ipa", "lockb",
]);

const LOCKFILE_NAMES: ReadonlySet<string> = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lockb",
  "cargo.lock",
  "composer.lock",
  "gemfile.lock",
  "poetry.lock",
  "pipfile.lock",
  "go.sum",
  "mix.lock",
  "podfile.lock",
  "flake.lock",
]);

const EXCLUDED_DIRS: ReadonlySet<string> = new Set([
  "node_modules",
  "vendor",
  "dist",
  "build",
  ".git",
]);

function isEligible(entry: FileEntry): boolean {
  if (entry.type !== "blob") return false;
  if ((entry.size ?? 0) > SCAN_SIZE_CAP) return false;

  const segments = entry.path.split("/");
  const name = (segments[segments.length - 1] ?? "").toLowerCase();
  for (let i = 0; i < segments.length - 1; i++) {
    if (EXCLUDED_DIRS.has(segments[i])) return false;
  }

  if (LOCKFILE_NAMES.has(name) || name.endsWith(".lock")) return false;
  if (name.endsWith(".min.js") || name.endsWith(".min.css")) return false;

  const dot = name.lastIndexOf(".");
  if (dot >= 0 && BINARY_EXTENSIONS.has(name.slice(dot + 1))) return false;

  return true;
}

/** Sort key: larger is newer; ancient and unparsable dates rank last. */
function recency(lc: LastChanged): number {
  if (lc.kind === "ancient") return Number.NEGATIVE_INFINITY;
  const t = Date.parse(lc.value);
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
}

function compareEntries(a: FileEntry, b: FileEntry): number {
  const ra = recency(a.lastChanged);
  const rb = recency(b.lastChanged);
  if (ra !== rb) return ra > rb ? -1 : 1;
  const sa = a.size ?? 0;
  const sb = b.size ?? 0;
  if (sa !== sb) return sb - sa;
  if (a.path === b.path) return 0;
  return a.path < b.path ? -1 : 1;
}

/**
 * Chooses the code files to scan for markers: eligible blobs ordered by
 * Last_Changed (newest first, ancient last), then size descending, then path
 * ascending, capped at SCAN_LIMIT. The result does not depend on input order.
 */
export function selectCodeFiles(entries: readonly FileEntry[]): FileEntry[] {
  return entries.filter(isEligible).sort(compareEntries).slice(0, SCAN_LIMIT);
}

/** Maximum length of a marker's `text`. */
const MARKER_TEXT_MAX = 200;

/**
 * Finds whole-word upper-case TODO and FIXME markers. Lines are 1-based and
 * split on \n, \r\n, or \r. Each marker's text is its line, trimmed and cut
 * to 200 characters. Results are sorted by ascending line.
 */
export function scanTodos(text: string, path: string): TodoMarker[] {
  const markers: TodoMarker[] = [];
  const lines = text.split(/\r\n|\n|\r/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const re = /\b(TODO|FIXME)\b/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(line)) !== null) {
      markers.push({
        path,
        kind: match[1] as "TODO" | "FIXME",
        line: i + 1,
        text: line.trim().slice(0, MARKER_TEXT_MAX),
      });
    }
  }
  return markers;
}

/**
 * Scans the given file texts for markers, only for paths that are blob
 * entries, so every marker references a real blob.
 */
export function collectTodoMarkers(
  entries: readonly FileEntry[],
  fileTexts: ReadonlyMap<string, string>,
): TodoMarker[] {
  const blobPaths = new Set<string>();
  for (const e of entries) if (e.type === "blob") blobPaths.add(e.path);

  const markers: TodoMarker[] = [];
  for (const [path, text] of fileTexts) {
    if (blobPaths.has(path)) markers.push(...scanTodos(text, path));
  }
  return markers;
}
