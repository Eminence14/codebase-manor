# Implementation Plan: Manor Generator

## Overview

The plan builds the pure half first (`src/core/layout.ts`, `src/core/plan.ts`), with fast-check property tests beside each module, then adds the rendering half (`src/scene/`, `src/audio/`, `src/ui/`) and wires everything in `src/ManorApp.tsx`. The language is TypeScript (strict), with Vitest and fast-check as in `.kiro/steering/tech.md`.

Rules that apply to every task:

- `src/core/` stays pure: no React, three, DOM or `fetch`, no random source, no clock (Requirements 1.2, 1.4).
- Every type that crosses a boundary lives in `src/core/types.ts` (Requirement 1.3).
- `src/scene/` and `src/ui/` only render the `ManorPlan`. They compute no hauntings and never request `api.github.com` or `raw.githubusercontent.com` (Requirements 9.1, 9.2, 20.4).
- Tests sit beside the code: `name.test.ts` and `name.property.test.ts`. Each property test uses `fc.assert(fc.property(...), { numRuns: 100 })` or more and is tagged `Feature: manor-generator, Property N: ...`.
- Look up three, @react-three/fiber, drei and fast-check APIs through the Context7 MCP before using them.
- `RepoSnapshot` and `HauntingModel` types and the `buildHauntingModel` arbitraries come from the repo-ingestion and haunting-rules specs. Reuse them. If they are missing from the workspace when a task starts, stop and ask the user.

## Tasks

- [x] 1. Add the ManorPlan types
  - In `src/core/types.ts`, add `Box`, `Door`, `Staircase`, `PlacementKind`, `Viewpoint`, `FileObjectKind`, `ObjectSlot`, `Placement`, `FileObject` and `ManorPlan` as given in the design, using only strings, finite numbers, booleans, arrays and plain objects
  - Confirm `RepoSnapshot`, `HauntingModel` and their nested types already exist in `src/core/types.ts`
  - _Requirements: 1.3, 1.6, 1.7, 8.2_

- [x] 2. Implement the pure layout engine (`src/core/layout.ts`)
  - [x] 2.1 Add constants, floor assignment, room sizing and row packing
    - Export `Floor_Height`, `Room_Height`, `Rooms_Per_Floor`, `Door_Width`, `Door_Clearance`, `Wall_Margin`, `Ghost_Range`, `Desk_Threshold`, `Chest_Threshold`, `Eye_Height`
    - Define `LayoutInput`, `LayoutResult`, `RoomSizingInput`
    - Implement `assignFloors`, `sizeRoomBox` (4 to 12 World_Units) and `packFloorRow` (every Box on a Floor shares one minimum `z`)
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 20.5_

  - [x] 2.2 Place the Hall_Box, Staircase and Landings
    - Implement `placeHallAndStaircase`: Hall_Box on Floor 0 in the middle third of the House_Bounds, Staircase inset by `Wall_Margin`, one Landing per Floor above 0 only when more than one Floor is used
    - The Hall_Box exists even with zero Rooms
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

  - [x] 2.3 Route Doors and Corridor_Boxes
    - Implement `routeDoors`: exactly one Door per Room_Box, `Door_Width` wide, on the room boundary, `opensInto` a Corridor_Box or the Hall_Box, with Corridor_Boxes recording the ids they connect
    - _Requirements: 4.1, 4.2, 4.3, 4.5_

  - [x] 2.4 Grow the Wing_Box and place Alcove_Boxes
    - Implement `growWingBox`: Floor 0 beside the main block, rows of Alcove_Boxes for any count from 0 upward when `lit`, a fixed size with a `boarded` Door when `boarded`, and one Wing Door into the Hall_Box or a Floor 0 Corridor_Box
    - _Requirements: 4.4, 5.1, 5.2, 5.3, 5.5_

  - [x] 2.5 Pack Object_Slots
    - Implement `packObjectSlots`: grid of footprints up to 1.6 by 1.0, `Wall_Margin` from every wall, `Door_Clearance` left empty, `height` non-decreasing with the slot index used for size ranking
    - Also pack the Hall_Box slots
    - _Requirements: 4.9, 6.4, 6.5_

  - [x] 2.6 Assemble `layoutManor` and the House_Bounds
    - Combine the helpers, compute the House_Bounds as the smallest Box containing every Room_Box, Hall_Box, Wing_Box and Corridor_Box, and keep the output deterministic with no random source
    - Handle zero Rooms and zero Alcoves without throwing
    - _Requirements: 1.4, 1.6, 1.8, 2.6, 2.8, 2.9, 20.5_

  - [ ]* 2.7 Write unit tests for layout
    - In `src/core/layout.test.ts`, pin Floor and Landing branching at exactly 0, 1, 4, 5 and 12 Rooms
    - Pin a boarded Wing_Box and a lit Wing_Box with 0 Alcoves
    - _Requirements: 2.1, 2.2, 3.4, 3.5, 5.3, 5.5_

  - [ ]* 2.8 Write property test for non-overlapping Boxes
    - Create `src/core/layout.property.test.ts` with a `LayoutInput` arbitrary (0 to 12 Rooms, 0 to 25 slots, boarded or lit with 0 to 20 alcoves, portraits and clocks)
    - **Property 6: No two Boxes overlap**
    - **Validates: Requirements 2.7**

  - [ ]* 2.9 Write property test for containment and minimal House_Bounds
    - **Property 7: Every structural Box lies inside the House_Bounds, and the House_Bounds is minimal**
    - **Validates: Requirements 2.8, 2.9**

  - [ ]* 2.10 Write property test for floor filling and front-face visibility
    - **Property 8: Floor-filling and front-face visibility**
    - **Validates: Requirements 2.10, 2.11**

  - [ ]* 2.11 Write property test for Staircase and Landings
    - **Property 9: The Staircase and every Landing are linked and contained**
    - **Validates: Requirements 3.8**

  - [ ]* 2.12 Write property test for reachability
    - Build the Circulation_Graph in the test from the `LayoutResult`
    - **Property 10: Every Room reaches the Grand Hall**
    - **Validates: Requirements 4.6, 4.7**

  - [ ]* 2.13 Write property test for Doors and clear doorways
    - **Property 11: Doors fit their walls and keep their doorways clear**
    - **Validates: Requirements 4.8, 4.9**

  - [ ]* 2.14 Write property test for Wing containment and boarded flag
    - **Property 12: The Wing_Box contains its own contents, and `boarded` tracks the Spec_Wing kind**
    - **Validates: Requirements 5.8, 5.9**

