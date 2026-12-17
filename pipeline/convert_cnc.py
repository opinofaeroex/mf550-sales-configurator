#!/usr/bin/env python3
"""Convert the CNC lathe STEP (CNC_Lathe_TT1800SY_*.step) to a GLB for the installation viewer.

    python3 -I pipeline/convert_cnc.py <in.step> <out.glb> <manifest.json>

* Reads the STEP with Open CASCADE (OCP, as the assembly app's pipeline): one glTF node per named part, its STEP colour as
  a PBR material (dielectric, roughness 0.55; glass parts transparent).
* Frame: the STEP is millimetres, Z up, the front (door, pendant) facing -Y. The GLB is metres, Y up, front facing +Z
  (the configurator's frame): (x, y, z) mm -> (x, z, -y) / 1000. The origin is kept (left rear foot corner).
* Writes a manifest: every part's name, colour and bounding box in the GLB frame, and the overall box.
The output model is NOT committed to the public repository: it goes to the private storage bucket (Phase 4).
"""
import json, sys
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

src, out_glb, out_json = sys.argv[1:4]
doc = TDocStd_Document(TCollection_ExtendedString('doc'))
r = STEPCAFControl_Reader(); r.SetColorMode(True); r.SetNameMode(True)
assert r.ReadFile(src) == 1, 'cannot read STEP'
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

def mesh_of(shape):
    BRepMesh_IncrementalMesh(shape, 0.6, False, 0.35, True)        # 0.6 mm chord, 20 deg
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
                a, b, c = tri.Triangle(i).Get()
                F.append((base + a - 1, base + c - 1, base + b - 1) if rev else (base + a - 1, base + b - 1, base + c - 1))
        ex.Next()
    return np.array(V, float), np.array(F, int)

parts = []
def walk(l, loc, inherited=None):
    comps = LabelSeq(); st.GetComponents_s(l, comps)
    if comps.Length():
        for i in range(1, comps.Length() + 1):
            c = comps.Value(i); rl = TDF_Label(); st.GetReferredShape_s(c, rl)
            walk(rl, loc.Multiplied(st.GetLocation_s(c)), colour_of(st.GetShape_s(c)) or inherited)
        return
    shape = st.GetShape_s(l).Moved(loc)
    V, F = mesh_of(shape)
    if not len(F): return
    col = colour_of(st.GetShape_s(l)) or inherited or (0.6, 0.62, 0.66)
    V = np.column_stack([V[:, 0], V[:, 2], -V[:, 1]]) / 1000.0           # mm Z-up (front -Y) -> m Y-up (front +Z)
    parts.append(dict(name=name_of(l), V=V, F=F, colour=col))

roots = LabelSeq(); st.GetFreeShapes(roots)
for i in range(1, roots.Length() + 1): walk(roots.Value(i), TopLoc_Location())

scene = trimesh.Scene(); mats = {}; manifest = []
for p in parts:
    key = tuple(round(c, 3) for c in p['colour'])
    glass = 'Glass' in p['name']
    if (key, glass) not in mats:
        mats[(key, glass)] = trimesh.visual.material.PBRMaterial(
            name=f"c{len(mats)}", baseColorFactor=[*key, 0.45 if glass else 1.0], metallicFactor=0.0, roughnessFactor=0.15 if glass else 0.55,
            alphaMode='BLEND' if glass else 'OPAQUE', doubleSided=glass)
    m = trimesh.Trimesh(p['V'], p['F'], process=True)
    m.visual = trimesh.visual.TextureVisuals(material=mats[(key, glass)])
    scene.add_geometry(m, node_name=p['name'], geom_name=p['name'])
    manifest.append(dict(name=p['name'], colour=list(key), min=[round(v, 4) for v in m.bounds[0]], max=[round(v, 4) for v in m.bounds[1]], triangles=int(len(m.faces))))
scene.export(out_glb)
b = np.array([[x['min'] for x in manifest], [x['max'] for x in manifest]])
info = dict(source=src.split('/')[-1], units='m', up='Y', front='+Z', origin='left rear foot corner (STEP origin)',
            bounds=dict(min=b[0].min(0).round(4).tolist(), max=b[1].max(0).round(4).tolist()), parts=manifest,
            triangles=int(sum(x['triangles'] for x in manifest)))
json.dump(info, open(out_json, 'w'), indent=1)
print(len(manifest), 'parts', info['triangles'], 'triangles', info['bounds'])
