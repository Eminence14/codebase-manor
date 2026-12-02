# Requirements Document

## Introduction

The manor generator turns a HauntingModel (defined by the haunting-rules spec) into a walkable 3D manor in the browser, plus the 2D interface around it. The generator has two halves.

The first half is pure. `src/core/layout.ts` and `src/core/plan.ts` place the Grand Hall, up to 12 rooms, the Spec Wing and every object inside a cutaway dollhouse, and output a ManorPlan that holds plain numbers only. The pure half is property-tested with fast-check.

The second half renders. `src/scene/` draws the ManorPlan with react-three-fiber and drei, `src/ui/` holds the landing page, inspect panel and haunting report panel, and `src/audio/` holds the ambient sound. The scene never fetches repo data and never computes hauntings.

The look follows `.kiro/steering/spooky-but-readable.md`: a cutaway haunted dollhouse with a muted house, where only wax red `#d2412f`, flame gold `#f2c46b` and moss `#8fa173` carry signal colour. Every spooky effect maps to a Report_Entry.

Assumptions made in this document:

- The HauntingModel has no list of file names or sizes, only each Room's `fileCount`, `totalSize` and `hiddenFileCount`. The Plan_Builder therefore takes both the RepoSnapshot and the HauntingModel as input, and takes the blob File_Entry values of each Room from the RepoSnapshot.
- The HauntingModel has no cap on the number of Alcoves, Portraits or Clocks. The Layout_Engine places every one of them, and the Spec_Wing grows to fit.
- A File_Object has no Report_Entry of its own. The Report_Entry of the File_Object's Room is the equivalent report entry, and a Room in the Fresh_Tier has none. The Inspect_Panel states this plainly.
- The Ingestion_Service in `ingestRepo` offers no progress callback. The loading display therefore shows named stages, not a measured percentage during the network stage.
- Same-origin asset loading (GLB models and the audio file) is allowed in `src/scene/` and `src/audio/`. "The scene never fetches" refers to repo data and GitHub hosts.

## Glossary

- **Layout_Engine**: The pure function `layoutManor` in `src/core/layout.ts` that turns a LayoutInput into the geometry of a ManorPlan.
- **Plan_Builder**: The pure function `buildManorPlan` in `src/core/plan.ts` that takes a RepoSnapshot and a HauntingModel and returns a ManorPlan.
- **HauntingModel**: The input value defined by haunting-rules in `src/core/types.ts`, holding Rooms, Ghosts, the Spec_Wing and the Haunting_Report.
- **RepoSnapshot**: The value defined by repo-ingestion in `src/core/types.ts`, holding `repoRef`, `defaultBranch`, `entries` and the other snapshot fields.
- **Room**, **Ghost**, **Alcove**, **Candle**, **Portrait**, **Clock**, **Boarded_Wing**, **Report_Entry**, **Subject_Id**, **Light_Level**, **Dust_Level**, **Staleness_Tier**, **Grand_Hall**, **Spec_Wing**, **Room_Object_Cap**, **Ghost_Cap**, **Candle_Cap**, **Rule_Cap** and **Haunting_Report**: The terms defined by haunting-rules, used here with the same meaning.
- **Ingestion_Service**, **Demo_Repos**, **Demo_Loader**, **Ingestion_Error**, **Token_Holder** and **Input_Parser**: The terms defined by repo-ingestion, used here with the same meaning.
- **ManorPlan**: The typed value defined in `src/core/types.ts` that holds the repo reference, the default branch, the HauntingModel, the House_Bounds, every Box, Door, Placement and Viewpoint, and nothing but strings, finite numbers, booleans, arrays and plain objects.
- **Box**: An axis-aligned volume with `x`, `y`, `z` (the minimum corner), `width` (x extent), `height` (y extent) and `depth` (z extent), in World_Units.
- **World_Unit**: The unit of length in a ManorPlan. One World_Unit equals one metre of the miniature.
- **Floor**: A whole number from 0 to 2. Floor 0 is the ground floor. The base height of Floor `f` is `f` times the Floor_Height.
- **Floor_Height**: 4 World_Units, the vertical distance between the bases of two adjacent Floors.
- **Room_Height**: 3 World_Units, the `height` of every Room_Box, Hall_Box, Corridor_Box and Wing_Box.
- **Room_Box**: The Box of one Room that has a non-empty `folder`.
- **Hall_Box**: The Box of the Grand_Hall. The Hall_Box exists in every ManorPlan, also when the HauntingModel has no Grand_Hall Room.
- **Wing_Box**: The Box of the Spec_Wing, or of the Boarded_Wing.
- **Corridor_Box**: A Box that joins Doors to the Hall_Box or to a Landing. A Landing is a Corridor_Box on Floor 1 or 2 directly above the Staircase.
- **Staircase**: The structure inside the Hall_Box that joins Floor 0 to every Landing, recorded with a footprint, a start point and an end point.
- **Alcove_Box**: The Box of one Alcove, inside the Wing_Box.
- **House_Bounds**: The smallest Box that contains every Room_Box, the Hall_Box, the Wing_Box and every Corridor_Box.
- **Door**: A record with `id`, `roomId`, `opensInto` (the id of a Corridor_Box or of the Hall_Box), a `position` on the boundary of the room footprint, a `width` and a `boarded` flag.
- **Door_Width**: 1.2 World_Units.
- **Door_Clearance**: A square of 1.5 World_Units in front of a Door, inside the room, that no Object_Slot may cover.
- **Circulation_Graph**: The graph whose nodes are the Room_Boxes, the Hall_Box, the Wing_Box, the Corridor_Boxes and the Staircase, and whose edges are the Doors, the links between Corridor_Boxes and the Hall_Box, and the Staircase links between the Hall_Box and the Landings.
- **Rooms_Per_Floor**: 4, the largest number of Room_Boxes on one Floor.
- **Min_Room_Side**: 4 World_Units. **Max_Room_Side**: 12 World_Units.
- **Wall_Margin**: 0.3 World_Units, the least distance between a placed item and the walls of its Box.
- **Front_Face**: The face of a Box on its maximum `z` side, which is the face the exterior camera looks at.
- **Placement**: A record in the ManorPlan for exactly one placed item, with `id`, `kind`, `subjectId` (a Subject_Id or `null`), its position or Box, and a Viewpoint.
- **File_Object**: A Placement for one file, of kind `bookshelf`, `desk` or `chest`, with `path`, `size`, `linkTarget`, and `reportEntryId`.
- **Object_Slot**: The footprint (`x`, `z`, `width`, `depth`, `rotationY`) and `height` of one File_Object.
- **Desk_Threshold**: 20 000 bytes. **Chest_Threshold**: 200 000 bytes.
- **Ghost_Range**: 3 World_Units, the greatest horizontal distance between a Ghost placement and the File_Object of its `path`.
- **Viewpoint**: A record with a standing `position` and a `lookAt` point, used by the Camera_Controller.
- **Eye_Height**: 1.6 World_Units above the base of the Floor.
- **Manor_Scene**: The react-three-fiber component tree in `src/scene/` that renders a ManorPlan.
- **Camera_Controller**: The component in `src/scene/` that owns the Exterior_View, the First_Person_View, the Orbit_Only_Mode and the camera moves between them.
- **Exterior_View**: The orbitable cutaway view of the whole house from the Front_Face side.
- **First_Person_View**: The view with WASD movement and mouse look with pointer lock, at Eye_Height.
- **Orbit_Only_Mode**: The mode in which the visitor can only orbit and zoom, with no pointer lock and no WASD.
- **Swoop**: The animated camera move from the Exterior_View to a Viewpoint, lasting 1 to 2 seconds.
- **Cut**: A camera change that completes in a single frame.
- **Reduced_Motion**: The state in which the media query `prefers-reduced-motion: reduce` matches.
- **Manor_App**: The top-level React component that owns the screen state (`landing`, `loading`, `error`, `manor`) and calls the Ingestion_Service or Demo_Loader, then `buildHauntingModel`, then the Plan_Builder.
- **Landing_Page**: The screen in `src/ui/` with the repo input, the demo repo buttons and the error display.
- **Loading_Display**: The part of the Landing_Page that shows the named stages of generation.
- **Inspect_Panel**: The 2D panel in `src/ui/` that describes the clicked object.
- **Report_Panel**: The 2D panel in `src/ui/` that lists every Report_Entry of the Haunting_Report.
- **HUD**: The row of buttons over the Manor_Scene: back to exterior, orbit only, sound, report, and new repo.
- **Paper_Card**: The panel style: Panel background `#241b20`, Line border `#3a2d33`, 12px radius, Bone text `#ece4d6`.
- **Audio_Controller**: The module in `src/audio/` that plays the one ambient loop with the Web Audio API.
- **Prop_Model**: An optional GLB file in `public/models/` named `{kind}.glb` for a prop kind.
- **Draw_Call_Budget**: 300, the largest number of draw calls in one frame of the Exterior_View.
- **Reference_Plan**: A ManorPlan with 12 Room_Boxes of 25 File_Objects each, 5 Ghosts per Room, a lit Spec_Wing with 20 Alcoves of 24 Candles each, 20 Portraits and 20 Clocks.
- **Point_Light_Pool**: 8, the fixed number of warm point lights in the Manor_Scene.
- **Dust_Mote_Count**: The number of dust motes per Room: 0 for `none`, 40 for `light`, 120 for `heavy`, 200 for `dust-sheets`.

