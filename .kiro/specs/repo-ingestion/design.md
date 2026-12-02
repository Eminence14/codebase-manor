# Design Document

## Overview

Repo ingestion is the first stage of the Codebase Manor pipeline: it turns a user's text input ("owner/repo" or a github.com URL) into a fully-typed `RepoSnapshot` that every later stage (`core/plan.ts`, `scene/`, `ui/`) can trust. The feature has two halves that must never mix:

- A **pure core** (`src/core/`) that parses input, selects folders, derives staleness, counts tasks, selects and scans code files, and serializes snapshots. These functions take plain data in and return plain data out, with no I/O, so they are property-tested with fast-check.
- A **network shell** (`src/data/`) that is the only code allowed to call `fetch`. It talks to `api.github.com` (API_Host) and `raw.githubusercontent.com` (Raw_Host), respects the 16-request API budget, applies timeouts, and maps failures to typed `Ingestion_Error` values.

A third path, the **demo loader**, bypasses the network shell entirely and reads pre-generated JSON from `public/demo/`, going through the same `Snapshot_Serializer` used to persist and validate real snapshots.

The design keeps all three paths converging on one typed contract, `RepoSnapshot`, defined once in `src/core/types.ts`.

## Architecture

```mermaid
flowchart TB
    subgraph UI["src/ui/ (not built here)"]
        Input["Repo input box"]
    end

    subgraph Core["src/core/ — pure, no fetch/React/DOM"]
        Parser["input.ts\nInput_Parser"]
        FolderSel["staleness.ts\nFolder_Selector"]
        StaleCalc["staleness.ts\nStaleness_Calculator"]
        TaskCount["kiro.ts\nTask_Counter"]
        CodeSel["todos.ts\nCode_File_Selector"]
        TodoScan["todos.ts\nTodo_Scanner"]
        Serializer["snapshot.ts\nSnapshot_Serializer"]
        Types["types.ts\nRepoSnapshot, File_Entry,\nIngestion_Error, ..."]
    end

    subgraph Data["src/data/ — the only fetch call site"]
        Ingestion["ingestionService.ts\nIngestion_Service"]
        TokenHolder["tokenHolder.ts\nToken_Holder"]
        DemoLoader["demoLoader.ts\nDemo_Loader"]
        HttpClient["githubClient.ts\ntimeout + error mapping"]
    end

    Input --> Ingestion
    Ingestion --> Parser
    Ingestion --> HttpClient
    HttpClient -->|api.github.com| API[("API_Host")]
    HttpClient -->|raw.githubusercontent.com| RAW[("Raw_Host")]
    Ingestion --> FolderSel
    Ingestion --> StaleCalc
    Ingestion --> TaskCount
    Ingestion --> CodeSel
    Ingestion --> TodoScan
    Ingestion --> TokenHolder
    Ingestion --> Types
    DemoLoader --> Serializer
    Ingestion -.->|optional persistence/tests| Serializer
```

### Why this split

`src/core/` must be importable in a Node test runner with zero network stubs, because fast-check will run each property hundreds of times. Putting `Folder_Selector`, `Staleness_Calculator`, `Task_Counter`, `Code_File_Selector`, and `Todo_Scanner` in core means the only thing `Ingestion_Service` does with their output is sequence the network calls that feed them and assemble the final `RepoSnapshot`. This mirrors the hard rule in `tech.md`: "`src/core/` is pure TypeScript: no React, no three, no DOM, no fetch" and "Network code lives only in `src/data/`."

### Module layout

| File | Responsibility | Exports |
|---|---|---|
| `src/core/types.ts` | All shared types | `RepoSnapshot`, `RepoRef`, `File_Entry`, `LastChanged`, `KiroFiles`, `TodoMarker`, `IngestionError`, `FolderCommitResult` |
| `src/core/input.ts` | Parse and validate repo references | `parseRepoInput`, `formatRepoRef` |
| `src/core/staleness.ts` | Folder selection and last-changed derivation | `selectFolders`, `computeLastChanged` |
| `src/core/kiro.ts` | Checkbox counting for tasks.md | `countTasks` |
| `src/core/todos.ts` | Code file selection and TODO/FIXME scanning | `selectCodeFiles`, `scanTodos` |
| `src/core/snapshot.ts` | Snapshot (de)serialization | `serializeSnapshot`, `parseSnapshot` |
| `src/data/githubClient.ts` | Low-level fetch wrapper: timeout, auth header, status → `IngestionError` mapping | `githubApiRequest`, `rawHostRequest` |
| `src/data/tokenHolder.ts` | In-memory token storage | `TokenHolder` class/module |
| `src/data/ingestionService.ts` | Orchestrates the full ingestion pipeline | `ingestRepo(input, options)` |
| `src/data/demoLoader.ts` | Loads and validates demo snapshots | `loadDemoRepo(id)`, `DEMO_REPOS` |

