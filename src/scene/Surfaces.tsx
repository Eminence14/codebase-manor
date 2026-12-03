import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Box, ManorPlan, StalenessTier } from "../core/types";
import { HouseGable, shellBoxes } from "./HouseShell";
import { COLD_TINT, NEUTRAL_TINT, PALETTE, ROOM_MIN_FILL, WARM_TINT, fillTint, grimeLevel, roomFill, wingGrime } from "./lighting";
import { useQuality } from "./QualityContext";
import type { RoomView } from "./roomViews";
import { buildSurface, type Rgb, type SurfaceBox } from "./surfaceGeometry";
import { surfaceMaterial } from "./surfaceMaterial";

const WALL = 0.12; // room wall thickness, World_Units
const FLOOR = 0.15; // room floor slab thickness
const DOOR_HEIGHT = 2.2;
/** Emissive strength of walls and floors at full fill. Small: fill reads as ambient bounce, not glow. */
const WALL_GLOW = 0.32;
const FLOOR_GLOW = 0.1;
/** World size of one texture repeat, per surface. */
const TILE = { plaster: 2, boards: 2, wood: 1, stone: 1.5 } as const;

const linear = (hex: string): Rgb => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const scale = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const mixWhite = (c: Rgb, k: number): Rgb => [1 + (c[0] - 1) * k, 1 + (c[1] - 1) * k, 1 + (c[2] - 1) * k];

/**
 * Surface look of a room from its staleness: Fresh rooms lean warm and stay
 * clean, Stale and Ancient rooms lean cold, grimier and darker in the corners.
 */
function roomLook(tier: StalenessTier | null, lightLevel: number | null) {
  const grime = lightLevel === null ? 0.3 : grimeLevel(lightLevel);
  const fill = roomFill(lightLevel ?? 0.4);
  const tintHex = tier ? fillTint(tier) : NEUTRAL_TINT;
  const lean = tier === "fresh" ? linear(WARM_TINT) : tier === "stale" || tier === "ancient" ? linear(COLD_TINT) : linear(NEUTRAL_TINT);
  const leanAmount = tier === "fresh" ? 0.22 : tier === "quiet" ? 0.06 : 0.1 + 0.1 * grime;
  return {
    grime,
    wallColour: mixWhite(lean, leanAmount),
    wallFill: scale(linear(tintHex), fill * WALL_GLOW),
    floorFill: scale(linear(tintHex), fill * FLOOR_GLOW),
    wallAo: 0.3 + 0.25 * grime,
    floorAo: 0.35 + 0.2 * grime,
  };
}

function roomBoxes(b: Box, look: ReturnType<typeof roomLook>): { walls: SurfaceBox[]; floor: SurfaceBox } {
  const wall = { colour: look.wallColour, grime: look.grime, fill: look.wallFill, ao: look.wallAo };
  return {
    floor: { x: b.x, y: b.y, z: b.z, width: b.width, height: FLOOR, depth: b.depth, colour: [1, 1, 1], grime: look.grime, fill: look.floorFill, ao: look.floorAo },
    walls: [
      { x: b.x, y: b.y, z: b.z, width: b.width, height: b.height, depth: WALL, ...wall }, // back (min z)
      { x: b.x, y: b.y, z: b.z, width: WALL, height: b.height, depth: b.depth, ...wall }, // left
      { x: b.x + b.width - WALL, y: b.y, z: b.z, width: WALL, height: b.height, depth: b.depth, ...wall }, // right
    ],
  };
}

