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

// ---------------------------------------------------------------------------
// Haunting model (output of buildHauntingModel). Pure facts: JSON-safe, no
// layout fields (position, size, mesh, camera).
// ---------------------------------------------------------------------------

export type StalenessTier = "fresh" | "quiet" | "stale" | "ancient";
export type DustLevel = "none" | "light" | "heavy" | "dust-sheets";
export type Severity = "problem" | "in-progress" | "done" | "info";
export type SignalColour = "#d2412f" | "#f2c46b" | "#8fa173" | null;

export interface Room {
  folder: string; // "" for the Grand Hall
  label: string; // "Grand Hall" for the Grand Hall, else the folder name
  tier: StalenessTier;
  lightLevel: number; // 1.0 | 0.7 | 0.4 | 0.1
  dustLevel: DustLevel;
  fileCount: number;
  totalSize: number; // bytes
  hiddenFileCount: number;
  subjectId: string;
}

export interface Ghost {
  roomFolder: string;
  path: string;
  markerCount: number;
  kinds: Array<"FIXME" | "TODO">; // FIXME before TODO, each at most once
  firstMarkerText: string;
  firstMarkerLine: number;
  signalColour: "#d2412f";
  subjectId: string;
}

export type AlcoveState = "active" | "empty" | "unlit";

export interface Candle {
  taskText: string;
  state: "lit" | "open";
  signalColour: "#8fa173" | "#f2c46b";
  subjectId: string;
}

export interface Alcove {
  specName: string;
  state: AlcoveState;
  done: number;
  open: number;
  total: number;
  hiddenTaskCount: number;
  candles: Candle[];
  subjectId: string;
}

export interface Portrait {
  fileName: string;
  title: string;
  rules: string[]; // at most Rule_Cap (3)
  ruleCount: number;
  subjectId: string;
}

export interface Clock {
  hookName: string;
  subjectId: string;
}

export type SpecWing =
  | { kind: "boarded" }
  | {
      kind: "lit";
      alcoves: Alcove[];
      portraits: Portrait[];
      clocks: Clock[];
    };

export interface ReportEntry {
  id: string;
  severity: Severity;
  signalColour: SignalColour;
  category: "room" | "ghost" | "alcove" | "portrait" | "clock" | "boarded-wing";
  subject: string; // sort key within a severity+category group
  text: string; // plain language, <= 200 chars
  linkTarget: string; // https://github.com/...
  subjectIds: string[];
}

export interface HauntingModel {
  rooms: Room[];
  ghosts: Ghost[];
  specWing: SpecWing;
  report: ReportEntry[];
}

// ---------------------------------------------------------------------------
// Manor plan (output of buildManorPlan). JSON-safe: only strings, finite
// numbers, booleans, arrays and plain objects. Units are World_Units.
// ---------------------------------------------------------------------------

export interface Box {
  x: number;
  y: number;
  z: number; // minimum corner
  width: number;
  height: number;
  depth: number;
}

export interface Door {
  id: string;
  roomId: string; // id of the Room_Box or Wing_Box this Door serves
  opensInto: string; // id of a Corridor_Box or of the Hall_Box
  position: { x: number; y: number; z: number };
  width: number; // Door_Width
  boarded: boolean;
}

export interface Staircase {
  id: string;
  footprint: Box;
  start: { x: number; y: number; z: number };
  end: { x: number; y: number; z: number };
  landingIds: string[]; // Corridor_Box ids, one per Floor above 0
}

export type PlacementKind =
  | "room"
  | "hall"
  | "wing"
  | "alcove"
  | "file"
  | "ghost"
  | "candle"
  | "portrait"
  | "clock"
  | "boarded-wing";

export interface Viewpoint {
  position: { x: number; y: number; z: number };
  lookAt: { x: number; y: number; z: number };
}

export type FileObjectKind = "bookshelf" | "desk" | "chest";

export interface ObjectSlot {
  x: number;
  z: number;
  width: number;
  depth: number;
  rotationY: number;
  height: number;
}

export interface Placement {
  id: string; // unique within the ManorPlan, layout-local key
  kind: PlacementKind;
  subjectId: string | null; // Subject_Id from the HauntingModel, or null
  reportEntryId: string | null; // id of a HauntingModel ReportEntry, or null
  box?: Box; // room / hall / wing / alcove / boarded-wing
  slot?: ObjectSlot; // file
  position?: { x: number; y: number; z: number }; // ghost / candle / portrait / clock
  viewpoint: Viewpoint;
}

export interface FileObject extends Placement {
  kind: "file";
  path: string;
  size: number;
  fileKind: FileObjectKind;
  linkTarget: string;
  slot: ObjectSlot;
}

export interface ManorPlan {
  repoRef: { owner: string; repo: string };
  defaultBranch: string;
  hauntingModel: HauntingModel;
  houseBounds: Box;
  roomBoxes: Array<Box & { id: string; floor: number }>;
  hallBox: Box & { id: string };
  wingBox: Box & { id: string };
  corridorBoxes: Array<
    Box & { id: string; connects: string[]; isLanding: boolean; floor: number }
  >;
  staircase: Staircase;
  alcoveBoxes: Array<Box & { id: string }>;
  doors: Door[];
  placements: Placement[]; // includes FileObject values for kind "file"
}
