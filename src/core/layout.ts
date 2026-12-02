// Pure geometry for the manor. No React, three, DOM or fetch, no random source,
// no clock. Units are World_Units.

import type { Box, Door, ObjectSlot, Staircase } from "./types";

// ---------------------------------------------------------------------------
// Constants (Requirement 20.5)
// ---------------------------------------------------------------------------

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

export const Min_Room_Side = 4;
export const Max_Room_Side = 12;

/** Largest File_Object footprint (Requirement 6.4). */
export const Slot_Width = 1.6;
export const Slot_Depth = 1.0;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RoomSizingInput {
  id: string; // Room subjectId, or "" for the Grand Hall
  objectSlotCount: number; // number of File_Objects this Room will hold
}

export interface LayoutInput {
  rooms: RoomSizingInput[]; // in HauntingModel Room order; Grand Hall excluded
  hasGrandHall: boolean;
  specWing:
    | { kind: "boarded" }
    | { kind: "lit"; alcoveCount: number; portraitCount: number; clockCount: number };
}

export interface LayoutResult {
  houseBounds: Box;
  roomBoxes: Array<Box & { id: string; floor: number; objectSlots: ObjectSlot[] }>;
  hallBox: Box & { id: string };
  /** Object_Slots inside the Hall_Box (empty without a Grand Hall). */
  hallSlots: ObjectSlot[];
  wingBox: Box & { id: string };
  corridorBoxes: Array<Box & { id: string; connects: string[]; isLanding: boolean; floor: number }>;
  staircase: Staircase;
  alcoveBoxes: Array<Box & { id: string }>;
  doors: Door[];
}

// ---------------------------------------------------------------------------
// Floors
// ---------------------------------------------------------------------------

