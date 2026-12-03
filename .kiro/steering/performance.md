---
inclusion: always
---
# Performance budget

Target: 30 fps or better on an integrated-GPU laptop (Intel UHD, 4 GB RAM) at 1366 x 768, and no stutter when swooping into a room. Every change to `src/scene/` must keep these numbers.

## Budget (medium tier, Atom demo, exterior view)

- **Draw calls:** under 150 per frame, counting every pass, post-processing included. Now 63.
- **Triangles:** under 300k per frame. Now 155k.
- **Per-frame allocations:** none new. No `new`, `clone()`, array literals, closures or `toArray()` inside `useFrame`, pointer-move handlers or other per-frame paths. Reuse preallocated vectors and matrices, and ring buffers such as `FrameWindow`.
- **Shadow casters:** no new always-on ones. Only the merged house shell and room walls cast shadows. The shadow map is static: `shadowMap.autoUpdate = false`, baked when the plan mounts. Props, ghosts, flames and furniture never cast.
- **Shaders:** none may recompile while the scene is up. The point-light pool size, material kind and shadow map are fixed per tier. The governor only changes the pixel ratio and how many pool lights are lit, by setting unused ones to intensity 0.

## Tiers (`src/scene/quality.ts`)

| Setting | low | medium | high |
|---|---|---|---|
| Pixel ratio (max, governor floor) | 0.85, 0.7 | 1, 0.85 | 1.5, 1 |
| Shadows | off (contact patches only) | static, 1024, PCF | static, 2048, PCF soft |
| Warm point lights | 3 | 5 | 8 |
| MSAA | 0 | 0 | 0 |
| Bloom | off | on, 4 mip levels | on, 6 mip levels |
| Round-prop detail | coarse | fine | fine |
| Surface material | Lambert | Standard, roughness 0.85 to 1 | Standard, roughness 0.85 to 1 |
| Furniture | instanced primitives | instanced primitives | instanced GLB models |
| Plaster texture | 256 px | 256 px | 512 px |

- **Starting tier:** `detectTier` picks it from the WebGL renderer string, `hardwareConcurrency` and `deviceMemory`. Software, mobile and Intel integrated GPUs start on low. `?quality=low|medium|high` overrides detection, and the HUD Quality control saves the visitor's choice in `localStorage` (inside try/catch).
- **Governor:** it keeps a rolling 90-frame mean of frame time. When the mean stays above 24 ms, it steps down at most once every 3 s: first the pixel ratio to the tier floor, then lit lights down to 3, then the pixel ratio to 0.6. It never steps up.

## How the budget is met

- **Furniture:** every primitive part of every File_Object is one instance of a single unit box, which is one draw call. Books are instanced, and so are the contact patches under props.
- **Surfaces:** all walls, all floors, all trim and the plinth are each one merged mesh, built by `buildSurface`. Per-room grime, tint, fill and edge shading travel in vertex attributes, so there is one shared material per surface kind.
- **Dust:** the dust motes of every room are one instanced mesh, and they drift in the vertex shader. Dust sheets and cobwebs are one mesh each.
- **Post-processing:** Bloom, tone mapping, the colour grade, Vignette and Noise merge into the composer's passes, with no multisampling.
- **Startup and hidden tabs:** rendering pauses while the tab is hidden. All shaders compile up front, on the second frame, so the first swoop does not hitch.

## Measuring

- **Overlay:** open the app with `?debug=perf` to show fps, CPU and GPU ms, draw calls, triangles, programs, textures, geometries, the tier and the governor state. Counts come from `renderer.info` with `autoReset` off, so they cover the whole frame. GPU time comes from `EXT_disjoint_timer_query_webgl2` when the browser has it.
- **Scripts:** the same numbers are on `window.__manorPerf`.
- **Software rendering:** under headless SwiftShader, fps is meaningless, but draw calls and triangles still count.