## Components and Interfaces

### `src/core/types.ts`

```ts
export interface RepoRef {
  owner: string;
  repo: string;
}

export type FileEntryType = "blob" | "tree";

export type LastChanged = { kind: "date"; value: string /* ISO 8601 */ } | { kind: "ancient" };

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
```

All boundary-crossing types live here, satisfying Requirement 10.3. `LastChanged` is modeled as a tagged union rather than `string | "ancient"` so that core and later consumers get exhaustive narrowing without magic-string comparisons.

### `src/core/input.ts` — Input_Parser

```ts
function parseRepoInput(input: string): RepoRef | IngestionError;
function formatRepoRef(ref: RepoRef): string; // "owner/repo"
```

Parsing strategy:
1. Trim whitespace.
2. If the trimmed text contains `://` or starts with `github.com`/`www.github.com`, parse it as a URL. Validate `host` is exactly `github.com` or `www.github.com` (never substring-matched, satisfying 1.5) and scheme is `http`/`https`.
3. Otherwise treat it as a bare `owner/repo` form.
4. In both cases, split the remaining path on `/`, take the first two non-empty segments as owner/repo, strip a trailing `.git` from repo, and ignore query strings, fragments, and any further path segments.
5. Validate owner/repo against `^[A-Za-z0-9_.-]+$` (case preserved, validated case-insensitively per 1.6 — in practice the character class is already case-insensitive, so validation is case-independent by construction).
6. Any failure returns `{ kind: "invalid-input", message, demoRepos }` without touching the network.

### `src/data/githubClient.ts`

A thin wrapper around `fetch` used by `Ingestion_Service` for every API_Host and Raw_Host call:

```ts
interface GithubClientOptions {
  token?: string;
  timeoutMs: number; // Request_Timeout = 10000
  signal?: AbortSignal;
}

function githubApiRequest(path: string, opts: GithubClientOptions): Promise<Response | IngestionError>;
function rawHostRequest(url: string, opts: { timeoutMs: number }): Promise<Response | IngestionError>;
```

`githubApiRequest` builds the `Authorization: Bearer {token}` header only when a token is present, attaches an `AbortController` timeout, and maps non-2xx responses to `IngestionError` per the rules in Requirement 8 (404 → `not-found`, 401 / non-rate-limited 403 → `private-repo`, 429 or rate-limited 403 → `rate-limited` with `x-ratelimit-reset` converted to ISO 8601, network-level failure with no response → `timeout`, anything else → `not-found`). `rawHostRequest` never attaches the `Authorization` header, enforcing Requirement 7.5.

### `src/data/tokenHolder.ts` — Token_Holder

A module-scoped (non-exported) `let token: string | undefined` with `setToken`, `clearToken`, `getToken`. Nothing in this module or any caller ever writes to `localStorage`, `sessionStorage`, cookies, IndexedDB, or the Cache API — enforced by code review and by a unit test that spies on those globals during an ingestion run. Because it is a plain module-level variable, a page reload naturally clears it (Requirement 7.6).

### `src/data/ingestionService.ts` — Ingestion_Service

```ts
interface IngestOptions {
  token?: string;
  signal?: AbortSignal;
}

async function ingestRepo(input: string, options?: IngestOptions): Promise<RepoSnapshot | IngestionError>;
```

Pipeline, each step short-circuiting to an `IngestionError` on failure:

