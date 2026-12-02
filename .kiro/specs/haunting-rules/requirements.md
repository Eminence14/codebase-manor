# Requirements Document

## Introduction

Haunting rules turn a RepoSnapshot (defined by the repo-ingestion spec) into a HauntingModel: the list of facts the manor will show. The model holds rooms with a staleness tier, light level and dust level, ghosts for TODO and FIXME files, a Spec Wing with alcoves and candles, portraits for steering docs, clocks for hooks, and a boarded wing when a repo has no `.kiro` folder. The model also holds the haunting report, an ordered list of plain-language entries that explain every one of those facts.

This feature follows the rule of meaning in `.kiro/steering/spooky-but-readable.md`: every spooky effect comes from real repo data and has an entry in the haunting report. Darkness means neglect, and a room's brightness comes from its data alone. Only three signal colours are allowed: wax red `#d2412f` (problem), flame gold `#f2c46b` (in progress) and moss `#8fa173` (done).

The work is one pure function in `src/core/hauntings.ts`. The types are added to `src/core/types.ts`. The function has no React, three, DOM or fetch code and carries no layout, position or 3D concerns. Layout belongs to the later manor-generator spec. The function reuses the Folder_Selector from `src/core/staleness.ts` and the Task_Counter rules from `src/core/kiro.ts`, both specified by repo-ingestion.

Assumptions made in this document:

- `src/core/types.ts` does not exist yet, so the RepoSnapshot shape is taken from `.kiro/specs/repo-ingestion/design.md`.
- A Grand_Hall exists only when the Root_Bucket holds at least one blob.
- Rooms in the Fresh_Tier have no report entry, because they have neither dust nor reduced light.
- Report entries with severity `info` carry no signal colour.

## Glossary

