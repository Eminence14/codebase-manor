---
inclusion: always
---

# Tech

## Stack
- Vite + React 18 + TypeScript (strict mode on).
- 3D: three, @react-three/fiber, @react-three/drei (PointerLockControls, KeyboardControls, OrbitControls, Text, Instances, useGLTF), @react-three/postprocessing (Vignette, Noise, Bloom).
- Tests: Vitest for unit tests, fast-check for property-based tests.
- Audio: the Web Audio API, no audio library. Only CC0 sound files.
- Models: low-poly GLB files exported from Blender with Draco compression, stored in `public/models/`. Anything without a model is built from primitives in code.
- Hosting: static build deployed from GitHub (Netlify or Vercel). No server, no database, no environment secrets.

## Data sources (all client-side)
- File tree: one call to `GET https://api.github.com/repos/{owner}/{repo}/git/trees/{default_branch}?recursive=1`.
- Default branch and repo metadata: `GET https://api.github.com/repos/{owner}/{repo}`.
- Staleness: one call to `GET /repos/{owner}/{repo}/commits?per_page=100`; paths not covered count as "ancient".
- File contents: `https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{path}`. These do not count against the GitHub API rate limit. Use them for `.kiro/**` and for scanning up to 40 code files for TODO and FIXME.
- Unauthenticated GitHub API limit is 60 requests per hour. An optional personal access token may be entered; it is held in memory only and never written to storage, logs or URLs.
- Demo repos ship as pre-generated manor plan JSON in `public/demo/` so the demo works with no network calls.

## Hard rules
- `src/core/` is pure TypeScript: no React, no three, no DOM, no fetch. It takes plain data in and returns plain data out, so it can be property-tested.
- Network code lives only in `src/data/`. Rendering lives only in `src/scene/` and `src/ui/`.
- Cap the manor: at most 12 rooms and 25 objects per room. Summarise the rest ("+140 more files") rather than rendering it.
- Use instancing for repeated props (books, candles, dust motes, furniture parts). Target 60 fps on a mid-range laptop and 30 fps on Intel UHD; the per-tier budget lives in `performance.md` (under 150 draw calls and 300k triangles on medium for Atom).
- Respect `prefers-reduced-motion`: no camera swoops, no flicker animation, static ghosts.
- Every fetch has a timeout, a clear error state (rate limited, not found, private, too large) and a path back to the demo repos.
- No analytics, no trackers, no third-party scripts.

## Commands
- `npm run dev` to develop, `npm run build` to build, `npm test` to run all tests once, `npm run test:watch` while working.

## Library documentation
When unsure of an API for three, @react-three/fiber, drei, postprocessing or fast-check, look it up through the Context7 MCP before writing code. Do not guess function names or props.
