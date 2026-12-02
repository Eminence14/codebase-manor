---
inclusion: always
---

# Product: Codebase Manor

## One line
Paste any public GitHub repo and walk through it as a haunted 3D manor, where neglected code shows up as dust, darkness and ghosts, and the repo's Kiro specs, tasks and steering get a wing of their own.

## Problem
Opening an unfamiliar repository is disorienting. File trees and READMEs don't tell you where the work is stale, what is unfinished, or how the project was planned. Existing code visualisers (CodeCity, Gource, CodeCharta, GitHub's repo-visualizer) are neutral overhead maps or animations: you watch them, you don't explore them, and none of them tell you what to act on or read Kiro's own artifacts.

## Who it is for
1. Developers inheriting or reviewing a repo they did not write.
2. Teams using Kiro who want to see spec and task progress at a glance.
3. Hackathon judges and maintainers scanning many repos quickly.

## Core loop (the only things that must work)
1. Enter a repo: a landing page with one input ("Enter a repo to haunt") and 3 one-click demo repos.
2. Generate the manor: fetch the repo's file tree and build the manor in about 5 seconds.
3. Explore: an exterior cutaway dollhouse view of the whole manor first, then click a room to fly in to first person (WASD and mouse look). Orbit view is the fallback for trackpads and phones.
4. Inspect: clicking any object opens a panel saying what it is, why it is haunted, and linking to it on GitHub.
5. Haunting report: a 2D panel listing every haunting in plain language, for scanning and for accessibility.

## What maps to what
| Repo fact | In the manor | Meaning |
|---|---|---|
| Top-level folder | A room off the grand hall | |
| Files in a folder | Bookshelves, chests, desks, sized by file size | |
| Days since last change | Dust, dust sheets, cobwebs, dimmer light | Stale code |
| TODO / FIXME comments | Ghosts drifting near that file | Unfinished business |
| `.kiro/specs/*` | The Spec Wing, one alcove per spec | |
| `tasks.md` checkboxes | Candles: steady moss green when done, flickering gold when open | Progress at a glance |
| `.kiro/steering/*.md` | Portraits that speak their rules when clicked | The rules of the house |
| `.kiro/hooks` | Clocks or bells | Automations that fire by themselves |
| No `.kiro` folder | The Spec Wing is boarded up | The repo could use Kiro |

## Principles
- Every spooky effect maps to a real repo fact and appears in the haunting report. No decoration without meaning.
- Readable before scary. A first-time visitor must understand what needs attention within 10 seconds.
- Works without an account. Public repos only. No backend.
- Demo must never fail: the 3 demo repos ship as pre-generated JSON.

## Out of scope for the hackathon build
Private repos, authentication flows, backends or databases, editing code, multiplayer, VR, analysis of code quality beyond staleness and TODO markers.

## Success for Kiroween 2026 (Costume Contest)
Judged equally on Potential Impact, Technological Implementation (depth of Kiro use), Design, Innovation and Presentation. The haunting must enhance the function, and the Kiro write-up must show specs, property-based tests, hooks, steering and MCP used with intent.
