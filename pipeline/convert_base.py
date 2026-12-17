#!/usr/bin/env python3
"""Convert an AEROEX base kit STEP (M05SIK-xxxx, SolidWorks) to a display GLB for the configurator.

    python3 -I pipeline/convert_base.py --kit <kit.step> --tray <part> --out <out.glb> --manifest <out.json> [--yaw DEG]
    python3 -I pipeline/convert_base.py --kit <stand.step> --stand-top <part> --top-kit <kit.step> --tray <part> ...

Every number used to place parts is measured from the CAD; nothing is typed in by hand:

* Open CASCADE (OCP) reads the STEP and converts its inch units to millimetres. SolidWorks files are Y up.
  One glTF node per part instance, named "<part number>#<n>".
* Tray (the unit seat): the top tray is a 15.375 in square pan with 1 in flanges. Its plate top face (largest
  horizontal face) is the seat height; the centre of its flange-slot pattern is the seat centre. The MF-550 body
  stands on the plate inside the flanges and is fixed by 8 screws through the flange slots into its 8 bottom clip
  nuts. The slots are measured (axis, centre, vertical extent) and written to the manifest so the configurator test
  can check that every clip-nut hole falls inside its slot.
* Stand + top kit (Floor Stand, Machine Stand): those kits have no tray. Their top part is drilled with the same
  10 in square bolt pattern as the Standard tray's plate, so the Standard kit is placed with its plate's bolt holes
  on the stand's bolt holes and its plate bottom on the stand's top face (agreed with AEROEX). The residual
  hole-to-hole error is written to the manifest. The 4 bolts for that joint are not in the supplied CAD and are
  not drawn.
* Output frame: metres, Y up, origin at the seat (tray plate top, slot-pattern centre), turned by --yaw about Y so
  that the unit's front is +Z as on aeroex.com.
* --finish r,g,b (linear 0-1) recolours the sheet-metal parts (M05S*/M10S*) to one powder-coat grey (agreed with
  AEROEX: the STEP colours differ between kits); fasteners (099*) keep their STEP colours.
"""
import json, argparse
import numpy as np
import trimesh
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString
from OCP.XCAFDoc import XCAFDoc_DocumentTool, XCAFDoc_ColorType
from OCP.OCP.collections import Sequence_TDF_Label as LabelSeq
from OCP.TDF import TDF_Label
from OCP.TDataStd import TDataStd_Name
from OCP.TopLoc import TopLoc_Location
from OCP.Quantity import Quantity_Color
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED
from OCP.BRep import BRep_Tool
from OCP.TopoDS import TopoDS
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.GeomAbs import GeomAbs_Cylinder
from OCP.BRepGProp import BRepGProp
from OCP.GProp import GProp_GProps

ap = argparse.ArgumentParser()
ap.add_argument('--kit', required=True); ap.add_argument('--out', required=True); ap.add_argument('--manifest', required=True)
ap.add_argument('--tray', required=True, help='part number of the tray (in --kit, or in --top-kit for stands)')
ap.add_argument('--stand-top', help='part number of the stand top carrying the 10 in bolt pattern')
ap.add_argument('--top-kit', help='kit STEP placed on the stand top (the Standard base kit)')
ap.add_argument('--yaw', type=float, default=0.0)
ap.add_argument('--finish', default=None)
a = ap.parse_args()
PITCH = 254.0                                            # 10 in square bolt pattern (measured, see bolt_square)


