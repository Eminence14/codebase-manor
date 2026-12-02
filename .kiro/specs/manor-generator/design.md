# Design Document

## Overview

The manor generator is the third and last pure stage of the Codebase Manor pipeline, and the first stage that renders anything. It has two halves that never import from each other's layer.

The pure half, `src/core/layout.ts` and `src/core/plan.ts`, takes the `RepoSnapshot` (from repo-ingestion) and the `HauntingModel` (from haunting-rules) and produces a `ManorPlan`: every Box, Door, Staircase, Placement and Viewpoint needed to draw and navigate the house, expressed as plain numbers, strings, booleans, arrays and objects. Two functions matter here: `layoutManor` (`src/core/layout.ts`), which turns room counts, object counts and Spec Wing shape into geometry, and `buildManorPlan` (`src/core/plan.ts`), which pulls file entries out of the RepoSnapshot, ranks and caps them into File_Objects, calls `layoutManor` for positions, and stitches the HauntingModel's Subject_Ids onto Placements. Both are callable from a Node test runner with no stubs, so fast-check can run each property hundreds of times, exactly as haunting-rules does for `buildHauntingModel`.

The rendering half, `src/scene/`, `src/ui/` and `src/audio/`, takes a `ManorPlan` and nothing else. It draws the cutaway dollhouse with react-three-fiber and drei, runs the camera between the Exterior_View and the First_Person_View, shows the 2D panels, and plays one ambient loop. It computes no staleness, no ghosts, no report text and fetches nothing — every fact it shows was already decided by the pure half.

This design treats the steering rule in `spooky-but-readable.md` as load-bearing again: *"Every spooky effect must map to a real repo fact and must appear in the haunting report."* Here that means every colour, light and animation in the scene is read straight off the HauntingModel embedded in the ManorPlan, never computed fresh and never invented.

### Relationship to repo-ingestion and haunting-rules

This design builds directly on the two prior specs and introduces no new facts about staleness, ghosts, tasks, rules or hooks:

- `RepoSnapshot`, `FileEntry`, `RepoRef` (repo-ingestion design, "Components and Interfaces") are consumed as already defined in `src/core/types.ts`.
- `HauntingModel`, `Room`, `Ghost`, `SpecWing`, `Alcove`, `Candle`, `Portrait`, `Clock`, `ReportEntry`, and every `subjectId` field (haunting-rules design) are consumed as already defined in `src/core/types.ts`, and are embedded in the ManorPlan unchanged — `buildManorPlan` never edits a HauntingModel field, it only adds geometry alongside it.
- The Subject_Id scheme (Glossary, haunting-rules) is reused directly: every Placement's `subjectId` is either `null` (the Grand_Hall when the HauntingModel has no Grand_Hall Room, or the Spec_Wing when `lit`) or a Subject_Id that already exists in the HauntingModel. `buildManorPlan` invents no new identifier scheme for subjects; it invents only `id` for the Placement record itself (Requirement 8.4), which is a layout-local key, not a Subject_Id.
- The Report_Entry `subjectIds` lists (haunting-rules) are the join key the Report_Panel and the Camera_Controller use to fly from a report row to a Placement's Viewpoint (Requirement 15.3), reusing the "every subjectId resolves to one object" invariant haunting-rules already proves (its Property 25) on the HauntingModel side; this design adds the matching proof on the ManorPlan side (Property 10 below).

## Research

