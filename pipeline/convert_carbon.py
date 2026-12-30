#!/usr/bin/env python3
"""Convert the AEROEX carbon filter STEP (M05SAF-0218-XB with Canister-12in, SolidWorks 2022) to a display GLB.

    python3 -I pipeline/convert_carbon.py --step <M05SAF-0218-XB with Canister-12in.STEP> --out <carbon.glb> \
        --manifest data/filters/carbon.json --hepa data/filters/hepa-95.json data/filters/hepa-99.json

Nothing that places the unit is typed in by hand; every number comes from the STEP or the HEPA filter manifests:

* Open CASCADE (OCP) reads the STEP (inch, converted to mm). It is one part with 15 bodies; their names are in the
  STEP's shape representation, in the order OCP explores the solids:
      M05SUF-0218-XB            the 14.5 in square tray the canisters stand on (skirt turned down)
      M05SUF-0219-XA            the plate inside the tray, above the gasket
      099MHM-0001 x 8           small parts in the tray skirt, 2 per side
      HEPA Housing Gasket MF-550  14.25 in square, 3/16 in thick, inside the skirt
      Canister-12in x 4         the carbon canisters (simple 5.78 in square, 11.875 in tall bodies in the STEP)
  The order is checked against the measured sizes (counts, extents) before anything is written.
* Frame: the STEP is Y up like the Mist-Fit 550 CAD; output in metres. Origin = the centre of the gasket's lower face
  (the face that seals on the HEPA housing), so the unit is placed by one translation.
* Placement (agreed, to be confirmed by AEROEX): the gasket is the size of the HEPA filter (14.25 in square), so the
  gasket face goes on the top face of the selected HEPA filter, centred on it. One seat per HEPA filter, from the
  filter's manifest (its bounds in the unit CAD frame), written to the manifest and to the GLB (scene extras).
* Display colours: the STEP carries none. Galvanised sheet for the tray, plate and canisters, rubber for the gasket,
  steel for the small parts (display only; Materials.js classes by node name: the HEPA frame finish for the sheet metal).
"""
import json, argparse, re, struct
import numpy as np
import trimesh
from OCP.STEPControl import STEPControl_Reader
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_SOLID, TopAbs_FACE, TopAbs_REVERSED
from OCP.TopoDS import TopoDS
from OCP.TopLoc import TopLoc_Location
from OCP.BRep import BRep_Tool
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.Bnd import Bnd_Box
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepLib import BRepLib_ToolTriangulatedShape

ap = argparse.ArgumentParser()
ap.add_argument('--step', required=True); ap.add_argument('--out', required=True); ap.add_argument('--manifest', required=True)
ap.add_argument('--hepa', nargs='+', required=True, help='HEPA filter manifests (data/filters/hepa-*.json)')
a = ap.parse_args()

# ---- bodies and their names (STEP shape representation order = OCP solid order) --------------------------------------
text = open(a.step, encoding='latin-1').read()
ents = dict(re.findall(r"#(\d+)\s*=\s*(.*?);\s*\n", text, re.S))
brep = {k: re.search(r"MANIFOLD_SOLID_BREP\s*\(\s*'([^']*)'", v).group(1) for k, v in ents.items() if v.startswith('MANIFOLD_SOLID_BREP')}
rep = [v for v in ents.values() if v.split('(')[0].strip() == 'ADVANCED_BREP_SHAPE_REPRESENTATION']
assert len(rep) == 1, 'one shape representation expected'
names = [brep[i] for i in re.findall(r"#(\d+)", rep[0].split(',', 1)[1]) if i in brep]

r = STEPControl_Reader(); assert r.ReadFile(a.step) == 1, f'cannot read {a.step}'
r.TransferRoots(); shape = r.OneShape()
solids = []; ex = TopExp_Explorer(shape, TopAbs_SOLID)
while ex.More(): solids.append(ex.Current()); ex.Next()
assert len(solids) == len(names) == 15, (len(solids), len(names))


def bbox(s):
    b = Bnd_Box(); BRepBndLib.Add_s(s, b, False); mn, mx = b.CornerMin(), b.CornerMax()
    return np.array([mn.X(), mn.Y(), mn.Z()]), np.array([mx.X(), mx.Y(), mx.Z()])


