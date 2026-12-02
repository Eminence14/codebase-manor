import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { PALETTE, dustMoteDrift, dustMotePositions, hashString, type Vec3 } from "./lighting";
import { flameFlicker } from "./wingMath";
import { makeGlowTexture } from "./World";

// Shared instanced pools: one geometry and material per pool, one draw call
// each (Requirement 9.6). Everything here is placed from ManorPlan data.

const BOOK_COLOURS = ["#6b2a22", "#3d4a33", "#4a3a5c", "#7a5a2e", "#2f4256", "#5a4a40"];

export interface BookShelfSpec {
  /** Slot minimum corner and size, plus the Floor base the shelf stands on. */
  x: number;
  z: number;
  width: number;
  depth: number;
  rotationY: number;
  height: number;
  baseY: number;
  key: string;
}

const BOOK_W = 0.1;
const BOOK_D = 0.55;
const SHELF_ROWS = 4;

/** Local-space (before rotation) book transforms for one shelf. */
function shelfBooks(s: BookShelfSpec): Array<{ x: number; y: number; h: number; w: number; c: number }> {
  const out: Array<{ x: number; y: number; h: number; w: number; c: number }> = [];
  const usableW = Math.max(0, s.width - 0.2);
  const rowH = Math.max(0.2, (s.height - 0.1) / SHELF_ROWS);
  const perRow = Math.max(1, Math.floor(usableW / (BOOK_W + 0.02)));
  let n = hashString(s.key);
  for (let r = 0; r < SHELF_ROWS; r++) {
    for (let i = 0; i < perRow; i++) {
      n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
      const h = rowH * (0.55 + (n % 100) / 260);
      out.push({
        x: -usableW / 2 + i * (BOOK_W + 0.02) + BOOK_W / 2,
        y: 0.05 + r * rowH + h / 2,
        h,
        w: BOOK_W,
        c: n % BOOK_COLOURS.length,
      });
    }
  }
  return out;
}

/** All books of every bookshelf in a single InstancedMesh with per-instance colour. */
export function BookInstances({ shelves }: { shelves: ReadonlyArray<BookShelfSpec> }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const total = useMemo(() => shelves.reduce((n, s) => n + shelfBooks(s).length, 0), [shelves]);

  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const dummy = new THREE.Object3D();
    const colour = new THREE.Color();
    let i = 0;
    for (const s of shelves) {
      const root = new THREE.Object3D();
      root.position.set(s.x + s.width / 2, s.baseY, s.z + s.depth / 2);
      root.rotation.y = s.rotationY;
      root.updateMatrix();
      for (const b of shelfBooks(s)) {
        dummy.position.set(b.x, b.y, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(b.w, b.h, BOOK_D * Math.min(1, s.depth / 0.8));
        dummy.updateMatrix();
        dummy.matrix.premultiply(root.matrix);
        m.setMatrixAt(i, dummy.matrix);
        m.setColorAt(i, colour.set(BOOK_COLOURS[b.c]));
        i++;
      }
    }
    m.count = i;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [shelves]);

  if (total === 0) return null;
  return (
    <instancedMesh
      key={total}
      ref={mesh}
      args={[undefined, undefined, total]}
      castShadow
      frustumCulled={false}
      name="books"
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.8} metalness={0} />
    </instancedMesh>
  );
}

/** Dust motes as one instanced mesh; fixed positions under Reduced_Motion. */
export function DustMotes({
  seed,
  count,
  box,
  reduced,
}: {
  seed: string;
  count: number;
  box: { x: number; y: number; z: number; width: number; height: number; depth: number };
  reduced: boolean;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const base = useMemo(() => dustMotePositions(seed, count, box), [seed, count, box]);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  // Static layout: initial placement and the pose held while Reduced_Motion is on.
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    base.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [base, dummy, reduced]);

  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m || reduced) return;
    const t = clock.elapsedTime;
    for (let i = 0; i < base.length; i++) {
      const o = dustMoteDrift(i, t);
      dummy.position.set(base[i].x + o.x, base[i].y + o.y, base[i].z + o.z);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, count]} frustumCulled={false}>
      <icosahedronGeometry args={[0.03, 0]} />
      <meshBasicMaterial color={PALETTE.bone} transparent opacity={0.55} depthWrite={false} />
    </instancedMesh>
  );
}

