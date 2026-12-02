/**
 * Haunting rules: pure functions turning a RepoSnapshot into a HauntingModel.
 * No React, three, DOM or fetch code.
 */

import type {
  Alcove,
  Candle,
  Clock,
  Portrait,
  SpecWing,
  DustLevel,
  Ghost,
  HauntingModel,
  LastChanged,
  ReportEntry,
  RepoSnapshot,
  Room,
  StalenessTier,
  TodoMarker,
} from "./types";
import { selectFolders } from "./staleness";
import { countTasks, extractTaskLines } from "./kiro";

const MS_PER_DAY = 86_400_000;

/**
 * Maps a Last_Changed value and Fetch_Time to a Staleness_Tier.
 * Age_Days = floor((fetchTime - lastChanged) / 86400000).
 * 0-30 fresh, 31-180 quiet, 181-365 stale, >365 ancient. A future date is
 * fresh. The `ancient` marker and any unparsable date or Fetch_Time give
 * ancient. Never throws.
 */
export function classifyStaleness(
  lastChanged: LastChanged,
  fetchTime: string,
): StalenessTier {
  try {
    if (!lastChanged || lastChanged.kind !== "date") return "ancient";
    const changedMs = Date.parse(lastChanged.value);
    const fetchMs = Date.parse(fetchTime);
    if (!Number.isFinite(changedMs) || !Number.isFinite(fetchMs)) {
      return "ancient";
    }
    const ageDays = Math.floor((fetchMs - changedMs) / MS_PER_DAY);
    if (!Number.isFinite(ageDays)) return "ancient";
    if (ageDays <= 30) return "fresh"; // includes negative (future dates)
    if (ageDays <= 180) return "quiet";
    if (ageDays <= 365) return "stale";
    return "ancient";
  } catch {
    return "ancient";
  }
}

/** Tier lookup for Light_Level and Dust_Level. */
export function tierToLightAndDust(tier: StalenessTier): {
  lightLevel: number;
  dustLevel: DustLevel;
} {
  switch (tier) {
    case "fresh":
      return { lightLevel: 1.0, dustLevel: "none" };
    case "quiet":
      return { lightLevel: 0.7, dustLevel: "light" };
    case "stale":
      return { lightLevel: 0.4, dustLevel: "heavy" };
    case "ancient":
    default:
      return { lightLevel: 0.1, dustLevel: "dust-sheets" };
  }
}

export const ROOM_OBJECT_CAP = 25;

/** Top-level folder of a path, or "" (Root_Bucket) when it has no `/`. */
export function topLevelFolder(path: string): string {
  const slash = path.indexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}
const PROBLEM_COLOUR = "#d2412f" as const;
const MAX_TEXT = 200;

function limitText(text: string): string {
  return text.length <= MAX_TEXT ? text : text.slice(0, MAX_TEXT);
}

function repoRootUrl(snapshot: RepoSnapshot): string {
  return `https://github.com/${snapshot.repoRef.owner}/${snapshot.repoRef.repo}`;
}

/** encodeURIComponent that never throws: lone surrogates become U+FFFD first. */
export function safeEncode(segment: string): string {
  const wellFormed = segment.replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    "\uFFFD",
  );
  return encodeURIComponent(wellFormed);
}

/** Percent-encodes each `/`-separated segment, keeping the separators. */
export function encodePath(path: string): string {
  return path.split("/").map(safeEncode).join("/");
}

type LinkSpec =
  | { kind: "root" }
  | { kind: "room"; folder: string }
  | { kind: "ghost"; path: string; line: number }
  | { kind: "alcove"; spec: string }
  | { kind: "portrait"; file: string }
  | { kind: "clock"; hook: string };

/**
 * Builds a GitHub Link_Target. Each path segment, each default-branch segment
 * and the spec name are percent-encoded; `/` separators stay literal.
 */
function githubUrl(snapshot: RepoSnapshot, spec: LinkSpec): string {
  const base = repoRootUrl(snapshot);
  const branch = encodePath(snapshot.defaultBranch);
  switch (spec.kind) {
    case "root":
      return base;
    case "room":
      return spec.folder === ""
        ? `${base}/tree/${branch}`
        : `${base}/tree/${branch}/${encodePath(spec.folder)}`;
    case "ghost":
      return `${base}/blob/${branch}/${encodePath(spec.path)}#L${spec.line}`;
    case "alcove":
      return `${base}/tree/${branch}/.kiro/specs/${safeEncode(spec.spec)}`;
    case "portrait":
      return `${base}/blob/${branch}/.kiro/steering/${encodePath(spec.file)}`;
    case "clock":
      return `${base}/blob/${branch}/.kiro/hooks/${encodePath(spec.hook)}`;
  }
}

