# Mist-Fit 550 — Sales Configurator (AEROEX Technologies)

Internal sales tool for the AEROEX sales department: configure the Mist-Fit 550 (6 mounting options × HEPA 95 % / 99 % ×
Carbon Filter Unit yes / no = 24 configurations), see it in 3D, show its installation on a CNC lathe, render a video,
view it in AR, save it, request a quote and share a 7-day read-only presentation with a customer.

**Version 0.4.0 — Phases 2C to 6.** Live: <https://opinofaeroex.github.io/mf550-sales-configurator/>

## Status

"Tested" means an automated check ran and passed (see [Tests](#tests)); a screen that exists is not counted as done.

| Function | Status | Notes |
| --- | --- | --- |
| 6 mountings, HEPA 95 / 99 %, carbon yes / no, 24 keys (`MF550-OFFPED-H99-C1`), address `#/configure/<key>`, Reset | **Tested** | unchanged from 0.3 |
| 3D view: Mist-Fit 550 CAD on the six AEROEX kit bases, seated on the 8 clip nuts | **Tested** | unchanged from 0.3 |
| HEPA element (Phase 2C): the Pleated Filter Element 70.2 of the unit CAD, highlighted on a grade change; **Filter view** shows it through the housing | **Tested** | same element for 95 % and 99 %, the media grade differs (AEROEX) |
| Carbon Filter Unit in 3D | **Waiting for CAD** | shown as "3D model pending", no stand-in geometry |
| Installation view (Phase 3): the configuration on a demonstration CNC lathe, 5 steps, play, exploded | **Tested** | demonstration machine and layout, **not an installation drawing** |
| Sign-in with Google (@aeroex.com), Save, Saved list, Request a Quote, customer links (create / revoke), customer page | **Built and tested against a local database and a mocked API; not yet run on a live project** | needs the Supabase project and Google client ([docs/BACKEND.md](docs/BACKEND.md)) |
| Database rules (Row Level Security, link expiry / revocation, quote limits) | **Tested** on local PostgreSQL 16 with Supabase's auth functions emulated | the same SQL runs on Supabase |
| Create Video (Phase 5): MP4 of the selected configuration, rendered in the browser | **Tested** in headless Chromium (H.264) | Safari / Firefox use their own encoders (VP9 / AV1 where H.264 is missing) |
| View in AR (Phase 5): iPhone / iPad AR Quick Look (USDZ made in the browser), Android WebXR, QR fallback | **Partly tested**: USDZ file and fallback tested; AR itself needs a real phone | |
| Customer presentation page (Phase 6, `present.html#t=<token>`) | **Tested** against the mocked API | read-only; 3D, installation, video, AR, quote request |
| Private storage of models (signed URLs) | **Not implemented** | display meshes stay public as agreed (see [Assets and security](#assets-and-security)) |
| Email notification of quote requests | **Not implemented** | requests are stored in `quote_requests`; see docs/BACKEND.md |

### Missing inputs

| Input | Needed for |
| --- | --- |
| Carbon Filter Unit CAD and its position on the Mist-Fit 550 | Carbon in 3D, video, AR |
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
npm test                                     # 33 checks: catalog, 24 configurations, bases, HEPA, installation, layout
npm run test:backend                         # 19 checks: sign-in, save, quote, links, customer page (mocked Supabase API)
npm run test:media                           # 14 checks: video (ffprobe, frames, reproducible), USDZ, AR fallback
npm run test:db                              # 34 checks: database rules on a throw-away PostgreSQL 15+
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
| `js/scene/` | `Viewer`, `AssetLibrary` (load once), `ProductScene` (base / product / HEPA / carbon, highlight, filter view) |
| `js/install/InstallationView.js`, `js/ui/installation.js` | Installation view and its step panel |
| `js/backend/` | Supabase client (lazy), employee session, API calls |
| `js/media/video.js`, `js/media/ar.js`, `js/ui/media.js` | Video rendering and encoding; USDZ, Quick Look, WebXR; their dialogs |
| `js/ui/controls.js`, `js/ui/backendUi.js`, `js/ui/fit.js` | Selectors and panels; sign-in, save, quote, links; layout scale |
| `present.html`, `js/present.js`, `css/present.css` | Customer presentation page |
| `supabase/migrations/` | The database: tables, Row Level Security, functions |
| `supabase/tests/` | Database tests (local PostgreSQL) |
| `pipeline/convert_base.py`, `build_bases.sh` | Base kit STEP → display GLB + `data/bases/<mounting>.json` |
| `pipeline/convert_cnc.py`, `cnc_demo.py` | CNC STEP → GLB; demonstration openings and hoses per mounting + `data/installation/tt1800sy-demo.json` |
| `tools/render_thumbs.cjs` | Card and product images from the 3D models |
| `tests/` | `smoke.cjs`, `backend.cjs`, `media.cjs` |

## HEPA (Phase 2C)

The Mist-Fit 550 CAD already contains the HEPA element: *Pleated Filter Element 70.2* (node `n64`) in its housing
(`n52`, `n53`) with its gasket (`n65`). AEROEX confirmed that the 95 % and 99 % elements have the same geometry and
differ in the filter media, so the same CAD element is shown for both; a grade change highlights it, and **Filter view**
makes the housing translucent to show it in place.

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

## Video and AR (Phase 5)

* **Create Video** renders the selected configuration frame by frame from the same scene code and CAD models
  (title, mounting and kit, HEPA element in filter view, carbon, the complete unit, the installation, end card) and
  encodes an MP4 with WebCodecs in the browser: HD or Full HD, 30 fps, about 27 s. Each frame depends only on its time,
  so the same configuration gives the same encoded video. Nothing is uploaded.
* **View in AR** places the configured product at 1:1: iPhone / iPad open AR Quick Look with a USDZ made in the browser;
  Android phones with ARCore use WebXR (tap to place on the floor); elsewhere a QR code opens the same configuration on
  a phone, with a USDZ download.

## Assets and security

This repository is public. **No CAD file is committed** (`.gitignore` refuses `*.step`, `*.glb`, `*.usdz`, `*.mp4`, …).
The unit model is read from the assembly app's site. Agreed with AEROEX on 17 Dec 2026, these display meshes (no STEP)
are served from this site: the six bases (`assets/models/bases/*.glb`, ~0.6 MB) and the simplified demonstration lathe
(`assets/models/cnc/tt1800sy-demo.glb`, 73 KB). Moving them to private storage with signed URLs is not implemented
(it needs a Supabase Edge Function so the customer page can still load them).

The browser holds no secret: only the project URL and the public anon key go into `js/config/backend.js`. Never put
the `service_role` key, the database password or the Google client secret in this repository.

The assembly app (`opinofaeroex/mf550-assembly`) is a reference only and is not changed by this project.

## Known limitations

* Installation view and its video scene are a demonstration, not an installation drawing.
* Carbon Filter Unit: no 3D model yet (labelled pending everywhere, including the video).
* Backend not yet run against a live Supabase project or real Google sign-in (tested with a local database and a
  mocked API only).
* AR not tested on real phones. The USDZ is about 36 MB (the full unit CAD as USD text), so the first tap on an
  iPhone may take several seconds.
* Video rendering time depends on the computer's graphics (measured only in the test environment, which has no
  graphics card: about 0.5 s per frame at 640 × 360); the browser tab must stay open while it renders. Firefox and
  Safari use the codecs they support.
* Quote requests are not emailed; they are read in Supabase.