def read_kit(path):
    doc = TDocStd_Document(TCollection_ExtendedString('doc'))
    r = STEPCAFControl_Reader(); r.SetColorMode(True); r.SetNameMode(True)
    assert r.ReadFile(path) == 1, f'cannot read {path}'
    r.Transfer(doc)
    st = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main()); ct = XCAFDoc_DocumentTool.ColorTool_s(doc.Main())

    def name_of(l):
        n = TDataStd_Name()
        return n.Get().ToExtString() if l.FindAttribute(TDataStd_Name.GetID_s(), n) else 'part'

    def colour_of(shape):
        c = Quantity_Color()
        for t in (XCAFDoc_ColorType.XCAFDoc_ColorSurf, XCAFDoc_ColorType.XCAFDoc_ColorGen):
            if ct.GetColor(shape, t, c): return (c.Red(), c.Green(), c.Blue())
        return None

    parts, counts = [], {}
    def walk(l, loc, inherited=None):
        comps = LabelSeq(); st.GetComponents_s(l, comps)
        if comps.Length():
            for i in range(1, comps.Length() + 1):
                c = comps.Value(i); rl = TDF_Label(); st.GetReferredShape_s(c, rl)
                walk(rl, loc.Multiplied(st.GetLocation_s(c)), colour_of(st.GetShape_s(c)) or inherited)
            return
        pn = name_of(l); counts[pn] = counts.get(pn, 0) + 1
        parts.append(dict(pn=pn, inst=counts[pn], shape=st.GetShape_s(l).Moved(loc),
                          colour=colour_of(st.GetShape_s(l)) or inherited or (0.6, 0.62, 0.66)))
    roots = LabelSeq(); st.GetFreeShapes(roots)
    for i in range(1, roots.Length() + 1): walk(roots.Value(i), TopLoc_Location())
    kit = path.split('/')[-1].rsplit('.', 1)[0]
    for p in parts: p['kit'] = kit
    return kit, parts


def mesh_of(shape, fine):
    BRepMesh_IncrementalMesh(shape, 0.25 if fine else 0.5, False, 0.3 if fine else 0.45, True)
    V, F = [], []
    ex = TopExp_Explorer(shape, TopAbs_FACE)
    while ex.More():
        f = TopoDS.Face(ex.Current()); loc = TopLoc_Location()
        tri = BRep_Tool.Triangulation_s(f, loc)
        if tri is not None:
            tr = loc.Transformation(); base = len(V)
            for i in range(1, tri.NbNodes() + 1):
                p = tri.Node(i).Transformed(tr); V.append((p.X(), p.Y(), p.Z()))
            rev = f.Orientation() == TopAbs_REVERSED
            for i in range(1, tri.NbTriangles() + 1):
                x, y, z = tri.Triangle(i).Get()
                F.append((base + x - 1, base + z - 1, base + y - 1) if rev else (base + x - 1, base + y - 1, base + z - 1))
        ex.Next()
    return np.array(V, float), np.array(F, int)


def cylinders(shape):
    """Cylindrical faces: unit axis (sign-normalised), point on the axis at the face's centre of mass, radius."""
    out = []; ex = TopExp_Explorer(shape, TopAbs_FACE)
    while ex.More():
        f = TopoDS.Face(ex.Current()); ad = BRepAdaptor_Surface(f)
        if ad.GetType() == GeomAbs_Cylinder:
            cy = ad.Cylinder(); ax = cy.Axis(); d = ax.Direction(); p = ax.Location()
            dv = np.array([d.X(), d.Y(), d.Z()]); dv = dv * np.sign(dv[np.argmax(abs(dv))])
            g = GProp_GProps(); BRepGProp.SurfaceProperties_s(f, g); c = g.CentreOfMass()
            P = np.array([c.X(), c.Y(), c.Z()]); P0 = np.array([p.X(), p.Y(), p.Z()])
            out.append(dict(axis=dv, at=P0 + np.dot(P - P0, dv) * dv, r=cy.Radius()))
        ex.Next()
    return out


def horizontal_levels(V, F, sign):
    m = trimesh.Trimesh(V, F, process=True); n = m.face_normals; ar = m.area_faces
    mask = (n[:, 1] * sign) > 0.999; lv = {}
    for yy, ww in zip(np.round(m.triangles_center[mask][:, 1], 2), ar[mask]): lv[yy] = lv.get(yy, 0) + ww
    return sorted(lv.items(), key=lambda kv: -kv[1]), m.bounds


