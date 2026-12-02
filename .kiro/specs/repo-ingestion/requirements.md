# Requirements Document

## Introduction

Repo ingestion turns a public GitHub repository, given as "owner/repo" or a github.com URL, into a RepoSnapshot. The rest of Codebase Manor converts that snapshot into a haunted manor. Everything runs in the browser with no backend.

Network code lives only in `src/data/`. All parsing and derivation (input parsing, file selection, staleness, TODO extraction, tasks.md checkbox counting, snapshot serialization) is implemented as pure functions in `src/core/`, with shared types in `src/core/types.ts`, so each can be property-tested with fast-check. Demo repos load from pre-generated `public/demo/*.json` snapshots.

## Glossary

- **Ingestion_Service**: The module in `src/data/` that performs all network requests and assembles a RepoSnapshot.
- **Input_Parser**: The pure function in `src/core/` that turns user input text into a RepoRef or an InvalidInput error.
- **RepoRef**: A pair of `owner` and `repo` strings identifying a GitHub repository.
- **RepoSnapshot**: The typed value defined in `src/core/types.ts` that holds repo metadata, the file entries, last-changed data, Kiro files, and TODO markers.
- **File_Entry**: One tree item in a RepoSnapshot, with `path`, `type` (`blob` or `tree`), `size` in bytes (blobs only), and a `lastChanged` value.
- **Last_Changed**: Either an ISO 8601 date of the newest commit that touches a Top_Level_Folder or the Root_Bucket, or the marker `ancient`. Every File_Entry holds the Last_Changed of the Top_Level_Folder or Root_Bucket it sits in.
- **Top_Level_Folder**: A `tree` entry in the file tree whose path contains no `/`.
- **Root_Bucket**: The group of all File_Entry values of type `blob` whose path contains no `/`.
- **Folder_Cap**: 12, the maximum number of Top_Level_Folder values that receive a commit lookup. The same value caps the number of manor rooms.
- **Selected_Folders**: The at most Folder_Cap Top_Level_Folder values with the most `blob` entries beneath them, with ties broken by folder name in ascending order.
- **Folder_Selector**: The pure function in `src/core/staleness.ts` that chooses the Selected_Folders from the File_Entry list.
- **Folder_Commit_Result**: For one Selected_Folder or the Root_Bucket, the date of the latest commit returned by one API_Host commits call, or no date when the call returns no commit.
- **Ancient**: The marker for a File_Entry whose Top_Level_Folder is not a Selected_Folder, or whose Top_Level_Folder or Root_Bucket has no Folder_Commit_Result date.
- **Staleness_Calculator**: The pure function in `src/core/staleness.ts` that derives a Last_Changed value per File_Entry from the File_Entry list and the Folder_Commit_Results.
- **API_Request_Budget**: 16, the maximum number of API_Host requests in one full ingestion: 1 repository metadata request, 1 git trees request, at most 13 commit requests (Folder_Cap plus the Root_Bucket), and 1 spare.
- **Truncated_Flag**: The boolean in a RepoSnapshot that is true when GitHub reports the recursive tree as truncated.
- **Kiro_Files**: The `.kiro` content in a RepoSnapshot: for every spec folder the text of `requirements.md`, `design.md` and `tasks.md`, the text of every steering `.md` file, and the list of entry names in the hooks folder.
- **Raw_Host**: `raw.githubusercontent.com`, used for file contents. Raw_Host requests do not count against the GitHub API rate limit.
- **API_Host**: `api.github.com`.
- **Task_Counter**: The pure function in `src/core/kiro.ts` that counts checkboxes in tasks.md text.
- **Code_File_Selector**: The pure function in `src/core/` that chooses which files to scan for markers.
- **Scan_Limit**: 40, the maximum number of code files scanned for markers.
- **Scan_Size_Cap**: 200 000 bytes, the largest file size eligible for scanning.
- **Todo_Scanner**: The pure function in `src/core/todos.ts` that extracts markers from file text.
- **Todo_Marker**: A record with `path`, `kind` (`TODO` or `FIXME`), 1-based `line`, and `text`.
- **Token_Holder**: The in-memory holder of the optional GitHub personal access token.
- **Ingestion_Error**: A typed error with `kind` equal to one of `invalid-input`, `not-found`, `private-repo`, `rate-limited`, `timeout`, or `too-large`, plus a plain-language message and a `demoRepos` list.
- **Request_Timeout**: 10 seconds, the longest any single network request may take.
- **Tree_Entry_Limit**: 50 000, the largest number of tree entries that Ingestion_Service accepts.
- **Demo_Repos**: The three repositories whose snapshots ship as `public/demo/*.json`.
- **Demo_Loader**: The module that loads a Demo_Repos snapshot from `public/demo/*.json`.
- **Snapshot_Serializer**: The pure functions in `src/core/` that convert a RepoSnapshot to JSON text and back.
- **Fetch_Time**: The timestamp captured when ingestion starts, used as the upper bound for dates.

