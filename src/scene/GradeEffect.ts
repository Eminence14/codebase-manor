import { Effect } from "postprocessing";
import { wrapEffect } from "@react-three/postprocessing";
import * as THREE from "three";
import { PALETTE } from "./lighting";

// The old-photograph grade: a little less saturation, shadows split toward
// Moon blue and highlights toward Bone, and slightly lifted blacks. Hues come
// only from the palette. Runs in the same merged pass as Vignette and Noise.
const fragmentShader = /* glsl */ `
uniform float saturation;
uniform float split;
uniform float lift;
uniform vec3 shadowTint;
uniform vec3 highlightTint;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = inputColor.rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.0 + saturation);
  vec3 tint = mix(shadowTint, highlightTint, smoothstep(0.02, 0.35, l));
  c = mix(c, c * tint, split);
  c = lift * shadowTint + c * (1.0 - lift);
  outputColor = vec4(c, inputColor.a);
}
`;

/** A palette tint scaled to unit luminance, so tinting shifts hue but not brightness. */
function unitTint(hex: string): THREE.Vector3 {
  const c = new THREE.Color(hex);
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return new THREE.Vector3(c.r / l, c.g / l, c.b / l);
}

export interface GradeOptions {
  /** -1 grey .. 0 unchanged. */
  saturation?: number;
  /** 0 none .. 1 full split tone. */
  split?: number;
  /** Lifted black level, linear. */
  lift?: number;
}

export class GradeEffectImpl extends Effect {
  constructor({ saturation = -0.2, split = 0.12, lift = 0.006 }: GradeOptions = {}) {
    super("GradeEffect", fragmentShader, {
      uniforms: new Map<string, THREE.Uniform>([
        ["saturation", new THREE.Uniform(saturation)],
        ["split", new THREE.Uniform(split)],
        ["lift", new THREE.Uniform(lift)],
        ["shadowTint", new THREE.Uniform(unitTint(PALETTE.moonBlue))],
        ["highlightTint", new THREE.Uniform(unitTint(PALETTE.bone))],
      ]),
    });
  }
}

/** React wrapper for use inside an EffectComposer. */
export const Grade = wrapEffect(GradeEffectImpl);
