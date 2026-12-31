# Mist-Fit 550 — Sales Configurator (AEROEX Technologies)

Internal sales tool for the AEROEX sales department: configure the Mist-Fit 550 (6 mounting options × HEPA 95 % / 99 % ×
Carbon Filter Unit yes / no × Pre-Filtration System yes / no = 48 configurations), see it in 3D, click any part to identify it, play its five-stage
installation on a CNC lathe, view it in AR, save it, request a quote and share a 7-day read-only presentation with a
customer. (Sending the installation video is built but **on hold** while the videos are revised.)

**Version 1.0.0.** Live: <https://opinofaeroex.github.io/mf550-sales-configurator/>

## Status

"Tested" means an automated check ran and passed (see [Tests](#tests)); a screen that exists is not counted as done.

| Function | Status | Notes |
| --- | --- | --- |
| 6 mountings, HEPA 95 / 99 %, carbon yes / no, pre-filtration yes / no (v1.0), 48 keys (`MF550-OFFPED-H99-C1`, `…-P1` with pre-filtration), address `#/configure/<key>`, Reset | **Tested** | the 24 earlier keys are unchanged (no pre-filtration) |
| Pre-Filtration System option (v1.0): in the configuration state, key, summary, saved configurations, quote requests, customer page and the filtration steps | **Tested** (controls, address, summary, filtration steps, save / quote / reopen payloads against a simulated API, database constraint) | **no CAD supplied**: nothing is drawn ("3D model to follow"); needs the database migration `20261230000000_prefilter_option.sql` on the live project before a configuration with it can be saved |
| Knockout-hole preparation (v1.0): "Installation Preparation – CNC Knockout Hole" before every new installation (View Installation, a base change); nothing plays until "Understood – Continue" | **Tested** | separate from the installation timeline |
| Blue turning arrow (v1.0): on every bolt of all six bases the tool holds still on the fastener while a blue arrow turns around it (clockwise from the tool side); the fastener lights up when seated | **Tested** (all fasteners of all six bases: arrow on the axis, sense, tool still, bolt seated) | fastening positions and quantities unchanged |
| Machine X-ray during the base-to-roof stage (v1.0): Standard, Pedestal, Offset Pedestal, Machine Stand | **Tested** | materials restored afterwards |
| Machine Stand to the machine roof (v1.0): 6 hex bolts 1/4-20 through the stand's foot holes, sealing washers and hex nuts inside the machine; then its tray is set on the stand top and bolted | **Tested** (hole positions from the kit CAD, order, tray placement) | from the drawing "Installation, MF-550-201-N with Adjustable Stand"; its machine adaptor, hose clamps and chip strainer have no CAD (named, not drawn) |
| Filtration after the installation (v1.0): a whole installation played to its end goes straight on to the filtration demonstration (pathway, every stage, outlet); a new base resets both | **Tested** (three bases; playing one stage alone does not start it) | |
| Three contaminants (v1.0): brown metal shavings caught at Stage 1; yellow coolant caught at Stage 2 with exactly 1 in 10 draining back to the machine ("Condensate coolant draining back"); grey fine contaminants caught in the HEPA filter; blue clean air | **Tested** (all six bases: capture stages, the 10 % share, nothing past its stage, nothing in the outlet, same sequence after a restart) | an illustration, not an airflow or efficiency simulation |
| Access door and door frame out of the way of filter stages 1 and 2 (v1.0) | **Tested** | shown again when the drawers are back |
| Customer-facing texts (v1.0): no drawing titles, part numbers or internal notes on screen; HEPA title "HEPA Filter - High Efficiency Filter" | **Tested** (every stage of every base, panels, labels) | part numbers stay in the data files, saved records and this README |
| 3D view: Mist-Fit 550 CAD on the six AEROEX kit bases, seated on the 8 clip nuts | **Tested** | |
| Mounting cards: all six in one row, no vertical scrolling | **Tested** at 8 window sizes | the row could be squeezed by the grid on short windows (the scrollbar in the "Corrections" screenshot) |
| Component labels: click or tap the CNC machine ("CNC Machine"), the base (its mounting name), any of the 231 unit parts (names from the assembly app), the HEPA filter (with the selected option), the Carbon Filter Unit | **Tested** (mouse and touch) | highlight + label with a leader that follows the part when the camera or the part moves; empty space clears it |
| HEPA 95 % and 99 % filters from the supplied CAD, each in the unit's HEPA seat; highlight on an option change; Filter view | **Tested** (placement to 0.01 mm) | 95 % = 4 in deep (MF55-F004), 99 % = 8 in deep (MF55-F005): different geometry |
| Carbon Filter Unit in 3D (v0.9): the supplied CAD M05SAF-0218-XB with its 4 canisters, on the selected HEPA filter | **Tested** (gasket on the filter's top face and centred to 0.01 mm with both filters, no triangle of it in the unit, the drill never meets it on any base, shown / hidden with the option, moves with the unit in the installation, lifted with the HEPA filter, a filtration step of its own) | placement agreed (its HEPA Housing Gasket is the filter's 14.25 in square), **to be confirmed by AEROEX**; the filter clamp is not drawn while it is fitted (with the 8 in filter the clamp bar would cross the carbon plate) |
| Black studio rendering: physically based materials by part class, camera-relative key / fill / rim lights, floor light pool | **Tested** (classes, lights behind the product, backdrop; v0.8: even panels at 0.36 m, light HEPA filter frame) | geometry unchanged; procedural surface detail in the shader (no texture files) |
| Fastening with the drill (all six bases): base to machine (stage 3) and unit to tray (stage 4) — hardware shown, placed, driven with the supplied cordless drill (on the bolt heads, or on the nuts inside the machine where the heads have no room), panel in step | **Tested** (tool access and collisions sampled over the whole time line, socket on the axis, seating, panel ↔ 3D, play / pause / replay, base switching; v0.9: the tool models load on Vercel too, a missing model is reported, the check runs in the background with its progress shown) | fasteners per the AEROEX installation drawings M05SIK-0001-XE, -0005-XG, -0004-XF (Offset Pedestal and stands: closest drawing, agreed); 2 Side Mount unit bolts have no room for a tool (flagged); stand to floor / machine to be confirmed |
| Compact layout: smaller header, cards and filtration panel; one type scale; no camera hint text; one mounting selector at the top (v0.9: the bottom strip is removed) | **Tested** (3D view 50–56 % larger than v0.7 at 1920 × 1000 and 1366 × 768, more since v0.9) | orbit, zoom and pan unchanged |
| Large view on demand: picking a base (top cards, or the bar over the large view) opens the full-window view with the unit at work on the machine; View Installation opens the installation in it; configuration bar (mountings, HEPA, carbon, ID, installation, exit) | **Tested** | one layout state for the whole app; content, stage, time and camera are kept when the layout changes |
| View Installation (v0.9): the complete installation — machine, base and unit with its filters — centred in an isometric view fitted to their combined bounding box, by a smooth move | **Tested** (all six bases: direction, machine centred, nothing clipped, animated move, controls kept) | Play then runs the installation from stage 1 |
| A new base restarts the installation (v0.9): stage 1 at 0 s, no fastener fitted, no hardware or tool of the previous base, the machine alone in the isometric view, the new base's hardware loaded | **Tested** (all six bases and back to earlier ones; a HEPA change keeps the stage; a base change during the filtration keeps the unit at work and restarts the installation when it is shown again) | |
| Impeller turning (v0.9): the impeller's 8 blades, shroud and back plate turn about its axis (unit vertical through the back plate's centre, measured); motor and inlet bellmouth stay | **Tested** (only the rotor moves, radius and height kept, one animation for the scene, frames drawn only when the inside can be seen) | display speed 1 turn/s (illustration; the motor speed is not shown); sense from the blade curve |
| Filtration view: particles through Stage 1 → Stage 2 → impeller → HEPA → (carbon canisters) → outlet, X-ray / Section, step presentation, with or without the CNC machine; "in operation" when a base is picked; metal fines caught at Stage 1; caught liquid draining back to the machine | **Tested** (capture per stage, source only in the cutting zone, metal fines, drainage, particles inside the walls, controls, configuration sync) | an illustration, not a flow or efficiency simulation (said on screen); the demonstration machine's cutting zone is placed behind its door window |
| aeroex.com interactions: door lock, + / − on the filter stages with descriptions, fading buttons, Explore in 3D with the mountings, full screen, touch | **Tested** (mouse and touch) | the door comes off as the CAD allows (4 bolts) — no hinge invented |
| Small AEROEX icon (browser tab) in the page background blue #12305a | **Tested** | the header logo is unchanged |
| Installation player: 5 stages per mounting, each stage button plays its own stage, Previous / Next, Play / Pause / Resume, Replay stage, Refocus, progress line, exploded | **Tested** (real clicks) | demonstration machine and layout, **not an installation drawing** |
| Six installation videos (one per mounting), made from the installation animation | **On hold** — being revised (AEROEX) | the v0.5 renders are not used or uploaded; the renderer is kept and tested |
| SEND VIDEO: the video of the selected mounting + a 7-day customer link | **Built and tested against a simulated API; switched off** while the videos are on hold | disabled with the reason; customer links carry no video; the customer page shows no video section |
| Sign-in with Google (@aeroex.com), Save / Update, Saved list, Request a Quote, customer links (create / revoke), customer page with its video | **Built and tested against a local database and a simulated API**; live after the backend setup | [docs/BACKEND.md](docs/BACKEND.md) |
| Database rules (Row Level Security, links valid exactly 7 days, revocation, video per link, private bucket, quote limits) | **Tested** on PostgreSQL 16 with Supabase's auth and storage emulated | the same SQL runs on Supabase |
| View in AR: iPhone / iPad AR Quick Look (USDZ made in the browser), Android WebXR, QR fallback | **Partly tested**: USDZ file and fallback tested; AR itself needs a real phone | |
| Private model storage for the 3D display models (signed URLs) | **Not implemented** | display meshes stay public as agreed |
| Email notification of quote requests | **Not implemented** | requests are stored in `quote_requests` |

### Missing inputs

| Input | Needed for |
| --- | --- |
| Confirmation that the Carbon Filter Unit (M05SAF-0218-XB) sits on the HEPA filter as drawn, and how it is held (the filter clamp is not drawn with it); what the 8 small parts 099MHM-0001 are (only the part number is in the STEP; not labelled separately) | Carbon in 3D, AR |
| How the Floor Stand is fixed to the floor | Its base-to-site fastening step |
| CAD of the Pre-Filter Box (Pre-Filtration System) and its position (between the base and the unit, per the technology sheet) | Drawing it, its filtration stage in the particle view, the installation with it |
| CAD of the Depth Loading Fibrebed Filter (Filter Stage 3) and its position under the HEPA filter | Drawing it; the grey particles are caught at the HEPA filter until then |
| CAD of the Machine Stand's machine adaptor 6", hose, 2 hose clamps and chip strainer (on the Adjustable Stand drawing); the drawing shows a 6 in adaptor while the demonstration hose is 4 in (the tray collar) | Drawing the hose connection |
| Drawings for the Offset Pedestal and the Floor Stand tray (the closest drawings are used, as agreed) | Confirming those base fixings |
| Bolt lengths of the installation drawings (drawn 3/4 in, as the unit CAD's bolt) | Exact bolt lengths in the animation |
| How the 2 unit bolts on the wall side of the Side Mount are reached (22 mm between tray flange and wall plate: no room for the supplied drill or ratchet) | A tool for those 2 bolts (turned by hand in the animation now) |
| How the 4 in HEPA 95 % filter is held down (the unit CAD's Filter Clamp is set for the 8 in filter: 100 mm gap) | A correct clamp position for the 95 % option |
| The impeller's turning direction and speed (the direction is read from the blade curve; 1 turn/s is a display speed) | An exact impeller animation |
| The adjustments wanted in the installation videos | Re-rendering and releasing the videos (SEND VIDEO, customer page) |
| AEROEX installation drawings (openings, hose routes, machine data) | A real installation view instead of the demonstration |
| A Supabase project and a Google OAuth client (aeroex.com Workspace) | Sign-in, saving, quotes, customer links: [docs/BACKEND.md](docs/BACKEND.md) |
| AEROEX logo as SVG (optional) | Sharper logo in the video end card (a PNG is used now) |

## Run locally

```bash
npm start                    # http://localhost:8080 (no build step)
```

Plain ES modules with an import map; `vendor/` holds Three.js (same build as the assembly app), supabase-js 2.120.1,
mp4-muxer 5.2.2 and qrcode-generator 2.0.4, each with its licence. Without `js/config/backend.js` filled in, the backend
functions say they need the project and stay disabled.

## Tests

```bash
npm install                                  # Playwright (Chromium)
npm test                                     # catalog, 24 configurations, bases, HEPA and carbon filters, labels, stage bar, installation, layout
npm run test:v07                             # rendering, filtration view, website interactions, touch
npm run test:v08                             # layout, large view on base pick, materials up close, drill fastening on all six bases, filtration in operation
npm run test:v09                             # hardware on every deployment, carbon filter on the HEPA filter, restart on a base change, impeller, isometric installation view
npm run test:v10                             # knockout warning, blue turning arrow, roof X-ray, Machine Stand roof fixing, filtration after the installation, three contaminants, door, pre-filtration option, texts
npm run test:backend                         # sign-in, save / update, quote, SEND VIDEO, links, customer page (simulated Supabase API)
MF550_VIDEOS=<folder> npm run test:media     # videos on hold (or, when released, the six files: ffprobe, frames, playback), USDZ, AR fallback
npm run test:db                              # database rules on a throw-away PostgreSQL 15+
MF550_GLB=/path/to/MF-550-210-B_GROUPED_ASSEMBLY.glb npm test   # local copy of the unit model instead of the network
```

The installation geometry is checked when it is built (`npm run build:cnc-demo`: no part of a base or the unit
intersects the machine, for all six mountings).

## Deploy (GitHub Pages)

The site is served from the `main` branch root. Commit and push (or upload) the files; Pages publishes within a
minute. To connect the backend, fill in `js/config/backend.js` with the project URL and anon key only — see
[docs/BACKEND.md](docs/BACKEND.md).

## Structure

| Path | What |
| --- | --- |
| `js/config/catalog.js` | **The one catalog**: mountings, HEPA, carbon, assets (status, source), keys, `resolve()` |
| `js/config/ConfigStore.js` | The single selection state |
| `js/config/backend.js` | Supabase project URL and anon key (empty = not connected) |
| `js/scene/` | `Viewer`, `AssetLibrary` (load once), `ProductScene` (base / product / HEPA / carbon, highlight, filter view), `Selection` (click / tap → highlight + label) |
| `data/components/mf550.json` | Verified names of the 231 unit parts (`pipeline/component_names.py` from the assembly app's part and hardware lists) |
| `data/videos.json` | The installation videos: status (on hold now), then per file size, SHA-256, frames, stage times (`tools/render_videos.cjs`) |
| `js/config/media.js` | Installation videos on / off (`'on-hold'` now) |
| `pipeline/convert_filter.py`, `pipeline/convert_carbon.py`, `build_filters.sh` | Filter STEP → GLB in the unit frame, measured placement + `data/filters/<id>.json` (the carbon unit: its seat on each HEPA filter) |
| `supabase/functions/share-video/` | Edge Function: a signed URL to the video of a valid customer link |
| `js/install/InstallationView.js`, `js/ui/installation.js` | Installation player: the five stages as functions of time (live and in the videos) and its stage bar |
| `js/backend/` | Supabase client (lazy), employee session, API calls |
| `js/media/video.js`, `tools/render_videos.cjs` | The installation videos (rendered once from the installation animation) |
| `js/media/ar.js`, `js/ui/media.js` | USDZ, Quick Look, WebXR, the AR fallback |
| `js/ui/controls.js`, `js/ui/backendUi.js`, `js/ui/fit.js` | Selectors and panels; sign-in, save, quote, links; layout scale |
| `present.html`, `js/present.js`, `css/present.css` | Customer presentation page |
| `supabase/migrations/` | The database: tables, Row Level Security, functions |
| `supabase/tests/` | Database tests (local PostgreSQL) |
| `pipeline/convert_base.py`, `build_bases.sh` | Base kit STEP → display GLB + `data/bases/<mounting>.json` |
| `pipeline/convert_cnc.py`, `cnc_demo.py` | CNC STEP → GLB; demonstration openings and hoses per mounting + `data/installation/tt1800sy-demo.json` |
| `tools/render_thumbs.cjs` | Card and product images from the 3D models |
| `js/scene/Materials.js`, `pipeline/material_classes.py` | Material system: class per part (`data/components/materials.json`), procedural surface in the shader |
| `js/install/Hardware.js`, `js/install/Fastening.js` | Installation hardware of every base: the two joints, bolts / washers / nuts from the CAD, tool access checked against the scene, paths, time line, camera, panel rows |
| `data/hardware/<mounting>.json`, `fasteners.json`, `holes.json` | Joints per base (fasteners and sides per the drawings), the fastener catalogue, the fixing holes measured in the kit CAD (`pipeline/base_fixings.py`) |
| `data/tools.json`, `assets/models/tools/` | The supplied cordless drill and ratchet of the assembly app (unchanged copies) |
| `data/installation/machining-zone.json` | Where the demonstration machine's cutting zone is (the source of the filtration particles) |
| `js/sim/Filtration.js`, `js/sim/Cutaway.js`, `js/ui/filtration.js` | Filtration illustration (particles, air path from the CAD), X-ray / Section, presentation and controls |
| `js/ui/hotspots.js`, `js/ui/tags.js` | aeroex.com hotspots and the expanded 3D view; labels pinned in 3D |
| `tests/` | `smoke.cjs`, `v07.cjs`, `v08.cjs`, `v09.cjs`, `backend.cjs`, `media.cjs` |

## Installation preparation, turning arrow, filtration and pre-filtration (v1.0)

- **Knockout hole.** Every new installation (View Installation, or a base change while it is open) starts with the
  "Installation Preparation – CNC Knockout Hole" dialog; nothing plays until "Understood – Continue", which plays the
  installation from stage 1. Cancel leaves it paused (Play asks again). The dialog is not part of the timeline.
- **Turning arrow.** `Fastening.js`: the tool travels, engages and holds still; a blue 270° arrow turns around the bolt
  head (or the nut, when it is turned from inside the machine) for the length of the drive, clockwise seen from the tool
  side (right-hand thread; the bolt and nut turn in the tightening sense too — they turned the other way before). The
  fastener flashes once when seated. The ratchet no longer swings (its swing is still checked for room).
- **X-ray.** `data/hardware/<mounting>.json` `xray: true` on the joints bolted through the roof: the machine turns
  translucent for the whole "Mounting base" stage and back over the first 0.6 s of the next one.
- **Machine Stand.** `pipeline/base_fixings.py` measures the 6 foot holes of the two brackets (M05SUB-0163-XB, Ø 7.14 mm)
  into `holes.json` (`machine-stand.stand`); the joint `stand` (washers under the nuts, nuts inside the machine) comes
  first; the tray and its collar are hidden until then and lowered onto the stand top (`placeAfter`, `parts`).
- **Filtration after the installation.** `InstallationView.onComplete` fires when a whole installation played from
  stage 1 reaches its end; the app opens the filtration view in machine mode with `fromInstall` (overview step that
  moves on, then every step to the outlet). A base change then closes it and restarts the installation.
- **Particles.** `sim/Filtration.js`: kinds METAL (brown), COOLANT (yellow), FINE (grey), CLEAN (blue); a fixed
  20-particle kind sequence and a coolant counter (every 10th drains) with a seeded random sequence restarted with the
  illustration; capture stage by kind (`CAPTURE`); the condensate collects at the front wall of Stage 1 and runs down to
  just inside the machine opening; `stats` per contaminant, `leaks` (always 0) and `census()` for the tests.
- **Stages.** Filtration steps and labels follow the technology sheet: Stage 1 Mechanical Element, Stage 2 Demister
  Element, Stage 3 Fibrebed (model pending, not drawn), HEPA Filter - High Efficiency Filter, Carbon Filter Unit,
  Pre-Filtration System (option, model pending).
- **Pre-Filtration System.** `PREFILTER` in the catalog; key suffix `-P1`; slot `prefilter` stays empty (asset
  `prefilter-box` pending). The browser sends `prefilter` only when it is chosen, so saving without it works before the
  database migration `supabase/migrations/20261230000000_prefilter_option.sql` is applied.
- **Door.** `ui/hotspots.js`: while a filter drawer is out, the access door and the door frame (n158, the plate in front
  of the drawers) are hidden.
- **Texts.** Stage texts, hardware panel, labels, summary and filtration steps carry no drawing titles, part numbers or
  internal notes (`plain()` filters data sentences); the data files keep them.

## Carbon filter, installation restart, impeller and isometric view (v0.9)

**Fastening hardware on Vercel.** In v0.8 the Vercel copy left out `assets/models/tools/` (its ignore rule `tools`
matched that folder too), so the drill and ratchet were missing there and the bolts never appeared ("Loading the
hardware…"). `.vercelignore` now anchors its folders to the root (`/tools`), a test checks that no file the app loads is
left out, and a model that does not load is reported in the panel instead of waiting. The tool-access check now runs in
short slices against a snapshot of the installed pose, so the installation opens at once and shows "Checking the tool
access… Bolt k of n" while it works.

**Carbon Filter Unit.** `pipeline/convert_carbon.py` converts the supplied STEP (M05SAF-0218-XB: tray, inner plate,
HEPA Housing Gasket MF-550, 8 small parts, 4 canisters; names read from the STEP and checked against the measured
sizes). Its origin is the gasket's lower face; that face goes on the top face of the selected HEPA filter, centred (the
gasket is the filter's 14.25 in square) — agreed, to be confirmed by AEROEX. One seat per HEPA filter is written to
`data/filters/carbon.json` and the GLB. While it is fitted the filter clamp, its bolts, nuts and knobs are not drawn.
It is a child of the unit (moves with it in the installation), lifted with the HEPA filter by its +, see-through in
X-ray and Section, and the filtration has a Carbon step: the air leaves the HEPA filter up through the four canisters
(no capture claimed). Display colours only: the STEP has none.

**Restart on a base change.** Picking another base while the installation is open puts it back to stage 1 at 0 s:
paused, no fastener fitted, the previous base's bolts, washers, nuts and tools removed, the machine alone in the
isometric view; the new base's hardware is loaded and checked. A HEPA or carbon change keeps the stage. While the
filtration shows the unit at work in the same scene, a base change keeps it installed there and the installation
restarts when it is shown again.

**View Installation.** Opens the large view on the complete installation: machine, base and unit with its filters in
an isometric view (45° round, 35.26° down, from the corner on the unit's side), the machine centred across the view,
the distance fitted to their combined bounding box, reached by a 0.65 s move; the controls stay on. Play runs the
installation from stage 1, which starts in the same view on the machine alone.

**Impeller.** The impeller's 8 blades, shroud and back plate (`ASSETS.mf550.impeller`) are moved into one pivot on its
axis — the unit's vertical through the back plate's centre, measured from the mesh — and turn at 1 turn/s (display
speed), in the sense read from the blade curve; the motor and the inlet bellmouth stay. One animation for the scene
(`Viewer.animators`); it draws frames only when the inside of the unit can be seen. The filtration's swirl follows it.

## Layout, fastening and filtration in operation (v0.8)

**Layout.** The 3D view is the main element: header 50 px (64), mounting cards 54 px (114), filtration panel 208 px
(280), mounting strip 68 px (160); one type scale (body 13 px). The "drag to rotate" hint is gone; the controls are
unchanged. One layout state for the 3D view: picking a base (top cards, bottom strip or the bar over the view) or opening
the installation expands it to the whole window with a short transition; "Exit 3D view" or Escape returns. The bar over
the expanded view holds the mountings, the HEPA and carbon switches (the same store as the panels), the configuration ID,
Installation and Exit. Changing the layout never resets the content: base, HEPA / carbon, installation stage and time,
filtration step and camera stay.

**A base picked: the unit at work.** The view shows the demonstration CNC lathe with the selected base and unit, the
filtration running "in operation" (an overview step that holds while playing; Play / Pause as before; choosing a step
starts the presentation). Particles start only in the machine's cutting zone — behind the door window of the
demonstration model (`data/installation/machining-zone.json`; the model has no interior) — and go through the opening
(and hose) into the unit. New: small metal fines (silver, glinting) caught mostly at Stage 1, and liquid caught on the
Stage 1 and 2 elements draining back down through the inlet into the machine (amber, along the walls), as AEROEX writes
("the smooth metal surfaces quickly drain fluid back to the machine").

**Fastening with the drill.** Stages 3 and 4 of the installation now fasten their joint:

| Base | Base fixing (stage 3) | Source |
| --- | --- | --- |
| Standard | 4 hex flange bolts 1/4-20 × 3/4 with sealing washers down through the tray plate's 4 holes (10 in square) and the roof; hex nuts inside | drawing M05SIK-0001-XE (the Standard kit's tray has that base plate) |
| Pedestal | 8 bolts through the foot's 8 holes; sealing washers and hex nuts inside the machine | drawing M05SIK-0005-XG |
| Offset Pedestal | as the Pedestal, in its foot's 8 holes | closest drawing (agreed) |
| Side Mount | 9 bolts through the wall plate's 9 holes; sealing washers and hex nuts inside the machine | drawing M05SIK-0004-XF |
| Floor / Machine Stand | the Standard tray to the stand top: 4 bolts with sealing washers, hex nuts under the stand top | closest drawing (agreed); stand to floor / machine: to be confirmed |

Unit to tray (stage 4), all six bases: 8 hex flange bolts 1/4-20 × 3/4 (ERP CS-640) with bonded sealing washers
(CS-1039), through the 8 flange slots into the unit's clip nuts. Hole centres and sheet stacks are measured in the kit
CAD (`pipeline/base_fixings.py` → `data/hardware/holes.json`); bolt and washer are the unit CAD's own pair from the access
door; the nut is 099MHN-0001 of the Floor Stand kit CAD. For each joint: the hardware appears in rows with its names and
quantities, each bolt is placed and started by hand, then the supplied cordless drill (assembly app model, socket resized
to the measured hex) comes in, lines up 40 mm out on the axis, engages, drives the bolt home (turns = run / pitch,
1/4-20) and backs off to the next. The tool and its handle position are checked, not assumed: every candidate pose and
every travel path is tested triangle by triangle against the machine, base and unit; where the bolt heads have no room
(Pedestal and Offset Pedestal feet under their trays and gussets, parts of the Side Mount), the drill turns the nuts
inside the machine while the head is held — the machine is shown transparent then (its model has no interior). The 2
unit bolts on the wall side of the Side Mount have no room for the supplied drill or ratchet: they are turned by hand with
an orange turning arrow and flagged. The panel shows each joint's hardware and tool, counts the bolts as they are driven
and highlights the active rows; a label names the bolt being driven. Play / Pause / Replay / stage selection work on the
same time line (and the video renderer samples it).

**Materials up close.** The procedural surface normal was scaled by the meshes' de-quantisation factor, which turned
into blotches at close range; it now uses the object axes without scale (even panels at 0.36 m). The HEPA filter (top
filter, ex Fibre Bed) frame is light galvanised sheet instead of near-black.

## Rendering, hardware, filtration and website interactions (v0.7)

**Black studio.** The 3D view is a black studio: the canvas is transparent over a black backdrop with a faint glow behind
the product; a key light (front, warm), a fill light and two rim lights behind the product are placed around the
camera's view every frame, so the silhouette stays lit from behind whichever way the product is turned; a fixed light
from above casts the contact shadow on a soft floor light pool. The filtration view adds fill light inside the unit.

**Materials.** `pipeline/material_classes.py` gives every unit part a class from its verified name (powder-coated sheet
metal, galvanised steel, aluminium, zinc-plated fasteners, rubber, plastic, filter media …); bases, filters and the CNC
model are classified from their CAD colours. `js/scene/Materials.js` turns a class into a physically based material and
a fine procedural surface computed in the shader (orange peel, spangle, brushing, fibres) — the CAD meshes have no
texture coordinates, and no texture file is downloaded. Colours stay the CAD colours; geometry is never changed.

**Standard Base hardware (stage 4).** After the unit lands in the tray, the 8 serrated flange bolts 1/4-20 × 3/4 in
(ERP CS-640; type confirmed by AEROEX; drawn with the CAD's own hex flange bolt) appear in a row in front of the unit,
named with their quantity, then go side by side around the unit to their slots and are driven along their axis into the
unit's 8 clip nuts (ERP CS-694, CAD item 107). Each bolt line goes through its clip-nut hole along its slot axis; its
flange sits on the outer face of the tray flange. The panel lists the hardware (clip nuts, bolts, and the base-to-machine
fixing, still to be confirmed); rows light up with the animation, a row shows its item in 3D, a part picked in 3D marks
its row. (v0.8: replaced by the fastening of every base, below.)

**Filtration view** (button over the 3D view). Particles — droplets, fine mist, smoke — follow the air path built from the
unit CAD: inlet → Filter Stage 1 (Innovative Mechanical Element, n29) → Filter Stage 2 (Demister Element, n66) →
motorised impeller (n190, bellmouth n202) → HEPA filter of the selected option → clean air out of the top; with the CNC
machine they start inside its enclosure and go through the installation opening (and hose) into the unit. Particles are
caught at each stage and stay where they were caught for a while. X-ray (translucent enclosure) or Section (front half
cut away), particles on / off, speed, and a numbered step presentation (as in AEROEX's explainer videos) with the camera
moving to each stage. It is an illustration: no airflow, efficiency or particle figure is computed or shown; the only
percentages are AEROEX's own published sentences for Stage 1 and Stage 2 (shown without a source line since v0.8).

**aeroex.com interactions** (inspected on the Mist-Fit page, 21 Dec 2026: a Verge3D model in an iframe with
"Interact with 3D model" / "exit 3D model", six mounting buttons, a full-screen button, a lock hotspot that opens the
access door, + hotspots that bring out the Innovative Mechanical Element, the Demister Element and the top filter with a
description and a leader line, − to put them back, hotspots fading when hidden; drag to turn, wheel to zoom):
reproduced here as the lock and + / − hotspots on the unit, **Explore in 3D** (the view fills the window on black with
the six mounting buttons and *Exit 3D view*), full screen, mouse and touch. The CAD has no door hinge: the door is held by
4 bolts, so it is shown unbolted and laid down in front rather than swung open.

## HEPA and carbon filters (v0.6)

AEROEX supplied the filter CAD (18 Dec 2026). The ERP (Suppliers workbook) identifies the parts:

| Option | CAD | ERP | Size |
| --- | --- | --- | --- |
| HEPA 95 % | MF05-F004-B | MF55-F004 "OPDBMV16 … 14.25X14.25X4 GASKET UPSTREAM (HEPA 95%)" | 14.25 × 14.25 × 4 in |
| HEPA 99 % | MF05-F005-C | MF55-F005 "HEPA 99.99% 14.25x14.25x8 with gasket and metal screen" | 14.25 × 14.25 × 8 in |
| Carbon Filter Unit | MF05-F011-XD | — (not in the workbook) | 14.5 × 13.25 × 4.44 in |

So the two HEPA filters **differ in depth** (this replaces the earlier "same geometry, media differs").
`pipeline/convert_filter.py` (`npm run build:filters`) converts them into the unit CAD frame; every placement number is
measured, and written with its checks to `data/filters/<id>.json`:

* **99 %:** the same filter as the unit CAD's own HepaFilter (item 70, node `n51`). Among the 24 axis-aligned
  rotations, the one that puts its 10 blind rivets on the unit CAD's 10 rivets; bounding box within 0.01 mm of `n51`.
* **95 %:** depth axis and gasket face measured from the solid (the gasket is the narrower 6.35 mm layer); gasket face
  down on the face the unit's Filter Gasket sits on, centred on it; pleats laid the same way as the 99 % filter's.
* The selected filter is a child of the unit (it moves and hides with it in the installation view) and the unit CAD's
  own HepaFilter is hidden, so the unit always holds exactly one filter. **Filter view** makes the unit's shell
  translucent; the filter stays solid. Display colours are those of the unit CAD's HepaFilter parts (the filter STEP
  files carry none).
* **Carbon:** converted, but **not drawn**: where it mounts is not in any supplied CAD, so no position is invented.

## Installation view (Phase 3) — demonstration

Agreed with AEROEX: until installation drawings exist, the installation is shown on a **demonstration** CNC lathe, the
supplied look-alike of a DN Solutions PUMA TT1800SY (published envelope L 3905 × W 2070–2250 × H 2080 mm). For each
mounting, `pipeline/cnc_demo.py` adapts the machine model where that mounting needs it — roof or wall openings under the
base, and for the Floor and Machine Stand a hose to an opening — and checks that nothing intersects:

| Mounting | Where | Adapted |
| --- | --- | --- |
| Standard | on the roof | 109.6 mm roof opening under the collar |
| Pedestal | on the roof | 152.4 mm roof opening |
| Offset Pedestal | on the roof, column at the opening | 203.2 mm roof opening |
| Side Mount | right end wall | 152.4 mm wall opening at the plate hole |
| Floor Stand | on the floor, left of the machine | hose to a left-wall opening |
| Machine Stand | on the roof | short hose to a roof opening |

The view says so on screen: *Demonstration machine and layout — not an installation drawing.*

## Backend (Phase 4)

Supabase (Postgres + Auth). Who may do what is decided **in the database**, never in the browser:

* **Employees**: signed in with Google, email exactly `@aeroex.com` (`is_employee()`), checked by Row Level Security on
  every row. They save configurations (`CFG-YYYY-NNNNN`), request quotes (`Q-YYYY-NNNNN`) and create customer links.
* **Customers** have no account. A link `present.html#t=<token>` (the token is after `#`, so it is never sent to a web
  server or logged) is checked by `get_shared_configuration`: hash, expiry (at most 7 days) and revocation, on the
  server. It returns only the public fields. Customers can request a quote through the link (max. 5 per link).
* Confirmations and references are shown only after the server has confirmed; errors are shown as errors.

Schema, policies and setup: `supabase/migrations/20261217000000_sales_configurator.sql`, [docs/BACKEND.md](docs/BACKEND.md).

## Installation videos, SEND VIDEO and AR

* **On hold (v0.6):** the videos are being revised (AEROEX). `js/config/media.js` switches the video functions off:
  SEND VIDEO is disabled and says why, customer links carry no video and the customer page has no video section.
  `data/videos.json` lists no published video. Once the revised set is rendered, uploaded and approved, set the flag
  to `'ready'`.
* **Videos:** six MP4 files (1280 × 720, 30 fps, H.264, 30 s), one per mounting — the filtration options do not change
  the installation. Each is the installation player's own animation sampled frame by frame (`tools/render_videos.cjs`):
  title card, the five stages with captions and a progress line, end card. They are made once, kept in the private
  Supabase bucket `install-videos` and never rendered when a link is sent.
* **SEND VIDEO** (employees): plays the video of the selected mounting (signed URL, employees only) and creates a
  7-day customer link; the configuration is saved first if needed. The server picks the video from the saved mounting.
* **Customer page:** plays the video of its link through the `share-video` Edge Function, which checks the link again
  and signs a URL valid for at most one hour.
* **View in AR** places the configured product at 1:1: iPhone / iPad open AR Quick Look with a USDZ made in the browser;
  Android phones with ARCore use WebXR (tap to place on the floor); elsewhere a QR code opens the same configuration on
  a phone, with a USDZ download.

## Assets and security

This repository is public. **No CAD file is committed** (`.gitignore` refuses `*.step`, `*.glb`, `*.usdz`, `*.mp4`, …).
The unit model is read from the assembly app's site. Agreed with AEROEX on 17 Dec 2026, these display meshes (no STEP)
are served from this site: the six bases (`assets/models/bases/*.glb`, ~0.6 MB) and the simplified demonstration lathe
(`assets/models/cnc/tt1800sy-demo.glb`, 73 KB); under the same rule, the two HEPA filter display meshes
(`assets/models/filters/hepa-95.glb`, `hepa-99.glb`, ~37 KB). The carbon filter mesh is not published while it is not
shown. Moving them to private storage with signed URLs is not implemented
(it needs a Supabase Edge Function so the customer page can still load them).

The browser holds no secret: only the project URL and the public anon key go into `js/config/backend.js`. Never put
the `service_role` key, the database password or the Google client secret in this repository.

The assembly app (`opinofaeroex/mf550-assembly`) is a reference only and is not changed by this project.

## Known limitations

* The base-to-machine fixing (tray and collar to the machine roof) is not in the CAD or ERP: flagged in the hardware panel.
* The filtration view is a qualitative illustration (no CFD, no measured efficiency); the CNC source and path are on the
  demonstration machine.

* Installation view and its video scene are a demonstration, not an installation drawing.
* Carbon Filter Unit: model received, mounting position not known — not drawn on the unit (labelled everywhere).
* HEPA 95 %: the 4 in filter sits on the HEPA seat; the unit CAD's Filter Clamp stays where the CAD has it (set for the
  8 in filter), 100 mm above the 95 % filter. How the 95 % filter is clamped is to be confirmed by AEROEX.
* Installation videos on hold (being revised); SEND VIDEO is off until they are released.
* Backend not yet run against a live Supabase project or real Google sign-in (tested with a local database and a
  mocked API only).
* AR not tested on real phones. The USDZ is about 36 MB (the full unit CAD as USD text), so the first tap on an
  iPhone may take several seconds.
* The installation videos show the demonstration installation; they must be re-rendered (`tools/render_videos.cjs`)
  and re-uploaded when the installation or the models change.
* The unit CAD's HepaFilter (item 70) is labelled "Fibre Bed Filter" in the assembly app; its ERP number MF55-F005 is
  the 99.99 % HEPA filter, which matches the supplied MF05-F005-C exactly. This app shows it as the HEPA filter.
* How each base is fixed to the machine (bolts, opening sizes and positions, hose routes) is not in the CAD: shown as a
  demonstration and marked "to be confirmed by AEROEX engineering".
* Quote requests are not emailed; they are read in Supabase.