## Requirements

### Requirement 1: Provide a pure, deterministic ManorPlan builder

**User Story:** As a maintainer, I want one pure function from RepoSnapshot and HauntingModel to ManorPlan, so that the layout can be property-tested and the scene only renders.

#### Acceptance Criteria

1. THE Plan_Builder SHALL accept a RepoSnapshot and a HauntingModel and SHALL return a ManorPlan.
2. THE Layout_Engine and THE Plan_Builder SHALL reside in `src/core/layout.ts` and `src/core/plan.ts` and SHALL import no React, three, DOM or fetch API.
3. THE ManorPlan type and every type nested in the ManorPlan SHALL be defined in `src/core/types.ts`.
4. THE Layout_Engine and THE Plan_Builder SHALL use no random source and SHALL read no clock.
5. THE Plan_Builder SHALL leave the input RepoSnapshot and HauntingModel unmodified.
6. THE ManorPlan SHALL contain only strings, finite numbers, booleans, arrays and plain objects, and SHALL contain no `NaN`, no infinity and no `undefined`.
7. THE ManorPlan SHALL contain the repo reference, the default branch and the HauntingModel, so that the Manor_Scene and the UI need no other input.
8. FOR ALL RepoSnapshot and HauntingModel pairs, THE Plan_Builder SHALL return a ManorPlan and SHALL complete without throwing, including for a HauntingModel with no Rooms, no Alcoves and a Boarded_Wing.
9. FOR ALL RepoSnapshot and HauntingModel pairs, calling THE Plan_Builder twice SHALL produce deeply equal ManorPlan values (determinism property).
10. FOR ALL ManorPlan values, converting the ManorPlan to JSON text and back SHALL produce a value deeply equal to the original (round-trip property).
11. FOR ALL HauntingModel values, the Box, Door, Staircase, Alcove, Candle, Portrait, Clock and Boarded_Wing geometry of the ManorPlan SHALL be equal for every RepoSnapshot paired with that HauntingModel (structure-independence property).

### Requirement 2: Place rooms on floors in a cutaway dollhouse

**User Story:** As a visitor, I want the rooms arranged like a cutaway dollhouse, so that I can see into every room from outside.

#### Acceptance Criteria

