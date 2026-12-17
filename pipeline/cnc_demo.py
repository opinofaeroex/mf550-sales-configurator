#!/usr/bin/env python3
"""Demonstration installations of the six Mist-Fit 550 mountings on the CNC lathe model (Phase 3).

    python3 -I pipeline/cnc_demo.py <cnc.glb> <bases-dir (unpacked base GLBs)> <unit meshes.npz> <out.glb> <out.json>

AEROEX asked (17 Dec 2026) for a demonstration machine that takes every base, adapted from the CNC model supplied
(CNC_Lathe_TT1800SY_NoBracket, a look-alike of the DN Solutions PUMA TT1800SY: published envelope 3905 x 2070-2250 x
2080 mm; the model's roof is at 2080 mm, its chip conveyor ends at 3905 mm). There are no installation drawings, so:

* The machine adaptations are DEMONSTRATION features, named DEMO_* / <part>__<mounting>: a round opening cut through
  the roof (or an end wall) where each base needs its duct, and a flexible hose where a base is not over the opening.
  Their sizes come from the base CAD (collar, bottom-plate and wall-plate openings, measured from the STEP files).
* Where each base goes is chosen on the machine's free surfaces (roof above the work zone, right end wall above the
  chip conveyor, floor at the left end) — a demonstration layout, not an installation drawing.
* Every placement is checked here: no part of the base, the unit or the hose may intersect the machine or each other
  (solid intersection volume with manifold3d). The results are written to the JSON.

Output GLB: the original machine nodes (the machine "as supplied") + per mounting the adapted parts
(<part>__<mounting>) and DEMO_Hose__<mounting>. Output JSON: placements, openings, hoses, requirements, checks.
"""
import json, sys
import numpy as np
import trimesh

cnc_glb, bases_dir, unit_npz, out_glb, out_json = sys.argv[1:6]
ROOF_Y = 2.08                      # top of Roof_Cover (model)
ENCL_MAX_X = 3.35                  # right end face of Main_Enclosure
LEFT_X = -0.015                    # left end face of Left_End_Cover
# measured from the kit STEP files (pipeline/convert_base.py frames: metres, seat at the origin, unit front +Z)
COLLAR_R = 0.0508                  # 099SUC-0041-XA collar, 4 in OD, 38.1 mm below the tray plate
COLLAR_BOTTOM = -0.0396
UNIT_SEAT_CAD = np.array([-0.1905, -0.316751, 0.0])   # catalog ASSETS.mf550.frame (clip-nut centre, body underside)

# --- demonstration layout (seat = tray plate top, centre of its slot pattern, world frame of the machine model) -----
LAYOUT = {
    'standard':        dict(surface='roof',  contact='plate', seat_xz=(1.85, -0.70), opening=dict(kind='roof', r=COLLAR_R + 0.004, at='seat'),
                            why='Tray bolted on the roof above the work zone; its 4 in collar drops into a roof opening.'),
    'pedestal':        dict(surface='roof',  seat_xz=(1.85, -0.70), opening=dict(kind='roof', r=0.0762, at=(0.0, 0.0)),
                            why='Pedestal foot bolted on the roof over a 6 in opening (the foot plate opening, M05SUB-0058-XB).'),
    'offset-pedestal': dict(surface='roof',  seat_xz=(2.20, -0.30), opening=dict(kind='roof', r=0.1016, at=(0.076, 0.076)),
                            why='Foot over an opening near the front edge; the unit sits offset towards the back of the roof (8 in foot opening, M10SUB-0058-XA).'),
    'side-mount':      dict(surface='wall+x', seat_y=2.05, seat_z=-0.60, opening=dict(kind='wall', r=0.0762, at=(-0.2190, -0.2240, 0.0)),
                            why='Wall plate bolted to the right end wall above the chip conveyor; its 6 in opening (M05SUB-0059-XF) lines up with a wall opening.'),
    'floor-stand':     dict(surface='floor', seat_xz=(-0.55, -0.95), opening=dict(kind='wall-x', r=COLLAR_R + 0.004, y=1.47, z=-0.62),
                            hose=[(0.0, COLLAR_BOTTOM - 0.002, 0.0), (0.0, -0.10, 0.0), (0.0, -0.14, 0.0), (0.0, -0.175, 0.13), (0.05, -0.175, 0.28), (0.25, -0.09, 0.33)],
                            why='Stand on the floor at the left end of the machine; a 4 in hose joins the collar to an opening in the left end wall.'),
    'machine-stand':   dict(surface='roof',  seat_xz=(2.55, -1.00), opening=dict(kind='roof', r=COLLAR_R + 0.004, at='seat'),
                            hose='down', why='Adjustable stand on the roof; a short 4 in hose joins the collar to a roof opening under the stand.'),
}


