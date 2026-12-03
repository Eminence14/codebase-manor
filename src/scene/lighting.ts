// Pure lighting and dust helpers for the Manor_Scene. No React, no three, no
// DOM, so they can be unit tested in Node. Every fact comes from the
// HauntingModel inside the ManorPlan; nothing is computed afresh here.

import type { DustLevel, StalenessTier } from "../core/types";

/** Palette values from the spooky-but-readable steering. */
export const PALETTE = {
  aubergine: "#1a1317",
  panel: "#241b20",
  line: "#3a2d33",
  bone: "#ece4d6",
  dustyGrey: "#514945",
  darkWood: "#2a1d18",
  waxRed: "#d2412f",
  flameGold: "#f2c46b",
  moss: "#8fa173",
  moonBlue: "#8ea6ff",
} as const;

/** Largest fill intensity, reached at Light_Level 1 (Requirement 10.2). */
export const MAX_FILL_INTENSITY = 0.9;

/**
 * Smallest room fill, as a share of the full fill. Even an Ancient room keeps
 * this much light so its walls, props and Ghosts stay readable.
 */
export const ROOM_MIN_FILL = 0.3;

/**
 * Readable room fill on [ROOM_MIN_FILL, 1]: the floor plus the Light_Level
 * share above it. Strictly increasing in Light_Level, so a staler room is
 * always dimmer, but never black. Out-of-range and non-finite levels clamp.
 */
export function roomFill(lightLevel: number): number {
  const level = Number.isFinite(lightLevel) ? Math.min(1, Math.max(0, lightLevel)) : 0;
  return ROOM_MIN_FILL + (1 - ROOM_MIN_FILL) * level;
}

/**
 * How grimy a room's surfaces look, from its Light_Level: 0 for a Fresh room
 * (level 1.0), 1 for an Ancient one (level 0.1). Strictly decreasing in the
 * level, so staler is always grimier. Drives damp stains, darker corners and
 * desaturation; nothing else may make a surface grimy (rule of meaning).
 */
export function grimeLevel(lightLevel: number): number {
  if (!Number.isFinite(lightLevel)) return 1;
  return Math.min(1, Math.max(0, (1 - lightLevel) / 0.9));
}

/**
 * Grime of the Spec Wing, from spec state: a boarded wing (no .kiro folder)
 * is fully neglected; a lit wing gathers dust with its share of open tasks.
 */
export function wingGrime(boarded: boolean, open: number, total: number): number {
  if (boarded) return 1;
  if (!Number.isFinite(open) || !Number.isFinite(total) || total <= 0) return 0.5;
  return Math.min(1, Math.max(0, open / total)) * 0.6;
}

/** Size of the fixed warm Point_Light_Pool (Requirements 10.6, 19.6). */
export const POINT_LIGHT_POOL = 8;

/** Largest HSL saturation of any warm light tint (Requirement 10.5). */
export const MAX_WARM_SATURATION = 0.35;

/**
 * Fill intensity of a Room: its Light_Level times one shared maximum. Strictly
 * increasing in Light_Level on [0, 1], so a lower level is always dimmer
 * (Requirements 10.2, 10.11). Out-of-range and non-finite levels are clamped.
 */
export function fillIntensity(lightLevel: number): number {
  if (!Number.isFinite(lightLevel)) return 0;
  const clamped = Math.min(1, Math.max(0, lightLevel));
  return clamped * MAX_FILL_INTENSITY;
}

function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): string => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Warm tint for candles and Fresh rooms: HSL saturation 30%, at most 35%. */
export const WARM_TINT = hslToHex(34, 0.3, 0.72);
/** Cold tint for Stale and Ancient fill light: desaturated Moon blue. */
export const COLD_TINT = hslToHex(224, 0.3, 0.72);
/** Neutral tint for Quiet rooms and the Hall without data. */
export const NEUTRAL_TINT = PALETTE.bone;

/** Tint of a Room's fill light: cold for Stale and Ancient (Requirement 10.3). */
export function fillTint(tier: StalenessTier): string {
  if (tier === "stale" || tier === "ancient") return COLD_TINT;
  if (tier === "fresh") return WARM_TINT;
  return NEUTRAL_TINT;
}

/** Warm point lights serve only Fresh and Quiet rooms (and candles). Stale and Ancient rooms stay cold. */
export function isWarmRoom(tier: StalenessTier): boolean {
  return tier === "fresh" || tier === "quiet";
}

/** Wall colour: Dusty grey everywhere, matte. Neglect shows in the light, not the paint. */
export function wallColour(_tier: StalenessTier | null): string {
  return PALETTE.dustyGrey;
}

// ---------------------------------------------------------------------------
// Dust (Requirements 10.7 to 10.10)
// ---------------------------------------------------------------------------

const DUST_MOTES: Record<DustLevel, number> = {
  none: 0,
  light: 40,
  heavy: 120,
  "dust-sheets": 200,
};

export function dustMoteCount(level: DustLevel): number {
  return DUST_MOTES[level] ?? 0;
}

export function hasCobwebs(level: DustLevel): boolean {
  return level === "heavy" || level === "dust-sheets";
}

export function hasDustSheets(level: DustLevel): boolean {
  return level === "dust-sheets";
}

/** Small deterministic PRNG (mulberry32) so mote positions are stable. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Fixed starting positions for `count` dust motes inside a box, kept 0.3 from
 * the walls. Same seed and box give the same positions, which is also the
 * static layout used under Reduced_Motion (Requirement 13.4).
 */
export function dustMotePositions(
  seed: string,
  count: number,
  box: { x: number; y: number; z: number; width: number; height: number; depth: number },
): Vec3[] {
  const rand = mulberry32(hashString(seed));
  const m = 0.3;
  const out: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      x: box.x + m + rand() * Math.max(0, box.width - 2 * m),
      y: box.y + 0.3 + rand() * Math.max(0, box.height - 0.6),
      z: box.z + m + rand() * Math.max(0, box.depth - 2 * m),
    });
  }
  return out;
}

/** Slow drift offset of mote `i` at time `t` seconds; at most 0.15 per axis. */
export function dustMoteDrift(i: number, t: number): Vec3 {
  const p = i * 1.7;
  return {
    x: Math.sin(t * 0.15 + p) * 0.15,
    y: Math.sin(t * 0.11 + p * 1.3) * 0.1,
    z: Math.cos(t * 0.13 + p * 0.7) * 0.15,
  };
}

// ---------------------------------------------------------------------------
// Point light pool (Requirements 10.6, 19.6)
// ---------------------------------------------------------------------------

export interface LightSite {
  position: Vec3;
  /** Light intensity when the site is assigned to a pool light. */
  intensity: number;
}

/**
 * Assign the nearest `pool` sites to the camera. Always returns exactly `pool`
 * entries: the site index for a used light, or null for a spare one, so the
 * scene keeps the same number of lights every frame. Ties break on site index.
 */
export function assignPointLights(
  sites: ReadonlyArray<LightSite>,
  camera: Vec3,
  pool: number = POINT_LIGHT_POOL,
): Array<number | null> {
  const ranked = sites
    .map((s, index) => ({
      index,
      d:
        (s.position.x - camera.x) ** 2 +
        (s.position.y - camera.y) ** 2 +
        (s.position.z - camera.z) ** 2,
    }))
    .sort((a, b) => a.d - b.d || a.index - b.index);
  const out: Array<number | null> = [];
  for (let i = 0; i < pool; i++) out.push(i < ranked.length ? ranked[i].index : null);
  return out;
}