1. THE Layout_Engine SHALL assign each Room_Box to a Floor in the order of the Rooms in the HauntingModel, filling Floor 0 first, then Floor 1, then Floor 2, with at most the Rooms_Per_Floor Room_Boxes on each Floor.
2. THE Layout_Engine SHALL use only as many Floors as needed, so that the number of Floors equals the larger of 1 and the number of Room_Boxes divided by the Rooms_Per_Floor, rounded up.
3. THE Layout_Engine SHALL give every Room_Box a `width` and a `depth` from Min_Room_Side to Max_Room_Side, a `height` equal to the Room_Height, and a `y` equal to the base height of its Floor.
4. THE Layout_Engine SHALL size each Room_Box so that all of the Room's Object_Slots fit inside the Room_Box with the Wall_Margin and the Door_Clearance respected.
5. THE Layout_Engine SHALL place Room_Boxes so that no Room_Box has a Front_Face that is hidden from the exterior camera by another Box on the same Floor.
6. THE ManorPlan SHALL record the House_Bounds as the smallest Box that contains every Room_Box, the Hall_Box, the Wing_Box and every Corridor_Box.
7. FOR ALL ManorPlan values, no two of the Room_Boxes, the Hall_Box, the Wing_Box and the Corridor_Boxes SHALL share any interior volume, and Boxes that only touch at a face SHALL count as not overlapping (no-overlap property).
8. FOR ALL ManorPlan values, every Room_Box, the Hall_Box, the Wing_Box and every Corridor_Box SHALL lie inside the House_Bounds (containment property).
9. FOR ALL ManorPlan values, the House_Bounds SHALL equal the smallest Box that contains all of those Boxes, so that a House_Bounds larger than needed fails the check.
10. FOR ALL ManorPlan values, each Floor SHALL have at most the Rooms_Per_Floor Room_Boxes, and every Floor below the highest used Floor SHALL have exactly the Rooms_Per_Floor Room_Boxes (floor-filling property).
11. FOR ALL ManorPlan values, for every Room_Box, no other Box that overlaps the Room_Box in both its x range and its y range SHALL have a minimum `z` greater than or equal to the maximum `z` of the Room_Box (front-face visibility property).

### Requirement 3: Place the Grand Hall and the staircase

**User Story:** As a visitor, I want a central hall with a staircase, so that the house has an obvious entrance and a route between floors.

#### Acceptance Criteria

1. THE Layout_Engine SHALL place the Hall_Box on Floor 0 with `y` equal to 0 and `height` equal to the Room_Height.
2. THE Layout_Engine SHALL place the Hall_Box so that its centre lies within the middle third of the House_Bounds in both the x axis and the z axis.
3. THE Layout_Engine SHALL place the Staircase with its whole footprint inside the Hall_Box and inside the Wall_Margin of the Hall_Box walls.
4. WHEN the ManorPlan uses more than one Floor, THE Layout_Engine SHALL place one Landing on each Floor above Floor 0, directly above the footprint of the Staircase.
5. WHEN the ManorPlan uses exactly one Floor, THE Layout_Engine SHALL place a Staircase with no Landing.
6. WHEN the HauntingModel contains a Grand_Hall Room, THE Plan_Builder SHALL give the Hall_Box placement the Subject_Id of that Room.
7. WHEN the HauntingModel contains no Grand_Hall Room, THE Plan_Builder SHALL give the Hall_Box placement a `subjectId` of `null`.
8. FOR ALL ManorPlan values, every Landing SHALL lie directly above the Staircase footprint and SHALL be linked to the Staircase in the Circulation_Graph.

### Requirement 4: Give every room a door that reaches the Grand Hall

**User Story:** As a visitor, I want every room to connect to the hall, so that I can walk from anywhere to anywhere.

#### Acceptance Criteria

1. THE Layout_Engine SHALL give every Room_Box exactly one Door that opens into a Corridor_Box or into the Hall_Box.
2. THE Layout_Engine SHALL set the `width` of every Door to the Door_Width.
3. THE Layout_Engine SHALL place the `position` of a Door on the boundary of its room footprint and on the boundary or inside the footprint of the Box named by `opensInto`, at the Floor of the room.
4. THE Layout_Engine SHALL place the Wing_Box with one Door that opens into the Hall_Box or into a Corridor_Box on Floor 0.
5. THE Layout_Engine SHALL record in each Corridor_Box the ids of the Boxes it connects to.
6. FOR ALL ManorPlan values, every Room_Box SHALL have a path in the Circulation_Graph to the Hall_Box, through its Door, through Corridor_Boxes, and for Rooms on Floor 1 or 2 through a Landing and the Staircase (reachability property).
7. FOR ALL ManorPlan values, every Door `opensInto` value SHALL name a Corridor_Box or the Hall_Box that exists in the same ManorPlan, and every Corridor_Box SHALL have a path in the Circulation_Graph to the Hall_Box.
8. FOR ALL ManorPlan values, every Door SHALL lie within the horizontal extent of the wall of its Box and the Door_Width SHALL fit inside that wall with the Wall_Margin respected on each side.
9. FOR ALL ManorPlan values, no Object_Slot of any Room SHALL overlap the Door_Clearance of any Door of that Room (clear-doorway property).

### Requirement 5: Place the Spec Wing as its own wing, or board it up

**User Story:** As a Kiro user, I want the specs in their own wing, and a boarded wing when a repo has no `.kiro` folder, so that the repo's planning is easy to find.

#### Acceptance Criteria

