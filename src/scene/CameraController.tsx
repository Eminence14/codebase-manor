import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, KeyboardControls, OrbitControls, PointerLockControls, useKeyboardControls } from "@react-three/drei";
import * as THREE from "three";
import type { ManorPlan, Placement } from "../core/types";
import { PALETTE } from "./lighting";
import { mainBlock, shellBox } from "./shellMath";
import { useReducedMotion } from "./useReducedMotion";
import {
  EXTERIOR_ELEVATION,
  MAX_ORBIT_FACTOR,
  MAX_POLAR,
  MIN_ORBIT_DISTANCE,
  MIN_POLAR,
  boxCentre,
  buildWalkWorld,
  cameraHeight,
  directionFrom,
  easeInOutCubic,
  exteriorPose,
  framingDistance,
  lerpVec,
  moveSeconds,
  moveVector,
  pickPlacementAtPoint,
  stepWalk,
  walkStateFromViewpoint,
  type Vec3,
  type WalkState,
} from "./cameraMath";

/** Commands the app can send to the camera, for the HUD's "Back to exterior". */
export interface CameraHandle {
  backToExterior(): void;
}

export interface CameraControllerProps {
  plan: ManorPlan;
  /** Orbit_Only_Mode (Requirements 12.11 to 12.13). The HUD toggle owns this value. */
  orbitOnly: boolean;
  /** Fly to the Viewpoint of this Placement (Requirement 15.3). Change `focusNonce` to repeat. */
  focusPlacementId?: string | null;
  focusNonce?: number;
  /** True while an Inspect_Panel or Report_Panel holds Escape (Requirement 12.9). */
  panelOpen?: boolean;
  /** Receives the imperative handle. */
  handleRef?: MutableRefObject<CameraHandle | null>;
  /** True while in the First_Person_View. */
  onFirstPersonChange?: (inFirstPerson: boolean) => void;
  /** A crosshair click on a File_Object, Ghost or Alcove in the First_Person_View (Requirement 12.10). */
  onInspect?: (placementId: string) => void;
  /** The Placement id under the first-person crosshair, or null; drives the hover label. */
  onCrosshairChange?: (placementId: string | null) => void;
}

type Phase = "orbit" | "tween" | "walk";
type LockState = "pending" | "locked" | "denied" | "released";

interface Tween {
  fromPos: Vec3;
  fromLook: Vec3;
  toPos: Vec3;
  toLook: Vec3;
  duration: number;
  elapsed: number;
  done: () => void;
}

const KEY_MAP = [
  { name: "forward", keys: ["KeyW"] },
  { name: "back", keys: ["KeyS"] },
  { name: "left", keys: ["KeyA"] },
  { name: "right", keys: ["KeyD"] },
];

const ID_PREFIXES = ["file-", "ghost-", "alcove-"];

/**
 * Placement id carried by an object or its nearest named ancestor. An
 * InstancedMesh of furniture carries one id per instance in `userData.instanceIds`.
 */
function placementIdOf(obj: THREE.Object3D | null, instanceId?: number): string | null {
  const perInstance = obj?.userData?.instanceIds as ReadonlyArray<string> | undefined;
  if (perInstance && instanceId !== undefined) return perInstance[instanceId] ?? null;
  for (let o: THREE.Object3D | null = obj; o; o = o.parent) {
    const id = o.userData?.placementId;
    if (typeof id === "string") return id;
    for (const prefix of ID_PREFIXES) {
      if (o.name.startsWith(prefix)) return o.name.slice(prefix.length);
    }
  }
  return null;
}

const toArray = (v: Vec3): [number, number, number] => [v.x, v.y, v.z];

