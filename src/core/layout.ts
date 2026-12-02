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
 * Lay Room_Boxes of one Floor left to right along the x axis. Every Box shares
 * one minimum z (origin.z), so no Box can hide another's Front_Face
 * (Requirement 2.5). `y` is the base height of the Floor.
 */
export function packFloorRow(
  sizes: ReadonlyArray<{ id: string; width: number; depth: number }>,
  floorIndex: number,
  origin: { x: number; z: number } = { x: 0, z: 0 },
  gap = 0,
): Array<Box & { id: string; floor: number }> {
  const boxes: Array<Box & { id: string; floor: number }> = [];
  let x = origin.x;
  for (const s of sizes) {
    boxes.push({
      id: s.id,
      floor: floorIndex,
      x,
      y: floorIndex * Floor_Height,
      z: origin.z,
      width: s.width,
      height: Room_Height,
      depth: s.depth,
    });
    x += s.width + gap;
  }
  return boxes;
}

// ---------------------------------------------------------------------------
// Doors and Corridor_Boxes
// ---------------------------------------------------------------------------

/** Depth of the main corridor strip behind each Floor's row of Room_Boxes. */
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
 * Each used Floor gets one main corridor strip directly behind its row of
 * Room_Boxes (beyond the largest back wall, away from the Front_Face). A Room
 * whose back wall stops short of the strip gets a spur Corridor_Box filling the
 * gap, so every Door sits on the room's back wall and on the boundary of the
 * Box it opens into, at the room's Floor. The Door is centred on the wall.
 *
 * Circulation links are recorded in `connects` (Requirement 4.5):
 *   spur  -> its room and its Floor's strip
 *   strip -> its rooms or spurs, plus the Hall_Box on Floor 0, or that Floor's
 *            Landing above Floor 0 (the Landing is already linked to the Staircase)
 * The caller must place the Hall_Box so that the Floor 0 strip touches it, and
 * the House_Bounds step must keep every Box free of overlap.
 */