/**
 * Picks the Last_Changed shared by a group of blobs. Entries of one folder
 * share one value; if they differ, the newest valid date wins so the result
 * does not depend on entry order. No valid date gives `ancient`.
 */
function sharedLastChanged(group: readonly { lastChanged: LastChanged }[]): LastChanged {
  let best: { ms: number; value: string } | undefined;
  for (const { lastChanged } of group) {
    if (!lastChanged || lastChanged.kind !== "date") continue;
    const ms = Date.parse(lastChanged.value);
    if (!Number.isFinite(ms)) continue;
    if (best === undefined || ms > best.ms) best = { ms, value: lastChanged.value };
  }
  return best ? { kind: "date", value: best.value } : { kind: "ancient" };
}

function plural(n: number, singular: string, pluralForm: string): string {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}

/**
 * Builds the Grand_Hall (when the Root_Bucket has a blob) and one Room per
 * selected folder, plus the Room report entries and the one summary entry for
 * folders that are not shown. Entries are unsorted. Room entries link to the
 * folder tree (repo tree for the Grand Hall); the summary entry links to the
 * repo root.
 */
export function buildRooms(snapshot: RepoSnapshot): {
  rooms: Room[];
  roomEntries: ReportEntry[];
  summaryEntries: ReportEntry[];
} {
  const selected = selectFolders(snapshot.entries);
  const selectedSet = new Set(selected);
  const groups = new Map<string, { size: number; lastChanged: LastChanged }[]>();
  groups.set("", []);
  const unselectedFolders = new Set<string>();
  let unselectedFiles = 0;

  for (const entry of snapshot.entries) {
    if (entry.type !== "blob") continue;
    const slash = entry.path.indexOf("/");
    const folder = slash < 0 ? "" : entry.path.slice(0, slash);
    if (folder !== "" && !selectedSet.has(folder)) {
      unselectedFolders.add(folder);
      unselectedFiles += 1;
      continue;
    }
    let group = groups.get(folder);
    if (!group) {
      group = [];
      groups.set(folder, group);
    }
    group.push({ size: entry.size ?? 0, lastChanged: entry.lastChanged });
  }

  const order: string[] = [];
  if ((groups.get("") ?? []).length > 0) order.push("");
  order.push(...selected);

  const rooms: Room[] = [];
  const roomEntries: ReportEntry[] = [];
  const rootLink = githubUrl(snapshot, { kind: "root" });

  for (const folder of order) {
    const group = groups.get(folder) ?? [];
    const lastChanged = sharedLastChanged(group);
    const tier = classifyStaleness(lastChanged, snapshot.fetchTime);
    const { lightLevel, dustLevel } = tierToLightAndDust(tier);
    const fileCount = group.length;
    const label = folder === "" ? "Grand Hall" : folder;
    const room: Room = {
      folder,
      label,
      tier,
      lightLevel,
      dustLevel,
      fileCount,
      totalSize: group.reduce((sum, g) => sum + g.size, 0),
      hiddenFileCount: Math.max(0, fileCount - ROOM_OBJECT_CAP),
      subjectId: `room:${folder}`,
    };
    rooms.push(room);

    if (tier === "quiet" || tier === "stale" || tier === "ancient") {
      const days = tier === "quiet" ? 30 : tier === "stale" ? 180 : 365;
      const where = folder === "" ? "the Grand Hall" : `${folder}/`;
      const files = plural(fileCount, "file", "files");
      const text =
        lastChanged.kind === "ancient"
          ? `${files} with no known change date in ${where}`
          : `${files} untouched for ${days}+ days in ${where}`;
      const severity = tier === "quiet" ? "info" : "problem";
      roomEntries.push({
        id: `room:${folder}`,
        severity,
        signalColour: severity === "problem" ? PROBLEM_COLOUR : null,
        category: "room",
        subject: folder,
        text: limitText(text),
        linkTarget: githubUrl(snapshot, { kind: "room", folder }),
        subjectIds: [room.subjectId],
      });
    }
  }

  const summaryEntries: ReportEntry[] = [];
  if (unselectedFolders.size > 0) {
    summaryEntries.push({
      id: "room:summary:unselected-folders",
      severity: "info",
      signalColour: null,
      category: "room",
      subject: "unselected folders",
      text: limitText(
        `${plural(unselectedFolders.size, "folder", "folders")} and ${plural(unselectedFiles, "file", "files")} not shown`,
      ),
      linkTarget: rootLink,
      subjectIds: [],
    });
  }

  return { rooms, roomEntries, summaryEntries };
}