/** Camera_Controller: Exterior_View, Swoop, First_Person_View and Orbit_Only_Mode. */
export function CameraController(props: CameraControllerProps) {
  const { plan, orbitOnly, focusPlacementId, focusNonce, panelOpen = false, handleRef, onFirstPersonChange, onInspect, onCrosshairChange } = props;
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const size = useThree((s) => s.size);
  const aspect = size.width > 0 && size.height > 0 ? size.width / size.height : 1;
  const reduced = useReducedMotion();

  const [phase, setPhaseState] = useState<Phase>("orbit");
  const [lockState, setLockState] = useState<LockState>("pending");
  const [orbitTarget, setOrbitTarget] = useState<Vec3>(() => boxCentre(plan.houseBounds));

  const phaseRef = useRef<Phase>("orbit");
  const tweenRef = useRef<Tween | null>(null);
  const walkRef = useRef<WalkState>({ x: 0, z: 0, y: 0 });
  const intentRef = useRef<"none" | "exit" | "inspect">("none");
  const userMoved = useRef(false);
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const orbitOnlyRef = useRef(orbitOnly);
  orbitOnlyRef.current = orbitOnly;
  const panelOpenRef = useRef(panelOpen);
  panelOpenRef.current = panelOpen;
  const aspectRef = useRef(aspect);
  aspectRef.current = aspect;
  const planRef = useRef(plan);
  planRef.current = plan;

  const world = useMemo(() => buildWalkWorld(plan), [plan]);
  const frame = useMemo(() => shellBox(plan.houseBounds, mainBlock(plan).width), [plan]);
  const pose = useMemo(() => exteriorPose(frame, aspect, camera.fov), [frame, aspect, camera.fov]);

  const setPhase = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  }, []);

  // --- Exterior_View framing (Requirement 12.1) -------------------------------

  useLayoutEffect(() => {
    if (phaseRef.current !== "orbit" || userMoved.current) return;
    camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    camera.updateProjectionMatrix();
    setOrbitTarget(pose.target);
  }, [camera, pose]);

  // --- Tweening: Swoop, return, Cut --------------------------------------------

  const startMove = useCallback(
    (toPos: Vec3, toLook: Vec3, seconds: number, done: () => void) => {
      const dir = camera.getWorldDirection(new THREE.Vector3());
      const fromPos = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
      if (seconds <= 0) {
        // Cut (Requirement 13.1).
        tweenRef.current = null;
        camera.position.set(toPos.x, toPos.y, toPos.z);
        camera.lookAt(toLook.x, toLook.y, toLook.z);
        done();
        return;
      }
      setPhase("tween");
      tweenRef.current = {
        fromPos,
        fromLook: { x: fromPos.x + dir.x * 10, y: fromPos.y + dir.y * 10, z: fromPos.z + dir.z * 10 },
        toPos,
        toLook,
        duration: seconds,
        elapsed: 0,
        done,
      };
    },
    [camera, setPhase],
  );

  useFrame((_, delta) => {
    const t = tweenRef.current;
    if (!t) return;
    t.elapsed += Math.min(delta, 0.1);
    const k = easeInOutCubic(t.elapsed / t.duration);
    const p = lerpVec(t.fromPos, t.toPos, k);
    const l = lerpVec(t.fromLook, t.toLook, k);
    camera.position.set(p.x, p.y, p.z);
    camera.lookAt(l.x, l.y, l.z);
    if (t.elapsed >= t.duration) {
      tweenRef.current = null;
      t.done();
    }
  });

  // --- Transitions --------------------------------------------------------------

  const releaseLock = useCallback(() => {
    intentRef.current = "exit";
    if (typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
  }, []);

  const goExterior = useCallback(() => {
    releaseLock();
    const p = exteriorPose(shellBox(planRef.current.houseBounds, mainBlock(planRef.current).width), aspectRef.current, camera.fov);
    startMove(p.position, p.target, moveSeconds("return", reducedRef.current), () => {
      userMoved.current = false;
      setOrbitTarget(p.target);
      setPhase("orbit");
    });
  }, [camera, releaseLock, setPhase, startMove]);

  const enterFirstPerson = useCallback(
    (look: Vec3) => {
      intentRef.current = "none";
      camera.lookAt(look.x, look.y, look.z);
      setLockState("pending");
      setPhase("walk");
    },
    [camera, setPhase],
  );

  const focusOrbit = useCallback(
    (placement: Placement) => {
      const box = placement.box ?? {
        x: placement.viewpoint.lookAt.x - 2,
        y: placement.viewpoint.lookAt.y - 1.5,
        z: placement.viewpoint.lookAt.z - 2,
        width: 4,
        height: 3,
        depth: 4,
      };
      const target = boxCentre(box);
      const azimuth = Math.atan2(camera.position.x - orbitTarget.x, camera.position.z - orbitTarget.z);
      const dir = directionFrom(Number.isFinite(azimuth) ? azimuth : 0, EXTERIOR_ELEVATION);
      const d = framingDistance(box, aspectRef.current, camera.fov, dir);
      const toPos = { x: target.x + dir.x * d, y: target.y + dir.y * d, z: target.z + dir.z * d };
      startMove(toPos, target, moveSeconds("swoop", reducedRef.current), () => {
        userMoved.current = true;
        setOrbitTarget(target);
        setPhase("orbit");
      });
    },
    [camera, orbitTarget, setPhase, startMove],
  );

  /** Swoop to the Viewpoint of a Placement (Requirements 12.3, 12.4, 12.13, 15.3). */
  const swoopTo = useCallback(
    (placement: Placement) => {
      if (orbitOnlyRef.current) {
        focusOrbit(placement);
        return;
      }
      releaseLock();
      const vp = placement.viewpoint;
      const walk = walkStateFromViewpoint(vp.position);
      walkRef.current = walk;
      const toPos = { x: walk.x, y: cameraHeight(walk), z: walk.z };
      startMove(toPos, vp.lookAt, moveSeconds("swoop", reducedRef.current), () => enterFirstPerson(vp.lookAt));
    },
    [enterFirstPerson, focusOrbit, releaseLock, startMove],
  );

  // --- Public handle and mode reporting ----------------------------------------

  useEffect(() => {
    if (!handleRef) return;
    handleRef.current = { backToExterior: () => (phaseRef.current === "walk" ? goExterior() : undefined) };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef, goExterior]);

  useEffect(() => {
    onFirstPersonChange?.(phase === "walk");
  }, [phase, onFirstPersonChange]);

  // Turning Orbit_Only_Mode on leaves the First_Person_View (Requirement 12.12).
  useEffect(() => {
    if (orbitOnly && phaseRef.current === "walk") goExterior();
  }, [orbitOnly, goExterior]);

  // Fly to a Placement on request (Requirement 15.3).
  useEffect(() => {
    if (!focusPlacementId) return;
    const placement = planRef.current.placements.find((p) => p.id === focusPlacementId);
    if (placement) swoopTo(placement);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusPlacementId, focusNonce]);

  // Escape in the First_Person_View with no panel open (Requirement 12.9).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || phaseRef.current !== "walk" || panelOpenRef.current) return;
      goExterior();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goExterior]);

  // Click a Room_Box, Hall_Box or Wing_Box surface in the Exterior_View (Requirements 12.3, 12.13).
  useEffect(() => {
    const el = gl.domElement;
    let down: { x: number; y: number } | null = null;
    const raycaster = new THREE.Raycaster();
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      const start = down;
      down = null;
      if (!start || phaseRef.current !== "orbit") return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return; // a drag, not a click
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, camera);
      for (const hit of raycaster.intersectObjects(scene.children, true)) {
        if (!hit.object.visible) continue;
        const p = pickPlacementAtPoint(planRef.current, hit.point);
        if (p) {
          swoopTo(p);
          return;
        }
      }
    };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
    };
  }, [camera, gl, scene, swoopTo]);

  // Keep the orbit target inside the House_Bounds so the house stays in view.
  const bounds = frame;
  const clampTarget = useCallback(
    (e: { target: { target: THREE.Vector3 } }) => {
      const t = e.target.target;
      t.x = Math.min(bounds.x + bounds.width, Math.max(bounds.x, t.x));
      t.y = Math.min(bounds.y + bounds.height, Math.max(bounds.y, t.y));
      t.z = Math.min(bounds.z + bounds.depth, Math.max(bounds.z, t.z));
    },
    [bounds],
  );

  return (
    <KeyboardControls map={KEY_MAP}>
      {phase === "orbit" && (
        <OrbitControls
          makeDefault
          enablePan={false}
          enableDamping
          target={toArray(orbitTarget)}
          minDistance={MIN_ORBIT_DISTANCE}
          maxDistance={pose.distance * MAX_ORBIT_FACTOR}
          minPolarAngle={MIN_POLAR}
          maxPolarAngle={MAX_POLAR}
          onStart={() => {
            userMoved.current = true;
          }}
          onChange={clampTarget as never}
        />
      )}
      {phase === "walk" && (
        <FirstPersonRig
          world={world}
          walkRef={walkRef}
          intentRef={intentRef}
          lockState={lockState}
          setLockState={setLockState}
          panelOpen={panelOpen}
          onExit={goExterior}
          onInspect={onInspect}
          onCrosshairChange={onCrosshairChange}
        />
      )}
    </KeyboardControls>
  );
}

