---
inclusion: manual
---
# Kiro usage log

Notes for the write-up: how this project uses Kiro beyond specs and steering. Keep it factual; add to it when hooks, MCP servers or property-test findings change.

## Specs

Three specs in `.kiro/specs/`, each requirements-first with a design that states numbered correctness properties:

- `repo-ingestion`: GitHub repo to a `RepoSnapshot` (24 properties).
- `haunting-rules`: snapshot to the `HauntingModel` of rooms, ghosts, the Spec Wing and the report (32 properties).
- `manor-generator`: model to a `ManorPlan` and the 3D scene (19 properties).

Property tests name the property they check (`Feature: <spec>, Property <n>: <title>`) and live in the file the task names.

## Agent hooks (`.kiro/hooks/`)

All four use Kiro's v1 hook format (`version`, `hooks[]` with `trigger`, `matcher`, `action`) and the `PostFileSave` trigger. File triggers fire on files the agent saves, not on manual editor saves. A command action's output is not sent back to the agent on `PostFileSave`, and each of these hooks must report or judge something. So each one is an `agent` action that tells the agent what to run and how to report it.

| Hook file | Fires on | What it automates |
|---|---|---|
| `test-core-on-save.json` | any file under `src/core/` | Runs `npm test` (unit and property tests) and reports each failure with file, test name, assertion, and the fast-check counterexample and seed. |
| `regenerate-demo-on-ingestion-change.json` | `src/data/**` or `scripts/build-demo.ts` | Runs `npm run build-demo` against the three real demo repos, then `npm run check-demo`, which parses every `public/demo/*.json` with `parseSnapshot` and builds a model and plan from it. It reports per-file counts, and quotes the file and parser message on failure. |
| `readme-features-sync.json` | any `.kiro/specs/*/tasks.md` | Rewrites only the `## Features` section of `README.md` from the tasks marked `[x]`, in plain language. |
| `rule-of-meaning-check.json` | files under `src/scene/` except tests | Reviews the diff against `spooky-but-readable.md` and flags each problem: a visual effect with no data or matching report entry, a fourth saturated colour, emission outside flames, ghosts, windows and portraits, roughness below 0.7, or motion that ignores reduced motion. Read-only. |

`scripts/check-demo.ts` (`npm run check-demo`) was added for the second hook, so the check gives the same result every time instead of being left to the agent's judgement.

## MCP servers (`.kiro/settings/mcp.json`)

The config is kept at `docs/mcp.json` and copied to `.kiro/settings/mcp.json` by hand. The agent is not allowed to write to `.kiro/settings/`.

| Server | How it runs | Why |
|---|---|---|
| `context7` | `npx -y @upstash/context7-mcp`, no key | Current docs for three, @react-three/fiber, drei, @react-three/postprocessing and fast-check. These libraries change API between minor versions, for example drei's `useGLTF` Draco path and postprocessing's `ToneMapping` effect. `resolve-library-id` and `query-docs` are auto-approved because they only read. |
| `github` | `ghcr.io/github/github-mcp-server` in Docker, `GITHUB_READ_ONLY=1`, `GITHUB_TOOLSETS=repos` | Fetching real repo trees and files as test fixtures and for demo snapshots. Read-only mode drops every write tool. The `repos` toolset limits it to repository content. Nothing is auto-approved. |

No secrets are stored. The GitHub token is the `${GITHUB_TOKEN}` reference, which Kiro expands from the environment after you approve the variable. Use a fine-grained token with public-repo read access only.

## Property-based tests run, and what they caught

Optional PBT tasks run in this pass, each marked `[x]` in its `tasks.md`:

- **repo-ingestion:** 2.5 (Property 4), 3.6 (8), 3.9 (11), 4.3 (14), 6.2 (23), 8.6 (24).
- **haunting-rules:** 7.3 (Property 23, rule of meaning), 7.9 (29, report order), 7.13 (32, palette closure).
- **manor-generator:** 2.8 (Property 6, no overlap), 2.12 (10, reachability), 4.5 (1, determinism), 4.10 (13, File_Objects inside their room), 4.12 (15, ghosts, candles, portraits and clocks inside their container). The layout tasks 2.9 to 2.11, 2.13 and 2.14 were already covered by `src/core/layout.property.test.ts` and are marked done too.

### Bugs and spec defects found

1. **Code bug: `.` and `..` accepted as owner or repo, escaping `/repos/`.**
   - **What happened:** `parseRepoInput("../x")` returned `{ owner: "..", repo: "x" }`. The metadata request URL `https://api.github.com/repos/../x` then resolved to `https://api.github.com/x`. `a/..` resolved to `/repos/`.
   - **Caught by:** the property "a parsed RepoRef's API path stays under `/repos/{owner}/{repo}`", added next to Property 4 in `src/core/input.property.test.ts` once its generator was biased toward edge names.
   - **Fix:** `src/core/input.ts` rejects `.` and `..`. Requirement 1.4 now says so, and a regression test pins it.
2. **Spec contradiction: Requirement 1.3 against Requirement 1.7 for repo names ending in `.git`.**
   - **What happened:** Requirement 1.3 strips a `.git` suffix, so `{ owner: "a", repo: "x.git" }` formats to `a/x.git` and parses back as `repo: "x"`. `{ repo: ".git" }` is rejected outright.
   - **Caught by:** repo-ingestion Property 4 (round trip), shrunk counterexample `{"owner":"a","repo":"x.git"}`.
   - **Fix:** the design's Property 4 now defines a valid RepoRef to exclude a `.git` suffix. The parser keeps the Requirement 1.3 behaviour.
3. **Spec ambiguity: owner `github.com` or `www.github.com`.**
   - **What happened:** `github.com/a` is read as a URL with one path segment and rejected, so `{ owner: "github.com", repo: "a" }` cannot round-trip.
   - **Caught by:** repo-ingestion Property 4, shrunk counterexample `{"owner":"github.com","repo":"a"}`, plus the `GitHub.com` and `www.github.com` variants.
   - **Fix:** the definition excludes those owners. GitHub account names cannot contain dots.

Items 1 to 3 were invisible to the first run. With 500 uniformly random 1 to 20 character names, the property passed. Biasing the generator toward edge names (`.`, `..`, `x.git`, `github.com`, and so on) found all three within 1,000 runs per seed.

### Test mistakes the properties exposed (not product bugs)

- **Task 8.6 oracle:** the oracle forgot that `.kiro` is a top-level folder with blobs and so gets its own commit lookup. The counterexample was `{ folders: [], withKiro: true }`: 3 API requests where the oracle expected 2. The service was right and the test was fixed.

### Properties that held, and how coverage was checked

- **No failures:** repo-ingestion 8, 11, 14 and 23 (round trip and rejection of mutated text, including `__proto__`-style record keys), haunting-rules 23, 29 and 32, and manor-generator 1, 6, 10, 13 and 15.
- **Coverage, so a pass means something:**
  - In 300 samples of the shared snapshot generator, 74% produce ghosts, 83% a lit Spec Wing, 57% candles, and 21% upper floors.
  - It never fills a room past the 25-file cap, so `plan.property.test.ts` adds a busy-repo generator. In 200 samples, 72% reach upper floors, 18% reach 3 floors, 10% hide files past the cap, and the largest has 10 ghosts.
- **Finding:** Property 24's retry clause (Requirement 11.4) is vacuous today. `ingestRepo` never retries, so the budget holds structurally: 2 + at most 12 + at most 1 = 15, which is within 16. If retries are added, this property is the guard.
