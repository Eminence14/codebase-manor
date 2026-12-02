import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Alcove, Box, Door, ManorPlan, Placement } from "../core/types";
import { LitFlames, OpenFlames, type FlameSpec } from "./InstancedProps";
import { NEUTRAL_TINT, PALETTE, ROOM_MIN_FILL } from "./lighting";
import { Nameplate } from "./Room";
import { roomHasProblem } from "./roomViews";
import { Inspectable, useFirstPerson } from "./selection";
import { wallFacingRotation, wallSideFor } from "./wingMath";

const WALL = 0.12;
const FLOOR = 0.15;
const DOOR_HEIGHT = 2.2;

/** Open and lit flame positions, read from Candle placements and the model. */
export function flameSpecs(plan: ManorPlan): { open: FlameSpec[]; lit: FlameSpec[]; all: FlameSpec[] } {
  const wing = plan.hauntingModel.specWing;
  const open: FlameSpec[] = [];
  const lit: FlameSpec[] = [];
  const all: FlameSpec[] = [];
  if (wing.kind !== "lit") return { open, lit, all };
  const state = new Map<string, "lit" | "open">();
  for (const a of wing.alcoves) for (const c of a.candles) state.set(c.subjectId, c.state);
  for (const p of plan.placements) {
    if (p.kind !== "candle" || !p.position || !p.subjectId) continue;
    const s = state.get(p.subjectId);
    if (!s) continue;
    const spec = { position: p.position };
    all.push(spec);
    (s === "open" ? open : lit).push(spec);
  }
  return { open, lit, all };
}

/** The Wing_Box shell: floor, back (min z), +x and Door-side walls (Door gap left open). The front (max z) is the open cutaway. */
function WingShell({ box, door }: { box: Box; door: Door | undefined }) {
  const { x, y, z, width: w, height: h, depth: d } = box;
  // The wing has no staleness of its own: it keeps the minimum readable fill, and its Candles do the rest.
  const wallMat = (
    <meshStandardMaterial color={PALETTE.dustyGrey} roughness={0.85} metalness={0} emissive={NEUTRAL_TINT} emissiveIntensity={ROOM_MIN_FILL * 0.32} />
  );
  const doorZ = door ? door.position.z : z + d / 2;
  const half = (door ? door.width : 1.2) / 2;
  const lo = Math.max(z, doorZ - half);
  const hi = Math.min(z + d, doorZ + half);
  return (
    <group name="wing-shell">
      <mesh position={[x + w / 2, y + FLOOR / 2, z + d / 2]} receiveShadow>
        <boxGeometry args={[w, FLOOR, d]} />
        <meshStandardMaterial color={PALETTE.darkWood} roughness={0.9} metalness={0} />
      </mesh>
      <mesh position={[x + w - WALL / 2, y + h / 2, z + d / 2]} castShadow receiveShadow>
        <boxGeometry args={[WALL, h, d]} />
        {wallMat}
      </mesh>
      <mesh position={[x + w / 2, y + h / 2, z + WALL / 2]} castShadow receiveShadow>
        <boxGeometry args={[w, h, WALL]} />
        {wallMat}
      </mesh>
      {/* Door wall (min x): two segments beside the Door and a lintel above it */}
      {lo > z && (
        <mesh position={[x + WALL / 2, y + h / 2, (z + lo) / 2]} castShadow receiveShadow>
          <boxGeometry args={[WALL, h, lo - z]} />
          {wallMat}
        </mesh>
      )}
      {hi < z + d && (
        <mesh position={[x + WALL / 2, y + h / 2, (hi + z + d) / 2]} castShadow receiveShadow>
          <boxGeometry args={[WALL, h, z + d - hi]} />
          {wallMat}
        </mesh>
      )}
      {h > DOOR_HEIGHT && (
        <mesh position={[x + WALL / 2, y + (DOOR_HEIGHT + h) / 2, (lo + hi) / 2]} castShadow>
          <boxGeometry args={[WALL, h - DOOR_HEIGHT, hi - lo]} />
          {wallMat}
        </mesh>
      )}
    </group>
  );
}

