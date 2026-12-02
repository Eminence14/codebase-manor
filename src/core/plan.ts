/**
 * Manor plan builder. Pure: no React, three, DOM, fetch, random or clock.
 */

import type {
  Alcove,
  Box,
  FileEntry,
  FileObject,
  FileObjectKind,
  Ghost,
  HauntingModel,
  ManorPlan,
  ObjectSlot,
  Placement,
  RepoRef,
  RepoSnapshot,
  ReportEntry,
  Room,
  SpecWing,
  Viewpoint,
} from "./types";
import { ROOM_OBJECT_CAP, encodePath, safeEncode, topLevelFolder } from "./hauntings";
import {
  Chest_Threshold,
  Desk_Threshold,
  Eye_Height,
  Wall_Margin,
  Wing_Aisle_Depth,
  layoutManor,
} from "./layout";
import type { LayoutInput } from "./layout";

/**
 * Blob entries of a Room: those whose top-level folder equals `room.folder`
 * (the Root_Bucket, files without a `/`, for the Grand Hall). Same membership
 * rule as haunting-rules. Snapshot order is kept.
 */
export function collectRoomFiles(snapshot: RepoSnapshot, room: Room): FileEntry[] {
  return snapshot.entries.filter(
    (e) => e.type === "blob" && topLevelFolder(e.path) === room.folder,
  );
}

function sizeOf(file: FileEntry): number {
  return typeof file.size === "number" && Number.isFinite(file.size) ? file.size : 0;
}

/**
 * Orders files with a Ghost first, then size descending, then path ascending
 * (code-unit order), and keeps the first Room_Object_Cap. Does not mutate input.
 */
export function rankAndCapFiles(
  files: readonly FileEntry[],
  ghosts: readonly Ghost[],
): FileEntry[] {
  const ghostPaths = new Set(ghosts.map((g) => g.path));
  return [...files]
    .sort((a, b) => {
      const ga = ghostPaths.has(a.path) ? 0 : 1;
      const gb = ghostPaths.has(b.path) ? 0 : 1;
      if (ga !== gb) return ga - gb;
      const ds = sizeOf(b) - sizeOf(a);
      if (ds !== 0) return ds;
      return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
    })
    .slice(0, ROOM_OBJECT_CAP);
}

/** size < Desk_Threshold: bookshelf; < Chest_Threshold: desk; else chest. */
export function classifyFileKind(size: number): FileObjectKind {
  if (size < Desk_Threshold) return "bookshelf";
  if (size < Chest_Threshold) return "desk";
  return "chest";
}

/** GitHub blob URL with each path and branch segment percent-encoded. */
export function githubBlobUrl(
  repoRef: RepoRef,
  defaultBranch: string,
  path: string,
): string {
  return `https://github.com/${safeEncode(repoRef.owner)}/${safeEncode(repoRef.repo)}/blob/${encodePath(defaultBranch)}/${encodePath(path)}`;
}

// ---------------------------------------------------------------------------
// Placement helpers (Requirements 6.7, 7.1 to 7.5, 8.3, 8.5)
// ---------------------------------------------------------------------------

type Point3 = { x: number; y: number; z: number };
type Footprint = { x: number; z: number; width: number; depth: number };

/** Candles per Alcove (haunting-rules Candle_Cap). */
export const CANDLE_CAP = 24;
/** Ghost height above the Floor base, from 1.0 to 2.2 (Requirement 7.1). */
const GHOST_MIN_Y = 1.0;
const GHOST_STEP_Y = 0.4;
const GHOST_LEVELS = 4;
const CANDLE_Y = 0.8;
const CANDLE_SPACING = 0.5;
const CANDLE_COLS = 5;
const PORTRAIT_Y = 1.6;
const CLOCK_Y = 2.3;
const WALL_INSET = 0.1;
const SEARCH_STEP = 0.5;
const OBSTACLE_PAD = 0.1;

/**
 * Id of the first Report_Entry listing `subjectId`; null for a null Subject_Id
 * or when no entry lists it (Requirements 6.7, 8.5).
 */
export function resolveReportEntryId(
  subjectId: string | null,
  report: readonly ReportEntry[],
): string | null {
  if (subjectId === null) return null;
  const hit = report.find((r) => r.subjectIds.includes(subjectId));
  return hit ? hit.id : null;
}

function clamp(v: number, lo: number, hi: number): number {
  return hi < lo ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi);
}

