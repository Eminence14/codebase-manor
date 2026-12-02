# Design Document

## Overview

Haunting rules are the second pure stage of the Codebase Manor pipeline. They take the `RepoSnapshot` produced by repo-ingestion and turn it into a `HauntingModel`: every room, ghost, alcove, candle, portrait, clock, and the plain-language haunting report that explains all of them. Nothing in this feature touches React, three.js, the DOM, or `fetch`. It is one function, `buildHauntingModel`, in `src/core/hauntings.ts`, callable from a Node test runner with no stubs, so fast-check can run each property hundreds of times.

The feature exists to enforce the steering rule in `spooky-but-readable.md`: *"Every spooky effect must map to a real repo fact and must appear in the haunting report. If an effect has no data behind it, remove it."* That sentence is not just a design goal here, it is a correctness property (Property 23, the rule-of-meaning property) that fast-check checks directly against the model's own `subjectIds`.

Layout — where a room sits in 3D space, how big it is, where its props go — belongs to the later `manor-generator` spec and `src/core/layout.ts`. This design produces no position, size, mesh, or camera data; `HauntingModel` is pure fact, and `plan.ts` (also out of scope here) will later combine it with layout into a `ManorPlan`.

### Relationship to repo-ingestion

This design builds directly on `.kiro/specs/repo-ingestion/design.md`:

- `RepoSnapshot`, `FileEntry`, `LastChanged`, `KiroFiles`, `TodoMarker`, `RepoRef` are consumed as already defined in `src/core/types.ts` (repo-ingestion design, "Components and Interfaces" section). Neither `src/core/types.ts` nor `src/core/kiro.ts` exist in the repository yet — this design assumes the shapes repo-ingestion specifies and extends them.
- `selectFolders` (`Folder_Selector`, `src/core/staleness.ts`) is reused as-is to determine which folders get Rooms. This feature does not re-select folders; it takes the `Selected_Folders` output as given.
- `countTasks` (`Task_Counter`, `src/core/kiro.ts`) is reused for Alcove totals, with an extension — see "Resolving the Task_Counter question" below.

## Resolving the Task_Counter question

Requirements 6.2–6.3 need two different things from tasks.md text: aggregate counts (`done`, `open`, `total` — what `countTasks` already returns) and one ordered record per checkbox line (its text and lit/open state — what Candles need). `countTasks`, as specified by repo-ingestion, returns only the aggregate.

**Decision: extend `countTasks` in place rather than add a second, separately-tested helper.**

`countTasks` keeps its existing signature and return shape (`{ done, open, total }`) so repo-ingestion's own Property 13/14/15 tests and call sites are untouched. It gains a second, optional export in the same file:

```ts
// src/core/kiro.ts (extended, not duplicated)
export interface TaskLine {
  text: string;   // line content after the checkbox, trimmed, truncated to 200 chars
  done: boolean;
}

export function countTasks(text: string): { done: number; open: number; total: number };
export function extractTaskLines(text: string): TaskLine[];
```

`extractTaskLines` is a sibling function in `kiro.ts`, not a rewritten `countTasks`, for three reasons:

1. **No behavior change to a function another spec already property-tests.** Changing `countTasks`'s return shape would ripple into repo-ingestion's `Task_Counter` properties (13–15) and its call site in `ingestionService.ts`, which only wants the aggregate. Adding a sibling avoids any retest of that spec.
2. **One shared line-matching core.** Both functions must agree on exactly which lines count as a checkbox line (the same whitespace/list-marker/`[x]`/`[ ]` rule, the same fenced-code-block exclusion, the same indentation tolerance). To guarantee that agreement, `kiro.ts` factors the actual line-classification logic into one unexported helper, `classifyTaskLines(text): TaskLine[]`, that both `countTasks` and `extractTaskLines` call. `countTasks` is implemented as `classifyTaskLines(text)` reduced to counts; `extractTaskLines` returns the classified lines directly (trimmed/truncated per Requirement 6.6). This means the two functions can never disagree about what counts as a task line — there is exactly one parser.
3. **Single ownership, single file.** `kiro.ts` already owns "`.kiro` files → specs, task counts, steering rules, hooks" per `structure.md`. A per-line extractor for the same text format belongs beside the counter, not in `hauntings.ts`, which must stay focused on assembling the model and must not re-implement markdown line parsing.