/** Dark panel and crossed board strips over the Wing Door (Requirement 11.8). */
function BoardedDoor({ box, door }: { box: Box; door: Door }) {
  const hw = door.width / 2;
  const strips = [0.45, 1.1, 1.75];
  return (
    <group name="boarded-door" position={[box.x + 0.02, box.y, door.position.z]}>
      <mesh position={[0.02, DOOR_HEIGHT / 2, 0]}>
        <boxGeometry args={[0.06, DOOR_HEIGHT, door.width]} />
        <meshStandardMaterial color="#120d0f" roughness={1} metalness={0} />
      </mesh>
      {strips.map((sy, i) => (
        <mesh
          key={sy}
          position={[-0.04, sy, 0]}
          rotation={[(i % 2 === 0 ? 1 : -1) * 0.12, 0, 0]}
          castShadow
        >
          <boxGeometry args={[0.07, 0.22, door.width + 0.5]} />
          <meshStandardMaterial color="#5a3d2b" roughness={0.9} metalness={0} />
        </mesh>
      ))}
      {strips.flatMap((sy) =>
        [-hw + 0.1, hw - 0.1].map((nz) => (
          <mesh key={`${sy}:${nz}`} position={[-0.09, sy, nz]}>
            <sphereGeometry args={[0.03, 6, 4]} />
            <meshStandardMaterial color="#a08a5a" roughness={0.5} metalness={0.5} />
          </mesh>
        )),
      )}
    </group>
  );
}

function AlcoveView({ placement, alcove }: { placement: Placement; alcove: Alcove | undefined }) {
  const box = placement.box;
  if (!box) return null;
  const unlit = alcove?.state === "unlit";
  const label = alcove ? `${alcove.specName} \u00b7 ${alcove.done} of ${alcove.total} tasks done` : undefined;
  return (
    <group name={`alcove-${placement.id}`}>
      {/* Plinth the Candles stand on */}
      <Inspectable
        placementId={placement.id}
        label={label}
        outline={{
          centre: [box.x + box.width / 2, box.y + 0.25, box.z + box.depth / 2],
          size: [box.width - 0.5, 0.5, box.depth - 0.5],
        }}
      >
        <mesh position={[box.x + box.width / 2, box.y + 0.25, box.z + box.depth / 2]} castShadow receiveShadow>
          <boxGeometry args={[box.width - 0.5, 0.5, box.depth - 0.5]} />
          <meshStandardMaterial color={unlit ? PALETTE.dustyGrey : "#4a3225"} roughness={0.85} metalness={0} />
        </mesh>
      </Inspectable>
    </group>
  );
}

/** One candle body per Candle, as a single instanced mesh. */
function CandleWax({ positions }: { positions: ReadonlyArray<FlameSpec> }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const dummy = new THREE.Object3D();
    positions.forEach((s, i) => {
      dummy.position.set(s.position.x, s.position.y - 0.14, s.position.z);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [positions]);
  if (positions.length === 0) return null;
  return (
    <instancedMesh key={positions.length} ref={mesh} args={[undefined, undefined, positions.length]} castShadow frustumCulled={false}>
      <cylinderGeometry args={[0.05, 0.055, 0.28, 10]} />
      <meshStandardMaterial color="#8f877b" roughness={0.8} metalness={0} />
    </instancedMesh>
  );
}

function PortraitView({ position, rotationY }: { position: { x: number; y: number; z: number }; rotationY: number }) {
  return (
    <group position={[position.x, position.y, position.z]} rotation={[0, rotationY, 0]}>
      <mesh castShadow>
        <boxGeometry args={[0.8, 1.0, 0.06]} />
        <meshStandardMaterial color="#5a3d2b" roughness={0.6} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0, 0.035]}>
        <planeGeometry args={[0.64, 0.84]} />
        <meshStandardMaterial color="#2c3a3a" roughness={0.9} metalness={0} />
      </mesh>
      <mesh position={[0, 0.12, 0.04]}>
        <circleGeometry args={[0.14, 16]} />
        <meshStandardMaterial color={PALETTE.bone} roughness={0.9} metalness={0} />
      </mesh>
      <mesh position={[0, -0.2, 0.04]}>
        <circleGeometry args={[0.25, 16, 0, Math.PI]} />
        <meshStandardMaterial color={PALETTE.bone} roughness={0.9} metalness={0} />
      </mesh>
    </group>
  );
}

