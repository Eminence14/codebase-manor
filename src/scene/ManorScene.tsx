import { useLayoutEffect, useMemo, useRef, type MutableRefObject } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Bloom, EffectComposer, Noise, Vignette } from "@react-three/postprocessing";
import { BlendFunction } from "postprocessing";
import * as THREE from "three";
import type { Box, ManorPlan } from "../core/types";
import { PALETTE, POINT_LIGHT_POOL, WARM_TINT, assignPointLights, type LightSite } from "./lighting";
import { FileObjectProp, useGlbStatus } from "./FileObjectProp";
import { Ghost } from "./Ghost";
import { BookInstances, type BookShelfSpec } from "./InstancedProps";
import { CameraController, type CameraHandle } from "./CameraController";
import { Room } from "./Room";
import { HouseShell } from "./HouseShell";
import { SpecWing } from "./SpecWing";
import { Ground, MoonSprite } from "./World";
import { useReducedMotion } from "./useReducedMotion";
import { SceneDisposer, SelectionProvider, useFocusOutline } from "./selection";
import { buildFileViews, buildRoomViews, warmLightSites } from "./roomViews";

function boxCentre(b: Box): THREE.Vector3 {
  return new THREE.Vector3(b.x + b.width / 2, b.y + b.height / 2, b.z + b.depth / 2);
}

function boundsRadius(b: Box): number {
  return Math.max(1, Math.hypot(b.width, b.height, b.depth) / 2);
}

/** The one cold directional moonlight, placed outside the House_Bounds. */
function MoonLight({ bounds }: { bounds: Box }) {
  const target = useMemo(() => new THREE.Object3D(), []);
  const centre = boxCentre(bounds);
  const r = boundsRadius(bounds);
  const dist = r * 2.5; // beyond the bounding sphere, so outside the House_Bounds
  const reach = r * 1.4; // the shadow frustum also covers the roof and the plinth
  const dir = new THREE.Vector3(-0.5, 0.9, 0.9).normalize();
  const pos = centre.clone().addScaledVector(dir, dist);

  useLayoutEffect(() => {
    target.position.copy(centre);
    target.updateMatrixWorld();
  }, [target, centre.x, centre.y, centre.z]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <primitive object={target} />
      <directionalLight
        color={PALETTE.moonBlue}
        intensity={0.45}
        position={pos}
        target={target}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-radius={6}
        shadow-bias={-0.0005}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-near={0.5}
        shadow-camera-far={dist + r * 2}
      />
    </>
  );
}

/**
 * Fixed pool of warm point lights. The pool size never changes, so shaders
 * never recompile as the camera moves (Requirement 19.6). Each frame the
 * nearest sites take the lights, and spare lights drop to intensity 0.
 */
function PointLightPool({ sites }: { sites: ReadonlyArray<LightSite> }) {
  const lights = useRef<Array<THREE.PointLight | null>>([]);
  const last = useRef<THREE.Vector3 | null>(null);
  const dirty = useRef(true);
  useLayoutEffect(() => {
    dirty.current = true;
  }, [sites]);

  useFrame(({ camera }) => {
    if (last.current && !dirty.current && last.current.distanceToSquared(camera.position) < 0.04) return;
    last.current = camera.position.clone();
    dirty.current = false;
    const picks = assignPointLights(sites, camera.position);
    picks.forEach((siteIndex, i) => {
      const light = lights.current[i];
      if (!light) return;
      if (siteIndex === null) {
        light.intensity = 0;
        return;
      }
      const s = sites[siteIndex];
      light.position.set(s.position.x, s.position.y, s.position.z);
      light.intensity = s.intensity;
    });
  });

  return (
    <>
      {Array.from({ length: POINT_LIGHT_POOL }, (_, i) => (
        <pointLight
          key={i}
          ref={(l) => {
            lights.current[i] = l;
          }}
          color={WARM_TINT}
          intensity={0}
          distance={9}
          decay={2}
        />
      ))}
    </>
  );
}

