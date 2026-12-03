import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { PALETTE, hashString } from "./lighting";
import { Inspectable } from "./selection";
import { useQuality } from "./QualityContext";
import { makeGlowTexture } from "./World";

/** No part of a Ghost is ever more opaque than this (Requirement 11.2). */
export const GHOST_MAX_OPACITY = 0.6;

/** Emissive strength of the Wax red glow; high enough to pass the Bloom threshold. */
const GHOST_GLOW = 3.5;
/** Halo colour: Wax red above 1.0, so only it (with flames) passes the Bloom threshold. */
const GHOST_HALO = new THREE.Color(PALETTE.waxRed).multiplyScalar(1.8);

/** Bob height and drift radius, World_Units. Both stay inside a Room's margins. */
const BOB = 0.08;
const DRIFT = 0.15;

/** Bob and drift offset at time `t`; zero for Reduced_Motion (Requirement 13.2). */
export function ghostOffset(phase: number, t: number, reduced: boolean): { x: number; y: number; z: number } {
  if (reduced) return { x: 0, y: 0, z: 0 };
  return {
    x: Math.sin(t * 0.4 + phase) * DRIFT,
    y: Math.sin(t * 1.1 + phase * 1.3) * BOB,
    z: Math.cos(t * 0.35 + phase * 0.7) * DRIFT,
  };
}

function sheetGeometry(segments: number): THREE.LatheGeometry {
  // A sheet-shaped ghost: round head, wavy-hem skirt approximated by a flare.
  const pts: THREE.Vector2[] = [];
  const head = 0.22;
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.sin(a) * head, 0.55 + Math.cos(a) * head * 1.1));
  }
  pts.push(new THREE.Vector2(0.27, 0.35));
  pts.push(new THREE.Vector2(0.34, 0.1));
  pts.push(new THREE.Vector2(0.3, -0.05));
  pts.push(new THREE.Vector2(0.0, -0.05));
  return new THREE.LatheGeometry(pts, segments);
}

/**
 * One Ghost: translucent, with a Wax red glow, at its Placement position.
 * Bobs and drifts only while Reduced_Motion is off.
 */
export function Ghost({
  id,
  position,
  reduced,
  label,
}: {
  id: string;
  position: { x: number; y: number; z: number };
  reduced: boolean;
  /** First-person hover label, e.g. the file and its marker count. */
  label?: string;
}) {
  const glow = useMemo(
    () =>
      makeGlowTexture([
        [0, "rgba(255,255,255,0.9)"],
        [0.35, "rgba(255,255,255,0.35)"],
        [1, "rgba(255,255,255,0)"],
      ]),
    [],
  );
  useEffect(() => () => glow.dispose(), [glow]);
  const group = useRef<THREE.Group>(null);
  const q = useQuality();
  const segments = q.smoothness ? 16 : 10;
  const body = useMemo(() => sheetGeometry(segments), [segments]);
  useEffect(() => () => body.dispose(), [body]);
  const phase = useMemo(() => (hashString(id) % 628) / 100, [id]);

  useFrame(({ clock }) => {
    const g = group.current;
    if (!g) return;
    const o = ghostOffset(phase, clock.elapsedTime, reduced);
    g.position.set(position.x + o.x, position.y + o.y, position.z + o.z);
  });

  return (
    <group ref={group} name={`ghost-${id}`} position={[position.x, position.y, position.z]}>
      <Inspectable placementId={id} label={label} outline={{ centre: [0, 0.35, 0], size: [0.7, 0.85, 0.7] }}>
      {/* Wax red glow that reads from the Exterior_View, even in the darkest room */}
      <sprite position={[0, 0.45, 0]} scale={[1.4, 1.4, 1]} raycast={() => null} renderOrder={6}>
        <spriteMaterial map={glow} color={GHOST_HALO} transparent opacity={0.8} depthWrite={false} depthTest={false} blending={THREE.AdditiveBlending} />
      </sprite>
      {/* Sheet body, translucent */}
      <mesh geometry={body}>
        <meshStandardMaterial
          color={PALETTE.bone}
          emissive={PALETTE.waxRed}
          emissiveIntensity={GHOST_GLOW}
          transparent
          opacity={GHOST_MAX_OPACITY}
          roughness={0.9}
          metalness={0}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* Wax red glow halo */}
      <mesh position={[0, 0.3, 0]}>
        <sphereGeometry args={[0.5, segments, Math.round(segments * 0.75)]} />
        <meshBasicMaterial color={PALETTE.waxRed} transparent opacity={0.16} depthWrite={false} />
      </mesh>
      {/* Eyes */}
      <mesh position={[-0.08, 0.6, 0.2]}>
        <sphereGeometry args={[0.035, 8, 6]} />
        <meshBasicMaterial color={PALETTE.aubergine} transparent opacity={GHOST_MAX_OPACITY} />
      </mesh>
      <mesh position={[0.08, 0.6, 0.2]}>
        <sphereGeometry args={[0.035, 8, 6]} />
        <meshBasicMaterial color={PALETTE.aubergine} transparent opacity={GHOST_MAX_OPACITY} />
      </mesh>
      </Inspectable>
    </group>
  );
}
