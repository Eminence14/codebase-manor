import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Html, RoundedBox } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  PALETTE,
  dustMoteCount,
  fillTint,
  hasCobwebs,
  hasDustSheets,
  roomFill,
  wallColour,
  NEUTRAL_TINT,
} from "./lighting";
import { useFirstPerson } from "./selection";
import { DustMotes } from "./InstancedProps";
import type { RoomView } from "./roomViews";
import { useReducedMotion } from "./useReducedMotion";

const WALL = 0.12; // wall thickness, World_Units
const FLOOR = 0.15; // floor slab thickness
const FONT = "Inter, system-ui, sans-serif";

/** Emissive strength of walls and floor at full fill. Small: fill reads as ambient bounce, not glow. */
const WALL_GLOW = 0.32;
const FLOOR_GLOW = 0.4;

/**
 * One Room_Box or the Hall_Box: walls on every side except the Front_Face
 * (max z), a floor, one nameplate, and the dust effects the HauntingModel
 * asks for. Fill is the Room's readable fill (a floor plus its Light_Level
 * share) applied as emissive fill on the Room's own surfaces, so the scene
 * keeps a fixed number of real lights (Requirement 19.6). Fresh rooms read
 * warm, Stale and Ancient rooms cold and dimmer, and none goes black.
 */
export function Room({ view }: { view: RoomView }) {
  const { box, room, label, problem, slots } = view;
  const reduced = useReducedMotion();
  const firstPerson = useFirstPerson();

  const fill = room ? roomFill(room.lightLevel) : roomFill(0.4);
  const tint = room ? fillTint(room.tier) : NEUTRAL_TINT;
  const wallBase = wallColour(room ? room.tier : null);

  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const cz = box.z + box.depth / 2;
  const { width: w, height: h, depth: d } = box;

  const wall = (
    <meshStandardMaterial
      color={wallBase}
      roughness={0.85}
      metalness={0}
      emissive={tint}
      emissiveIntensity={fill * WALL_GLOW}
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
            emissive={tint}
            emissiveIntensity={fill * FLOOR_GLOW * 0.25}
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

        {hasCobwebs(level) && <Cobwebs w={w} h={h} d={d} />}
      </group>

      {/* One nameplate per room, on its top front edge; hidden in the First_Person_View. */}
      {!firstPerson && (
        <Nameplate
          name={label}
          extra={hidden > 0 ? `+${hidden} more` : null}
          accent={accent}
          left={[box.x + 0.1, box.y + h, box.z + d]}
          right={[box.x + w - 0.1, box.y + h, box.z + d]}
        />
      )}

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

/** Every mounted nameplate, so one layout pass can keep them apart. */
const plates = new Set<HTMLDivElement>();
let plateFrame = 0;

/**
 * Safety net for nameplates that meet by perspective (for example a set-back
 * wing beside an upper room): a few times a second, push any nameplate that
 * overlaps one above it down until it clears. Rendered once per scene.
 */
export function NameplateLayout() {
  useFrame(() => {
    if (++plateFrame % 10 !== 0 || plates.size < 2) return;
    const els = [...plates].filter((e) => e.style.visibility !== "hidden");
    for (const e of els) e.style.transform = "";
    const rects = els.map((e) => ({ e, r: e.getBoundingClientRect() })).sort((p, q) => p.r.top - q.r.top);
    const placed: Array<{ left: number; right: number; top: number; bottom: number }> = [];
    for (const { e, r } of rects) {
      let top = r.top;
      for (let pass = 0; pass < 8; pass++) {
        const hit = placed.find((p) => r.left < p.right && p.left < r.right && top < p.bottom && p.top < top + r.height);
        if (!hit) break;
        top = hit.bottom + 2;
      }
      if (top !== r.top) e.style.transform = `translateY(${Math.ceil(top - r.top)}px)`;
      placed.push({ left: r.left, right: r.right, top, bottom: top + r.height });
    }
  });
  return null;
}

/** Height of the nameplate above the room's top edge, in the open band below the next floor slab. */
const PLATE_LIFT = 0.38;

/**
 * A room nameplate: name, then the folded hidden count ("src, then +3 more").
 * Centred on the room's top front edge and never wider than that edge on
 * screen, so neighbouring nameplates cannot overlap. A long name is cut with
 * an ellipsis; the count always shows.
 */
export function Nameplate({
  name,
  extra,
  accent,
  left,
  right,
}: {
  name: string;
  extra: string | null;
  accent: string;
  left: [number, number, number];
  right: [number, number, number];
}) {
  const el = useRef<HTMLDivElement>(null);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const a = useMemo(() => new THREE.Vector3(), []);
  const b = useMemo(() => new THREE.Vector3(), []);
  const last = useRef(-1);
  // Html renders its children in its own root, so the element appears after mount:
  // register it from the frame loop, and drop it on unmount.
  const registered = useRef<HTMLDivElement | null>(null);
  useEffect(
    () => () => {
      if (registered.current) plates.delete(registered.current);
    },
    [],
  );

  useFrame(() => {
    const div = el.current;
    if (!div) return;
    if (registered.current !== div) {
      if (registered.current) plates.delete(registered.current);
      registered.current = div;
      plates.add(div);
    }
    a.set(left[0], left[1], left[2]).project(camera);
    b.set(right[0], right[1], right[2]).project(camera);
    const px = Math.floor((Math.abs(a.x - b.x) / 2) * size.width) - 6;
    if (px !== last.current) {
      last.current = px;
      div.style.maxWidth = `${Math.max(36, px)}px`;
      div.style.visibility = px < 36 || a.z > 1 || b.z > 1 ? "hidden" : "visible";
    }
  });

  const centre: [number, number, number] = [(left[0] + right[0]) / 2, left[1] + PLATE_LIFT, (left[2] + right[2]) / 2];
  return (
    <Html position={centre} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
      <div
        ref={el}
        title={extra ? `${name} \u00b7 ${extra}` : name}
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "baseline",
          columnGap: 4,
          boxSizing: "border-box",
          fontFamily: FONT,
          fontSize: 13,
          lineHeight: 1.2,
          color: PALETTE.bone,
          background: PALETTE.panel,
          border: `1px solid ${PALETTE.line}`,
          borderLeft: `4px solid ${accent}`,
          borderRadius: 6,
          padding: "2px 6px",
          whiteSpace: "nowrap",
          userSelect: "none",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, maxWidth: "100%" }}>{name}</span>
        {extra && <span style={{ flexShrink: 0, opacity: 0.85 }}>{`\u00b7 ${extra}`}</span>}
      </div>
    </Html>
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
      <meshStandardMaterial color="#8c867d" roughness={0.95} metalness={0} />
    </instancedMesh>
  );
}
