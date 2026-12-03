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

## Polish pass 2: performance and the haunted look

**What changed.**
- **Quality tiers:** `src/scene/quality.ts` defines low, medium and high and picks the starting tier from the GPU string, cores and memory. `?quality=` overrides it, and the HUD Quality control saves the choice.
- **Governor:** it steps the pixel ratio and lit lights down when frames run over 24 ms, never faster than every 3 s, and never recompiles a shader.
- **Instancing and merging:**
  - Furniture went from one GLB clone per file (4 meshes for a bookshelf, with 6.6k triangles) to one instanced draw for all primitive parts; high instances the GLB sub-meshes.
  - Walls, floors, trim and plinth became one merged mesh each, with per-room data in vertex attributes.
  - Dust motes became one instanced mesh that drifts on the GPU.
- **Lights and post:** the shadow map is static. Point lights run 3, 5 or 8 per tier. There is no MSAA. Rendering pauses in hidden tabs, and shaders compile up front.
- **The look:**
  - Procedural plaster, floorboard, wood and stone textures.
  - Staleness-driven grime and baked edge AO in vertex colours, plus contact patches under props.
  - A palette-only colour grade (saturation -0.2, split tone toward Moon blue and Bone, lifted blacks).
- **Steering:** a new `performance.md` (inclusion always) holds the budget and the tier table, and `spooky-but-readable.md` gained a Texture section.
- **Spec-driven checks:**
  - The rule of meaning now covers texture. Stains and darkness come only from `grimeLevel(lightLevel)`, or from spec state for the Spec Wing.
  - Base texture detail is neutral greyscale, so the palette still sets every hue.

**How it was measured.**
- **Setup:** headless Edge on this laptop's real GPU, an Intel Iris Xe (integrated), at 1366 x 768 with vsync on, opening each demo with `?debug=perf`. This is not the target Intel UHD, which is roughly 2 to 2.5 times slower.
- **GPU timing:** GPU ms is read with `EXT_disjoint_timer_query_webgl2`.
- **The before build:** the "before" column is the previous commit (`ad1d243`) built in a git worktree with the same probe added and nothing else changed.
- **Swoop:** "swoop" is the p95 and the max rAF gap while flying into a room.
- **Discarded runs:** runs with vsync off were inconsistent (the same scene ranged from 6 to 664 fps), so they were dropped.

| Repo | Build | fps | CPU ms | GPU ms | Draw calls | Triangles | Programs | Swoop p95 / max ms |
|---|---|---|---|---|---|---|---|---|
| manor | before | 21 | 5.2 | 39.8 | 658 | 792k | 21 | 83 / 83 |
| manor | low | 60 | 3.4 | 2.9 | 97 | 77k | 15 | 17 / 17 |
| manor | medium | 60 | 3.0 | 7.1 | 105 | 82k | 37 | 17 / 17 |
| manor | high | 60 | 3.6 | 8.1 | 113 | 404k | 36 | 17 / 17 |
| express | before | 23 | 4.1 | 31.7 | 660 | 900k | 12 | 67 / 67 |
| express | low | 60 | 1.5 | 1.9 | 22 | 47k | 9 | 17 / 67 |
| express | medium | 60 | 1.0 | 7.1 | 30 | 47k | 23 | 17 / 34 |
| express | high | 60 | 1.4 | 8.1 | 38 | 439k | 22 | 17 / 17 |
| atom | before | 38 | 9.5 | 22.3 | 1638 | 1.95M | 21 | 34 / 50 |
| atom | low | 60 | 1.4 | 5.7 | 55 | 152k | 15 | 17 / 17 |
| atom | medium | 60 | 2.2 | 7.4 | 63 | 155k | 35 | 17 / 17 |
| atom | high | 59 | 2.1 | 16.1 | 73 | 973k | 34 | 34 / 50 |

- **Budget:** Atom on medium uses 63 draw calls and 155k triangles, against the 150 and 300k budget.
- **Triangle cost on high:** most of high's triangles are the 6.6k-triangle GLB bookshelves, which is why high is only auto-selected for discrete GPUs.
- **Programs:** the medium and high counts include the bloom passes.
- **Auto tier:** with no `?quality=`, this Iris Xe was auto-detected as low, as intended.

**Property tests in this pass, and what they caught.**
- **New property tests:**
  - `src/scene/quality.property.test.ts`: tier selection is total and deterministic and never throws on missing or junk `navigator` fields; software, mobile and Intel GPUs start on low; the tier never rises when cores or memory fall; overrides beat detection and junk never wins; the governor only steps down, respects the 3 s cooldown and the floors; and `FrameWindow` keeps an exact rolling mean.
  - `src/scene/surfaceGeometry.test.ts`: merged geometry is finite and consistent, every triangle winds outward, edges are darker than face centres, and the textures are deterministic and generate in under 100 ms.
  - `src/scene/lighting.property.test.ts`: grime is 0 when fresh and 1 when ancient, never rises as a room gets fresher, and grimier rooms are never brighter.
  - `src/scene/furnitureParts.test.ts`: every furniture part stays inside its slot.
- **Product bugs found by properties:** none in this pass. The winding and bounds properties passed first time on the new geometry builder.
- **Mistakes the tests exposed in my own work:**
  - **Texture generation was too slow.** The 100 ms texture-budget test failed at 128 ms. It was fixed by precomputing each noise lattice and evaluating value noise as separable whole-texture fields, bringing generation to about 40 ms for four textures at 256 px (warm run).
  - **One property returned the wrong value.** It returned an assertion's value, which fast-check read as `false`, so it was rewritten as a block body.
  - **The junk-input generator could produce a valid tier name.** It is now filtered out.

**Bugs found outside the tests.**
- **Swallowed type errors:** my own `tsc` output filter hid real type errors once. The check now runs `tsc` directly.
- **Emissive fill flattened texture:** the room fill was added after the texture, so dim rooms lost their texture. It is now modulated by the same detail and stain mask.