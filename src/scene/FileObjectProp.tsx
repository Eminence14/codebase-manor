import { Component, Suspense, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { FileObjectKind } from "../core/types";
import { PALETTE } from "./lighting";
import type { FileView } from "./roomViews";
import { Inspectable } from "./selection";

// ---------------------------------------------------------------------------
// GLB status. A Prop_Model is optional: when `public/models/{kind}.glb` is
// missing or fails to parse, the primitive build is used and nothing is logged
// or shown (Requirement 9.7). The status is shared so the instanced books can
// step aside when a real bookshelf model is on screen.
// ---------------------------------------------------------------------------

type GlbStatus = "unknown" | "ok" | "failed";
const status = new Map<FileObjectKind, GlbStatus>();
const listeners = new Set<() => void>();

function setStatus(kind: FileObjectKind, next: GlbStatus): void {
  if (status.get(kind) === next) return;
  status.set(kind, next);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useGlbStatus(kind: FileObjectKind): GlbStatus {
  return useSyncExternalStore(
    subscribe,
    () => status.get(kind) ?? "unknown",
    () => "unknown",
  );
}

/** Test hook: forget what was learned about GLB files. */
export function resetGlbStatus(): void {
  status.clear();
  listeners.forEach((l) => l());
}

export function glbUrl(kind: FileObjectKind): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? "/";
  return `${base}models/${kind}.glb`;
}

/** Local Draco decoder (public/draco/), so the models load without the gstatic CDN. */
export function dracoPath(): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? "/";
  return `${base}draco/`;
}

class GlbBoundary extends Component<
  { kind: FileObjectKind; fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  componentDidCatch(): void {
    // Silent fallback: remember the failure, show the primitive build.
    setStatus(this.props.kind, "failed");
  }
  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

// ---------------------------------------------------------------------------
// Primitive builds
// ---------------------------------------------------------------------------

const WOOD = "#4a3225";
const WOOD_DARK = PALETTE.darkWood;
const BRASS = "#8a6a3a";

function Wood({ colour = WOOD }: { colour?: string }) {
  return <meshStandardMaterial color={colour} roughness={0.85} metalness={0} />;
}

/** Local space: origin at the footprint centre on the floor, size w x h x d. */
function Bookshelf({ w, h, d }: { w: number; h: number; d: number }) {
  const t = 0.05;
  const rows = 4;
  return (
    <group>
      <mesh position={[0, h / 2, -d / 2 + t / 2]} castShadow receiveShadow>
        <boxGeometry args={[w, h, t]} />
        <Wood colour={WOOD_DARK} />
      </mesh>
      <mesh position={[-w / 2 + t / 2, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[t, h, d]} />
        <Wood />
      </mesh>
      <mesh position={[w / 2 - t / 2, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[t, h, d]} />
        <Wood />
      </mesh>
      {Array.from({ length: rows + 1 }, (_, i) => (
        <mesh key={i} position={[0, 0.03 + (i * (h - 0.06)) / rows, 0]} castShadow receiveShadow>
          <boxGeometry args={[w - t, t, d]} />
          <Wood />
        </mesh>
      ))}
    </group>
  );
}

function Desk({ w, h, d }: { w: number; h: number; d: number }) {
  const top = 0.06;
  const leg = 0.07;
  const lx = w / 2 - leg / 2 - 0.02;
  const lz = d / 2 - leg / 2 - 0.02;
  return (
    <group>
      <mesh position={[0, h - top / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, top, d]} />
        <Wood />
      </mesh>
      {[
        [-lx, -lz],
        [lx, -lz],
        [-lx, lz],
        [lx, lz],
      ].map(([x, z], i) => (
        <mesh key={i} position={[x, (h - top) / 2, z]} castShadow>
          <boxGeometry args={[leg, h - top, leg]} />
          <Wood colour={WOOD_DARK} />
        </mesh>
      ))}
      <mesh position={[w / 4, h - top - 0.12, 0]} castShadow>
        <boxGeometry args={[w / 2.4, 0.2, d - 0.08]} />
        <Wood colour={WOOD_DARK} />
      </mesh>
    </group>
  );
}

function Chest({ w, h, d }: { w: number; h: number; d: number }) {
  const body = h * 0.62;
  const lidR = Math.min(d / 2, (h - body) * 1.4);
  return (
    <group>
      <mesh position={[0, body / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, body, d]} />
        <Wood />
      </mesh>
      <mesh position={[0, body, 0]} rotation={[0, 0, Math.PI / 2]} scale={[1, 1, d / (2 * lidR)]} castShadow>
        <cylinderGeometry args={[lidR, lidR, w, 16, 1, false, 0, Math.PI]} />
        <Wood colour={WOOD_DARK} />
      </mesh>
      {[-0.3, 0.3].map((f) => (
        <mesh key={f} position={[f * w, body / 2 + 0.01, 0]}>
          <boxGeometry args={[0.06, body + 0.02, d + 0.02]} />
          <meshStandardMaterial color={BRASS} roughness={0.5} metalness={0.4} />
        </mesh>
      ))}
    </group>
  );
}

function Primitive({ kind, w, h, d }: { kind: FileObjectKind; w: number; h: number; d: number }) {
  if (kind === "desk") return <Desk w={w} h={h} d={d} />;
  if (kind === "chest") return <Chest w={w} h={h} d={d} />;
  return <Bookshelf w={w} h={h} d={d} />;
}

// ---------------------------------------------------------------------------
// Optional GLB Prop_Model
// ---------------------------------------------------------------------------

function GlbModel({ kind, w, h, d }: { kind: FileObjectKind; w: number; h: number; d: number }) {
  const gltf = useGLTF(glbUrl(kind), dracoPath());
  const model = useMemo(() => {
    const root = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    if (!Number.isFinite(size.x + size.y + size.z) || size.x <= 0 || size.y <= 0 || size.z <= 0) {
      throw new Error("empty model");
    }
    const s = Math.min(w / size.x, h / size.y, d / size.z);
    root.scale.setScalar(s);
    const fitted = new THREE.Box3().setFromObject(root);
    const centre = fitted.getCenter(new THREE.Vector3());
    root.position.set(-centre.x, -fitted.min.y, -centre.z);
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    const holder = new THREE.Group();
    holder.add(root);
    return holder;
  }, [gltf, w, h, d]);

  useEffect(() => {
    setStatus(kind, "ok");
  }, [kind]);

  return <primitive object={model} />;
}

/**
 * One File_Object: primitive build, or the GLB from `public/models/{kind}.glb`
 * when it loads. Absence or a parse failure falls back silently.
 */
export function FileObjectProp({ view }: { view: FileView }) {
  const { slot, kind, baseY } = view;
  const known = useGlbStatus(kind);
  // GLB axes: the slot's width runs along local x, depth along local z.
  const w = slot.width;
  const d = slot.depth;
  const h = slot.height;
  const fallback = <Primitive kind={kind} w={w} h={h} d={d} />;

  return (
    <group
      name={`file-${view.id}`}
      position={[slot.x + w / 2, baseY, slot.z + d / 2]}
      rotation={[0, slot.rotationY, 0]}
    >
      <Inspectable placementId={view.id} label={view.path} outline={{ centre: [0, h / 2, 0], size: [w, h, d] }}>
        {known === "failed" ? (
          fallback
        ) : (
          <GlbBoundary kind={kind} fallback={fallback}>
            <Suspense fallback={fallback}>
              <GlbModel kind={kind} w={w} h={h} d={d} />
            </Suspense>
          </GlbBoundary>
        )}
      </Inspectable>
    </group>
  );
}