`buildHauntingModel` calls `countTasks` for the Alcove's `done`/`open`/`total` and `extractTaskLines` for the ordered `TaskLine[]` it slices into Candles — both operating on the same `tasksMd` string, guaranteed consistent because they share `classifyTaskLines`. This resolves the open question without adding a new test surface over the aggregate behavior repo-ingestion already covers; the only new property surface is `extractTaskLines`'s ordering/text/truncation behavior (Property 16 below).

## Architecture

```mermaid
flowchart TB
    subgraph Input
        Snap["RepoSnapshot\n(from repo-ingestion)"]
    end

    subgraph Core["src/core/ — pure, no fetch/React/DOM"]
        FolderSel["staleness.ts\nselectFolders (reused)"]
        TaskCounter["kiro.ts\ncountTasks (reused)\nextractTaskLines (new sibling)"]
        Classify["hauntings.ts\nclassifyStaleness"]
        Rooms["hauntings.ts\nbuildRooms"]
        Ghosts["hauntings.ts\nbuildGhosts"]
        SpecWing["hauntings.ts\nbuildSpecWing\n(alcoves, portraits, clocks)"]
        Report["hauntings.ts\nbuildReport"]
        Assemble["hauntings.ts\nbuildHauntingModel"]
        Types["types.ts\nHauntingModel, Room, Ghost,\nSpecWing, Alcove, Candle,\nPortrait, Clock, ReportEntry"]
    end

    subgraph Output
        Model["HauntingModel"]
    end

    Snap --> Assemble
    Assemble --> FolderSel
    Assemble --> Rooms
    Rooms --> Classify
    Assemble --> Ghosts
    Assemble --> SpecWing
    SpecWing --> TaskCounter
    Assemble --> Report
    Report --> Model
    Rooms --> Model
    Ghosts --> Model
    SpecWing --> Model
```

### Why one function

`buildHauntingModel` is the single export consumers (`plan.ts`, and property tests) call. Internally it is decomposed into small, independently testable pure helpers (`classifyStaleness`, `buildRooms`, `buildGhosts`, `buildSpecWing`, `buildReport`), each with a narrow signature, so that:

- The global correctness properties (determinism, never-throws, rule-of-meaning) are checked once against `buildHauntingModel`.
- Narrower properties (e.g. staleness monotonicity, ghost cap ranking) are checked against the specific helper that owns that rule, which keeps counterexamples small and fast to shrink.

### Module layout

| File | Responsibility | Exports |
|---|---|---|
| `src/core/types.ts` | Adds `HauntingModel` and all nested types (extends the repo-ingestion types already there) | `HauntingModel`, `Room`, `Ghost`, `SpecWing`, `Alcove`, `Candle`, `Portrait`, `Clock`, `ReportEntry`, `StalenessTier`, `DustLevel`, `Severity`, `SignalColour` |
| `src/core/hauntings.ts` | Builds the HauntingModel from a RepoSnapshot | `buildHauntingModel`, `classifyStaleness` (exported for direct property testing) |
| `src/core/kiro.ts` | Extended per the Task_Counter decision above | `countTasks` (existing), `extractTaskLines` (new) |
| `src/core/staleness.ts` | Unchanged; reused for `selectFolders` | `selectFolders` (existing) |

`hauntings.ts` imports `selectFolders` from `staleness.ts` and `countTasks`/`extractTaskLines` from `kiro.ts`. It does not import from `src/data/`, `src/scene/`, or `src/ui/`.

## Components and Interfaces

### `src/core/types.ts` additions