- **Haunting_Builder**: The pure function `buildHauntingModel` in `src/core/hauntings.ts` that turns a RepoSnapshot into a HauntingModel.
- **HauntingModel**: The typed value defined in `src/core/types.ts` that holds the rooms, ghosts, Spec_Wing and Haunting_Report. The HauntingModel contains no position, size, mesh or camera data.
- **RepoSnapshot**: The input value defined by repo-ingestion in `src/core/types.ts`, holding `repoRef`, `defaultBranch`, `fetchTime`, `entries`, `kiroFiles` and `todoMarkers`.
- **Fetch_Time**: The `fetchTime` of the RepoSnapshot, used as the reference moment for all age calculations.
- **Last_Changed**: Either an ISO 8601 date or the marker `ancient`, as defined by repo-ingestion.
- **Folder_Selector**: The pure function in `src/core/staleness.ts` that chooses the Selected_Folders from the File_Entry list, as defined by repo-ingestion.
- **Selected_Folders**: The at most 12 Top_Level_Folder values chosen by the Folder_Selector.
- **Root_Bucket**: The group of all blob File_Entry values whose path contains no `/`, as defined by repo-ingestion.
- **Kiro_Files**: The `.kiro` content of the RepoSnapshot, or `null` when the repo has no `.kiro` folder, as defined by repo-ingestion.
- **Task_Counter**: The pure function in `src/core/kiro.ts` that counts done and open checkbox lines in tasks.md text, as defined by repo-ingestion.
- **Todo_Marker**: A record with `path`, `kind` (`TODO` or `FIXME`), 1-based `line` and `text`, as defined by repo-ingestion.
- **Age_Days**: The whole number of days from a Last_Changed date to Fetch_Time, rounded down. A Last_Changed date later than Fetch_Time gives an Age_Days of 0.
- **Staleness_Classifier**: The pure function in `src/core/hauntings.ts` that maps a Last_Changed value and Fetch_Time to a Staleness_Tier.
- **Staleness_Tier**: One of `fresh`, `quiet`, `stale` or `ancient`.
- **Fresh_Tier**: The Staleness_Tier `fresh`, for an Age_Days from 0 to 30.
- **Quiet_Tier**: The Staleness_Tier `quiet`, for an Age_Days from 31 to 180.
- **Stale_Tier**: The Staleness_Tier `stale`, for an Age_Days from 181 to 365.
- **Ancient_Tier**: The Staleness_Tier `ancient`, for an Age_Days over 365 or a Last_Changed of `ancient`.
- **Light_Level**: A number from 0 to 1 that states how bright a Room is. The values are 1.0 for Fresh_Tier, 0.7 for Quiet_Tier, 0.4 for Stale_Tier and 0.1 for Ancient_Tier.
- **Dust_Level**: One of `none`, `light`, `heavy` or `dust-sheets`. The values are `none` for Fresh_Tier, `light` for Quiet_Tier, `heavy` for Stale_Tier and `dust-sheets` for Ancient_Tier.
- **Room**: A HauntingModel entry for one Selected_Folder or for the Grand_Hall, recording `folder`, `tier`, `lightLevel`, `dustLevel`, `fileCount`, `totalSize` and `hiddenFileCount`.
- **Grand_Hall**: The Room that represents the Root_Bucket. Its `folder` value is the empty string and its label is "Grand Hall".
- **Room_Object_Cap**: 25, the number of files a Room holds before the remainder is summarised as "+N more files".
- **Ghost**: A HauntingModel entry for one file that has at least one Todo_Marker, recording `roomFolder`, `path`, `markerCount`, `kinds`, `firstMarkerText` and `firstMarkerLine`.
- **Ghost_Cap**: 5, the largest number of Ghosts per Room.
- **Spec_Wing**: The HauntingModel section that holds Alcoves, Portraits and Clocks, or the Boarded_Wing state.
- **Alcove**: A Spec_Wing entry for one spec folder, recording `specName`, `state` (`active` when tasks.md lists at least one task, `empty` when tasks.md lists none, `unlit` when tasks.md is missing), `done`, `open`, `total` and `hiddenTaskCount`, and holding Candles.
- **Candle**: An Alcove entry for one task, recording `taskText`, `state` (`lit` or `open`) and `signalColour`.
- **Candle_Cap**: 24, the largest number of Candles per Alcove.
- **Portrait**: A Spec_Wing entry for one steering document, recording `fileName`, `title`, `rules` and `ruleCount`.
- **Rule_Cap**: 3, the largest number of rules stored in one Portrait.
- **Clock**: A Spec_Wing entry for one hook name.
- **Boarded_Wing**: The Spec_Wing state used when Kiro_Files is `null`.
- **Haunting_Report**: The ordered list of Report_Entry values in the HauntingModel.
- **Report_Entry**: A record with `id`, `severity`, `signalColour`, `category`, `subject`, `text`, `linkTarget` and `subjectIds`.
- **Subject_Id**: A deterministic string that identifies one Room, Ghost, Alcove, Candle, Portrait, Clock or Boarded_Wing within one HauntingModel. Every Subject_Id is unique within the HauntingModel.
- **Severity**: One of `problem`, `in-progress`, `done` or `info`.
- **Signal_Colour**: One of wax red `#d2412f`, flame gold `#f2c46b` or moss `#8fa173`.
- **Link_Target**: A GitHub URL on `https://github.com` that points to a file, a folder or a spec of the repo in the RepoSnapshot.

## Requirements

### Requirement 1: Provide a pure, deterministic HauntingModel builder

**User Story:** As a maintainer, I want one pure function from RepoSnapshot to HauntingModel, so that the haunting rules can be property-tested and the scene never computes hauntings.

#### Acceptance Criteria

