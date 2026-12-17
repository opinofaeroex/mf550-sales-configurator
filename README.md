# Mist-Fit 550 — Sales Configurator (AEROEX Technologies)

Internal sales tool for the AEROEX sales department: configure the Mist-Fit 550 (6 mounting options × HEPA 95 % / 99 % ×
Carbon Filter Unit yes / no = 24 configurations), see it in 3D, and — in later phases — show its installation on a CNC
lathe, render a video, save it, request a quote, share a 7-day read-only presentation with a customer and view it in AR.

**Status: Phase 2b — base models from the AEROEX kit CAD (version 0.3.0).** The Phase 1 assessment (asset inventory,
mapping, architecture, backend setup steps, missing information) is kept as a separate document.

| Works now | Waits for |
| --- | --- |
| The six mountings (top cards and bottom carousel, one selection), HEPA 95 / 99 %, Carbon Filter Unit yes / no | — |
| All 24 configurations with a deterministic key (`MF550-OFFPED-H99-C1`), summary, address `#/configure/<key>`, Reset | — |
| 3D view of the Mist-Fit 550 CAD on each of the six bases (orbit, zoom, pan, reset view, shadows, stage ring); a mounting change re-frames the view | — |
| The six bases from the AEROEX kit STEP files, the unit seated by its 8 clip nuts in the tray's flange slots (tested); kit numbers in the summary | — |
| Card and carousel images rendered from the same 3D models (`tools/render_thumbs.cjs`) | — |
| The desktop layout scales to fit the window (one screen down to 1280 × 640) | — |
| "3D model pending" for every asset not supplied yet (no stand-in geometry) | HEPA 95 / 99 % elements, Carbon Filter Unit and its mounting position (AEROEX) |
| — | Installation view (Phase 3, installation drawings), sign-in / save / quote / share (Phase 4, Supabase project), video and AR (Phase 5), customer page (Phase 6) |

## Run and test

```bash
npm start                 # http://localhost:8080
npm install && npm test   # Playwright: catalog, 24 configurations, base fit, selectors, layout at 8 sizes
MF550_GLB=/path/to/MF-550-210-B_GROUPED_ASSEMBLY.glb npm test   # use a local copy of the model instead of the network
```

No build step: plain ES modules with an import map; `vendor/three` holds the same Three.js build as the Mist-Fit 550 assembly app.

## Structure

| Path | What |
| --- | --- |
| `js/config/catalog.js` | **The one catalog**: mountings, HEPA, carbon, assets (with their status and source), keys, `resolve()` |
| `js/config/ConfigStore.js` | The single selection state (every control writes to it, every view listens) |
| `js/scene/` | `Viewer` (renderer, lights, controls), `AssetLibrary` (load once, share buffers), `ProductScene` (base / product / HEPA / carbon slots) |
| `js/ui/controls.js` | Mounting selectors (cards and carousel), option groups, product and summary panels |
| `js/ui/fit.js` | Scales the desktop layout (`--u`) to the largest size at which nothing overflows the window |
| `pipeline/convert_base.py`, `pipeline/build_bases.sh` | Base kit STEP → display GLB with the seat at the origin + `data/bases/<mounting>.json` (parts, tray slots, stand joint) |
| `pipeline/convert_cnc.py` | CNC lathe STEP → GLB (metres, Y up, front +Z) + `data/cnc-lathe-tt1800sy.json` (parts and boxes) |
| `tools/render_thumbs.cjs` | Renders `assets/ui/card-*.png` and `product-*.png` with the app's scene code |
| `tests/smoke.cjs` | End-to-end checks |

## How a base is built from the CAD

Every number comes from the STEP files; nothing is typed in by hand (`pipeline/convert_base.py`):

* **Tray (seat):** each kit's top tray is a 15.375 in square pan with 1 in flanges and 8 flange slots at ±4 in. The
  plate's top face is the seat height, the slot pattern's centre the seat centre (the GLB origin).
* **Unit:** the MF-550 stands on the tray plate and is fixed by 8 screws through those slots into its 8 bottom clip nuts
  (also at ±4 in, 15.1 mm above the body underside). Its seat is the clip-nut pattern centre (`ASSETS.mf550.frame`).
  The test checks every clip-nut hole against its slot and that nothing passes through a flange (the clip nuts' outer
  leaves bear on the flanges: up to 1.3 mm in the CAD, flange 1.5 mm).
* **Floor Stand and Machine Stand:** their kits have no tray; the Standard kit (M05SIK-0011-XC) bolts on their 10 in
  square bolt pattern (confirmed by AEROEX). The 4 bolts of that joint are not in the supplied CAD and are not drawn.
* **Orientation:** the tray pattern is square, so a base fits in any quarter turn; the Offset Pedestal column (front
  right) and the Side Mount wall plate (left) are placed as on aeroex.com. One grey finish for all base sheet metal (the
  STEP colours differ between kits), fasteners keep their CAD colours.

| Mounting | Kit(s) |
| --- | --- |
| Standard | M05SIK-0011-XC |
| Pedestal | M05SIK-0005-XG |
| Offset Pedestal | M05SIK-0008-XA |
| Side Mount | M05SIK-0004-XF |
| Floor Stand | M05SIK-0026-XD + M05SIK-0011-XC |
| Machine Stand | M05SIK-0163-XC + M05SIK-0011-XC |

## Assets and security

This repository is public. **No CAD file is committed** (`.gitignore` refuses `*.step`, `*.STEP`, `*.glb`, …). Models
and videos go to the private Supabase storage bucket (Phase 4) and are loaded with signed URLs after sign-in. Until then
the preview reads the Mist-Fit 550 model that the assembly app already publishes, and — agreed with AEROEX on 17 Dec 2026
— the six base *display meshes* (`assets/models/bases/*.glb`, ~0.6 MB, no STEP) are served from this site; they move to
the private bucket in Phase 4. The browser never holds a secret: only
Supabase's public project key will be added; every access rule (the @aeroex.com check, record ownership, link expiry)
is enforced by the database.

The assembly app (`opinofaeroex/mf550-assembly`) is a reference only and is not changed by this project.