## Requirements

### Requirement 1: Parse and validate repository input

**User Story:** As a visitor, I want to paste a repo as "owner/repo" or a GitHub URL, so that I can start without caring about the exact format.

#### Acceptance Criteria

1. WHEN the input text matches the form `owner/repo`, THE Input_Parser SHALL return a RepoRef with that owner and repo.
2. WHEN the input text is a URL with host `github.com` or `www.github.com`, scheme `http` or `https`, and a path starting with `/owner/repo`, THE Input_Parser SHALL return a RepoRef with that owner and repo.
3. WHEN the input text has leading or trailing whitespace, a trailing slash, a `.git` suffix on the repo, a query string, a fragment, or extra path segments after the repo, THE Input_Parser SHALL ignore those parts and return the RepoRef.
4. IF the input text is empty, contains a host other than `github.com` or `www.github.com`, has fewer than two path segments, has an owner or repo containing characters outside letters, digits, hyphen, underscore and dot, or has an owner or repo that is exactly `.` or `..`, THEN THE Input_Parser SHALL return an Ingestion_Error of kind `invalid-input`.
5. IF the URL host merely contains `github.com` as a substring (for example `github.com.evil.example` or `evilgithub.com`), THEN THE Input_Parser SHALL return an Ingestion_Error of kind `invalid-input`.
6. THE Input_Parser SHALL treat owner and repo case-insensitively for validation and SHALL preserve the case the user typed in the returned RepoRef.
7. FOR ALL valid RepoRef values, formatting the RepoRef as `owner/repo` and parsing the result SHALL produce an equal RepoRef (round-trip property).
8. FOR ALL input strings, THE Input_Parser SHALL return either a RepoRef or an Ingestion_Error and SHALL complete without throwing.

### Requirement 2: Fetch repository metadata and file tree

**User Story:** As a visitor, I want the full file layout of the repo, so that the manor has a room for every folder and an object for every file.

#### Acceptance Criteria

1. WHEN a RepoRef is accepted, THE Ingestion_Service SHALL request repository metadata from API_Host and record the default branch name in the RepoSnapshot.
2. WHEN the default branch is known, THE Ingestion_Service SHALL request the file tree with exactly one recursive git trees call to API_Host.
3. THE Ingestion_Service SHALL record a File_Entry with `path`, `type` and `size` for every entry returned by the git trees call, with `size` present for every `blob` entry.
4. WHEN GitHub marks the tree response as truncated, THE Ingestion_Service SHALL set the Truncated_Flag to true in the RepoSnapshot.
5. WHEN GitHub does not mark the tree response as truncated, THE Ingestion_Service SHALL set the Truncated_Flag to false.
6. IF the git trees response contains more entries than the Tree_Entry_Limit, THEN THE Ingestion_Service SHALL return an Ingestion_Error of kind `too-large`.
7. FOR ALL RepoSnapshot values built from a tree response, every path in the tree response SHALL appear in exactly one File_Entry of the RepoSnapshot, and the RepoSnapshot SHALL contain no File_Entry whose path is absent from the tree response.
8. FOR ALL RepoSnapshot values, THE RepoSnapshot SHALL contain no two File_Entry values with the same path.

### Requirement 3: Derive last-changed dates from one commit lookup per top-level folder

**User Story:** As a visitor, I want to know how recently each part of the repo changed, so that neglected areas show up as dust and darkness.

#### Acceptance Criteria