```ts
export type StalenessTier = "fresh" | "quiet" | "stale" | "ancient";
export type DustLevel = "none" | "light" | "heavy" | "dust-sheets";
export type Severity = "problem" | "in-progress" | "done" | "info";
export type SignalColour = "#d2412f" | "#f2c46b" | "#8fa173" | null;

export interface Room {
  folder: string;              // "" for the Grand Hall
  label: string;                // "Grand Hall" for the Grand Hall, else the folder name
  tier: StalenessTier;
  lightLevel: number;           // 1.0 | 0.7 | 0.4 | 0.1
  dustLevel: DustLevel;
  fileCount: number;
  totalSize: number;            // bytes
  hiddenFileCount: number;
  subjectId: string;
}

export interface Ghost {
  roomFolder: string;
  path: string;
  markerCount: number;
  kinds: Array<"FIXME" | "TODO">;   // FIXME before TODO, each at most once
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
  rules: string[];      // at most Rule_Cap (3)
  ruleCount: number;
  subjectId: string;
}

export interface Clock {
  hookName: string;
  subjectId: string;
}

export type SpecWing =
  | { kind: "boarded" }
  | { kind: "lit"; alcoves: Alcove[]; portraits: Portrait[]; clocks: Clock[] };

export interface ReportEntry {
  id: string;
  severity: Severity;
  signalColour: SignalColour;
  category: "room" | "ghost" | "alcove" | "portrait" | "clock" | "boarded-wing";
  subject: string;          // the sort key within a severity+category group
  text: string;             // plain language, <= 200 chars
  linkTarget: string;       // https://github.com/...
  subjectIds: string[];
}

export interface HauntingModel {
  rooms: Room[];
  ghosts: Ghost[];
  specWing: SpecWing;
  report: ReportEntry[];
}
```

All fields are plain strings, numbers, booleans, or arrays/objects of those — nothing that fails a JSON round trip (Requirement 1.6), and nothing resembling position, size, mesh, or camera data (Requirement 1.7).

### `src/core/hauntings.ts`

```ts
function classifyStaleness(lastChanged: LastChanged, fetchTime: string): StalenessTier;

function buildHauntingModel(snapshot: RepoSnapshot): HauntingModel;
```

Internal (not exported, listed for clarity of the decomposition described above):

```ts
function tierToLightAndDust(tier: StalenessTier): { lightLevel: number; dustLevel: DustLevel };
function buildRooms(snapshot: RepoSnapshot): { rooms: Room[]; summaryEntries: ReportEntry[] };
function buildGhosts(snapshot: RepoSnapshot, rooms: Room[]): { ghosts: Ghost[]; summaryEntries: ReportEntry[] };
function buildSpecWing(snapshot: RepoSnapshot): { specWing: SpecWing; entries: ReportEntry[] };
function buildReport(rooms: Room[], ghosts: Ghost[], specWing: SpecWing, roomEntries: ReportEntry[], ghostEntries: ReportEntry[], wingEntries: ReportEntry[], repoRef: RepoRef, defaultBranch: string): ReportEntry[];
```

**`classifyStaleness`** — Age_Days is computed as `floor((fetchTime - lastChanged) / 86400000)` when `lastChanged.kind === "date"`; unparsable dates and `lastChanged.kind === "ancient"` both map straight to `"ancient"`. A future date (negative Age_Days) maps to `"fresh"`. The four boundaries (0–30, 31–180, 181–365, 366+) come directly from the Glossary's Fresh/Quiet/Stale/Ancient_Tier definitions.

**`buildRooms`** — calls `selectFolders(snapshot.entries)` to get `Selected_Folders` (reused, not reimplemented), builds the Grand_Hall Room first when the Root_Bucket has at least one blob, then one Room per selected folder in selector order. For each Room, `fileCount`/`totalSize` are aggregated from the blob entries under that folder/root in one pass over `entries`, and `tier` comes from `classifyStaleness` applied to the folder's (or root's) shared `lastChanged`. A Top_Level_Folder present in `entries` but absent from `Selected_Folders` contributes to one `info` summary entry (Requirement 4.10) rather than a Room.