- [x] 3. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Implement the pure plan builder (`src/core/plan.ts`)
  - [x] 4.1 Implement the file helpers
    - Implement `collectRoomFiles` (blob entries beneath the folder, Root_Bucket for the Grand_Hall, same membership rule as haunting-rules), `rankAndCapFiles` (Ghost files first, then size descending, then path ascending, first 25), `classifyFileKind` and `githubBlobUrl` (percent-encode each path and branch segment, keep `/`)
    - _Requirements: 6.1, 6.2, 6.3, 6.6_

  - [x] 4.2 Implement the placement helpers
    - Implement `resolveReportEntryId`, `placeGhosts` (inside the Room, 1.0 to 2.2 above the Floor base, within `Ghost_Range` of the anchor File_Object, default position when unanchored), `placeCandles` (inside the Alcove_Box, distinct positions), `placePortraitsAndClocks` (inside the Wing_Box, portraits on walls facing in) and `buildViewpoint` (at `Eye_Height`, outside File_Object footprints, `lookAt` the Placement centre)
    - _Requirements: 6.7, 7.1, 7.2, 7.3, 7.4, 7.5, 8.3, 8.5_

  - [x] 4.3 Implement `buildManorPlan`
    - Compute slot counts, call `layoutManor` once, create File_Objects in rank order, then Placements for the Hall_Box (Grand_Hall `subjectId` or `null`), Rooms, Wing_Box (Boarded_Wing `subjectId` or `null`), Alcoves, Ghosts, Candles, Portraits and Clocks, with unique ids and Viewpoints
    - Embed the HauntingModel unchanged, never mutate inputs, build in HauntingModel order so output is independent of `entries` order
    - _Requirements: 1.1, 1.4, 1.5, 1.7, 1.8, 3.6, 3.7, 5.6, 5.7, 8.1, 8.2, 8.4, 20.6_

  - [ ]* 4.4 Write unit tests for the plan builder
    - In `src/core/plan.test.ts`, pin size classes at 19 999, 20 000, 199 999 and 200 000 bytes
    - Pin `githubBlobUrl` for a path with a space, `#` and non-ASCII characters
    - Build the Reference_Plan (12 Rooms of 25 files, 5 Ghosts per Room, 20 Alcoves of 24 Candles, 20 Portraits, 20 Clocks) and check its counts and a 200 ms budget for `buildHauntingModel` plus `buildManorPlan`
    - _Requirements: 6.3, 6.6, 16.12_

  - [ ]* 4.5 Write property test for determinism
    - Create `src/core/plan.property.test.ts`, reusing the RepoSnapshot and HauntingModel arbitraries from the earlier specs
    - **Property 1: Determinism**
    - **Validates: Requirements 1.4, 1.9**

  - [ ]* 4.6 Write property test for input immutability
    - **Property 2: Input immutability**
    - **Validates: Requirements 1.5**

  - [ ]* 4.7 Write property test for the builder never throwing
    - Include empty `entries`, no Rooms, no Alcoves and a Boarded_Wing
    - **Property 3: The builder never throws**
    - **Validates: Requirements 1.8**

  - [ ]* 4.8 Write property test for JSON round trip
    - **Property 4: ManorPlan is JSON-round-trippable**
    - **Validates: Requirements 1.6, 1.10**

  - [ ]* 4.9 Write property test for structure independence
    - **Property 5: Structure-independence of layout geometry**
    - **Validates: Requirements 1.11**

  - [ ]* 4.10 Write property test for File_Object cap, overlap and containment
    - **Property 13: File_Object cap, no-overlap and containment**
    - **Validates: Requirements 6.8, 6.9, 6.10**

  - [ ]* 4.11 Write property test for File_Object identity and size class
    - **Property 14: File_Object identity, uniqueness and size-class are faithful to the RepoSnapshot**
    - **Validates: Requirements 6.11, 6.12**

  - [ ]* 4.12 Write property test for placement containment
    - **Property 15: Ghosts, Candles, Portraits and Clocks lie inside their own container**
    - **Validates: Requirements 7.6, 7.7, 7.8, 7.10**

  - [ ]* 4.13 Write property test for Ghost anchoring
    - **Property 16: Every Ghost is anchored to a File_Object in range**
    - **Validates: Requirements 7.2, 7.9**

  - [ ]* 4.14 Write property test for one Placement per Subject_Id
    - **Property 17: Every Subject_Id gets exactly one Placement, and the conservation count holds**
    - **Validates: Requirements 8.6, 8.9**

  - [ ]* 4.15 Write property test for report resolution and free-standing Viewpoints
    - Also check that every Report_Entry with a Subject_Id resolves to a Placement with a Viewpoint
    - **Property 18: Every Report_Entry subject resolves, and every Viewpoint stands free of furniture**
    - **Validates: Requirements 8.7, 8.8, 15.9**

  - [ ]* 4.16 Write property test for unique Placement ids
    - **Property 19: Placement ids are unique**
    - **Validates: Requirements 8.4**