1. THE Haunting_Builder SHALL accept a RepoSnapshot and SHALL return a HauntingModel.
2. THE Haunting_Builder SHALL reside in `src/core/hauntings.ts` and SHALL import no React, three, DOM or fetch API.
3. THE HauntingModel type and every type nested in the HauntingModel SHALL be defined in `src/core/types.ts`.
4. THE Haunting_Builder SHALL read the current time only from the Fetch_Time of the RepoSnapshot and SHALL use no random source.
5. THE Haunting_Builder SHALL leave the input RepoSnapshot unmodified.
6. THE HauntingModel SHALL contain only values that survive conversion to JSON text and back without change.
7. THE HauntingModel SHALL contain no position, dimension, mesh, texture or camera field.
8. FOR ALL RepoSnapshot values, THE Haunting_Builder SHALL return a HauntingModel and SHALL complete without throwing.
9. FOR ALL RepoSnapshot values, calling THE Haunting_Builder twice on the same RepoSnapshot SHALL produce deeply equal HauntingModel values (determinism property).
10. FOR ALL RepoSnapshot values, reordering the `entries` list or the `todoMarkers` list SHALL produce a HauntingModel equal to the one produced from the original order, except for the order of equal-ranked items that the rules in this document leave unranked.

### Requirement 2: Classify staleness into four tiers

**User Story:** As a visitor, I want the age of each part of the repo sorted into four plain tiers, so that I can tell fresh work from neglected work.

#### Acceptance Criteria

1. WHEN a Last_Changed date has an Age_Days from 0 to 30, THE Staleness_Classifier SHALL return the Fresh_Tier.
2. WHEN a Last_Changed date has an Age_Days from 31 to 180, THE Staleness_Classifier SHALL return the Quiet_Tier.
3. WHEN a Last_Changed date has an Age_Days from 181 to 365, THE Staleness_Classifier SHALL return the Stale_Tier.
4. WHEN a Last_Changed date has an Age_Days over 365, THE Staleness_Classifier SHALL return the Ancient_Tier.
5. WHEN Last_Changed is `ancient`, THE Staleness_Classifier SHALL return the Ancient_Tier.
6. WHEN a Last_Changed date is later than Fetch_Time, THE Staleness_Classifier SHALL return the Fresh_Tier.
7. IF a Last_Changed date or the Fetch_Time cannot be parsed as a date, THEN THE Staleness_Classifier SHALL return the Ancient_Tier.
8. FOR ALL Fetch_Time values and pairs of Last_Changed dates where the first date is not later than the second date, the Staleness_Tier of the first date SHALL be equal to or staler than the Staleness_Tier of the second date, using the order `fresh`, `quiet`, `stale`, `ancient` from freshest to stalest (monotonicity property).
9. FOR ALL Last_Changed and Fetch_Time inputs, THE Staleness_Classifier SHALL return exactly one Staleness_Tier and SHALL complete without throwing.

### Requirement 3: Map each tier to a light level and a dust level

**User Story:** As a visitor, I want darker and dustier rooms to mean older code, so that brightness tells me where neglect is.

#### Acceptance Criteria

1. THE Haunting_Builder SHALL set the Light_Level of a Room to 1.0 for the Fresh_Tier, 0.7 for the Quiet_Tier, 0.4 for the Stale_Tier and 0.1 for the Ancient_Tier.
2. THE Haunting_Builder SHALL set the Dust_Level of a Room to `none` for the Fresh_Tier, `light` for the Quiet_Tier, `heavy` for the Stale_Tier and `dust-sheets` for the Ancient_Tier.
3. THE Haunting_Builder SHALL derive the Light_Level and the Dust_Level of a Room from the Staleness_Tier of that Room only.
4. FOR ALL pairs of Rooms in one HauntingModel, WHEN the first Room has a staler Staleness_Tier than the second Room, THE first Room SHALL have a lower Light_Level and a Dust_Level that is heavier in the order `none`, `light`, `heavy`, `dust-sheets` (order-preservation property).

### Requirement 4: Build one room per shown folder plus the Grand Hall

**User Story:** As a visitor, I want a room for each major folder and a hall for root files, so that the manor mirrors the repo's structure.

#### Acceptance Criteria

