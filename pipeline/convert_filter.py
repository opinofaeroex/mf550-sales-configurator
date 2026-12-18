#!/usr/bin/env python3
"""Convert an AEROEX filter STEP (MF05-F0xx, SolidWorks 2022) to a display GLB for the configurator.

    python3 -I pipeline/convert_filter.py --step <filter.step> --out <out.glb> --manifest <out.json> \
        --assembly <mf550-assembly/public/assets/unit/assembly.json> --place match|seat|none [--ridges-like <hepa json>]

Nothing that places the filter is typed in by hand; every number comes from the STEP or the Mist-Fit 550 CAD:

* Open CASCADE (OCP) reads the STEP and converts its inch units to millimetres. The bodies are read as solids, or as
  shells when the file is a surface model (MF05-F005-C, MF05-F011-XD). Each body is sorted by measured geometry into
  housing / element / gasket / rivets / rails; the parts of one class are merged into one glTF node of that name.
* Output frame = the Mist-Fit 550 CAD frame (metres, Y up, front +X), so the configurator places a filter with the
  unit's own transform. Three placement modes:
  --place match  the filter is the same part as the unit CAD's HepaFilter (n51): among the 24 axis-aligned rotations,
                 take the one whose blind rivets land on the unit CAD's 10 blind rivets (n54..n63); the translation is
                 the mean offset. The rivet residual and the bounding-box difference to n51 go into the manifest.
  --place seat   another filter in the same seat: its gasket face goes down on the face the unit's Filter Gasket (n65)
                 sits on, centred on n65. Depth axis = the shortest extent; gasket end = the end whose outermost face is
                 the smaller one (the gasket is narrower than the frame). Turn about Y: the pleat ridges run the same way
                 as those of the filter in --ridges-like (the 99 % element placed with --place match).
  --place none   mounting position not known: STEP frame, mm -> m, centred on its bounding box; the manifest says so.
* Display colours: the colours of the unit CAD's HepaFilter parts (housing, element, gasket, rivets). The supplied filter
  STEP files carry no colours. The carbon element has no CAD colour: it is drawn dark grey (display colour only).
"""
import json, argparse, itertools, re
import numpy as np
import trimesh
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString
from OCP.XCAFDoc import XCAFDoc_DocumentTool
from OCP.OCP.collections import Sequence_TDF_Label as LabelSeq
from OCP.TopLoc import TopLoc_Location
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED, TopAbs_SHELL, TopAbs_SOLID
from OCP.BRep import BRep_Tool
from OCP.TopoDS import TopoDS
from OCP.Bnd import Bnd_Box
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.GeomAbs import GeomAbs_Plane

ap = argparse.ArgumentParser()
ap.add_argument('--step', required=True); ap.add_argument('--out', required=True); ap.add_argument('--manifest', required=True)
ap.add_argument('--assembly', required=True, help='assembly.json of the Mist-Fit 550 CAD (mf550-assembly app)')
ap.add_argument('--place', choices=['match', 'seat', 'none'], required=True)
ap.add_argument('--media', choices=['hepa', 'carbon'], default='hepa')
ap.add_argument('--ridges-like', help='manifest of the filter whose pleat direction --place seat follows')
a = ap.parse_args()

# colours of the unit CAD's HepaFilter parts (glTF linear factors read from MF-550-210-B_GROUPED_ASSEMBLY.glb)
CAD = dict(housing=[0.402, 0.4452, 0.552], element=[1.0, 1.0, 0.2159], gasket=[0.0513] * 3, rivets=[0.5271] * 3)
COLOURS = dict(CAD, rails=CAD['housing'])
if a.media == 'carbon': COLOURS['element'] = [0.06, 0.062, 0.066]              # display colour only (no CAD colour)

unit = {n['id']: n for n in json.load(open(a.assembly))['nodes']}
def ubox(i): return np.array(unit[i]['bboxMin']), np.array(unit[i]['bboxMax'])


def read_bodies(path):
    doc = TDocStd_Document(TCollection_ExtendedString('doc'))
    r = STEPCAFControl_Reader(); r.SetNameMode(True)
    assert r.ReadFile(path) == 1, f'cannot read {path}'
    r.Transfer(doc)
    st = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())
    roots = LabelSeq(); st.GetFreeShapes(roots)
    out = []
    for i in range(1, roots.Length() + 1):
        shape = st.GetShape_s(roots.Value(i))
        kind = TopAbs_SOLID
        if not TopExp_Explorer(shape, TopAbs_SOLID).More(): kind = TopAbs_SHELL
        ex = TopExp_Explorer(shape, kind)
        while ex.More(): out.append(ex.Current()); ex.Next()
    return out, ('solid' if kind == TopAbs_SOLID else 'shell')