1. THE Layout_Engine SHALL place the Wing_Box on Floor 0, beside the main block of Room_Boxes, so that the Wing_Box shares no interior volume with any other Box.
2. WHEN the Spec_Wing of the HauntingModel has the kind `lit`, THE Layout_Engine SHALL place one Alcove_Box for each Alcove inside the Wing_Box, with no two Alcove_Boxes sharing interior volume.
3. WHEN the Spec_Wing has the kind `lit`, THE Layout_Engine SHALL grow the Wing_Box in rows so that every Alcove_Box fits, for any number of Alcoves from 0 upward.
4. WHEN the Spec_Wing has the kind `lit`, THE Layout_Engine SHALL place each Portrait on a wall surface of the Wing_Box and each Clock on a wall surface or on the floor of the Wing_Box, inside the Wing_Box with the Wall_Margin respected.
5. WHEN the Spec_Wing has the kind `boarded`, THE Layout_Engine SHALL place a Wing_Box of a fixed size, set the `boarded` flag of its Door to true, and place board strips across the Door.
6. WHEN the Spec_Wing has the kind `boarded`, THE Plan_Builder SHALL give the Wing_Box placement the Subject_Id of the Boarded_Wing.
7. WHEN the Spec_Wing has the kind `lit`, THE Plan_Builder SHALL give the Wing_Box placement a `subjectId` of `null`.
8. FOR ALL ManorPlan values, every Alcove_Box, Portrait placement and Clock placement SHALL lie inside the Wing_Box (containment property).
9. FOR ALL ManorPlan values, the Wing_Box Door SHALL have `boarded` equal to true if and only if the Spec_Wing of the HauntingModel has the kind `boarded`.

### Requirement 6: Place files as bookshelves, desks and chests sized by file size

**User Story:** As a visitor, I want each file shown as a piece of furniture whose size reflects the file, so that big files stand out.

#### Acceptance Criteria

1. THE Plan_Builder SHALL take the blob File_Entry values of each Room from the RepoSnapshot, beneath its folder, or in the Root_Bucket for the Grand_Hall.
2. THE Plan_Builder SHALL rank the files of a Room with every file that has a Ghost first, then by `size` in descending order, then by `path` in ascending code-unit order, and SHALL create one File_Object for each of the first Room_Object_Cap files.
3. THE Layout_Engine SHALL set the kind of a File_Object to `bookshelf` for a `size` below the Desk_Threshold, to `desk` for a `size` from the Desk_Threshold up to but not including the Chest_Threshold, and to `chest` for a `size` at or above the Chest_Threshold.
4. THE Layout_Engine SHALL give each File_Object a footprint of at most 1.6 World_Units wide and 1.0 World_Unit deep, and a `height` that does not decrease as `size` increases within one kind.
5. THE Layout_Engine SHALL place each File_Object inside its Room_Box, or inside the Hall_Box for the Grand_Hall, with the Wall_Margin respected.
6. THE Plan_Builder SHALL set the `linkTarget` of each File_Object to `https://github.com/{owner}/{repo}/blob/{defaultBranch}/{path}`, with each path segment and each default-branch segment percent-encoded and the `/` separators kept.
7. THE Plan_Builder SHALL set the `reportEntryId` of each File_Object to the `id` of the Report_Entry of its Room, or of its Ghost when it has one, and to `null` when neither exists.
8. FOR ALL ManorPlan values, every Room SHALL have at most the Room_Object_Cap File_Objects, and the number of File_Objects of a Room SHALL equal the `fileCount` of the Room minus its `hiddenFileCount` (cap-bookkeeping property).
9. FOR ALL ManorPlan values, the footprints of two File_Objects in the same Room SHALL share no interior area (no-overlap property).
10. FOR ALL ManorPlan values, every File_Object SHALL lie inside the Box of its own Room (containment property).
11. FOR ALL ManorPlan values, every `path` of a File_Object SHALL be a blob File_Entry of the RepoSnapshot beneath the folder of its Room, and no `path` SHALL appear in two File_Objects (uniqueness property).
12. FOR ALL ManorPlan values, every File_Object kind SHALL equal the kind given by its `size` and the two thresholds (size-class property).

### Requirement 7: Place ghosts, candles, portraits and clocks

**User Story:** As a visitor, I want ghosts beside their files and candles in their alcoves, so that every haunting has a place in the house.

#### Acceptance Criteria

1. THE Layout_Engine SHALL place each Ghost inside the Box of the Room named by its `roomFolder`, at a height from 1.0 to 2.2 World_Units above the base of that Floor.
2. THE Layout_Engine SHALL place each Ghost within the Ghost_Range, measured horizontally, of the File_Object whose `path` equals the `path` of the Ghost.
3. THE Layout_Engine SHALL place each Candle on a surface inside the Alcove_Box of its Alcove, with no two Candles of one Alcove sharing a position.
4. THE Layout_Engine SHALL place each Portrait as a flat frame on a wall surface of the Wing_Box, facing into the Wing_Box.
5. THE Layout_Engine SHALL place each Clock inside the Wing_Box.
6. FOR ALL ManorPlan values, every Ghost placement SHALL lie inside the Box of its own Room (containment property).
7. FOR ALL ManorPlan values, every Candle placement SHALL lie inside the Alcove_Box of its own Alcove, and every Alcove SHALL have at most the Candle_Cap Candle placements (containment property).
8. FOR ALL ManorPlan values, every Portrait placement and every Clock placement SHALL lie inside the Wing_Box (containment property).
9. FOR ALL ManorPlan values, every Ghost SHALL have a File_Object in the same Room whose `path` equals the Ghost `path` (ghost-anchor property).
10. FOR ALL ManorPlan values, each Room SHALL have at most the Ghost_Cap Ghost placements.

### Requirement 8: Give every subject exactly one placement and one viewpoint

**User Story:** As a visitor, I want every item in the haunting report to exist in the manor, so that the report and the house always agree.

#### Acceptance Criteria