/** File_Objects, instanced books and Ghosts, all read from the ManorPlan. */
function Props({ plan }: { plan: ManorPlan }) {
  const reduced = useReducedMotion();
  const files = useMemo(() => buildFileViews(plan), [plan]);
  const ghosts = useMemo(() => plan.placements.filter((p) => p.kind === "ghost" && p.position), [plan]);
  const shelfModel = useGlbStatus("bookshelf");
  const shelves = useMemo<BookShelfSpec[]>(
    () =>
      shelfModel === "ok"
        ? []
        : files
            .filter((f) => f.kind === "bookshelf")
            .map((f) => ({ ...f.slot, baseY: f.baseY, key: f.id })),
    [files, shelfModel],
  );
  return (
    <>
      {files.map((f) => (
        <FileObjectProp key={f.id} view={f} />
      ))}
      <BookInstances shelves={shelves} />
      {ghosts.map((g) => (
        <Ghost key={g.id} id={g.id} position={g.position!} reduced={reduced} />
      ))}
      <SpecWing plan={plan} reduced={reduced} />
    </>
  );
}

/** Renders a ManorPlan and nothing else: no fetching, no computed hauntings. */
export interface ManorSceneProps {
  plan: ManorPlan;
  /** Orbit_Only_Mode; the HUD toggle owns it. Start it from `detectOrbitOnlyDefault()`. */
  orbitOnly?: boolean;
  /** Fly the camera to this Placement's Viewpoint (Requirement 15.3). */
  focusPlacementId?: string | null;
  /** Change to repeat a fly-to of the same Placement. */
  focusNonce?: number;
  /** True while a panel holds Escape. */
  panelOpen?: boolean;
  /** Receives `backToExterior()` for the HUD. */
  cameraRef?: MutableRefObject<CameraHandle | null>;
  onFirstPersonChange?: (inFirstPerson: boolean) => void;
  onInspect?: (placementId: string) => void;
}

export function ManorScene({
  plan,
  orbitOnly = false,
  focusPlacementId,
  focusNonce,
  panelOpen,
  cameraRef,
  onFirstPersonChange,
  onInspect,
}: ManorSceneProps) {
  const views = useMemo(() => buildRoomViews(plan), [plan]);
  const sites = useMemo(() => warmLightSites(plan, views), [plan, views]);
  const bounds = plan.houseBounds;
  const r = boundsRadius(bounds);
  const c = boxCentre(bounds);
  const focusedId = useFocusOutline(focusPlacementId, focusNonce);
  const reduced = useReducedMotion();

  return (
    <Canvas
      dpr={[1, 2]} // pixel ratio capped at 2 (Requirement 19.4)
      shadows="soft"
      camera={{ fov: 45, near: 0.1, far: Math.max(400, r * 30) }}
      style={{ width: "100%", height: "100%", background: PALETTE.aubergine }}
    >
      <color attach="background" args={[PALETTE.aubergine]} />
      <fog attach="fog" args={[PALETTE.aubergine, r * 3, r * 9]} />
      <CameraController
        plan={plan}
        orbitOnly={orbitOnly}
        focusPlacementId={focusPlacementId}
        focusNonce={focusNonce}
        panelOpen={panelOpen}
        handleRef={cameraRef}
        onFirstPersonChange={onFirstPersonChange}
        onInspect={onInspect}
      />

      {/* Small fill so dark rooms stay readable: cold sky, plum ground. */}
      <hemisphereLight args={[PALETTE.moonBlue, PALETTE.line, 0.6]} />
      <MoonLight bounds={bounds} />
      <PointLightPool sites={sites} />

      <Ground centre={c} radius={r} bounds={bounds} />
      <MoonSprite centre={c} radius={r} />
      <HouseShell plan={plan} />

      {views.map((v) => (
        <Room key={v.key} view={v} />
      ))}

      <SelectionProvider onInspect={onInspect} focusedId={focusedId}>
        <Props plan={plan} />
      </SelectionProvider>
      <SceneDisposer />

      {/* Bloom reads only light that is brighter than the lit walls, so only flames, ghosts and glows bloom. */}
      <EffectComposer multisampling={4}>
        <Bloom mipmapBlur luminanceThreshold={0.7} luminanceSmoothing={0.2} intensity={0.9} radius={0.7} />
        <Vignette eskil={false} offset={0.25} darkness={0.5} />
        <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={reduced ? 0 : 0.35} />
      </EffectComposer>

      {/* Mount point for a later task: Staircase */}
    </Canvas>
  );
}
