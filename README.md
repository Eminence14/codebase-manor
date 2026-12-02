# codebase-manor
Walk through any GitHub repo as a haunted 3D manor. Built with Kiro for Kiroween 2026.

## Features

- Paste `owner/repo` or a github.com URL, or pick one of three bundled demo repos (this project, Express and Atom) that load instantly and work offline.
- Each top-level folder becomes a room in a cutaway dollhouse, up to four rooms per floor and three floors, with a Grand Hall for root files and a Spec Wing on the side.
- Rooms light up or gather dust according to how long ago their folder changed: recent folders are warm and bright, neglected ones are dim, cold and covered in dust sheets.
- Files with TODO or FIXME comments are haunted: a red ghost hovers over each one (up to five per room, the busiest files first).
- Repos that use Kiro get a lit Spec Wing: a candle for each task in a spec, up to 24 per spec (gold for open, green for done), a portrait for each steering file and a clock for each hook. Repos without a `.kiro` folder get a boarded-up wing.
- Each room shows up to 25 of its files as furniture sized by the file: bookshelves for small files, desks for medium ones and chests for large ones, with a count of the rest.
- Click a room to swoop inside and walk around with WASD, or switch to orbit-only mode. Click any object for details and a link to it on GitHub.
- A plain-language haunting report lists everything that needs attention, most urgent first, and flies the camera to any item.
- Optional ambient wind and creaks, muted until you turn them on.
- Respects reduced-motion settings, and falls back to the full report when WebGL is unavailable.
- Uses a small, fixed number of GitHub API requests per repo, so it works without a token; an optional personal access token is kept in memory only.