1. THE Plan_Builder SHALL create exactly one Placement for each Subject_Id of the HauntingModel, which covers every Room, Ghost, Alcove, Candle, Portrait, Clock and the Boarded_Wing.
2. THE Plan_Builder SHALL give each Placement a `kind` from `room`, `hall`, `wing`, `alcove`, `file`, `ghost`, `candle`, `portrait`, `clock` and `boarded-wing`.
3. THE Plan_Builder SHALL give each Placement a Viewpoint whose `position` lies inside the Box that contains the Placement, at the Eye_Height above the base of its Floor, and whose `lookAt` is the centre of the Placement.
4. THE Plan_Builder SHALL give each Placement an `id` that is unique within the ManorPlan.
5. THE Plan_Builder SHALL set the `reportEntryId` of each Placement that has a Subject_Id to the `id` of a Report_Entry whose `subjectIds` contain that Subject_Id, and SHALL leave `reportEntryId` as `null` when no such Report_Entry exists.
6. FOR ALL HauntingModel values, every Subject_Id of the HauntingModel SHALL appear in exactly one Placement of the ManorPlan, and no Placement SHALL carry a Subject_Id that is absent from the HauntingModel (exactly-one-placement property).
7. FOR ALL ManorPlan values, every Subject_Id in the `subjectIds` of every Report_Entry SHALL resolve to exactly one Placement (report-resolution property).
8. FOR ALL ManorPlan values, every Viewpoint `position` SHALL lie outside the footprint of every File_Object of its Room (free-standing property).
9. FOR ALL ManorPlan values, the number of Placements with a non-null Subject_Id SHALL equal the number of Subject_Ids in the HauntingModel (conservation property).

### Requirement 9: Render the plan with chunky low-poly primitives and instancing

**User Story:** As a visitor, I want a readable miniature house that runs smoothly, so that I can scan the repo at a glance.

#### Acceptance Criteria

1. THE Manor_Scene SHALL render only the ManorPlan it receives and SHALL import nothing from `src/data/`.
2. THE Manor_Scene SHALL compute no Staleness_Tier, Light_Level, Dust_Level, Ghost or Report_Entry, and SHALL read each of those only from the HauntingModel in the ManorPlan.
3. THE Manor_Scene SHALL build each prop kind from chunky low-poly primitives with bevelled edges and matte materials of roughness 0.7 or higher, with emission used only on flames, ghosts, windows and portraits.
4. THE Manor_Scene SHALL colour house walls with Bone `#ece4d6` or Dusty grey `#514945`, trim and wood with Dark wood `#2a1d18`, and the ground and sky with Aubergine night `#1a1317`.
5. THE Manor_Scene SHALL omit the Front_Face wall of every Room_Box, the Hall_Box and every Alcove_Box in the Exterior_View, so that the interior is visible.
6. THE Manor_Scene SHALL draw all books, all candle flames and all dust motes with instanced meshes, each kind in one draw call per shared mesh and material.
7. WHERE a Prop_Model for a prop kind exists in `public/models/`, THE Manor_Scene SHALL load that GLB file, scale the model to the dimensions of the Placement, and use the model in place of the primitive build.
8. IF a Prop_Model is absent, fails to load or does not parse as a GLB file, THEN THE Manor_Scene SHALL render the primitive build for that prop kind and SHALL show no error to the visitor.
9. THE Manor_Scene SHALL render at most the Draw_Call_Budget draw calls per frame in the Exterior_View of the Reference_Plan.
10. WHEN the HauntingModel gives a Room a `hiddenFileCount` above 0, THE Manor_Scene SHALL render a sign in that Room reading "+N more files" with N equal to `hiddenFileCount`.
11. WHEN an Alcove has a `hiddenTaskCount` above 0, THE Manor_Scene SHALL render a sign in that Alcove reading "+N more tasks" with N equal to `hiddenTaskCount`.
12. THE Manor_Scene SHALL render a nameplate for every Room_Box and for the Hall_Box showing the Room `label` in Inter at a size of at least 13 CSS pixels in the Exterior_View at the default camera position on a 1280 by 720 viewport.
13. WHEN a Room has a Report_Entry with Severity `problem`, THE Manor_Scene SHALL draw the nameplate accent of that Room in wax red `#d2412f`, and WHEN a Room has no such Report_Entry, THE Manor_Scene SHALL draw the accent in Bone.
14. IF the browser cannot create a WebGL context, THEN THE Manor_App SHALL show the Report_Panel as a full-page view with every entry and its GitHub link, and SHALL state that the 3D view is unavailable.

### Requirement 10: Light the manor from the data

**User Story:** As a visitor, I want dark rooms to mean neglected code, so that brightness tells me where to look.

#### Acceptance Criteria

1. THE Manor_Scene SHALL light the scene with exactly one directional moonlight in Moon blue `#8ea6ff`, of low intensity, from outside the House_Bounds, with soft shadows.
2. THE Manor_Scene SHALL set the fill light intensity of each Room to its Light_Level multiplied by one shared maximum, so that a Room with a lower Light_Level has a lower fill intensity.
3. THE Manor_Scene SHALL give the fill light of a Room a cold tint when the Room is in the Stale_Tier or the Ancient_Tier.
4. THE Manor_Scene SHALL place warm point lights only at Candle positions and in Rooms in the Fresh_Tier.
5. THE Manor_Scene SHALL colour warm light with a tint of HSL saturation at most 35 percent, so that only wax red, flame gold and moss are saturated.
6. THE Manor_Scene SHALL use a fixed Point_Light_Pool of warm point lights, assigned to the eligible positions nearest the camera, and SHALL show every remaining Candle by its emissive flame and halo alone.
7. WHEN a Room has the Dust_Level `light`, `heavy` or `dust-sheets`, THE Manor_Scene SHALL render the Dust_Mote_Count of dust motes for that Room as one instanced mesh.
8. WHEN a Room has the Dust_Level `heavy` or `dust-sheets`, THE Manor_Scene SHALL render cobwebs in the corners of that Room.
9. WHEN a Room has the Dust_Level `dust-sheets`, THE Manor_Scene SHALL cover every File_Object of that Room with a dust sheet.
10. WHEN a Room has the Dust_Level `none`, THE Manor_Scene SHALL render no dust motes, no cobwebs and no dust sheets in that Room.
11. FOR ALL Rooms in one ManorPlan, WHEN the first Room has a lower Light_Level than the second Room, THE fill intensity of the first Room SHALL be lower than that of the second Room (order-preservation property on the lighting function).

