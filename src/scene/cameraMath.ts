// Pure framing, easing and walking helpers for the Camera_Controller. No React,
// no three, no DOM, so they can be unit tested in Node (Requirements 12.1 to 12.14).

import { Eye_Height, Floor_Height } from "../core/layout";
import type { Box, ManorPlan, Placement } from "../core/types";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** First_Person_View walking speed, World_Units per second (Requirement 12.6). */
export const WALK_SPEED = 3;
/** Horizontal radius of the visitor when testing walls and File_Objects. */
export const PLAYER_RADIUS = 0.3;
/** Swoop duration, inside 1 to 2 seconds (Requirement 12.14). */
export const SWOOP_SECONDS = 1.5;
/** Return to the Exterior_View, at most 2 seconds (Requirement 12.14). */
export const RETURN_SECONDS = 1.5;
/** Orbit polar limits, in radians from straight up. Keeps the camera above the ground. */
export const MIN_POLAR = 0.15;
export const MAX_POLAR = Math.PI / 2 - 0.05;
/**
 * Elevation of the Exterior_View above the horizon, in radians. Low enough
 * that the floor slab of the Floor above does not hide the back of a room.
 */
export const EXTERIOR_ELEVATION = (17 * Math.PI) / 180;
/**
 * Azimuth of the Exterior_View, from the open front (+z) toward -x (the
 * moonlit side). Small, so the side walls of a room hide little of it.
 */
export const EXTERIOR_AZIMUTH = (-14 * Math.PI) / 180;
/** Framing margin of the Exterior_View: the house fills about 70% of the binding frame side. */
export const EXTERIOR_MARGIN = 1.15;
export const MIN_ORBIT_DISTANCE = 2;
export const MAX_ORBIT_FACTOR = 1.5;

// ---------------------------------------------------------------------------
// Easing and tweening
// ---------------------------------------------------------------------------

export function easeInOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/** Duration of a camera move: zero (a Cut) under Reduced_Motion (Requirement 13.1). */
export function moveSeconds(kind: "swoop" | "return", reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  return kind === "swoop" ? SWOOP_SECONDS : RETURN_SECONDS;
}

export function lerpVec(a: Vec3, b: Vec3, k: number): Vec3 {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
}

// ---------------------------------------------------------------------------
// Framing
// ---------------------------------------------------------------------------

export function boxCorners(b: Box): Vec3[] {
  const out: Vec3[] = [];
  for (const x of [b.x, b.x + b.width])
    for (const y of [b.y, b.y + b.height])
      for (const z of [b.z, b.z + b.depth]) out.push({ x, y, z });
  return out;
}

export function boxCentre(b: Box): Vec3 {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, z: b.z + b.depth / 2 };
}

/** Unit direction from the target toward the camera, for an azimuth and elevation. */
export function directionFrom(azimuth: number, elevation: number): Vec3 {
  const ce = Math.cos(elevation);
  return { x: Math.sin(azimuth) * ce, y: Math.sin(elevation), z: Math.cos(azimuth) * ce };
}

/** The Exterior_View looks at the open front (max z) from a three-quarter angle. */
export const EXTERIOR_DIRECTION: Vec3 = directionFrom(EXTERIOR_AZIMUTH, EXTERIOR_ELEVATION);

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

/** Camera basis for a camera at `pos` looking at `target` with world up +y. */
function basis(pos: Vec3, target: Vec3) {
  const f = norm(sub(target, pos));
  let r = cross(f, { x: 0, y: 1, z: 0 });
  if (Math.hypot(r.x, r.y, r.z) < 1e-9) r = { x: 1, y: 0, z: 0 };
  r = norm(r);
  const u = cross(r, f);
  return { f, r, u };
}

/**
 * Distance from the box centre, along `direction`, at which all eight corners of
 * `box` lie inside a perspective frustum of vertical `fovDeg` and `aspect`
 * (Requirement 12.1). `margin` adds a little breathing room.
 */
export function framingDistance(
  box: Box,
  aspect: number,
  fovDeg: number,
  direction: Vec3 = EXTERIOR_DIRECTION,
  margin = 1.15,
): number {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * a;
  const centre = boxCentre(box);
  const dir = norm(direction);
  const { f, r, u } = basis({ x: dir.x, y: dir.y, z: dir.z }, { x: 0, y: 0, z: 0 });
  let d = 0;
  for (const c of boxCorners(box)) {
    const v = sub(c, centre);
    const vf = dot(v, f);
    d = Math.max(d, Math.abs(dot(v, r)) / tanH - vf, Math.abs(dot(v, u)) / tanV - vf);
  }
  return Math.max(d * margin, 1);
}