export interface FlameSpec {
  position: Vec3;
}

/** Flames are drawn brighter than 1.0 so that only they (and ghosts) pass the Bloom threshold. */
function glowing(hex: string, k: number): THREE.Color {
  return new THREE.Color(hex).multiplyScalar(k);
}
const OPEN_FLAME = glowing(PALETTE.flameGold, 1.15);
const LIT_FLAME = glowing(PALETTE.moss, 1.3);
const OPEN_GLOW = glowing(PALETTE.flameGold, 1);
const LIT_GLOW = glowing(PALETTE.moss, 1);
/** Flames are drawn about twice the size of a plain candle flame so they read from the Exterior_View. */
const FLAME_SCALE = 1.5;

/**
 * Coloured glow behind every flame: one camera-facing quad each, in one draw
 * call. The quad grows with camera distance so the colour (gold for open,
 * moss for lit) still reads from the Exterior_View, and shrinks indoors.
 */
function FlameGlow({
  flames,
  colour,
  lift,
  reduced,
  name,
}: {
  flames: ReadonlyArray<FlameSpec>;
  colour: THREE.Color;
  lift: number;
  reduced: boolean;
  name: string;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const texture = useMemo(
    () =>
      makeGlowTexture([
        [0, "rgba(255,255,255,1)"],
        [0.3, "rgba(255,255,255,0.8)"],
        [0.65, "rgba(255,255,255,0.3)"],
        [1, "rgba(255,255,255,0)"],
      ]),
    [],
  );
  useEffect(() => () => texture.dispose(), [texture]);
  useFrame(({ camera, clock }) => {
    const m = mesh.current;
    if (!m) return;
    flames.forEach((s, i) => {
      const dx = camera.position.x - s.position.x;
      const dy = camera.position.y - s.position.y;
      const dz = camera.position.z - s.position.z;
      const d = Math.hypot(dx, dy, dz);
      // Grows a little with distance so the colour still reads from outside, but stays
      // under the 0.5 Candle spacing so neighbouring gold and green halos do not merge.
      const size = Math.min(0.46, Math.max(0.36, d * 0.009)) * (reduced ? 1 : flameFlicker(i, clock.elapsedTime).scaleXZ);
      dummy.position.set(s.position.x, s.position.y + lift, s.position.z);
      dummy.quaternion.copy(camera.quaternion);
      dummy.scale.setScalar(size);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh
      key={`${name}${flames.length}`}
      ref={mesh}
      args={[undefined, undefined, flames.length]}
      frustumCulled={false}
      renderOrder={5}
      name={name}
    >
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial
        map={texture}
        color={colour}
        transparent
        opacity={0.85}
        depthWrite={false}
      />
    </instancedMesh>
  );
}

/** Teardrop outline for open flames (round tip at the bottom, point at the top). */
function teardropGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; // 0 bottom .. 1 tip
    const r = Math.sin(Math.PI * Math.pow(t, 0.7)) * 0.07 * (1 - t * 0.35);
    pts.push(new THREE.Vector2(Math.max(0, r), t * 0.24));
  }
  pts.push(new THREE.Vector2(0, 0.24));
  return new THREE.LatheGeometry(pts, 10);
}

function useDisposable<T extends THREE.BufferGeometry>(make: () => T): T {
  const g = useMemo(make, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => g.dispose(), [g]);
  return g;
}

/**
 * Open flames: Flame gold, teardrop shape, solid halo. Flicker only while
 * Reduced_Motion is off (Requirements 11.4, 13.3). The shape and halo differ
 * from lit flames so state does not rely on colour alone (Requirement 11.7).
 */
export function OpenFlames({ flames, reduced }: { flames: ReadonlyArray<FlameSpec>; reduced: boolean }) {
  const flame = useRef<THREE.InstancedMesh>(null);
  const halo = useRef<THREE.InstancedMesh>(null);
  const geometry = useDisposable(teardropGeometry);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const place = (t: number) => {
    const f = flame.current;
    const h = halo.current;
    if (!f || !h) return;
    flames.forEach((s, i) => {
      const k = reduced ? { scaleY: 1, scaleXZ: 1, sway: 0 } : flameFlicker(i, t);
      dummy.position.set(s.position.x + k.sway, s.position.y, s.position.z);
      dummy.scale.set(k.scaleXZ * FLAME_SCALE, k.scaleY * FLAME_SCALE, k.scaleXZ * FLAME_SCALE);
      dummy.updateMatrix();
      f.setMatrixAt(i, dummy.matrix);
      // The solid halo keeps its own size: scaled up, the halos of a full Alcove merge into one cloud.
      dummy.position.set(s.position.x, s.position.y + 0.1 * FLAME_SCALE, s.position.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      h.setMatrixAt(i, dummy.matrix);
    });
    f.instanceMatrix.needsUpdate = true;
    h.instanceMatrix.needsUpdate = true;
  };

  useLayoutEffect(() => place(0), [flames, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(({ clock }) => {
    if (!reduced) place(clock.elapsedTime);
  });

  if (flames.length === 0) return null;
  return (
    <group name="open-flames">
      <instancedMesh key={`f${flames.length}`} ref={flame} args={[geometry, undefined, flames.length]} frustumCulled={false}>
        <meshBasicMaterial color={OPEN_FLAME} />
      </instancedMesh>
      <instancedMesh key={`h${flames.length}`} ref={halo} args={[undefined, undefined, flames.length]} frustumCulled={false}>
        <sphereGeometry args={[0.17, 12, 8]} />
        <meshBasicMaterial color={OPEN_FLAME} transparent opacity={0.22} depthWrite={false} />
      </instancedMesh>
      <FlameGlow flames={flames} colour={OPEN_GLOW} lift={0.22 * FLAME_SCALE} reduced={reduced} name="open-glow" />
    </group>
  );
}

/** Lit flames: Moss, round flame, ring halo, steady (Requirements 11.5, 11.6). */
export function LitFlames({ flames }: { flames: ReadonlyArray<FlameSpec> }) {
  const flame = useRef<THREE.InstancedMesh>(null);
  const ring = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const f = flame.current;
    const r = ring.current;
    if (!f || !r) return;
    const dummy = new THREE.Object3D();
    flames.forEach((s, i) => {
      dummy.position.set(s.position.x, s.position.y + 0.08 * FLAME_SCALE, s.position.z);
      dummy.scale.set(FLAME_SCALE, FLAME_SCALE, FLAME_SCALE);
      // Rings stay at their own size, for the same reason as the open halos.
      dummy.updateMatrix();
      f.setMatrixAt(i, dummy.matrix);
      dummy.position.set(s.position.x, s.position.y + 0.1 * FLAME_SCALE, s.position.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      r.setMatrixAt(i, dummy.matrix);
    });
    f.instanceMatrix.needsUpdate = true;
    r.instanceMatrix.needsUpdate = true;
  }, [flames]);

  if (flames.length === 0) return null;
  return (
    <group name="lit-flames">
      <instancedMesh key={`f${flames.length}`} ref={flame} args={[undefined, undefined, flames.length]} frustumCulled={false}>
        <sphereGeometry args={[0.07, 12, 8]} />
        <meshBasicMaterial color={LIT_FLAME} />
      </instancedMesh>
      <instancedMesh key={`r${flames.length}`} ref={ring} args={[undefined, undefined, flames.length]} frustumCulled={false}>
        <torusGeometry args={[0.17, 0.015, 6, 20]} />
        <meshBasicMaterial color={LIT_FLAME} />
      </instancedMesh>
      <FlameGlow flames={flames} colour={LIT_GLOW} lift={0.1 * FLAME_SCALE} reduced name="lit-glow" />
    </group>
  );
}
