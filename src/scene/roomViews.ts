// Pure selectors that read a ManorPlan into what the scene draws. They read
// facts from the HauntingModel and Placements and compute none of their own.

import type { Box, FileObject, FileObjectKind, HauntingModel, ManorPlan, ObjectSlot, Room } from "../core/types";
import { isWarmRoom, type LightSite } from "./lighting";

export interface RoomView {
  key: string;
  box: Box;
  /** Nameplate text. */
  label: string;
  /** Null for a Hall_Box when the HauntingModel has no Grand_Hall Room. */
  room: Room | null;
  /** True when a Report_Entry of severity `problem` covers this Room. */
  problem: boolean;
  /** Object_Slots of the File_Objects standing in this Room. */
  slots: ObjectSlot[];
}

/** True when a `problem` Report_Entry lists the Subject_Id (Requirement 9.13). */
export function roomHasProblem(model: HauntingModel, subjectId: string): boolean {
  return model.report.some((e) => e.severity === "problem" && e.subjectIds.includes(subjectId));
}

/**
 * File_Object slots inside a Box: the slot centre lies over the Box in x and z,
 * and the File_Object Viewpoint stands on the Box's Floor (upper Floors share
 * x and z with lower ones, so the height tells them apart).
 */
export function slotsInBox(plan: ManorPlan, box: Box): ObjectSlot[] {
  const out: ObjectSlot[] = [];
  for (const p of plan.placements) {
    if (p.kind !== "file" || !p.slot) continue;
    const cx = p.slot.x + p.slot.width / 2;
    const cz = p.slot.z + p.slot.depth / 2;
    const y = p.viewpoint.position.y;
    if (
      cx >= box.x && cx <= box.x + box.width &&
      cz >= box.z && cz <= box.z + box.depth &&
      y >= box.y && y < box.y + box.height
    ) {
      out.push(p.slot);
    }
  }
  return out;
}

export interface FileView {
  id: string;
  kind: FileObjectKind;
  /** Repo path, for the first-person hover label. */
  path: string;
  slot: ObjectSlot;
  /** Floor base the File_Object stands on. */
  baseY: number;
  /** Id of the Room_Box or Hall_Box it stands in, or null. */
  boxId: string | null;
}

/** One FileView per File_Object placement, with the Floor base it stands on. */
export function buildFileViews(plan: ManorPlan): FileView[] {
  const boxes: Box[] = [plan.hallBox, ...plan.roomBoxes];
  const out: FileView[] = [];
  for (const p of plan.placements) {
    if (p.kind !== "file" || !p.slot) continue;
    const f = p as FileObject;
    const cx = f.slot.x + f.slot.width / 2;
    const cz = f.slot.z + f.slot.depth / 2;
    const y = f.viewpoint.position.y;
    const box = boxes.find(
      (b) =>
        cx >= b.x && cx <= b.x + b.width && cz >= b.z && cz <= b.z + b.depth && y >= b.y && y < b.y + b.height,
    );
    out.push({
      id: f.id,
      kind: f.fileKind,
      path: f.path,
      slot: f.slot,
      baseY: box ? box.y : 0,
      boxId: box ? (box as Box & { id?: string }).id ?? null : null,
    });
  }
  return out;
}

/** One RoomView per Room_Box and one for the Hall_Box. */
export function buildRoomViews(plan: ManorPlan): RoomView[] {
  const model = plan.hauntingModel;
  const views: RoomView[] = [];

  const hallRoom = model.rooms.find((r) => r.folder === "") ?? null;
  views.push({
    key: plan.hallBox.id,
    box: plan.hallBox,
    label: hallRoom ? hallRoom.label : "Grand Hall",
    room: hallRoom,
    problem: hallRoom ? roomHasProblem(model, hallRoom.subjectId) : false,
    slots: slotsInBox(plan, plan.hallBox),
  });

  for (const box of plan.roomBoxes) {
    // A Room_Box id is the Room's subjectId (see buildManorPlan).
    const room = model.rooms.find((r) => r.folder !== "" && r.subjectId === box.id) ?? null;
    views.push({
      key: box.id,
      box,
      label: room ? room.label : box.id,
      room,
      problem: room ? roomHasProblem(model, room.subjectId) : false,
      slots: slotsInBox(plan, box),
    });
  }
  return views;
}

/** Largest ceiling light of a Fresh or Quiet room, reached at Light_Level 1. */
export const MAX_ROOM_LIGHT = 12;
/** Intensity of the warm light at a Candle. */
export const CANDLE_LIGHT = 3;

/**
 * Warm light sites: every Candle, and the ceiling of every Fresh or Quiet room,
 * with intensity scaled by the room's Light_Level. Stale and Ancient rooms get
 * no warm light and stay cold and dim.
 */
export function warmLightSites(plan: ManorPlan, views: ReadonlyArray<RoomView>): LightSite[] {
  const sites: LightSite[] = [];
  for (const p of plan.placements) {
    if (p.kind === "candle" && p.position) sites.push({ position: p.position, intensity: CANDLE_LIGHT });
  }
  for (const v of views) {
    if (v.room && isWarmRoom(v.room.tier)) {
      sites.push({
        position: {
          x: v.box.x + v.box.width / 2,
          y: v.box.y + v.box.height - 0.4,
          z: v.box.z + v.box.depth / 2,
        },
        intensity: MAX_ROOM_LIGHT * Math.min(1, Math.max(0, Number.isFinite(v.room.lightLevel) ? v.room.lightLevel : 0)),
      });
    }
  }
  return sites;
}
