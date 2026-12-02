// Pure geometry for the dollhouse shell (exterior walls, floor slabs, back
// gable). No React and no three, so it can be unit tested in Node. It reads
// boxes from the ManorPlan and never changes them.

import { Room_Height } from "../core/layout";
import type { Box, ManorPlan } from "../core/types";

/** Thickness of the exterior walls, in World_Units. */
export const SHELL_WALL = 0.3;
/** Height of the dark wood plinth under Floor 0. */
export const PLINTH = 0.2;
/** Thickness of the floor slab under each upper Floor. Thin, so it hides little of the room below. */
export const SLAB = 0.3;
/** How far the gable outline overhangs the side walls. */
export const ROOF_OVERHANG = 0.5;

/** Gable rise for a given house width: a low, chunky pitch between 2 and 5 units. */
export function roofRise(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return 2;
  return Math.min(5, Math.max(2, width * 0.16));
}

export interface FloorLevel {
  /** Floor of the room boxes at this level (their `y`). */
  y: number;
  /** Top of the tallest box at this level. */
  top: number;
}

/** The distinct Floor levels of the house, lowest first, read from the Hall and Room boxes. */
export function floorLevels(plan: ManorPlan): FloorLevel[] {
  const byY = new Map<number, number>();
  const boxes: Box[] = [plan.hallBox, ...plan.roomBoxes];
  for (const b of boxes) {
    const top = b.y + (Number.isFinite(b.height) && b.height > 0 ? b.height : Room_Height);
    byY.set(b.y, Math.max(byY.get(b.y) ?? 0, top));
  }
  return [...byY.entries()].map(([y, top]) => ({ y, top })).sort((a, b) => a.y - b.y);
}

export interface Slab {
  /** Underside and top of the floor slab under an upper Floor. */
  y0: number;
  y1: number;
}

/**
 * One thin floor slab under each upper Floor, sitting just below that Floor's
 * base. There are no ceilings: the gap between a room's top and the slab stays open.
 */
export function floorSlabs(levels: ReadonlyArray<FloorLevel>): Slab[] {
  const out: Slab[] = [];
  for (let i = 0; i + 1 < levels.length; i++) {
    const y1 = levels[i + 1].y;
    if (y1 > levels[i].top) out.push({ y0: Math.max(levels[i].top, y1 - SLAB), y1 });
  }
  return out;
}

/** Top of the highest wall: where the back gable starts. */
export function wallTop(plan: ManorPlan): number {
  const levels = floorLevels(plan);
  const top = levels.length ? levels[levels.length - 1].top : 0;
  return Math.max(top, plan.hallBox.y + plan.hallBox.height);
}

/**
 * The main block of the house: every Room_Box, the Hall_Box and the
 * corridors, without the one-storey Spec Wing beside it.
 */
export function mainBlock(plan: ManorPlan): Box {
  const b = plan.houseBounds;
  const w = plan.wingBox;
  const right = w && w.width > 0 && w.x >= b.x ? Math.min(b.x + b.width, w.x) : b.x + b.width;
  return { ...b, width: Math.max(0, right - b.x), height: wallTop(plan) - b.y };
}

/**
 * The box the Exterior_View must frame: House_Bounds grown by the exterior
 * walls, the plinth and the back gable above the main block.
 */
export function shellBox(bounds: Box, mainWidth: number = bounds.width): Box {
  const pad = SHELL_WALL + ROOF_OVERHANG;
  const rise = roofRise(mainWidth + 2 * SHELL_WALL);
  return {
    x: bounds.x - pad,
    y: bounds.y - PLINTH,
    z: bounds.z - SHELL_WALL,
    width: bounds.width + 2 * pad,
    height: bounds.height + PLINTH + rise + 0.4,
    depth: bounds.depth + SHELL_WALL + 0.2,
  };
}