export interface ViewpointOptions {
  /** Region the camera must stay in (inset by Wall_Margin). Defaults to `box`. */
  bounds?: Box;
  /** File_Object footprints the camera must stand outside. */
  obstacles?: ReadonlyArray<Footprint>;
}

/**
 * Viewpoint at Eye_Height above the Floor base, outside every obstacle
 * footprint, looking at the Placement centre (Requirement 8.3).
 *
 * With a `box`, the camera stands on the free grid point nearest the front
 * (max z, the open cutaway side) middle of the box and looks at the box centre. With only a
 * `position`, it stands 1 to 2 units away on the free ring point that stays
 * inside `options.bounds` and looks at the position.
 */
export function buildViewpoint(
  box: Box | undefined,
  position: Point3 | undefined,
  floorBaseY: number,
  options: ViewpointOptions = {},
): Viewpoint {
  const eyeY = floorBaseY + Eye_Height;
  const obstacles = options.obstacles ?? [];
  const free = (x: number, z: number): boolean =>
    !obstacles.some(
      (o) =>
        x > o.x - OBSTACLE_PAD &&
        x < o.x + o.width + OBSTACLE_PAD &&
        z > o.z - OBSTACLE_PAD &&
        z < o.z + o.depth + OBSTACLE_PAD,
    );
  const region = options.bounds ?? box;
  const lo = (b: Box) => ({ x0: b.x + Wall_Margin, x1: b.x + b.width - Wall_Margin, z0: b.z + Wall_Margin, z1: b.z + b.depth - Wall_Margin });

  if (box) {
    const lookAt = { x: box.x + box.width / 2, y: box.y + box.height / 2, z: box.z + box.depth / 2 };
    const r = lo(region as Box);
    const want = { x: lookAt.x, z: (region as Box).z + (region as Box).depth - Wall_Margin - 0.5 };
    let best: { x: number; z: number } | null = null;
    let bestD = Infinity;
    for (let x = r.x0; x <= r.x1 + 1e-9; x += SEARCH_STEP) {
      for (let z = r.z0; z <= r.z1 + 1e-9; z += SEARCH_STEP) {
        if (!free(x, z)) continue;
        const d = (x - want.x) ** 2 + (z - want.z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = { x, z };
        }
      }
    }
    const p = best ?? { x: clamp(want.x, r.x0, r.x1), z: clamp(want.z, r.z0, r.z1) };
    return { position: { x: p.x, y: eyeY, z: p.z }, lookAt };
  }

  const target: Point3 = position ?? { x: 0, y: eyeY, z: 0 };
  const r = region ? lo(region) : { x0: -Infinity, x1: Infinity, z0: -Infinity, z1: Infinity };
  const dirs: Array<[number, number]> = [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
  let fallback: { x: number; z: number } | null = null;
  for (const radius of [2, 1.5, 1]) {
    for (const [dx, dz] of dirs) {
      const len = Math.hypot(dx, dz);
      const x = clamp(target.x + (dx / len) * radius, r.x0, r.x1);
      const z = clamp(target.z + (dz / len) * radius, r.z0, r.z1);
      if (Math.hypot(x - target.x, z - target.z) < 0.3) continue;
      fallback ??= { x, z };
      if (free(x, z)) return { position: { x, y: eyeY, z }, lookAt: target };
    }
  }
  const p = fallback ?? { x: clamp(target.x, r.x0, r.x1), z: clamp(target.z - 1, r.z0, r.z1) };
  return { position: { x: p.x, y: eyeY, z: p.z }, lookAt: target };
}

/** A Room's geometry as the placement helpers need it. */
export interface RoomPlacementInfo {
  box: Box;
  files: ReadonlyArray<{ path: string; slot: ObjectSlot }>;
}

/**
 * One Placement per Ghost, inside its Room, 1.0 to 2.2 above the Floor base
 * (Requirements 7.1, 7.2). A Ghost sits over the centre of the Object_Slot of
 * the File_Object with its `path`, so it is within Ghost_Range of it. With no
 * such File_Object (or no Room), it takes the Room centre. Ghosts of a Room
 * cycle through four heights. A Ghost whose Room is unknown is skipped.
 */
export function placeGhosts(
  ghosts: readonly Ghost[],
  rooms: ReadonlyMap<string, RoomPlacementInfo>,
  report: readonly ReportEntry[] = [],
): Placement[] {
  const seen = new Map<string, number>();
  const out: Placement[] = [];
  for (const g of ghosts) {
    const room = rooms.get(g.roomFolder);
    if (!room) continue;
    const { box } = room;
    const n = seen.get(g.roomFolder) ?? 0;
    seen.set(g.roomFolder, n + 1);
    const anchor = room.files.find((f) => f.path === g.path);
    const x0 = box.x + Wall_Margin;
    const x1 = box.x + box.width - Wall_Margin;
    const z0 = box.z + Wall_Margin;
    const z1 = box.z + box.depth - Wall_Margin;
    const cx = anchor ? anchor.slot.x + anchor.slot.width / 2 : box.x + box.width / 2;
    const cz = anchor ? anchor.slot.z + anchor.slot.depth / 2 : box.z + box.depth / 2;
    const position = {
      x: clamp(cx, x0, x1),
      y: box.y + GHOST_MIN_Y + (n % GHOST_LEVELS) * GHOST_STEP_Y,
      z: clamp(cz, z0, z1),
    };
    out.push({
      id: `ghost:${g.subjectId}`,
      kind: "ghost",
      subjectId: g.subjectId,
      reportEntryId: resolveReportEntryId(g.subjectId, report),
      position,
      viewpoint: buildViewpoint(undefined, position, box.y, {
        bounds: box,
        obstacles: room.files.map((f) => f.slot),
      }),
    });
  }
  return out;
}

/**
 * One Placement per Candle, at distinct points on a grid inside its Alcove_Box
 * (Requirement 7.3). Alcove i uses Alcove_Box i. At most Candle_Cap (24) Candles
 * per Alcove fit the 3 by 3 box on the 0.5 grid (5 per row, 0.5 from each edge).
 */
export function placeCandles(
  alcoves: readonly Alcove[],
  alcoveBoxes: ReadonlyArray<Box>,
  report: readonly ReportEntry[] = [],
): Placement[] {
  const out: Placement[] = [];
  alcoves.forEach((alcove, i) => {
    const box = alcoveBoxes[i];
    if (!box) return;
    const candles = alcove.candles.slice(0, CANDLE_CAP);
    const rows = Math.ceil(candles.length / CANDLE_COLS);
    const stepZ = rows > 1 ? Math.min(CANDLE_SPACING, (box.depth - 1) / (rows - 1)) : 0;
    const stepX = Math.min(CANDLE_SPACING, (box.width - 1) / (CANDLE_COLS - 1));
    candles.forEach((c, k) => {
      const position = {
        x: box.x + 0.5 + (k % CANDLE_COLS) * stepX,
        y: box.y + CANDLE_Y,
        z: box.z + 0.5 + Math.floor(k / CANDLE_COLS) * stepZ,
      };
      out.push({
        id: `candle:${c.subjectId}`,
        kind: "candle",
        subjectId: c.subjectId,
        reportEntryId: resolveReportEntryId(c.subjectId, report),
        position,
        viewpoint: buildViewpoint(undefined, position, box.y, { bounds: box }),
      });
    });
  });
  return out;
}

/**
 * Portraits (at 1.6 above the Floor base) and Clocks (at 2.3) on the inside of
 * the Wing_Box's back (min z) and +x walls, 0.1 from the wall so they face in
 * toward the open front (max z). The min-x Door wall stays clear, and on the
 * +x wall the items stay out of the entrance aisle along the back
 * (Requirements 7.4, 7.5). Items are spread evenly along the two walls.
 * A boarded Spec_Wing has none.
 */
export function placePortraitsAndClocks(
  specWing: SpecWing,
  wingBox: Box,
  report: readonly ReportEntry[] = [],
): Placement[] {
  if (specWing.kind !== "lit") return [];
  const right = wingBox.x + wingBox.width;
  const back = wingBox.z;
  const backLen = Math.max(0, wingBox.width - 2 * Wall_Margin);
  const sideLen = Math.max(0, wingBox.depth - Wing_Aisle_Depth - Wall_Margin);
  const total = backLen + sideLen;

  const pointAt = (s: number): { x: number; z: number } => {
    if (s <= backLen) return { x: right - Wall_Margin - s, z: back + WALL_INSET };
    return { x: right - WALL_INSET, z: back + Wing_Aisle_Depth + (s - backLen) };
  };

  const out: Placement[] = [];
  const add = (
    kind: "portrait" | "clock",
    subjectId: string,
    index: number,
    count: number,
    phase: number,
    y: number,
  ) => {
    const p = pointAt(((index + phase) / count) * total);
    const position = { x: p.x, y: wingBox.y + y, z: p.z };
    out.push({
      id: `${kind}:${subjectId}`,
      kind,
      subjectId,
      reportEntryId: resolveReportEntryId(subjectId, report),
      position,
      viewpoint: buildViewpoint(undefined, position, wingBox.y, { bounds: wingBox }),
    });
  };
  specWing.portraits.forEach((p, i) => add("portrait", p.subjectId, i, specWing.portraits.length, 0.5, PORTRAIT_Y));
  specWing.clocks.forEach((c, i) => add("clock", c.subjectId, i, specWing.clocks.length, 0.75, CLOCK_Y));
  return out;
}

// ---------------------------------------------------------------------------
// buildManorPlan (Requirements 1.1, 1.4, 1.5, 1.7, 1.8, 3.6, 3.7, 5.6, 5.7,
// 8.1, 8.2, 8.4, 20.6)
// ---------------------------------------------------------------------------

/** Subject_Id of the Boarded_Wing (haunting-rules). */
const BOARDED_WING_SUBJECT_ID = "boarded-wing";

function emptyBox(): Box {
  return { x: 0, y: 0, z: 0, width: 0, height: 0, depth: 0 };
}

function makeIdsUnique(placements: Placement[]): Placement[] {
  const used = new Set<string>();
  for (const p of placements) {
    let id = p.id;
    for (let n = 2; used.has(id); n++) id = `${p.id}#${n}`;
    used.add(id);
    p.id = id;
  }
  return placements;
}

/**
 * Builds the ManorPlan. Pure and deterministic. Never mutates its inputs and
 * embeds `model` unchanged. Output order follows the HauntingModel, then file
 * rank, so it does not depend on the order of `snapshot.entries`.
 */
export function buildManorPlan(snapshot: RepoSnapshot, model: HauntingModel): ManorPlan {
  // 1. Slot counts and layout.
  const ranked = new Map<string, FileEntry[]>(); // key: Room subjectId
  for (const room of model.rooms) {
    const ghosts = model.ghosts.filter((g) => g.roomFolder === room.folder);
    ranked.set(room.subjectId, rankAndCapFiles(collectRoomFiles(snapshot, room), ghosts));
  }
  const hasGrandHall = model.rooms.some((r) => r.folder === "");
  const lit = model.specWing.kind === "lit" ? model.specWing : null;
  const layoutInput: LayoutInput = {
    rooms: model.rooms.map((r) => ({
      id: r.folder === "" ? "" : r.subjectId,
      objectSlotCount: ranked.get(r.subjectId)?.length ?? 0,
    })),
    hasGrandHall,
    specWing: lit
      ? {
          kind: "lit",
          alcoveCount: lit.alcoves.length,
          portraitCount: lit.portraits.length,
          clockCount: lit.clocks.length,
        }
      : { kind: "boarded" },
  };
  const layout = layoutManor(layoutInput);

  // 2. File_Objects in rank order, and per-folder placement info.
  const report = model.report;
  const boxById = new Map(layout.roomBoxes.map((b) => [b.id, b]));
  const fileObjects: FileObject[] = [];
  const roomInfo = new Map<string, RoomPlacementInfo>(); // key: Room folder
  const roomPlacements: Placement[] = [];
  let hallPlacement: Placement | null = null;

  for (const room of model.rooms) {
    const isHall = room.folder === "";
    const laidOut = isHall ? undefined : boxById.get(room.subjectId);
    const roomBox: Box | undefined = isHall ? layout.hallBox : laidOut;
    if (!roomBox) continue;
    const slots: ObjectSlot[] = laidOut ? laidOut.objectSlots : layout.hallSlots;
    const box: Box = { x: roomBox.x, y: roomBox.y, z: roomBox.z, width: roomBox.width, height: roomBox.height, depth: roomBox.depth };
    const files = ranked.get(room.subjectId) ?? [];
    const obstacles: Footprint[] = [...slots];
    if (isHall) obstacles.push(layout.staircase.footprint);

    const placed: Array<{ path: string; slot: ObjectSlot }> = [];
    files.forEach((f, i) => {
      const slot = slots[i];
      if (!slot) return;
      const size = sizeOf(f);
      const centre = {
        x: slot.x + slot.width / 2,
        y: box.y + slot.height / 2,
        z: slot.z + slot.depth / 2,
      };
      const ghost = model.ghosts.find((g) => g.roomFolder === room.folder && g.path === f.path);
      fileObjects.push({
        id: `file:${room.subjectId}:${f.path}`,
        kind: "file",
        subjectId: null,
        reportEntryId: resolveReportEntryId(ghost ? ghost.subjectId : room.subjectId, report),
        slot,
        path: f.path,
        size,
        fileKind: classifyFileKind(size),
        linkTarget: githubBlobUrl(snapshot.repoRef, snapshot.defaultBranch, f.path),
        viewpoint: buildViewpoint(undefined, centre, box.y, { bounds: box, obstacles }),
      });
      placed.push({ path: f.path, slot });
    });
    roomInfo.set(room.folder, { box, files: placed });

    const placement: Placement = {
      id: isHall ? "hall" : `room:${room.subjectId}`,
      kind: isHall ? "hall" : "room",
      subjectId: room.subjectId,
      reportEntryId: resolveReportEntryId(room.subjectId, report),
      box,
      viewpoint: buildViewpoint(box, undefined, box.y, { obstacles }),
    };
    if (isHall) hallPlacement = placement;
    else roomPlacements.push(placement);
  }

  // The Hall_Box always gets a Placement; subjectId null without a Grand Hall.
  if (!hallPlacement) {
    const hb: Box = { x: layout.hallBox.x, y: layout.hallBox.y, z: layout.hallBox.z, width: layout.hallBox.width, height: layout.hallBox.height, depth: layout.hallBox.depth };
    hallPlacement = {
      id: "hall",
      kind: "hall",
      subjectId: null,
      reportEntryId: null,
      box: hb,
      viewpoint: buildViewpoint(hb, undefined, hb.y, { obstacles: [layout.staircase.footprint] }),
    };
  }

  // Wing_Box.
  const wb = layout.wingBox;
  const wingBox: Box = { x: wb.x, y: wb.y, z: wb.z, width: wb.width, height: wb.height, depth: wb.depth };
  const boarded = model.specWing.kind === "boarded";
  const wingSubject = boarded ? BOARDED_WING_SUBJECT_ID : null;
  const wingPlacement: Placement = {
    id: boarded ? "boarded-wing" : "wing",
    kind: boarded ? "boarded-wing" : "wing",
    subjectId: wingSubject,
    reportEntryId: resolveReportEntryId(wingSubject, report),
    box: wingBox,
    viewpoint: buildViewpoint(wingBox, undefined, wingBox.y),
  };

  // Alcoves and Candles.
  const alcoves = model.specWing.kind === "lit" ? model.specWing.alcoves : [];
  const alcovePlacements: Placement[] = [];
  alcoves.forEach((a, i) => {
    const ab = layout.alcoveBoxes[i];
    if (!ab) return;
    const box: Box = { x: ab.x, y: ab.y, z: ab.z, width: ab.width, height: ab.height, depth: ab.depth };
    alcovePlacements.push({
      id: `alcove:${a.subjectId}`,
      kind: "alcove",
      subjectId: a.subjectId,
      reportEntryId: resolveReportEntryId(a.subjectId, report),
      box,
      viewpoint: buildViewpoint(box, undefined, box.y),
    });
  });

  const placements: Placement[] = [
    hallPlacement,
    ...roomPlacements,
    wingPlacement,
    ...alcovePlacements,
    ...fileObjects,
    ...placeGhosts(model.ghosts, roomInfo, report),
    ...placeCandles(alcoves, layout.alcoveBoxes, report),
    ...placePortraitsAndClocks(model.specWing, wingBox, report),
  ];

  return {
    repoRef: { owner: snapshot.repoRef.owner, repo: snapshot.repoRef.repo },
    defaultBranch: snapshot.defaultBranch,
    hauntingModel: model,
    houseBounds: layout.houseBounds ?? emptyBox(),
    roomBoxes: layout.roomBoxes.map(({ objectSlots: _slots, ...b }) => b),
    hallBox: layout.hallBox,
    wingBox: layout.wingBox,
    corridorBoxes: layout.corridorBoxes,
    staircase: layout.staircase,
    alcoveBoxes: layout.alcoveBoxes,
    doors: layout.doors,
    placements: makeIdsUnique(placements),
  };
}