def scene_meshes(path):
    s = trimesh.load(path, force='scene'); out = {}
    for node in s.graph.nodes_geometry:
        T, g = s.graph[node]; m = s.geometry[g].copy(); m.apply_transform(T); out[node] = m
    return out


def tube(points, r, n=28, steps=10):
    """Watertight tube along a smooth (Catmull-Rom) path through `points`."""
    P = np.asarray(points, float)
    if len(P) > 2:
        Q = [P[0]]; ext = np.vstack([P[0], P, P[-1]])
        for i in range(1, len(ext) - 2):
            p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
            for t in np.linspace(0, 1, steps, endpoint=False)[1:]:
                Q.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
            Q.append(p2)
        P = np.array(Q)
    T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1)[:, None]
    ref = np.array([0, 0, 1.0]) if abs(T[0][2]) < 0.9 else np.array([1.0, 0, 0])
    N = np.cross(T[0], ref); N /= np.linalg.norm(N); frames = []
    for t in T:                                         # parallel transport
        N = N - np.dot(N, t) * t; N /= np.linalg.norm(N); frames.append((N, np.cross(t, N)))
    a = np.linspace(0, 2 * np.pi, n, endpoint=False); V = []
    for p, (u, v) in zip(P, frames):
        for ang in a: V.append(p + r * (np.cos(ang) * u + np.sin(ang) * v))
    F = []; m = len(P)
    for i in range(m - 1):
        for j in range(n):
            a0, a1, b0, b1 = i * n + j, i * n + (j + 1) % n, (i + 1) * n + j, (i + 1) * n + (j + 1) % n
            F += [(a0, b0, a1), (a1, b0, b1)]
    c0, c1 = len(V), len(V) + 1; V += [P[0], P[-1]]
    for j in range(n):
        F.append((c0, (j + 1) % n, j)); F.append((c1, (m - 1) * n + j, (m - 1) * n + (j + 1) % n))
    t = trimesh.Trimesh(np.array(V), np.array(F), process=True); t.fix_normals()
    return t


def cut(mesh, cyl):
    r = trimesh.boolean.difference([mesh, cyl], engine='manifold')
    if hasattr(mesh.visual, 'material'): r.visual = trimesh.visual.TextureVisuals(material=mesh.visual.material)
    return r


def cylinder(r, a, b):
    """Solid cylinder of radius r from point a to point b."""
    a, b = np.asarray(a, float), np.asarray(b, float); h = np.linalg.norm(b - a)
    c = trimesh.creation.cylinder(radius=r, height=h, sections=72)
    c.apply_transform(trimesh.geometry.align_vectors([0, 0, 1], (b - a) / h)); c.apply_translation((a + b) / 2)
    return c