def part_of(name):
    base = re.sub(r'-\d+-solid\d+$', '', name)
    return {'M05SUF-0218-XB': 'housing', 'M05SUF-0219-XA': 'plenum', '099MHM-0001': 'fasteners',
            'HEPA Housing Gasket MF-550': 'gasket', 'Canister-12in': 'canisters'}[base], base


bodies = []
for s, n in zip(solids, names):
    mn, mx = bbox(s); cls, pn = part_of(n)
    bodies.append(dict(shape=s, name=n, part=pn, cls=cls, min=mn, max=mx, ext=mx - mn))
count = {c: sum(b['cls'] == c for b in bodies) for c in ('housing', 'plenum', 'fasteners', 'gasket', 'canisters')}
assert count == {'housing': 1, 'plenum': 1, 'fasteners': 8, 'gasket': 1, 'canisters': 4}, count
# the names agree with the measured shapes (a renamed or reordered STEP stops the build)
G = [b for b in bodies if b['cls'] == 'gasket'][0]; T = [b for b in bodies if b['cls'] == 'housing'][0]
assert abs(G['ext'][0] - 14.25 * 25.4) < 0.5 and abs(G['ext'][2] - 14.25 * 25.4) < 0.5 and G['ext'][1] < 6, G['ext']
assert abs(T['ext'][0] - 14.5 * 25.4) < 0.5 and T['ext'][1] < 45, T['ext']
for b in bodies:
    if b['cls'] == 'canisters': assert b['ext'][1] > 290 and abs(b['ext'][0] - b['ext'][2]) < 0.1, b['ext']
    if b['cls'] == 'fasteners': assert b['ext'].max() < 10, b['ext']

# ---- origin: centre of the gasket's lower face ------------------------------------------------------------------------
origin = np.array([(G['min'][0] + G['max'][0]) / 2, G['min'][1], (G['min'][2] + G['max'][2]) / 2])


def mesh_of(s, tol=0.15):
    # vertices, triangles and the exact surface normal at each vertex (from the B-rep surface, not averaged triangles:
    # the canister sides are B-spline surfaces whose triangles would shade unevenly)
    BRepMesh_IncrementalMesh(s, tol, False, 0.25, True)
    V, F, N = [], [], []
    fe = TopExp_Explorer(s, TopAbs_FACE)
    while fe.More():
        f = TopoDS.Face_s(fe.Current()) if hasattr(TopoDS, 'Face_s') else TopoDS.Face(fe.Current()); loc = TopLoc_Location()
        tri = BRep_Tool.Triangulation_s(f, loc)
        if tri is not None:
            tr = loc.Transformation(); base = len(V); rev = f.Orientation() == TopAbs_REVERSED
            BRepLib_ToolTriangulatedShape.ComputeNormals_s(f, tri)
            for i in range(1, tri.NbNodes() + 1):
                p = tri.Node(i).Transformed(tr); V.append((p.X(), p.Y(), p.Z()))
                n = tri.Normal(i).Transformed(tr); k = -1.0 if rev else 1.0; N.append((k * n.X(), k * n.Y(), k * n.Z()))
            for i in range(1, tri.NbTriangles() + 1):
                x, y, z = tri.Triangle(i).Get()
                F.append((base + x - 1, base + z - 1, base + y - 1) if rev else (base + x - 1, base + y - 1, base + z - 1))
        fe.Next()
    return np.array(V, float), np.array(F, int), np.array(N, float)


COLOURS = {'housing': [0.402, 0.4452, 0.552], 'plenum': [0.402, 0.4452, 0.552], 'canisters': [0.402, 0.4452, 0.552],
           'gasket': [0.0513] * 3, 'fasteners': [0.5271] * 3}           # display only (the STEP has no colours)
