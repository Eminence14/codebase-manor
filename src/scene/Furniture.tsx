import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { FileObjectKind } from "../core/types";
import { furnitureParts, TONES } from "./furnitureParts";
import { useQuality } from "./QualityContext";
import type { FileView } from "./roomViews";
import { HoverLabel, SelectionOutline, useInstancedSelection, useSelection } from "./selection";
import { surfaceMaterial } from "./surfaceMaterial";
import { makeGlowTexture } from "./World";

// ---------------------------------------------------------------------------
// GLB status. A Prop_Model is optional: when `public/models/{kind}.glb` is
// missing or fails to parse, the primitive build is used and nothing is logged
// or shown (Requirement 9.7). Shared so the instanced books step aside when a
// real bookshelf model is on screen.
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
  return useSyncExternalStore(subscribe, () => status.get(kind) ?? "unknown", () => "unknown");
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

class GlbBoundary extends Component<{ kind: FileObjectKind; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  componentDidCatch(): void {
    setStatus(this.props.kind, "failed"); // silent fallback to the primitive build
  }
  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

/** Grime (0 clean .. 1 grimy) of the room each File_Object stands in, by Box id. */
export type GrimeByBox = ReadonlyMap<string, number>;

const scratch = {
  slot: new THREE.Matrix4(),
  part: new THREE.Matrix4(),
  out: new THREE.Matrix4(),
  q: new THREE.Quaternion(),
  axis: new THREE.Vector3(0, 1, 0),
  p: new THREE.Vector3(),
  s: new THREE.Vector3(),
  colour: new THREE.Color(),
};

function slotMatrix(f: FileView, target: THREE.Matrix4): THREE.Matrix4 {
  const { slot, baseY } = f;
  scratch.q.setFromAxisAngle(scratch.axis, slot.rotationY);
  return target.compose(scratch.p.set(slot.x + slot.width / 2, baseY, slot.z + slot.depth / 2), scratch.q, scratch.s.set(1, 1, 1));
}

/** Outline and first-person label for the hovered, focused or aimed-at File_Object. */
function FileHighlight({ files, hovered }: { files: ReadonlyArray<FileView>; hovered: string | null }) {
  const { focusedId, firstPerson, crosshairId } = useSelection();
  const show = new Set([hovered, focusedId].filter(Boolean) as string[]);
  const labelled = firstPerson ? hovered ?? crosshairId ?? null : null;
  if (labelled) show.add(labelled);
  return (
    <>
      {files
        .filter((f) => show.has(f.id))
        .map((f) => {
          const { width: w, height: h, depth: d } = f.slot;
          return (
            <group key={f.id} position={[f.slot.x + w / 2, f.baseY, f.slot.z + d / 2]} rotation={[0, f.slot.rotationY, 0]}>
              {(f.id === hovered || f.id === focusedId) && <SelectionOutline centre={[0, h / 2, 0]} size={[w, h, d]} />}
              {f.id === labelled && <HoverLabel text={f.path} position={[0, h + 0.25, 0]} />}
            </group>
          );
        })}
    </>
  );
}

/** Every part of every primitive-built File_Object as instances of one unit box: one draw call. */
function PrimitiveFurniture({ files, grime }: { files: ReadonlyArray<FileView>; grime: GrimeByBox }) {
  const q = useQuality();
  const mesh = useRef<THREE.InstancedMesh>(null);
  const layout = useMemo(() => {
    const items: Array<{ file: FileView; part: ReturnType<typeof furnitureParts>[number] }> = [];
    for (const f of files) for (const part of furnitureParts(f.kind, f.slot.width, f.slot.height, f.slot.depth)) items.push({ file: f, part });
    return items;
  }, [files]);
  const ids = useMemo(() => layout.map((i) => i.file.id), [layout]);
  const { hovered, handlers } = useInstancedSelection(ids);
  const geometry = useMemo(() => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    g.setAttribute("aGrime", new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, layout.length)), 1));
    return g;
  }, [layout.length]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useMemo(
    () => surfaceMaterial({ kind: "wood", material: q.material, colour: "#ffffff", textureSize: q.textureSize, anisotropy: q.anisotropy, bumpScale: 0.4 }),
    [q.material, q.textureSize, q.anisotropy],
  );

  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const grimeAttr = geometry.getAttribute("aGrime") as THREE.InstancedBufferAttribute;
    let lastFile: FileView | null = null;
    layout.forEach(({ file, part }, i) => {
      if (file !== lastFile) {
        slotMatrix(file, scratch.slot);
        lastFile = file;
      }
      scratch.part.compose(scratch.p.set(part.x, part.y, part.z), scratch.q.identity(), scratch.s.set(part.w, part.h, part.d));
      m.setMatrixAt(i, scratch.out.multiplyMatrices(scratch.slot, scratch.part));
      m.setColorAt(i, scratch.colour.set(TONES[part.tone]));
      grimeAttr.setX(i, file.boxId ? grime.get(file.boxId) ?? 0 : 0);
    });
    m.count = layout.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    grimeAttr.needsUpdate = true;
    m.computeBoundingSphere();
    m.userData.instanceIds = ids;
  }, [layout, ids, grime, geometry]);

  if (layout.length === 0) return null;
  return (
    <>
      <instancedMesh key={layout.length} ref={mesh} args={[geometry, material, layout.length]} receiveShadow name="furniture" {...handlers} />
      <FileHighlight files={files} hovered={hovered} />
    </>
  );
}