- [x] 5. Checkpoint - Pure core complete, ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Build the Manor_Scene (`src/scene/`)
  - [x] 6.1 Scene foundation, lighting and rooms
    - Add any missing dependencies from the tech steering (three, @react-three/fiber, drei, postprocessing)
    - Create `ManorScene.tsx` (takes only a `ManorPlan`, pixel ratio capped at 2, ground and sky in Aubergine night, one Moon blue directional light, fixed pool of 8 warm point lights), `Room.tsx` (walls without the Front_Face, nameplate in Inter at 13 px or more with wax red accent for `problem` entries, fill light scaled by Light_Level with a cold tint for Stale and Ancient tiers, dust motes, cobwebs, dust sheets by Dust_Level, "+N more files" sign)
    - Add a `useReducedMotion` hook that reacts to `prefers-reduced-motion` changes within one second
    - Put the Light_Level to fill-intensity function in a pure helper beside the scene so it can be unit tested
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.10, 9.12, 9.13, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 13.6, 19.4, 19.6_

  - [x] 6.2 Props, ghosts, candles and the Spec Wing
    - Create `FileObjectProp.tsx` (primitive build, optional GLB from `public/models/{kind}.glb` via `useGLTF`, silent fallback on absence or parse failure), `InstancedProps.tsx` (instanced books, flames, dust motes), `Ghost.tsx` (opacity at most 0.6, wax red glow, bob and drift only without Reduced_Motion), `SpecWing.tsx` (Alcoves, "+N more tasks" sign, open flames in flame gold with a teardrop and solid halo, lit flames in moss with a round flame and ring halo, flicker only for `open` and only without Reduced_Motion, Portraits, Clocks, boarded Door with board strips)
    - Mount them from `ManorScene.tsx`
    - _Requirements: 9.3, 9.6, 9.7, 9.8, 9.11, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 13.2, 13.3, 13.4, 13.7, 19.3_

  - [x] 6.3 Camera controller
    - Create `CameraController.tsx`: Exterior_View framing all eight House_Bounds corners for aspect ratios 0.5 to 2.5, orbit limits, Swoop of 1 to 2 seconds, return within 2 seconds, Cut under Reduced_Motion, First_Person_View with drei `PointerLockControls` and `KeyboardControls` at 3 units per second, "Click to look around" prompt when the lock is denied, wall, Door, File_Object and House_Bounds collision, Staircase height following, Escape and "Back to exterior", Orbit_Only_Mode (default on coarse pointers or without pointer lock support)
    - Keep collision and framing maths in pure helpers so they can be unit tested
    - Mount it from `ManorScene.tsx`
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 12.14, 13.1, 13.7, 15.3_

  - [x] 6.4 Hover, click and selection wiring
    - Add hover outlines in Bone with drei `Outlines` and the `pointer` cursor on every inspectable object, restore both on leave
    - Raise `onInspect(placementId)` on click, accept a `focusPlacementId` prop that flies the camera to a Placement Viewpoint and shows the outline for 2 seconds
    - Dispose geometries, materials, textures and listeners on unmount
    - _Requirements: 14.1, 14.2, 14.3, 15.3, 15.4, 19.5_

  - [ ]* 6.5 Write scene unit tests
    - Test the fill-intensity helper order preservation, the framing helper for aspect 0.5 and 2.5, the collision helper at a wall and a Door, the Reduced_Motion Cut path, and the GLB fallback to primitives
    - _Requirements: 9.8, 10.11, 12.1, 12.7, 13.1_

