import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AudioController, type AudioState } from "./audio/AudioController";
import { makeIngestionError } from "./core/errors";
import { buildHauntingModel } from "./core/hauntings";
import { buildManorPlan } from "./core/plan";
import type { DemoRepoRef, IngestionError, ManorPlan, RepoSnapshot } from "./core/types";
import { loadDemoRepo } from "./data/demoLoader";
import { ingestRepo } from "./data/ingestionService";
import { detectOrbitOnlyDefault } from "./scene/cameraMath";
import {
  QUALITY,
  detectTier,
  initialTier,
  isTier,
  loadQualityChoice,
  parseQualityParam,
  readDeviceInfo,
  saveQualityChoice,
  type QualityChoice,
} from "./scene/quality";
import type { CameraHandle } from "./scene/CameraController";
import { Hud } from "./ui/Hud";
import { InspectPanel } from "./ui/InspectPanel";
import { LandingPage } from "./ui/LandingPage";
import { LoadingDisplay } from "./ui/LoadingDisplay";
import { ReportPanel } from "./ui/ReportPanel";

// The 3D scene (three, react-three-fiber, postprocessing) loads only when a manor is opened,
// so the landing page stays light.
const ManorScene = lazy(() => import("./scene/ManorScene").then((m) => ({ default: m.ManorScene })));

type Screen =
  | { name: "landing" }
  | { name: "loading"; stage: number }
  | { name: "error"; error: IngestionError }
  | { name: "manor"; plan: ManorPlan };

function isIngestionError(value: RepoSnapshot | IngestionError): value is IngestionError {
  return "kind" in value && "demoRepos" in value;
}