1. THE Haunting_Builder SHALL create one Room for each Selected_Folder returned by the Folder_Selector for the `entries` of the RepoSnapshot.
2. WHEN the Root_Bucket contains at least one blob File_Entry, THE Haunting_Builder SHALL create one Grand_Hall Room for the Root_Bucket.
3. THE Haunting_Builder SHALL create no Room for a Top_Level_Folder that is not a Selected_Folder.
4. THE Haunting_Builder SHALL order the Rooms with the Grand_Hall first, followed by the Selected_Folder Rooms in the order returned by the Folder_Selector.
5. THE Haunting_Builder SHALL set the Staleness_Tier of a Selected_Folder Room from the `lastChanged` value shared by the File_Entry values beneath that folder, and the Staleness_Tier of the Grand_Hall from the `lastChanged` value shared by the Root_Bucket File_Entry values.
6. THE Haunting_Builder SHALL set the `fileCount` of a Room to the number of blob File_Entry values beneath its folder, or in the Root_Bucket for the Grand_Hall.
7. THE Haunting_Builder SHALL set the `totalSize` of a Room to the sum in bytes of the `size` values of those blob File_Entry values, counting a missing `size` as 0.
8. WHEN the `fileCount` of a Room is greater than the Room_Object_Cap, THE Haunting_Builder SHALL set the `hiddenFileCount` of that Room to the `fileCount` minus the Room_Object_Cap.
9. WHEN the `fileCount` of a Room is at most the Room_Object_Cap, THE Haunting_Builder SHALL set the `hiddenFileCount` of that Room to 0.
10. WHEN a Top_Level_Folder is not a Selected_Folder, THE Haunting_Builder SHALL add one `info` Report_Entry that states the number of folders and the number of files not shown.
11. FOR ALL RepoSnapshot values, THE HauntingModel SHALL contain at most 13 Rooms, comprising at most 12 Selected_Folder Rooms and at most 1 Grand_Hall.
12. FOR ALL RepoSnapshot values, the sum of `fileCount` over all Rooms plus the number of blob File_Entry values in non-selected Top_Level_Folder values SHALL equal the number of blob File_Entry values in the RepoSnapshot (conservation property).

### Requirement 5: Raise one ghost per file with TODO or FIXME markers

**User Story:** As a developer, I want unfinished work shown as ghosts next to the files that carry it, so that I can find loose ends.

#### Acceptance Criteria

1. THE Haunting_Builder SHALL group the Todo_Marker values of the RepoSnapshot by `path`, ignoring any Todo_Marker whose `path` is not a blob File_Entry in the RepoSnapshot.
2. THE Haunting_Builder SHALL assign each marked file to the Room of its Top_Level_Folder, or to the Grand_Hall when its path contains no `/`.
3. THE Haunting_Builder SHALL create no Ghost for a marked file whose Top_Level_Folder has no Room.
4. WHEN a marked file has a Room, THE Haunting_Builder SHALL create at most one Ghost for that file, with `markerCount` equal to the number of Todo_Marker values for that file.
5. THE Haunting_Builder SHALL set the `kinds` of a Ghost to the distinct marker kinds of that file in the order `FIXME`, `TODO`.
6. THE Haunting_Builder SHALL set the `firstMarkerText` and `firstMarkerLine` of a Ghost to the `text` and `line` of the Todo_Marker with the lowest `line` for that file.
7. WHEN a Room has more marked files than the Ghost_Cap, THE Haunting_Builder SHALL keep the marked files with the highest `markerCount`, breaking ties by `path` in ascending order.
8. WHEN a Room has more marked files than the Ghost_Cap, THE Haunting_Builder SHALL add one `problem` Report_Entry that reads "+N more haunted files" with N equal to the number of marked files not kept, followed by the Room folder name.
9. WHEN Todo_Marker values exist in files whose Top_Level_Folder has no Room, THE Haunting_Builder SHALL add one `info` Report_Entry that states the number of markers and files not shown.
10. FOR ALL RepoSnapshot values, THE number of Ghosts in each Room SHALL be at most the Ghost_Cap and at most the number of files in that Room that have Todo_Marker values.
11. FOR ALL RepoSnapshot values, every Ghost SHALL have a `markerCount` of at least 1 and a `path` that exists as a blob File_Entry in the RepoSnapshot.
12. FOR ALL Rooms, every marked file that is kept as a Ghost SHALL have a `markerCount` that is greater than or equal to the `markerCount` of every marked file in the same Room that is not kept (selection-ranking property).

