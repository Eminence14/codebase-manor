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
- Matte materials (roughness 0.7 or higher). Emission only on flames, ghosts, windows and portraits.
- Ghosts are soft, semi-transparent and drift slowly. They are eerie, never gory. No blood, no faces of pain, no jump scares.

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
