# Implementation Plan: Repo Ingestion

## Overview

The plan builds the pure logic in `src/core/` first (types, errors, input parsing, staleness, task counting, TODO scanning, snapshot serialization), each with its fast-check property tests beside it. The network shell in `src/data/` comes second: token holder, GitHub client, fetch pool, ingestion service, and demo loader. Demo snapshots and a static boundary test finish the work. All code is TypeScript in strict mode, tested with Vitest and fast-check.

Architecture constraints that apply to every task:
- Network code (`fetch`) appears only in `src/data/`.
- `src/core/` is pure: no React, three, DOM, or fetch imports.
- Every type that crosses a module boundary is defined in `src/core/types.ts`.
- Property tests are named `name.property.test.ts`, sit beside the module, use at least 100 runs, and carry the tag `Feature: repo-ingestion, Property {n}: {title}`.

## Tasks

- [x] 1. Set up project, shared types, and error construction
  - [x] 1.1 Scaffold the Vite + React 18 + TypeScript project
    - Create `package.json`, `tsconfig.json` (strict on), `vite.config.ts`, and Vitest config
    - Add dependencies `vitest` and `fast-check`
    - Add scripts `dev`, `build`, `test` (`vitest --run`), and `test:watch`
    - Create `src/` and `src/core/`, `src/data/` directories
    - _Requirements: 10.1, 10.2_

  - [x] 1.2 Define all shared types in `src/core/types.ts`
    - Add `RepoRef`, `FileEntryType`, `LastChanged` (tagged union), `FileEntry`, `TodoMarker`, `SpecDocs`, `KiroFiles`, `RepoSnapshot`, `IngestionErrorKind`, `DemoRepoRef`, `IngestionError`, `FolderCommitResult`
    - Add a `TaskCounts` type (`done`, `open`, `total`) for the Task_Counter result
    - _Requirements: 10.3, 10.5, 2.3, 3.12, 8.7_

  - [x] 1.3 Implement `src/core/errors.ts`
    - Export `DEMO_REPOS` (exactly 3 `DemoRepoRef` entries, defined here so `core/input.ts` can use them without importing from `src/data/`) with these values:
      - id `manor`, label "Codebase Manor (this repo, with its Kiro specs)", owner `Eminence14`, repo `codebase-manor`
      - id `express`, label "Express (lively and well kept)", owner `expressjs`, repo `express`
      - id `atom`, label "Atom (abandoned in 2022)", owner `atom`, repo `atom`
    - Export `makeIngestionError(kind, context)` that fills `demoRepos` with all `DEMO_REPOS`, builds a plain-language message of at most 200 characters (truncating interpolated values), and sets `resetTime` only for `rate-limited`
    - Add the token hint to `rate-limited` messages when the context says no token is held
    - _Requirements: 8.2, 8.4, 8.7, 8.8, 8.11, 9.8_

  - [ ]* 1.4 Write property test for error construction
    - File: `src/core/errors.property.test.ts`
    - **Property 22: Every constructed error carries the full demo repo list and a bounded message**
    - **Validates: Requirements 8.7, 8.8**

- [x] 2. Implement the Input_Parser
  - [x] 2.1 Implement `parseRepoInput` and `formatRepoRef` in `src/core/input.ts`
    - Trim, detect URL versus bare form, and compare the host exactly against `github.com` and `www.github.com` (never by substring), with scheme `http` or `https`
    - Take the first two non-empty path segments, strip a trailing `.git`, ignore query, fragment, and extra segments
    - Validate owner and repo against `^[A-Za-z0-9_.-]+$`, preserve case
    - Return `makeIngestionError("invalid-input", ...)` on any failure and never throw
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 8.1_

  - [ ]* 2.2 Write property test for well-formed input
    - File: `src/core/input.property.test.ts`
    - **Property 1: Parsing succeeds for well-formed owner/repo and URL inputs, ignoring decoration**
    - **Validates: Requirements 1.1, 1.2, 1.3**

  - [ ]* 2.3 Write property test for malformed input
    - **Property 2: Malformed input is rejected**
    - **Validates: Requirements 1.4**

  - [ ]* 2.4 Write property test for case handling
    - **Property 3: Case is validated insensitively but preserved on output**
    - **Validates: Requirements 1.6**

  - [ ]* 2.5 Write property test for the format and parse round trip
    - **Property 4: Input parsing round-trips through formatting**
    - **Validates: Requirements 1.7**

  - [ ]* 2.6 Write property test for totality
    - **Property 5: Input parsing never throws**
    - **Validates: Requirements 1.8**

  - [ ]* 2.7 Write unit tests for host spoofing
    - File: `src/core/input.test.ts`
    - Table of attacker hosts such as `github.com.evil.example`, `evilgithub.com`, `notgithub.com/o/r`, and userinfo tricks, all returning `invalid-input`
    - _Requirements: 1.5_

