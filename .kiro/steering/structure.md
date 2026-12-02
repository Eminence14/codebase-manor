---
inclusion: always
---

# Structure

```
codebase-manor/
├─ .kiro/
│  ├─ steering/          product.md, tech.md, structure.md, spooky-but-readable.md
│  ├─ specs/             repo-ingestion/, haunting-rules/, manor-generator/
│  └─ hooks/             test-on-core-save, regenerate-demo-json, readme-features
├─ public/
│  ├─ models/            GLB props exported from Blender (Draco)
│  ├─ audio/             CC0 ambience loops
│  └─ demo/              pre-generated manor plans for the 3 demo repos
├─ scripts/
│  └─ build-demo.ts      regenerates public/demo/*.json from real repos
├─ src/
│  ├─ core/              PURE logic, no React/three/DOM/fetch
│  │  ├─ types.ts        RepoSnapshot, ManorPlan, Room, Prop, Haunting
│  │  ├─ staleness.ts    commit history -> staleness score per path
│  │  ├─ todos.ts        file text -> TODO/FIXME markers
│  │  ├─ kiro.ts         .kiro files -> specs, task counts, steering rules, hooks
│  │  ├─ hauntings.ts    RepoSnapshot -> Haunting[]
│  │  ├─ layout.ts       folders and files -> rooms and prop positions
│  │  ├─ plan.ts         combines all of the above into a ManorPlan
│  │  └─ *.test.ts       unit and property-based tests beside each module
│  ├─ data/              GitHub fetching, caching, rate-limit handling
│  ├─ scene/             react-three-fiber components: Manor, Room, props, lights, camera
│  ├─ ui/                landing page, inspect panel, haunting report, HUD
│  ├─ audio/             Web Audio ambience
│  └─ main.tsx
├─ LICENSE               MIT
└─ README.md
```

## Conventions
- One component per file in `scene/` and `ui/`, named in PascalCase. Core modules are camelCase and export pure functions.
- Data flows one way: `data/` fetches a `RepoSnapshot`, `core/plan.ts` turns it into a `ManorPlan`, `scene/` and `ui/` only render the plan. The scene never fetches and never computes hauntings.
- Every type that crosses a boundary is defined in `src/core/types.ts`.
- Tests sit beside the code as `name.test.ts`. Property tests are named `name.property.test.ts`.
- Never add `.kiro/` or anything inside it to `.gitignore`.
- Commit messages are short and in the imperative ("Add staleness scoring").
