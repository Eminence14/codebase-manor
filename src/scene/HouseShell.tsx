import { useEffect, useMemo } from "react";
import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import type { ManorPlan } from "../core/types";
import { PALETTE } from "./lighting";
import { PLINTH, ROOF_OVERHANG, SHELL_WALL, floorLevels, floorSlabs, mainBlock, roofRise, wallTop } from "./shellMath";

const POST = 0.36; // front corner posts
const TRIM = 0.16; // wall plates and fascia
const BEAM = 0.32; // gable outline beams

/**
 * The dollhouse exterior around the main block: plinth, back and side walls,
 * a thin floor slab under each upper Floor with a dark wood fascia, and the
 * roof drawn only as a gable outline at the back edge of the top Floor. The
 * front (max z) is open, and nothing covers a room from above, so every
 * interior is visible from the Exterior_View. Matte; nothing here emits light.
 */
export function HouseShell({ plan }: { plan: ManorPlan }) {
  const main = useMemo(() => mainBlock(plan), [plan]);
  const levels = useMemo(() => floorLevels(plan), [plan]);
  const slabs = useMemo(() => floorSlabs(levels), [levels]);
  const top = wallTop(plan);
  const b = plan.houseBounds;
  const wing = plan.wingBox;

  const x0 = main.x - SHELL_WALL;
  const x1 = main.x + main.width + SHELL_WALL;
  const z0 = b.z - SHELL_WALL;
  const zf = b.z + b.depth; // front edge
  const wallW = x1 - x0;
  const cx = (x0 + x1) / 2;
  const wallH = top - b.y;
  // The right wall starts above the one-storey wing, so the wing Door stays open.
  const hasWing = wing.width > 0 && wing.x >= main.x + main.width - 1e-6;
  const rightBase = hasWing ? wing.y + wing.height : b.y;

  const grey = <meshStandardMaterial color={PALETTE.dustyGrey} roughness={0.9} metalness={0} />;
  const wood = <meshStandardMaterial color={PALETTE.darkWood} roughness={0.9} metalness={0} />;

  const plinthRight = hasWing ? wing.x + wing.width + SHELL_WALL : x1;

  return (
    <group name="house-shell">
      {/* Plinth under the whole house, the wing included */}
      <mesh position={[(x0 - 0.2 + plinthRight + 0.2) / 2, b.y - PLINTH / 2, (z0 - 0.1 + zf + 0.25) / 2]} castShadow receiveShadow>
        <boxGeometry args={[plinthRight - x0 + 0.4, PLINTH, zf + 0.25 - (z0 - 0.1)]} />
        {wood}
      </mesh>

      {/* Back wall */}
      <RoundedBox args={[wallW, wallH, SHELL_WALL]} radius={0.05} smoothness={2} position={[cx, b.y + wallH / 2, z0 + SHELL_WALL / 2]} castShadow receiveShadow>
        {grey}
      </RoundedBox>

      {/* Left wall, full height */}
      <RoundedBox args={[SHELL_WALL, wallH, zf - z0]} radius={0.05} smoothness={2} position={[x0 + SHELL_WALL / 2, b.y + wallH / 2, (z0 + zf) / 2]} castShadow receiveShadow>
        {grey}
      </RoundedBox>
      {/* Right wall, above the wing */}
      {top - rightBase > 0.05 && (
        <RoundedBox
          args={[SHELL_WALL, top - rightBase, zf - z0]}
          radius={0.05}
          smoothness={2}
          position={[x1 - SHELL_WALL / 2, (rightBase + top) / 2, (z0 + zf) / 2]}
          castShadow
          receiveShadow
        >
          {grey}
        </RoundedBox>
      )}

      {/* Front corner posts frame the cutaway */}
      <mesh position={[x0 + POST / 2 - 0.02, b.y + wallH / 2, zf + POST / 2 - 0.02]} castShadow receiveShadow>
        <boxGeometry args={[POST, wallH, POST]} />
        {wood}
      </mesh>
      <mesh position={[x1 - POST / 2 + 0.02, (rightBase + top) / 2, zf + POST / 2 - 0.02]} castShadow receiveShadow>
        <boxGeometry args={[POST, top - rightBase, POST]} />
        {wood}
      </mesh>

      {/* Wall plates along the top of the back and side walls */}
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
      {/* Fascia along the front top edge of the top Floor */}
      <mesh position={[cx, top + TRIM / 2, zf + 0.06]} castShadow>
        <boxGeometry args={[wallW + 0.1, TRIM, 0.16]} />
        {wood}
      </mesh>

      {/* Thin floor slabs under the upper Floors, with a dark wood fascia on the open front */}
      {slabs.map((s) => {
        const h = s.y1 - s.y0;
        return (
          <group key={s.y0}>
            <mesh position={[cx, s.y0 + h / 2, (z0 + zf) / 2]} castShadow receiveShadow>
              <boxGeometry args={[wallW, h, zf - z0]} />
              {grey}
            </mesh>
            <mesh position={[cx, s.y0 + h / 2, zf + 0.06]} castShadow receiveShadow>
              <boxGeometry args={[wallW + 0.1, h + 0.06, 0.16]} />
              {wood}
            </mesh>
          </group>
        );
      })}

      <BackGable baseY={top + TRIM} x0={x0} x1={x1} z={z0} />
    </group>
  );
}

/**
 * The roof as a gable outline only: a solid gable wall standing on the back
 * wall and dark wood beams along its two roof edges. Nothing reaches forward
 * over the rooms, so the top Floor stays open from the front.
 */
function BackGable({ baseY, x0, x1, z }: { baseY: number; x0: number; x1: number; z: number }) {
  const half = (x1 - x0) / 2 + ROOF_OVERHANG;
  const rise = roofRise(x1 - x0);
  const cx = (x0 + x1) / 2;
  const wallHalf = (x1 - x0) / 2;
  const slope = Math.hypot(half, rise);
  const angle = Math.atan2(rise, half);

  const gable = useMemo(() => {
    const edge = rise * (1 - wallHalf / half);
    const shape = new THREE.Shape();
    shape.moveTo(-wallHalf, 0);
    shape.lineTo(wallHalf, 0);
    shape.lineTo(wallHalf, edge);
    shape.lineTo(0, rise);
    shape.lineTo(-wallHalf, edge);
    shape.closePath();
    return new THREE.ExtrudeGeometry(shape, { depth: SHELL_WALL, bevelEnabled: false });
  }, [rise, wallHalf, half]);
  useEffect(() => () => gable.dispose(), [gable]);

  const wood = <meshStandardMaterial color={PALETTE.darkWood} roughness={0.9} metalness={0} />;

  return (
    <group name="house-gable">
      <mesh geometry={gable} position={[cx, baseY - 0.01, z]} castShadow receiveShadow>
        <meshStandardMaterial color={PALETTE.dustyGrey} roughness={0.9} metalness={0} />
      </mesh>
      {[1, -1].map((dir) => (
        <mesh
          key={dir}
          position={[cx - (dir * half) / 2, baseY + rise / 2 + BEAM / 2, z + SHELL_WALL / 2]}
          rotation={[0, 0, dir * angle]}
          castShadow
        >
          <boxGeometry args={[slope + BEAM, BEAM, SHELL_WALL + 0.24]} />
          {wood}
        </mesh>
      ))}
      {/* Finial at the ridge */}
      <mesh position={[cx, baseY + rise + BEAM + 0.25, z + SHELL_WALL / 2]} castShadow>
        <boxGeometry args={[0.18, 0.6, 0.18]} />
        {wood}
      </mesh>
    </group>
  );
}