interface RigProps {
  world: ReturnType<typeof buildWalkWorld>;
  walkRef: MutableRefObject<WalkState>;
  intentRef: MutableRefObject<"none" | "exit" | "inspect">;
  lockState: LockState;
  setLockState: (s: LockState) => void;
  panelOpen: boolean;
  onExit: () => void;
  onInspect?: (placementId: string) => void;
  onCrosshairChange?: (placementId: string | null) => void;
}

type LockHandle = { lock: () => unknown; unlock: () => void };

/** First_Person_View: pointer lock, WASD walking, collision and the crosshair click. */
function FirstPersonRig({ world, walkRef, intentRef, lockState, setLockState, panelOpen, onExit, onInspect, onCrosshairChange }: RigProps) {
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const controls = useRef<LockHandle | null>(null);
  const [, get] = useKeyboardControls();
  const dir = useRef(new THREE.Vector3());
  const aim = useRef({ id: null as string | null, wait: 0, raycaster: new THREE.Raycaster(), centre: new THREE.Vector2(0, 0) });

  // Clear the crosshair target when the rig unmounts (back to the Exterior_View).
  useEffect(() => () => onCrosshairChange?.(null), [onCrosshairChange]);

  const requestLock = useCallback(() => {
    try {
      const result = controls.current?.lock();
      if (result && typeof (result as Promise<void>).catch === "function") {
        (result as Promise<void>).catch(() => setLockState("denied"));
      }
    } catch {
      setLockState("denied");
    }
  }, [setLockState]);

  // Request lock on entry; a denial shows the prompt (Requirements 12.4, 12.5).
  useEffect(() => {
    const onError = () => setLockState("denied");
    document.addEventListener("pointerlockerror", onError);
    requestLock();
    return () => {
      document.removeEventListener("pointerlockerror", onError);
    };
  }, [requestLock, setLockState]);

  // Click under the crosshair releases the lock and opens the Inspect_Panel (Requirement 12.10).
  useEffect(() => {
    if (lockState !== "locked") return;
    const raycaster = new THREE.Raycaster();
    const onClick = () => {
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      for (const hit of raycaster.intersectObjects(scene.children, true)) {
        if (!hit.object.visible) continue;
        const id = placementIdOf(hit.object, hit.instanceId);
        if (!id) continue;
        intentRef.current = "inspect";
        document.exitPointerLock();
        setLockState("released");
        onInspect?.(id);
        return;
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [camera, intentRef, lockState, onInspect, scene, setLockState]);

  useFrame((_, delta) => {
    const w = walkRef.current;
    if (lockState === "locked") {
      camera.getWorldDirection(dir.current);
      const k = get();
      const { dx, dz } = moveVector(
        { forward: !!k.forward, back: !!k.back, left: !!k.left, right: !!k.right },
        { x: dir.current.x, z: dir.current.z },
        Math.min(delta, 0.1),
      );
      if (dx !== 0 || dz !== 0) walkRef.current = stepWalk(world, w, dx, dz);
    }
    const s = walkRef.current;
    camera.position.set(s.x, cameraHeight(s), s.z);

    // What the crosshair points at, a few times a second, for the hover label.
    const a = aim.current;
    a.wait -= delta;
    if (a.wait > 0) return;
    a.wait = 0.15;
    let id: string | null = null;
    if (lockState === "locked") {
      a.raycaster.setFromCamera(a.centre, camera);
      a.raycaster.far = 8;
      for (const hit of a.raycaster.intersectObjects(scene.children, true)) {
        if (!hit.object.visible) continue;
        id = placementIdOf(hit.object, hit.instanceId);
        if (id) break;
      }
    }
    if (id !== a.id) {
      a.id = id;
      onCrosshairChange?.(id);
    }
  });

  const showPrompt = lockState === "denied" || (lockState === "released" && !panelOpen);

  return (
    <>
      <PointerLockControls
        ref={controls as never}
        onLock={() => setLockState("locked")}
        onUnlock={() => {
          const intent = intentRef.current;
          intentRef.current = "none";
          if (intent === "exit" || intent === "inspect") return;
          onExit(); // Escape at the OS level: same as "Back to exterior" (Requirement 12.9)
        }}
      />
      <Html fullscreen zIndexRange={[30, 0]} style={{ pointerEvents: "none" }}>
        {lockState === "locked" && (
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              left: "50%",
              top: "50%",
              width: 6,
              height: 6,
              marginLeft: -3,
              marginTop: -3,
              borderRadius: "50%",
              background: PALETTE.bone,
              opacity: 0.7,
            }}
          />
        )}
        {showPrompt && (
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              setLockState("pending");
              requestLock();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                setLockState("pending");
                requestLock();
              }
            }}
            style={{
              pointerEvents: "auto",
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <span
              style={{
                fontFamily: "Inter, system-ui, sans-serif",
                fontSize: 16,
                color: PALETTE.bone,
                background: PALETTE.panel,
                border: `1px solid ${PALETTE.line}`,
                borderRadius: 8,
                padding: "10px 16px",
              }}
            >
              Click to look around
            </span>
          </div>
        )}
      </Html>
    </>
  );
}