function toCount(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * Floor index of each Room_Box, in Room order: Floor 0 first, then 1, then 2,
 * at most Rooms_Per_Floor per Floor (Requirements 2.1, 2.2). The Floor count is
 * max(1, ceil(roomCount / Rooms_Per_Floor)).
 */
export function assignFloors(roomCount: number): number[] {
  const count = toCount(roomCount);
  const floors: number[] = [];
  for (let i = 0; i < count; i++) floors.push(Math.floor(i / Rooms_Per_Floor));
  return floors;
}

/** Number of Floors used for a Room count: max(1, ceil(count / Rooms_Per_Floor)). */
export function floorCountFor(roomCount: number): number {
  return Math.max(1, Math.ceil(toCount(roomCount) / Rooms_Per_Floor));
}

// ---------------------------------------------------------------------------
// Room sizing
// ---------------------------------------------------------------------------

/**
 * Number of Object_Slots that fit in a square Room_Box of the given side.
 * The usable square lies inside the Wall_Margin on every wall. One strip of
 * Door_Clearance depth along a wall is reserved for the Door, whichever wall
 * the Door ends up on. Slots are packed in a Slot_Width by Slot_Depth grid.
 */
export function slotCapacity(side: number): number {
  const usable = side - 2 * Wall_Margin;
  const cols = Math.floor(usable / Slot_Width + 1e-9);
  const rows = Math.floor((usable - Door_Clearance) / Slot_Depth + 1e-9);
  return Math.max(0, cols) * Math.max(0, rows);
}

/**
 * Smallest whole-unit square side from Min_Room_Side to Max_Room_Side whose
 * Object_Slot capacity holds objectSlotCount slots (Requirements 2.3, 2.4).
 */
export function sizeRoomBox(objectSlotCount: number): { width: number; depth: number } {
  const count = toCount(objectSlotCount);
  let side = Min_Room_Side;
  while (side < Max_Room_Side && slotCapacity(side) < count) side++;
  return { width: side, depth: side };
}

// ---------------------------------------------------------------------------
// Hall, Staircase and Landings
// ---------------------------------------------------------------------------

export const Hall_Id = "hall";
export const Staircase_Id = "staircase";
export const Stair_Width = Door_Width;
export const Stair_Length = 3;
/** Smallest Hall_Box side: leaves room for the Staircase plus Wall_Margin. */
export const Min_Hall_Side = Min_Room_Side;

export interface HallPlacement {
  hallBox: Box & { id: string };
  staircase: Staircase;
  /** One Landing per Floor above 0, only when floorCount > 1. */
  corridorBoxes: Array<Box & { id: string; connects: string[]; isLanding: boolean; floor: number }>;
}

/**
 * Place the Hall_Box on Floor 0 (y = 0, height = Room_Height) with its centre at
 * the centre of `bounds`, the horizontal extent of the House_Bounds. The centre
 * of the extent lies inside its middle third on both axes (Requirement 3.2).
 * The Hall_Box exists even with zero Rooms (Requirement 3.1).
 *
 * The Staircase footprint sits in the Hall_Box's min-x, min-z corner, inset by
 * Wall_Margin (3.3). When floorCount > 1, one Landing per Floor above 0 is
 * placed directly above the footprint and linked to the Staircase (3.4); with
 * one Floor there is a Staircase and no Landing (3.5).
 */
export function placeHallAndStaircase(
  floorCount: number,
  bounds: { x: number; z: number; width: number; depth: number },
  hallSize: { width: number; depth: number } = { width: Min_Hall_Side, depth: Min_Hall_Side },
): HallPlacement {
  const floors = Math.min(3, Math.max(1, Math.floor(Number.isFinite(floorCount) ? floorCount : 1)));
  const width = Math.max(Min_Hall_Side, hallSize.width);
  const depth = Math.max(Min_Hall_Side, hallSize.depth);

  const hallBox: Box & { id: string } = {
    id: Hall_Id,
    x: bounds.x + (bounds.width - width) / 2,
    y: 0,
    z: bounds.z + (bounds.depth - depth) / 2,
    width,
    height: Room_Height,
    depth,
  };

  const footprint: Box = {
    x: hallBox.x + Wall_Margin,
    y: 0,
    z: hallBox.z + Wall_Margin,
    width: Math.min(Stair_Width, width - 2 * Wall_Margin),
    height: Room_Height,
    depth: Math.min(Stair_Length, depth - 2 * Wall_Margin),
  };

  const topY = (floors - 1) * Floor_Height;
  const cx = footprint.x + footprint.width / 2;
  const landingIds: string[] = [];
  const corridorBoxes: HallPlacement["corridorBoxes"] = [];
  for (let f = 1; f < floors; f++) {
    const id = `landing-${f}`;
    landingIds.push(id);
    corridorBoxes.push({
      id,
      x: footprint.x,
      y: f * Floor_Height,
      z: footprint.z,
      width: footprint.width,
      height: Room_Height,
      depth: footprint.depth,
      connects: [Staircase_Id],
      isLanding: true,
      floor: f,
    });
  }

  const staircase: Staircase = {
    id: Staircase_Id,
    footprint,
    start: { x: cx, y: 0, z: footprint.z },
    end: { x: cx, y: topY, z: footprint.z + footprint.depth },
    landingIds,
  };

  return { hallBox, staircase, corridorBoxes };
}

// ---------------------------------------------------------------------------
// Row packing
// ---------------------------------------------------------------------------

/**
 * Lay Room_Boxes of one Floor left to right along the x axis from `origin.x`.
 * Every Box ends on one maximum z line (`frontZ`), the Front_Face line of the
 * house, so no Box on the Floor can stand in front of another's Front_Face
 * (Requirement 2.5). `y` is the base height of the Floor.
 */
export function packFloorRow(
  sizes: ReadonlyArray<{ id: string; width: number; depth: number }>,
  floorIndex: number,
  origin: { x: number; frontZ: number } = { x: 0, frontZ: 0 },
): Array<Box & { id: string; floor: number }> {
  const boxes: Array<Box & { id: string; floor: number }> = [];
  let x = origin.x;
  for (const s of sizes) {
    boxes.push({
      id: s.id,
      floor: floorIndex,
      x,
      y: floorIndex * Floor_Height,
      z: origin.frontZ - s.depth,
      width: s.width,
      height: Room_Height,
      depth: s.depth,
    });
    x += s.width;
  }
  return boxes;
}

// ---------------------------------------------------------------------------
// Doors and Corridor_Boxes
// ---------------------------------------------------------------------------

/** Depth of the Floor 0 corridor strip behind the row of Room_Boxes and the Hall_Box. */
export const Corridor_Depth = 2;

export type CorridorBox = Box & { id: string; connects: string[]; isLanding: boolean; floor: number };

export interface DoorRouting {
  /** Exactly one Door per Room_Box, in Room_Box order. */
  doors: Door[];
  /** New Corridor_Boxes only. Landings passed in are not repeated here. */
  corridorBoxes: CorridorBox[];
}

/**
 * Give every Room_Box exactly one Door (Requirements 4.1, 4.2, 4.3, 4.5).
 *
 * `strips` holds one main corridor strip per used Floor, along the back
 * (min z) of the house; each strip's max z is its front edge. A Room whose
 * back wall stops short of its strip gets a spur Corridor_Box filling the gap,
 * so every Door sits centred on the room's back (min z) wall, on the boundary
 * of the Box it opens into, at the room's Floor.
 *
 * Each strip's `connects` lists its rooms or spurs, then the extra ids given
 * with the strip (the Hall_Box on Floor 0, the Landing and stairwell above).
 */
export function routeDoors(
  roomBoxes: ReadonlyArray<Box & { id: string; floor: number }>,
  strips: ReadonlyArray<{ floor: number; box: Box; links: string[] }>,
): DoorRouting {
  const corridorBoxes: CorridorBox[] = [];
  const doorByRoom = new Map<string, Door>();

  for (const strip of strips) {
    const stripId = `corridor-${strip.floor}`;
    const stripFront = strip.box.z + strip.box.depth;
    const stripConnects: string[] = [];
    for (const room of roomBoxes) {
      if (room.floor !== strip.floor) continue;
      const gap = room.z - stripFront;
      let opensInto = stripId;
      if (gap > 1e-9) {
        opensInto = `corridor-${strip.floor}-${room.id}`;
        corridorBoxes.push({
          id: opensInto,
          x: room.x,
          y: room.y,
          z: stripFront,
          width: room.width,
          height: Room_Height,
          depth: gap,
          connects: [room.id, stripId],
          isLanding: false,
          floor: strip.floor,
        });
      }
      stripConnects.push(opensInto);
      doorByRoom.set(room.id, {
        id: `door-${room.id}`,
        roomId: room.id,
        opensInto,
        position: { x: room.x + room.width / 2, y: room.y, z: room.z },
        width: Door_Width,
        boarded: false,
      });
    }
    corridorBoxes.push({
      id: stripId,
      ...strip.box,
      connects: [...stripConnects, ...strip.links],
      isLanding: false,
      floor: strip.floor,
    });
  }

  const doors: Door[] = [];
  for (const room of roomBoxes) {
    const d = doorByRoom.get(room.id);
    if (d) doors.push(d);
  }
  return { doors, corridorBoxes };
}
// ---------------------------------------------------------------------------
// Wing_Box and Alcove_Boxes
// ---------------------------------------------------------------------------

export const Wing_Id = "wing";
/** Side of one square Alcove_Box. Holds the Candle_Cap of 24 Candles on a 0.5 grid. */
export const Alcove_Side = 3;
/** Alcove_Boxes per row in a lit Wing_Box. Rows are added as the count grows. */
export const Alcoves_Per_Row = 4;
/** Fixed side of the boarded Wing_Box (Requirement 5.5). */
export const Boarded_Wing_Side = Min_Room_Side;
/** Depth of the entrance aisle along the Wing_Box's Door wall. */
export const Wing_Aisle_Depth = Door_Clearance + 2 * Wall_Margin;

export type WingSpec =
  | { kind: "boarded" }
  | { kind: "lit"; alcoveCount: number; portraitCount?: number; clockCount?: number };

export interface WingGrowth {
  wingBox: Box & { id: string };
  alcoveBoxes: Array<Box & { id: string }>;
  /** Exactly one Wing Door. */
  doors: Door[];
}

/**
 * Grow the Wing_Box on Floor 0 (Requirements 4.4, 5.1, 5.2, 5.3, 5.5).
 *
 * The Wing_Box sits against the +x face of `target`, a Floor 0 Corridor_Box or
 * the Hall_Box, with its minimum z (its back) equal to the target's. The caller passes the
 * target whose +x face lies at or beyond the Floor 0 main block, so the wing is
 * beside the main block and shares no interior volume with it. The single Wing
 * Door sits on the Wing_Box's min-x wall, in the entrance aisle, and so on the
 * boundary of the target as well.
 *
 * boarded: a fixed Boarded_Wing_Side square, Door `boarded: true`, no Alcoves.
 * lit: Alcove_Boxes in rows of Alcoves_Per_Row, filled from the open front
 * (max z) backwards so the Candles face the Exterior_View, inset by
 * Wall_Margin and clear of the entrance aisle along the back (min z); the Wing_Box grows in width
 * and depth to hold them, for any count from 0 upward, and is at least
 * `minDepth` deep so its open front lines up with the house front.
 * Alcove_Boxes touch only at faces.
 */
export function growWingBox(
  specWing: WingSpec,
  target: Box & { id: string },
  minDepth = 0,
): WingGrowth {
  const lit = specWing.kind === "lit";
  const count = lit ? toCount(specWing.alcoveCount) : 0;
  const perRow = Math.min(count, Alcoves_Per_Row);
  const rows = count === 0 ? 0 : Math.ceil(count / Alcoves_Per_Row);

  const width = lit
    ? Math.max(Boarded_Wing_Side, 2 * Wall_Margin + perRow * Alcove_Side)
    : Boarded_Wing_Side;
  const depth = lit
    ? Math.max(Boarded_Wing_Side, Wing_Aisle_Depth + rows * Alcove_Side + Wall_Margin, Number.isFinite(minDepth) ? minDepth : 0)
    : Boarded_Wing_Side;

  const wingBox: Box & { id: string } = {
    id: Wing_Id,
    x: target.x + target.width,
    y: 0,
    z: target.z,
    width,
    height: Room_Height,
    depth,
  };

  const alcoveBoxes: Array<Box & { id: string }> = [];
  for (let i = 0; i < count; i++) {
    alcoveBoxes.push({
      id: `alcove-${i}`,
      x: wingBox.x + Wall_Margin + (i % Alcoves_Per_Row) * Alcove_Side,
      y: 0,
      z: wingBox.z + depth - Wall_Margin - (Math.floor(i / Alcoves_Per_Row) + 1) * Alcove_Side,
      width: Alcove_Side,
      height: Room_Height,
      depth: Alcove_Side,
    });
  }

  // Centre the Door in the aisle, kept inside the target's z extent too.
  const span = Math.min(Wing_Aisle_Depth, target.depth, depth);
  const door: Door = {
    id: `door-${Wing_Id}`,
    roomId: Wing_Id,
    opensInto: target.id,
    position: { x: wingBox.x, y: 0, z: wingBox.z + span / 2 },
    width: Door_Width,
    boarded: !lit,
  };

  return { wingBox, alcoveBoxes, doors: [door] };
}

// ---------------------------------------------------------------------------
// Object_Slots
// ---------------------------------------------------------------------------

/** Height of the first Object_Slot; later slots grow by Slot_Height_Step. */
export const Slot_Base_Height = 1;
export const Slot_Height_Step = 0.05;

export interface PackSlotsOptions {
  /**
   * Room Door, centred on the back (min-z) wall, as in routeDoors. Its
   * Door_Clearance square is kept empty. Pass `null` for a Box with no Door of
   * its own (the Hall_Box). Defaults to the back-wall centre.
   */
  door?: { x: number; z: number } | null;
  /** Footprints (x, z, width, depth) that slots must not overlap, e.g. the Staircase. */
  avoid?: ReadonlyArray<{ x: number; z: number; width: number; depth: number }>;
}

/**
 * Pack up to `count` Object_Slots of Slot_Width by Slot_Depth in a grid inside
 * `box` (Requirements 4.9, 6.4, 6.5).
 *
 * Slots keep Wall_Margin from every wall. With a Door, a Door_Clearance strip
 * along the back (min z) wall is left empty, which contains the clearance
 * square in front of the Door; the grid is exactly the one slotCapacity
 * counts, so a Box sized by sizeRoomBox for N slots holds N. Cells are filled
 * row by row from the back, then min-x to max-x. Cells overlapping an `avoid` footprint
 * are skipped. `height` is non-decreasing with the slot index.
 * Returns fewer than `count` slots when the Box cannot hold them.
 */
export function packObjectSlots(
  box: Box,
  count: number,
  options: PackSlotsOptions = {},
): ObjectSlot[] {
  const want = toCount(count);
  const hasDoor = options.door !== null;
  const avoid = options.avoid ?? [];

  const usableW = box.width - 2 * Wall_Margin;
  const usableD = box.depth - 2 * Wall_Margin - (hasDoor ? Door_Clearance : 0);
  const cols = Math.max(0, Math.floor(usableW / Slot_Width + 1e-9));
  const rows = Math.max(0, Math.floor(usableD / Slot_Depth + 1e-9));
  const x0 = box.x + Wall_Margin + (usableW - cols * Slot_Width) / 2;
  const z0 = box.z + Wall_Margin + (hasDoor ? Door_Clearance : 0);

  const slots: ObjectSlot[] = [];
  for (let r = 0; r < rows && slots.length < want; r++) {
    for (let c = 0; c < cols && slots.length < want; c++) {
      const x = x0 + c * Slot_Width;
      const z = z0 + r * Slot_Depth;
      const blocked = avoid.some(
        (a) => x < a.x + a.width && a.x < x + Slot_Width && z < a.z + a.depth && a.z < z + Slot_Depth,
      );
      if (blocked) continue;
      slots.push({
        x,
        z,
        width: Slot_Width,
        depth: Slot_Depth,
        rotationY: 0,
        height: Slot_Base_Height + slots.length * Slot_Height_Step,
      });
    }
  }
  return slots;
}

/**
 * Pack the Hall_Box's Object_Slots. The Hall_Box has no Door of its own, and
 * its Staircase footprint (min-x, min-z corner) is kept clear.
 */
export function packHallSlots(
  hallBox: Box,
  staircase: Pick<Staircase, "footprint">,
  count: number,
): ObjectSlot[] {
  return packObjectSlots(hallBox, count, { door: null, avoid: [staircase.footprint] });
}

// ---------------------------------------------------------------------------
// layoutManor
// ---------------------------------------------------------------------------

const Search_Step = 0.5;
/** Smallest depth of the house, front to back, so the Hall_Box centre sits in the middle third. */
export const Min_House_Depth = 6;

/** Smallest axis-aligned Box containing every Box in `boxes` (empty -> unit zero Box). */
export function boundingBox(boxes: ReadonlyArray<Box>): Box {
  if (boxes.length === 0) return { x: 0, y: 0, z: 0, width: 0, height: 0, depth: 0 };
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    minZ = Math.min(minZ, b.z);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
    maxZ = Math.max(maxZ, b.z + b.depth);
  }
  return { x: minX, y: minY, z: minZ, width: maxX - minX, height: maxY - minY, depth: maxZ - minZ };
}