- [x] 3. Implement tree mapping, folder selection, and staleness
  - [x] 3.1 Implement `buildEntries` in `src/core/staleness.ts`
    - Pure function from tree response items (`path`, `type`, `size`) to `FileEntry[]` with `lastChanged` initialised to `ancient`
    - Include `size` for every blob, omit it for trees, and drop duplicate paths so no two entries share a path
    - _Requirements: 2.3, 2.7, 2.8_

  - [x] 3.2 Implement `selectFolders` in `src/core/staleness.ts`
    - Group blobs by Top_Level_Folder, rank by blob count descending then name ascending, return at most 12
    - _Requirements: 3.1_

  - [x] 3.3 Implement `computeLastChanged` in `src/core/staleness.ts`
    - Inputs: entries, `FolderCommitResult[]`, Fetch_Time
    - Assign each entry the date of its Top_Level_Folder or the Root_Bucket result, and `ancient` for unselected folders, missing commits, or unparsable dates
    - Clamp dates later than Fetch_Time to Fetch_Time
    - Result must not depend on the order of the commit results
    - _Requirements: 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 3.13, 3.14_

  - [ ]* 3.4 Write property test for tree mapping
    - File: `src/core/staleness.property.test.ts`
    - **Property 6: Tree-to-entries mapping is a bijection on path**
    - **Validates: Requirements 2.7, 2.8**

  - [ ]* 3.5 Write property test for folder selection
    - **Property 7: Folder selection ranks by blob count and caps at Folder_Cap**
    - **Validates: Requirements 3.1**

  - [ ]* 3.6 Write property test for date assignment
    - **Property 8: Staleness computation assigns dates only to selected, committed folders**
    - **Validates: Requirements 3.4, 3.5, 3.6, 3.7**

  - [ ]* 3.7 Write property test for order independence
    - **Property 9: Staleness computation is order-independent**
    - **Validates: Requirements 3.10**

  - [ ]* 3.8 Write property test for date clamping
    - **Property 10: Every derived date is clamped to at most Fetch_Time**
    - **Validates: Requirements 3.8, 3.9, 3.11**

  - [ ]* 3.9 Write property test for folder-level inheritance
    - **Property 11: Folder-level Last_Changed inheritance**
    - **Validates: Requirements 3.12, 3.13**

  - [ ]* 3.10 Write unit tests for staleness edge cases
    - File: `src/core/staleness.test.ts`
    - A fixed malformed-date example and the no-commits case where every entry is `ancient`
    - _Requirements: 3.9, 3.14_

- [x] 4. Implement the Task_Counter
  - [x] 4.1 Implement `countTasks` in `src/core/kiro.ts`
    - Count `[x]`/`[X]` as done and `[ ]` as open after leading whitespace and a `-`, `*`, or `+` marker, at any depth
    - Skip lines inside fenced code blocks
    - Return `{ done, open, total }` with `total = done + open`, and never throw
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8_

  - [ ]* 4.2 Write property test for count accuracy
    - File: `src/core/kiro.property.test.ts`
    - **Property 13: Task counting is accurate for arbitrarily nested checkbox markdown**
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.5**

  - [ ]* 4.3 Write property test for count invariants
    - **Property 14: Task counts are always non-negative and internally consistent**
    - **Validates: Requirements 5.7, 5.8**

  - [ ]* 4.4 Write property test for the append metamorphic relation
    - **Property 15: Appending a done checkbox line is a metamorphic +1 on done and total**
    - **Validates: Requirements 5.9**

  - [ ]* 4.5 Write unit tests for task counting
    - File: `src/core/kiro.test.ts`
    - Fenced code block exclusion and the all-zero result for text without checkboxes
    - _Requirements: 5.4, 5.6_