def bbox(s):
    b = Bnd_Box(); BRepBndLib.Add_s(s, b, False); mn, mx = b.CornerMin(), b.CornerMax()
    return np.array([mn.X(), mn.Y(), mn.Z()]), np.array([mx.X(), mx.Y(), mx.Z()])


def mesh_of(shape, fine=True):
    BRepMesh_IncrementalMesh(shape, 0.2 if fine else 0.35, False, 0.3, True)
    V, F, faces = [], [], []
    ex = TopExp_Explorer(shape, TopAbs_FACE)
    while ex.More():
        f = TopoDS.Face(ex.Current()); loc = TopLoc_Location()
        tri = BRep_Tool.Triangulation_s(f, loc)
        if tri is not None:
            tr = loc.Transformation(); base = len(V); f0 = len(F)
            for i in range(1, tri.NbNodes() + 1):
                p = tri.Node(i).Transformed(tr); V.append((p.X(), p.Y(), p.Z()))
            rev = f.Orientation() == TopAbs_REVERSED
            for i in range(1, tri.NbTriangles() + 1):
                x, y, z = tri.Triangle(i).Get()
                F.append((base + x - 1, base + z - 1, base + y - 1) if rev else (base + x - 1, base + y - 1, base + z - 1))
            faces.append((f, f0, len(F)))
        ex.Next()
    return np.array(V, float), np.array(F, int), faces


bodies, kind = read_bodies(a.step)
boxes = [bbox(s) for s in bodies]
lo = np.min([b[0] for b in boxes], 0); hi = np.max([b[1] for b in boxes], 0)
ext = hi - lo
depth = int(np.argmin(ext))                                    # filter depth axis (the shortest extent)
plane = [i for i in range(3) if i != depth]

# ---- sort the bodies by measured geometry --------------------------------------------------------------------------
parts = []
for s, (mn, mx) in zip(bodies, boxes):
    e = mx - mn
    if e.max() < 1e-3 or np.sort(e)[1] < 0.05: continue           # degenerate (zero-thickness) bodies: not drawn
    span = e[plane] / ext[plane]
    if kind == 'solid': cls = 'solid'                                # one body: split by faces below
    elif e.max() < 10: cls = 'rivets'                                # blind rivets (6.4 mm heads)
    elif e[depth] < 0.06 * ext[depth] and span.min() > 0.9: cls = 'gasket'           # thin layer over the whole face
    elif span.min() > 0.75 and span.max() > 0.95 and e[depth] < 0.995 * ext[depth] and \
            any(abs(mn[i] - lo[i]) < 4 or abs(mx[i] - hi[i]) < 4 for i in plane):
        cls = 'housing'                                              # housing halves reach the outer faces
    elif min(e[plane]) < 25 and max(e[plane]) > 200 and e[depth] > 0.95 * ext[depth]:
        cls = 'rails'                                                # flanged side rails, past the housing in depth
    else: cls = 'element'                                            # the pleated media inside the housing
    parts.append(dict(shape=s, cls=cls, min=mn, max=mx))
counts = {}
for p in parts: counts[p['cls']] = counts.get(p['cls'], 0) + 1

# ---- single-solid filter (MF05-F004-B): split its faces into gasket / frame / pleated element ----------------------
def solid_parts(p):
    V, F, faces = mesh_of(p['shape'])
    mn, mx = p['min'], p['max']
    # the gasket end: the end of the depth axis whose outermost planar face is the smaller one
    ends = {}
    for f, f0, f1 in faces:
        ad = BRepAdaptor_Surface(f)
        if ad.GetType() != GeomAbs_Plane: continue
        d = ad.Plane().Axis().Direction(); n = np.array([d.X(), d.Y(), d.Z()])
        if abs(n[depth]) < 0.999: continue
        fmn, fmx = bbox(f)
        for end, val in (('min', mn[depth]), ('max', mx[depth])):
            if abs(fmn[depth] - val) < 0.05: ends[end] = (fmx - fmn)[plane].min()
    gasket_end = min(ends, key=ends.get)
    g_val = mn[depth] if gasket_end == 'min' else mx[depth]
    # gasket = the faces of the step at that end, down to the next level where the face widens to the frame
    cls = np.empty(len(F), object)
    frame_half = (mx - mn)[plane].min() / 2
    levels = []
    for f, f0, f1 in faces:
        ad = BRepAdaptor_Surface(f)
        if ad.GetType() == GeomAbs_Plane:
            d = ad.Plane().Axis().Direction()
            if abs([d.X(), d.Y(), d.Z()][depth]) > 0.999:
                fmn, fmx = bbox(f)
                if (fmx - fmn)[plane].min() / 2 > frame_half - 1: levels.append(fmn[depth])
    frame_end = min(levels, key=lambda y: abs(y - g_val))       # the frame face nearest the gasket end
    lo_g, hi_g = sorted([g_val, frame_end])
    c = (mn + mx) / 2
    for f, f0, f1 in faces:
        fmn, fmx = bbox(f)
        inside = all(fmn[i] > c[i] - frame_half + 12 and fmx[i] < c[i] + frame_half - 12 for i in plane)
        if fmn[depth] >= lo_g - 0.05 and fmx[depth] <= hi_g + 0.05 and (fmx - fmn)[plane].min() / 2 < frame_half - 1:
            k = 'gasket'
        elif inside: k = 'element'                                 # the pleat pack, its sides included
        else: k = 'housing'
        cls[f0:f1] = k
    return V, F, cls, gasket_end, round(abs(frame_end - g_val), 2)


