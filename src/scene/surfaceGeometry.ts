// Merges many static boxes into one set of vertex arrays, so all walls (or all
// floors, or all trim) draw in one call. Pure: no three, no DOM.
//
// Each face is split into a 3 x 3 grid with an edge band, and the band's
// outer vertices are darkened: a baked ambient-occlusion look on wall and
// floor edges and in room corners. UVs are planar in world units, so the
// texture tiles evenly across walls of any size.

export type Rgb = readonly [number, number, number];

export interface SurfaceBox {
  /** Minimum corner and size, World_Units. */
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
  /** Linear RGB multiplier (palette colour already in the material; this tints and darkens). */
  colour: Rgb;
  /** 0 clean .. 1 fully grimy: scales the texture's stain mask in the shader. */
  grime: number;
  /** Emissive fill, linear RGB. */
  fill: Rgb;
  /** Edge darkening, 0 none .. 1 black edges. */
  ao: number;
  /** Rotation about the z axis through the box centre, radians (roof beams). */
  rotationZ?: number;
  /** Faces to leave out, e.g. ["+z"] for the open front. */
  skip?: ReadonlyArray<FaceName>;
}

export type FaceName = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";

export interface SurfaceArrays {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  colors: Float32Array;
  grime: Float32Array;
  fill: Float32Array;
  index: Uint32Array;
}

/** Width of the darkened edge band, World_Units. */
export const AO_BAND = 0.35;

/** Grid stops along one face side: 0, band, L - band, L (or 0, L/2, L on a narrow side). */
function stops(length: number): number[] {
  if (length > AO_BAND * 2.5) return [0, AO_BAND, length - AO_BAND, length];
  return [0, length / 2, length];
}

interface FaceDef {
  name: FaceName;
  normal: [number, number, number];
  /** Builds a local point (relative to the min corner) from face coordinates s, t. */
  point: (s: number, t: number, w: number, h: number, d: number) => [number, number, number];
  /** Face side lengths along s and t. */
  size: (w: number, h: number, d: number) => [number, number];
  /** World UV for a world point. */
  uv: (p: [number, number, number]) => [number, number];
}

// Winding is counter-clockwise seen from outside, for every face.
const FACES: FaceDef[] = [
  { name: "+x", normal: [1, 0, 0], point: (s, t, w) => [w, t, s], size: (_w, h, d) => [d, h], uv: (p) => [-p[2], p[1]] },
  { name: "-x", normal: [-1, 0, 0], point: (s, t) => [0, t, s], size: (_w, h, d) => [d, h], uv: (p) => [p[2], p[1]] },
  { name: "+y", normal: [0, 1, 0], point: (s, t, _w, h) => [s, h, t], size: (w, _h, d) => [w, d], uv: (p) => [p[0], -p[2]] },
  { name: "-y", normal: [0, -1, 0], point: (s, t) => [s, 0, t], size: (w, _h, d) => [w, d], uv: (p) => [p[0], p[2]] },
  { name: "+z", normal: [0, 0, 1], point: (s, t, _w, _h, d) => [s, t, d], size: (w, h) => [w, h], uv: (p) => [p[0], p[1]] },
  { name: "-z", normal: [0, 0, -1], point: (s, t) => [s, t, 0], size: (w, h) => [w, h], uv: (p) => [-p[0], p[1]] },
];

/** Whether the face's (s, t) basis is clockwise seen from outside, so the triangle winding flips. */
function flips(face: FaceDef): boolean {
  const a = face.point(0, 0, 1, 1, 1);
  const b = face.point(1, 0, 1, 1, 1);
  const c = face.point(0, 1, 1, 1, 1);
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  return n[0] * face.normal[0] + n[1] * face.normal[1] + n[2] * face.normal[2] < 0;
}

const FLIPS = new Map(FACES.map((f) => [f.name, flips(f)]));

/**
 * Builds merged vertex arrays for `boxes`. `tile` is the world size of one
 * texture repeat. Non-finite or non-positive sizes are skipped.
 */
export function buildSurface(boxes: ReadonlyArray<SurfaceBox>, tile = 2): SurfaceArrays {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const gri: number[] = [];
  const fil: number[] = [];
  const idx: number[] = [];
  const t = Number.isFinite(tile) && tile > 0 ? tile : 2;

  for (const b of boxes) {
    const { width: w, height: h, depth: d } = b;
    if (![b.x, b.y, b.z, w, h, d].every(Number.isFinite) || w <= 0 || h <= 0 || d <= 0) continue;
    const rot = b.rotationZ ?? 0;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const cx = w / 2;
    const cy = h / 2;
    const ao = Math.min(1, Math.max(0, b.ao));
    const grime = Math.min(1, Math.max(0, b.grime));
    const skip = new Set(b.skip ?? []);

    for (const face of FACES) {
      if (skip.has(face.name)) continue;
      const [ls, lt] = face.size(w, h, d);
      const ss = stops(ls);
      const ts = stops(lt);
      const base = pos.length / 3;
      // Rotate the normal about z.
      const [nx0, ny0, nz0] = face.normal;
      const nx = nx0 * cos - ny0 * sin;
      const ny = nx0 * sin + ny0 * cos;
      for (let j = 0; j < ts.length; j++) {
        for (let i = 0; i < ss.length; i++) {
          const local = face.point(ss[i], ts[j], w, h, d);
          // Rotate about the box centre (z axis), then move to the box corner.
          const lx = local[0] - cx;
          const ly = local[1] - cy;
          const p: [number, number, number] = [b.x + cx + lx * cos - ly * sin, b.y + cy + lx * sin + ly * cos, b.z + local[2]];
          pos.push(p[0], p[1], p[2]);
          nor.push(nx, ny, nz0);
          const [u, v] = face.uv(p);
          uv.push(u / t, v / t);
          const edge = i === 0 || j === 0 || i === ss.length - 1 || j === ts.length - 1;
          const shade = edge ? 1 - ao : 1;
          col.push(b.colour[0] * shade, b.colour[1] * shade, b.colour[2] * shade);
          gri.push(edge ? Math.min(1, grime * 1.25) : grime);
          fil.push(b.fill[0], b.fill[1], b.fill[2]);
        }
      }
      const flip = FLIPS.get(face.name);
      for (let j = 0; j < ts.length - 1; j++) {
        for (let i = 0; i < ss.length - 1; i++) {
          const a = base + j * ss.length + i;
          const bb = a + 1;
          const c = a + ss.length;
          const dd = c + 1;
          if (flip) idx.push(a, c, bb, bb, c, dd);
          else idx.push(a, bb, c, bb, dd, c);
        }
      }
    }
  }

  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    uvs: new Float32Array(uv),
    colors: new Float32Array(col),
    grime: new Float32Array(gri),
    fill: new Float32Array(fil),
    index: new Uint32Array(idx),
  };
}
