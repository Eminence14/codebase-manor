# Implementation Plan: Haunting Rules

## Overview

The plan builds one pure function, `buildHauntingModel`, in `src/core/hauntings.ts`. It starts with the shared types and test generators, then makes the `src/core/kiro.ts` change (a shared `classifyTaskLines` core with `countTasks` and a new `extractTaskLines` on top of it). After that it adds the staleness classifier, rooms, ghosts, the Spec Wing, and the haunting report, wiring each part into `buildHauntingModel` as it lands. The last section finalizes the builder and adds the builder-level properties. All code is TypeScript in strict mode, tested with Vitest and fast-check.

Constraints that apply to every task:
- `src/core/hauntings.ts` imports no React, three, DOM or fetch API, and reads time only from `snapshot.fetchTime`. It imports `selectFolders` from `src/core/staleness.ts` and `countTasks`/`extractTaskLines` from `src/core/kiro.ts`.
- Every type that crosses a boundary is defined in `src/core/types.ts`. The HauntingModel holds no position, size, mesh, texture or camera field.
- Only the three signal colours `#d2412f`, `#f2c46b` and `#8fa173` may appear in the model (`.kiro/steering/spooky-but-readable.md`). Every spooky fact has a haunting report entry, and report text is plain language ("12 files untouched for 365+ days in docs/"), never scores.
- The Folder_Selector, Task_Counter, `src/core/types.ts` base types and `src/core/kiro.ts` come from the repo-ingestion spec and are assumed to exist. Extend them in place and do not change the behaviour or signatures that repo-ingestion tests rely on.
- Property tests use fast-check with at least 100 runs, sit beside the module as `name.property.test.ts`, and carry the tag `Feature: haunting-rules, Property {n}: {title}`. Look up fast-check APIs through the Context7 MCP before writing them, per `tech.md`.
- Only `src/core/` files and files inside this spec are touched. Nothing in `src/data/`, `src/scene/` or `src/ui/` changes.

## Tasks

- [ ] 1. Add shared types and test generators
  - [ ] 1.1 Add the HauntingModel types to `src/core/types.ts`
    - Add `StalenessTier`, `DustLevel`, `Severity`, `SignalColour`, `Room`, `Ghost`, `AlcoveState`, `Candle`, `Alcove`, `Portrait`, `Clock`, `SpecWing` (tagged union `boarded` / `lit`), `ReportEntry` and `HauntingModel` exactly as in the design
    - Keep every field JSON-safe and add no layout fields
    - _Requirements: 1.3, 1.6, 1.7_

  - [ ] 1.2 Create the shared fast-check generators in `src/core/hauntings.arbitraries.ts`
    - Arbitraries for `RepoSnapshot` (entries with blobs, trees and root files, mixed `lastChanged` values including `ancient` and unparsable dates, `todoMarkers` including markers for non-blob paths, `kiroFiles` null or populated with specs, steering texts and hook names, including duplicate hook names)
    - Arbitraries for tasks.md-shaped text (nested checkboxes, fenced blocks) and steering-shaped text (front matter, fences, headings, list markers)
    - Plain exports only, imported by test files, never by production code
    - _Requirements: 1.8, 1.9, 1.10_

- [ ] 2. Extend the Kiro files module with a shared task-line classifier
  - [ ] 2.1 Refactor `src/core/kiro.ts` around one `classifyTaskLines`
    - Add the `TaskLine` interface (`text`, `done`)
    - Move the checkbox line rules (leading whitespace, `-`/`*`/`+` marker, `[x]`/`[X]`/`[ ]`, any depth, fenced code blocks skipped) into one unexported helper, `classifyTaskLines(text): TaskLine[]`
    - Re-implement `countTasks` as a reduction of `classifyTaskLines`, keeping its signature and return shape `{ done, open, total }`
    - Add exported `extractTaskLines(text): TaskLine[]` returning the classified lines in document order, with `text` trimmed and truncated to 200 characters
    - Both functions never throw
    - _Requirements: 6.2, 6.3, 6.6_

  - [ ]* 2.2 Write property test for `extractTaskLines` and `countTasks` agreement
    - File: `src/core/kiro.property.test.ts` (add to the existing file)
    - **Additional property: `extractTaskLines` returns task lines in document order whose `done` flags and text agree with `countTasks`, and whose length equals `countTasks().total`**
    - Existing `countTasks` properties 13 to 15 from repo-ingestion must still pass unchanged
    - **Validates: Requirements 6.2, 6.3, 6.6**

  - [ ]* 2.3 Write unit tests for `extractTaskLines`
    - File: `src/core/kiro.test.ts` (add to the existing file)
    - Fixed examples for document order, nested lines, fenced-block exclusion, the 200-character truncation, and text without checkboxes returning an empty list
    - _Requirements: 6.3, 6.6_