meshes = {}                                                      # class -> list of (V mm, F)
gasket_end = None; gasket_mm = None
for p in parts:
    if p['cls'] == 'solid':
        V, F, cls, gasket_end, gasket_mm = solid_parts(p)
        for k in set(cls):
            sel = np.where(cls == k)[0]; meshes.setdefault(k, []).append((V, F[sel]))
        counts = {k: 1 for k in set(cls)}
    else:
        V, F, _ = mesh_of(p['shape'], p['cls'] != 'rivets')
        if len(F): meshes.setdefault(p['cls'], []).append((V, F))
if gasket_end is None and 'gasket' in meshes:
    g = [p for p in parts if p['cls'] == 'gasket'][0]
    gasket_end = 'max' if (g['min'][depth] + g['max'][depth]) / 2 > (lo[depth] + hi[depth]) / 2 else 'min'
    gasket_mm = round(float((g['max'] - g['min'])[depth]), 2)

# ---- placement --------------------------------------------------------------------------------------------------------
def rotations():
    for perm in itertools.permutations(range(3)):
        for signs in itertools.product((1, -1), repeat=3):
            R = np.zeros((3, 3))
            for r, (c, s) in enumerate(zip(perm, signs)): R[r, c] = s
            if np.isclose(np.linalg.det(R), 1): yield R

checks = {}
if a.place == 'match':
    ref = [i for i in unit['n51']['children'] if 'Rivet' in unit[i]['name']]
    U = np.array([(np.array(unit[i]['bboxMin']) + np.array(unit[i]['bboxMax'])) / 2 for i in ref])        # metres
    S = np.array([(p['min'] + p['max']) / 2 for p in parts if p['cls'] == 'rivets']) / 1000.0
    assert len(S) == len(U), f'{len(S)} rivets in the STEP, {len(U)} in the unit CAD'
    best = None
    for R in rotations():
        RS = S @ R.T; t = U.mean(0) - RS.mean(0)
        d = np.linalg.norm((RS + t)[:, None, :] - U[None, :, :], axis=2)
        res = d.min(1).max()
        if best is None or res < best[0]: best = (res, R, t)
    res, R, t = best
    nb0, nb1 = ubox('n51')
    corners = np.array(list(itertools.product(*zip(lo / 1000, hi / 1000))))
    pc = corners @ R.T + t
    checks = dict(method='rivets of the STEP on the 10 blind rivets of the unit CAD HepaFilter (n54..n63)',
                  rivetResidualMm=round(float(res) * 1000, 3),
                  bboxDiffToUnitHepaMm=np.round((np.r_[pc.min(0), pc.max(0)] - np.r_[nb0, nb1]) * 1000, 2).tolist())
