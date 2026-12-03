import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Html, Outlines } from "@react-three/drei";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { PALETTE } from "./lighting";

/** How long a focused Placement keeps its outline (Requirement 15.4). */
export const FOCUS_OUTLINE_MS = 2000;

/** Pointer movement, in pixels, above which a press is a drag and not a click. */
const CLICK_SLOP = 6;

interface SelectionValue {
  onInspect?: (placementId: string) => void;
  /** Placement id that currently shows the focus outline, or null. */
  focusedId: string | null;
  /** True in the First_Person_View: room nameplates hide, and only the hovered object is labelled. */
  firstPerson?: boolean;
  /** Placement id under the first-person crosshair, or null. */
  crosshairId?: string | null;
}

const SelectionContext = createContext<SelectionValue>({ focusedId: null });

export function SelectionProvider({
  onInspect,
  focusedId,
  firstPerson = false,
  crosshairId = null,
  children,
}: SelectionValue & { children: ReactNode }) {
  // A fresh object each render is fine: consumers are few and cheap.
  return (
    <SelectionContext.Provider value={{ onInspect, focusedId, firstPerson, crosshairId }}>{children}</SelectionContext.Provider>
  );
}

/** The whole selection context, for components that do their own hit testing (instanced furniture). */
export function useSelection(): SelectionValue {
  return useContext(SelectionContext);
}

/** Bone outline around a local-space box, drawn on top; ignores the pointer. */
export function SelectionOutline({ centre, size }: { centre: [number, number, number]; size: [number, number, number] }) {
  return (
    <mesh position={centre} raycast={() => null} renderOrder={10}>
      <boxGeometry args={size} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      <Outlines thickness={0.03} color={PALETTE.bone} toneMapped={false} />
    </mesh>
  );
}

/**
 * Hover and click for an InstancedMesh whose instances belong to Placements:
 * `ids[instanceId]` is the Placement id. Same rules as Inspectable: Bone
 * outline and pointer cursor on hover, click opens the Inspect_Panel, a drag
 * or a pointer-locked click does nothing here. Returns the hovered id and the
 * event handlers to spread on the mesh.
 */
export function useInstancedSelection(ids: ReadonlyArray<string>) {
  const { onInspect } = useContext(SelectionContext);
  const gl = useThree((s) => s.gl);
  const [hovered, setHovered] = useState<string | null>(null);
  useEffect(() => {
    if (!hovered) return;
    const el = gl.domElement;
    el.style.cursor = "pointer";
    return () => {
      el.style.cursor = "";
    };
  }, [hovered, gl]);
  const idOf = (e: ThreeEvent<PointerEvent | MouseEvent>) => (e.instanceId === undefined ? null : ids[e.instanceId] ?? null);
  return {
    hovered,
    handlers: {
      onPointerMove: (e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        const id = idOf(e);
        if (id !== hovered) setHovered(id);
      },
      onPointerOut: () => setHovered(null),
      onClick: (e: ThreeEvent<MouseEvent>) => {
        if (e.delta > CLICK_SLOP) return;
        if (typeof document !== "undefined" && document.pointerLockElement) return;
        const id = idOf(e);
        if (!id) return;
        e.stopPropagation();
        onInspect?.(id);
      },
    },
  };
}

/** True while the camera is in the First_Person_View. */
export function useFirstPerson(): boolean {
  return useContext(SelectionContext).firstPerson ?? false;
}

/** Small paper-card label for the hovered object in the First_Person_View. */
export function HoverLabel({ text, position }: { text: string; position: [number, number, number] }) {
  return (
    <Html position={position} center zIndexRange={[25, 0]} style={{ pointerEvents: "none" }}>
      <div
        style={{
          fontFamily: "Inter, system-ui, sans-serif",
          fontSize: 14,
          lineHeight: 1.25,
          color: PALETTE.bone,
          background: PALETTE.panel,
          border: `1px solid ${PALETTE.line}`,
          borderRadius: 6,
          padding: "3px 8px",
          whiteSpace: "nowrap",
          userSelect: "none",
        }}
      >
        {text}
      </div>
    </Html>
  );
}

/**
 * Id of the Placement to outline after a focus request, cleared after
 * FOCUS_OUTLINE_MS. A new request (id or nonce) restarts the timer.
 */
export function useFocusOutline(focusPlacementId: string | null | undefined, focusNonce: number | undefined): string | null {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    if (!focusPlacementId) {
      setId(null);
      return;
    }
    setId(focusPlacementId);
    const timer = setTimeout(() => setId(null), FOCUS_OUTLINE_MS);
    return () => clearTimeout(timer);
  }, [focusPlacementId, focusNonce]);
  return id;
}

/** Local-space bounding box that is outlined in Bone. */
export interface OutlineBox {
  centre: [number, number, number];
  size: [number, number, number];
}

/**
 * Wraps an inspectable object: tags it with `userData.placementId` (so the
 * crosshair pick finds it), shows a Bone outline on hover or focus, sets the
 * `pointer` cursor while hovered, and raises `onInspect` on click.
 * Requirements 14.1, 14.2, 14.3, 15.3, 15.4.
 */
export function Inspectable({
  placementId,
  outline,
  label,
  children,
}: {
  placementId: string;
  outline: OutlineBox;
  /** Shown above the object only in the First_Person_View, while it is hovered or under the crosshair. */
  label?: string;
  children: ReactNode;
}) {
  const { onInspect, focusedId, firstPerson, crosshairId } = useContext(SelectionContext);
  const gl = useThree((s) => s.gl);
  const [hovered, setHovered] = useState(false);
  const group = useRef<THREE.Group>(null);

  useEffect(() => {
    if (group.current) group.current.userData.placementId = placementId;
  }, [placementId]);

  // Restore the cursor when hover ends or the object unmounts (Requirement 14.2).
  useEffect(() => {
    if (!hovered) return;
    const el = gl.domElement;
    el.style.cursor = "pointer";
    return () => {
      el.style.cursor = "";
    };
  }, [hovered, gl]);

  const show = hovered || focusedId === placementId;
  const showLabel = !!label && !!firstPerson && (hovered || crosshairId === placementId);

  return (
    <group
      ref={group}
      userData={{ placementId }}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        if (e.delta > CLICK_SLOP) return; // a drag, not a click
        if (typeof document !== "undefined" && document.pointerLockElement) return; // crosshair click handles it
        e.stopPropagation();
        onInspect?.(placementId);
      }}
    >
      {children}
      {show && <SelectionOutline centre={outline.centre} size={outline.size} />}
      {showLabel && (
        <HoverLabel
          text={label}
          position={[outline.centre[0], outline.centre[1] + outline.size[1] / 2 + 0.25, outline.centre[2]]}
        />
      )}
    </group>
  );
}

function disposeMaterial(m: THREE.Material): void {
  for (const value of Object.values(m)) {
    if (value && (value as THREE.Texture).isTexture) (value as THREE.Texture).dispose();
  }
  m.dispose();
}

/** Disposes every geometry, material and texture left in the scene on unmount (Requirement 19.5). */
export function SceneDisposer() {
  const scene = useThree((s) => s.scene);
  useEffect(
    () => () => {
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const mat = mesh.material;
        if (Array.isArray(mat)) mat.forEach(disposeMaterial);
        else if (mat) disposeMaterial(mat);
      });
    },
    [scene],
  );
  return null;
}
