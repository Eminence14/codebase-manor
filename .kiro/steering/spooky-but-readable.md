---
inclusion: always
---

# Spooky but readable: the visual rules

The look is a cutaway haunted dollhouse (miniature, low-poly, Coraline-like warmth inside, cold moonlight outside) with one rule borrowed from 1-bit games: the house is muted, and only things that need attention get colour.

## The rule of meaning
Every spooky effect must map to a real repo fact and must appear in the haunting report. If an effect has no data behind it, remove it. Darkness means neglect; a room's brightness comes from its data, never from looks alone.

## Palette (use these values exactly)
| Role | Name | Hex |
|---|---|---|
| Night ground, sky, UI background | Aubergine night | `#1a1317` |
| Panels | Panel | `#241b20` |
| Lines and borders | Line | `#3a2d33` |
| House walls, text | Bone | `#ece4d6` |
| House structure | Dusty grey | `#514945` |
| Trim, wood | Dark wood | `#2a1d18` |
| Problem: ghosts, errors, TODOs | Wax red | `#d2412f` |
| In progress: open tasks, loading | Flame gold | `#f2c46b` |
| Done: finished tasks, success | Moss | `#8fa173` |
| Moonlight | Moon blue | `#8ea6ff` |

Only wax red, flame gold and moss may be saturated. Everything else stays desaturated. Never introduce a fourth signal colour.

## Light
- One cold directional moonlight from outside, low intensity, soft shadows.
- Warm point lights only at candles and in rooms with recent activity.
- Room light level is a function of staleness: fresh rooms are warm and bright, stale rooms are dim and cold, ancient rooms are nearly dark with dust sheets.
- Ghosts carry their own faint red glow, so they read in the darkest rooms.
- Flames must be large enough, and given a coloured halo, so gold and green can be told apart from the exterior dollhouse view.

## Shapes and materials
- Chunky low-poly with bevelled edges and readable silhouettes. No fine detail that disappears at dollhouse scale.
- Matte materials (roughness 0.85 or higher; see Texture). Emission only on flames, ghosts, windows and portraits, plus each room's readable fill, which comes from its Light_Level and stays below the bloom threshold.
- Ghosts are soft, semi-transparent and drift slowly. They are eerie, never gory. No blood, no faces of pain, no jump scares.

## Texture
The house should look like an old photograph of a damp, dusty dollhouse: slightly soft, desaturated and textured, but still readable.
- **Procedural textures only:** they are generated at startup on a canvas (`src/scene/textures.ts`), with no image files and no network, in under 100 ms in total. The surfaces are plaster, floorboards, dark wood and stone. They are 256 px (512 px plaster on high), repeat-wrapped, mipmapped, with anisotropy 2.
- **Greyscale data, never colour:** the R channel is surface detail and bump height, and the G channel is a grime mask. The palette colour of the material sets the hue, so a texture can never add a colour.
- **The base detail is plain material:** plaster mottling, wood grain and stone blocks look the same in every room and carry no meaning.
- **Grime is data:** damp stains (the G mask), darker corners and desaturation appear only as much as `grimeLevel(lightLevel)` asks for. That is 0 for a Fresh folder and 1 for an Ancient one. The Spec Wing's grime comes from spec state (`wingGrime`): full when boarded, otherwise the share of open tasks. Fresh rooms stay warmer and clean. Never add stains, dirt or wear to a surface for looks.
- **Ambient occlusion is baked:** edge and corner darkening goes into the merged geometry's vertex colours, stronger in grimier rooms. A soft dark contact patch sits under every prop.
- **Softness comes from the whole image:** pixel ratio 0.85 to 1 on medium, light fog, gentle bloom on emissive only, a little film grain, and saturation -0.2. A slight split tone pushes shadows toward Moon blue and highlights toward Bone. No hard specular highlights: Lambert on low, roughness 0.85 to 1 elsewhere.
- **Too costly:** no depth of field and no chromatic aberration.
- **Readability wins:** labels, ghosts and candle colours must stay legible on every tier.
## Motion
- Slow and floaty: ghosts bob, dust motes drift, flames flicker gently.
- One signature camera move: the swoop from the exterior view into a room.
- Under `prefers-reduced-motion`, no swoop (cut instead), no flicker, no bobbing.

## Interface
- Titles in IM Fell English, data and body text in Inter, both from Google Fonts.
- Panels look like aged paper cards: Panel background, Line border, 12px radius, Bone text.
- Body text at least 16px; nothing below 13px. Contrast at least 4.5:1.
- Every clickable object shows a hover outline and a cursor change, and has an equivalent entry in the haunting report, so the app is usable without 3D navigation.
- Plain-language labels: "12 files untouched for 400+ days", not "staleness 0.91".

## Sound
- Ambient only: wind, distant creaks, soft whispers near ghosts. CC0 sources only.
- Muted by default until the visitor turns sound on. Never autoplay.

## Before shipping any visual change, check
1. Can a first-time visitor tell which room needs attention within 10 seconds?
2. Does every coloured thing mean something, and is it in the report?
3. Does it still read with reduced motion on, and on a small laptop screen?