/** Smallest Hall width (on the Search_Step grid) that holds `count` Hall Object_Slots at depth `depth`. */
function hallMinWidth(depth: number, count: number): number {
  for (let w = Min_Hall_Side; w < 80; w += Search_Step) {
    const { hallBox, staircase } = placeHallAndStaircase(1, { x: 0, z: 0, width: w, depth }, { width: w, depth });
    if (packHallSlots(hallBox, staircase, count).length >= count) return w;
  }
  return 80;
}

/**
 * Pure, deterministic layout of the whole manor as a cutaway dollhouse
 * (Requirements 1.4, 1.6, 1.8, 2.x to 5.x, 20.5). Never throws, uses no random source.
 *
 * The open front of the house is its max z side (the Front_Face). Every
 * Room_Box, the Hall_Box and a lit Wing_Box end on one front line. Up to
 * Rooms_Per_Floor rooms per Floor, up to three Floors, stacked as columns:
 *
 *        [r6][r4] [stair] [r5][r7]
 *        [r2][r0] [ Hall] [r1][r3] [Wing]
 *
 * Room k of a Floor goes left of the central column when k is even and right
 * when k is odd, so the house stays balanced. The central column holds the
 * Hall_Box on Floor 0 and, above it, the Landing over the Staircase plus a
 * stairwell Corridor_Box beside it. A corridor strip runs along the back of
 * every Floor and joins each Door (on the room's back wall) to the Hall_Box
 * or the Landing. The Wing_Box sits on Floor 0 against the +x side of the
 * main block, its Door opening into the Floor 0 strip.
 */