1. `parseRepoInput(input)` — 0 requests.
2. `GET /repos/{owner}/{repo}` — repository metadata (default branch). 1 request.
3. `GET /repos/{owner}/{repo}/git/trees/{default_branch}?recursive=1` — file tree. 1 request. If `truncated: true` in the response, set `Truncated_Flag`. If the entry count exceeds `Tree_Entry_Limit` (50 000), return `too-large` immediately, before any commit requests are made.
4. Build `FileEntry[]` from the tree response (path, type, size for blobs).
5. `selectFolders(entries)` (pure, from `staleness.ts`) → `Selected_Folders`, at most `Folder_Cap` (12).
6. For each Selected_Folder, `GET /repos/{owner}/{repo}/commits?path={folder}&sha={branch}&per_page=1` (folder percent-encoded). At most 12 requests.
7. If the Root_Bucket has at least one blob, `GET /repos/{owner}/{repo}/commits?sha={branch}&per_page=1`. At most 1 request.
8. `computeLastChanged(entries, folderCommitResults, fetchTime)` (pure, from `staleness.ts`) → per-entry `LastChanged`.
9. If `.kiro/specs/*` or `.kiro/steering/*.md` paths exist in the tree, fetch the relevant files from Raw_Host with a concurrency cap of 6 in-flight requests (e.g. a small promise-pool helper). Record `.kiro/hooks/*` entry names directly from the tree with no fetch.
10. `selectCodeFiles(entries)` (pure, from `todos.ts`) → at most `Scan_Limit` (40) candidate paths; fetch each from Raw_Host (same concurrency pool); run `scanTodos(text, path)` (pure) on each successfully fetched file; skip failures per 6.10.
11. Assemble and return the `RepoSnapshot`.

Step 2–3 and 6–7 total at most `1 + 1 + 12 + 1 = 15` API_Host requests, one under the 16 budget, leaving the documented spare request. Raw_Host fetches (steps 9–10) are uncounted per Requirement 11.3. Every `githubApiRequest`/`rawHostRequest` call — including retries — increments a per-ingestion counter that the service asserts never exceeds 16; this assertion is also what the property test in Correctness Properties exercises against a mocked client.

### `src/data/demoLoader.ts` — Demo_Loader

```ts
const DEMO_REPOS: DemoRepoRef[]; // exactly 3 entries

async function loadDemoRepo(id: string): Promise<RepoSnapshot | IngestionError>;
```

Fetches `public/demo/{id}.json` via same-origin `fetch` (no API_Host/Raw_Host contact), then calls the pure `parseSnapshot` from `snapshot.ts` to validate structure. On parse failure or HTTP failure, returns an `IngestionError` with kind `not-found`-equivalent but always populated with `demoRepos` (Requirement 9.4).

## Data Models

Shown fully in Components and Interfaces above (`RepoSnapshot` and its nested types). Key invariants carried into the Correctness Properties:

- `entries` has no duplicate `path` values (Req 2.8) and covers exactly the tree response paths (Req 2.7).
- Every `FileEntry.lastChanged` equals the `LastChanged` of its Top_Level_Folder or the Root_Bucket (Req 3.13).
- Every `TodoMarker.path` references an existing blob `FileEntry` (Req 6.13).
- `IngestionError` and `RepoSnapshot` never contain the token string (Req 7.7).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*


### Property 1: Parsing succeeds for well-formed owner/repo and URL inputs, ignoring decoration

*For any* valid owner and repo strings, formatting them as a bare `owner/repo` string, a `https://github.com/owner/repo` URL, or either of those forms wrapped with any combination of leading/trailing whitespace, a trailing slash, a `.git` suffix on repo, a query string, a fragment, or extra path segments, SHALL cause `parseRepoInput` to return a `RepoRef` with exactly that owner and repo.

**Validates: Requirements 1.1, 1.2, 1.3**

### Property 2: Malformed input is rejected

*For any* string that is empty, has a host other than `github.com`/`www.github.com` (including one with fewer than two path segments), or has an owner or repo containing a character outside letters, digits, hyphen, underscore and dot, `parseRepoInput` SHALL return an `IngestionError` of kind `invalid-input`.

**Validates: Requirements 1.4**

### Property 3: Case is validated insensitively but preserved on output

*For any* valid `owner/repo` string, re-casing any subset of its letters SHALL not change whether `parseRepoInput` accepts it, and whenever it is accepted the returned `RepoRef` SHALL contain exactly the characters (including case) that were in the input.

**Validates: Requirements 1.6**

### Property 4: Input parsing round-trips through formatting

*For all* valid `RepoRef` values, formatting the value with `formatRepoRef` and parsing the result with `parseRepoInput` SHALL produce a `RepoRef` equal to the original.