scene = trimesh.Scene(); tri_count = {}
for cls in ('housing', 'plenum', 'gasket', 'fasteners', 'canisters'):
    parts = []
    for b in bodies:
        if b['cls'] != cls: continue
        V, F, N = mesh_of(b['shape'], {'fasteners': 0.25, 'canisters': 0.6}.get(cls, 0.15))   # mm; display tolerance
        parts.append(trimesh.Trimesh((V - origin) / 1000.0, F, vertex_normals=N, process=False))
    m = trimesh.util.concatenate(parts)          # each B-rep face keeps its own vertices: smooth inside a face, sharp edges
    m.visual = trimesh.visual.TextureVisuals(material=trimesh.visual.material.PBRMaterial(
        name=cls, baseColorFactor=[*COLOURS[cls], 1.0], metallicFactor=0.0, roughnessFactor=0.6))
    scene.add_geometry(m, node_name=cls, geom_name=cls); tri_count[cls] = int(len(m.faces))

# ---- seats on the HEPA filters ----------------------------------------------------------------------------------------
seats = {}; hepas = {}
for path in a.hepa:
    h = json.load(open(path)); hid = 'h' + re.search(r'hepa-(\d+)', path).group(1)
    mn, mx = np.array(h['bounds']['min']), np.array(h['bounds']['max'])
    seats[hid] = [round(float((mn[0] + mx[0]) / 2), 6), round(float(mx[1]), 6), round(float((mn[2] + mx[2]) / 2), 6)]
    hepas[hid] = {'source': h['source'], 'top': round(float(mx[1]), 6), 'footprintMm': [round(float(mx[0] - mn[0]) * 1000, 1), round(float(mx[2] - mn[2]) * 1000, 1)]}

glb = scene.export(file_type='glb', include_normals=True)
# scene extras: the seats (three.js GLTFLoader -> the scene's userData)
n = struct.unpack_from('<I', glb, 12)[0]; js = json.loads(glb[20:20 + n]); binc = glb[20 + n:]
js['scenes'][js.get('scene', 0)]['extras'] = {'seats': seats, 'origin': 'centre of the HEPA housing gasket lower face'}
jb = json.dumps(js, separators=(',', ':')).encode(); jb += b' ' * ((4 - len(jb) % 4) % 4)
out = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(jb) + len(binc)) + struct.pack('<I4s', len(jb), b'JSON') + jb + binc
open(a.out, 'wb').write(out)

lo = np.min([b['min'] for b in bodies], 0) - origin; hi = np.max([b['max'] for b in bodies], 0) - origin
manifest = {
    'source': 'M05SAF-0218-XB with Canister-12in.STEP', 'erp': 'M05SAF-0218-XB', 'stepBodies': 'solid',
    'parts': {b['part']: sum(1 for x in bodies if x['part'] == b['part']) for b in bodies},
    'classes': {b['part']: b['cls'] for b in bodies},
    'sizeInches': [round(float(v) / 25.4, 3) for v in (hi - lo)], 'sizeMm': [round(float(v), 1) for v in (hi - lo)],
    'frame': {'units': 'm', 'up': 'Y', 'front': '+X', 'of': 'Mist-Fit 550 CAD (MF-550-210-B), origin at the gasket face'},
    'origin': {'what': 'centre of the HEPA Housing Gasket MF-550 lower face', 'stepMm': [round(float(v), 3) for v in origin]},
    'gasket': {'squareIn': [round(float(G['ext'][0]) / 25.4, 3), round(float(G['ext'][2]) / 25.4, 3)], 'thicknessMm': round(float(G['ext'][1]), 2),
               'aboveSkirtBottomMm': round(float(G['min'][1] - T['min'][1]), 2), 'belowTrayTopMm': round(float(T['max'][1] - G['min'][1]), 2)},
    'placement': {'method': 'gasket face on the top face of the selected HEPA filter, centred on it (agreed; to be confirmed by AEROEX)',
                  'seats': seats, 'hepa': hepas, 'clamp': 'filter clamp, bolts, nuts and knobs not drawn while the carbon unit is shown'},
    'bounds': {'min': [round(float(v) / 1000, 5) for v in lo], 'max': [round(float(v) / 1000, 5) for v in hi]},
    'triangles': tri_count, 'colours': 'display only (no colours in the STEP)',
}
json.dump(manifest, open(a.manifest, 'w'), indent=1)
print(json.dumps({k: manifest[k] for k in ('parts', 'sizeInches', 'gasket', 'triangles')}), seats)