export function layoutManor(input: LayoutInput): LayoutResult {
  const hallEntry = input.hasGrandHall ? input.rooms.find((r) => r.id === "") : undefined;
  const hallSlotCount = hallEntry ? toCount(hallEntry.objectSlotCount) : 0;
  const rooms = input.rooms.filter((r) => r.id !== "");

  // Floors and sizes.
  const floorOf = assignFloors(rooms.length);
  const floorCount = Math.min(3, floorCountFor(rooms.length));
  const sides: Array<{ left: Array<{ id: string; width: number; depth: number }>; right: Array<{ id: string; width: number; depth: number }> }> = [];
  for (let f = 0; f < floorCount; f++) sides.push({ left: [], right: [] });
  const indexOnFloor = new Map<number, number>();
  let maxRoomDepth = 0;
  rooms.forEach((r, i) => {
    const f = Math.min(floorCount - 1, floorOf[i]);
    const k = indexOnFloor.get(f) ?? 0;
    indexOnFloor.set(f, k + 1);
    const size = { id: r.id, ...sizeRoomBox(r.objectSlotCount) };
    maxRoomDepth = Math.max(maxRoomDepth, size.depth);
    // Even k fills outward to the left, odd k outward to the right.
    if (k % 2 === 0) sides[f].left.unshift(size);
    else sides[f].right.push(size);
  });
  const sum = (a: ReadonlyArray<{ width: number }>) => a.reduce((n, s) => n + s.width, 0);
  const leftW = Math.max(0, ...sides.map((s) => sum(s.left)));
  const rightW = Math.max(0, ...sides.map((s) => sum(s.right)));

  // Front line: deep enough for every room behind its strip, for the wing and for a centred Hall.
  const upperStripDepth = Corridor_Depth + Wall_Margin; // reaches the Landing's back edge
  const probe = growWingBox(input.specWing, { id: Hall_Id, x: 0, y: 0, z: 0, width: 1, height: Room_Height, depth: Corridor_Depth });
  let front = Math.max(
    Min_House_Depth,
    Corridor_Depth + Min_Hall_Side,
    probe.wingBox.depth,
    maxRoomDepth > 0 ? maxRoomDepth + (floorCount > 1 ? upperStripDepth : Corridor_Depth) : 0,
  );
  front = Math.ceil(front / Search_Step) * Search_Step;
  const hd = front - Corridor_Depth;

  // Hall width: holds the Hall slots, and puts the Hall centre in the middle third in x.
  const ww = probe.wingBox.width;
  let hw = hallMinWidth(hd, hallSlotCount);
  for (let i = 0; i < 400; i++) {
    const total = leftW + hw + rightW + ww;
    const c = leftW + hw / 2;
    if (c >= total / 3 - 1e-9 && c <= (2 * total) / 3 + 1e-9) break;
    hw += Search_Step;
  }

  const placement = placeHallAndStaircase(
    floorCount,
    { x: leftW, z: Corridor_Depth, width: hw, depth: hd },
    { width: hw, depth: hd },
  );
  const { hallBox, staircase } = placement;
  const landings = placement.corridorBoxes;
  const mainRight = leftW + hw + rightW;

  // Room_Boxes, column by column.
  const baseRoomBoxes: Array<Box & { id: string; floor: number }> = [];
  sides.forEach((s, f) => {
    baseRoomBoxes.push(...packFloorRow(s.left, f, { x: leftW - sum(s.left), frontZ: front }));
    baseRoomBoxes.push(...packFloorRow(s.right, f, { x: leftW + hw, frontZ: front }));
  });
  // Keep the HauntingModel Room order.
  const order = new Map(rooms.map((r, i) => [r.id, i]));
  baseRoomBoxes.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));

  // Stairwells beside each Landing, so a visitor can step off the Staircase on every upper Floor.
  const fp = staircase.footprint;
  const stairwells: CorridorBox[] = landings.map((l) => ({
    id: `stairwell-${l.floor}`,
    x: fp.x + fp.width,
    y: l.y,
    z: Corridor_Depth + Wall_Margin,
    width: hallBox.x + hallBox.width - (fp.x + fp.width),
    height: Room_Height,
    depth: front - (Corridor_Depth + Wall_Margin),
    connects: [l.id, `corridor-${l.floor}`],
    isLanding: false,
    floor: l.floor,
  }));

  // One strip per Floor along the back of the main block.
  const strips = sides.map((_, f) => ({
    floor: f,
    box: {
      x: 0,
      y: f * Floor_Height,
      z: 0,
      width: mainRight,
      height: Room_Height,
      depth: f === 0 ? Corridor_Depth : upperStripDepth,
    },
    links: f === 0 ? [hallBox.id] : [`landing-${f}`, `stairwell-${f}`],
  }));
  const routing = routeDoors(baseRoomBoxes, strips);
  const linkedLandings = landings.map((l) => ({
    ...l,
    connects: [...l.connects, `corridor-${l.floor}`, `stairwell-${l.floor}`],
  }));

  // Wing: against the +x face of the Floor 0 strip, its Door in the strip.
  const strip0 = routing.corridorBoxes.find((c) => c.id === "corridor-0") as CorridorBox;
  const growth = growWingBox(input.specWing, strip0, front);

  const corridorBoxes = [...routing.corridorBoxes, ...linkedLandings, ...stairwells];

  // Rooms with Object_Slots.
  const roomBoxes = baseRoomBoxes.map((b) => {
    const src = rooms.find((r) => r.id === b.id);
    return { ...b, objectSlots: packObjectSlots(b, src ? src.objectSlotCount : 0) };
  });

  const houseBounds = boundingBox([...roomBoxes, hallBox, growth.wingBox, ...corridorBoxes]);

  return {
    houseBounds,
    roomBoxes,
    hallBox,
    hallSlots: packHallSlots(hallBox, staircase, hallSlotCount),
    wingBox: growth.wingBox,
    corridorBoxes,
    staircase,
    alcoveBoxes: growth.alcoveBoxes,
    doors: [...routing.doors, ...growth.doors],
  };
}