### Requirement 6: Build one alcove per spec with one candle per task

**User Story:** As a Kiro user, I want each spec shown as an alcove whose candles show done and open tasks, so that I can read progress at a glance.

#### Acceptance Criteria

1. WHEN Kiro_Files is not `null`, THE Haunting_Builder SHALL create one Alcove for each spec name in `kiroFiles.specs`, ordered by spec name in ascending order.
2. WHEN a spec has a `tasksMd` text, THE Haunting_Builder SHALL set the `done`, `open` and `total` of its Alcove to the values returned by the Task_Counter for that text.
3. WHEN a spec has a `tasksMd` text, THE Haunting_Builder SHALL derive one task per done or open checkbox line, using the same line rules as the Task_Counter, in the order those lines appear in the text.
4. THE Haunting_Builder SHALL create one Candle for each of the first Candle_Cap tasks of an Alcove, in document order.
5. THE Haunting_Builder SHALL set a Candle to state `lit` with the moss Signal_Colour for a done task, and to state `open` with the flame gold Signal_Colour for an open task.
6. THE Haunting_Builder SHALL set the `taskText` of a Candle to the text of the task line after the checkbox, trimmed and truncated to 200 characters.
7. WHEN an Alcove has more tasks than the Candle_Cap, THE Haunting_Builder SHALL set its `hiddenTaskCount` to the `total` minus the Candle_Cap and SHALL add one `info` Report_Entry that reads "+N more tasks" with N equal to `hiddenTaskCount`, followed by the spec name.
8. WHEN an Alcove has at most the Candle_Cap tasks, THE Haunting_Builder SHALL set its `hiddenTaskCount` to 0.
9. IF a spec has no `tasksMd` text, THEN THE Haunting_Builder SHALL create an Alcove with state `unlit`, no Candles and no task counts, and SHALL add one `info` Report_Entry that states the spec name and that its tasks.md is missing.
10. WHEN a spec has a `tasksMd` text with a `total` of 0, THE Haunting_Builder SHALL create an Alcove with state `empty` and no Candles, and SHALL add one `info` Report_Entry that states the spec name and that tasks.md lists no tasks.
11. FOR ALL Alcoves with a `total` of at most the Candle_Cap, the number of `lit` Candles plus the number of `open` Candles SHALL equal the `total` of the Alcove.
12. FOR ALL Alcoves, the number of Candles plus `hiddenTaskCount` SHALL equal the `total` of the Alcove, and the number of Candles SHALL be at most the Candle_Cap.
13. FOR ALL Alcoves, THE `done` value SHALL be at least 0 and at most the `total` value.

### Requirement 7: Show steering docs as portraits and hooks as clocks

**User Story:** As a Kiro user, I want steering documents and hooks visible in the manor, so that I can see the rules and automations of the house.

#### Acceptance Criteria

