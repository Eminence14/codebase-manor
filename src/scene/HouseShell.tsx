import { useEffect, useMemo } from "react";
import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import type { ManorPlan } from "../core/types";
import { PALETTE } from "./lighting";
import {
  PLINTH,
  ROOF_OVERHANG,
  ROOF_THICKNESS,
  SHELL_WALL,
  floorLevels,
  floorSlabs,
  roofRise,
  wallTop,
} from "./shellMath";

/**
 * Opacity of the two roof slopes. The roof is a see-through shell so the top
 * floor stays readable from the three-quarter Exterior_View; set to 1 for a
 * solid roof.
 */
export const ROOF_OPACITY = 0.3;

const POST = 0.36; // front corner posts and beams
const TRIM = 0.16; // thin wood bands

/**
 * The dollhouse exterior: plinth, back and side walls, floor slabs with dark
 * wood trim, and a pitched roof over the top floor. The front (max z) stays
 * open as the cutaway. Everything is matte; nothing here emits light.
 */
export function HouseShell({ plan }: { plan: ManorPlan }) {
  const b = plan.houseBounds;
  const levels = useMemo(() => floorLevels(plan), [plan]);
  const slabs = useMemo(() => floorSlabs(levels), [levels]);
  const top = wallTop(plan);

  const x0 = b.x - SHELL_WALL;
  const x1 = b.x + b.width + SHELL_WALL;
  const z0 = b.z - SHELL_WALL;
  const zf = b.z + b.depth; // front edge
  const wallW = x1 - x0;
  const cx = (x0 + x1) / 2;
  const wallH = top - b.y;

  const grey = <meshStandardMaterial color={PALETTE.dustyGrey} roughness={0.9} metalness={0} />;
  const wood = <meshStandardMaterial color={PALETTE.darkWood} roughness={0.9} metalness={0} />;

  return (
    <group name="house-shell">
      {/* Plinth: the Floor 0 slab */}
      <mesh position={[cx, b.y - PLINTH / 2, (z0 - 0.1 + zf + 0.25) / 2]} castShadow receiveShadow>
        <boxGeometry args={[wallW + 0.4, PLINTH, zf + 0.25 - (z0 - 0.1)]} />
        {wood}
      </mesh>

      {/* Back wall */}
      <RoundedBox
        args={[wallW, wallH, SHELL_WALL]}
        radius={0.05}
        smoothness={2}
        position={[cx, b.y + wallH / 2, z0 + SHELL_WALL / 2]}
        castShadow
        receiveShadow
      >
        {grey}
      </RoundedBox>

      {/* Side walls */}
      {[x0 + SHELL_WALL / 2, x1 - SHELL_WALL / 2].map((x) => (
        <RoundedBox
          key={x}
          args={[SHELL_WALL, wallH, zf - z0]}
          radius={0.05}
          smoothness={2}
          position={[x, b.y + wallH / 2, (z0 + zf) / 2]}
          castShadow
          receiveShadow
        >
          {grey}
        </RoundedBox>
      ))}

      {/* Front corner posts frame the cutaway */}
      {[x0 + POST / 2 - 0.02, x1 - POST / 2 + 0.02].map((x) => (
        <mesh key={x} position={[x, b.y + wallH / 2, zf + POST / 2 - 0.02]} castShadow receiveShadow>
          <boxGeometry args={[POST, wallH, POST]} />
          {wood}
        </mesh>
      ))}

      {/* Wall plates: dark wood caps along the top of the walls */}
      <mesh position={[cx, top + TRIM / 2, z0 + SHELL_WALL / 2]} castShadow>
        <boxGeometry args={[wallW + 0.1, TRIM, SHELL_WALL + 0.1]} />
        {wood}
      </mesh>
      {[x0 + SHELL_WALL / 2, x1 - SHELL_WALL / 2].map((x) => (
        <mesh key={x} position={[x, top + TRIM / 2, (z0 + zf) / 2]} castShadow>
          <boxGeometry args={[SHELL_WALL + 0.1, TRIM, zf - z0]} />
          {wood}
        </mesh>
      ))}

      {/* Floor slabs between floors, with a dark wood fascia on the open front */}
      {slabs.map((s) => {
        const h = s.y1 - s.y0;
        return (
          <group key={s.y0}>
            <mesh position={[cx, s.y0 + h / 2, (z0 + zf) / 2]} castShadow receiveShadow>
              <boxGeometry args={[wallW, h, zf - z0]} />
              {grey}
            </mesh>
            <mesh position={[cx, s.y0 + h / 2, zf + 0.06]} castShadow receiveShadow>
              <boxGeometry args={[wallW + 0.1, h + 0.1, 0.16]} />
              {wood}
            </mesh>
          </group>
        );
      })}

      <Roof plan={plan} baseY={top + TRIM} x0={x0} x1={x1} z0={z0} zf={zf} />
    </group>
  );
}

