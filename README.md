# Mist-Fit 550 — Sales Configurator (AEROEX Technologies)

Internal sales tool for the AEROEX sales department: configure the Mist-Fit 550 (6 mounting options × HEPA 95 % / 99 % ×
Carbon Filter Unit yes / no = 24 configurations), see it in 3D, and — in later phases — show its installation on a CNC
lathe, render a video, save it, request a quote, share a 7-day read-only presentation with a customer and view it in AR.

**Status: Phase 2 — configurator foundation (version 0.2.0).** The Phase 1 assessment (asset inventory, mapping,
architecture, backend setup steps, missing information) is kept as a separate document.

| Works now | Waits for |
| --- | --- |
| The six mountings (top cards and bottom carousel, one selection), HEPA 95 / 99 %, Carbon Filter Unit yes / no | — |
| All 24 configurations with a deterministic key (`MF550-OFFPED-H99-C1`), summary, address `#/configure/<key>`, Reset | — |
| 3D view of the Mist-Fit 550 CAD: orbit, zoom, pan, reset view, shadows, the stage ring | — |
| "3D model pending" for every asset not supplied yet (no stand-in geometry) | CAD of the six bases, HEPA 95 / 99 % elements, Carbon Filter Unit (AEROEX) |
| — | Installation view (Phase 3, installation drawings), sign-in / save / quote / share (Phase 4, Supabase project), video and AR (Phase 5), customer page (Phase 6) |

## Run and test

```bash
npm start                 # http://localhost:8080
npm install && npm test   # Playwright: catalog, all 24 configurations through the controls, selectors, layout at 4 sizes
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
| `pipeline/convert_cnc.py` | CNC lathe STEP → GLB (metres, Y up, front +Z) + `data/cnc-lathe-tt1800sy.json` (parts and boxes) |
| `tests/smoke.cjs` | End-to-end checks |

## Assets and security

This repository is public. **No engineering model is committed** (`.gitignore` refuses `*.glb`, `*.step`, …): models
and videos go to the private Supabase storage bucket (Phase 4) and are loaded with signed URLs after sign-in. Until then
the preview reads the Mist-Fit 550 model that the assembly app already publishes. The browser never holds a secret: only
Supabase's public project key will be added; every access rule (the @aeroex.com check, record ownership, link expiry)
is enforced by the database.

The assembly app (`opinofaeroex/mf550-assembly`) is a reference only and is not changed by this project.
