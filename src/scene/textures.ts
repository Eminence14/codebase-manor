// Procedural surface textures, generated once at startup. No image files, no
// network. Each texture is linear data, not colour:
//   R: surface detail (luminance multiplier around 0.85, also the bump height)
//   G: a grime mask (damp stains, dirt in seams); shown only as much as the
//      room's staleness asks for, so a fresh room stays clean (rule of meaning)
//   B: copy of R
// The material colour comes from the palette, so a texture never changes a hue.

import * as THREE from "three";

export type SurfaceKind = "plaster" | "boards" | "wood" | "stone";

/** Deterministic 32-bit hash of integer lattice coordinates. */
function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A noise field: values for every texel of an n x n texture, row-major, 0..1. */
type Field = (n: number) => Float32Array;

/**
 * Tileable value noise sampled over the whole texture at once. The lattice
 * wraps every `period` cells. Value noise is separable, so each row first
 * interpolates the lattice in y, then each texel costs one lerp in x.
 * `vScale` stretches the noise along v (vertical streaks).
 */
function noiseField(period: number, seed: number, vScale = 1): Field {
  return (n) => {
    const l = new Float32Array(period * period);
    for (let y = 0; y < period; y++) for (let x = 0; x < period; x++) l[y * period + x] = hash(x, y, seed);
    const xa = new Int32Array(n);
    const xb = new Int32Array(n);
    const sx = new Float32Array(n);
    for (let x = 0; x < n; x++) {
      const fx = ((x + 0.5) / n) * period;
      const x0 = Math.floor(fx);
      const f = fx - x0;
      xa[x] = x0 % period;
      xb[x] = (x0 + 1) % period;
      sx[x] = f * f * (3 - 2 * f);
    }
    const out = new Float32Array(n * n);
    const row = new Float32Array(period);
    for (let y = 0; y < n; y++) {
      const fy = ((y + 0.5) / n) * vScale * period;
      const y0 = Math.floor(fy);
      const f = fy - y0;
      const sy = f * f * (3 - 2 * f);
      const ya = (y0 % period) * period;
      const yb = ((y0 + 1) % period) * period;
      for (let k = 0; k < period; k++) row[k] = l[ya + k] + (l[yb + k] - l[ya + k]) * sy;
      const o = y * n;
      for (let x = 0; x < n; x++) {
        const p = row[xa[x]];
        out[o + x] = p + (row[xb[x]] - p) * sx[x];
      }
    }
    return out;
  };
}

/** Tileable fractal noise: `octaves` layers from `period` cells, each twice as fine. 0..1. */
function fbmField(period: number, octaves: number, seed: number): Field {
  return (n) => {
    const out = new Float32Array(n * n);
    let amp = 0.5;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      const layer = noiseField(period << o, seed + o * 17)(n);
      for (let i = 0; i < out.length; i++) out[i] += layer[i] * amp;
      norm += amp;
      amp *= 0.5;
    }
    for (let i = 0; i < out.length; i++) out[i] /= norm;
    return out;
  };
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/** Fills detail into `detail[i]` and grime into `grime[i]` for every texel of an n x n texture. */
type Painter = (n: number, detail: Float32Array, grime: Float32Array) => void;

/** Plaster: soft mottling, fine grain, peeling patches with a lighter rim, damp stains and drips. */
const plaster: Painter = (n, detail, grime) => {
  const mottle = fbmField(4, 3, 11)(n);
  const grain = noiseField(64, 3)(n);
  const peelF = fbmField(3, 3, 29)(n);
  const dampF = fbmField(2, 3, 47)(n);
  const dripF = noiseField(24, 5, 0.15)(n);
  for (let i = 0; i < n * n; i++) {
    const v = (Math.floor(i / n) + 0.5) / n;
    const patch = smooth(0.62, 0.66, peelF[i]); // inside a peeled patch
    const rim = smooth(0.58, 0.62, peelF[i]) - patch; // lighter edge around it
    const damp = smooth(0.42, 0.7, dampF[i]);
    const drip = smooth(0.7, 0.95, dripF[i]) * (0.4 + 0.6 * v); // streaks thicken downward
    const g = clamp01(damp * 0.85 + drip * 0.5 + patch * 0.3);
    detail[i] = clamp01(0.68 + 0.26 * mottle[i] + 0.1 * (grain[i] - 0.5) - 0.16 * patch + 0.1 * rim - g * 0.05);
    grime[i] = g;
  }
};

