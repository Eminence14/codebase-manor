import { useEffect, useMemo, type MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { PALETTE } from "./lighting";

/** Live render statistics, also published on `window.__manorPerf` for scripted checks. */
export interface PerfStats {
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
  programs: number;
  textures: number;
  geometries: number;
  tier: string;
  dpr: number;
  /** Main-thread time of the last frames (update and render submit), ms. -1 until measured. */
  cpuMs: number;
  /** GPU time of the last frames from EXT_disjoint_timer_query_webgl2, ms; -1 when unavailable. */
  gpuMs: number;
}

declare global {
  interface Window {
    __manorPerf?: PerfStats;
  }
}

/** True when the page URL asks for the perf overlay (`?debug=perf`). */
export function wantsPerfOverlay(search: string = typeof location === "undefined" ? "" : location.search): boolean {
  try {
    return new URLSearchParams(search).getAll("debug").some((v) => v.split(",").includes("perf"));
  } catch {
    return false;
  }
}

/**
 * Reads `renderer.info` once per frame. Auto reset is switched off so the
 * counts cover every render call of a frame (scene, post-processing passes),
 * not just the last one; the totals of frame N-1 are read and reset at the
 * start of frame N. Writes the overlay text directly, a few times a second,
 * so it causes no React renders and no per-frame allocations.
 */
export function PerfProbe({ show, tier }: { show: boolean; tier: MutableRefObject<string> }) {
  const gl = useThree((s) => s.gl);
  const stats = useMemo<PerfStats>(
    () => ({ fps: 0, frameMs: 0, calls: 0, triangles: 0, programs: 0, textures: 0, geometries: 0, tier: tier.current, dpr: 1, cpuMs: -1, gpuMs: -1 }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const acc = useMemo(
    () => ({
      frames: 0,
      elapsed: 0,
      el: null as HTMLDivElement | null,
      start: 0,
      cpu: 0,
      cpuFrames: 0,
      gpu: 0,
      gpuFrames: 0,
      query: null as WebGLQuery | null,
      pending: [] as WebGLQuery[],
    }),
    [],
  );

  useEffect(() => {
    gl.info.autoReset = false;
    if (typeof window !== "undefined") window.__manorPerf = stats;
    let el: HTMLDivElement | null = null;
    if (show && typeof document !== "undefined") {
      el = document.createElement("div");
      el.setAttribute("aria-hidden", "true");
      Object.assign(el.style, {
        position: "fixed",
        left: "8px",
        bottom: "8px",
        zIndex: "40",
        font: "12px/1.35 ui-monospace, Consolas, monospace",
        color: PALETTE.bone,
        background: "rgba(36,27,32,0.85)",
        border: `1px solid ${PALETTE.line}`,
        borderRadius: "6px",
        padding: "6px 8px",
        whiteSpace: "pre",
        pointerEvents: "none",
      });
      document.body.appendChild(el);
      acc.el = el;
    }
    return () => {
      gl.info.autoReset = true;
      el?.remove();
      acc.el = null;
    };
  }, [gl, show, stats, acc]);

  // GPU timing, only with the overlay on: one TIME_ELAPSED query per frame, read back a few frames later.
  const timer = useMemo(() => {
    if (!show) return null;
    const ctx = gl.getContext() as WebGL2RenderingContext;
    const ext = ctx.getExtension?.("EXT_disjoint_timer_query_webgl2") as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
    return ext && typeof ctx.createQuery === "function" ? { ctx, ext } : null;
  }, [gl, show]);

  useFrame((_, delta) => {
    acc.start = performance.now();
    if (timer) {
      const { ctx, ext } = timer;
      // Collect finished queries.
      while (acc.pending.length && ctx.getQueryParameter(acc.pending[0], ctx.QUERY_RESULT_AVAILABLE)) {
        const q = acc.pending.shift()!;
        if (!ctx.getParameter(ext.GPU_DISJOINT_EXT)) {
          acc.gpu += ctx.getQueryParameter(q, ctx.QUERY_RESULT) / 1e6;
          acc.gpuFrames++;
        }
        ctx.deleteQuery(q);
      }
      if (acc.pending.length < 8) {
        acc.query = ctx.createQuery();
        if (acc.query) ctx.beginQuery(ext.TIME_ELAPSED_EXT, acc.query);
      }
    }
    const info = gl.info;
    stats.calls = info.render.calls;
    stats.triangles = info.render.triangles;
    stats.programs = info.programs ? info.programs.length : 0;
    stats.textures = info.memory.textures;
    stats.geometries = info.memory.geometries;
    stats.dpr = gl.getPixelRatio();
    stats.tier = tier.current;
    info.reset();
    acc.frames++;
    acc.elapsed += delta;
    if (acc.elapsed >= 0.5) {
      stats.fps = Math.round(acc.frames / acc.elapsed);
      stats.frameMs = Math.round((acc.elapsed / acc.frames) * 10000) / 10;
      acc.frames = 0;
      acc.elapsed = 0;
      if (acc.cpuFrames) stats.cpuMs = Math.round((acc.cpu / acc.cpuFrames) * 100) / 100;
      if (acc.gpuFrames) stats.gpuMs = Math.round((acc.gpu / acc.gpuFrames) * 100) / 100;
      acc.cpu = acc.cpuFrames = acc.gpu = acc.gpuFrames = 0;
      if (acc.el) {
        acc.el.textContent =
          `fps ${stats.fps}  ${stats.frameMs} ms  cpu ${stats.cpuMs} ms  gpu ${stats.gpuMs < 0 ? "n/a" : stats.gpuMs + " ms"}\n` +
          `calls ${stats.calls}  tris ${stats.triangles}\n` +
          `programs ${stats.programs}  textures ${stats.textures}  geoms ${stats.geometries}\n` +
          `tier ${stats.tier}  dpr ${stats.dpr.toFixed(2)}`;
      }
    }
  }, -1000);

  // Runs after the composer has rendered the frame.
  useFrame(() => {
    acc.cpu += performance.now() - acc.start;
    acc.cpuFrames++;
    if (timer && acc.query) {
      timer.ctx.endQuery(timer.ext.TIME_ELAPSED_EXT);
      acc.pending.push(acc.query);
      acc.query = null;
    }
  }, 1000);

  return null;
}
