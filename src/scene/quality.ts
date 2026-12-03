// Quality tiers, the starting-tier choice and the adaptive frame-time governor.
// Everything except `readDeviceInfo` and the storage helpers is pure, so tier
// selection can be property-tested in Node. See .kiro/steering/performance.md.

export type QualityTier = "low" | "medium" | "high";
export const TIERS: readonly QualityTier[] = ["low", "medium", "high"];

export interface QualitySettings {
  tier: QualityTier;
  /** Pixel ratio range: the renderer uses min(devicePixelRatio, dprMax); the governor may drop to dprMin. */
  dprMin: number;
  dprMax: number;
  /** "off": no shadow map. "static": rendered once per plan, never per frame. */
  shadows: "off" | "static";
  shadowMapSize: 0 | 1024 | 2048;
  /** Soft (PCFSoft) or plain PCF filtering of the static shadow map. */
  softShadows: boolean;
  /** Size of the fixed warm point-light pool; fixed per tier so shaders never recompile on the fly. */
  pointLights: number;
  /** Multisampling of the post-processing buffer. Always 0: the soft look is wanted. */
  msaa: 0;
  bloom: boolean;
  /** Mipmap levels of the bloom blur (fewer is cheaper). */
  bloomLevels: number;
  /** Curve detail of round props (ghosts, flames, halos): 0 coarse, 1 fine. */
  smoothness: 0 | 1;
  /** Surface material: Lambert (per-vertex light, no specular) or Standard (per-pixel, rough). */
  material: "lambert" | "standard";
  /** Use the Draco GLB prop models (instanced) instead of instanced primitive builds. */
  glbProps: boolean;
  /** Edge length of the procedural surface textures, in pixels. */
  textureSize: 256 | 512;
  anisotropy: number;
}

export const QUALITY: Readonly<Record<QualityTier, Readonly<QualitySettings>>> = {
  low: {
    tier: "low",
    dprMin: 0.7,
    dprMax: 0.85,
    shadows: "off",
    shadowMapSize: 0,
    softShadows: false,
    pointLights: 3,
    msaa: 0,
    bloom: false,
    bloomLevels: 0,
    smoothness: 0,
    material: "lambert",
    glbProps: false,
    textureSize: 256,
    anisotropy: 2,
  },
  medium: {
    tier: "medium",
    dprMin: 0.85,
    dprMax: 1,
    shadows: "static",
    shadowMapSize: 1024,
    softShadows: false,
    pointLights: 5,
    msaa: 0,
    bloom: true,
    bloomLevels: 4,
    smoothness: 1,
    material: "standard",
    glbProps: false,
    textureSize: 256,
    anisotropy: 2,
  },
  high: {
    tier: "high",
    dprMin: 1,
    dprMax: 1.5,
    shadows: "static",
    shadowMapSize: 2048,
    softShadows: true,
    pointLights: 8,
    msaa: 0,
    bloom: true,
    bloomLevels: 6,
    smoothness: 1,
    material: "standard",
    glbProps: true,
    textureSize: 512,
    anisotropy: 2,
  },
};

export function isTier(value: unknown): value is QualityTier {
  return value === "low" || value === "medium" || value === "high";
}

// ---------------------------------------------------------------------------
// Starting tier
// ---------------------------------------------------------------------------

/** What the browser says about the device. Every field may be missing or of any type. */
export interface DeviceInfo {
  hardwareConcurrency?: unknown;
  deviceMemory?: unknown;
  renderer?: unknown;
  userAgent?: unknown;
}

export type GpuClass = "software" | "mobile" | "integrated" | "discrete" | "unknown";

/** Sorts a WebGL renderer string into a GPU class. Total: any input gives a class. */
export function classifyRenderer(renderer: unknown, userAgent: unknown = ""): GpuClass {
  const r = typeof renderer === "string" ? renderer : "";
  const ua = typeof userAgent === "string" ? userAgent : "";
  if (/swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen/i.test(r)) return "software";
  if (/adreno|mali|powervr|apple gpu|videocore|tegra|sgx|immortalis|xclipse/i.test(r)) return "mobile";
  if (/android|iphone|ipad|ipod|mobile/i.test(ua)) return "mobile";
  // Intel Arc is a discrete GPU; every other Intel part is integrated.
  if (/intel.*\barc\b/i.test(r)) return "discrete";
  if (/intel|\buhd\b|\biris\b/i.test(r)) return "integrated";
  if (/nvidia|geforce|\brtx\b|\bgtx\b|quadro|radeon\s*(rx|pro|r9|vii)|apple m\d/i.test(r)) return "discrete";
  if (/radeon/i.test(r)) return "integrated"; // "AMD Radeon(TM) Graphics" APUs
  return "unknown";
}