A valid `RepoRef` here has an owner and a repo made of letters, digits, hyphen, underscore and dot (Requirement 1.4), and additionally: neither is `.` or `..`; the owner is not `github.com` or `www.github.com` (any case), which `owner/repo` text cannot tell apart from a URL; and the repo does not end in `.git` (any case), a suffix Requirement 1.3 strips. Running this property found that the plain Requirement 1.4 definition admits all three. GitHub account names cannot contain dots, and a typed `.git` suffix cannot be told apart from part of the name, so the definition excludes those two. `.` and `..` also made the API request escape `/repos/{owner}/{repo}`, so the parser now rejects them (Requirement 1.4).

**Validates: Requirements 1.7**

### Property 5: Input parsing never throws

*For all* input strings, including arbitrary unicode and malformed text, `parseRepoInput` SHALL return either a `RepoRef` or an `IngestionError` and SHALL complete without throwing.

**Validates: Requirements 1.8**

### Property 6: Tree-to-entries mapping is a bijection on path

*For any* list of distinct-path tree items (`path`, `type`, `size` for blobs), building `FileEntry[]` from that list SHALL produce exactly one `FileEntry` per input path, no `FileEntry` whose path is absent from the input, and no two `FileEntry` values sharing a path.

**Validates: Requirements 2.7, 2.8**

### Property 7: Folder selection ranks by blob count and caps at Folder_Cap

*For any* set of Top_Level_Folder names each annotated with a blob count, `selectFolders` SHALL return at most 12 folders, ordered by blob count descending with ties broken by name ascending, and that result SHALL equal the first 12 entries of an independently-sorted reference ordering of the same input.

**Validates: Requirements 3.1**

### Property 8: Staleness computation assigns dates only to selected, committed folders

*For any* list of `FileEntry` values grouped under top-level folders and a Root_Bucket, and any set of `FolderCommitResult` values for a subset of those folders/root, computing `LastChanged` SHALL mark every entry under a folder absent from the selected set, or under a folder/root whose commit result has no date, as `ancient`, and SHALL mark every entry under a folder/root with a dated commit result as that date.

**Validates: Requirements 3.4, 3.5, 3.6, 3.7**

### Property 9: Staleness computation is order-independent

*For any* `FileEntry` list and `FolderCommitResult` list, shuffling the order of the `FolderCommitResult` list SHALL not change the `LastChanged` value computed for any `FileEntry`.

**Validates: Requirements 3.10**

### Property 10: Every derived date is clamped to at most Fetch_Time

*For any* `FileEntry` list, `FolderCommitResult` list (including dates after Fetch_Time), and malformed date strings interspersed among valid ones, every `LastChanged` of kind `date` produced by the Staleness_Calculator SHALL have a value less than or equal to Fetch_Time, and every malformed date SHALL cause its folder or bucket to be treated as having no commit rather than throwing.

**Validates: Requirements 3.8, 3.9, 3.11**

### Property 11: Folder-level Last_Changed inheritance

*For any* `FileEntry` list nested under top-level folders and a Root_Bucket, and any `FolderCommitResult` list, every `FileEntry`'s `LastChanged` SHALL equal exactly the `LastChanged` independently computed for the Top_Level_Folder it sits under, or for the Root_Bucket when the entry's path has no `/`.

**Validates: Requirements 3.12, 3.13**

### Property 12: Raw_Host fetch concurrency never exceeds the cap

*For any* number of files queued for Raw_Host fetching, running the fetch pool against an instrumented client SHALL never allow more than 6 requests to be in flight at the same time.

**Validates: Requirements 4.7**

### Property 13: Task counting is accurate for arbitrarily nested checkbox markdown

*For any* generated markdown text composed of done checkbox lines (`[x]`/`[X]` after whitespace and a list marker), open checkbox lines (`[ ]`), and non-checkbox noise lines at arbitrary indentation depth, `countTasks` SHALL return `done` equal to the number of generated done lines, `open` equal to the number of generated open lines, and `total` equal to `done + open`.

**Validates: Requirements 5.1, 5.2, 5.3, 5.5**

### Property 14: Task counts are always non-negative and internally consistent

*For all* input strings, including arbitrary non-markdown text, `countTasks` SHALL return a `done` value that is at least 0 and at most `total`, and SHALL complete without throwing.

**Validates: Requirements 5.7, 5.8**

### Property 15: Appending a done checkbox line is a metamorphic +1 on done and total

*For any* tasks.md text, counting it, then appending a single well-formed done checkbox line and a newline and counting again, SHALL increase `done` by exactly 1, increase `total` by exactly 1, and leave `open` unchanged.