/** The Exterior_View camera position and look-at target. */
export function exteriorPose(bounds: Box, aspect: number, fovDeg: number): { position: Vec3; target: Vec3; distance: number } {
  const target = boxCentre(bounds);
  const distance = framingDistance(bounds, aspect, fovDeg, EXTERIOR_DIRECTION, EXTERIOR_MARGIN);
  const dir = norm(EXTERIOR_DIRECTION);
  return {
    target,
    distance,
    position: { x: target.x + dir.x * distance, y: target.y + dir.y * distance, z: target.z + dir.z * distance },
  };
}

/** True when all eight corners of `box` lie inside the view from `pos` to `target`. */
export function cornersInView(box: Box, pos: Vec3, target: Vec3, fovDeg: number, aspect: number): boolean {
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * aspect;
  const { f, r, u } = basis(pos, target);
  const eps = 1e-6;
  return boxCorners(box).every((c) => {
    const v = sub(c, pos);
    const depth = dot(v, f);
    return depth > 0 && Math.abs(dot(v, r)) <= depth * tanH + eps && Math.abs(dot(v, u)) <= depth * tanV + eps;
  });
}

// ---------------------------------------------------------------------------
// Picking and mode defaults
// ---------------------------------------------------------------------------

const CLICKABLE_KINDS = new Set(["room", "hall", "wing", "boarded-wing"]);

/**
 * The Room_Box, Hall_Box or Wing_Box Placement whose Box contains `point`
 * (within `tolerance`); the smallest one wins (Requirements 12.3, 12.13).
 */
export function pickPlacementAtPoint(plan: ManorPlan, point: Vec3, tolerance = 0.25): Placement | null {
  let best: Placement | null = null;
  let bestVolume = Infinity;
  for (const p of plan.placements) {
    if (!CLICKABLE_KINDS.has(p.kind) || !p.box) continue;
    const b = p.box;
    if (
      point.x >= b.x - tolerance && point.x <= b.x + b.width + tolerance &&
      point.y >= b.y - tolerance && point.y <= b.y + b.height + tolerance &&
      point.z >= b.z - tolerance && point.z <= b.z + b.depth + tolerance
    ) {
      const volume = b.width * b.height * b.depth;
      if (volume < bestVolume) {
        best = p;
        bestVolume = volume;
      }
    }
  }
  return best;
}

/** Orbit_Only_Mode starts on for coarse pointers or without pointer lock (Requirement 12.11). */
export function shouldDefaultToOrbitOnly(coarsePointer: boolean, pointerLockSupported: boolean): boolean {
  return coarsePointer || !pointerLockSupported;
}

/** Reads the browser; false-safe outside a browser. */
export function detectOrbitOnlyDefault(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return true;
  const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  const supported = "pointerLockElement" in document;
  return shouldDefaultToOrbitOnly(coarse, supported);
}

// ---------------------------------------------------------------------------
// Walking: walls, Doors, File_Objects, House_Bounds and the Staircase
// ---------------------------------------------------------------------------