function finitePositive(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * The starting tier for a device. Deterministic and total: it never throws
 * and returns a tier for any input, including missing or junk fields.
 * Software, mobile and Intel integrated GPUs start on low.
 */
export function detectTier(info: DeviceInfo | null | undefined): QualityTier {
  const d: DeviceInfo = info && typeof info === "object" ? info : {};
  const gpu = classifyRenderer(d.renderer, d.userAgent);
  if (gpu === "software" || gpu === "mobile" || gpu === "integrated") return "low";
  const cores = finitePositive(d.hardwareConcurrency);
  const memory = finitePositive(d.deviceMemory);
  if ((cores !== null && cores <= 2) || (memory !== null && memory <= 2)) return "low";
  if (gpu === "unknown" && memory !== null && memory <= 4) return "low";
  if (gpu === "discrete" && (cores === null || cores >= 8) && (memory === null || memory >= 8)) return "high";
  return "medium";
}

/** `?quality=low|medium|high` from a query string; null when absent or invalid. Never throws. */
export function parseQualityParam(search: unknown): QualityTier | null {
  if (typeof search !== "string") return null;
  try {
    const v = new URLSearchParams(search).get("quality");
    return isTier(v) ? v : null;
  } catch {
    return null;
  }
}

/** The stored choice: a tier, "auto", or null. */
export type QualityChoice = QualityTier | "auto";

/** URL override first, then the visitor's stored choice, then detection. */
export function initialTier(options: { override?: unknown; stored?: unknown; detected: QualityTier }): QualityTier {
  if (isTier(options.override)) return options.override;
  if (isTier(options.stored)) return options.stored;
  return isTier(options.detected) ? options.detected : "low";
}

// ---------------------------------------------------------------------------
// Adaptive governor
// ---------------------------------------------------------------------------

/** Frame time above which the governor steps down, in ms (about 42 fps). */
export const SLOW_FRAME_MS = 24;
/** Smallest time between two governor steps, in ms. */
export const GOVERNOR_COOLDOWN_MS = 3000;
/** Lowest pixel ratio the governor will use on any tier. */
export const DPR_FLOOR = 0.6;

/**
 * What the governor may change at run time without recompiling a shader:
 * the pixel ratio and how many lights of the fixed pool are lit. Material
 * kind, pool size and shadow map stay as the tier set them.
 */
export interface GovernorState {
  dpr: number;
  activeLights: number;
  /** Time of the last step, in ms; -Infinity before the first. */
  lastStep: number;
  /** Number of steps taken, for the overlay. */
  steps: number;
}

export function governorStart(settings: QualitySettings, devicePixelRatio: number): GovernorState {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return {
    dpr: Math.max(settings.dprMin, Math.min(settings.dprMax, dpr)),
    activeLights: settings.pointLights,
    lastStep: Number.NEGATIVE_INFINITY,
    steps: 0,
  };
}

/**
 * One governor decision. Steps down only, at most once per cooldown, while
 * the average frame time stays above SLOW_FRAME_MS: first the pixel ratio to
 * the tier's floor, then lights down to the low tier's count, then the pixel
 * ratio to DPR_FLOOR. Returns the same object when nothing changes.
 */
export function governorStep(
  state: GovernorState,
  averageFrameMs: number,
  now: number,
  settings: QualitySettings,
): GovernorState {
  if (!Number.isFinite(averageFrameMs) || averageFrameMs <= SLOW_FRAME_MS) return state;
  if (!(now - state.lastStep >= GOVERNOR_COOLDOWN_MS)) return state;
  const step = (patch: Partial<GovernorState>): GovernorState => ({ ...state, ...patch, lastStep: now, steps: state.steps + 1 });
  const r = (x: number) => Math.round(x * 100) / 100;
  if (state.dpr > settings.dprMin + 1e-6) return step({ dpr: r(Math.max(settings.dprMin, state.dpr - 0.15)) });
  if (state.activeLights > QUALITY.low.pointLights) return step({ activeLights: Math.max(QUALITY.low.pointLights, state.activeLights - 1) });
  if (state.dpr > DPR_FLOOR + 1e-6) return step({ dpr: r(Math.max(DPR_FLOOR, state.dpr - 0.1)) });
  return state;
}

/**
 * Rolling mean of frame times over a fixed window, in a preallocated ring
 * buffer: pushing a sample allocates nothing.
 */
export class FrameWindow {
  private readonly samples: Float64Array;
  private index = 0;
  private count = 0;
  private sum = 0;

  constructor(size = 90) {
    this.samples = new Float64Array(Math.max(1, Math.floor(size)));
  }

  push(ms: number): void {
    const v = Number.isFinite(ms) && ms >= 0 ? Math.min(ms, 1000) : 0;
    if (this.count === this.samples.length) this.sum -= this.samples[this.index];
    else this.count++;
    this.samples[this.index] = v;
    this.sum += v;
    this.index = (this.index + 1) % this.samples.length;
  }

  /** True once the window has been filled. */
  get full(): boolean {
    return this.count === this.samples.length;
  }

  get mean(): number {
    return this.count === 0 ? 0 : this.sum / this.count;
  }

  clear(): void {
    this.index = 0;
    this.count = 0;
    this.sum = 0;
  }
}

// ---------------------------------------------------------------------------
// Browser glue (not pure)
// ---------------------------------------------------------------------------

export const QUALITY_STORAGE_KEY = "codebase-manor.quality";

/** Reads the navigator fields and the WebGL renderer string. Never throws. */
export function readDeviceInfo(): DeviceInfo {
  const info: DeviceInfo = {};
  try {
    if (typeof navigator !== "undefined") {
      info.hardwareConcurrency = navigator.hardwareConcurrency;
      info.deviceMemory = (navigator as Navigator & { deviceMemory?: unknown }).deviceMemory;
      info.userAgent = navigator.userAgent;
    }
    if (typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
      if (gl) {
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        info.renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    }
  } catch {
    // Missing fields fall back inside detectTier.
  }
  return info;
}

export function loadQualityChoice(): QualityChoice {
  try {
    const v = typeof localStorage === "undefined" ? null : localStorage.getItem(QUALITY_STORAGE_KEY);
    return isTier(v) ? v : "auto";
  } catch {
    return "auto";
  }
}

export function saveQualityChoice(choice: QualityChoice): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (choice === "auto") localStorage.removeItem(QUALITY_STORAGE_KEY);
    else localStorage.setItem(QUALITY_STORAGE_KEY, choice);
  } catch {
    // Storage can be disabled; the choice then lasts for this page only.
  }
}
