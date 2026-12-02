// Pure geometry for the dollhouse shell (exterior walls, floor slabs, roof).
// No React and no three, so it can be unit tested in Node. It reads boxes from
// the ManorPlan and never changes them.

import { Room_Height } from "../core/layout";
import type { Box, ManorPlan } from "../core/types";

/** Thickness of the exterior walls, in World_Units. */
export const SHELL_WALL = 0.3;
/** Height of the dark wood plinth under Floor 0. */
export const PLINTH = 0.2;
/** How far the roof overhangs the walls. */
export const ROOF_OVERHANG = 0.5;
/** Thickness of one roof slope. */
export const ROOF_THICKNESS = 0.22;

/** Roof rise for a given house width: a low, chunky pitch between 2 and 5 units. */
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
  /** Underside and top of the slab between two floors. */
  y0: number;
  y1: number;
}

/** The slabs that fill the gap between each Floor's ceiling line and the next Floor. */
export function floorSlabs(levels: ReadonlyArray<FloorLevel>): Slab[] {
  const out: Slab[] = [];
  for (let i = 0; i + 1 < levels.length; i++) {
    if (levels[i + 1].y > levels[i].top) out.push({ y0: levels[i].top, y1: levels[i + 1].y });
  }
  return out;
}

/** Top of the highest wall: where the roof starts. */
export function wallTop(plan: ManorPlan): number {
  const levels = floorLevels(plan);
  const top = levels.length ? levels[levels.length - 1].top : 0;
  return Math.max(top, plan.houseBounds.y + plan.houseBounds.height);
}

/**
 * The box the Exterior_View must frame: House_Bounds grown by the exterior
 * walls, the plinth, the roof overhang and the roof rise.
 */
export function shellBox(bounds: Box): Box {
  const pad = SHELL_WALL + ROOF_OVERHANG;
  const rise = roofRise(bounds.width);
  return {
    x: bounds.x - pad,
    y: bounds.y - PLINTH,
    z: bounds.z - pad,
    width: bounds.width + 2 * pad,
    height: bounds.height + PLINTH + rise + ROOF_THICKNESS,
    depth: bounds.depth + pad + ROOF_OVERHANG,
  };
}