**Validates: Requirements 5.9**

### Property 16: Code file selection excludes ineligible files

*For any* list of `FileEntry` values with a random mix of binary extensions, lockfile names, `.min.js`/`.min.css` names, paths under `node_modules`/`vendor`/`dist`/`build`/`.git`, and files exceeding the Scan_Size_Cap, `selectCodeFiles` SHALL exclude every such entry and SHALL only return entries that match none of those exclusions.

**Validates: Requirements 6.1, 6.2**

### Property 17: Code file selection ranks by staleness, then size, then path, and caps at Scan_Limit

*For any* list of eligible `FileEntry` values with random `LastChanged` (dates and `ancient`), `size`, and `path`, `selectCodeFiles` SHALL return at most 40 files, equal to the first 40 of an independently-sorted reference ordering by `LastChanged` descending (dated before `ancient`), then `size` descending, then `path` ascending.

**Validates: Requirements 6.3, 6.4**

### Property 18: Code file selection is order-independent

*For any* list of `FileEntry` values, shuffling the list before calling `selectCodeFiles` SHALL produce the same selected path list in the same rank order as the unshuffled input.

**Validates: Requirements 6.5**

### Property 19: TODO/FIXME scanning finds every marker at the correct line with correctly trimmed text

*For any* multi-line text built by inserting `TODO` or `FIXME` whole-word markers into randomly chosen lines, using any mix of `\n`, `\r\n`, and `\r` line endings, `scanTodos` SHALL return one `TodoMarker` per inserted marker with its correct 1-based line number, a `text` equal to that line trimmed and truncated to 200 characters, SHALL not match near-miss substrings (e.g. `TODOS`, lowercase `todo`), SHALL return every `line` value between 1 and the input's line count inclusive, and SHALL return the markers sorted by ascending `line`.

**Validates: Requirements 6.7, 6.8, 6.9, 6.11, 6.12**

### Property 20: Every TODO marker references a real blob entry

*For any* `FileEntry` list and any subset of its blob paths given synthetic file text, assembling `TodoMarker[]` from the scan results of that subset SHALL only ever produce markers whose `path` is one of the given blob paths.

**Validates: Requirements 6.13**

### Property 21: The token string never appears in serialized output

*For any* token string and any `RepoSnapshot` or `IngestionError` value constructed independently of that token, serializing the value to JSON SHALL NOT contain the token string as a substring.

**Validates: Requirements 7.7, 10.6**

### Property 22: Every constructed error carries the full demo repo list and a bounded message

*For any* `IngestionErrorKind` and any interpolated values (repo names, folder names, reset times) used to build its message, the resulting `IngestionError` SHALL have a `demoRepos` list equal to all 3 `Demo_Repos`, and a `message` of at most 200 characters.

**Validates: Requirements 8.7, 8.8**

### Property 23: Snapshot serialization round-trips

*For all* valid `RepoSnapshot` values, parsing the JSON text produced by `serializeSnapshot` SHALL produce a `RepoSnapshot` equal to the original, and serializing that parsed result again SHALL produce text identical to the first serialization. *For any* JSON text produced by structurally mutating a valid serialized snapshot (missing field, wrong type, extraneous garbage), `parseSnapshot` SHALL return a descriptive error and SHALL NOT return a partially-populated `RepoSnapshot`.

**Validates: Requirements 9.5, 9.6, 9.7**

### Property 24: The API request budget holds for every repository shape

*For any* number of top-level folders (0 to 50) each with a random blob count, any Root_Bucket blob count, and any number of simulated transient failures that trigger retries on individual calls, running `ingestRepo` against a request-counting mock client SHALL make at most 16 total requests to API_Host (counting every retry), at most 13 of which are commits requests (at most 12 for folders, at most 1 for the Root_Bucket), while requests to Raw_Host remain uncounted toward that budget.

**Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5**

## Error Handling

`IngestionError` is the single failure channel for everything in `src/data/`; nothing in the pipeline throws past a module boundary (Requirement 8.9).