- [x] 5. Implement code file selection and TODO scanning
  - [x] 5.1 Implement `selectCodeFiles` in `src/core/todos.ts`
    - Exclude binary extensions, lockfiles, `.min.js`/`.min.css`, files under `node_modules`, `vendor`, `dist`, `build`, `.git`, and blobs over 200 000 bytes
    - Sort by `lastChanged` (newest date first, `ancient` last), then size descending, then path ascending; return at most 40
    - Result must not depend on input order
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_

  - [x] 5.2 Implement `scanTodos` and `collectTodoMarkers` in `src/core/todos.ts`
    - `scanTodos(text, path)`: whole-word upper-case `TODO` and `FIXME`, 1-based lines split on `\n`, `\r\n`, or `\r`, `text` trimmed and cut to 200 characters, sorted by ascending line
    - `collectTodoMarkers(entries, fileTexts)`: runs the scan only for paths that are blob entries, so every marker references a real blob
    - _Requirements: 6.7, 6.8, 6.9, 6.11, 6.12, 6.13_

  - [ ]* 5.3 Write property test for file exclusion
    - File: `src/core/todos.property.test.ts`
    - **Property 16: Code file selection excludes ineligible files**
    - **Validates: Requirements 6.1, 6.2**

  - [ ]* 5.4 Write property test for ranking and cap
    - **Property 17: Code file selection ranks by staleness, then size, then path, and caps at Scan_Limit**
    - **Validates: Requirements 6.3, 6.4**

  - [ ]* 5.5 Write property test for selection order independence
    - **Property 18: Code file selection is order-independent**
    - **Validates: Requirements 6.5**

  - [ ]* 5.6 Write property test for marker scanning
    - **Property 19: TODO/FIXME scanning finds every marker at the correct line with correctly trimmed text**
    - **Validates: Requirements 6.7, 6.8, 6.9, 6.11, 6.12**

  - [ ]* 5.7 Write property test for marker paths
    - **Property 20: Every TODO marker references a real blob entry**
    - **Validates: Requirements 6.13**

  - [x] 5.8 Write unit tests for scanning examples
    - File: `src/core/todos.test.ts`
    - Fixed examples for `TODOS`, lowercase `todo`, mixed line endings, and long-line truncation
    - _Requirements: 6.7, 6.8, 6.9_

- [x] 6. Implement the Snapshot_Serializer
  - [x] 6.1 Implement `serializeSnapshot` and `parseSnapshot` in `src/core/snapshot.ts`
    - Serialize with stable key order so serialize, parse, serialize yields identical text
    - `parseSnapshot` validates every field and type by hand (no runtime schema library), and returns an `IngestionError` with a descriptive message instead of a partial snapshot
    - _Requirements: 9.5, 9.6, 9.7_

  - [ ]* 6.2 Write property test for snapshot round trip and rejection
    - File: `src/core/snapshot.property.test.ts`
    - **Property 23: Snapshot serialization round-trips**
    - **Validates: Requirements 9.5, 9.6, 9.7**

  - [ ]* 6.3 Write property test for token absence in serialized output
    - **Property 21: The token string never appears in serialized output**
    - **Validates: Requirements 7.7, 10.6**

  - [ ]* 6.4 Write unit tests for snapshot parsing
    - File: `src/core/snapshot.test.ts`
    - Missing field, wrong type, and non-JSON text each return an error
    - _Requirements: 9.7_