/** Floorboards: 6 planks per tile, grain, dark seams, staggered end joints, scuffs and dust. */
const boards: Painter = (n, detail, grime) => {
  const planks = 6;
  const warp = fbmField(8, 2, 3)(n);
  const scuff = fbmField(6, 2, 61)(n);
  const dust = fbmField(3, 2, 73)(n);
  for (let i = 0; i < n * n; i++) {
    const u = ((i % n) + 0.5) / n;
    const v = (Math.floor(i / n) + 0.5) / n;
    const row = Math.floor(v * planks);
    const fv = v * planks - row;
    const offset = hash(row, 1, 91);
    const lengthU = (u + offset) % 1;
    const joint = lengthU < 0.012 || Math.abs(lengthU - 0.5) < 0.006 ? 1 : 0;
    const seam = fv < 0.04 || fv > 0.96 ? 1 : 0;
    const tone = 0.68 + 0.26 * hash(row, lengthU < 0.5 ? 0 : 1, 7);
    const grain = Math.sin((u * 40 + warp[i] * 6 + row) * Math.PI) * 0.5 + 0.5;
    const gap = seam > joint ? seam : joint;
    detail[i] = clamp01(tone + 0.12 * (grain - 0.5) - 0.08 * scuff[i] - 0.55 * gap);
    grime[i] = clamp01(gap * 0.9 + smooth(0.5, 0.8, dust[i]) * 0.6);
  }
};

/** Dark wood for trim and furniture: long grain, knots, worn patches. */
const wood: Painter = (n, detail, grime) => {
  const warp = fbmField(4, 2, 5)(n);
  const fine = noiseField(96, 13)(n);
  const knotF = fbmField(3, 2, 41)(n);
  const wear = fbmField(5, 2, 17)(n);
  for (let i = 0; i < n * n; i++) {
    const u = ((i % n) + 0.5) / n;
    const grain = Math.sin((u * 18 + warp[i] * 4) * Math.PI * 2) * 0.5 + 0.5;
    const knot = smooth(0.78, 0.86, knotF[i]);
    detail[i] = clamp01(0.78 + 0.1 * grain + 0.05 * fine[i] - 0.18 * knot);
    grime[i] = clamp01(smooth(0.55, 0.85, wear[i]) * 0.7);
  }
};

/** Stone for the plinth: running-bond blocks, dark mortar, pitted faces, damp patches. */
const stone: Painter = (n, detail, grime) => {
  const rows = 4;
  const cols = 3;
  const pitsA = noiseField(48, 31)(n);
  const pitsB = fbmField(6, 2, 37)(n);
  const damp = fbmField(2, 2, 83)(n);
  for (let i = 0; i < n * n; i++) {
    const u = ((i % n) + 0.5) / n;
    const v = (Math.floor(i / n) + 0.5) / n;
    const row = Math.floor(v * rows);
    const fv = v * rows - row;
    const shifted = u * cols + (row % 2) * 0.5;
    const col = Math.floor(shifted);
    const fu = shifted - col;
    const mortar = fu < 0.03 || fu > 0.97 || fv < 0.05 || fv > 0.95 ? 1 : 0;
    const block = 0.74 + 0.16 * hash(col % cols, row, 23);
    detail[i] = clamp01(block + pitsA[i] * 0.08 + pitsB[i] * 0.08 - 0.4 * mortar);
    grime[i] = clamp01(mortar * 0.6 + smooth(0.45, 0.8, damp[i]) * 0.7);
  }
};
const PAINTERS: Record<SurfaceKind, Painter> = { plaster, boards, wood, stone };

/**
 * RGBA pixels for a surface texture, size x size. Pure and deterministic:
 * the same kind and size always give the same bytes.
 */
export function surfacePixels(kind: SurfaceKind, size: number): Uint8ClampedArray<ArrayBuffer> {
  const n = Math.max(4, Math.floor(size));
  const out = new Uint8ClampedArray(new ArrayBuffer(n * n * 4));
  const detail = new Float32Array(n * n);
  const grime = new Float32Array(n * n);
  PAINTERS[kind](n, detail, grime);
  for (let i = 0; i < n * n; i++) {
    const d = Math.round(detail[i] * 255);
    const o = i * 4;
    out[o] = d;
    out[o + 1] = Math.round(grime[i] * 255);
    out[o + 2] = d;
    out[o + 3] = 255;
  }
  return out;
}

const cache = new Map<string, THREE.Texture>();

/**
 * The repeat-wrapped, mipmapped texture for a surface kind, drawn onto a
 * canvas once and shared by every material that uses it.
 */
export function surfaceTexture(kind: SurfaceKind, size: number, anisotropy: number): THREE.Texture {
  const key = `${kind}:${size}:${anisotropy}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const pixels = surfacePixels(kind, size);
  let texture: THREE.Texture;
  const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
  const ctx = canvas?.getContext("2d");
  if (canvas && ctx) {
    canvas.width = size;
    canvas.height = size;
    ctx.putImageData(new ImageData(pixels, size, size), 0, 0);
    texture = new THREE.CanvasTexture(canvas);
  } else {
    texture = new THREE.DataTexture(new Uint8Array(pixels.buffer), size, size, THREE.RGBAFormat);
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
  }
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.NoColorSpace; // data, not colour
  texture.anisotropy = anisotropy;
  texture.name = `surface-${kind}`;
  cache.set(key, texture);
  return texture;
}