- [x] 7. Build the audio controller (`src/audio/`)
  - [x] 7.1 Implement `AudioController.ts`
    - Muted on load, create no `AudioContext` and no playback before the first toggle, loop one CC0 file from `public/audio/` with the Web Audio API, report an unavailable state when load or decode fails, write nothing to storage
    - Add a placeholder note in `public/audio/README.md` naming the expected CC0 file and its source licence
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7_

  - [ ]* 7.2 Write audio unit tests
    - Mock `AudioContext`: no context before the first toggle, start and stop on toggling, unavailable state on decode failure
    - _Requirements: 18.2, 18.3, 18.6_

- [x] 8. Build the 2D interface (`src/ui/`)
  - [x] 8.1 Landing page and loading display
    - Create `LandingPage.tsx` and `LoadingDisplay.tsx`: IM Fell English title, input labelled "Enter a repo to haunt", submit, three Demo_Repos buttons, named stages with `role="status"` and no animation under Reduced_Motion, Cancel button, typed error display for the six Ingestion_Error kinds with distinct headings, `demoRepos` buttons, reset time and token input for `rate-limited` handed only to the Token_Holder
    - _Requirements: 13.5, 16.1, 16.5, 16.6, 16.7, 16.8, 16.9, 16.10, 17.1, 17.2_

  - [x] 8.2 Inspect panel
    - Create `InspectPanel.tsx` showing the per-kind facts for File_Object, Ghost, Candle, Portrait, Clock, Room, Hall, Alcove and Boarded_Wing in plain wording, an "Open on GitHub" link with `rel="noopener noreferrer"` in a new tab, Escape and close button with focus return, and no raw staleness score
    - _Requirements: 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 14.10, 14.11, 14.12_

  - [x] 8.3 Report panel
    - Create `ReportPanel.tsx`: every Report_Entry in model order with a Severity word, a signal marker for `problem`, `in-progress` and `done`, an "Open on GitHub" link, keyboard activation that focuses the first Subject_Id Placement, "Nothing is haunted here." when empty, collapsible, bottom sheet under 700 px, and a full-page mode used by the WebGL fallback
    - _Requirements: 9.14, 15.1, 15.2, 15.3, 15.5, 15.6, 15.7, 15.8_

  - [x] 8.4 HUD and shared styles
    - Create `Hud.tsx` with "Back to exterior", "Orbit only", sound (`aria-pressed`, unavailable label), report and "New repo" buttons
    - Add one stylesheet with the Paper_Card style, the palette, Google Fonts for IM Fell English and Inter, 16 px body text, 13 px minimum text, 4.5 to 1 contrast and visible focus rings
    - _Requirements: 12.9, 12.12, 16.11, 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 18.4, 18.5, 18.6_

  - [ ]* 8.5 Write UI component tests
    - With React Testing Library and a hand-built ManorPlan fixture: Inspect_Panel fields per kind and focus return, Report_Panel order, markers, keyboard use and empty state, HUD toggles, Landing_Page error kinds and the token input
    - _Requirements: 14.4, 14.5, 14.6, 14.7, 14.11, 15.1, 15.6, 15.7, 16.10_