def bolt_square(shape, rmin, rmax):
    """Centre (x, z) of four vertical holes forming a PITCH square, and the four hole centres."""
    holes = {}
    for c in cylinders(shape):
        if abs(c['axis'][1]) > 0.999 and rmin <= c['r'] <= rmax:
            holes[(round(c['at'][0], 1), round(c['at'][2], 1))] = c['r']
    pts = np.array(list(holes.keys()))
    for i in range(len(pts)):
        for j in range(len(pts)):
            d = pts[j] - pts[i]
            if abs(d[0] - PITCH) < 1 and abs(d[1] - PITCH) < 1:          # i = (-,-) corner, j = (+,+) corner
                want = [pts[i], pts[i] + [PITCH, 0], pts[i] + [0, PITCH], pts[j]]
                got = [pts[np.argmin(np.hypot(*(pts - w).T))] for w in want]
                if all(np.hypot(*(g - w)) < 1 for g, w in zip(got, want)):
                    return (pts[i] + pts[j]) / 2, np.array(got), holes[tuple(pts[i])]
    raise SystemExit('no 10 in square bolt pattern found')


kit, parts = read_kit(a.kit)
top_kit = None
if a.top_kit:                                             # ---- stand + Standard kit on its 10 in pattern ----------
    sp = [p for p in parts if p['pn'] == a.stand_top]; assert len(sp) == 1, f'{a.stand_top}: {len(sp)}'
    s_ctr, s_holes, s_r = bolt_square(sp[0]['shape'], 3.0, 4.0)
    Vs, Fs = mesh_of(sp[0]['shape'], True); up, _ = horizontal_levels(Vs, Fs, +1)
    big = max(w for _, w in up); s_top = max(y for y, w in up if w > 0.1 * big)     # highest major upward face
    top_kit, tparts = read_kit(a.top_kit)
    tp = [p for p in tparts if p['pn'] == a.tray]; assert len(tp) == 1
    t_ctr, t_holes, t_r = bolt_square(tp[0]['shape'], 3.0, 4.0)
    Vt, Ft = mesh_of(tp[0]['shape'], True); dn, _ = horizontal_levels(Vt, Ft, -1)
    t_bot = dn[0][0]                                                                 # plate underside
    shift = np.array([s_ctr[0] - t_ctr[0], s_top - t_bot, s_ctr[1] - t_ctr[1]])
    from OCP.gp import gp_Trsf, gp_Vec
    tr = gp_Trsf(); tr.SetTranslation(gp_Vec(*shift)); L = TopLoc_Location(tr)
    for p in tparts: p['shape'] = p['shape'].Moved(L)
    err = float(np.max(np.hypot(*((t_holes + shift[[0, 2]]) - s_holes).T)))
    joint = dict(standTop=a.stand_top, topKit=top_kit, tray=a.tray, standTopFaceMm=round(float(s_top), 3),
                 trayPlateUndersideMm=round(float(t_bot), 3), standHoleRadiusMm=round(s_r, 3), trayHoleRadiusMm=round(t_r, 3),
                 boltPatternMm=PITCH, patternCentreStandMm=np.round(s_ctr, 3).tolist(), maxHoleOffsetMm=round(err, 3),
                 note='4 bolts on the 10 in pattern are not in the supplied CAD and are not drawn')
    assert err < 0.5, f'bolt pattern mismatch {err} mm'
    parts += tparts
else:
    joint = None

# ---- tray analysis: seat height and slot pattern (millimetres, kit frame) ---------------------------------------
tray = [p for p in parts if p['pn'] == a.tray]; assert len(tray) == 1, f'tray {a.tray}: {len(tray)}'
Vt, Ft = mesh_of(tray[0]['shape'], True)
up, (lo, hi) = horizontal_levels(Vt, Ft, +1); dn, _ = horizontal_levels(Vt, Ft, -1)
plate_top, plate_bot = up[0][0], dn[0][0]
assert hi[1] - plate_top > 20, 'tray flanges must rise above the plate'
slots = {}
for c in cylinders(tray[0]['shape']):
    if abs(c['axis'][1]) < 1e-3 and 3.0 < c['r'] < 4.0:                  # horizontal-axis arcs = flange slots
        ax = 'x' if abs(c['axis'][0]) > 0.999 else 'z'
        key = (ax, round(c['at'][0] if ax == 'z' else c['at'][2], 1), round(c['at'][2] if ax == 'z' else c['at'][0], 1))
        s = slots.setdefault(key, dict(axis=ax, ys=[], r=c['r'], at=c['at']))
        s['ys'].append(c['at'][1])