- [ ] 3. Implement staleness classification
  - [ ] 3.1 Create `src/core/hauntings.ts` with `classifyStaleness` and the tier lookup
    - Export `classifyStaleness(lastChanged, fetchTime)`: Age_Days is `floor((fetchTime - lastChanged) / 86400000)`, tiers 0 to 30 `fresh`, 31 to 180 `quiet`, 181 to 365 `stale`, over 365 `ancient`, a future date `fresh`, `ancient` marker and any unparsable date or Fetch_Time `ancient`, never throws
    - Add the internal `tierToLightAndDust` lookup (1.0/`none`, 0.7/`light`, 0.4/`heavy`, 0.1/`dust-sheets`)
    - Export `buildHauntingModel(snapshot)` as a skeleton that returns an empty, valid `HauntingModel`, so later tasks wire into it
    - _Requirements: 1.1, 1.2, 1.4, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.9, 3.1, 3.2, 3.3_

  - [ ]* 3.2 Write property test for staleness monotonicity
    - File: `src/core/hauntingsStaleness.property.test.ts`
    - **Property 6: Staleness classification is monotonic in date order**
    - **Validates: Requirements 2.8**

  - [ ]* 3.3 Write property test for staleness totality
    - File: `src/core/hauntingsStaleness.property.test.ts`
    - **Property 7: Staleness classification is total**
    - **Validates: Requirements 2.9**

  - [ ]* 3.4 Write unit tests for tier boundaries and the tier lookup
    - File: `src/core/hauntings.test.ts`
    - Exact Age_Days of 0, 30, 31, 180, 181, 365, 366, a future date, the `ancient` marker and unparsable inputs
    - The four tier to light level and dust level pairs
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.1, 3.2_

- [ ] 4. Build the rooms
  - [ ] 4.1 Implement `buildRooms` and wire it into `buildHauntingModel`
    - Call `selectFolders(snapshot.entries)`; create the Grand_Hall first (only when the Root_Bucket has a blob, `folder` `""`, label "Grand Hall"), then one Room per selected folder in selector order
    - Compute `tier` through `classifyStaleness`, `lightLevel` and `dustLevel` from the tier only, `fileCount`, `totalSize` (missing size counts as 0) and `hiddenFileCount` (`max(0, fileCount - 25)`)
    - Assign a deterministic `subjectId` to each Room
    - Return the one `info` summary entry for non-selected folders (folder count and file count not shown)
    - Return the Room report entries: `info` for Quiet, `problem` for Stale and Ancient, text in the form "12 files untouched for 365+ days in docs/", with the "no known change date" wording when Last_Changed is `ancient`
    - Entries carry `category`, `subject`, `subjectIds` and the correct `signalColour` (`#d2412f` for `problem`, `null` for `info`); Link_Targets are filled in by task 7.1
    - _Requirements: 3.3, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 9.1, 9.2, 9.3, 9.4, 9.9_

  - [ ]* 4.2 Write property test for light and dust order preservation
    - File: `src/core/hauntingsRooms.property.test.ts`
    - **Property 8: Light and dust levels preserve staleness order**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4**

  - [ ]* 4.3 Write property test for room construction
    - File: `src/core/hauntingsRooms.property.test.ts`
    - **Property 9: Room construction matches the selected folders and Grand Hall rule**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.11**

  - [ ]* 4.4 Write property test for room aggregation
    - File: `src/core/hauntingsRooms.property.test.ts`
    - **Property 10: Room aggregation conserves file counts and sizes**
    - **Validates: Requirements 4.6, 4.7, 4.12**

  - [ ]* 4.5 Write property test for hidden file counts and the unselected-folder summary
    - File: `src/core/hauntingsRooms.property.test.ts`
    - **Property 11: Hidden file counts and the unselected-folder summary are exact**
    - **Validates: Requirements 4.8, 4.9, 4.10**