**`buildGhosts`** — groups `todoMarkers` by `path`, drops markers whose `path` is not a blob in `entries`, assigns each remaining file to a Room by top-level folder (or the Grand_Hall for root files), and drops files whose folder has no Room (contributing to one `info` summary entry per Requirement 5.9). Within a Room, files are ranked by `markerCount` descending, ties by `path` ascending, and only the top `Ghost_Cap` (5) are kept; the rest produce one `problem` summary entry per Room (Requirement 5.8).

**`buildSpecWing`** — when `snapshot.kiroFiles` is `null`, returns the `boarded` state directly. Otherwise, builds one Alcove per spec name (ascending), calling `countTasks` and `extractTaskLines` on `tasksMd` per the Task_Counter decision above, one Portrait per steering file name (ascending, title/rules extracted per Requirement 7.2–7.5), and one Clock per distinct hook name (ascending).

**`buildReport`** — concatenates all summary/room/ghost/alcove/portrait/clock/boarded-wing entries, assigns each a unique `id` (e.g. `` `${category}:${subject}` ``, which is already unique by construction since `subject` is unique within a category), and sorts by severity (`problem`, `in-progress`, `done`, `info`), then by category in the fixed order Room/Ghost/Alcove/Portrait/Clock/Boarded_Wing, then by `subject` ascending.

### Link construction

`linkTarget` values are built with one small internal helper, `githubUrl(repoRef, defaultBranch, kind, ...)`, that percent-encodes each path segment with `encodeURIComponent` applied per-segment (never to the whole path, so `/` separators survive) and interpolates per the per-category templates in Requirement 10.4–10.8.

## Data Models

`HauntingModel` and its nested types are shown in full above. Key invariants carried into Correctness Properties:

- Every `Room.subjectId`, `Ghost.subjectId`, `Alcove.subjectId`, `Candle.subjectId`, `Portrait.subjectId`, `Clock.subjectId`, and the Boarded_Wing's implicit subject are distinct strings within one `HauntingModel` (Subject_Id uniqueness, Glossary).
- Every `ReportEntry.subjectIds` entry resolves to exactly one real object in the same model (Requirement 9.12).
- Every colour-bearing field in the model is one of the three palette hexes or `null` — never a fourth colour (Requirement 11.4, the steering doc's palette rule).
- `rooms`, `ghosts`, and the Spec_Wing's `alcoves`/`portraits`/`clocks` arrays are always in the deterministic orders described above, independent of the order of `entries` and `todoMarkers` in the input `RepoSnapshot` (Requirement 1.10).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Determinism

*For all* RepoSnapshot values, calling `buildHauntingModel` twice on the same (unmodified) snapshot SHALL produce deeply equal HauntingModel values, with no dependency on the system clock or any random source.

**Validates: Requirements 1.4, 1.9**

### Property 2: Input immutability

*For all* RepoSnapshot values, calling `buildHauntingModel` SHALL leave the input snapshot deeply equal to its state before the call.

**Validates: Requirements 1.5**

### Property 3: HauntingModel is JSON-round-trippable

*For all* RepoSnapshot values, parsing the JSON text produced by serializing the resulting HauntingModel SHALL produce a value deeply equal to the original HauntingModel.

**Validates: Requirements 1.6**

### Property 4: The builder never throws

*For all* RepoSnapshot values, including ones with empty `entries`, `null` `kiroFiles`, empty `todoMarkers`, and malformed `lastChanged` values, `buildHauntingModel` SHALL return a HauntingModel and SHALL complete without throwing.

**Validates: Requirements 1.8**

### Property 5: Reorder-independence

*For any* RepoSnapshot, shuffling the order of its `entries` list and/or its `todoMarkers` list and rebuilding the model SHALL produce a HauntingModel equal to the one built from the original order, except for the relative order of items this document leaves unranked (e.g. Candles beyond stated tie-break rules).

**Validates: Requirements 1.10**

### Property 6: Staleness classification is monotonic in date order

*For any* Fetch_Time and any two Last_Changed dates where the first is not later than the second, `classifyStaleness` applied to the first date SHALL return a Staleness_Tier equal to or staler than the tier for the second date, using the order fresh < quiet < stale < ancient.

**Validates: Requirements 2.8**

### Property 7: Staleness classification is total

*For any* Last_Changed value (including the `ancient` marker and unparsable date strings) and any Fetch_Time (including unparsable strings), `classifyStaleness` SHALL return exactly one of the four Staleness_Tier values and SHALL complete without throwing.

**Validates: Requirements 2.9**

### Property 8: Light and dust levels preserve staleness order

*For any* two Rooms in one HauntingModel, when the first Room has a staler Staleness_Tier than the second, the first Room SHALL have a strictly lower `lightLevel` and a `dustLevel` that is equal or heavier in the order none < light < heavy < dust-sheets, and equal tiers SHALL produce equal `lightLevel` and `dustLevel`.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4**

### Property 9: Room construction matches the selected folders and Grand Hall rule

*For any* RepoSnapshot, the Room list SHALL contain exactly one Room for each Selected_Folder returned by `selectFolders`, in that order, preceded by exactly one Grand_Hall Room if and only if the Root_Bucket contains at least one blob File_Entry, SHALL contain no Room for any other Top_Level_Folder, and SHALL contain at most 13 Rooms in total.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.11**

### Property 10: Room aggregation conserves file counts and sizes

*For any* RepoSnapshot, each Room's `fileCount` SHALL equal the number of blob File_Entry values beneath its folder (or the Root_Bucket for the Grand_Hall), each Room's `totalSize` SHALL equal the sum of those blobs' `size` values (treating a missing `size` as 0), and the sum of `fileCount` over all Rooms plus the number of blob File_Entry values under non-selected Top_Level_Folder values SHALL equal the total number of blob File_Entry values in the snapshot.

**Validates: Requirements 4.6, 4.7, 4.12**

### Property 11: Hidden file counts and the unselected-folder summary are exact

*For any* RepoSnapshot, a Room's `hiddenFileCount` SHALL equal `max(0, fileCount - 25)`, and when at least one Top_Level_Folder is not selected, the HauntingModel SHALL contain exactly one `info` Report_Entry whose stated folder count and file count equal the number of non-selected Top_Level_Folder values and the number of blob entries beneath them.

**Validates: Requirements 4.8, 4.9, 4.10**

### Property 12: Ghost construction reflects marker grouping

*For any* RepoSnapshot, every Ghost SHALL correspond to a distinct blob File_Entry path that has at least one Todo_Marker and whose Top_Level_Folder has a Room, its `markerCount` SHALL equal the number of Todo_Marker values for that path, its `firstMarkerText`/`firstMarkerLine` SHALL equal the `text`/`line` of the Todo_Marker with the lowest `line` for that path, and no Ghost SHALL be created for a path whose folder has no Room.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.6, 5.10, 5.11**

### Property 13: Ghost kinds are ordered and deduplicated

*For any* set of Todo_Marker values for one file, the `kinds` of its Ghost SHALL list each distinct marker kind present at most once, and SHALL list `FIXME` before `TODO` whenever both are present.

**Validates: Requirements 5.5**

### Property 14: Ghost selection keeps the highest marker counts within the cap

*For any* Room with more marked files than the Ghost_Cap (5), the Ghosts kept SHALL be exactly the marked files with the highest `markerCount`, ties broken by `path` ascending, every kept Ghost's `markerCount` SHALL be greater than or equal to every non-kept marked file's `markerCount` in that Room, and the HauntingModel SHALL contain exactly one `problem` Report_Entry for that Room stating the correct count of files not kept.

**Validates: Requirements 5.7, 5.8, 5.12**

### Property 15: Unreachable markers are summarized, not dropped silently

*For any* RepoSnapshot containing Todo_Marker values in files whose Top_Level_Folder has no Room, the HauntingModel SHALL contain exactly one `info` Report_Entry stating the correct count of such markers and such files.

**Validates: Requirements 5.9**

### Property 16: Alcove and Candle construction mirrors tasks.md in order, capped and coloured correctly

*For any* tasks.md text, an Alcove's `done`/`open`/`total` SHALL equal the result of `countTasks` on that text, its Candles SHALL correspond, in document order, to the first Candle_Cap (24) task lines returned by `extractTaskLines` on the same text, each Candle's `state` SHALL be `lit` with colour moss (`#8fa173`) for a done task line and `open` with colour flame gold (`#f2c46b`) for an open one, each Candle's `taskText` SHALL equal that line's text trimmed and truncated to 200 characters, and for Alcoves with `total` at most the Candle_Cap, the number of `lit` Candles plus the number of `open` Candles SHALL equal `total`.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.11, 6.13, 11.5**

### Property 17: Alcove state branches correctly on missing or empty tasks.md

*For any* spec with no `tasksMd` text, its Alcove SHALL have state `unlit`, no Candles, no task counts, and the HauntingModel SHALL contain one `info` Report_Entry naming that spec and its missing tasks.md; *for any* spec with a `tasksMd` text whose `total` is 0, its Alcove SHALL have state `empty`, no Candles, and the HauntingModel SHALL contain one `info` Report_Entry naming that spec and its empty tasks.md; and *for any* spec with a `tasksMd` text with a `total` above 0, its Alcove SHALL have state `active`.

**Validates: Requirements 6.9, 6.10**

### Property 18: Candle cap bookkeeping is exact

*For any* Alcove, the number of Candles plus its `hiddenTaskCount` SHALL equal `total`, the number of Candles SHALL be at most the Candle_Cap (24), `hiddenTaskCount` SHALL be 0 when `total` is at most the Candle_Cap, and when `total` exceeds the Candle_Cap the HauntingModel SHALL contain exactly one `info` Report_Entry stating that spec's name and a hidden-task count equal to `hiddenTaskCount`.

**Validates: Requirements 6.7, 6.8, 6.12**

### Property 19: Portrait construction extracts the right title in order

*For any* RepoSnapshot with Kiro_Files present, the Portrait list SHALL contain exactly one Portrait per steering file name in `kiroFiles.steering`, ordered by file name ascending, and each Portrait's `title` SHALL equal the text of the first level-1 Markdown heading in its steering text outside any front matter or fenced code block, or the file name without its `.md` extension when no such heading exists.

**Validates: Requirements 7.1, 7.2**

### Property 20: Rule extraction is capped, ordered, truncated and bounded

*For any* steering text, the `rules` of its Portrait SHALL equal, in document order, the first Rule_Cap (3) lines that begin (after optional whitespace, outside front matter and fenced code blocks) with `-`, `*` or `+` followed by a space, with the list marker removed, trimmed, and truncated to 200 characters, and `ruleCount` SHALL equal the total number of such lines, with `rules.length` at most Rule_Cap and at most `ruleCount`.

**Validates: Requirements 7.3, 7.4, 7.5, 7.9**

### Property 21: Clock construction is ordered and deduplicated

*For any* RepoSnapshot with Kiro_Files present, the Clock list SHALL contain exactly one Clock per distinct name in `kiroFiles.hookNames`, ordered by name ascending, with no duplicate hook names.

**Validates: Requirements 7.6**

### Property 22: The Spec Wing is boarded if and only if there is no Kiro folder

*For all* RepoSnapshot values, the HauntingModel's Spec_Wing SHALL be in the Boarded_Wing state if and only if `kiroFiles` is `null`, and when boarded, the HauntingModel SHALL contain exactly one `info` Report_Entry stating that the repo has no `.kiro` folder; when not boarded, the Spec_Wing SHALL carry its Alcoves, Portraits and Clocks and no Boarded_Wing Report_Entry SHALL be present.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4**

### Property 23: The rule of meaning — every notable fact is explained in the report

*For all* RepoSnapshot values, every Ghost, every Candle, every Portrait, every Clock, every Room with a `dustLevel` other than `none` or a `lightLevel` below 1.0, and the Boarded_Wing (when present) SHALL have a Subject_Id that appears in the `subjectIds` of at least one Report_Entry in the same HauntingModel.

**Validates: Requirements 9.11**

### Property 24: Report entries correctly claim their own subjects

*For any* Report_Entry built for a Room, Ghost or Alcove, its `subjectIds` SHALL list the Subject_Id of the object(s) it explains, and for an Alcove's Report_Entry specifically, `subjectIds` SHALL include the Subject_Id of every Candle belonging to that Alcove.

**Validates: Requirements 9.9**

### Property 25: Every subjectId reference resolves to a real object

*For all* RepoSnapshot values, every Subject_Id listed in any Report_Entry's `subjectIds` SHALL match exactly one Room, Ghost, Alcove, Candle, Portrait, Clock, or the Boarded_Wing in the same HauntingModel — no dangling references.

**Validates: Requirements 9.12**

### Property 26: Room and Ghost report text states the right facts in plain language

*For any* Room with the Quiet_Tier, the HauntingModel SHALL contain one `info` Report_Entry, and for any Room with the Stale_Tier or Ancient_Tier, one `problem` Report_Entry, whose text states that Room's `fileCount`, the age threshold of its tier (30, 180, or 365 days — or, when its Last_Changed is the `ancient` marker, a statement that no change date is known), and its folder name; and for any Ghost, the HauntingModel SHALL contain one `problem` Report_Entry whose text states its `markerCount`, marker kinds, and file path.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5**

### Property 27: Alcove report text and severity reflect progress

*For any* Alcove with `total` above 0, the HauntingModel SHALL contain one Report_Entry whose text states the spec name, `done`, and `total`, with Severity `in-progress` when `done` is below `total` and Severity `done` when `done` equals `total`.

**Validates: Requirements 9.6, 9.7, 9.8**

### Property 28: Report text stays plain and bounded

*For all* RepoSnapshot values, every Report_Entry's `text` SHALL be at most 200 characters and SHALL NOT contain the phrase "staleness score" or any bare decimal number formatted as a score (e.g. `0.91`).

**Validates: Requirements 9.10**

### Property 29: The report is sorted by severity, then category, then subject, with unique ids

*For all* RepoSnapshot values, the HauntingModel's `report` SHALL be ordered with all `problem` entries first, then `in-progress`, then `done`, then `info`; within equal Severity, entries SHALL be ordered by `category` in the order Room, Ghost, Alcove, Portrait, Clock, Boarded_Wing, and then by `subject` ascending; and every `id` in the report SHALL be unique.

**Validates: Requirements 10.1, 10.2, 10.3, 10.10**

### Property 30: Link targets are built correctly and safely encoded for every category

*For any* RepoRef, default branch, folder, file path, spec name, steering file name, and hook name, the `linkTarget` of a Room/Grand_Hall, Ghost, Alcove, Portrait, Clock, or Boarded_Wing/summary Report_Entry SHALL match the template for its category (tree/blob/commit-anchored URL as specified), SHALL start with `https://github.com/{owner}/{repo}` for the RepoRef in the snapshot, and SHALL have each path segment, branch segment, and spec name percent-encoded while every `/` separator remains literal.

**Validates: Requirements 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.11**

### Property 31: Signal colours follow severity and subject kind exactly

*For any* Report_Entry, its `signalColour` SHALL be wax red (`#d2412f`) when Severity is `problem`, flame gold (`#f2c46b`) when `in-progress`, moss (`#8fa173`) when `done`, and `null` when `info`; and every Ghost's `signalColour` SHALL be wax red (`#d2412f`).

**Validates: Requirements 11.1, 11.2, 11.3, 11.6**

### Property 32: Palette closure — no fourth colour ever appears

*For all* RepoSnapshot values, every colour-bearing field anywhere in the HauntingModel SHALL have a value that is one of wax red (`#d2412f`), flame gold (`#f2c46b`), or moss (`#8fa173`), or `null` when the field permits it — never any other string.

**Validates: Requirements 11.4**

## Error Handling

`buildHauntingModel` has no failure channel: Requirement 1.8 requires it to always return a `HauntingModel`, never throw, and never return an error value, even for snapshots with empty `entries`, `null` `kiroFiles`, no `todoMarkers`, or `LastChanged` values that fail to parse. This mirrors repo-ingestion's own pure functions, which also never throw past their boundary.

Internal "can't happen cleanly" cases degrade to the emptiest correct output rather than erroring:

| Condition | Behavior |
|---|---|
| `lastChanged` or `fetchTime` unparsable as a date | `classifyStaleness` returns `"ancient"` (same rule as repo-ingestion's Staleness_Calculator for consistency) |
| `entries` is empty | No Rooms, no Ghosts; `report` may still contain Spec_Wing-derived entries |
| `todoMarkers` references a path with no matching blob entry | That marker is dropped before grouping (Requirement 5.1) |
| A marked file's Top_Level_Folder has no Room (not selected) | No Ghost for that file; counted into the one `info` summary entry (Requirement 5.9) |
| A spec's `tasksMd` is `undefined` | Alcove state `unlit`, no Candles (Requirement 6.9) |
| `kiroFiles` is `null` | Spec_Wing is the Boarded_Wing; no Alcoves/Portraits/Clocks attempted (Requirement 8.1) |
| A steering text has no level-1 heading | Portrait `title` falls back to the file name minus `.md` (Requirement 7.2) |

Because every branch above produces a defined value instead of throwing or returning an error type, `HauntingModel` callers (`plan.ts`, and eventually `scene/`/`ui/`) never need a try/catch or an error-union check around this stage — only `src/data/` surfaces `IngestionError` to the UI.

## Testing Strategy

**Property-based tests** (fast-check, minimum 100 iterations each, one test per property, tagged `Feature: haunting-rules, Property {n}: {property text}`) cover the 32 properties above. Each lives beside its module:

- `src/core/hauntings.test.ts` (unit/example tests) and `src/core/hauntings.property.test.ts` (properties) — Properties 1–32, split roughly as:
  - Builder-level hygiene (determinism, immutability, serializability, never-throws, reorder-independence): Properties 1–5
  - Staleness classification: Properties 6–8
  - Rooms: Properties 9–11
  - Ghosts: Properties 12–15
  - Spec Wing (Alcoves/Candles/Portraits/Clocks/Boarded Wing): Properties 16–22
  - Report (rule of meaning, subjectIds, text, ordering, links): Properties 23–30
  - Colour palette: Properties 31–32
- `src/core/kiro.property.test.ts` — one additional property for `extractTaskLines`: *for any* tasks.md-shaped text, `extractTaskLines` SHALL return task lines in document order whose `done` flags and `text` values agree with what `countTasks` would count and format, and whose count equals `countTasks`'s `total` (consistency between the two sibling functions sharing `classifyTaskLines`). This is additive to repo-ingestion's existing Properties 13–15 for `countTasks`, which remain unchanged and continue to pass since `countTasks`'s implementation is refactored, not altered in behavior.

**Unit tests** (Vitest, example-based) cover branches that are fixed lookup tables or exact boundaries rather than universal properties:

- Staleness tier boundaries: Age_Days of exactly 0, 30, 31, 180, 181, 365, 366, a future date, and the `ancient` marker (Requirements 2.1–2.7), pinned as exact examples since property generators may rarely land on boundary values.
- Tier → light level / dust level lookup table: all four tiers checked against their exact documented numeric/enum values (Requirements 3.1, 3.2).
- Front-matter and fenced-code-block skipping in Portrait title/rule extraction, as a few concrete steering-doc-shaped examples (Requirement 7.2, 7.3).
- The architectural assembly check that a `HauntingModel` built from a representative snapshot has every documented field populated with the right shape (sanity check alongside the properties, not a replacement for them).
- Link template examples for each of the six `linkTarget` categories with one concrete owner/repo/branch/path combination, as a human-readable pin alongside Property 30's generative coverage.

This split keeps the high-value randomized coverage on `classifyStaleness`, `buildRooms`, `buildGhosts`, `buildSpecWing`, `extractTaskLines`, and `buildReport` — all pure, in-memory, and cheap to run hundreds of times — while pinning the small number of fixed lookup tables and boundary values as fast, readable unit tests.