1. WHEN the file tree has been fetched, THE Folder_Selector SHALL choose the Selected_Folders from the Top_Level_Folder values, ranking them by the number of `blob` entries beneath each folder in descending order, with ties broken by folder name in ascending order, and keeping at most the Folder_Cap.
2. WHEN the Selected_Folders have been chosen, THE Ingestion_Service SHALL make exactly one request per Selected_Folder to `GET /repos/{owner}/{repo}/commits?path={folder}&sha={default_branch}&per_page=1` on API_Host, with the folder name percent-encoded.
3. WHEN the file tree contains at least one `blob` entry in the Root_Bucket, THE Ingestion_Service SHALL make exactly one request to `GET /repos/{owner}/{repo}/commits?sha={default_branch}&per_page=1` on API_Host.
4. THE Staleness_Calculator SHALL set the Last_Changed of each Selected_Folder to the date of its Folder_Commit_Result, and the Last_Changed of the Root_Bucket to the date of its Folder_Commit_Result.
5. THE Staleness_Calculator SHALL set the Last_Changed of each File_Entry to the Last_Changed of the Top_Level_Folder in which the File_Entry sits, and the Last_Changed of each File_Entry in the Root_Bucket to the Last_Changed of the Root_Bucket.
6. WHEN a Top_Level_Folder is not a Selected_Folder, THE Staleness_Calculator SHALL set the Last_Changed of that Top_Level_Folder and of every File_Entry beneath it to Ancient.
7. WHEN the commits call for a Selected_Folder or the Root_Bucket returns no commit, THE Staleness_Calculator SHALL set the Last_Changed of that folder or bucket and of every File_Entry in it to Ancient.
8. IF a commit date is later than Fetch_Time, THEN THE Staleness_Calculator SHALL set that date to Fetch_Time.
9. IF a commit date cannot be parsed as a date, THEN THE Staleness_Calculator SHALL ignore that Folder_Commit_Result and treat the folder or bucket as having no commit.
10. THE Staleness_Calculator SHALL produce the same Last_Changed values for the same Folder_Commit_Results regardless of the order of the Folder_Commit_Results.
11. FOR ALL inputs, every Last_Changed date produced by THE Staleness_Calculator SHALL be less than or equal to Fetch_Time.
12. FOR ALL File_Entry values in a RepoSnapshot, THE RepoSnapshot SHALL hold exactly one Last_Changed value, either a date or Ancient.
13. FOR ALL File_Entry values in a RepoSnapshot, the Last_Changed of the File_Entry SHALL equal the Last_Changed of the Top_Level_Folder in which the File_Entry sits, or the Last_Changed of the Root_Bucket for a File_Entry in the Root_Bucket.
14. IF the repository has no commits, THEN THE Ingestion_Service SHALL mark every File_Entry as Ancient.

### Requirement 4: Fetch Kiro files from the raw host

**User Story:** As a Kiro user, I want the repo's specs, steering and hooks read in, so that the manor can show how the project was planned.

#### Acceptance Criteria

1. WHEN the file tree contains paths under `.kiro/specs/`, THE Ingestion_Service SHALL fetch `requirements.md`, `design.md` and `tasks.md` of every spec folder from Raw_Host.
2. WHEN the file tree contains `.md` files under `.kiro/steering/`, THE Ingestion_Service SHALL fetch every such file from Raw_Host.
3. WHEN the file tree contains entries under `.kiro/hooks/`, THE Ingestion_Service SHALL record the entry names of the hooks folder in the RepoSnapshot without fetching their contents.
4. THE Ingestion_Service SHALL fetch Kiro_Files from Raw_Host and SHALL NOT fetch Kiro_Files from API_Host.
5. WHEN the file tree contains no `.kiro` folder, THE Ingestion_Service SHALL record Kiro_Files as absent in the RepoSnapshot and SHALL continue without error.
6. IF a spec document listed in the file tree cannot be fetched, THEN THE Ingestion_Service SHALL record that document as unavailable and SHALL continue with the remaining documents.
7. THE Ingestion_Service SHALL keep at most 6 Raw_Host requests in flight at the same time.
8. THE Ingestion_Service SHALL store each fetched document as its original text in the RepoSnapshot.

### Requirement 5: Count tasks in tasks.md

**User Story:** As a Kiro user, I want task progress counted accurately, so that candles show how much of each spec is done.

#### Acceptance Criteria

1. THE Task_Counter SHALL count a line as a done task when, after leading whitespace and a list marker (`-`, `*` or `+`), the line begins with `[x]` or `[X]`.
2. THE Task_Counter SHALL count a line as an open task when, after leading whitespace and a list marker, the line begins with `[ ]`.
3. THE Task_Counter SHALL count nested tasks at any indentation depth.
4. THE Task_Counter SHALL ignore lines inside fenced code blocks.
5. THE Task_Counter SHALL return a result with `done`, `open` and `total` where `total` equals `done` plus `open`.
6. WHEN the text contains no checkboxes, THE Task_Counter SHALL return `done` 0, `open` 0 and `total` 0.
7. FOR ALL input strings, THE Task_Counter SHALL return a `done` value less than or equal to its `total` value, and a `done` value greater than or equal to 0.
8. FOR ALL input strings, THE Task_Counter SHALL complete without throwing.
9. FOR ALL tasks.md texts, appending one done checkbox line to the text SHALL increase `done` by 1 and `total` by 1 (metamorphic property).

