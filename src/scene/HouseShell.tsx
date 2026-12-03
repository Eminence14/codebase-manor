import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { ManorPlan } from "../core/types";
import { PLINTH, ROOF_OVERHANG, SHELL_WALL, floorLevels, floorSlabs, mainBlock, roofRise, wallTop } from "./shellMath";
import type { SurfaceBox } from "./surfaceGeometry";

const POST = 0.36; // front corner posts
const TRIM = 0.16; // wall plates and fascia
const BEAM = 0.32; // gable outline beams

/** Shell boxes have no staleness of their own: clean, unlit, with soft edges. */
const SHELL = { colour: [1, 1, 1] as const, grime: 0, fill: [0, 0, 0] as const, ao: 0.25 };

export interface ShellBoxes {
  plaster: SurfaceBox[];
  wood: SurfaceBox[];
  stone: SurfaceBox[];
  gable: { baseY: number; x0: number; x1: number; z: number };
}

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<SurfaceBox> = {}): SurfaceBox => ({
  x: Math.min(x0, x1),
  y: Math.min(y0, y1),
  z: Math.min(z0, z1),
  width: Math.abs(x1 - x0),
  height: Math.abs(y1 - y0),
  depth: Math.abs(z1 - z0),
  ...SHELL,
  ...extra,
});

/**
 * The dollhouse exterior around the main block, as boxes to merge: plinth,
 * back and side walls, a thin floor slab under each upper Floor with a dark
 * wood fascia, and the trim of the back gable. The front (max z) is open and
 * nothing covers a room from above.
 */
export function shellBoxes(plan: ManorPlan): ShellBoxes {
  const main = mainBlock(plan);
  const slabs = floorSlabs(floorLevels(plan));
  const top = wallTop(plan);
  const b = plan.houseBounds;
  const wing = plan.wingBox;

  const x0 = main.x - SHELL_WALL;
  const x1 = main.x + main.width + SHELL_WALL;
  const z0 = b.z - SHELL_WALL;
  const zf = b.z + b.depth;
  const hasWing = wing.width > 0 && wing.x >= main.x + main.width - 1e-6;
  const rightBase = hasWing ? wing.y + wing.height : b.y;
  const plinthRight = hasWing ? wing.x + wing.width + SHELL_WALL : x1;

  const plaster: SurfaceBox[] = [
    box(x0, b.y, z0, x1, top, z0 + SHELL_WALL), // back wall
    box(x0, b.y, z0, x0 + SHELL_WALL, top, zf), // left wall
  ];
  if (top - rightBase > 0.05) plaster.push(box(x1 - SHELL_WALL, rightBase, z0, x1, top, zf)); // right wall, above the wing
  for (const s of slabs) plaster.push(box(x0, s.y0, z0, x1, s.y1, zf));

  const wood: SurfaceBox[] = [
    box(x0 - 0.02, b.y, zf - 0.02, x0 - 0.02 + POST, top, zf - 0.02 + POST), // front corner posts
    box(x1 + 0.02 - POST, rightBase, zf - 0.02, x1 + 0.02, top, zf - 0.02 + POST),
    box(x0 - 0.05, top, z0 - 0.05, x1 + 0.05, top + TRIM, z0 + SHELL_WALL + 0.05), // wall plates
    box(x0 - 0.05, top, z0, x0 + SHELL_WALL + 0.05, top + TRIM, zf),
    box(x1 - SHELL_WALL - 0.05, top, z0, x1 + 0.05, top + TRIM, zf),
    box(x0 - 0.05, top, zf - 0.02, x1 + 0.05, top + TRIM, zf + 0.14), // top fascia
  ];
  for (const s of slabs) wood.push(box(x0 - 0.05, s.y0 - 0.03, zf - 0.02, x1 + 0.05, s.y1 + 0.03, zf + 0.14));

  // Gable outline beams and finial, at the back edge only.
  const baseY = top + TRIM;
  const half = (x1 - x0) / 2 + ROOF_OVERHANG;
  const rise = roofRise(x1 - x0);
  const cx = (x0 + x1) / 2;
  const slope = Math.hypot(half, rise) + BEAM;
  const angle = Math.atan2(rise, half);
  for (const dir of [1, -1]) {
    const mx = cx - (dir * half) / 2;
    const my = baseY + rise / 2 + BEAM / 2;
    wood.push({
      ...box(mx - slope / 2, my - BEAM / 2, z0 - 0.12, mx + slope / 2, my + BEAM / 2, z0 + SHELL_WALL + 0.12),
      rotationZ: dir * angle,
    });
  }
  wood.push(box(cx - 0.09, baseY + rise + BEAM - 0.05, z0 + SHELL_WALL / 2 - 0.09, cx + 0.09, baseY + rise + BEAM + 0.55, z0 + SHELL_WALL / 2 + 0.09));

  const stone: SurfaceBox[] = [box(x0 - 0.2, b.y - PLINTH, z0 - 0.1, plinthRight + 0.2, b.y, zf + 0.25, { ao: 0.35 })];

  return { plaster, wood, stone, gable: { baseY: baseY - 0.01, x0, x1, z: z0 } };
}

/** The gable wall standing on the back wall: a pentagon up to the roof line. */
export function HouseGable({ gable, material, tile }: { gable: ShellBoxes["gable"]; material: THREE.Material; tile: number }) {
  const { baseY, x0, x1, z } = gable;
  const geometry = useMemo(() => {
    const wallHalf = (x1 - x0) / 2;
    const half = wallHalf + ROOF_OVERHANG;
    const rise = roofRise(x1 - x0);
    const edge = rise * (1 - wallHalf / half);
    const shape = new THREE.Shape();
    shape.moveTo(-wallHalf, 0);
    shape.lineTo(wallHalf, 0);
    shape.lineTo(wallHalf, edge);
    shape.lineTo(0, rise);
    shape.lineTo(-wallHalf, edge);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: SHELL_WALL, bevelEnabled: false });
    // ExtrudeGeometry UVs are in shape units; bring them to one texture tile per `tile` units.
    const uv = g.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile, uv.getY(i) / tile);
    const n = g.getAttribute("position").count;
    g.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(0.92), 3));
    return g;
  }, [x0, x1, tile]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} material={material} position={[(x0 + x1) / 2, baseY, z]} castShadow receiveShadow name="house-gable" />;
}