const GHOST_CAP = 5;

function kindsText(kinds: readonly ("FIXME" | "TODO")[], count: number): string {
  if (kinds.length === 1) {
    return count === 1 ? kinds[0] : `${kinds[0]}s`;
  }
  return "FIXME and TODO markers";
}

/**
 * Builds Ghosts from todoMarkers: groups by path, drops markers on paths that
 * are not blob entries, assigns files to a Room by top-level folder, creates
 * none when the folder has no Room, and keeps at most 5 per Room (highest
 * markerCount, then path ascending). Entries are unsorted. Ghost entries link
 * to the file at the first marker line, the overflow entry to the Room folder,
 * and the unreachable-markers summary to the repo root.
 */
export function buildGhosts(
  snapshot: RepoSnapshot,
  rooms: readonly Room[],
): { ghosts: Ghost[]; ghostEntries: ReportEntry[]; summaryEntries: ReportEntry[] } {
  const blobPaths = new Set<string>();
  for (const entry of snapshot.entries) {
    if (entry.type === "blob") blobPaths.add(entry.path);
  }
  const roomFolders = new Set(rooms.map((r) => r.folder));

  const byPath = new Map<string, TodoMarker[]>();
  for (const marker of snapshot.todoMarkers) {
    if (!blobPaths.has(marker.path)) continue;
    let list = byPath.get(marker.path);
    if (!list) {
      list = [];
      byPath.set(marker.path, list);
    }
    list.push(marker);
  }

  const perRoom = new Map<string, Ghost[]>();
  let unreachableMarkers = 0;
  let unreachableFiles = 0;

  for (const [path, markers] of byPath) {
    const slash = path.indexOf("/");
    const folder = slash < 0 ? "" : path.slice(0, slash);
    if (!roomFolders.has(folder)) {
      unreachableMarkers += markers.length;
      unreachableFiles += 1;
      continue;
    }
    let first = markers[0];
    for (const m of markers) {
      if (m.line < first.line || (m.line === first.line && m.text < first.text)) first = m;
    }
    const kinds: Array<"FIXME" | "TODO"> = [];
    if (markers.some((m) => m.kind === "FIXME")) kinds.push("FIXME");
    if (markers.some((m) => m.kind === "TODO")) kinds.push("TODO");
    const ghost: Ghost = {
      roomFolder: folder,
      path,
      markerCount: markers.length,
      kinds,
      firstMarkerText: first.text,
      firstMarkerLine: first.line,
      signalColour: PROBLEM_COLOUR,
      subjectId: `ghost:${path}`,
    };
    let list = perRoom.get(folder);
    if (!list) {
      list = [];
      perRoom.set(folder, list);
    }
    list.push(ghost);
  }

  const rootLink = githubUrl(snapshot, { kind: "root" });
  const ghosts: Ghost[] = [];
  const ghostEntries: ReportEntry[] = [];
  const summaryEntries: ReportEntry[] = [];

  for (const room of rooms) {
    const list = perRoom.get(room.folder);
    if (!list) continue;
    list.sort(
      (a, b) =>
        b.markerCount - a.markerCount || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    );
    const kept = list.slice(0, GHOST_CAP);
    ghosts.push(...kept);
    for (const g of kept) {
      ghostEntries.push({
        id: `ghost:${g.path}`,
        severity: "problem",
        signalColour: PROBLEM_COLOUR,
        category: "ghost",
        subject: g.path,
        text: limitText(`${g.markerCount} ${kindsText(g.kinds, g.markerCount)} in ${g.path}`),
        linkTarget: githubUrl(snapshot, {
          kind: "ghost",
          path: g.path,
          line: g.firstMarkerLine,
        }),
        subjectIds: [g.subjectId],
      });
    }
    const hidden = list.length - kept.length;
    if (hidden > 0) {
      summaryEntries.push({
        id: `ghost-overflow:${room.folder}`,
        severity: "problem",
        signalColour: PROBLEM_COLOUR,
        category: "ghost",
        subject: room.folder,
        text: limitText(`+${hidden} more haunted files in ${room.label}`),
        linkTarget: githubUrl(snapshot, { kind: "room", folder: room.folder }),
        subjectIds: [room.subjectId],
      });
    }
  }

  if (unreachableMarkers > 0) {
    summaryEntries.push({
      id: "ghost-summary:unreachable",
      severity: "info",
      signalColour: null,
      category: "ghost",
      subject: "unshown markers",
      text: limitText(
        `${plural(unreachableMarkers, "marker", "markers")} in ${plural(unreachableFiles, "file", "files")} not shown`,
      ),
      linkTarget: rootLink,
      subjectIds: [],
    });
  }

  return { ghosts, ghostEntries, summaryEntries };
}