- [ ] 5. Build the ghosts
  - [ ] 5.1 Implement `buildGhosts` and wire it into `buildHauntingModel`
    - Group `todoMarkers` by path, drop markers whose path is not a blob entry, assign each file to its Top_Level_Folder Room or the Grand_Hall, create no Ghost when the folder has no Room
    - Set `markerCount`, `kinds` (distinct, `FIXME` before `TODO`), `firstMarkerText` and `firstMarkerLine` (lowest `line`), `signalColour` `#d2412f`, and a `subjectId`
    - Keep at most 5 Ghosts per Room, ranked by `markerCount` descending then `path` ascending
    - Return one `problem` entry per Ghost ("3 TODOs in src/api.ts"), one `problem` entry per Room that exceeds the cap ("+N more haunted files" followed by the folder name), and one `info` entry for markers in files without a Room
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 9.5, 9.9, 11.3_

  - [ ]* 5.2 Write property test for ghost construction
    - File: `src/core/hauntingsGhosts.property.test.ts`
    - **Property 12: Ghost construction reflects marker grouping**
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.6, 5.10, 5.11**

  - [ ]* 5.3 Write property test for ghost kinds
    - File: `src/core/hauntingsGhosts.property.test.ts`
    - **Property 13: Ghost kinds are ordered and deduplicated**
    - **Validates: Requirements 5.5**

  - [ ]* 5.4 Write property test for ghost selection
    - File: `src/core/hauntingsGhosts.property.test.ts`
    - **Property 14: Ghost selection keeps the highest marker counts within the cap**
    - **Validates: Requirements 5.7, 5.8, 5.12**

  - [ ]* 5.5 Write property test for unreachable markers
    - File: `src/core/hauntingsGhosts.property.test.ts`
    - **Property 15: Unreachable markers are summarized, not dropped silently**
    - **Validates: Requirements 5.9**

- [ ] 6. Build the Spec Wing
  - [ ] 6.1 Implement alcoves and candles in `buildSpecWing`, wired into `buildHauntingModel`
    - When `kiroFiles` is not `null`, create one Alcove per spec name in ascending order
    - Use `countTasks` for `done`, `open` and `total` and `extractTaskLines` for the Candles, both on the same `tasksMd` text
    - Create at most 24 Candles in document order: `lit` with `#8fa173` for done, `open` with `#f2c46b` for open, `taskText` trimmed and truncated to 200 characters, plus `hiddenTaskCount`
    - Alcove state: `unlit` when `tasksMd` is missing (no Candles, no counts), `empty` when `total` is 0, otherwise `active`
    - Return entries: `info` "+N more tasks" followed by the spec name when capped, `info` for `unlit` and `empty` Alcoves, and one entry per Alcove with `total` above 0 ("repo-ingestion: 7 of 24 tasks done") with severity `in-progress` or `done`, `subjectIds` including every Candle
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 9.6, 9.7, 9.8, 9.9, 11.5_

  - [ ] 6.2 Implement portraits, clocks and the boarded wing in `buildSpecWing`
    - Portraits: one per steering file name in ascending order; `title` from the first level-1 heading outside front matter and fenced blocks, else the file name without `.md`; `rules` are the first 3 list-marker lines (outside front matter and fences), marker removed, trimmed, truncated to 200 characters; `ruleCount` is the total
    - Clocks: one per distinct hook name in ascending order
    - When `kiroFiles` is `null`, return `{ kind: "boarded" }` with no Alcoves, Portraits or Clocks, and one `info` entry saying the repo has no .kiro folder and could use Kiro
    - Add one `info` entry per Portrait (title and `ruleCount`) and one per Clock (hook name); empty text and empty lists must not throw
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.10, 8.1, 8.2, 8.3, 9.9_

  - [ ]* 6.3 Write property test for alcoves and candles
    - File: `src/core/hauntingsSpecWing.property.test.ts`
    - **Property 16: Alcove and Candle construction mirrors tasks.md in order, capped and coloured correctly**
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.11, 6.13, 11.5**

  - [ ]* 6.4 Write property test for alcove states
    - File: `src/core/hauntingsSpecWing.property.test.ts`
    - **Property 17: Alcove state branches correctly on missing or empty tasks.md**
    - **Validates: Requirements 6.9, 6.10**

  - [ ]* 6.5 Write property test for candle cap bookkeeping
    - File: `src/core/hauntingsSpecWing.property.test.ts`
    - **Property 18: Candle cap bookkeeping is exact**
    - **Validates: Requirements 6.7, 6.8, 6.12**

  - [ ]* 6.6 Write property test for portrait titles
    - File: `src/core/hauntingsSpecWing.property.test.ts`
    - **Property 19: Portrait construction extracts the right title in order**
    - **Validates: Requirements 7.1, 7.2**

  - [ ]* 6.7 Write property test for rule extraction
    - File: `src/core/hauntingsSpecWing.property.test.ts`
    - **Property 20: Rule extraction is capped, ordered, truncated and bounded**
    - **Validates: Requirements 7.3, 7.4, 7.5, 7.9**

  - [ ]* 6.8 Write property test for clocks
    - File: `src/core/hauntingsSpecWing.property.test.ts`
    - **Property 21: Clock construction is ordered and deduplicated**
    - **Validates: Requirements 7.6**

  - [ ]* 6.9 Write property test for the boarded wing
    - File: `src/core/hauntingsSpecWing.property.test.ts`
    - **Property 22: The Spec Wing is boarded if and only if there is no Kiro folder**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.4**

  - [ ]* 6.10 Write unit tests for steering parsing
    - File: `src/core/hauntings.test.ts`
    - Concrete steering documents with front matter, fenced code containing `# Heading` and `- item`, no heading, and empty text
    - _Requirements: 7.2, 7.3, 7.10_

