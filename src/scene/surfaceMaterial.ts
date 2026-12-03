// One shared material per surface kind (plaster walls, floorboards, dark wood,
// stone), patched so that a single shader serves every room:
//  - the texture's R channel is surface detail (and the bump height);
//  - its G channel is a stain mask, scaled by the per-vertex `aGrime`
//    attribute, so damp stains, darker corners and desaturation follow the
//    room's staleness and nothing else;
//  - `aFill` adds the room's readable fill as emissive light, per vertex;
//  - roughness varies from 0.85 to 1 with the detail, and there is no
//    specular highlight to speak of (Lambert on the low tier, rough Standard
//    elsewhere).
// Geometry without the attributes gets 0 for both, so a plain mesh renders clean.

import * as THREE from "three";
import { surfaceTexture, type SurfaceKind } from "./textures";

export interface SurfaceMaterialOptions {
  kind: SurfaceKind;
  material: "lambert" | "standard";
  colour: string;
  textureSize: number;
  anisotropy: number;
  /** World units per texture tile; set on the texture repeat by the geometry builder (1 = UVs are world/tile). */
  vertexColors?: boolean;
  bumpScale?: number;
}

const MAP_FRAGMENT = /* glsl */ `
float surfaceDetail = 0.85;
vec4 surfaceTexel = vec4( 0.85, 0.0, 0.85, 1.0 );
#ifdef USE_MAP
  surfaceTexel = texture2D( map, vMapUv );
  surfaceDetail = surfaceTexel.r;
  // Detail averages about 0.85, so scale it back up to keep the palette colour's brightness.
  diffuseColor.rgb *= surfaceTexel.r * 1.18;
  float surfaceStain = surfaceTexel.g * vGrime;
  diffuseColor.rgb *= 1.0 - surfaceStain * 0.7 - vGrime * 0.12;
  float surfaceLum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( surfaceLum ), vGrime * 0.6 );
#endif
`;

function patch(material: THREE.Material, standard: boolean): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float aGrime;\nattribute vec3 aFill;\nvarying float vGrime;\nvarying vec3 vFill;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGrime = aGrime;\nvFill = aFill;");
    let fragment = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vGrime;\nvarying vec3 vFill;")
      .replace("#include <map_fragment>", MAP_FRAGMENT)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n// The fill shows the same plaster, grain and stains as the lit surface, so dim rooms keep their texture.\ntotalEmissiveRadiance += vFill * surfaceDetail * 1.18 * ( 1.0 - surfaceTexel.g * vGrime * 0.7 );");
    if (standard) {
      fragment = fragment.replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = mix( 0.85, 1.0, surfaceDetail );",
      );
    }
    shader.fragmentShader = fragment;
  };
  // Every patched material of one class shares one program.
  material.customProgramCacheKey = () => `manor-surface-${standard ? "std" : "lambert"}`;
}

const cache = new Map<string, THREE.Material>();

/** The shared, patched material for a surface kind on a quality tier. */
export function surfaceMaterial(options: SurfaceMaterialOptions): THREE.MeshStandardMaterial | THREE.MeshLambertMaterial {
  const key = JSON.stringify(options);
  const hit = cache.get(key);
  if (hit) return hit as THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  const map = surfaceTexture(options.kind, options.textureSize, options.anisotropy);
  const common = {
    color: new THREE.Color(options.colour),
    map,
    bumpMap: map,
    bumpScale: options.bumpScale ?? 0.6,
    vertexColors: options.vertexColors ?? false,
  };
  const material =
    options.material === "standard"
      ? new THREE.MeshStandardMaterial({ ...common, roughness: 0.92, metalness: 0 })
      : new THREE.MeshLambertMaterial(common);
  material.name = `surface-${options.kind}-${options.material}`;
  patch(material, options.material === "standard");
  cache.set(key, material);
  return material;
}

/** A plain (untextured) material of the tier's kind, for small flat-coloured parts. */
export function plainMaterial(kind: "lambert" | "standard", colour: string): THREE.MeshStandardMaterial | THREE.MeshLambertMaterial {
  return kind === "standard"
    ? new THREE.MeshStandardMaterial({ color: colour, roughness: 0.9, metalness: 0 })
    : new THREE.MeshLambertMaterial({ color: colour });
}