slots = list(slots.values())
assert len(slots) == 8, f'expected 8 flange slots, found {len(slots)}'
cx = np.mean([s['at'][0] for s in slots if s['axis'] == 'z']); cz = np.mean([s['at'][2] for s in slots if s['axis'] == 'x'])
origin = np.array([cx, plate_top, cz])

yaw = np.radians(a.yaw)
R = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]])
to_glb = lambda P: ((np.atleast_2d(P) - origin) @ R.T) / 1000.0

slot_out = []
for s in slots:
    c = to_glb([s['at'][0], (min(s['ys']) + max(s['ys'])) / 2, s['at'][2]])[0]
    ax = (R @ (np.array([1, 0, 0]) if s['axis'] == 'x' else np.array([0, 0, 1])))
    slot_out.append(dict(centre=np.round(c, 5).tolist(), axis=np.round(np.abs(ax), 3).tolist(),
                         yMin=round((min(s['ys']) - s['r'] - plate_top) / 1000, 5), yMax=round((max(s['ys']) + s['r'] - plate_top) / 1000, 5),
                         halfWidth=round(s['r'] / 1000, 5)))

finish = tuple(float(v) for v in a.finish.split(',')) if a.finish else None
scene = trimesh.Scene(); mats = {}; manifest = []
for p in parts:
    fastener = p['pn'].startswith('099') and p['pn'] != '099SUC-0041-XA'
    sheet = p['pn'].startswith(('M05S', 'M10S'))
    col = finish if (finish and sheet) else p['colour']
    key = tuple(round(c, 3) for c in col); metal = p['pn'].startswith('099')
    if (key, metal) not in mats:
        mats[(key, metal)] = trimesh.visual.material.PBRMaterial(
            name=f"m{len(mats)}", baseColorFactor=[*key, 1.0], metallicFactor=0.55 if metal else 0.1,
            roughnessFactor=0.42 if metal else 0.6)
    V, F = mesh_of(p['shape'], not fastener)
    if not len(F): continue
    m = trimesh.Trimesh(to_glb(V), F, process=True)
    m.visual = trimesh.visual.TextureVisuals(material=mats[(key, metal)])
    name = f"{p['pn']}#{p['inst']}" if p['kit'] == kit else f"{p['pn']}#{p['inst']}@{p['kit']}"
    scene.add_geometry(m, node_name=name, geom_name=name)
    manifest.append(dict(name=name, part=p['pn'], kit=p['kit'], colourStep=[round(c, 3) for c in p['colour']],
                         min=[round(v, 4) for v in m.bounds[0]], max=[round(v, 4) for v in m.bounds[1]], triangles=int(len(m.faces))))
scene.export(a.out)
b = np.array([[x['min'] for x in manifest], [x['max'] for x in manifest]])
bom = {}
for x in manifest: bom[(x['kit'], x['part'])] = bom.get((x['kit'], x['part']), 0) + 1
info = dict(kit=kit, topKit=top_kit, source=[a.kit.split('/')[-1]] + ([a.top_kit.split('/')[-1]] if a.top_kit else []),
            units='m', up='Y', origin='seat: tray plate top face, centre of the flange-slot pattern', yawDeg=a.yaw,
            finish=list(finish) if finish else None,
            seat=dict(tray=a.tray, plateTopMm=round(float(plate_top), 3), plateUndersideMm=round(float(plate_bot), 3),
                      flangeTopAbovePlate=round(float(hi[1] - plate_top) / 1000, 5), slots=slot_out,
                      insideHalfWidth=round(float((hi[0] - lo[0]) / 2 - (plate_top - plate_bot)) / 1000, 5)),
            joint=joint,
            bounds=dict(min=b[0].min(0).round(4).tolist(), max=b[1].max(0).round(4).tolist()),
            bom=[dict(kit=k, part=p, qty=q) for (k, p), q in sorted(bom.items())], parts=manifest,
            triangles=int(sum(x['triangles'] for x in manifest)))
json.dump(info, open(a.manifest, 'w'), indent=1)
print(kit, '+' + top_kit if top_kit else '', len(manifest), 'parts', info['triangles'], 'tris; bounds', info['bounds'],
      '; plate top', round(float(plate_top), 2), 'mm; slots', len(slot_out), '; joint err', joint and joint['maxHoleOffsetMm'])