/** True when a WebGL context can be created in this browser. */
function canCreateWebGL(): boolean {
  try {
    if (typeof document === "undefined") return false;
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as
      | WebGLRenderingContext
      | WebGL2RenderingContext
      | null;
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function ManorApp() {
  const [screen, setScreen] = useState<Screen>({ name: "landing" });
  const [lastInput, setLastInput] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef(0);

  const [orbitOnly, setOrbitOnly] = useState<boolean>(() => detectOrbitOnlyDefault());
  const [inFirstPerson, setInFirstPerson] = useState(false);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [focusPlacementId, setFocusPlacementId] = useState<string | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const cameraRef = useRef<CameraHandle | null>(null);

  const [audioState, setAudioState] = useState<AudioState>("muted");
  const audioRef = useRef<AudioController | null>(null);

  const webgl = useMemo(() => canCreateWebGL(), []);

  // Quality tier: ?quality= first, then the stored choice, then what this device can do.
  const autoTier = useMemo(() => detectTier(readDeviceInfo()), []);
  const [qualityChoice, setQualityChoice] = useState<QualityChoice>(() => {
    const override = parseQualityParam(typeof location === "undefined" ? "" : location.search);
    return override ?? loadQualityChoice();
  });
  const tier = initialTier({ override: isTier(qualityChoice) ? qualityChoice : null, detected: autoTier });
  const onQualityChange = useCallback((choice: QualityChoice) => {
    setQualityChoice(choice);
    saveQualityChoice(choice);
  }, []);

  const disposeAudio = useCallback(() => {
    audioRef.current?.dispose();
    audioRef.current = null;
    setAudioState("muted");
  }, []);

  const resetManorState = useCallback(() => {
    setInFirstPerson(false);
    setInspectId(null);
    setReportOpen(false);
    setFocusPlacementId(null);
    setFocusNonce(0);
    disposeAudio();
  }, [disposeAudio]);

  // Abort any request in flight and release audio when the app unmounts.
  useEffect(
    () => () => {
      abortRef.current?.abort();
      audioRef.current?.dispose();
    },
    [],
  );

  const run = useCallback(
    async (load: (signal: AbortSignal) => Promise<RepoSnapshot | IngestionError>) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const id = ++runRef.current;
      const current = () => id === runRef.current && !controller.signal.aborted;

      resetManorState();
      setScreen({ name: "loading", stage: 0 });
      try {
        const result = await load(controller.signal);
        if (!current()) return;
        if (isIngestionError(result)) {
          setScreen({ name: "error", error: result });
          return;
        }
        setScreen({ name: "loading", stage: 1 });
        const model = buildHauntingModel(result);
        if (!current()) return;
        setScreen({ name: "loading", stage: 2 });
        const plan = buildManorPlan(result, model);
        if (!current()) return;
        setScreen({ name: "manor", plan });
      } catch {
        if (!current()) return;
        setScreen({ name: "error", error: makeIngestionError("not-found") });
      } finally {
        if (abortRef.current === controller && id === runRef.current && controller.signal.aborted) {
          abortRef.current = null;
        }
      }
    },
    [resetManorState],
  );

  const onSubmit = useCallback(
    (text: string) => {
      setLastInput(text);
      void run((signal) => ingestRepo(text, { signal }));
    },
    [run],
  );

  const onDemo = useCallback(
    (demo: DemoRepoRef) => {
      setLastInput(`${demo.owner}/${demo.repo}`);
      void run(() => loadDemoRepo(demo.id));
    },
    [run],
  );

  const onCancel = useCallback(() => {
    runRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    setScreen({ name: "landing" });
  }, []);

  const onNewRepo = useCallback(() => {
    runRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    resetManorState();
    setScreen({ name: "landing" });
  }, [resetManorState]);

  const onToggleSound = useCallback(() => {
    if (!audioRef.current) {
      const controller = new AudioController();
      controller.subscribe(setAudioState);
      audioRef.current = controller;
    }
    void audioRef.current.toggle();
  }, []);

  const onFocusPlacement = useCallback((placementId: string) => {
    setFocusPlacementId(placementId);
    setFocusNonce((n) => n + 1);
  }, []);

  if (screen.name === "landing" || screen.name === "error") {
    return (
      <LandingPage
        onSubmit={onSubmit}
        onDemo={onDemo}
        error={screen.name === "error" ? screen.error : null}
        initialInput={lastInput}
      />
    );
  }

  if (screen.name === "loading") {
    return <LoadingDisplay stageIndex={screen.stage} onCancel={onCancel} />;
  }

  const { plan } = screen;

  // No WebGL: the full-page report is the only view. It carries the single
  // "3D view is unavailable" statement.
  if (!webgl) {
    return (
      <div className="manor-app manor-app--fallback">
        <ReportPanel plan={plan} mode="fullpage" />
        <button type="button" className="hud__button" onClick={onNewRepo}>
          New repo
        </button>
      </div>
    );
  }

  return (
    <div className="manor-app" style={{ position: "relative", width: "100%", height: "100vh" }}>
      <Suspense fallback={<LoadingDisplay stageIndex={2} onCancel={onNewRepo} />}>
        <ManorScene
          plan={plan}
          quality={QUALITY[tier]}
          orbitOnly={orbitOnly}
          focusPlacementId={focusPlacementId}
          focusNonce={focusNonce}
          panelOpen={inspectId !== null || reportOpen}
          cameraRef={cameraRef}
          onFirstPersonChange={setInFirstPerson}
          onInspect={setInspectId}
        />
      </Suspense>
      <Hud
        inFirstPerson={inFirstPerson}
        orbitOnly={orbitOnly}
        audioState={audioState}
        reportOpen={reportOpen}
        onBackToExterior={() => cameraRef.current?.backToExterior()}
        onToggleOrbitOnly={() => setOrbitOnly((v) => !v)}
        onToggleSound={onToggleSound}
        onToggleReport={() => setReportOpen((v) => !v)}
        onNewRepo={onNewRepo}
        quality={qualityChoice}
        autoTier={autoTier}
        onQualityChange={onQualityChange}
      />
      <InspectPanel plan={plan} placementId={inspectId} onClose={() => setInspectId(null)} />
      <ReportPanel plan={plan} open={reportOpen} onFocusPlacement={onFocusPlacement} />
    </div>
  );
}

export default ManorApp;