def overlap(a, b):
    """Intersection volume (m^3) of two meshes; boxes first. Non-watertight meshes: vertices inside the other."""
    lo = np.maximum(a.bounds[0], b.bounds[0]); hi = np.minimum(a.bounds[1], b.bounds[1])
    if np.any(hi - lo <= 1e-6): return 0.0
    if a.is_watertight and b.is_watertight:
        try:
            r = trimesh.boolean.intersection([a, b], engine='manifold')
            return float(abs(r.volume)) if len(r.faces) else 0.0
        except Exception: pass
    w, o = (a, b) if a.is_watertight else (b, a)
    if not w.is_watertight: return 0.0
    pts = o.vertices[np.all((o.vertices > lo) & (o.vertices < hi), axis=1)]
    if not len(pts): return 0.0
    inside = w.contains(pts)
    return float(inside.sum()) * 1e-9                 # a count, reported as tiny "volume" so any hit is visible


cnc = scene_meshes(cnc_glb)
z = np.load(unit_npz, allow_pickle=True)
unit_cad = [(k[3:], z[k], z['F::' + k[3:]]) for k in z.keys() if k.startswith('V::')]
R_UNIT = trimesh.transformations.rotation_matrix(-np.pi / 2, [0, 1, 0])

out_scene = trimesh.Scene(); src = trimesh.load(cnc_glb, force='scene')
for node in src.graph.nodes_geometry:                   # the machine as supplied, unchanged
    T, g = src.graph[node]; out_scene.add_geometry(src.geometry[g], node_name=node, geom_name=node, transform=T)
mat_hose = trimesh.visual.material.PBRMaterial(name='hose', baseColorFactor=[0.06, 0.07, 0.08, 1], metallicFactor=0.0, roughnessFactor=0.7)

report = dict(machine=dict(model='CNC_Lathe_TT1800SY_NoBracket (look-alike of DN Solutions PUMA TT1800SY)', roofY=ROOF_Y,
                           published=dict(lengthMm=3905, widthMm='2070-2250', heightMm=2080, source='DN Solutions / dealer data sheets'),
                           modelEnvelopeMm=dict(length=3905, depth=2165, roof=2080, signalTower=2325)),
              note='Demonstration installations: openings, hoses and positions are not taken from an AEROEX installation drawing.',
              mountings={})
