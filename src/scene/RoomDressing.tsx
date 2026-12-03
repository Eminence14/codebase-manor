import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { PALETTE, dustMoteCount, dustMotePositions, hasCobwebs, hasDustSheets } from "./lighting";
import { useQuality } from "./QualityContext";
import type { RoomView } from "./roomViews";
import { plainMaterial } from "./surfaceMaterial";

const WALL = 0.12;

/**
 * Every room's dust motes in one instanced mesh. The slow drift (the same
 * curve as `dustMoteDrift`) runs in the vertex shader from one time uniform,
 * so motion costs no per-frame CPU work or allocation. Under Reduced_Motion
 * the motes hold their base positions.
 */
function DustMotes({ views, reduced }: { views: ReadonlyArray<RoomView>; reduced: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const positions = useMemo(() => views.flatMap((v) => dustMotePositions(v.key, dustMoteCount(v.room?.dustLevel ?? "none"), v.box)), [views]);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uMotion: { value: 1 } }), []);
  const material = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ color: PALETTE.bone, transparent: true, opacity: 0.3, depthWrite: false });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime;
      shader.uniforms.uMotion = uniforms.uMotion;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uMotion;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float p = float(gl_InstanceID) * 1.7;
          transformed += uMotion * vec3(sin(uTime * 0.15 + p) * 0.15, sin(uTime * 0.11 + p * 1.3) * 0.1, cos(uTime * 0.13 + p * 0.7) * 0.15);`,
        );
    };
    m.customProgramCacheKey = () => "manor-dust-motes";
    return m;
  }, [uniforms]);
  useEffect(() => () => material.dispose(), [material]);
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const mat = new THREE.Matrix4();
    positions.forEach((p, i) => m.setMatrixAt(i, mat.makeTranslation(p.x, p.y, p.z)));
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [positions]);
  uniforms.uMotion.value = reduced ? 0 : 1;
  useFrame(({ clock }) => {
    if (!reduced) uniforms.uTime.value = clock.elapsedTime;
  });
  if (positions.length === 0) return null;
  return (
    <instancedMesh key={positions.length} ref={mesh} args={[undefined, material, positions.length]} raycast={() => null} name="dust-motes">
      <icosahedronGeometry args={[0.03, 0]} />
    </instancedMesh>
  );
}

/** A dust sheet over every File_Object slot in rooms at the dust-sheets level: one instanced mesh. */
function DustSheets({ views }: { views: ReadonlyArray<RoomView> }) {
  const q = useQuality();
  const mesh = useRef<THREE.InstancedMesh>(null);
  const sheets = useMemo(
    () => views.filter((v) => hasDustSheets(v.room?.dustLevel ?? "none")).flatMap((v) => v.slots.map((s) => ({ s, y: v.box.y }))),
    [views],
  );
  const material = useMemo(() => plainMaterial(q.material, "#8c867d"), [q.material]);
  useEffect(() => () => material.dispose(), [material]);
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const dummy = new THREE.Object3D();
    sheets.forEach(({ s, y }, i) => {
      const sh = s.height + 0.08;
      dummy.position.set(s.x + s.width / 2, y + sh / 2, s.z + s.depth / 2);
      dummy.rotation.set(0, s.rotationY, 0);
      dummy.scale.set(s.width + 0.1, sh, s.depth + 0.1);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [sheets]);
  if (sheets.length === 0) return null;
  return (
    <instancedMesh key={sheets.length} ref={mesh} args={[undefined, material, sheets.length]} receiveShadow name="dust-sheets">
      <boxGeometry args={[1, 1, 1]} />
    </instancedMesh>
  );
}

/** Corner cobwebs of every heavy-dust room, merged into one mesh. */
function Cobwebs({ views }: { views: ReadonlyArray<RoomView> }) {
  const geometry = useMemo(() => {
    const out: number[] = [];
    for (const v of views) {
      if (!hasCobwebs(v.room?.dustLevel ?? "none")) continue;
      const { x, y, z, width: w, height: h } = v.box;
      const s = 0.9;
      const zb = z + WALL + 0.01;
      const xl = x + WALL + 0.01;
      const xr = x + w - WALL - 0.01;
      const top = y + h - 0.01;
      out.push(
        x + WALL, top, zb, x + WALL + s, top, zb, x + WALL, top - s, zb,
        x + w - WALL, top, zb, x + w - WALL - s, top, zb, x + w - WALL, top - s, zb,
        xl, top, z + WALL, xl, top, z + WALL + s, xl, top - s, z + WALL,
        xr, top, z + WALL, xr, top, z + WALL + s, xr, top - s, z + WALL,
      );
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
    return g;
  }, [views]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  if (geometry.getAttribute("position").count === 0) return null;
  return (
    <mesh geometry={geometry} raycast={() => null} name="cobwebs">
      <meshBasicMaterial color={PALETTE.bone} transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
  );
}

/** The dust effects the HauntingModel asks for, for every room at once. */
export function RoomDressing({ views, reduced }: { views: ReadonlyArray<RoomView>; reduced: boolean }) {
  return (
    <group name="room-dressing">
      <DustMotes views={views} reduced={reduced} />
      <DustSheets views={views} />
      <Cobwebs views={views} />
    </group>
  );
}