### Requirement 6: Scan code files for TODO and FIXME markers

**User Story:** As a developer, I want unfinished work found in the code, so that ghosts appear next to the files that carry it.

#### Acceptance Criteria

1. THE Code_File_Selector SHALL exclude files with binary extensions, lockfiles, minified files (names ending in `.min.js` or `.min.css`), and files under vendored or generated directories (`node_modules`, `vendor`, `dist`, `build`, `.git`).
2. THE Code_File_Selector SHALL exclude files whose size exceeds the Scan_Size_Cap.
3. THE Code_File_Selector SHALL order eligible files by the Last_Changed of the folder they sit in with the most recent date first and Ancient last, then by `size` descending, then by path in ascending order.
4. THE Code_File_Selector SHALL return at most the Scan_Limit files.
5. THE Code_File_Selector SHALL return the same selection for the same File_Entry list regardless of the order of the entries.
6. WHEN files have been selected, THE Ingestion_Service SHALL fetch each selected file's text from Raw_Host and SHALL NOT fetch it from API_Host.
7. THE Todo_Scanner SHALL return a Todo_Marker for each line of file text that contains the whole word `TODO` or `FIXME` in upper case.
8. THE Todo_Scanner SHALL set the `line` of each Todo_Marker to the 1-based number of the line that contains the marker, counting lines separated by `\n`, `\r\n` or `\r`.
9. THE Todo_Scanner SHALL set the `text` of each Todo_Marker to the trimmed line content truncated to 200 characters.
10. IF a selected file cannot be fetched, THEN THE Ingestion_Service SHALL skip that file and SHALL continue with the remaining files.
11. FOR ALL file texts, every Todo_Marker returned by THE Todo_Scanner SHALL have a `line` value that is at least 1 and at most the number of lines in the file text.
12. FOR ALL file texts, the Todo_Scanner SHALL return Todo_Markers in ascending order of `line`.
13. FOR ALL RepoSnapshot values, every Todo_Marker SHALL reference a `path` that exists as a blob File_Entry in the same RepoSnapshot.

### Requirement 7: Handle the optional access token safely

**User Story:** As a visitor hitting the rate limit, I want to enter a personal access token without it being kept anywhere, so that I can continue safely.

#### Acceptance Criteria

1. WHERE a personal access token has been entered, THE Ingestion_Service SHALL send the token only in the `Authorization` header of requests to API_Host.
2. WHERE a personal access token has been entered, THE Token_Holder SHALL keep the token in memory only.
3. THE Ingestion_Service SHALL NOT write the token to `localStorage`, `sessionStorage`, cookies, IndexedDB, or the Cache API.
4. THE Ingestion_Service SHALL NOT include the token in any URL, query string, console output, error message, or RepoSnapshot.
5. THE Ingestion_Service SHALL NOT send the token to Raw_Host.
6. WHEN the page is reloaded, THE Token_Holder SHALL hold no token.
7. FOR ALL Ingestion_Error values and RepoSnapshot values produced while a token is held, the serialized text of the value SHALL NOT contain the token string.

### Requirement 8: Report typed, recoverable errors

**User Story:** As a visitor, I want a clear explanation when ingestion fails and a way to keep exploring, so that I am never stuck on a dead end.

#### Acceptance Criteria

