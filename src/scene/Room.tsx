import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Html, RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import {
  PALETTE,
  dustMoteCount,
  fillIntensity,
  fillTint,
  hasCobwebs,
  hasDustSheets,
  wallColour,
  NEUTRAL_TINT,
} from "./lighting";
import { DustMotes } from "./InstancedProps";
import type { RoomView } from "./roomViews";
import { useReducedMotion } from "./useReducedMotion";

const WALL = 0.12; // wall thickness, World_Units
const FLOOR = 0.15; // floor slab thickness
const FONT = "Inter, system-ui, sans-serif";

/**
 * One Room_Box or the Hall_Box: walls on every side except the Front_Face
 * (max z), a floor, a nameplate, and the dust effects the HauntingModel asks
 * for. Fill light is the Room's Light_Level times one shared maximum, applied
 * as emissive fill on the Room's own surfaces, so the scene keeps a fixed
 * number of real lights (Requirement 19.6).
 */
export function Room({ view }: { view: RoomView }) {
  const { box, room, label, problem, slots } = view;
  const reduced = useReducedMotion();

  const fill = room ? fillIntensity(room.lightLevel) : 0;
  const tint = room ? fillTint(room.tier) : NEUTRAL_TINT;
  const wallBase = wallColour(room ? room.tier : null);

  const wallEmissive = useMemo(
    () => new THREE.Color(wallBase).multiply(new THREE.Color(tint)),
    [wallBase, tint],
  );
  const floorEmissive = useMemo(
    () => new THREE.Color(PALETTE.darkWood).multiply(new THREE.Color(tint)),
    [tint],
  );

  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const cz = box.z + box.depth / 2;
  const { width: w, height: h, depth: d } = box;

  const wall = (
    <meshStandardMaterial
      color={wallBase}
      roughness={0.85}
      metalness={0}
      emissive={wallEmissive}
      emissiveIntensity={fill}
    />
  );

  const accent = problem ? PALETTE.waxRed : PALETTE.bone;
  const level = room?.dustLevel ?? "none";
  const hidden = room?.hiddenFileCount ?? 0;

  return (
    <group name={`room-${view.key}`}>
      <group position={[cx, cy, cz]}>
        {/* Floor */}
        <RoundedBox args={[w, FLOOR, d]} radius={0.04} smoothness={2} position={[0, -h / 2 + FLOOR / 2, 0]} receiveShadow castShadow>
          <meshStandardMaterial
            color={PALETTE.darkWood}
            roughness={0.9}
            metalness={0}
            emissive={floorEmissive}
            emissiveIntensity={fill}
          />
        </RoundedBox>
        {/* Back wall (min z) */}
        <RoundedBox args={[w, h, WALL]} radius={0.04} smoothness={2} position={[0, 0, -d / 2 + WALL / 2]} receiveShadow castShadow>
          {wall}
        </RoundedBox>
        {/* Side walls */}
        <RoundedBox args={[WALL, h, d]} radius={0.04} smoothness={2} position={[-w / 2 + WALL / 2, 0, 0]} receiveShadow castShadow>
          {wall}
        </RoundedBox>
        <RoundedBox args={[WALL, h, d]} radius={0.04} smoothness={2} position={[w / 2 - WALL / 2, 0, 0]} receiveShadow castShadow>
          {wall}
        </RoundedBox>
        {/* No Front_Face wall: the interior stays visible (Requirement 9.5). */}

        {/* Nameplate on the front edge (Requirements 9.12, 9.13) */}
        <Html position={[0, h / 2 + 0.4, d / 2]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div
            style={{
              fontFamily: FONT,
              fontSize: 14,
              lineHeight: 1.25,
              color: PALETTE.bone,
              background: PALETTE.panel,
              border: `1px solid ${PALETTE.line}`,
              borderLeft: `4px solid ${accent}`,
              borderRadius: 6,
              padding: "3px 8px",
              whiteSpace: "nowrap",
              userSelect: "none",
            }}
          >
            {label}
          </div>
        </Html>

        {hidden > 0 && (
          <Html position={[-w / 2 + 1, -h / 2 + 0.8, d / 2 - 0.3]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
            <div
              style={{
                fontFamily: FONT,
                fontSize: 13,
                lineHeight: 1.25,
                color: PALETTE.bone,
                background: PALETTE.darkWood,
                border: `1px solid ${PALETTE.line}`,
                borderRadius: 4,
                padding: "2px 6px",
                whiteSpace: "nowrap",
                userSelect: "none",
              }}
            >
              {`+${hidden} more files`}
            </div>
          </Html>
        )}

        {hasCobwebs(level) && <Cobwebs w={w} h={h} d={d} />}
      </group>

      {dustMoteCount(level) > 0 && (
        <DustMotes
          key={`${view.key}-${dustMoteCount(level)}`}
          seed={view.key}
          count={dustMoteCount(level)}
          box={box}
          reduced={reduced}
        />
      )}

      {hasDustSheets(level) && slots.length > 0 && <DustSheets key={`${view.key}-sheets-${slots.length}`} box={box} slots={slots} />}
    </group>
  );
}

/** Four corner cobwebs: two on the back wall, two on the side walls. */
function Cobwebs({ w, h, d }: { w: number; h: number; d: number }) {
  const geometry = useMemo(() => {
    const s = 0.9;
    const zb = -d / 2 + WALL + 0.01;
    const xl = -w / 2 + WALL + 0.01;
    const xr = w / 2 - WALL - 0.01;
    const top = h / 2 - 0.01;
    // Each triangle: corner, then a point along each of the two meeting edges.
    const tris = [
      [-w / 2 + WALL, top, zb, -w / 2 + WALL + s, top, zb, -w / 2 + WALL, top - s, zb],
      [w / 2 - WALL, top, zb, w / 2 - WALL - s, top, zb, w / 2 - WALL, top - s, zb],
      [xl, top, -d / 2 + WALL, xl, top, -d / 2 + WALL + s, xl, top - s, -d / 2 + WALL],
      [xr, top, -d / 2 + WALL, xr, top, -d / 2 + WALL + s, xr, top - s, -d / 2 + WALL],
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(tris.flat(), 3));
    return g;
  }, [w, h, d]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh geometry={geometry}>
      <meshBasicMaterial color={PALETTE.bone} transparent opacity={0.4} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
  );
}

/** One dust sheet over every File_Object slot, drawn as a single instanced mesh. */
function DustSheets({ box, slots }: { box: RoomView["box"]; slots: RoomView["slots"] }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const dummy = new THREE.Object3D();
    slots.forEach((s, i) => {
      const sh = s.height + 0.08;
      dummy.position.set(s.x + s.width / 2, box.y + sh / 2, s.z + s.depth / 2);
      dummy.rotation.set(0, s.rotationY, 0);
      dummy.scale.set(s.width + 0.1, sh, s.depth + 0.1);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [box, slots]);

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, slots.length]} castShadow frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#cfc8bb" roughness={0.95} metalness={0} />
    </instancedMesh>
  );
}