/** Pitched roof, ridge running front to back: two slopes, a back gable and wood framing. */
function Roof({
  plan,
  baseY,
  x0,
  x1,
  z0,
  zf,
}: {
  plan: ManorPlan;
  baseY: number;
  x0: number;
  x1: number;
  z0: number;
  zf: number;
}) {
  const b = plan.houseBounds;
  const rise = roofRise(b.width);
  const rx0 = x0 - ROOF_OVERHANG;
  const rx1 = x1 + ROOF_OVERHANG;
  const rz0 = z0 - ROOF_OVERHANG;
  const rzf = zf + ROOF_OVERHANG;
  const half = (rx1 - rx0) / 2;
  const cx = (rx0 + rx1) / 2;
  const len = rzf - rz0;
  const zc = (rz0 + rzf) / 2;
  const slope = Math.hypot(half, rise);
  const angle = Math.atan2(rise, half);
  const rafters = Math.max(2, Math.floor(len / 4) + 1);

  // Back gable: a pentagon that fills the wall up to the roof line.
  const gable = useMemo(() => {
    const wallHalf = (x1 - x0) / 2;
    // Roof line height above the wall plate at the wall edge, then up to the ridge.
    const edge = rise * (1 - wallHalf / half);
    const shape = new THREE.Shape();
    shape.moveTo(-wallHalf, 0);
    shape.lineTo(wallHalf, 0);
    shape.lineTo(wallHalf, edge);
    shape.lineTo(0, rise);
    shape.lineTo(-wallHalf, edge);
    shape.closePath();
    return new THREE.ExtrudeGeometry(shape, { depth: SHELL_WALL, bevelEnabled: false });
  }, [x0, x1, rise, half]);
  useEffect(() => () => gable.dispose(), [gable]);

  const slopeMat = (
    <meshStandardMaterial
      color={PALETTE.dustyGrey}
      roughness={0.9}
      metalness={0}
      transparent={ROOF_OPACITY < 1}
      opacity={ROOF_OPACITY}
      depthWrite={ROOF_OPACITY >= 1}
      side={THREE.DoubleSide}
    />
  );
  const wood = <meshStandardMaterial color={PALETTE.darkWood} roughness={0.9} metalness={0} />;
  const sides: Array<{ dir: 1 | -1; x: number }> = [
    { dir: 1, x: cx - half / 2 },
    { dir: -1, x: cx + half / 2 },
  ];

  return (
    <group name="house-roof">
      <mesh geometry={gable} position={[cx, baseY - 0.01, z0]} castShadow receiveShadow>
        <meshStandardMaterial color={PALETTE.dustyGrey} roughness={0.9} metalness={0} />
      </mesh>

      {sides.map(({ dir, x }) => (
        <group key={dir} position={[x, baseY + rise / 2, zc]} rotation={[0, 0, dir * angle]}>
          <mesh receiveShadow>
            <boxGeometry args={[slope, ROOF_THICKNESS, len]} />
            {slopeMat}
          </mesh>
          {/* Rafters: dark wood ribs on the slope, which keep the roof readable when it is see-through */}
          {Array.from({ length: rafters }, (_, i) => (
            <mesh key={i} position={[0, ROOF_THICKNESS / 2 + 0.04, -len / 2 + 0.12 + (i * (len - 0.24)) / (rafters - 1)]} castShadow>
              <boxGeometry args={[slope, 0.1, 0.24]} />
              {wood}
            </mesh>
          ))}
        </group>
      ))}

      {/* Ridge beam and eave beams */}
      <mesh position={[cx, baseY + rise + 0.05, zc]} castShadow>
        <boxGeometry args={[0.4, 0.3, len]} />
        {wood}
      </mesh>
      {[rx0 + 0.1, rx1 - 0.1].map((x) => (
        <mesh key={x} position={[x, baseY + 0.05, zc]} castShadow>
          <boxGeometry args={[0.3, 0.3, len]} />
          {wood}
        </mesh>
      ))}
    </group>
  );
}