interface WallSegment {
  floor: number;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

interface Region {
  floor: number;
  box: Box;
}

interface FootRect {
  floor: number;
  cx: number;
  cz: number;
  hw: number;
  hd: number;
  rotationY: number;
}

export interface WalkWorld {
  houseBounds: Box;
  regions: Region[];
  walls: WallSegment[];
  obstacles: FootRect[];
  stairs: { box: Box; topY: number };
}

/** The Floor index of a base height. */
export function floorOfY(y: number): number {
  return Math.max(0, Math.floor((y + 1e-6) / Floor_Height));
}

const EDGE_EPS = 1e-6;

type Edge = "minX" | "maxX" | "minZ" | "maxZ";

function edgeSegment(b: Box, edge: Edge): { a: number; b: number; fixed: number; alongX: boolean } {
  switch (edge) {
    case "minX": return { a: b.z, b: b.z + b.depth, fixed: b.x, alongX: false };
    case "maxX": return { a: b.z, b: b.z + b.depth, fixed: b.x + b.width, alongX: false };
    case "minZ": return { a: b.x, b: b.x + b.width, fixed: b.z, alongX: true };
    default: return { a: b.x, b: b.x + b.width, fixed: b.z + b.depth, alongX: true };
  }
}

/** Wall pieces along one edge of a Box, leaving the given gaps open. */
function wallsForEdge(b: Box, edge: Edge, floor: number, gaps: Array<[number, number]>): WallSegment[] {
  const e = edgeSegment(b, edge);
  const sorted = gaps
    .map(([lo, hi]) => [Math.max(e.a, lo), Math.min(e.b, hi)] as [number, number])
    .filter(([lo, hi]) => hi > lo)
    .sort((p, q) => p[0] - q[0]);
  const pieces: Array<[number, number]> = [];
  let cursor = e.a;
  for (const [lo, hi] of sorted) {
    if (lo > cursor) pieces.push([cursor, lo]);
    cursor = Math.max(cursor, hi);
  }
  if (cursor < e.b) pieces.push([cursor, e.b]);
  return pieces.map(([lo, hi]) =>
    e.alongX
      ? { floor, x1: lo, z1: e.fixed, x2: hi, z2: e.fixed }
      : { floor, x1: e.fixed, z1: lo, x2: e.fixed, z2: hi },
  );
}

/** Open spans on a Box edge: Doors on it plus, for the Hall_Box, touching corridors. */
function edgeGaps(
  plan: ManorPlan,
  box: Box & { id: string },
  edge: Edge,
  floor: number,
  includeCorridors: boolean,
): Array<[number, number]> {
  const e = edgeSegment(box, edge);
  const gaps: Array<[number, number]> = [];
  for (const d of plan.doors) {
    if (d.boarded) continue;
    if (d.roomId !== box.id && d.opensInto !== box.id) continue;
    if (floorOfY(d.position.y) !== floor) continue;
    const along = e.alongX ? d.position.x : d.position.z;
    const fixed = e.alongX ? d.position.z : d.position.x;
    if (Math.abs(fixed - e.fixed) > 1e-3) continue;
    gaps.push([along - d.width / 2, along + d.width / 2]);
  }
  if (includeCorridors) {
    for (const c of plan.corridorBoxes) {
      if (c.isLanding || c.floor !== floor) continue;
      const ce = edgeSegment(c, edge === "minX" ? "maxX" : edge === "maxX" ? "minX" : edge === "minZ" ? "maxZ" : "minZ");
      if (ce.alongX !== e.alongX || Math.abs(ce.fixed - e.fixed) > 1e-3) continue;
      gaps.push([ce.a, ce.b]);
    }
  }
  return gaps;
}

/** Collects every wall, region and File_Object footprint of a ManorPlan for walking. */
export function buildWalkWorld(plan: ManorPlan): WalkWorld {
  const regions: Region[] = [];
  const walls: WallSegment[] = [];
  const edges: Edge[] = ["minX", "maxX", "minZ", "maxZ"];

  for (const r of plan.roomBoxes) {
    const floor = floorOfY(r.y);
    regions.push({ floor, box: r });
    for (const edge of edges) walls.push(...wallsForEdge(r, edge, floor, edgeGaps(plan, r, edge, floor, false)));
  }
  regions.push({ floor: 0, box: plan.hallBox });
  for (const edge of edges) walls.push(...wallsForEdge(plan.hallBox, edge, 0, edgeGaps(plan, plan.hallBox, edge, 0, true)));
  regions.push({ floor: 0, box: plan.wingBox });
  for (const edge of edges) walls.push(...wallsForEdge(plan.wingBox, edge, 0, edgeGaps(plan, plan.wingBox, edge, 0, false)));
  for (const c of plan.corridorBoxes) {
    if (c.isLanding) continue; // landings sit on the stair footprint, handled below
    regions.push({ floor: c.floor, box: c });
  }

  const obstacles: FootRect[] = [];
  for (const p of plan.placements) {
    if (p.kind !== "file" || !p.slot) continue;
    const s = p.slot;
    obstacles.push({
      floor: floorOfY(p.viewpoint.position.y),
      cx: s.x + s.width / 2,
      cz: s.z + s.depth / 2,
      hw: s.width / 2,
      hd: s.depth / 2,
      rotationY: s.rotationY,
    });
  }

  const sc = plan.staircase;
  return {
    houseBounds: plan.houseBounds,
    regions,
    walls,
    obstacles,
    stairs: { box: sc.footprint, topY: Math.max(0, sc.end.y - sc.start.y) },
  };
}

function inBoxXZ(b: Box, x: number, z: number): boolean {
  return x >= b.x - EDGE_EPS && x <= b.x + b.width + EDGE_EPS && z >= b.z - EDGE_EPS && z <= b.z + b.depth + EDGE_EPS;
}

function distToSegment(px: number, pz: number, s: WallSegment): number {
  const dx = s.x2 - s.x1;
  const dz = s.z2 - s.z1;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - s.x1) * dx + (pz - s.z1) * dz) / len2));
  return Math.hypot(px - (s.x1 + t * dx), pz - (s.z1 + t * dz));
}

