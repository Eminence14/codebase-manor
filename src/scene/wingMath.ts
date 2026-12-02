// Pure helpers for the Spec Wing: flame flicker and wall orientation.

export interface Flicker {
  scaleY: number;
  scaleXZ: number;
  sway: number;
}

/** Flicker of open flame `i` at `t` seconds. Small, bounded, deterministic. */
export function flameFlicker(i: number, t: number): Flicker {
  const p = i * 2.3;
  const a = Math.sin(t * 9 + p) * 0.5 + Math.sin(t * 5.3 + p * 1.7) * 0.5;
  return {
    scaleY: 1 + a * 0.15,
    scaleXZ: 1 - a * 0.06,
    sway: Math.sin(t * 3.1 + p) * 0.012,
  };
}

/** Rotation about y that turns a plane facing +z toward the inside of a wing wall. */
export type WallSide = "back" | "right";

/**
 * Portraits and Clocks sit 0.1 from the back (max z) wall or the +x wall
 * (see placePortraitsAndClocks). Side-wall points are within 0.2 of the +x face.
 */
export function wallSideFor(position: { x: number; z: number }, wing: { x: number; width: number }): WallSide {
  return wing.x + wing.width - position.x < 0.2 ? "right" : "back";
}

/** y rotation making a +z-facing plane face into the wing from the given wall (back = min z). */
export function wallFacingRotation(side: WallSide): number {
  return side === "back" ? 0 : -Math.PI / 2;
}
