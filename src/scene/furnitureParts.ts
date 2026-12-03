// The primitive build of each File_Object kind as a list of boxes, in the
// object's local space (origin at the footprint centre on the floor, size
// w x h x d). Every part of every piece of furniture is one instance of a
// unit box, so all primitive furniture draws in a single call. Pure.

import type { FileObjectKind } from "../core/types";

export type PartTone = "wood" | "dark" | "brass";

export interface Part {
  /** Centre, local space. */
  x: number;
  y: number;
  z: number;
  /** Size. */
  w: number;
  h: number;
  d: number;
  tone: PartTone;
}

/** Wood tones of the parts: plain wood, dark wood (palette trim) and dull brass straps. */
export const TONES: Readonly<Record<PartTone, string>> = {
  wood: "#4a3225",
  dark: "#2a1d18",
  brass: "#6e5a3a",
};

function bookshelf(w: number, h: number, d: number): Part[] {
  const t = 0.05;
  const rows = 4;
  const parts: Part[] = [
    { x: 0, y: h / 2, z: -d / 2 + t / 2, w, h, d: t, tone: "dark" },
    { x: -w / 2 + t / 2, y: h / 2, z: 0, w: t, h, d, tone: "wood" },
    { x: w / 2 - t / 2, y: h / 2, z: 0, w: t, h, d, tone: "wood" },
  ];
  for (let i = 0; i <= rows; i++) parts.push({ x: 0, y: 0.03 + (i * (h - 0.06)) / rows, z: 0, w: w - t, h: t, d, tone: "wood" });
  return parts;
}

function desk(w: number, h: number, d: number): Part[] {
  const top = 0.06;
  const leg = 0.07;
  const lx = w / 2 - leg / 2 - 0.02;
  const lz = d / 2 - leg / 2 - 0.02;
  const parts: Part[] = [{ x: 0, y: h - top / 2, z: 0, w, h: top, d, tone: "wood" }];
  for (const [x, z] of [[-lx, -lz], [lx, -lz], [-lx, lz], [lx, lz]]) parts.push({ x, y: (h - top) / 2, z, w: leg, h: h - top, d: leg, tone: "dark" });
  parts.push({ x: w / 4, y: h - top - 0.12, z: 0, w: w / 2.4, h: 0.2, d: d - 0.08, tone: "dark" });
  return parts;
}

function chest(w: number, h: number, d: number): Part[] {
  const body = h * 0.62;
  const lid = h - body;
  return [
    { x: 0, y: body / 2, z: 0, w, h: body, d, tone: "wood" },
    // A stepped lid reads as the old half-round lid at dollhouse scale.
    { x: 0, y: body + lid * 0.3, z: 0, w, h: lid * 0.6, d: d * 0.92, tone: "dark" },
    { x: 0, y: body + lid * 0.8, z: 0, w: w * 0.98, h: lid * 0.4, d: d * 0.6, tone: "dark" },
    { x: -0.3 * w, y: body / 2 + 0.01, z: 0, w: 0.06, h: body + 0.02, d: d + 0.02, tone: "brass" },
    { x: 0.3 * w, y: body / 2 + 0.01, z: 0, w: 0.06, h: body + 0.02, d: d + 0.02, tone: "brass" },
  ];
}

/** Parts of one File_Object of `kind` with footprint w x d and height h. */
export function furnitureParts(kind: FileObjectKind, w: number, h: number, d: number): Part[] {
  if (![w, h, d].every((v) => Number.isFinite(v) && v > 0)) return [];
  if (kind === "desk") return desk(w, h, d);
  if (kind === "chest") return chest(w, h, d);
  return bookshelf(w, h, d);
}