elif a.place == 'seat':
    gmin, gmax = ubox('n65')                                       # the unit's Filter Gasket: the HEPA seal on the Filter Base
    seat_y = float(gmin[1]); centre = (gmin + gmax) / 2
    want_ridge = json.load(open(a.ridges_like))['ridgesAlong'] if a.ridges_like else None
    # the 4 rotations that turn the gasket face down (-Y); among them, the one that lays the pleat ridges along the same
    # unit axis as the reference filter's (ties: the one closest to the STEP frame)
    down = -1 if gasket_end == 'min' else 1                        # STEP direction from the centre to the gasket face
    cand = [R for R in rotations() if np.allclose(R[:, depth] * down, [0, -1, 0])]
    lens = {}                                                      # STEP ridge axis: the element triangles' long direction
    for V, F in meshes['element']:
        tri = V[F]; e = np.abs(tri.max(1) - tri.min(1))
        for i in plane: lens[i] = lens.get(i, 0) + float(e[:, i].sum())
    ridge_axis = max(lens, key=lens.get)
    R = max(cand, key=lambda R: ((abs(R[want_ridge, ridge_axis]) if want_ridge is not None else 0), np.trace(R)))
    pts = np.concatenate([V for L in meshes.values() for V, F in L]) / 1000.0
    RP = pts @ R.T
    t = np.array([centre[0] - (RP[:, 0].min() + RP[:, 0].max()) / 2, seat_y - RP[:, 1].min(),
                  centre[2] - (RP[:, 2].min() + RP[:, 2].max()) / 2])
    c0, c1 = ubox('n165')
    top = float(RP[:, 1].max() + t[1])
    checks = dict(method='gasket face on the face the unit CAD Filter Gasket (n65) sits on, centred on n65',
                  gasketEnd=gasket_end, gasketThicknessMm=gasket_mm, seatY=round(seat_y, 6),
                  topY=round(top, 6), unitHepaTopY=round(float(ubox('n51')[1][1]), 6),
                  gapToFilterClampMm=round((float(c0[1]) - top) * 1000, 1),
                  ridgesFollow=a.ridges_like.split('/')[-1] if a.ridges_like else None)
else:
    R = np.eye(3); t = -((lo + hi) / 2) / 1000.0
    checks = dict(method='not placed: mounting position on the Mist-Fit 550 to be confirmed by AEROEX (STEP frame, centred)')

# ---- export -----------------------------------------------------------------------------------------------------------
scene = trimesh.Scene(); out_nodes = []
for k in ['housing', 'rails', 'element', 'gasket', 'rivets']:
    if k not in meshes: continue
    Vs, Fs, off = [], [], 0
    for V, F in meshes[k]:
        Vs.append(V); Fs.append(F + off); off += len(V)
    V = (np.concatenate(Vs) / 1000.0) @ R.T + t; F = np.concatenate(Fs)
    m = trimesh.Trimesh(V, F, process=True)
    m.remove_unreferenced_vertices()
    mat = trimesh.visual.material.PBRMaterial(name=k, baseColorFactor=[*COLOURS[k], 1.0], metallicFactor=0.35 if k != 'element' else 0.0,
                                              roughnessFactor=0.55 if k != 'element' else 0.85, doubleSided=(kind == 'shell'))
    m.visual = trimesh.visual.TextureVisuals(material=mat)
    scene.add_geometry(m, node_name=k, geom_name=k)
    out_nodes.append(dict(name=k, bodies=counts.get(k, 0), triangles=int(len(m.faces)),
                          min=np.round(m.bounds[0], 5).tolist(), max=np.round(m.bounds[1], 5).tolist()))
scene.export(a.out)

b0 = np.min([n['min'] for n in out_nodes], 0); b1 = np.max([n['max'] for n in out_nodes], 0)
ridges = None
if 'element' in meshes:
    lens = {}
    for V, F in meshes['element']:
        tri = (V / 1000.0 @ R.T)[F]; e = np.abs(tri.max(1) - tri.min(1))
        for i in (0, 2): lens[i] = lens.get(i, 0) + float(e[:, i].sum())
    ridges = max(lens, key=lens.get)
info = dict(source=re.sub(r'^[0-9a-f]{8}-', '', a.step.split('/')[-1]),
            stepBodies=kind, sizeInches=np.round(np.sort(ext)[::-1] / 25.4, 2).tolist(), sizeMm=np.round(ext, 1).tolist(),
            frame=dict(units='m', up='Y', front='+X', of='Mist-Fit 550 CAD (MF-550-210-B)') if a.place != 'none' else
                  dict(units='m', of='STEP, centred (not placed)'),
            rotation=R.astype(int).tolist(), translation=np.round(t, 6).tolist(), placement=checks,
            bounds=dict(min=np.round(b0, 5).tolist(), max=np.round(b1, 5).tolist()), ridgesAlong=ridges,
            nodes=out_nodes, colours='unit CAD HepaFilter part colours' + ('; carbon element dark grey (display colour)' if a.media == 'carbon' else ''))
json.dump(info, open(a.manifest, 'w'), indent=1)
print(json.dumps({k: info[k] for k in ('source', 'sizeInches', 'placement', 'bounds', 'ridgesAlong')}, indent=1))
print({n['name']: (n['bodies'], n['triangles']) for n in out_nodes})