1. WHEN Kiro_Files is not `null`, THE Haunting_Builder SHALL create one Portrait for each steering file name in `kiroFiles.steering`, ordered by file name in ascending order.
2. THE Haunting_Builder SHALL set the `title` of a Portrait to the text of the first level-1 Markdown heading of the steering text, skipping front matter and fenced code blocks, and SHALL use the file name without the `.md` extension when no such heading exists.
3. THE Haunting_Builder SHALL treat each line that begins, after optional whitespace, with `-`, `*` or `+` followed by a space as a rule, skipping front matter and fenced code blocks.
4. THE Haunting_Builder SHALL store in `rules` the first Rule_Cap rules of the steering text in document order, each with the list marker removed, trimmed and truncated to 200 characters.
5. THE Haunting_Builder SHALL set the `ruleCount` of a Portrait to the total number of rules in the steering text.
6. WHEN Kiro_Files is not `null`, THE Haunting_Builder SHALL create one Clock for each distinct name in `kiroFiles.hookNames`, ordered by name in ascending order.
7. THE Haunting_Builder SHALL add one `info` Report_Entry for each Portrait that states its title and `ruleCount`.
8. THE Haunting_Builder SHALL add one `info` Report_Entry for each Clock that states the hook name.
9. FOR ALL steering texts, the number of `rules` in a Portrait SHALL be at most the Rule_Cap and at most the `ruleCount`.
10. FOR ALL steering texts and hook name lists, THE Haunting_Builder SHALL complete without throwing, including for empty text and empty lists.

### Requirement 8: Board up the Spec Wing when the repo has no Kiro folder

**User Story:** As a visitor, I want to see at once when a repo has no Kiro specs, so that I know the repo could use Kiro.

#### Acceptance Criteria

1. WHEN Kiro_Files is `null`, THE Haunting_Builder SHALL set the Spec_Wing to the Boarded_Wing state, with no Alcoves, no Portraits and no Clocks.
2. WHEN Kiro_Files is `null`, THE Haunting_Builder SHALL add one `info` Report_Entry that states that the repo has no .kiro folder and suggests that the repo could use Kiro.
3. WHEN Kiro_Files is not `null`, THE Haunting_Builder SHALL NOT set the Spec_Wing to the Boarded_Wing state.
4. FOR ALL RepoSnapshot values, THE HauntingModel SHALL have the Boarded_Wing state if and only if the Kiro_Files of the RepoSnapshot is `null`.

### Requirement 9: Write one plain-language report entry for each haunting

**User Story:** As a visitor, I want every haunting explained in plain words, so that I can scan the repo without navigating the 3D scene.

#### Acceptance Criteria

1. WHEN a Room has the Quiet_Tier, THE Haunting_Builder SHALL add one `info` Report_Entry for that Room.
2. WHEN a Room has the Stale_Tier or the Ancient_Tier, THE Haunting_Builder SHALL add one `problem` Report_Entry for that Room.
3. THE text of a Room Report_Entry SHALL state the `fileCount`, the age threshold of the Staleness_Tier (30, 180 or 365 days) and the folder name, in the form "12 files untouched for 365+ days in docs/".
4. WHEN a Room has the Ancient_Tier because its Last_Changed is `ancient`, THE text of its Report_Entry SHALL state that the files have no known change date.
5. THE Haunting_Builder SHALL add one `problem` Report_Entry for each Ghost, with text that states the `markerCount`, the marker kinds and the file path, in the form "3 TODOs in src/api.ts".
6. THE Haunting_Builder SHALL add one Report_Entry for each Alcove that has a `total` above 0, with text in the form "repo-ingestion: 7 of 24 tasks done".
7. WHEN an Alcove has a `total` above 0 and a `done` value below its `total`, THE Report_Entry of that Alcove SHALL have the Severity `in-progress`.
8. WHEN an Alcove has a `total` above 0 and a `done` value equal to its `total`, THE Report_Entry of that Alcove SHALL have the Severity `done`.
9. THE `subjectIds` of each Report_Entry SHALL list the Subject_Id of every Room, Ghost, Alcove, Candle, Portrait, Clock or Boarded_Wing that the entry explains, and the `subjectIds` of an Alcove Report_Entry SHALL include the Subject_Id of each Candle of that Alcove.
10. THE text of every Report_Entry SHALL be plain language without the words "staleness score" or numeric scores such as 0.91, and SHALL be at most 200 characters.
11. FOR ALL RepoSnapshot values, every Ghost, every Candle, every Portrait, every Clock, every Room with a Dust_Level other than `none` or a Light_Level below 1.0, and the Boarded_Wing state SHALL have a Subject_Id that appears in the `subjectIds` of at least one Report_Entry (rule-of-meaning property).
12. FOR ALL RepoSnapshot values, every Subject_Id in a Report_Entry SHALL match exactly one object in the same HauntingModel.