1. IF the input is not a valid github.com repo reference, THEN THE Ingestion_Service SHALL return an Ingestion_Error of kind `invalid-input` without sending any network request.
2. IF API_Host responds with status 404 for the repository, THEN THE Ingestion_Service SHALL return an Ingestion_Error of kind `not-found` whose message states that the repository does not exist or may be private.
3. IF API_Host responds with status 401, or with status 403 that is not a rate-limit response, THEN THE Ingestion_Service SHALL return an Ingestion_Error of kind `private-repo`.
4. IF API_Host responds with a rate-limit response (status 429, or status 403 with `x-ratelimit-remaining` equal to 0), THEN THE Ingestion_Service SHALL return an Ingestion_Error of kind `rate-limited` that includes the reset time taken from the `x-ratelimit-reset` header as an ISO 8601 date.
5. IF a network request exceeds the Request_Timeout, THEN THE Ingestion_Service SHALL abort the request and return an Ingestion_Error of kind `timeout`.
6. IF the repository exceeds the Tree_Entry_Limit, THEN THE Ingestion_Service SHALL return an Ingestion_Error of kind `too-large`.
7. THE Ingestion_Service SHALL include in every Ingestion_Error a `demoRepos` list containing all Demo_Repos, so that the interface can offer a way back to the demo repos.
8. THE Ingestion_Service SHALL give every Ingestion_Error a plain-language message of at most 200 characters that names the failure cause.
9. THE Ingestion_Service SHALL return failures as Ingestion_Error values and SHALL NOT let an untyped exception escape to callers.
10. IF a network failure occurs that matches none of the kinds above, THEN THE Ingestion_Service SHALL return an Ingestion_Error of kind `timeout` when the browser reports no response, and otherwise SHALL return an Ingestion_Error of kind `not-found`.
11. WHEN a `rate-limited` error is returned and no token is held, THE Ingestion_Service SHALL include in the message a hint that entering a personal access token raises the limit.

### Requirement 9: Load demo snapshots without network calls

**User Story:** As a visitor or judge, I want the demo repos to load instantly and reliably, so that the demo never fails.

#### Acceptance Criteria

1. WHEN a visitor selects a Demo_Repos entry, THE Demo_Loader SHALL load the matching `public/demo/*.json` snapshot and return a RepoSnapshot.
2. WHEN THE Demo_Loader loads a snapshot, THE Demo_Loader SHALL send no request to API_Host, Raw_Host, or any origin other than the application's own origin.
3. THE Demo_Loader SHALL work while the browser is offline once the application assets are loaded.
4. IF a demo JSON file is missing or does not parse into a valid RepoSnapshot, THEN THE Demo_Loader SHALL return an Ingestion_Error that includes the `demoRepos` list.
5. THE Snapshot_Serializer SHALL convert a RepoSnapshot to JSON text and back.
6. FOR ALL valid RepoSnapshot values, serializing then parsing then serializing SHALL produce text equal to the first serialized text, and parsing the serialized text SHALL produce a RepoSnapshot equal to the original (round-trip property).
7. IF JSON text does not describe a valid RepoSnapshot, THEN THE Snapshot_Serializer SHALL return a descriptive error instead of a partial RepoSnapshot.
8. THE Demo_Repos SHALL number exactly 3, each with a snapshot file in `public/demo/`.

### Requirement 10: Keep ingestion pure at the core and typed at the boundary

**User Story:** As a maintainer, I want parsing separated from networking and strongly typed, so that the logic is property-testable and the later stages can trust the snapshot.

#### Acceptance Criteria

1. THE Input_Parser, Folder_Selector, Staleness_Calculator, Task_Counter, Code_File_Selector, Todo_Scanner and Snapshot_Serializer SHALL be implemented as pure functions in `src/core/` that import no React, three, DOM, or fetch API.
2. THE Ingestion_Service SHALL contain all network code and SHALL reside in `src/data/`.
3. THE RepoSnapshot, File_Entry, Last_Changed, Todo_Marker, Kiro_Files, RepoRef and Ingestion_Error types SHALL be defined in `src/core/types.ts`.
4. THE Ingestion_Service SHALL apply the Request_Timeout to every network request.
5. WHEN ingestion completes, THE Ingestion_Service SHALL return a RepoSnapshot that records the RepoRef, default branch, Fetch_Time, Truncated_Flag, File_Entry list, Kiro_Files, and Todo_Marker list.
6. FOR ALL RepoSnapshot values, THE RepoSnapshot SHALL contain no authentication data and no values derived from the token.

### Requirement 11: Stay within the unauthenticated API request budget

**User Story:** As a visitor without a token, I want ingestion to use few GitHub API requests, so that I can load several repos within the 60-requests-per-hour unauthenticated limit.

#### Acceptance Criteria

1. THE Ingestion_Service SHALL send at most the API_Request_Budget of 16 requests to API_Host during one full ingestion of any repository.
2. THE Ingestion_Service SHALL send at most 13 commits requests to API_Host during one full ingestion, comprising at most 12 Selected_Folder requests and at most 1 Root_Bucket request.
3. THE Ingestion_Service SHALL NOT count requests to Raw_Host toward the API_Request_Budget.
4. THE Ingestion_Service SHALL count every retried request toward the API_Request_Budget.
5. FOR ALL repositories regardless of the number of Top_Level_Folder values, commits, or files, the number of API_Host requests in one full ingestion SHALL be less than or equal to 16.