| Condition | `kind` | Source |
|---|---|---|
| Input fails `parseRepoInput` | `invalid-input` | Before any request is sent (Req 8.1) |
| API_Host 404 on repo metadata or tree | `not-found` | Message states the repo may not exist or may be private (Req 8.2) |
| API_Host 401, or 403 without rate-limit headers | `private-repo` | Req 8.3 |
| API_Host 429, or 403 with `x-ratelimit-remaining: 0` | `rate-limited` | `resetTime` from `x-ratelimit-reset`; message hints at a token when none is held (Req 8.4, 8.11) |
| Any single request exceeds 10s | `timeout` | Request aborted via `AbortController` (Req 8.5) |
| Tree entry count > 50 000 | `too-large` | Checked before any commit requests fire (Req 8.6) |
| Browser reports no response at all | `timeout` | Req 8.10 |
| Any other network failure | `not-found` | Req 8.10 fallback |

Every `IngestionError` is built through one shared constructor (`makeIngestionError(kind, context)`) so that `demoRepos` and the 200-character message cap (Property 22) are enforced in one place rather than at each call site. Partial failures that are not fatal to the whole ingestion — a single unreachable spec doc (Req 4.6) or an unfetchable scanned file (Req 6.10) — are caught locally in `ingestionService.ts` and recorded as "unavailable"/skipped rather than surfaced as an `IngestionError`, so one bad file never aborts the snapshot.

The `Demo_Loader` reuses the same `IngestionError` shape when a demo file is missing or fails `parseSnapshot`, always populating `demoRepos` (Req 9.4), so the UI has one error type to branch on regardless of entry path (real repo or demo).

## Testing Strategy

**Property-based tests** (fast-check, minimum 100 iterations each, one test per property, tagged `Feature: repo-ingestion, Property {n}: {property text}`) cover the 24 properties above. Each lives beside its module:

- `src/core/input.test.ts` / `input.property.test.ts` — Properties 1–5
- `src/core/staleness.property.test.ts` — Properties 6–11
- `src/data/ingestionService.property.test.ts` — Properties 12, 24 (require a mocked `githubClient`/`rawHostRequest`, so they live in `src/data/` even though they drive pure core functions underneath)
- `src/core/kiro.property.test.ts` — Properties 13–15
- `src/core/todos.property.test.ts` — Properties 16–20
- `src/data/tokenHolder.property.test.ts` or `src/core/snapshot.property.test.ts` — Property 21 (snapshot/error serialization is pure; token generation is the only "data"-flavored input, so this test only needs a plain string generator, no network mocking)
- `src/data/ingestionService.test.ts` — Property 22 (error construction)
- `src/core/snapshot.property.test.ts` — Property 23

**Unit tests** (Vitest, example-based) cover the branches that don't vary meaningfully with input and were classified INTEGRATION, EXAMPLE, or EDGE_CASE in the prework:

- Input parsing: the `github.com` substring-spoofing edge case (1.5) as a small table of attacker hosts.
- Ingestion orchestration: exactly-one-call sequencing for metadata/tree/commits (2.1–2.6, 3.2–3.3), `.kiro` file discovery and absence handling (4.1–4.6), Raw_Host-only call sites for Kiro files and scanned files (4.4, 6.6), partial-failure continuation (4.6, 6.10), the full HTTP-status-to-`IngestionError`-kind table (8.1–8.6, 8.9–8.11), and the architectural assembly test that a completed `RepoSnapshot` has every required field populated (10.5).
- Staleness edge cases: malformed commit dates (3.9, folded into Property 10's generator but also pinned with a fixed example) and the all-Ancient case when there are no commits at all (3.14).
- Task counting: fenced-code-block exclusion (5.4) and the all-zero base case on checkbox-free text (5.6).
- TODO scanning: the unfetchable-file skip-and-continue path (6.10, shared with the ingestion orchestration tests).
- Token safety: spy-based assertions that `localStorage`, `sessionStorage`, cookies, IndexedDB, and the Cache API are never touched during a full mocked ingestion while a token is held, that Raw_Host requests never carry an `Authorization` header, and that a fresh module import holds no token after reload (7.1–7.6).
- Demo loading: each of the 3 demo IDs loads a valid snapshot with no cross-origin calls, offline availability, and the missing/malformed-file error path (9.1–9.4, 9.8).
- Module boundaries: an import-restriction lint rule (or a static test walking the dependency graph) asserting nothing under `src/core/` imports `react`, `three`, `fetch`, or DOM globals, and that fetch calls only originate from `src/data/` (10.1, 10.2).

This split keeps the expensive, high-value randomized coverage on the pure transformation logic in `src/core/`, where 100+ iterations per run are cheap, and keeps the handful of network-sequencing and architectural assertions as fast, deterministic unit tests against mocked clients.