- [x] 7. Checkpoint - Ensure all core tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 8. Implement the network shell in `src/data/`
  - [x] 8.1 Implement `src/data/tokenHolder.ts`
    - Module-scoped `let token`, exporting `setToken`, `clearToken`, `getToken`
    - No use of `localStorage`, `sessionStorage`, cookies, IndexedDB, or the Cache API
    - _Requirements: 7.2, 7.3, 7.6_

  - [x] 8.2 Implement `src/data/githubClient.ts`
    - `githubApiRequest(path, opts)`: builds the `Authorization: Bearer` header only when a token is given, applies a 10 s `AbortController` timeout, and maps statuses to `IngestionError` (404 `not-found`, 401 or non-rate-limit 403 `private-repo`, 429 or 403 with `x-ratelimit-remaining: 0` `rate-limited` with `resetTime` from `x-ratelimit-reset` as ISO 8601, timeout or no response `timeout`, other failures `not-found`)
    - `rawHostRequest(url, opts)`: same timeout, never sends `Authorization`
    - Catch all exceptions and return `IngestionError`; never log the token
    - This file and `ingestionService.ts` are the only places that call `fetch`, together with `demoLoader.ts` for same-origin requests
    - _Requirements: 7.1, 7.4, 7.5, 8.2, 8.3, 8.4, 8.5, 8.9, 8.10, 10.2, 10.4_

  - [x] 8.3 Implement the concurrency pool in `src/data/pool.ts`
    - `runPool(tasks, limit)` keeps at most `limit` (6 for Raw_Host) tasks in flight and preserves result order
    - _Requirements: 4.7_

  - [ ]* 8.4 Write property test for pool concurrency
    - File: `src/data/ingestionService.property.test.ts`
    - **Property 12: Raw_Host fetch concurrency never exceeds the cap**
    - **Validates: Requirements 4.7**

  - [x] 8.5 Implement `ingestRepo` in `src/data/ingestionService.ts`
    - Follow the design pipeline: parse input, repo metadata, recursive tree, `too-large` check before any commit request, `buildEntries`, `selectFolders`, folder and Root_Bucket commit lookups with percent-encoded folder names, `computeLastChanged`
    - Fetch `.kiro` spec docs and steering files and the selected code files from Raw_Host through the pool; record hook names from the tree without fetching; treat an unfetchable file as unavailable or skipped
    - Count every API_Host request including retries and enforce the 16-request budget, at most 12 folder commit requests and 1 Root_Bucket request
    - Assemble the `RepoSnapshot` with `repoRef`, `defaultBranch`, `fetchTime`, `truncated`, `entries`, `kiroFiles` (null when no `.kiro`), and `todoMarkers`; never include the token
    - Never throw past the module boundary
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 2.6, 3.2, 3.3, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.8, 6.6, 6.10, 8.1, 8.6, 8.9, 10.4, 10.5, 11.1, 11.2, 11.3, 11.4_

  - [ ]* 8.6 Write property test for the API request budget
    - File: `src/data/ingestionService.property.test.ts` (same file as task 8.4)
    - Use a request-counting mock client with 0 to 50 folders, random blob counts, and simulated transient failures
    - **Property 24: The API request budget holds for every repository shape**
    - **Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5**

  - [ ]* 8.7 Write unit tests for ingestion orchestration
    - File: `src/data/ingestionService.test.ts`
    - Call sequencing for metadata, tree, and commits; Kiro file discovery and the no-`.kiro` case; Raw_Host-only fetching of Kiro and scanned files; partial-failure continuation; the HTTP-status-to-error-kind table; the rate-limit token hint; `too-large` before commit requests; a complete snapshot has every required field
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 2.6, 3.2, 3.3, 3.14, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 6.6, 6.10, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.9, 8.10, 8.11, 10.5_

  - [ ]* 8.8 Write unit tests for token safety
    - File: `src/data/tokenSafety.test.ts`
    - Spy on `localStorage`, `sessionStorage`, `document.cookie`, IndexedDB, and Cache API during a mocked ingestion with a token held
    - Assert the token appears only in API_Host `Authorization` headers, never in a URL, console output, error message, or snapshot, and never on Raw_Host requests
    - Assert a fresh module import holds no token
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_

  - [x] 8.9 Implement `src/data/demoLoader.ts`
    - Re-export `DEMO_REPOS` from `src/core/errors.ts`
    - `loadDemoRepo(id)` fetches `/demo/{id}.json` from the same origin only, validates with `parseSnapshot`, and returns an `IngestionError` with `demoRepos` on a missing file, HTTP failure, or invalid content
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.8_

  - [ ]* 8.10 Write unit tests for the demo loader
    - File: `src/data/demoLoader.test.ts`
    - Each of the 3 demo ids loads a valid snapshot, only same-origin requests are made, and a missing or malformed file returns an error with `demoRepos`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.8_