/** One instanced mesh per sub-mesh of a GLB Prop_Model, fitted into each File_Object's slot. */
function GlbFurniture({ kind, files, grime }: { kind: FileObjectKind; files: ReadonlyArray<FileView>; grime: GrimeByBox }) {
  const gltf = useGLTF(glbUrl(kind), dracoPath());
  const parts = useMemo(() => {
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    if (!Number.isFinite(size.x + size.y + size.z) || size.x <= 0 || size.y <= 0 || size.z <= 0) throw new Error("empty model");
    const centre = box.getCenter(new THREE.Vector3());
    const out: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }> = [];
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Bake the mesh's place in the model, then move the model's footprint centre to the origin, on the floor.
      const g = mesh.geometry.clone();
      g.applyMatrix4(mesh.matrixWorld);
      g.translate(-centre.x, -box.min.y, -centre.z);
      g.setAttribute("aGrime", new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, files.length)), 1));
      const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const m = src.clone() as THREE.MeshStandardMaterial;
      if ("roughness" in m) m.roughness = Math.max(0.85, m.roughness ?? 1);
      if ("metalness" in m) m.metalness = 0;
      out.push({ geometry: g, material: m });
    });
    return { out, size };
  }, [gltf, files.length]);
  useEffect(() => () => parts.out.forEach((p) => (p.geometry.dispose(), p.material.dispose())), [parts]);
  useEffect(() => setStatus(kind, "ok"), [kind]);
  const ids = useMemo(() => files.map((f) => f.id), [files]);
  const { hovered, handlers } = useInstancedSelection(ids);
  const meshes = useRef<Array<THREE.InstancedMesh | null>>([]);

  useLayoutEffect(() => {
    const { size } = parts;
    meshes.current.forEach((m, k) => {
      if (!m) return;
      const grimeAttr = parts.out[k].geometry.getAttribute("aGrime") as THREE.InstancedBufferAttribute;
      files.forEach((f, i) => {
        const s = Math.min(f.slot.width / size.x, f.slot.height / size.y, f.slot.depth / size.z);
        slotMatrix(f, scratch.slot);
        scratch.part.makeScale(s, s, s);
        m.setMatrixAt(i, scratch.out.multiplyMatrices(scratch.slot, scratch.part));
        grimeAttr.setX(i, f.boxId ? grime.get(f.boxId) ?? 0 : 0);
      });
      m.count = files.length;
      m.instanceMatrix.needsUpdate = true;
      grimeAttr.needsUpdate = true;
      m.computeBoundingSphere();
      m.userData.instanceIds = ids;
    });
  }, [parts, files, ids, grime]);

  return (
    <>
      {parts.out.map((p, k) => (
        <instancedMesh
          key={`${kind}-${k}-${files.length}`}
          ref={(m) => {
            meshes.current[k] = m;
          }}
          args={[p.geometry, p.material, files.length]}
          receiveShadow
          name={`furniture-${kind}`}
          {...handlers}
        />
      ))}
      <FileHighlight files={files} hovered={hovered} />
    </>
  );
}

/**
 * Soft dark patch on the floor under every File_Object: contact darkening,
 * and the only grounding on the low tier where there are no shadows. One draw call.
 */
function ContactPatches({ files }: { files: ReadonlyArray<FileView> }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const texture = useMemo(
    () => makeGlowTexture([[0, "rgba(0,0,0,0.85)"], [0.55, "rgba(0,0,0,0.55)"], [1, "rgba(0,0,0,0)"]]),
    [],
  );
  useEffect(() => () => texture.dispose(), [texture]);
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    files.forEach((f, i) => {
      slotMatrix(f, scratch.slot);
      scratch.part.compose(scratch.p.set(0, 0.156, 0), scratch.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), scratch.s.set(f.slot.width + 0.45, f.slot.depth + 0.45, 1));
      m.setMatrixAt(i, scratch.out.multiplyMatrices(scratch.slot, scratch.part));
    });
    m.count = files.length;
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [files]);
  if (files.length === 0) return null;
  return (
    <instancedMesh key={files.length} ref={mesh} args={[undefined, undefined, files.length]} raycast={() => null} renderOrder={1} name="contact-patches">
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={texture} transparent opacity={0.6} depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
    </instancedMesh>
  );
}

/**
 * Every File_Object of the plan. Primitive builds are instanced together; on
 * the high tier each kind with a GLB Prop_Model uses that model instead.
 */
export function Furniture({ files, grime }: { files: ReadonlyArray<FileView>; grime: GrimeByBox }) {
  const q = useQuality();
  const shelf = useGlbStatus("bookshelf");
  const desk = useGlbStatus("desk");
  const chest = useGlbStatus("chest");
  const known: Record<FileObjectKind, GlbStatus> = { bookshelf: shelf, desk, chest };
  const byKind = useMemo(() => {
    const m: Record<FileObjectKind, FileView[]> = { bookshelf: [], desk: [], chest: [] };
    for (const f of files) m[f.kind].push(f);
    return m;
  }, [files]);
  const kinds: FileObjectKind[] = ["bookshelf", "desk", "chest"];
  const primitive = useMemo(
    () => files.filter((f) => !q.glbProps || known[f.kind] !== "ok"),
    [files, q.glbProps, shelf, desk, chest], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return (
    <group name="furniture-all">
      <PrimitiveFurniture files={primitive} grime={grime} />
      {q.glbProps &&
        kinds.map((k) =>
          byKind[k].length > 0 && known[k] !== "failed" ? (
            <GlbBoundary key={k} kind={k}>
              <Suspense fallback={null}>
                <GlbFurniture kind={k} files={byKind[k]} grime={grime} />
              </Suspense>
            </GlbBoundary>
          ) : null,
        )}
      <ContactPatches files={files} />
    </group>
  );
}