function ClockView({ position, rotationY }: { position: { x: number; y: number; z: number }; rotationY: number }) {
  return (
    <group position={[position.x, position.y, position.z]} rotation={[0, rotationY, 0]}>
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.32, 0.32, 0.08, 24]} />
        <meshStandardMaterial color="#5a3d2b" roughness={0.6} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0, 0.045]}>
        <circleGeometry args={[0.27, 24]} />
        <meshStandardMaterial color={PALETTE.bone} roughness={0.9} metalness={0} />
      </mesh>
      <mesh position={[0, 0.07, 0.055]}>
        <boxGeometry args={[0.025, 0.16, 0.01]} />
        <meshBasicMaterial color={PALETTE.aubergine} />
      </mesh>
      <mesh position={[0.06, 0, 0.055]}>
        <boxGeometry args={[0.12, 0.025, 0.01]} />
        <meshBasicMaterial color={PALETTE.aubergine} />
      </mesh>
    </group>
  );
}

/**
 * The Spec Wing: Wing_Box shell, Alcoves with Candles, Portraits and Clocks
 * when lit, or a boarded Door when not. Every fact comes from the ManorPlan.
 */
export function SpecWing({ plan, reduced }: { plan: ManorPlan; reduced: boolean }) {
  const model = plan.hauntingModel;
  const wing = model.specWing;
  const box = plan.wingBox;
  const door = plan.doors.find((d) => d.roomId === box.id);
  const flames = useMemo(() => flameSpecs(plan), [plan]);
  const firstPerson = useFirstPerson();
  const hiddenTasks = wing.kind === "lit" ? wing.alcoves.reduce((n, a) => n + a.hiddenTaskCount, 0) : 0;

  const alcoves = useMemo(() => {
    const byId = new Map<string, Alcove>();
    if (wing.kind === "lit") for (const a of wing.alcoves) byId.set(a.subjectId, a);
    return plan.placements.filter((p) => p.kind === "alcove").map((p) => ({ p, a: byId.get(p.subjectId ?? "") }));
  }, [plan, wing]);

  const wall = useMemo(() => {
    const out: Array<{ p: Placement; rotationY: number }> = [];
    for (const p of plan.placements) {
      if ((p.kind === "portrait" || p.kind === "clock") && p.position) {
        out.push({ p, rotationY: wallFacingRotation(wallSideFor(p.position, box)) });
      }
    }
    return out;
  }, [plan, box]);

  return (
    <group name="spec-wing">
      <WingShell box={box} door={door} />
      {!firstPerson && (
        <Nameplate
          name={wing.kind === "lit" ? "Spec Wing" : "Boarded wing"}
          extra={hiddenTasks > 0 ? `+${hiddenTasks} more tasks` : null}
          accent={wing.kind === "boarded" && roomHasProblem(model, "boarded-wing") ? PALETTE.waxRed : PALETTE.bone}
          left={[box.x + 0.1, box.y + box.height, box.z + box.depth]}
          right={[box.x + box.width - 0.1, box.y + box.height, box.z + box.depth]}
        />
      )}
      {wing.kind === "boarded" && door && <BoardedDoor box={box} door={door} />}
      {wing.kind === "lit" && (
        <>
          {alcoves.map(({ p, a }) => (
            <AlcoveView key={p.id} placement={p} alcove={a} />
          ))}
          <CandleWax positions={flames.all} />
          <OpenFlames flames={flames.open} reduced={reduced} />
          <LitFlames flames={flames.lit} />
          {wall.map(({ p, rotationY }) =>
            p.kind === "portrait" ? (
              <PortraitView key={p.id} position={p.position!} rotationY={rotationY} />
            ) : (
              <ClockView key={p.id} position={p.position!} rotationY={rotationY} />
            ),
          )}
        </>
      )}
    </group>
  );
}