- [x] 9. Add demo snapshots and the regeneration script
  - [x] 9.1 Write `scripts/build-demo.ts`
    - Run `ingestRepo` for each entry in `DEMO_REPOS` (`manor`, `express`, `atom`), serialize with `serializeSnapshot`, and write `public/demo/manor.json`, `public/demo/express.json`, and `public/demo/atom.json`
    - Reads an optional token from an environment variable and never writes it to output
    - _Requirements: 9.5, 9.8, 7.7_

  - [x] 9.2 Create the 3 initial demo snapshot files in `public/demo/`
    - Create `public/demo/manor.json`, `public/demo/express.json`, and `public/demo/atom.json`
    - Hand-authored small but valid snapshots, one per `DEMO_REPOS` id, covering a repo with `.kiro` content (`manor`), a repo without `.kiro` (`express`), and a repo with TODO markers (`atom`)
    - They are placeholders until `scripts/build-demo.ts` regenerates them from real repos
    - _Requirements: 9.1, 9.8_

- [ ] 10. Enforce module boundaries
  - [ ]* 10.1 Write a static boundary test
    - File: `src/boundaries.test.ts`
    - Walk `src/core/` sources and assert no import of `react`, `three`, `@react-three/*`, or any `src/data/` module, and no use of `fetch`, `window`, or `document`
    - Assert `fetch(` appears only in `src/data/`
    - _Requirements: 10.1, 10.2_

- [x] 11. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- Each task references specific requirements for traceability, and each property test names its design property.
- Deviations from the design's module table: `buildEntries` (needed for Property 6) lives in `src/core/staleness.ts`; `collectTodoMarkers` (needed for Property 20) lives in `src/core/todos.ts`; `DEMO_REPOS` and `makeIngestionError` live in `src/core/errors.ts` because `core/input.ts` must build errors with demo repos without importing from `src/data/`; Property 22 therefore sits in `src/core/errors.property.test.ts`; the promise pool lives in `src/data/pool.ts`.
- The 3 demo repos are `manor` (Eminence14/codebase-manor), `express` (expressjs/express), and `atom` (atom/atom), defined in task 1.3 and kept in sync with `public/demo/manor.json`, `express.json`, and `atom.json`.
- The Context7 MCP should be consulted for fast-check APIs before writing property tests, per `tech.md`.
- This workflow only produces planning artifacts. Begin implementation by opening this file and choosing "Start task" on a task item.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["1.4", "2.1", "3.1", "4.1", "5.1", "6.1"] },
    { "id": 4, "tasks": ["2.2", "3.2", "3.4", "4.2", "5.2", "6.2"] },
    { "id": 5, "tasks": ["2.3", "3.3", "3.5", "4.3", "5.3", "6.3"] },
    { "id": 6, "tasks": ["2.4", "3.6", "4.4", "5.4", "6.4"] },
    { "id": 7, "tasks": ["2.5", "3.7", "4.5", "5.5"] },
    { "id": 8, "tasks": ["2.6", "3.8", "5.6"] },
    { "id": 9, "tasks": ["2.7", "3.9", "5.7"] },
    { "id": 10, "tasks": ["3.10", "5.8"] },
    { "id": 11, "tasks": ["7"] },
    { "id": 12, "tasks": ["8.1", "8.2", "8.3", "8.9", "9.2"] },
    { "id": 13, "tasks": ["8.4", "8.5", "8.10"] },
    { "id": 14, "tasks": ["8.6", "8.7", "8.8", "9.1", "10.1"] },
    { "id": 15, "tasks": ["11"] }
  ]
}
```