- [x] 9. Wire the app together
  - [x] 9.1 Implement `ManorApp.tsx` and `main.tsx`
    - Own the screen state (`landing`, `loading`, `error`, `manor`), call `ingestRepo` or the Demo_Loader with an `AbortSignal`, then `buildHauntingModel`, then `buildManorPlan`
    - Render `ManorScene`, panels, HUD and `AudioController`, handle Cancel and "New repo" with disposal, and show the full-page Report_Panel with a "3D view is unavailable" statement when WebGL cannot be created
    - _Requirements: 9.14, 16.2, 16.3, 16.4, 16.6, 16.11, 20.3_

  - [ ]* 9.2 Write integration tests
    - Mock `ingestRepo` and the Demo_Loader to reach the `manor` state, check a returned Ingestion_Error reaches the Landing_Page, and check the WebGL-denied path
    - _Requirements: 9.14, 16.4, 16.7_

- [x] 10. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- Each task references specific requirements for traceability.
- Properties 6 to 12 are tested against `layoutManor` directly in `layout.property.test.ts` to keep shrinking small. Properties 1 to 5 and 13 to 19 are tested against `buildManorPlan` in `plan.property.test.ts`.
- Requirement 10.11 is covered by a unit test of the pure lighting helper, because the design lists no property for it.
- Frame rate, draw-call and "within 5 seconds" budgets (Requirements 9.9, 16.12 first clause, 19.1, 19.2) need manual checks in a browser and have no automated task.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2"] },
    { "id": 3, "tasks": ["2.3"] },
    { "id": 4, "tasks": ["2.4"] },
    { "id": 5, "tasks": ["2.5"] },
    { "id": 6, "tasks": ["2.6"] },
    { "id": 7, "tasks": ["2.7", "2.8"] },
    { "id": 8, "tasks": ["2.9"] },
    { "id": 9, "tasks": ["2.10"] },
    { "id": 10, "tasks": ["2.11"] },
    { "id": 11, "tasks": ["2.12"] },
    { "id": 12, "tasks": ["2.13"] },
    { "id": 13, "tasks": ["2.14"] },
    { "id": 14, "tasks": ["3"] },
    { "id": 15, "tasks": ["4.1"] },
    { "id": 16, "tasks": ["4.2"] },
    { "id": 17, "tasks": ["4.3"] },
    { "id": 18, "tasks": ["4.4", "4.5"] },
    { "id": 19, "tasks": ["4.6"] },
    { "id": 20, "tasks": ["4.7"] },
    { "id": 21, "tasks": ["4.8"] },
    { "id": 22, "tasks": ["4.9"] },
    { "id": 23, "tasks": ["4.10"] },
    { "id": 24, "tasks": ["4.11"] },
    { "id": 25, "tasks": ["4.12"] },
    { "id": 26, "tasks": ["4.13"] },
    { "id": 27, "tasks": ["4.14"] },
    { "id": 28, "tasks": ["4.15"] },
    { "id": 29, "tasks": ["4.16"] },
    { "id": 30, "tasks": ["5"] },
    { "id": 31, "tasks": ["6.1", "7.1", "8.1", "8.2", "8.3", "8.4"] },
    { "id": 32, "tasks": ["6.2", "7.2", "8.5"] },
    { "id": 33, "tasks": ["6.3"] },
    { "id": 34, "tasks": ["6.4"] },
    { "id": 35, "tasks": ["6.5"] },
    { "id": 36, "tasks": ["9.1"] },
    { "id": 37, "tasks": ["9.2"] },
    { "id": 38, "tasks": ["10"] }
  ]
}
```