/** The Wing_Box shell: floor, back (min z), +x wall and the Door wall with its gap. The front is open. */
function wingBoxes(plan: ManorPlan): { walls: SurfaceBox[]; floor: SurfaceBox } {
  const wing = plan.hauntingModel.specWing;
  const open = wing.kind === "lit" ? wing.alcoves.reduce((n, a) => n + a.open, 0) : 0;
  const total = wing.kind === "lit" ? wing.alcoves.reduce((n, a) => n + a.total, 0) : 0;
  const grime = wingGrime(wing.kind === "boarded", open, total);
  const { x, y, z, width: w, height: h, depth: d } = plan.wingBox;
  const look = { colour: [1, 1, 1] as Rgb, grime, fill: scale(linear(NEUTRAL_TINT), ROOM_MIN_FILL * WALL_GLOW), ao: 0.3 + 0.25 * grime };
  const door = plan.doors.find((dd) => dd.roomId === plan.wingBox.id);
  const doorZ = door ? door.position.z : z + d / 2;
  const half = (door ? door.width : 1.2) / 2;
  const lo = Math.max(z, doorZ - half);
  const hi = Math.min(z + d, doorZ + half);
  const walls: SurfaceBox[] = [
    { x, y, z, width: w, height: h, depth: WALL, ...look },
    { x: x + w - WALL, y, z, width: WALL, height: h, depth: d, ...look },
  ];
  if (lo > z) walls.push({ x, y, z, width: WALL, height: h, depth: lo - z, ...look });
  if (hi < z + d) walls.push({ x, y, z: hi, width: WALL, height: h, depth: z + d - hi, ...look });
  if (h > DOOR_HEIGHT) walls.push({ x, y: y + DOOR_HEIGHT, z: lo, width: WALL, height: h - DOOR_HEIGHT, depth: hi - lo, ...look });
  return { walls, floor: { x, y, z, width: w, height: FLOOR, depth: d, ...look, colour: [1, 1, 1], fill: scale(look.fill, FLOOR_GLOW / WALL_GLOW) } };
}

function toGeometry(boxes: ReadonlyArray<SurfaceBox>, tile: number): THREE.BufferGeometry {
  const s = buildSurface(boxes, tile);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(s.positions, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(s.normals, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(s.uvs, 2));
  g.setAttribute("color", new THREE.BufferAttribute(s.colors, 3));
  g.setAttribute("aGrime", new THREE.BufferAttribute(s.grime, 1));
  g.setAttribute("aFill", new THREE.BufferAttribute(s.fill, 3));
  g.setIndex(new THREE.BufferAttribute(s.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/**
 * Every static surface of the manor in five draw calls: all plaster walls
 * (rooms, Hall, Spec Wing, house shell), all floors, all trim, the stone
 * plinth and the back gable. Per-room grime, tint, fill and edge shading
 * travel in vertex attributes, so rooms share one material per surface.
 */
export function Surfaces({ plan, views }: { plan: ManorPlan; views: ReadonlyArray<RoomView> }) {
  const q = useQuality();
  const geometries = useMemo(() => {
    const walls: SurfaceBox[] = [];
    const floors: SurfaceBox[] = [];
    for (const v of views) {
      const r = roomBoxes(v.box, roomLook(v.room?.tier ?? null, v.room?.lightLevel ?? null));
      walls.push(...r.walls);
      floors.push(r.floor);
    }
    const w = wingBoxes(plan);
    walls.push(...w.walls);
    floors.push(w.floor);
    const shell = shellBoxes(plan);
    walls.push(...shell.plaster);
    return {
      plaster: toGeometry(walls, TILE.plaster),
      boards: toGeometry(floors, TILE.boards),
      wood: toGeometry(shell.wood, TILE.wood),
      stone: toGeometry(shell.stone, TILE.stone),
      gable: shell.gable,
    };
  }, [plan, views]);
  useEffect(
    () => () => {
      geometries.plaster.dispose();
      geometries.boards.dispose();
      geometries.wood.dispose();
      geometries.stone.dispose();
    },
    [geometries],
  );

  const mat = (kind: "plaster" | "boards" | "wood" | "stone", colour: string, bumpScale: number) =>
    surfaceMaterial({ kind, material: q.material, colour, textureSize: kind === "plaster" ? q.textureSize : 256, anisotropy: q.anisotropy, vertexColors: true, bumpScale });
  const materials = useMemo(
    () => ({
      plaster: mat("plaster", PALETTE.dustyGrey, 1.5),
      boards: mat("boards", PALETTE.darkWood, 1.0),
      wood: mat("wood", PALETTE.darkWood, 0.4),
      stone: mat("stone", PALETTE.line, 0.8),
    }),
    [q.material, q.textureSize, q.anisotropy], // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <group name="surfaces">
      <mesh geometry={geometries.plaster} material={materials.plaster} castShadow receiveShadow name="walls" />
      <mesh geometry={geometries.boards} material={materials.boards} receiveShadow name="floors" />
      <mesh geometry={geometries.wood} material={materials.wood} castShadow receiveShadow name="trim" />
      <mesh geometry={geometries.stone} material={materials.stone} receiveShadow name="plinth" />
      <HouseGable gable={geometries.gable} material={materials.plaster} tile={TILE.plaster} />
    </group>
  );
}
