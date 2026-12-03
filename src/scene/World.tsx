import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Box } from "../core/types";
import { PLINTH } from "./shellMath";

/** Ground colour: a shade darker than Aubergine night so the house stands out. */
export const GROUND_COLOUR = "#120d10";

/** Soft round glow texture: opaque centre fading to transparent edge. */
export function makeGlowTexture(stops: ReadonlyArray<[number, string]>): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [at, colour] of stops) g.addColorStop(at, colour);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** The dark ground, large enough to run into the fog on every side of the house. */
export function Ground({ centre, radius, bounds, material }: { centre: THREE.Vector3; radius: number; bounds: Box; material?: THREE.Material }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[centre.x, bounds.y - PLINTH, centre.z]} receiveShadow material={material} raycast={() => null}>
      <planeGeometry args={[radius * 40, radius * 40]} />
      {!material && <meshLambertMaterial color={GROUND_COLOUR} />}
    </mesh>
  );
}

/**
 * A faint moon in the sky behind the house. It is a camera-facing sprite, left
 * out of the fog and tone mapping, and is low enough in opacity not to bloom.
 */
export function MoonSprite({ centre, radius }: { centre: THREE.Vector3; radius: number }) {
  const texture = useMemo(
    () =>
      makeGlowTexture([
        [0, "rgba(236,228,214,0.95)"],
        [0.28, "rgba(214,222,245,0.8)"],
        [0.34, "rgba(142,166,255,0.28)"],
        [1, "rgba(142,166,255,0)"],
      ]),
    [],
  );
  useEffect(() => () => texture.dispose(), [texture]);
  const position = useMemo(
    () => centre.clone().add(new THREE.Vector3(0.45, 0.42, -0.9).normalize().multiplyScalar(radius * 8)),
    [centre, radius],
  );
  return (
    <sprite position={position} scale={[radius * 2.2, radius * 2.2, 1]} renderOrder={-1}>
      <spriteMaterial map={texture} transparent opacity={0.45} depthWrite={false} fog={false} toneMapped={false} />
    </sprite>
  );
}