### Requirement 11: Render ghosts and flames so that signal colours read from outside

**User Story:** As a visitor, I want ghosts, open tasks and done tasks to be told apart from the dollhouse view, so that I see progress and problems without walking in.

#### Acceptance Criteria

1. THE Manor_Scene SHALL render each Ghost as a soft, semi-transparent shape with an opacity of at most 0.6, an emissive glow in wax red `#d2412f`, and no face or gore.
2. WHILE Reduced_Motion is not active, THE Manor_Scene SHALL bob each Ghost with a vertical amplitude of at most 0.15 World_Units and a period of at least 4 seconds, and SHALL drift each Ghost within 0.5 World_Units of its Placement and inside its Room_Box.
3. THE Manor_Scene SHALL render each `open` Candle with a flame in flame gold `#f2c46b` and each `lit` Candle with a flame in moss `#8fa173`.
4. THE Manor_Scene SHALL surround each flame with a halo of the colour of that flame, with a world-space radius of at least 0.5 World_Units and a diameter of at least 10 pixels in the Exterior_View at the default camera position on a 1280 by 720 viewport.
5. THE Manor_Scene SHALL render an `open` Candle with a tall teardrop flame and a solid halo, and a `lit` Candle with a short round flame and a ring halo, so that the two states differ without colour.
6. WHILE Reduced_Motion is not active, THE Manor_Scene SHALL flicker each `open` Candle flame gently in intensity and size, and SHALL keep each `lit` Candle flame steady.
7. THE Manor_Scene SHALL render the Portrait frames with an emissive face and the clocks with a Bone face and a Dark wood case.
8. THE Manor_Scene SHALL use no colour with a saturation above that of the Bone palette entry other than wax red, flame gold and moss.

### Requirement 12: Start outside, swoop in, walk, and return

**User Story:** As a visitor, I want to see the whole house first, then fly into a room and walk around, so that exploring feels like entering a dollhouse.

#### Acceptance Criteria

1. WHEN the ManorPlan is first shown, THE Camera_Controller SHALL start in the Exterior_View, framing the House_Bounds so that all eight corners of the House_Bounds lie inside the viewport for viewport aspect ratios from 0.5 to 2.5.
2. WHILE in the Exterior_View, THE Camera_Controller SHALL allow orbit and zoom, with a minimum polar angle that keeps the camera above the ground and with distance limits that keep the House_Bounds in view.
3. WHEN the visitor clicks a Room_Box surface, the Hall_Box surface or a Wing_Box surface in the Exterior_View, THE Camera_Controller SHALL perform a Swoop to the Viewpoint of that Placement.
4. WHEN a Swoop ends and Orbit_Only_Mode is off, THE Camera_Controller SHALL enter the First_Person_View and SHALL request pointer lock.
5. IF the pointer lock request is denied, THEN THE Camera_Controller SHALL show a prompt reading "Click to look around" and SHALL enter pointer lock on the next click.
6. WHILE in the First_Person_View, THE Camera_Controller SHALL move the camera with the W, A, S and D keys at 3 World_Units per second and SHALL turn the view with the mouse.
7. WHILE in the First_Person_View, THE Camera_Controller SHALL keep the camera at the Eye_Height above the base of the current Floor, and SHALL prevent the camera from passing through walls except at Door openings, through File_Object footprints, or out of the House_Bounds.
8. WHILE in the First_Person_View, WHEN the camera moves onto the Staircase footprint, THE Camera_Controller SHALL raise or lower the camera along the Staircase toward the Landing or the Hall_Box in the direction of travel.
9. WHEN the visitor presses Escape in the First_Person_View with no panel open, or presses the "Back to exterior" button in the HUD, THE Camera_Controller SHALL release pointer lock and return to the Exterior_View.
10. WHEN the visitor clicks an object under the crosshair in the First_Person_View, THE Camera_Controller SHALL release pointer lock, SHALL stay at its position, and THE Inspect_Panel SHALL open.
11. WHERE the device reports a coarse primary pointer, or the browser has no pointer lock support, THE Camera_Controller SHALL start in Orbit_Only_Mode.
12. THE HUD SHALL provide an "Orbit only" toggle that switches Orbit_Only_Mode on and off at any time.
13. WHILE Orbit_Only_Mode is on, WHEN the visitor clicks a Room_Box surface, THE Camera_Controller SHALL move the orbit target to the centre of that Room_Box at a distance that frames the Room_Box, and SHALL enable no pointer lock and no WASD movement.
14. THE Camera_Controller SHALL complete a Swoop in 1 to 2 seconds with eased motion, and SHALL complete the return to the Exterior_View in at most 2 seconds.

### Requirement 13: Honour reduced motion

**User Story:** As a visitor sensitive to motion, I want the manor to hold still, so that I can use it comfortably.

#### Acceptance Criteria

1. WHILE Reduced_Motion is active, THE Camera_Controller SHALL perform a Cut instead of a Swoop for every move between the Exterior_View and a Viewpoint.
2. WHILE Reduced_Motion is active, THE Manor_Scene SHALL render every flame at constant intensity and size.
3. WHILE Reduced_Motion is active, THE Manor_Scene SHALL render every Ghost at its Placement position with no bobbing and no drift.
4. WHILE Reduced_Motion is active, THE Manor_Scene SHALL render every dust mote at a fixed position.
5. WHILE Reduced_Motion is active, THE Loading_Display SHALL show its stages with no animated spinner and no animated progress bar.
6. WHEN the value of the `prefers-reduced-motion` media query changes while the Manor_Scene is shown, THE Manor_Scene and THE Camera_Controller SHALL apply the new value within one second, with no page reload.
7. WHILE Reduced_Motion is active, THE Camera_Controller SHALL keep every Ghost, flame and other emissive effect visible and in its signal colour.