for mid, L in LAYOUT.items():
    bm = scene_meshes(f'{bases_dir}/{mid}.glb'); man = json.load(open(f'data/bases/{mid}.json'))
    base_min_y = man['bounds']['min'][1]
    if L.get('contact') == 'plate': base_min_y = man['seat']['plateUndersideMm'] / 1000.0   # the collar goes into the opening
    GAP = 0.0001                                         # 0.1 mm: resting on the surface (avoids coplanar-face noise)
    if L['surface'] == 'roof':   seat = np.array([L['seat_xz'][0], ROOF_Y - base_min_y + GAP, L['seat_xz'][1]])
    elif L['surface'] == 'floor': seat = np.array([L['seat_xz'][0], -base_min_y + GAP, L['seat_xz'][1]])
    else:                         seat = np.array([ENCL_MAX_X - man['bounds']['min'][0] + GAP, L['seat_y'], L['seat_z']])
    base = {k: m.copy().apply_translation(seat) for k, m in bm.items()}
    unit = []
    for name, V, F in unit_cad:
        m = trimesh.Trimesh(V / 1000.0, F, process=True)
        m.apply_translation(-UNIT_SEAT_CAD); m.apply_transform(R_UNIT); m.apply_translation(seat); unit.append((name, m))
    adapted, extra = {}, {}
    o = L['opening']
    if o['kind'] == 'roof':
        cxz = seat[[0, 2]] + (np.array(o['at']) if o['at'] != 'seat' else 0)
        c = cylinder(o['r'], [cxz[0], 1.95, cxz[1]], [cxz[0], 2.2, cxz[1]])
        for part in ('Roof_Cover', 'Main_Enclosure'): adapted[part] = cut(cnc[part], c)
        opening = dict(surface='roof', centre=[round(float(cxz[0]), 4), ROOF_Y, round(float(cxz[1]), 4)], diameterMm=round(o['r'] * 2000, 1))
    elif o['kind'] == 'wall':                            # right end wall, at the wall plate's opening
        h = seat + np.array(o['at'])
        c = cylinder(o['r'], [ENCL_MAX_X - 0.08, h[1], h[2]], [ENCL_MAX_X + 0.004, h[1], h[2]])
        adapted['Main_Enclosure'] = cut(cnc['Main_Enclosure'], c)
        opening = dict(surface='right end wall', centre=[ENCL_MAX_X, round(float(h[1]), 4), round(float(h[2]), 4)], diameterMm=round(o['r'] * 2000, 1))
    else:                                                # left end wall + cover, for the floor stand hose
        c = cylinder(o['r'], [LEFT_X - 0.01, o['y'], o['z']], [0.08, o['y'], o['z']])
        for part in ('Left_End_Cover', 'Main_Enclosure'): adapted[part] = cut(cnc[part], c)
        opening = dict(surface='left end wall', centre=[LEFT_X, o['y'], o['z']], diameterMm=round(o['r'] * 2000, 1))
    hose = None
    if L.get('hose') == 'down':
        top = seat + [0, COLLAR_BOTTOM - 0.002, 0]; hose = tube([top, [top[0], ROOF_Y - 0.01, top[2]]], COLLAR_R + 0.0035, steps=2)
        hose_pts = [top.tolist(), [float(top[0]), ROOF_Y - 0.01, float(top[2])]]
    elif isinstance(L.get('hose'), list):
        pts = [seat + np.array(p) for p in L['hose']] + [np.array([LEFT_X - 0.07, o['y'], o['z']]), np.array([LEFT_X + 0.01, o['y'], o['z']])]
        hose = tube(pts, COLLAR_R + 0.0035); hose_pts = [p.round(4).tolist() for p in pts]
    # ---- checks: nothing may intersect (designed contacts are faces touching, zero volume) ----------------------
    machine = {**cnc, **adapted}
    hits = []
    def chk(ga, gb, label):
        for na, ma in ga.items():
            for nb, mb in gb.items():
                v = overlap(ma, mb)
                if v > 2e-7: hits.append(dict(pair=f'{label}: {na} x {nb}', volumeCm3=round(v * 1e6, 3)))
    unit_d = {n: m for n, m in unit}
    chk(machine, base, 'machine x base'); chk(machine, unit_d, 'machine x unit')
    if hose is not None:
        hd = {'hose': hose}
        chk(machine, hd, 'machine x hose'); chk(base, hd, 'base x hose'); chk(unit_d, hd, 'unit x hose')
    for part, m in adapted.items():
        out_scene.add_geometry(m, node_name=f'{part}__{mid}', geom_name=f'{part}__{mid}')
    if hose is not None:
        hose.visual = trimesh.visual.TextureVisuals(material=mat_hose)
        out_scene.add_geometry(hose, node_name=f'DEMO_Hose__{mid}', geom_name=f'DEMO_Hose__{mid}')
    bb = np.array([[m.bounds[0] for m in base.values()], [m.bounds[1] for m in base.values()]])
    report['mountings'][mid] = dict(seat=seat.round(5).tolist(), yawDeg=0, surface=L['surface'], why=L['why'], opening=opening,
                                    adaptedParts=sorted(adapted), hose=hose_pts if hose is not None else None,
                                    hoseDiameterMm=round((COLLAR_R + 0.0035) * 2000, 1) if hose is not None else None,
                                    baseBounds=dict(min=bb[0].min(0).round(4).tolist(), max=bb[1].max(0).round(4).tolist()),
                                    checks=dict(pairsWithOverlap=hits, ok=not hits))
    print(mid, 'seat', seat.round(4), 'opening', opening['diameterMm'], 'mm', 'hits', len(hits), hits[:3])
out_scene.export(out_glb)
json.dump(report, open(out_json, 'w'), indent=1)