export function routeDoors(
  roomBoxes: ReadonlyArray<Box & { id: string; floor: number }>,
  hallBox: Box & { id: string },
  landings: ReadonlyArray<CorridorBox> = [],
): DoorRouting {
  const doors: Door[] = [];
  const corridorBoxes: CorridorBox[] = [];
  const doorByRoom = new Map<string, Door>();

  const floors = [...new Set(roomBoxes.map((r) => r.floor))].sort((a, b) => a - b);
  for (const floor of floors) {
    const row = roomBoxes.filter((r) => r.floor === floor);
    const minX = Math.min(...row.map((r) => r.x));
    const maxX = Math.max(...row.map((r) => r.x + r.width));
    const stripZ = Math.max(...row.map((r) => r.z + r.depth));
    const stripId = `corridor-${floor}`;
    const landing = landings.find((l) => l.isLanding && l.floor === floor);
    const stripConnects: string[] = [];

    for (const room of row) {
      const back = room.z + room.depth;
      const gap = stripZ - back;
      let opensInto = stripId;
      if (gap > 0) {
        opensInto = `corridor-${floor}-${room.id}`;
        corridorBoxes.push({
          id: opensInto,
          x: room.x,
          y: room.y,
          z: back,
          width: room.width,
          height: Room_Height,
          depth: gap,
          connects: [room.id, stripId],
          isLanding: false,
          floor,
        });
      }
      stripConnects.push(opensInto);
      const door: Door = {
        id: `door-${room.id}`,
        roomId: room.id,
        opensInto,
        position: { x: room.x + room.width / 2, y: room.y, z: back },
        width: Door_Width,
        boarded: false,
      };
      doorByRoom.set(room.id, door);
    }

    stripConnects.push(floor === 0 ? hallBox.id : landing ? landing.id : hallBox.id);
    corridorBoxes.push({
      id: stripId,
      x: minX,
      y: row[0].y,
      z: stripZ,
      width: maxX - minX,
      height: Room_Height,
      depth: Corridor_Depth,
      connects: stripConnects,
      isLanding: false,
      floor,
    });
  }

  for (const room of roomBoxes) doors.push(doorByRoom.get(room.id) as Door);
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
 * the Hall_Box, with its minimum z equal to the target's. The caller passes the
 * target whose +x face lies at or beyond the Floor 0 main block, so the wing is
 * beside the main block and shares no interior volume with it. The single Wing
 * Door sits on the Wing_Box's min-x wall, in the entrance aisle, and so on the
 * boundary of the target as well.
 *
 * boarded: a fixed Boarded_Wing_Side square, Door `boarded: true`, no Alcoves.
 * lit: Alcove_Boxes in rows of Alcoves_Per_Row behind the aisle, inset by
 * Wall_Margin; the Wing_Box grows in width and depth to hold them, for any
 * count from 0 upward. Alcove_Boxes touch only at faces.
 */
export function growWingBox(
  specWing: WingSpec,
  target: Box & { id: string },
): WingGrowth {
  const lit = specWing.kind === "lit";
  const count = lit ? toCount(specWing.alcoveCount) : 0;
  const perRow = Math.min(count, Alcoves_Per_Row);
  const rows = count === 0 ? 0 : Math.ceil(count / Alcoves_Per_Row);

  const width = lit
    ? Math.max(Boarded_Wing_Side, 2 * Wall_Margin + perRow * Alcove_Side)
    : Boarded_Wing_Side;
  const depth = lit
    ? Math.max(Boarded_Wing_Side, Wing_Aisle_Depth + rows * Alcove_Side + Wall_Margin)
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
      z: wingBox.z + Wing_Aisle_Depth + Math.floor(i / Alcoves_Per_Row) * Alcove_Side,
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
   * Room Door, centred on the back (max-z) wall, as in routeDoors. Its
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
 * along the back wall is left empty, which contains the clearance square in
 * front of the Door; the grid is exactly the one slotCapacity counts, so a Box
 * sized by sizeRoomBox for N slots holds N. Cells are filled row by row from
 * the min-z wall, then min-x to max-x. Cells overlapping an `avoid` footprint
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
  const z0 = box.z + Wall_Margin;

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
const Hall_Search_Span = 40;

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

/** Smallest square Hall side (whole units) that holds `count` Hall Object_Slots. */
function hallMinSide(count: number): number {
  for (let s = Min_Hall_Side; s < 60; s++) {
    const b = { x: 0, z: 0, width: s, depth: s };
    const { hallBox, staircase } = placeHallAndStaircase(1, b, { width: s, depth: s });
    if (packHallSlots(hallBox, staircase, count).length >= count) return s;
  }
  return 60;
}

/**
 * Pure, deterministic layout of the whole manor (Requirements 1.4, 1.6, 1.8,
 * 2.x to 5.x, 20.5). Never throws, uses no random source.
 *
 * Floor rows run along +x from x = 0 with every Room_Box at z = 0. Each Floor
 * has a corridor strip behind its row. The Hall_Box lies behind all strips on
 * Floor 0, the Floor 0 strip reaches the Hall_Box, and each upper strip reaches
 * its Landing. The Wing_Box lies against the Hall_Box's +x face, at z >= every
 * Floor 0 main-block Box, so nothing overlaps. The Hall_Box size and x offset
 * are searched so its centre lies in the middle third of the House_Bounds.
 */
export function layoutManor(input: LayoutInput): LayoutResult {
  const hallEntry = input.hasGrandHall ? input.rooms.find((r) => r.id === "") : undefined;
  const hallSlotCount = hallEntry ? toCount(hallEntry.objectSlotCount) : 0;
  const rooms = input.rooms.filter((r) => r.id !== "");

  // Room_Boxes
  const floorOf = assignFloors(rooms.length);
  const floorCount = floorCountFor(rooms.length);
  const sizesByFloor: Array<Array<{ id: string; width: number; depth: number }>> = [];
  for (let f = 0; f < floorCount; f++) sizesByFloor.push([]);
  rooms.forEach((r, i) => {
    sizesByFloor[floorOf[i]].push({ id: r.id, ...sizeRoomBox(r.objectSlotCount) });
  });
  const baseRoomBoxes = sizesByFloor.flatMap((sizes, f) => packFloorRow(sizes, f));

  const widths = sizesByFloor.map((s) => s.reduce((a, b) => a + b.width, 0));
  const wMax = Math.max(0, ...widths);
  let z0 = 0; // front of the Hall_Box: past every strip
  for (const b of baseRoomBoxes) z0 = Math.max(z0, b.z + b.depth + Corridor_Depth);

  // Wing size, independent of where the Hall_Box ends up.
  const probe = growWingBox(input.specWing, { id: Hall_Id, x: 0, y: 0, z: 0, width: 1, height: Room_Height, depth: 1 });
  const ww = probe.wingBox.width;
  const wd = probe.wingBox.depth;

  // Hall_Box size and offset: centre in the middle third of the House_Bounds.
  const minSide = hallMinSide(hallSlotCount);
  const hasRooms = baseRoomBoxes.length > 0;
  let hw = Math.max(minSide, 2 * Math.max(ww, wMax));
  let hx = 0;
  search: for (let w = minSide; w <= minSide + Hall_Search_Span; w += Search_Step) {
    for (let x = 0; x <= wMax + Hall_Search_Span; x += Search_Step) {
      const minX = hasRooms ? 0 : x;
      const bw = Math.max(wMax, x + w + ww) - minX;
      const c = x + w / 2 - minX;
      if (c >= bw / 3 && c <= (2 * bw) / 3) {
        hw = w;
        hx = x;
        break search;
      }
    }
  }
  let hd = Math.max(minSide, wd, 2 * z0);
  for (let d = minSide; d <= minSide + Hall_Search_Span; d += Search_Step) {
    const bd = z0 + Math.max(d, wd);
    const c = z0 + d / 2;
    if (c >= bd / 3 && c <= (2 * bd) / 3) {
      hd = d;
      break;
    }
  }

  const placement = placeHallAndStaircase(
    floorCount,
    { x: hx + hw / 2 - hw / 2, z: z0, width: hw, depth: hd },
    { width: hw, depth: hd },
  );
  const { hallBox, staircase } = placement;
  const landings = placement.corridorBoxes;

  // Doors and strips, then stretch each strip to touch the Hall_Box / its Landing.
  const routing = routeDoors(baseRoomBoxes, hallBox, landings);
  const strips = routing.corridorBoxes.map((c) => {
    const m = /^corridor-(\d+)$/.exec(c.id);
    if (!m) return c;
    const f = Number(m[1]);
    const landing = landings.find((l) => l.floor === f);
    const target: Box | undefined = f === 0 ? hallBox : landing;
    if (!target) return c;
    const x1 = Math.min(c.x, target.x);
    const x2 = Math.max(c.x + c.width, target.x + target.width);
    return { ...c, x: x1, width: x2 - x1, depth: target.z - c.z };
  });
  const linkedLandings = landings.map((l) => ({ ...l, connects: [...l.connects, `corridor-${l.floor}`] }));
  const corridorBoxes = [...strips, ...linkedLandings];

  // Wing
  const growth = growWingBox(input.specWing, hallBox);

  // Rooms with Object_Slots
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