### Requirement 14: Make every object clickable, hoverable and inspectable

**User Story:** As a visitor, I want to click any object and learn what it is and why it matters, so that I can act on what I find.

#### Acceptance Criteria

1. WHEN the pointer hovers over a File_Object, Ghost, Candle, Portrait, Clock, Alcove, Room_Box, Hall_Box, Wing_Box or Boarded_Wing, THE Manor_Scene SHALL draw an outline in Bone `#ece4d6` around that object and SHALL set the cursor to `pointer`.
2. WHEN the pointer leaves the object, THE Manor_Scene SHALL remove the outline and SHALL restore the default cursor.
3. WHEN the visitor clicks a File_Object, Ghost, Candle, Portrait, Clock, Alcove or Boarded_Wing, THE Inspect_Panel SHALL open and show what the object is, why it is haunted, and a link to GitHub.
4. THE Inspect_Panel SHALL state for a Ghost its file path, its marker kinds and `markerCount`, and the text and line of its first marker.
5. THE Inspect_Panel SHALL state for a Candle its task text, whether the task is done or open, and the name of its spec.
6. THE Inspect_Panel SHALL state for a Portrait its title, each stored rule, and "+N more rules" when the `ruleCount` exceeds the number of stored rules.
7. THE Inspect_Panel SHALL state for a Clock its hook name and that hooks fire by themselves.
8. THE Inspect_Panel SHALL state for a Room or the Hall_Box the text of its Report_Entry when one exists, and otherwise a sentence stating that the Room changed within the last 30 days and that nothing is reported.
9. THE Inspect_Panel SHALL state for a File_Object its path, its size in plain units, and the text of its `reportEntryId` Report_Entry when one exists, and otherwise a sentence stating that no haunting is reported for this file.
10. THE Inspect_Panel SHALL show a link labelled "Open on GitHub" whose target equals the `linkTarget` of the Report_Entry of the object, or the `linkTarget` of the File_Object, and SHALL open the link in a new tab with `rel="noopener noreferrer"`.
11. WHEN the visitor presses Escape or the close button while the Inspect_Panel is open, THE Inspect_Panel SHALL close and SHALL return focus to the element that opened it.
12. THE Inspect_Panel SHALL use plain-language wording, such as "12 files untouched for 365+ days", and SHALL show no raw staleness score.

### Requirement 15: List every haunting in the report panel and fly to its subject

**User Story:** As a visitor, I want a plain list of every haunting that I can scan and click, so that I can use the manor without 3D navigation.

#### Acceptance Criteria

1. THE Report_Panel SHALL list every Report_Entry of the Haunting_Report in the order of the HauntingModel, each with its Severity label in words (`Problem`, `In progress`, `Done` or `Info`), its text, and a link labelled "Open on GitHub" to its `linkTarget`.
2. THE Report_Panel SHALL mark each Report_Entry that has a Severity `problem`, `in-progress` or `done` with its Signal_Colour as a marker beside the Severity label, and SHALL mark `info` entries with no signal colour.
3. WHEN the visitor activates a Report_Entry that has at least one Subject_Id, THE Camera_Controller SHALL move the camera to the Viewpoint of the Placement of the first Subject_Id of that entry, by a Swoop, or by a Cut under Reduced_Motion.
4. WHEN the camera reaches the Viewpoint of a Report_Entry, THE Manor_Scene SHALL draw the hover outline on the subject for 2 seconds.
5. WHEN the visitor activates a Report_Entry that has no Subject_Id, THE Report_Panel SHALL keep the camera unchanged and SHALL show only the text and the GitHub link of the entry.
6. THE Report_Panel SHALL make every Report_Entry reachable and activatable with the keyboard keys Tab, Enter and Space, and SHALL show a visible focus ring.
7. WHEN the HauntingModel has no Report_Entry, THE Report_Panel SHALL show the sentence "Nothing is haunted here."
8. THE Report_Panel SHALL be collapsible from the HUD, and WHILE the viewport is narrower than 700 CSS pixels, THE Report_Panel SHALL appear as a bottom sheet.
9. FOR ALL ManorPlan values, every Report_Entry with at least one Subject_Id SHALL resolve to a Placement with a Viewpoint (report-to-camera property, checked on the pure ManorPlan).

### Requirement 16: Provide the landing page, loading display and typed errors

**User Story:** As a visitor, I want to enter a repo or pick a demo, see progress, and recover from failures, so that I am never stuck.

#### Acceptance Criteria

1. THE Landing_Page SHALL show a title in IM Fell English, a text input labelled "Enter a repo to haunt" that accepts `owner/repo` or a GitHub URL, a submit button, and one button for each of the three Demo_Repos labelled with the `label` of the Demo_Repo.
2. WHEN the visitor submits the input, THE Manor_App SHALL pass the text to the Ingestion_Service.
3. WHEN the visitor presses a demo repo button, THE Manor_App SHALL load the snapshot through the Demo_Loader.
4. WHEN a RepoSnapshot is returned, THE Manor_App SHALL call `buildHauntingModel` and then the Plan_Builder, and SHALL show the Manor_Scene.
5. WHILE the screen state is `loading`, THE Loading_Display SHALL show the stage names "Reading the repository", "Finding the hauntings" and "Building the manor", mark the current stage in flame gold, mark finished stages in moss, and set `role="status"` so that screen readers announce the stage.
6. WHILE the screen state is `loading`, THE Loading_Display SHALL show a Cancel button, and WHEN the visitor presses Cancel, THE Manor_App SHALL abort the request through its `AbortSignal` and return to the Landing_Page.
7. WHEN the Ingestion_Service or Demo_Loader returns an Ingestion_Error, THE Landing_Page SHALL show the `message` of the error, in wax red `#d2412f`, with a heading that names the `kind` in plain words, and SHALL keep the input text.
8. WHEN an Ingestion_Error is shown, THE Landing_Page SHALL show one button for each entry of its `demoRepos` list.
9. WHEN an Ingestion_Error of kind `rate-limited` is shown, THE Landing_Page SHALL show the reset time in the local time of the visitor and a password-type input for an optional personal access token that THE Landing_Page SHALL hand to the Token_Holder and to no other storage.
10. THE Landing_Page SHALL show each of the six Ingestion_Error kinds (`invalid-input`, `not-found`, `private-repo`, `rate-limited`, `timeout`, `too-large`) with a distinct heading.
11. WHEN the visitor presses "New repo" in the HUD, THE Manor_App SHALL dispose of the Manor_Scene and return to the Landing_Page.
12. THE Manor_App SHALL show the Manor_Scene within 5 seconds of a successful ingestion for the Reference_Plan on a mid-range laptop, and the pure stages of the Manor_App (`buildHauntingModel` and the Plan_Builder together) SHALL complete in at most 200 milliseconds for the Reference_Plan.