- [ ] 7. Build the haunting report
  - [ ] 7.1 Implement the `githubUrl` link helper in `src/core/hauntings.ts`
    - Percent-encode each path segment, each default-branch segment and the spec name with `encodeURIComponent`, keeping `/` separators
    - Templates: Room `tree/{branch}/{folder}` (Grand_Hall `tree/{branch}`), Ghost `blob/{branch}/{path}#L{line}`, Alcove `tree/{branch}/.kiro/specs/{spec}`, Portrait `blob/.../.kiro/steering/{file}`, Clock `blob/.../.kiro/hooks/{hook}`, boarded and summary entries the repo root or the folder or spec described
    - Wire the helper into the entries built in tasks 4.1, 5.1, 6.1 and 6.2
    - _Requirements: 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.11_

  - [ ] 7.2 Implement `buildReport` and wire it into `buildHauntingModel`
    - Concatenate all entries, assign a unique `id` per entry (`${category}:${subject}`)
    - Sort by severity (`problem`, `in-progress`, `done`, `info`), then category (room, ghost, alcove, portrait, clock, boarded-wing), then `subject` in ascending code-unit order
    - Set `signalColour` from severity: `#d2412f`, `#f2c46b`, `#8fa173`, or `null` for `info`
    - Ensure every text is at most 200 characters and contains no "staleness score" or decimal score
    - Ensure every Ghost, Candle, Portrait, Clock, dim or dusty Room and the Boarded_Wing is in some entry's `subjectIds`, and that every `subjectId` is unique and resolves to one object
    - _Requirements: 9.9, 9.10, 9.11, 9.12, 10.1, 10.2, 10.3, 11.1, 11.2, 11.6_

  - [ ]* 7.3 Write property test for the rule of meaning
    - File: `src/core/hauntingsReportFacts.property.test.ts`
    - **Property 23: The rule of meaning: every notable fact is explained in the report**
    - **Validates: Requirements 9.11**

  - [ ]* 7.4 Write property test for report entry subjects
    - File: `src/core/hauntingsReportFacts.property.test.ts`
    - **Property 24: Report entries correctly claim their own subjects**
    - **Validates: Requirements 9.9**

  - [ ]* 7.5 Write property test for subject id resolution
    - File: `src/core/hauntingsReportFacts.property.test.ts`
    - **Property 25: Every subjectId reference resolves to a real object**
    - **Validates: Requirements 9.12**

  - [ ]* 7.6 Write property test for room and ghost report text
    - File: `src/core/hauntingsReportFacts.property.test.ts`
    - **Property 26: Room and Ghost report text states the right facts in plain language**
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5**

  - [ ]* 7.7 Write property test for alcove report text and severity
    - File: `src/core/hauntingsReportOrder.property.test.ts`
    - **Property 27: Alcove report text and severity reflect progress**
    - **Validates: Requirements 9.6, 9.7, 9.8**

  - [ ]* 7.8 Write property test for plain, bounded report text
    - File: `src/core/hauntingsReportOrder.property.test.ts`
    - **Property 28: Report text stays plain and bounded**
    - **Validates: Requirements 9.10**

  - [ ]* 7.9 Write property test for report ordering
    - File: `src/core/hauntingsReportOrder.property.test.ts`
    - **Property 29: The report is sorted by severity, then category, then subject, with unique ids**
    - **Validates: Requirements 10.1, 10.2, 10.3, 10.10**

  - [ ]* 7.10 Write property test for link targets
    - File: `src/core/hauntingsReportOrder.property.test.ts`
    - **Property 30: Link targets are built correctly and safely encoded for every category**
    - **Validates: Requirements 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.11**

  - [ ]* 7.11 Write unit tests for link templates
    - File: `src/core/hauntings.test.ts`
    - One concrete owner, repo, branch and path example for each of the six link categories, including a path with spaces and a branch containing `/`
    - _Requirements: 10.4, 10.5, 10.6, 10.7, 10.8, 10.9_

  - [ ]* 7.12 Write property test for signal colours
    - File: `src/core/hauntingsPalette.property.test.ts`
    - **Property 31: Signal colours follow severity and subject kind exactly**
    - **Validates: Requirements 11.1, 11.2, 11.3, 11.6**

  - [ ]* 7.13 Write property test for palette closure
    - File: `src/core/hauntingsPalette.property.test.ts`
    - **Property 32: Palette closure: no fourth colour ever appears**
    - **Validates: Requirements 11.4**