**Pointer lock and keyboard movement (drei).** `PointerLockControls` exposes `onLock`/`onUnlock` callbacks and a `selector` prop so a UI element, not just the canvas, can trigger the lock request; `isLocked` reflects current state. Movement is handled separately with `KeyboardControls` + `useKeyboardControls`, which maps named actions (forward/back/left/right) to key codes and exposes a subscribe API for a per-frame movement loop. Source: [drei Controls introduction](https://drei.docs.pmnd.rs/controls/introduction), [KeyboardControls](https://drei.docs.pmnd.rs/controls/keyboard-controls). A denied or revoked lock (the visitor pressing Escape at the OS level, not through our own Escape handler) fires `onUnlock`; the design below treats that the same as our own "Back to exterior" action (Requirement 12.9) since drei does not distinguish the two triggers.

**Instancing (drei).** `<Instances>`/`<Instance>` wraps a single `InstancedMesh` and lets each instance carry its own transform declaratively, which is exactly the shape needed for books, candle flames and dust motes (Requirement 9.6): one shared geometry/material pair, one draw call, many transforms. Source: [drei Instances](https://drei.docs.pmnd.rs/performances/instances).

**Hover outlines (drei).** `<Outlines>` extracts the parent mesh's geometry and renders an inverted-hull outline; it accepts `<mesh>`, `<skinnedMesh>` and `<instancedMesh>` as parents, which covers both individually hit-tested props (Room_Box, Door, Alcove_Box) and instanced props reached through a per-instance raycast id. Source: [drei Outlines](https://drei.docs.pmnd.rs/abstractions/outlines).

**fast-check configuration.** `fc.assert(fc.property(...), { numRuns })` is the standard shape for setting iteration count per test (default 100, raised explicitly here to make the "100 iterations" requirement visible in the test code rather than implicit); failures shrink automatically and print a reproducible seed. Source: [fast-check Configuration](https://fast-check.dev/docs/configuration/), [fast-check Runners](https://fast-check.dev/docs/core-blocks/runners/). This matches the convention haunting-rules already uses, so no new test-harness decision is needed here.

## Architecture

```mermaid
flowchart TB
    subgraph Input
        Snap["RepoSnapshot\n(repo-ingestion)"]
        Model["HauntingModel\n(haunting-rules)"]
    end

    subgraph Core["src/core/ — pure, no React/three/DOM/fetch"]
        Layout["layout.ts\nlayoutManor"]
        Plan["plan.ts\nbuildManorPlan"]
        Types["types.ts\nManorPlan, Box, Door, Placement,\nViewpoint, Staircase, ..."]
    end

    subgraph PlanOut
        MP["ManorPlan"]
    end

    subgraph Render["src/scene/, src/ui/, src/audio/ — rendering only"]
        Scene["Manor_Scene\n(react-three-fiber + drei)"]
        Cam["Camera_Controller"]
        UI["Landing_Page, Inspect_Panel,\nReport_Panel, HUD"]
        Audio["Audio_Controller"]
    end

    Snap --> Plan
    Model --> Plan
    Plan --> Layout
    Layout --> Plan
    Plan --> MP
    MP --> Scene
    MP --> Cam
    MP --> UI
    Scene --> Audio
```

### Why two pure functions, not one

`layoutManor` owns pure geometry: given counts (how many Room_Boxes, how many Object_Slots per Room, how many Alcoves) and a few per-room facts needed for sizing (fileCount, so Room_Boxes are big enough; Spec_Wing kind, so the wing is lit or boarded), it returns Boxes, Doors, the Staircase, and growth of the Wing_Box. It does not know what a `path` or a `linkTarget` is.

`buildManorPlan` owns data shaping: it reads the RepoSnapshot's File_Entry values, ranks and caps them into File_Objects per Room (Requirement 6.2), builds `linkTarget` strings, resolves `reportEntryId` for every Placement, and calls `layoutManor` once to get all geometry, then merges the two into Placements with Viewpoints.

This split mirrors why haunting-rules decomposed `buildHauntingModel` into narrow helpers: the global properties (determinism, never-throws, round-trip) are checked once against `buildManorPlan`, while narrow geometric properties (no-overlap, containment, reachability) are checked against `layoutManor` directly, which keeps fast-check counterexamples small — a failing layout property shrinks to a minimal set of room/object counts, not a whole fake RepoSnapshot.

### Module layout

| File | Responsibility | Exports |
|---|---|---|
| `src/core/types.ts` | Adds `ManorPlan` and all nested types (extends the repo-ingestion and haunting-rules types already there) | `ManorPlan`, `Box`, `Door`, `Staircase`, `Placement`, `Viewpoint`, `ObjectSlot`, `FileObjectKind`, `PlacementKind` |
| `src/core/layout.ts` | Pure geometry: Floors, Room_Boxes, Hall_Box, Wing_Box, Corridor_Boxes, Staircase, Doors, Alcove_Boxes, Object_Slots, exported sizing constants | `layoutManor`, `Floor_Height`, `Room_Height`, `Rooms_Per_Floor`, `Door_Width`, `Door_Clearance`, `Wall_Margin`, `Ghost_Range`, `Desk_Threshold`, `Chest_Threshold`, `Eye_Height` |
| `src/core/plan.ts` | Builds the ManorPlan from a RepoSnapshot and a HauntingModel | `buildManorPlan` |

`plan.ts` imports `layoutManor` and the layout constants from `layout.ts`. Neither file imports from `src/data/`, `src/scene/`, `src/ui/` or `src/audio/`, and neither imports React, three, any DOM global, or `fetch` (Requirement 1.2).

## Components and Interfaces

### `src/core/types.ts` additions

```ts
export interface Box {
  x: number; y: number; z: number;       // minimum corner, World_Units
  width: number; height: number; depth: number;
}

export interface Door {
  id: string;
  roomId: string;              // id of the Room_Box or Wing_Box this Door serves
  opensInto: string;            // id of a Corridor_Box or of the Hall_Box
  position: { x: number; y: number; z: number };
  width: number;                 // Door_Width
  boarded: boolean;
}

export interface Staircase {
  id: string;
  footprint: Box;
  start: { x: number; y: number; z: number };
  end: { x: number; y: number; z: number };
  landingIds: string[];          // Corridor_Box ids, one per Floor above 0
}

export type PlacementKind =
  | "room" | "hall" | "wing" | "alcove" | "file"
  | "ghost" | "candle" | "portrait" | "clock" | "boarded-wing";

export interface Viewpoint {
  position: { x: number; y: number; z: number };
  lookAt: { x: number; y: number; z: number };
}

export type FileObjectKind = "bookshelf" | "desk" | "chest";

export interface ObjectSlot {
  x: number; z: number; width: number; depth: number; rotationY: number;
  height: number;
}

export interface Placement {
  id: string;                      // unique within the ManorPlan, layout-local key
  kind: PlacementKind;
  subjectId: string | null;        // Subject_Id from the HauntingModel, or null
  reportEntryId: string | null;    // id of a HauntingModel ReportEntry, or null
  box?: Box;                        // for room/hall/wing/alcove/boarded-wing
  slot?: ObjectSlot;                 // for file
  position?: { x: number; y: number; z: number }; // for ghost/candle/portrait/clock
  viewpoint: Viewpoint;
}

export interface FileObject extends Placement {
  kind: "file";
  path: string;
  size: number;
  fileKind: FileObjectKind;
  linkTarget: string;
  slot: ObjectSlot;
}

export interface ManorPlan {
  repoRef: { owner: string; repo: string };
  defaultBranch: string;
  hauntingModel: HauntingModel;
  houseBounds: Box;
  roomBoxes: Array<Box & { id: string; floor: number }>;
  hallBox: Box & { id: string };
  wingBox: Box & { id: string };
  corridorBoxes: Array<Box & { id: string; connects: string[]; isLanding: boolean; floor: number }>;
  staircase: Staircase;
  alcoveBoxes: Array<Box & { id: string }>;
  doors: Door[];
  placements: Placement[];   // includes FileObject values for kind "file"
}
```

All fields are plain strings, finite numbers, booleans, arrays and plain objects — nothing that fails a JSON round trip (Requirement 1.6), and the `hauntingModel` field is embedded verbatim so the scene and UI need no other input (Requirement 1.7).

### `src/core/layout.ts`

```ts
export const Floor_Height = 4;
export const Room_Height = 3;
export const Rooms_Per_Floor = 4;
export const Door_Width = 1.2;
export const Door_Clearance = 1.5;
export const Wall_Margin = 0.3;
export const Ghost_Range = 3;
export const Desk_Threshold = 20_000;
export const Chest_Threshold = 200_000;
export const Eye_Height = 1.6;

export interface RoomSizingInput {
  id: string;             // Room subjectId, or "" for the Grand Hall
  objectSlotCount: number; // number of File_Objects this Room will hold
}

export interface LayoutInput {
  rooms: RoomSizingInput[];            // in HauntingModel Room order; Grand Hall excluded
  hasGrandHall: boolean;
  specWing:
    | { kind: "boarded" }
    | { kind: "lit"; alcoveCount: number; portraitCount: number; clockCount: number };
}

export interface LayoutResult {
  houseBounds: Box;
  roomBoxes: Array<Box & { id: string; floor: number; objectSlots: ObjectSlot[] }>;
  hallBox: Box & { id: string };
  wingBox: Box & { id: string };
  corridorBoxes: Array<Box & { id: string; connects: string[]; isLanding: boolean; floor: number }>;
  staircase: Staircase;
  alcoveBoxes: Array<Box & { id: string }>;
  doors: Door[];
}

export function layoutManor(input: LayoutInput): LayoutResult;
```

`layoutManor` is a pure function of counts only — it never sees a `path`, a `size`, or any HauntingModel field beyond the counts and the Spec_Wing kind needed for sizing. This is what makes Requirement 1.11 (structure-independence: layout geometry depends only on the HauntingModel, not on which RepoSnapshot supplied the files) true by construction: `buildManorPlan` always calls `layoutManor` with the same `objectSlotCount` values for a given HauntingModel, regardless of which RepoSnapshot produced the File_Objects filling those slots.

Internal helpers (not exported, named for clarity of the decomposition):

```ts
function assignFloors(roomCount: number): number[];                       // Requirement 2.1, 2.2
function sizeRoomBox(objectSlotCount: number): { width: number; depth: number }; // Requirement 2.3, 2.4
function packFloorRow(boxes, floorIndex): void;                           // Requirement 2.5, front-face visibility
function placeHallAndStaircase(floorCount): { hallBox, staircase, corridorBoxes }; // Requirement 3
function routeDoors(roomBoxes, hallBox, corridorBoxes): Door[];           // Requirement 4
function growWingBox(specWing): { wingBox, alcoveBoxes, doors: Door[] };  // Requirement 5
function packObjectSlots(roomBox, count): ObjectSlot[];                  // Requirement 6.4, 6.5, Door_Clearance
```

**`assignFloors`** fills Floor 0, then Floor 1, then Floor 2, at most `Rooms_Per_Floor` (4) Room_Boxes per Floor, so the Floor count is `max(1, ceil(roomCount / 4))` (Requirement 2.1, 2.2).

**`sizeRoomBox`** grows width/depth from `Min_Room_Side` (4) toward `Max_Room_Side` (12) World_Units as a function of `objectSlotCount`, choosing the smallest side length (in 1-unit steps) whose floor area, minus a `Wall_Margin` perimeter strip and the `Door_Clearance` square, fits `objectSlotCount` 1.6×1.0 footprints packed in a grid (Requirement 2.3, 2.4). Because `objectSlotCount` is capped at `Room_Object_Cap` (25, from haunting-rules), the largest Room_Box needed never exceeds Max_Room_Side.

**`packFloorRow`** lays Room_Boxes left to right along the x axis on one Floor, each a fixed `Wall_Margin`-plus-circulation gap apart in z from the Front_Face line shared by the Floor, so that no Box's Front_Face is occluded by another Box on the same Floor at a lower z — satisfying Requirement 2.5 and Property 5 (front-face visibility) directly, by placing every Box on a Floor at the same minimum z.

**`placeHallAndStaircase`** centers the Hall_Box in the middle third of the eventual House_Bounds in x and z (computed in a second pass once all Room_Box and Wing_Box positions are known), and places the Staircase footprint inset by `Wall_Margin` inside the Hall_Box, with one Landing Corridor_Box per Floor above 0, directly above the Staircase footprint, only when `floorCount > 1` (Requirement 3.1–3.5).

**`routeDoors`** gives each Room_Box and the Wing_Box exactly one Door, Door_Width wide, positioned on the room's boundary wall nearest a Corridor_Box or the Hall_Box, and creates one Corridor_Box per Floor above 0 to collect Doors that cannot reach the Hall_Box directly, each Corridor_Box recording the ids it connects (Requirement 4.1–4.5).

**`growWingBox`** sizes the Wing_Box to a fixed minimum when `boarded`, or grows it in rows of Alcove_Boxes (each big enough for its Candle_Cap of 24 Candles) when `lit`, for any `alcoveCount` from 0 upward, and marks its Door `boarded: true` with board-strip markers only in the boarded case (Requirement 5.1–5.6).

**`packObjectSlots`** places `objectSlotCount` Object_Slots inside a Room_Box (or the Hall_Box for the Grand Hall) in a grid with `Wall_Margin` from every wall and with a `Door_Clearance` square around the Room's Door left empty (Requirement 4.9, 6.4, 6.5).

### `src/core/plan.ts`

```ts
export function buildManorPlan(snapshot: RepoSnapshot, model: HauntingModel): ManorPlan;
```

Internal helpers:

```ts
function collectRoomFiles(snapshot: RepoSnapshot, room: Room): FileEntry[];              // Requirement 6.1
function rankAndCapFiles(files: FileEntry[], ghosts: Ghost[]): FileEntry[];               // Requirement 6.2
function classifyFileKind(size: number): FileObjectKind;                                  // Requirement 6.3
function githubBlobUrl(repoRef: RepoRef, defaultBranch: string, path: string): string;     // Requirement 6.6
function resolveReportEntryId(subjectId: string | null, report: ReportEntry[]): string | null; // Requirement 6.7, 8.5
function placeGhosts(ghosts: Ghost[], fileObjectsByRoom): Placement[];                     // Requirement 7.1, 7.2
function placeCandles(alcoves: Alcove[], alcoveBoxes): Placement[];                        // Requirement 7.3
function placePortraitsAndClocks(specWing, wingBox): Placement[];                          // Requirement 7.4, 7.5
function buildViewpoint(box: Box | undefined, position: {x,y,z} | undefined, floorBaseY: number): Viewpoint; // Requirement 8.3
```

**`collectRoomFiles`** takes the blob File_Entry values of a Room from the RepoSnapshot beneath its `folder`, or from the Root_Bucket for the Grand_Hall (Requirement 6.1), reusing the same folder-membership rule haunting-rules already uses for `buildRooms`/`buildGhosts` so that File_Object membership and Room membership never disagree.

**`rankAndCapFiles`** ranks files with a Ghost first, then `size` descending, then `path` ascending, and keeps the first `Room_Object_Cap` (25) (Requirement 6.2); the count kept is exactly what haunting-rules' `fileCount - hiddenFileCount` already predicts for that Room, giving Property 8 (cap-bookkeeping) below.

**`classifyFileKind`** maps `size` to `bookshelf` / `desk` / `chest` using the Desk_Threshold (20 000) and Chest_Threshold (200 000) boundaries (Requirement 6.3), exported as layout constants so a test can check the boundary directly.

**`resolveReportEntryId`** looks up the first `ReportEntry` in `model.report` whose `subjectIds` contains the given Subject_Id (reusing the invariant haunting-rules Property 25 already guarantees — exactly one match — so "first" and "only" coincide), returning `null` for a `null` Subject_Id or no match (Requirement 6.7, 8.5).

**`buildManorPlan`** assembly order: (1) build the Room sizing counts (`objectSlotCount` per Room from `rankAndCapFiles`, Alcove/Portrait/Clock counts from `model.specWing`) and call `layoutManor` once; (2) build one File_Object per kept file per Room, assigning each the next open Object_Slot in that Room's Object_Slot list in rank order; (3) build one Placement for the Hall_Box (subjectId = the Grand_Hall Room's `subjectId` if `model.rooms` has a Room with `folder === ""`, else `null`), one per Room_Box, one for the Wing_Box (subjectId = the Boarded_Wing's `subjectId` when boarded, else `null`), one per Alcove_Box, and one per Ghost/Candle/Portrait/Clock via the placement helpers; (4) compute every Viewpoint; (5) assemble the `ManorPlan` object, embedding `model` unchanged as `hauntingModel`.

### Rendering components (`src/scene/`, `src/ui/`, `src/audio/`)

| File | Responsibility |
|---|---|
| `src/scene/ManorScene.tsx` | Top-level scene: lights, ground/sky, mounts `Rooms`, `Hall`, `Wing`, `Staircase`, `CameraController` |
| `src/scene/Room.tsx` | One Room_Box or the Hall_Box: walls minus Front_Face, nameplate, fill light, dust/cobwebs/sheets |
| `src/scene/FileObjectProp.tsx` | One File_Object: primitive build or GLB `Prop_Model`, hover outline, click → Inspect_Panel |
| `src/scene/Ghost.tsx` | One Ghost: semi-transparent shape, bob/drift animation gated on Reduced_Motion |
| `src/scene/SpecWing.tsx` | Wing_Box, Alcove_Boxes, Candles (instanced flames), Portraits, Clocks, or the boarded Door |
| `src/scene/InstancedProps.tsx` | Shared `<Instances>` pools for books, flames, dust motes (Requirement 9.6) |
| `src/scene/CameraController.tsx` | Exterior_View/First_Person_View/Orbit_Only_Mode state machine, Swoop/Cut, PointerLockControls + KeyboardControls wiring |
| `src/ui/LandingPage.tsx`, `LoadingDisplay.tsx` | Repo input, demo buttons, error display, staged loading |
| `src/ui/InspectPanel.tsx`, `ReportPanel.tsx`, `Hud.tsx` | 2D panels reading only from the ManorPlan/HauntingModel in React state |
| `src/audio/AudioController.ts` | Web Audio ambient loop, muted until toggled |
| `src/ManorApp.tsx` | Owns screen state (`landing`/`loading`/`error`/`manor`), calls `ingestRepo`/`loadDemoRepo`, then `buildHauntingModel`, then `buildManorPlan` |

`ManorScene.tsx` and every file beneath `src/scene/` accept a `ManorPlan` prop and read `plan.hauntingModel` for every colour, light-level, dust-level, Ghost and Report_Entry fact (Requirement 9.1, 9.2); none of them import from `src/data/` or call `fetch`/`XMLHttpRequest` (Requirement 20.4).

## Data Models

`ManorPlan` and its nested types are shown in full above. Key invariants carried into Correctness Properties:

- Every `Box` has non-negative `width`, `height` and `depth`, and every coordinate is a finite number (Requirement 1.6).
- `roomBoxes`, `doors`, and `placements` are always built in the deterministic order described in `buildManorPlan`'s assembly steps — HauntingModel Room order, then rank order within a Room — independent of the order of `entries` in the RepoSnapshot (Requirement 1.9 determinism, Requirement 1.10 round-trip, both inherited from a stable build order rather than any sort-at-the-end step).
- Every Placement's `subjectId` is either `null` or a Subject_Id already present in `hauntingModel`; `buildManorPlan` never fabricates a Subject_Id (Requirement 8.1, 8.6).
- Every `Door.opensInto` names a `corridorBoxes[].id` or `hallBox.id` that exists in the same plan (Requirement 4.7).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Determinism

*For all* RepoSnapshot and HauntingModel pairs, calling `buildManorPlan` twice on the same (unmodified) inputs SHALL produce deeply equal ManorPlan values, with no dependency on the system clock or any random source.

**Validates: Requirements 1.4, 1.9**

### Property 2: Input immutability

*For all* RepoSnapshot and HauntingModel pairs, calling `buildManorPlan` SHALL leave both inputs deeply equal to their state before the call.

**Validates: Requirements 1.5**

### Property 3: The builder never throws

*For all* RepoSnapshot and HauntingModel pairs, including a HauntingModel with no Rooms, no Alcoves, and a Boarded_Wing, and a RepoSnapshot with empty `entries`, `buildManorPlan` SHALL return a ManorPlan and SHALL complete without throwing.

**Validates: Requirements 1.8**

### Property 4: ManorPlan is JSON-round-trippable

*For all* RepoSnapshot and HauntingModel pairs, parsing the JSON text produced by serializing the resulting ManorPlan SHALL produce a value deeply equal to the original ManorPlan.

**Validates: Requirements 1.10**

### Property 5: Structure-independence of layout geometry

*For any* HauntingModel, laying out the ManorPlan for that HauntingModel against any two RepoSnapshot values SHALL produce the same Box, Door, Staircase, Alcove_Box, Candle, Portrait and Clock geometry, differing only in the File_Objects and their `path`/`size`/`linkTarget` fields.

**Validates: Requirements 1.11**

### Property 6: No two Boxes overlap

*For all* ManorPlan values, no two of the Room_Boxes, the Hall_Box, the Wing_Box and the Corridor_Boxes SHALL share any interior volume; Boxes that only touch at a face count as not overlapping.

**Validates: Requirements 2.7**

### Property 7: Every structural Box lies inside the House_Bounds, and the House_Bounds is minimal

*For all* ManorPlan values, every Room_Box, the Hall_Box, the Wing_Box and every Corridor_Box SHALL lie inside the House_Bounds, and the House_Bounds SHALL equal the smallest Box containing all of them (no House_Bounds larger than needed passes).

**Validates: Requirements 2.8, 2.9**

### Property 8: Floor-filling and front-face visibility

*For all* ManorPlan values, each Floor SHALL have at most Rooms_Per_Floor (4) Room_Boxes with every Floor below the highest used Floor exactly full, and for every Room_Box, no other Box overlapping it in both the x range and the y range SHALL have a minimum `z` at or beyond the Room_Box's maximum `z`.

**Validates: Requirements 2.10, 2.11**

### Property 9: The Staircase and every Landing are linked and contained

*For all* ManorPlan values, the Staircase footprint SHALL lie inside the Hall_Box within its Wall_Margin, and every Landing Corridor_Box SHALL lie directly above the Staircase footprint and SHALL be linked to the Staircase in the Circulation_Graph.

**Validates: Requirements 3.8**

### Property 10: Every Room reaches the Grand Hall

*For all* ManorPlan values, every Room_Box SHALL have a path in the Circulation_Graph to the Hall_Box — through its Door, through Corridor_Boxes, and for Rooms on Floor 1 or 2 through a Landing and the Staircase — and every Door's `opensInto` SHALL name a Corridor_Box or the Hall_Box that exists in the same ManorPlan.

**Validates: Requirements 4.6, 4.7**

### Property 11: Doors fit their walls and keep their doorways clear

*For all* ManorPlan values, every Door SHALL lie within the horizontal extent of the wall of its Box with the Door_Width fitting inside that wall and the Wall_Margin respected on each side, and no Object_Slot of a Room SHALL overlap the Door_Clearance of that Room's Door.

**Validates: Requirements 4.8, 4.9**

### Property 12: The Wing_Box contains its own contents, and `boarded` tracks the Spec_Wing kind

*For all* ManorPlan values, every Alcove_Box, Portrait placement and Clock placement SHALL lie inside the Wing_Box, and the Wing_Box Door SHALL have `boarded` equal to true if and only if the HauntingModel's Spec_Wing has the kind `boarded`.

**Validates: Requirements 5.8, 5.9**

### Property 13: File_Object cap, no-overlap and containment

*For all* ManorPlan values, every Room SHALL have at most Room_Object_Cap (25) File_Objects with the count equal to the Room's `fileCount` minus its `hiddenFileCount`, no two File_Objects in the same Room SHALL overlap in their footprints, and every File_Object SHALL lie inside the Box of its own Room.

**Validates: Requirements 6.8, 6.9, 6.10**

### Property 14: File_Object identity, uniqueness and size-class are faithful to the RepoSnapshot

*For all* ManorPlan values, every File_Object's `path` SHALL be a blob File_Entry of the RepoSnapshot beneath the folder of its Room with no `path` appearing twice, and every File_Object's kind SHALL equal the kind given by its `size` against the Desk_Threshold and Chest_Threshold.

**Validates: Requirements 6.11, 6.12**

### Property 15: Ghosts, Candles, Portraits and Clocks lie inside their own container

*For all* ManorPlan values, every Ghost placement SHALL lie inside the Box of its own Room, every Candle placement SHALL lie inside the Alcove_Box of its own Alcove with at most Candle_Cap Candles per Alcove, and every Portrait and Clock placement SHALL lie inside the Wing_Box.

**Validates: Requirements 7.6, 7.7, 7.8**

### Property 16: Every Ghost is anchored to a File_Object in range

*For all* ManorPlan values, every Ghost SHALL have a File_Object in the same Room whose `path` equals the Ghost's `path`, and the horizontal distance between the Ghost placement and that File_Object SHALL be at most Ghost_Range (3 World_Units).

**Validates: Requirements 7.2, 7.9**

### Property 17: Every Subject_Id gets exactly one Placement, and the conservation count holds

*For all* HauntingModel values, every Subject_Id of the HauntingModel SHALL appear in exactly one Placement of the ManorPlan, no Placement SHALL carry a Subject_Id absent from the HauntingModel, and the number of Placements with a non-null `subjectId` SHALL equal the number of Subject_Ids in the HauntingModel.

**Validates: Requirements 8.6, 8.9**

### Property 18: Every Report_Entry subject resolves, and every Viewpoint stands free of furniture

*For all* ManorPlan values, every Subject_Id in the `subjectIds` of every Report_Entry SHALL resolve to exactly one Placement, and every Viewpoint `position` SHALL lie outside the footprint of every File_Object of its Room.

**Validates: Requirements 8.7, 8.8**

### Property 19: Placement ids are unique

*For all* ManorPlan values, every Placement `id` SHALL be unique within the ManorPlan.

**Validates: Requirements 8.4**

## Property Reflection

Before finalizing the properties above, the prework's testable acceptance criteria were reviewed for redundancy:

- Requirement 2.7 (no-overlap among structural Boxes) and Requirement 6.9 (no-overlap among File_Objects in a Room) test the same shape of invariant at two different levels (structural Boxes vs. furniture within one Box). They are kept as two properties (6 and 13) rather than merged, because they range over different populations of Boxes and a counterexample at one level carries no information about the other — merging would hide which level failed.
- Requirement 6.10 (File_Object inside its Room) and Requirement 7.6/7.7/7.8 (Ghost/Candle/Portrait/Clock inside their container) are both "placement lies inside its container" containment checks. Ghosts/Candles/Portraits/Clocks are merged into one property (15) since they share the same shape of check across sibling placement kinds, but File_Objects are kept separate (Property 13) because Property 13 already carries the cap and no-overlap checks for the same population, and splitting the containment clause out would only duplicate the Room lookup already being done there.
- Requirement 4.6 (reachability) and Requirement 4.7 (every `opensInto` resolves and every Corridor_Box reaches the Hall) describe one connectivity fact from two angles — a Room reaching the Hall implies its Door's `opensInto` chain resolves, and the reverse direction is needed to rule out dangling `opensInto` values that happen not to be on any checked Room's path. They are merged into one property (10) that checks both directions together, since one Circulation_Graph traversal validates both.
- Requirement 8.6 (exactly-one-placement) and Requirement 8.9 (conservation count) are logically linked — if every Subject_Id maps to exactly one Placement and no Placement carries a foreign Subject_Id, the count equality in 8.9 follows arithmetically. They are kept together in one property (17) rather than split, since checking the count alone would not catch a Subject_Id appearing twice while another goes missing (a count-preserving swap), so the per-id check subsumes and must accompany the count check in the same assertion.
- Requirement 7.2 (Ghost anchored to a File_Object by path) and Requirement 7.9 (Ghost within Ghost_Range of that File_Object) are two clauses about the same pair (Ghost, its anchor File_Object) and are merged into one property (16), since testing the anchor without the range, or the range without confirming an anchor exists, would each be a weaker, partial check of the same relationship.

## Error Handling

`buildManorPlan` and `layoutManor` have no failure channel: Requirement 1.8 requires `buildManorPlan` to always return a `ManorPlan`, never throw, and never return an error value, even for a HauntingModel with no Rooms, no Alcoves, and a Boarded_Wing. This mirrors `buildHauntingModel`'s own contract in haunting-rules.

Internal "can't happen cleanly" cases degrade to the emptiest correct output rather than erroring:

| Condition | Behavior |
|---|---|
| HauntingModel has zero Rooms | `layoutManor` returns a Hall_Box-only house with one Floor and no Room_Boxes; `roomBoxes` is empty |
| HauntingModel has no Grand_Hall Room | The Hall_Box Placement still exists (Hall_Box is always present) with `subjectId: null` |
| A Room's File_Entry set under the RepoSnapshot is empty | Zero File_Objects for that Room; the Room_Box is still sized to at least Min_Room_Side |
| Spec_Wing is `boarded` | `layoutManor` sizes the Wing_Box to its fixed boarded size; `buildManorPlan` creates no Alcove, Portrait or Clock Placements |
| A Ghost's `path` has no matching File_Object in its Room (should not occur given haunting-rules' own invariants, but not assumed) | That Ghost is still placed inside its Room_Box at a default position, not anchored, and the anchor property (16) documents this as a precondition inherited from a well-formed HauntingModel rather than something `buildManorPlan` must repair |

Because every branch above produces a defined value instead of throwing, `ManorPlan` consumers (`src/scene/`, `src/ui/`) never need a try/catch around this stage; the only error channel in the whole app is the `IngestionError` from repo-ingestion's `src/data/` layer, surfaced before `buildManorPlan` is ever called (Requirement 16.7).

On the rendering side, failure is handled by graceful degradation rather than an error state: an absent, failed or unparsable `Prop_Model` GLB file falls back silently to the primitive build (Requirement 9.8), and a missing WebGL context falls back to a full-page Report_Panel (Requirement 9.14) rather than a blank canvas or a thrown error.

## Testing Strategy

**Property-based tests** (fast-check, `fc.assert(fc.property(...), { numRuns: 100 })` or more, one test per property, tagged `Feature: manor-generator, Property {n}: {property text}`) cover the 19 properties above, split by module as required by `structure.md`:

- `src/core/layout.property.test.ts` — Properties 6–13, 15 (Boxes, Doors, Staircase, Wing containment, File_Object cap/overlap/containment, Ghost/Candle/Portrait/Clock containment): these operate on `layoutManor`'s `LayoutInput`/`LayoutResult` directly where possible (Properties 6–9, 12) to keep shrinking fast, and on full `buildManorPlan` output where the property needs real File_Objects or HauntingModel subjects (Properties 13, 15, 16).
- `src/core/plan.property.test.ts` — Properties 1–5, 10, 11, 14, 16–19 (determinism, immutability, never-throws, round-trip, structure-independence, reachability, door clearance, File_Object identity, Ghost anchoring, Subject_Id conservation, report resolution, free-standing Viewpoints, Placement id uniqueness).

Both files generate `RepoSnapshot` and `HauntingModel` arbitraries by composing the same fast-check arbitraries haunting-rules and repo-ingestion already built for their own property tests (reused, not reimplemented), plus a small `LayoutInput` arbitrary local to `layout.property.test.ts` for the geometry-only properties — arbitrary room counts (0–12), object slot counts (0–25), and Spec_Wing shapes (boarded, or lit with 0–20 alcoves/portraits/clocks), matching the Reference_Plan's stated bounds.

**Unit tests** (Vitest, example-based) cover branches that are fixed boundaries or lookup tables rather than universal properties:

- `Desk_Threshold`/`Chest_Threshold` boundary sizes (19 999, 20 000, 199 999, 200 000 bytes) pinned as exact examples (Requirement 6.3).
- The Reference_Plan itself (12 Rooms of 25 File_Objects, 5 Ghosts per Room, a lit Spec_Wing with 20 Alcoves of 24 Candles, 20 Portraits, 20 Clocks) built once and checked for the documented draw-call-relevant counts and the 200ms pure-stage budget (Requirement 16.12), since this exact shape is referenced by name elsewhere in the spec and deserves a pinned example, not just generative coverage.
- `githubBlobUrl` percent-encoding for one concrete owner/repo/branch/path combination with special characters (space, `#`, non-ASCII), as a human-readable pin alongside Property 14's generative coverage of File_Object identity.
- One-Floor vs. multi-Floor Staircase/Landing branching (Requirement 3.4, 3.5) pinned at exactly 1, 4, 5 and 12 Rooms (the floor-count boundaries).

**Rendering tests** (`src/scene/`, `src/ui/`, `src/audio/`) are example-based and snapshot/interaction-based, not property-based, per the PBT-applicability rule in `tech.md` and this workflow's guidance — rendering is not a pure function with a meaningful "for all" statement, it is JSX driven by a fixed ManorPlan fixture:

- Component tests (Vitest + React Testing Library) using a small hand-built `ManorPlan` fixture and the Reference_Plan fixture: hover shows an outline and `pointer` cursor and sets it back on leave (Requirement 14.1, 14.2); click opens the Inspect_Panel with the right fields per object kind (Requirement 14.4–14.9); the Report_Panel orders entries, marks severity colours, and is keyboard-operable (Requirement 15.1, 15.2, 15.6); the HUD toggles (Orbit only, sound, report) reflect and change state (Requirement 12.12, 18.4, 18.5); `prefers-reduced-motion` swaps Swoop for Cut and removes flicker/bob/drift (Requirement 13.1–13.4).
- Integration smoke tests: `ManorApp` end-to-end with a mocked `ingestRepo`/`loadDemoRepo` reaching the `manor` screen state (Requirement 16.4); a WebGL-context-denial path reaching the full-page Report_Panel fallback (Requirement 9.14); an `AudioContext` mock confirming no context is created before the sound toggle is first pressed (Requirement 18.3).
- These are deliberately few and representative rather than exhaustive, per the "avoid writing too many unit tests" balance: the pure half carries the combinatorial coverage, the rendering half only needs to prove it reads the plan correctly and respects the motion/audio/WebGL fallback rules.