### Requirement 17: Style the interface from the steering palette and fonts

**User Story:** As a visitor, I want a consistent aged-paper look that is easy to read, so that the interface fits the house.

#### Acceptance Criteria

1. THE Landing_Page, Inspect_Panel, Report_Panel and HUD SHALL set titles in IM Fell English and body and data text in Inter, both loaded from Google Fonts, with a serif fallback for titles and a sans-serif fallback for body text.
2. THE Inspect_Panel, Report_Panel and Landing_Page cards SHALL use the Paper_Card style.
3. THE interface SHALL use Aubergine night `#1a1317` as the page background, and SHALL use only wax red, flame gold and moss as saturated colours.
4. THE interface SHALL set body text at 16 CSS pixels or larger and every other text at 13 CSS pixels or larger.
5. THE interface SHALL give every text and its background a contrast ratio of at least 4.5 to 1.
6. THE interface SHALL give every button, input and link a visible keyboard focus ring and an accessible name.
7. THE interface SHALL contain no analytics, no tracker and no third-party script.

### Requirement 18: Play one ambient loop only when the visitor asks

**User Story:** As a visitor, I want optional ambient sound that never starts by itself, so that the manor stays quiet unless I choose otherwise.

#### Acceptance Criteria

1. THE Audio_Controller SHALL play one ambient loop from one CC0 audio file in `public/audio/` with the Web Audio API.
2. WHEN the page loads, THE Audio_Controller SHALL start in the muted state and SHALL play no sound.
3. THE Audio_Controller SHALL start no audio playback and SHALL create no running AudioContext before the visitor activates the sound toggle in the HUD.
4. WHEN the visitor activates the sound toggle while muted, THE Audio_Controller SHALL start the loop and THE HUD SHALL show the toggle as on with `aria-pressed` equal to true.
5. WHEN the visitor activates the sound toggle while sound is on, THE Audio_Controller SHALL stop the loop and THE HUD SHALL show the toggle as off.
6. IF the audio file fails to load or decode, THEN THE HUD SHALL show the sound toggle as unavailable with an accessible label stating that sound is unavailable, and THE Manor_App SHALL continue without sound.
7. THE Audio_Controller SHALL write no sound preference to storage, so that every page load starts muted.

### Requirement 19: Hold the performance and cap budgets

**User Story:** As a visitor on a mid-range laptop, I want the manor to stay smooth, so that exploring does not stutter.

#### Acceptance Criteria

1. THE Manor_Scene SHALL target 60 frames per second in the Exterior_View and the First_Person_View of the Reference_Plan on a mid-range laptop.
2. THE Manor_Scene SHALL stay within the Draw_Call_Budget in the Exterior_View and in the First_Person_View of the Reference_Plan.
3. THE Manor_Scene SHALL render the "+N more files", "+N more tasks", "+N more haunted files" and "+N more rules" summaries from the HauntingModel and the ManorPlan, and SHALL render no object beyond the Room_Object_Cap, Ghost_Cap, Candle_Cap and Rule_Cap.
4. THE Manor_Scene SHALL limit the pixel ratio of the renderer to at most 2.
5. WHEN the Manor_Scene is disposed, THE Manor_Scene SHALL dispose of its geometries, materials, textures and event listeners.
6. THE Manor_Scene SHALL keep the number of active point lights at the Point_Light_Pool size at every frame, so that no shader recompiles occur while the visitor moves.

### Requirement 20: Keep the architecture boundaries

**User Story:** As a maintainer, I want the pure logic separate from rendering, so that the pure logic stays testable and the scene stays simple.

#### Acceptance Criteria

1. THE Layout_Engine and THE Plan_Builder SHALL be property-tested with fast-check in files named `layout.property.test.ts` and `plan.property.test.ts` beside the modules in `src/core/`.
2. THE Manor_Scene SHALL reside in `src/scene/`, THE Landing_Page, Inspect_Panel, Report_Panel and HUD SHALL reside in `src/ui/`, and THE Audio_Controller SHALL reside in `src/audio/`, with one component per file named in PascalCase.
3. THE data flow SHALL run in one direction: `src/data/` returns a RepoSnapshot, `src/core/hauntings.ts` returns a HauntingModel, `src/core/plan.ts` returns a ManorPlan, and `src/scene/` and `src/ui/` receive the ManorPlan.
4. THE `src/scene/` and `src/ui/` code SHALL make no request to `api.github.com` or `raw.githubusercontent.com`.
5. THE Layout_Engine module SHALL export the constants Floor_Height, Room_Height, Rooms_Per_Floor, Door_Width, Door_Clearance, Wall_Margin, Ghost_Range, Desk_Threshold, Chest_Threshold and Eye_Height from `src/core/layout.ts`, so that the scene and the tests use the same values.
6. THE Plan_Builder SHALL produce a ManorPlan that the Manor_Scene and the UI render with no further computation of hauntings, layout or Report_Entry values.