### Requirement 10: Order the report by severity and link each entry to GitHub

**User Story:** As a visitor, I want problems listed first and each line linked to the repo, so that I know what to act on and can open it on GitHub.

#### Acceptance Criteria

1. THE Haunting_Builder SHALL order the Haunting_Report with all `problem` entries first, then all `in-progress` entries, then all `done` entries, then all `info` entries.
2. WHEN two Report_Entry values have the same Severity, THE Haunting_Builder SHALL order them by `category` in the order Room, Ghost, Alcove, Portrait, Clock, Boarded_Wing, and then by `subject` in ascending code-unit order.
3. THE Haunting_Builder SHALL give each Report_Entry a unique `id`.
4. THE Haunting_Builder SHALL set the `linkTarget` of a Room Report_Entry to `https://github.com/{owner}/{repo}/tree/{defaultBranch}/{folder}`, and to `https://github.com/{owner}/{repo}/tree/{defaultBranch}` for the Grand_Hall.
5. THE Haunting_Builder SHALL set the `linkTarget` of a Ghost Report_Entry to `https://github.com/{owner}/{repo}/blob/{defaultBranch}/{path}#L{firstMarkerLine}`.
6. THE Haunting_Builder SHALL set the `linkTarget` of an Alcove Report_Entry to `https://github.com/{owner}/{repo}/tree/{defaultBranch}/.kiro/specs/{specName}`.
7. THE Haunting_Builder SHALL set the `linkTarget` of a Portrait Report_Entry to `https://github.com/{owner}/{repo}/blob/{defaultBranch}/.kiro/steering/{fileName}` and of a Clock Report_Entry to `https://github.com/{owner}/{repo}/blob/{defaultBranch}/.kiro/hooks/{hookName}`.
8. THE Haunting_Builder SHALL set the `linkTarget` of the Boarded_Wing Report_Entry and of every summary Report_Entry to the repo root `https://github.com/{owner}/{repo}` or to the folder or spec the summary describes.
9. THE Haunting_Builder SHALL percent-encode each path segment, the default branch segments and the spec name in a Link_Target and SHALL keep the `/` separators.
10. FOR ALL RepoSnapshot values, the Severity sequence of the Haunting_Report SHALL be non-decreasing in the order `problem`, `in-progress`, `done`, `info` (sorting property).
11. FOR ALL RepoSnapshot values, every `linkTarget` SHALL start with `https://github.com/{owner}/{repo}` for the RepoRef of the RepoSnapshot.

### Requirement 11: Restrict signal colours to the three palette values

**User Story:** As a designer, I want only three saturated colours in the model, so that every coloured thing carries meaning.

#### Acceptance Criteria

1. THE Haunting_Builder SHALL set the `signalColour` of a `problem` Report_Entry to wax red `#d2412f`, of an `in-progress` Report_Entry to flame gold `#f2c46b`, and of a `done` Report_Entry to moss `#8fa173`.
2. THE Haunting_Builder SHALL set the `signalColour` of an `info` Report_Entry to `null`.
3. THE Haunting_Builder SHALL set the `signalColour` of each Ghost to wax red `#d2412f`.
4. FOR ALL RepoSnapshot values, every colour value in the HauntingModel SHALL be one of `#d2412f`, `#f2c46b` or `#8fa173`, and every other colour-bearing field SHALL be `null` (palette-closure property).
5. FOR ALL Candles, a `lit` Candle SHALL have the colour `#8fa173` and an `open` Candle SHALL have the colour `#f2c46b`, and no Candle SHALL have any other colour.
6. FOR ALL Report_Entry values, the `signalColour` SHALL agree with the Severity in the same entry according to criteria 1 and 2.
