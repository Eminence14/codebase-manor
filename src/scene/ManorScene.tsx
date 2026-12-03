import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { BlendFunction, ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import type { Box, ManorPlan } from "../core/types";
import { COLD_TINT, PALETTE, WARM_TINT, assignPointLights, grimeLevel, type LightSite } from "./lighting";
import { Furniture, useGlbStatus } from "./Furniture";
import { Ghost } from "./Ghost";
import { Grade } from "./GradeEffect";
import { BookInstances, type BookShelfSpec } from "./InstancedProps";
import { CameraController, type CameraHandle } from "./CameraController";
import { PerfProbe, wantsPerfOverlay } from "./PerfProbe";
import { QualityProvider, useQuality } from "./QualityContext";
import { FrameWindow, QUALITY, governorStart, governorStep, type QualitySettings } from "./quality";
import { NameplateLayout, Room } from "./Room";
import { RoomDressing } from "./RoomDressing";
import { SpecWing } from "./SpecWing";
import { Surfaces } from "./Surfaces";
import { plainMaterial } from "./surfaceMaterial";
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

/** Exposure of the final image, read by the ACES tone mapping pass. */
export const EXPOSURE = 1.4;
/** The moonlight stays low next to the sky fill, so the outside reads cold and dim. */
const MOON_INTENSITY = 0.8;
/** Sky fill: keeps the darkest room readable. Cold sky, plum ground bounce. */
const HEMI_INTENSITY = 1.2;
/** Sky fill colour: the cold tint, half way to Bone, so stale rooms read cold but not blue. */
const SKY_FILL = `#${new THREE.Color(COLD_TINT).lerp(new THREE.Color(PALETTE.bone), 0.5).getHexString()}`;

/** The one cold directional moonlight, placed outside the House_Bounds. Its shadow map is static. */
function MoonLight({ bounds }: { bounds: Box }) {
  const q = useQuality();
  const target = useMemo(() => new THREE.Object3D(), []);
  const centre = boxCentre(bounds);
  const r = boundsRadius(bounds);
  const dist = r * 2.5; // beyond the bounding sphere, so outside the House_Bounds
  const reach = r * 1.4; // the shadow frustum also covers the gable and the plinth
  const dir = new THREE.Vector3(-0.5, 0.9, 0.9).normalize();
  const pos = centre.clone().addScaledVector(dir, dist);

  useLayoutEffect(() => {
    target.position.copy(centre);
    target.updateMatrixWorld();
  }, [target, centre.x, centre.y, centre.z]); // eslint-disable-line react-hooks/exhaustive-deps

  const shadows = q.shadows !== "off";
  return (
    <>
      <primitive object={target} />
      <directionalLight
        color={PALETTE.moonBlue}
        intensity={MOON_INTENSITY}
        position={pos}
        target={target}
        castShadow={shadows}
        shadow-mapSize={[q.shadowMapSize || 512, q.shadowMapSize || 512]}
        shadow-radius={4}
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

/** Compiles every shader once the scene is up, so the first swoop into a room does not hitch. */
function Precompile({ plan }: { plan: ManorPlan }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const frames = useRef(0);
  useEffect(() => {
    frames.current = 0;
  }, [plan]);
  useFrame(() => {
    if (++frames.current === 2) gl.compile(scene, camera);
  });
  return null;
}

/**
 * Renders the shadow map once per plan instead of every frame: the house is
 * static and only the shell and room walls cast shadows.
 */
function StaticShadows({ plan }: { plan: ManorPlan }) {
  const gl = useThree((s) => s.gl);
  const frames = useRef(0);
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    frames.current = 0;
  }, [gl, plan]);
  useFrame(() => {
    frames.current++;
    // Instances and GLBs settle over the first frames; bake again once they have.
    if (frames.current === 2 || frames.current === 30) gl.shadowMap.needsUpdate = true;
  });
  return null;
}

/**
 * Fixed pool of warm point lights, sized by the quality tier. The pool size
 * never changes while the scene is up, so shaders never recompile as the
 * camera moves (Requirement 19.6). The nearest sites take the lights; spare
 * lights, and lights the governor has switched off, drop to intensity 0.
 */
function PointLightPool({ sites, active }: { sites: ReadonlyArray<LightSite>; active: MutableRefObject<number> }) {
  const q = useQuality();
  const lights = useRef<Array<THREE.PointLight | null>>([]);
  const last = useMemo(() => new THREE.Vector3(Infinity, Infinity, Infinity), []);
  const lastActive = useRef(-1);
  const dirty = useRef(true);
  useLayoutEffect(() => {
    dirty.current = true;
  }, [sites]);

  useFrame(({ camera }) => {
    if (!dirty.current && lastActive.current === active.current && last.distanceToSquared(camera.position) < 0.04) return;
    last.copy(camera.position);
    dirty.current = false;
    lastActive.current = active.current;
    const picks = assignPointLights(sites, camera.position, q.pointLights);
    picks.forEach((siteIndex, i) => {
      const light = lights.current[i];
      if (!light) return;
      if (siteIndex === null || i >= active.current) {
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
      {Array.from({ length: q.pointLights }, (_, i) => (
        <pointLight
          key={i}
          ref={(l) => {
            lights.current[i] = l;
          }}
          color={WARM_TINT}
          intensity={0}
          distance={11}
          decay={2}
        />
      ))}
    </>
  );
}

/**
 * Adaptive governor: watches the frame time over a rolling window and, when
 * it stays above the budget, steps the pixel ratio and the lit point lights
 * down (never faster than every 3 s). It never touches anything that would
 * recompile a shader.
 */
function Governor({ active, status }: { active: MutableRefObject<number>; status: MutableRefObject<string> }) {
  const q = useQuality();
  const setDpr = useThree((s) => s.setDpr);
  const window_ = useMemo(() => new FrameWindow(90), []);
  const state = useRef(governorStart(q, typeof window === "undefined" ? 1 : window.devicePixelRatio));
  const warm = useRef(0);
  useEffect(() => {
    status.current = `${q.tier} dpr ${state.current.dpr.toFixed(2)} lights ${state.current.activeLights}`;
  }, [q.tier, status]);
  useFrame((_, delta) => {
    warm.current += delta;
    if (warm.current < 2 || delta > 0.25) return; // skip load hitches and resumed tabs
    window_.push(delta * 1000);
    if (!window_.full) return;
    const next = governorStep(state.current, window_.mean, performance.now(), q);
    if (next === state.current) return;
    if (next.dpr !== state.current.dpr) setDpr(next.dpr);
    active.current = next.activeLights;
    state.current = next;
    status.current = `${q.tier} dpr ${next.dpr.toFixed(2)} lights ${next.activeLights} (governor x${next.steps})`;
    window_.clear();
  });
  return null;
}

/** Ghosts, instanced books and the Spec Wing, all read from the ManorPlan. */
function Props({ plan, files }: { plan: ManorPlan; files: ReturnType<typeof buildFileViews> }) {
  const q = useQuality();
  const reduced = useReducedMotion();
  const ghosts = useMemo(() => {
    const bySubject = new Map(plan.hauntingModel.ghosts.map((g) => [g.subjectId, g]));
    return plan.placements
      .filter((p) => p.kind === "ghost" && p.position)
      .map((p) => {
        const g = p.subjectId ? bySubject.get(p.subjectId) : undefined;
        const label = g ? `${g.path} \u00b7 ${g.markerCount} ${g.markerCount === 1 ? "marker" : "markers"}` : undefined;
        return { p, label };
      });
  }, [plan]);
  const shelfModel = useGlbStatus("bookshelf");
  const shelves = useMemo<BookShelfSpec[]>(
    () =>
      q.glbProps && shelfModel === "ok"
        ? []
        : files.filter((f) => f.kind === "bookshelf").map((f) => ({ ...f.slot, baseY: f.baseY, key: f.id })),
    [files, shelfModel, q.glbProps],
  );
  return (
    <>
      <BookInstances shelves={shelves} />
      {ghosts.map(({ p, label }) => (
        <Ghost key={p.id} id={p.id} position={p.position!} reduced={reduced} label={label} />
      ))}
      <SpecWing plan={plan} reduced={reduced} />
    </>
  );
}

/** The dark ground in the tier's material kind. */
function TierGround({ centre, radius, bounds }: { centre: THREE.Vector3; radius: number; bounds: Box }) {
  const q = useQuality();
  const material = useMemo(() => plainMaterial(q.material, "#120d10"), [q.material]);
  useEffect(() => () => material.dispose(), [material]);
  return <Ground centre={centre} radius={radius} bounds={bounds} material={material} />;
}

/** Renders a ManorPlan and nothing else: no fetching, no computed hauntings. */
export interface ManorSceneProps {
  plan: ManorPlan;
  /** Settings of the active quality tier. Changing the tier remounts the canvas. */
  quality?: QualitySettings;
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

/** True while the page is hidden; rendering pauses then. */
function usePageHidden(): boolean {
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  useEffect(() => {
    const onChange = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return hidden;
}

export function ManorScene({
  plan,
  quality = QUALITY.medium,
  orbitOnly = false,
  focusPlacementId,
  focusNonce,
  panelOpen,
  cameraRef,
  onFirstPersonChange,
  onInspect,
}: ManorSceneProps) {
  const views = useMemo(() => buildRoomViews(plan), [plan]);
  const files = useMemo(() => buildFileViews(plan), [plan]);
  const sites = useMemo(() => warmLightSites(plan, views), [plan, views]);
  const grime = useMemo(() => new Map(views.map((v) => [v.key, v.room ? grimeLevel(v.room.lightLevel) : 0.3])), [views]);
  const bounds = plan.houseBounds;
  const r = boundsRadius(bounds);
  const c = boxCentre(bounds);
  const focusedId = useFocusOutline(focusPlacementId, focusNonce);
  const reduced = useReducedMotion();
  const hidden = usePageHidden();
  const [firstPerson, setFirstPerson] = useState(false);
  const [crosshairId, setCrosshairId] = useState<string | null>(null);
  const activeLights = useRef(quality.pointLights);
  const governorStatus = useRef(quality.tier);
  const handleFirstPerson = useCallback(
    (on: boolean) => {
      setFirstPerson(on);
      onFirstPersonChange?.(on);
    },
    [onFirstPersonChange],
  );
  const startDpr = useMemo(() => governorStart(quality, typeof window === "undefined" ? 1 : window.devicePixelRatio).dpr, [quality]);

  return (
    <Canvas
      key={quality.tier}
      dpr={startDpr}
      frameloop={hidden ? "never" : "always"}
      shadows={quality.shadows === "off" ? false : quality.softShadows ? "soft" : "percentage"}
      gl={{ toneMappingExposure: EXPOSURE, antialias: false, powerPreference: "high-performance", stencil: false }}
      camera={{ fov: 45, near: 0.1, far: Math.max(400, r * 30) }}
      style={{ width: "100%", height: "100%", background: PALETTE.aubergine }}
    >
      <QualityProvider settings={quality}>
        <color attach="background" args={[PALETTE.aubergine]} />
        <fog attach="fog" args={[PALETTE.aubergine, r * 3.5, r * 11]} />
        <CameraController
          plan={plan}
          orbitOnly={orbitOnly}
          focusPlacementId={focusPlacementId}
          focusNonce={focusNonce}
          panelOpen={panelOpen}
          handleRef={cameraRef}
          onFirstPersonChange={handleFirstPerson}
          onInspect={onInspect}
          onCrosshairChange={setCrosshairId}
        />

        {/* Small fill so dark rooms stay readable: cold sky, plum ground. */}
        <hemisphereLight args={[SKY_FILL, PALETTE.line, HEMI_INTENSITY]} />
        <MoonLight bounds={bounds} />
        <PointLightPool sites={sites} active={activeLights} />
        {quality.shadows !== "off" && <StaticShadows plan={plan} />}
        <Precompile plan={plan} />

        <TierGround centre={c} radius={r} bounds={bounds} />
        <MoonSprite centre={c} radius={r} />

        <SelectionProvider onInspect={onInspect} focusedId={focusedId} firstPerson={firstPerson} crosshairId={crosshairId}>
          <Surfaces plan={plan} views={views} />
          <RoomDressing views={views} reduced={reduced} />
          {views.map((v) => (
            <Room key={v.key} view={v} />
          ))}
          <Furniture files={files} grime={grime} />
          <Props plan={plan} files={files} />
        </SelectionProvider>
        <NameplateLayout />
        <Governor active={activeLights} status={governorStatus} />
        <PerfProbe show={wantsPerfOverlay()} tier={governorStatus} />
        <SceneDisposer />

        {/* Soft by design: no multisampling. Bloom reads only light brighter than the lit walls. */}
        <EffectComposer multisampling={0} enableNormalPass={false}>
          {quality.bloom ? (
            <Bloom mipmapBlur levels={quality.bloomLevels} luminanceThreshold={0.75} luminanceSmoothing={0.2} intensity={0.55} radius={0.6} />
          ) : (
            <></>
          )}
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <Grade />
          <Vignette eskil={false} offset={0.3} darkness={0.5} />
          <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={reduced ? 0 : 0.3} />
        </EffectComposer>
      </QualityProvider>
    </Canvas>
  );
}