function circleHitsRect(px: number, pz: number, r: number, f: FootRect): boolean {
  const ox = px - f.cx;
  const oz = pz - f.cz;
  const c = Math.cos(f.rotationY);
  const s = Math.sin(f.rotationY);
  const lx = ox * c - oz * s;
  const lz = ox * s + oz * c;
  const nx = Math.min(f.hw, Math.max(-f.hw, lx));
  const nz = Math.min(f.hd, Math.max(-f.hd, lz));
  return Math.hypot(lx - nx, lz - nz) < r - 1e-6;
}

export interface WalkState {
  x: number;
  z: number;
  /** Base height of the surface under the visitor; the camera stands Eye_Height above. */
  y: number;
}

/** Walking state for a Viewpoint position (its y is at or above the Floor base). */
export function walkStateFromViewpoint(pos: Vec3): WalkState {
  return { x: pos.x, z: pos.z, y: floorOfY(pos.y) * Floor_Height };
}

export function cameraHeight(state: WalkState): number {
  return state.y + Eye_Height;
}

function isFree(world: WalkWorld, x: number, z: number, floor: number, onStairs: boolean, r: number): boolean {
  if (!inBoxXZ(world.houseBounds, x, z)) return false; // House_Bounds (Requirement 12.7)
  if (!onStairs && !world.regions.some((g) => g.floor === floor && inBoxXZ(g.box, x, z))) return false;
  for (const w of world.walls) {
    if (w.floor === floor && distToSegment(x, z, w) < r - 1e-6) return false;
  }
  for (const o of world.obstacles) {
    if (o.floor === floor && circleHitsRect(x, z, r, o)) return false;
  }
  return true;
}

/**
 * One walking step: try the full move, then slide along x, then along z. Walls
 * block except at open Doors, File_Object footprints and the House_Bounds block,
 * and moving along the Staircase footprint raises or lowers the surface in the
 * direction of travel (Requirements 12.7, 12.8).
 */
export function stepWalk(world: WalkWorld, from: WalkState, dx: number, dz: number, radius = PLAYER_RADIUS): WalkState {
  const candidates: Array<[number, number]> = [[dx, dz], [dx, 0], [0, dz]];
  const { box: stair, topY } = world.stairs;
  for (const [mx, mz] of candidates) {
    if (mx === 0 && mz === 0) continue;
    const nx = from.x + mx;
    const nz = from.z + mz;
    const onStairs = topY > 0 && inBoxXZ(stair, nx, nz);
    let ny = from.y;
    if (onStairs) {
      const rise = stair.depth > 0 ? ((nz - from.z) / stair.depth) * topY : 0;
      ny = Math.min(topY, Math.max(0, from.y + rise));
    } else {
      ny = Math.round(from.y / Floor_Height) * Floor_Height; // step off onto the nearest Floor
    }
    const floor = Math.round(ny / Floor_Height);
    if (isFree(world, nx, nz, floor, onStairs, radius)) return { x: nx, z: nz, y: ny };
  }
  return from;
}

/** Ground-plane movement from W, A, S, D, for a camera facing `yaw` (radians, three convention). */
export function moveVector(
  keys: { forward: boolean; back: boolean; left: boolean; right: boolean },
  forward: { x: number; z: number },
  seconds: number,
): { dx: number; dz: number } {
  const fl = Math.hypot(forward.x, forward.z) || 1;
  const fx = forward.x / fl;
  const fz = forward.z / fl;
  const rx = -fz; // right = forward rotated a quarter turn clockwise seen from above
  const rz = fx;
  const f = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
  const s = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  let mx = fx * f + rx * s;
  let mz = fz * f + rz * s;
  const l = Math.hypot(mx, mz);
  if (l === 0) return { dx: 0, dz: 0 };
  const step = WALK_SPEED * Math.max(0, seconds);
  mx = (mx / l) * step;
  mz = (mz / l) * step;
  return { dx: mx, dz: mz };
}