- [ ] 8. Finalize the builder and check builder-level behaviour
  - [ ] 8.1 Finalize `buildHauntingModel` in `src/core/hauntings.ts`
    - Confirm that rooms, ghosts, specWing and report are assembled in the documented deterministic orders, independent of the input order of `entries` and `todoMarkers`
    - Confirm the input snapshot is never mutated, the output survives a JSON round trip (no `undefined`, `NaN` or functions), and no branch throws for empty or malformed input
    - _Requirements: 1.1, 1.4, 1.5, 1.6, 1.7, 1.8, 1.10_

  - [ ]* 8.2 Write property test for determinism
    - File: `src/core/hauntings.property.test.ts`
    - **Property 1: Determinism**
    - **Validates: Requirements 1.4, 1.9**

  - [ ]* 8.3 Write property test for input immutability
    - File: `src/core/hauntings.property.test.ts`
    - **Property 2: Input immutability**
    - **Validates: Requirements 1.5**

  - [ ]* 8.4 Write property test for JSON round trip
    - File: `src/core/hauntings.property.test.ts`
    - **Property 3: HauntingModel is JSON-round-trippable**
    - **Validates: Requirements 1.6**

  - [ ]* 8.5 Write property test for never throwing
    - File: `src/core/hauntings.property.test.ts`
    - **Property 4: The builder never throws**
    - **Validates: Requirements 1.8**

  - [ ]* 8.6 Write property test for reorder independence
    - File: `src/core/hauntings.property.test.ts`
    - **Property 5: Reorder-independence**
    - **Validates: Requirements 1.10**

  - [ ]* 8.7 Write unit and static tests for assembly and purity
    - File: `src/core/hauntings.test.ts`
    - A representative snapshot yields a model with every documented field populated
    - Static check that `src/core/hauntings.ts` imports no `react`, `three`, `@react-three/*`, DOM or `fetch` use, and that the model has no position, size, mesh, texture or camera key
    - _Requirements: 1.2, 1.3, 1.7_

- [ ] 9. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- Each task references specific requirements, and each property test names its design property.
- Deviations from the design's file list: property tests are split into area files (`hauntingsStaleness`, `hauntingsRooms`, `hauntingsGhosts`, `hauntingsSpecWing`, `hauntingsReportFacts`, `hauntingsReportOrder`, `hauntingsPalette`, plus `hauntings.property.test.ts` for builder-level properties) so tasks that write different files can run in parallel. Test generators live in `src/core/hauntings.arbitraries.ts`.
- Helpers `buildRooms`, `buildGhosts`, `buildSpecWing`, `buildReport` stay internal, so properties are checked through `buildHauntingModel` and `classifyStaleness`.
- This workflow only produces planning artifacts. Begin implementation by opening this file and choosing "Start task" on a task item.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "3.1"] },
    { "id": 3, "tasks": ["3.2", "3.4", "4.1"] },
    { "id": 4, "tasks": ["3.3", "4.2", "5.1"] },
    { "id": 5, "tasks": ["4.3", "5.2", "6.1"] },
    { "id": 6, "tasks": ["4.4", "5.3", "6.2", "6.3"] },
    { "id": 7, "tasks": ["4.5", "5.4", "6.4", "6.10", "7.1"] },
    { "id": 8, "tasks": ["5.5", "6.5", "7.2", "7.11"] },
    { "id": 9, "tasks": ["6.6", "7.3", "7.7", "7.12", "8.1"] },
    { "id": 10, "tasks": ["6.7", "7.4", "7.8", "7.13", "8.2", "8.7"] },
    { "id": 11, "tasks": ["6.8", "7.5", "7.9", "8.3"] },
    { "id": 12, "tasks": ["6.9", "7.6", "7.10", "8.4"] },
    { "id": 13, "tasks": ["8.5"] },
    { "id": 14, "tasks": ["8.6"] },
    { "id": 15, "tasks": ["9"] }
  ]
}
```