const CANDLE_CAP = 24;
const LIT_COLOUR = "#8fa173" as const;
const OPEN_COLOUR = "#f2c46b" as const;

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const RULE_CAP = 3;
const BOARDED_WING_SUBJECT_ID = "boarded-wing";

/**
 * Returns the lines of a Markdown text that are outside front matter and
 * fenced code blocks.
 */
function proseLines(text: string): string[] {
  const lines = (typeof text === "string" ? text : "").split(/\r\n|\r|\n/);
  let i = 0;
  if (lines.length > 0 && lines[0].trim() === "---") {
    let end = -1;
    for (let j = 1; j < lines.length; j++) {
      if (lines[j].trim() === "---") {
        end = j;
        break;
      }
    }
    if (end >= 0) i = end + 1;
  }
  const out: string[] = [];
  let fence: string | null = null;
  for (; i < lines.length; i++) {
    const line = lines[i];
    const m = /^\s*(```+|~~~+)/.exec(line);
    if (m) {
      const marker = m[1][0];
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
      continue;
    }
    if (fence === null) out.push(line);
  }
  return out;
}

function buildPortrait(fileName: string, text: string): Portrait {
  const lines = proseLines(text);
  let title = fileName.replace(/\.md$/, "");
  for (const line of lines) {
    const m = /^#[ \t]+(.*)$/.exec(line);
    if (m) {
      const heading = m[1].replace(/[ \t]+#+[ \t]*$/, "").trim();
      if (heading !== "") {
        title = heading;
        break;
      }
    }
  }
  const rules: string[] = [];
  let ruleCount = 0;
  for (const line of lines) {
    const m = /^\s*[-*+] (.*)$/.exec(line);
    if (!m) continue;
    ruleCount += 1;
    if (rules.length < RULE_CAP) rules.push(m[1].trim().slice(0, MAX_TEXT));
  }
  return { fileName, title, rules, ruleCount, subjectId: `portrait:${fileName}` };
}

/**
 * Builds the Spec_Wing: Alcoves (with Candles), Portraits and Clocks, or the
 * boarded state when there is no .kiro folder. Entries are unsorted. Alcove
 * entries link to the spec folder, Portrait and Clock entries to their files,
 * and the boarded-wing entry to the repo root.
 */
export function buildSpecWing(snapshot: RepoSnapshot): {
  specWing: SpecWing;
  entries: ReportEntry[];
} {
  const kiro = snapshot.kiroFiles;
  if (kiro === null) {
    return {
      specWing: { kind: "boarded" },
      entries: [
        {
          id: "boarded-wing:no-kiro",
          severity: "info",
          signalColour: null,
          category: "boarded-wing",
          subject: "no .kiro folder",
          text: "This repo has no .kiro folder and could use Kiro",
          linkTarget: githubUrl(snapshot, { kind: "root" }),
          subjectIds: [BOARDED_WING_SUBJECT_ID],
        },
      ],
    };
  }

  const alcoves: Alcove[] = [];
  const entries: ReportEntry[] = [];
  const specNames = Object.keys(kiro.specs ?? {}).sort(compareCodeUnits);

  for (const specName of specNames) {
    const tasksMd = kiro.specs[specName]?.tasksMd;
    const subjectId = `alcove:${specName}`;
    const base = { category: "alcove", subject: specName,
      linkTarget: githubUrl(snapshot, { kind: "alcove", spec: specName }),
    } as const;

    if (typeof tasksMd !== "string") {
      alcoves.push({
        specName,
        state: "unlit",
        done: 0,
        open: 0,
        total: 0,
        hiddenTaskCount: 0,
        candles: [],
        subjectId,
      });
      entries.push({
        ...base,
        id: `alcove-unlit:${specName}`,
        severity: "info",
        signalColour: null,
        text: limitText(`${specName}: tasks.md is missing`),
        subjectIds: [subjectId],
      });
      continue;
    }

    const { done, open, total } = countTasks(tasksMd);
    const taskLines = extractTaskLines(tasksMd);
    const candles: Candle[] = taskLines.slice(0, CANDLE_CAP).map((t, i) => ({
      taskText: t.text.trim().slice(0, MAX_TEXT),
      state: t.done ? "lit" : "open",
      signalColour: t.done ? LIT_COLOUR : OPEN_COLOUR,
      subjectId: `candle:${specName}:${i}`,
    }));
    const hiddenTaskCount = Math.max(0, total - CANDLE_CAP);

    if (total === 0) {
      alcoves.push({
        specName,
        state: "empty",
        done,
        open,
        total,
        hiddenTaskCount: 0,
        candles: [],
        subjectId,
      });
      entries.push({
        ...base,
        id: `alcove-empty:${specName}`,
        severity: "info",
        signalColour: null,
        text: limitText(`${specName}: tasks.md lists no tasks`),
        subjectIds: [subjectId],
      });
      continue;
    }

    alcoves.push({
      specName,
      state: "active",
      done,
      open,
      total,
      hiddenTaskCount,
      candles,
      subjectId,
    });
    const complete = done === total;
    entries.push({
      ...base,
      id: `alcove:${specName}`,
      severity: complete ? "done" : "in-progress",
      signalColour: complete ? LIT_COLOUR : OPEN_COLOUR,
      text: limitText(`${specName}: ${done} of ${total} tasks done`),
      subjectIds: [subjectId, ...candles.map((c) => c.subjectId)],
    });
    if (hiddenTaskCount > 0) {
      entries.push({
        ...base,
        id: `alcove-overflow:${specName}`,
        severity: "info",
        signalColour: null,
        text: limitText(`+${hiddenTaskCount} more tasks in ${specName}`),
        subjectIds: [subjectId],
      });
    }
  }

  const portraits: Portrait[] = Object.keys(kiro.steering ?? {})
    .sort(compareCodeUnits)
    .map((name) => buildPortrait(name, kiro.steering[name]));
  for (const p of portraits) {
    entries.push({
      id: `portrait:${p.fileName}`,
      severity: "info",
      signalColour: null,
      category: "portrait",
      subject: p.fileName,
      text: limitText(`${p.title}: ${plural(p.ruleCount, "rule", "rules")}`),
      linkTarget: githubUrl(snapshot, { kind: "portrait", file: p.fileName }),
      subjectIds: [p.subjectId],
    });
  }

  const hookNames = Array.from(new Set(kiro.hookNames ?? [])).sort(compareCodeUnits);
  const clocks: Clock[] = hookNames.map((hookName) => ({
    hookName,
    subjectId: `clock:${hookName}`,
  }));
  for (const c of clocks) {
    entries.push({
      id: `clock:${c.hookName}`,
      severity: "info",
      signalColour: null,
      category: "clock",
      subject: c.hookName,
      text: limitText(`Hook: ${c.hookName}`),
      linkTarget: githubUrl(snapshot, { kind: "clock", hook: c.hookName }),
      subjectIds: [c.subjectId],
    });
  }

  return {
    specWing: { kind: "lit", alcoves, portraits, clocks },
    entries,
  };
}

const SEVERITY_ORDER = { problem: 0, "in-progress": 1, done: 2, info: 3 } as const;
const CATEGORY_ORDER = {
  room: 0,
  ghost: 1,
  alcove: 2,
  portrait: 3,
  clock: 4,
  "boarded-wing": 5,
} as const;
const SEVERITY_COLOUR = {
  problem: "#d2412f",
  "in-progress": "#f2c46b",
  done: "#8fa173",
  info: null,
} as const;

/** Removes score-like phrasing and bare decimals, then bounds the length. */
function sanitiseText(text: string): string {
  const cleaned = text
    .replace(/staleness score/gi, "age")
    .replace(/(?<![\w.])\d+\.\d+(?![\w.])/g, (m) => m.replace(".", " point "));
  return limitText(cleaned);
}

/**
 * Concatenates all entries, backfills an info entry for any notable subject
 * no entry explains, assigns unique ids, sets colours from severity, bounds
 * the text, and sorts by severity, category, then subject (code-unit order).
 * Ids are `${category}:${encodeURIComponent(subject)}` with a `#n` suffix for
 * repeats; `:` and `#` are percent-encoded in the subject, so ids cannot collide.
 */
export function buildReport(
  snapshot: RepoSnapshot,
  rooms: readonly Room[],
  ghosts: readonly Ghost[],
  specWing: SpecWing,
  entryGroups: readonly (readonly ReportEntry[])[],
): ReportEntry[] {
  const all: ReportEntry[] = entryGroups.flat().map((e) => ({
    ...e,
    subjectIds: [...e.subjectIds],
  }));

  const covered = new Set<string>();
  for (const e of all) for (const id of e.subjectIds) covered.add(id);
  const rootLink = githubUrl(snapshot, { kind: "root" });
  const backfill = (
    id: string,
    category: ReportEntry["category"],
    subject: string,
    text: string,
    linkTarget: string,
  ): void => {
    if (covered.has(id)) return;
    covered.add(id);
    all.push({
      id: "",
      severity: "info",
      signalColour: null,
      category,
      subject,
      text,
      linkTarget,
      subjectIds: [id],
    });
  };

  for (const r of rooms) {
    if (r.dustLevel !== "none" || r.lightLevel < 1) {
      backfill(r.subjectId, "room", r.folder, `${r.label} is dim or dusty`,
        githubUrl(snapshot, { kind: "room", folder: r.folder }));
    }
  }
  for (const g of ghosts) {
    backfill(g.subjectId, "ghost", g.path, `Markers in ${g.path}`,
      githubUrl(snapshot, { kind: "ghost", path: g.path, line: g.firstMarkerLine }));
  }
  if (specWing.kind === "boarded") {
    backfill(BOARDED_WING_SUBJECT_ID, "boarded-wing", "no .kiro folder",
      "This repo has no .kiro folder and could use Kiro", rootLink);
  } else {
    for (const a of specWing.alcoves) {
      backfill(a.subjectId, "alcove", a.specName, `Spec ${a.specName}`,
        githubUrl(snapshot, { kind: "alcove", spec: a.specName }));
      for (const c of a.candles) {
        backfill(c.subjectId, "alcove", a.specName, `Task in ${a.specName}`,
          githubUrl(snapshot, { kind: "alcove", spec: a.specName }));
      }
    }
    for (const p of specWing.portraits) {
      backfill(p.subjectId, "portrait", p.fileName, `Steering file ${p.fileName}`,
        githubUrl(snapshot, { kind: "portrait", file: p.fileName }));
    }
    for (const c of specWing.clocks) {
      backfill(c.subjectId, "clock", c.hookName, `Hook: ${c.hookName}`,
        githubUrl(snapshot, { kind: "clock", hook: c.hookName }));
    }
  }

  for (const e of all) {
    e.signalColour = SEVERITY_COLOUR[e.severity];
    e.text = sanitiseText(e.text);
  }

  all.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] ||
      compareCodeUnits(a.subject, b.subject) ||
      compareCodeUnits(a.text, b.text) ||
      compareCodeUnits(a.linkTarget, b.linkTarget) ||
      compareCodeUnits(a.subjectIds.join("\n"), b.subjectIds.join("\n")),
  );

  const seen = new Map<string, number>();
  for (const e of all) {
    const base = `${e.category}:${safeEncode(e.subject)}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    e.id = n === 0 ? base : `${base}#${n}`;
  }
  return all;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Returns a fresh, well-formed copy of a possibly malformed snapshot. Bad
 * entries and markers are dropped, non-finite numbers and non-strings are
 * replaced with safe defaults, and a missing `kiroFiles` counts as `null`.
 * The input is only read, never modified, and the copy shares no objects with it.
 */
function normaliseSnapshot(input: unknown): RepoSnapshot {
  const s: Record<string, unknown> = isRecord(input) ? input : {};
  const ref: Record<string, unknown> = isRecord(s.repoRef) ? s.repoRef : {};

  const entries: RepoSnapshot["entries"] = [];
  if (Array.isArray(s.entries)) {
    for (const raw of s.entries as unknown[]) {
      if (!isRecord(raw) || typeof raw.path !== "string") continue;
      if (raw.type !== "blob" && raw.type !== "tree") continue;
      const lc = raw.lastChanged;
      const lastChanged: LastChanged =
        isRecord(lc) && lc.kind === "date" && typeof lc.value === "string"
          ? { kind: "date", value: lc.value }
          : { kind: "ancient" };
      const entry: RepoSnapshot["entries"][number] = {
        path: raw.path,
        type: raw.type,
        lastChanged,
      };
      if (typeof raw.size === "number" && Number.isFinite(raw.size)) entry.size = raw.size;
      entries.push(entry);
    }
  }

  const todoMarkers: TodoMarker[] = [];
  if (Array.isArray(s.todoMarkers)) {
    for (const raw of s.todoMarkers as unknown[]) {
      if (!isRecord(raw) || typeof raw.path !== "string") continue;
      if (raw.kind !== "TODO" && raw.kind !== "FIXME") continue;
      todoMarkers.push({
        path: raw.path,
        kind: raw.kind,
        line: typeof raw.line === "number" && Number.isFinite(raw.line) ? raw.line : 0,
        text: str(raw.text),
      });
    }
  }

  let kiroFiles: RepoSnapshot["kiroFiles"] = null;
  if (isRecord(s.kiroFiles)) {
    const k = s.kiroFiles;
    const specs: Record<string, { tasksMd?: string }> = Object.create(null);
    if (isRecord(k.specs)) {
      for (const name of Object.keys(k.specs)) {
        const spec = k.specs[name];
        specs[name] =
          isRecord(spec) && typeof spec.tasksMd === "string" ? { tasksMd: spec.tasksMd } : {};
      }
    }
    const steering: Record<string, string> = Object.create(null);
    if (isRecord(k.steering)) {
      for (const name of Object.keys(k.steering)) steering[name] = str(k.steering[name]);
    }
    const hookNames = Array.isArray(k.hookNames)
      ? (k.hookNames as unknown[]).filter((h): h is string => typeof h === "string")
      : [];
    kiroFiles = { specs, steering, hookNames };
  }

  return {
    repoRef: { owner: str(ref.owner), repo: str(ref.repo) },
    defaultBranch: str(s.defaultBranch),
    fetchTime: str(s.fetchTime),
    truncated: s.truncated === true,
    entries,
    kiroFiles,
    todoMarkers,
  };
}

/**
 * Builds the HauntingModel from a RepoSnapshot. Pure and total.
 *
 * Deterministic orders, independent of the order of `entries` and
 * `todoMarkers`:
 * - rooms: Grand Hall first, then selected folders in selector order (blob
 *   count descending, name ascending).
 * - ghosts: grouped by room in that order, each room's ghosts by markerCount
 *   descending then path ascending.
 * - specWing: alcoves, portraits and clocks each by name ascending.
 * - report: severity (problem, in-progress, done, info), then category, then
 *   subject ascending, with remaining ties broken by text, link and subjectIds.
 *
 * The input is normalised into a private copy first, so it is never mutated
 * and malformed values cannot throw. If anything unexpected still throws, an
 * empty boarded model is returned as a last-resort safety net.
 */
export function buildHauntingModel(snapshot: RepoSnapshot): HauntingModel {
  try {
    return assembleModel(normaliseSnapshot(snapshot));
  } catch {
    return { rooms: [], ghosts: [], specWing: { kind: "boarded" }, report: [] };
  }
}

function assembleModel(snapshot: RepoSnapshot): HauntingModel {
  const { rooms, roomEntries, summaryEntries } = buildRooms(snapshot);
  const ghostResult = buildGhosts(snapshot, rooms);
  const wing = buildSpecWing(snapshot);
  return {
    rooms,
    ghosts: ghostResult.ghosts,
    specWing: wing.specWing,
    report: buildReport(snapshot, rooms, ghostResult.ghosts, wing.specWing, [
      roomEntries,
      summaryEntries,
      ghostResult.ghostEntries,
      ghostResult.summaryEntries,
      wing.entries,
    ]),
  };
}