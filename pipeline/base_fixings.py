#!/usr/bin/env python3
"""Measure the base-to-machine fixing holes of the six base kits, and convert the hex nut model.

    python3 -I pipeline/base_fixings.py <folder with the M05SIK STEP files>

Writes data/hardware/holes.json and assets/models/hardware/hex-nut-1-4-20.glb. Every position is measured from the
AEROEX kit CAD (the same STEP files and the same output frame as pipeline/convert_base.py); nothing is typed in:

* the clearance holes for 1/4 in bolts (cylindrical faces, radius 3.2 to 3.7 mm) of the part that meets the machine
  (or, for the stands, of the Standard tray that meets the stand top);
* for each hole, the bolt line through its centre and the stack of sheets it crosses (ray along the hole axis through
  every part of the kit): the bearing point is the stack face on the bolt-head side, the grip its total thickness;
* the hex nut: part 099MHN-0001 of the Floor Stand kit (1/4-20, measured A/F and thickness), re-framed so its bearing
  face is at z = 0 and it extends to +z (the face opposite the nylon insert dome bears).

The fasteners (hex bolt with sealing washer, hex nut) and which side each goes on come from the AEROEX installation
drawings (M05SIK-0001-XE, M05SIK-0005-XG and M05SIK-0004-XF sheet 2); see data/hardware/<mounting>.json.
"""
import sys, json, os
import numpy as np
import trimesh

SRC = sys.argv[1] if len(sys.argv) > 1 else '.'
HERE = os.path.dirname(os.path.abspath(__file__))
code = open(os.path.join(HERE, 'convert_base.py')).read()
exec(code.split('ap = argparse.ArgumentParser()')[0])                       # imports (OCP, trimesh)
exec('def read_kit' + code.split('def read_kit')[1].split('kit, parts = read_kit(a.kit)')[0])   # read_kit … bolt_square
from OCP.gp import gp_Trsf, gp_Vec
PITCH = 254.0                                            # 10 in square bolt pattern (as convert_base.py)

KITS = {   # mounting: (kit, tray part, holes part, hole axis, bolt-head side, stand top for stands, top kit)
    'standard':        ('M05SIK-0011-XC', 'M05SUB-0041-XC', 'M05SUB-0041-XC', 'y', +1, None, None, 0.0),
    'pedestal':        ('M05SIK-0005-XG', 'M05SUB-0052-XF', 'M05SUB-0058-XB', 'y', +1, None, None, 0.0),
    'offset-pedestal': ('M05SIK-0008-XA', 'M05SUB-0008-XA', 'M10SUB-0058-XA', 'y', +1, None, None, 90.0),
    'side-mount':      ('M05SIK-0004-XF', 'M05SUB-0054-XD', 'M05SUB-0059-XF', 'x', +1, None, None, 0.0),
    'floor-stand':     ('M05SIK-0026-XD', 'M05SUB-0041-XC', 'M05SUB-0041-XC', 'y', +1, 'M05SUP-0006-XD', 'M05SIK-0011-XC', 0.0),
    'machine-stand':   ('M05SIK-0163-XC', 'M05SUB-0041-XC', 'M05SUB-0041-XC', 'y', +1, 'M05SUB-0165-XB', 'M05SIK-0011-XC', 0.0),
}
AX = {'x': 0, 'y': 1, 'z': 2}
# further joints of a mounting to the machine, measured the same way: (key in holes.json, part with the holes (every
# instance, the kit's own parts), hole axis, bolt-head side). Machine Stand: the 6 foot holes of its two brackets,
# bolted to the machine roof (installation drawing "MF-550-201-N with Adjustable Stand": Hex Bolt 1/4"-20 (x6)).
EXTRA = {'machine-stand': [('stand', 'M05SUB-0163-XB', 'y', +1)]}


def kit_parts(m):
    kit, tray_pn, holes_pn, ax, head, stand_top, top_kit, yaw = KITS[m]
    _, parts = read_kit(f'{SRC}/{kit}.STEP')
    if top_kit:                                                # the Standard kit on the stand top (as convert_base.py)
        sp = [p for p in parts if p['pn'] == stand_top][0]
        s_ctr, s_holes, _ = bolt_square(sp['shape'], 3.0, 4.0)
        Vs, Fs = mesh_of(sp['shape'], True); up, _ = horizontal_levels(Vs, Fs, +1)
        big = max(w for _, w in up); s_top = max(y for y, w in up if w > 0.1 * big)
        _, tparts = read_kit(f'{SRC}/{top_kit}.STEP')
        tp = [p for p in tparts if p['pn'] == tray_pn][0]
        t_ctr, _, _ = bolt_square(tp['shape'], 3.0, 4.0)
        Vt, Ft = mesh_of(tp['shape'], True); dn, _ = horizontal_levels(Vt, Ft, -1)
        shift = np.array([s_ctr[0] - t_ctr[0], s_top - dn[0][0], s_ctr[1] - t_ctr[1]])
        tr = gp_Trsf(); tr.SetTranslation(gp_Vec(*shift)); L = TopLoc_Location(tr)
        for p in tparts: p['shape'] = p['shape'].Moved(L); p['top'] = True
        parts = parts + tparts
    return parts


def frame_of(parts, tray_pn, yaw_deg):
    """The output frame of convert_base.py: origin at the tray plate top, centre of the flange-slot pattern; yaw about Y."""
    tray = [p for p in parts if p['pn'] == tray_pn][0]
    Vt, Ft = mesh_of(tray['shape'], True)
    up, _ = horizontal_levels(Vt, Ft, +1); plate_top = up[0][0]
    slots = {}
    for c in cylinders(tray['shape']):
        if abs(c['axis'][1]) < 1e-3 and 3.0 < c['r'] < 4.0:
            axn = 'x' if abs(c['axis'][0]) > 0.999 else 'z'
            key = (axn, round(c['at'][0] if axn == 'z' else c['at'][2], 1), round(c['at'][2] if axn == 'z' else c['at'][0], 1))
            slots.setdefault(key, dict(axis=axn, at=c['at']))
    sl = list(slots.values()); assert len(sl) == 8
    cx = np.mean([s['at'][0] for s in sl if s['axis'] == 'z']); cz = np.mean([s['at'][2] for s in sl if s['axis'] == 'x'])
    origin = np.array([cx, plate_top, cz]); yaw = np.radians(yaw_deg)
    R = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]])
    return (lambda P: ((np.atleast_2d(P) - origin) @ R.T) / 1000.0), R


def holes(m, extra=None, parts=None):
    kit, tray_pn, holes_pn, ax, head, stand_top, top_kit, yaw = KITS[m]
    parts = parts or kit_parts(m)
    to_glb, R = frame_of(parts, tray_pn, yaw)
    if extra:                                                      # a further joint: every instance of its part
        _, holes_pn, ax, head = extra
        hp = [p for p in parts if p['pn'] == holes_pn and not p.get('top')]
        assert hp, f'{m}: {holes_pn} not found'
    else:
        hp = [p for p in parts if p['pn'] == holes_pn and (p.get('top') or not top_kit)]
        assert len(hp) == 1, f'{m}: {holes_pn} x{len(hp)}'
    i = AX[ax]; found = {}
    for part in hp:
      for c in cylinders(part['shape']):
        if abs(abs(c['axis'][i]) - 1) < 1e-3 and 3.2 <= c['r'] <= 3.7:
            q = np.delete(c['at'], i)
            if ax == 'x' and c['at'][0] > -205: continue            # side mount: the wall plate only (not the tray-flange slots)
            found.setdefault(tuple(np.round(q, 1)), (c['at'], c['r']))
    # every part as a mesh (kit mm frame), for the stack along each hole line
    meshes = [trimesh.Trimesh(*mesh_of(p['shape'], True), process=True) for p in parts]
    out = []
    for q, (at, r) in sorted(found.items()):
        d = np.zeros(3); d[i] = -head                               # ray from the head side into the stack
        o = at.copy(); o[i] = at[i] + head * 400.0
        pairs = []                                                   # (enter, exit) of every sheet along the rays
        for mm in meshes:
            # the hole itself is empty: cast on a ring of 4 rays at r + 1.5 mm around the axis
            for k in range(4):
                off = np.zeros(3); e = [j for j in range(3) if j != i]; off[e[k % 2]] = (r + 1.5) * (1 if k < 2 else -1)
                loc, _, _ = mm.ray.intersects_location([o + off], [d], multiple_hits=True)
                h = sorted(float(np.dot(p - o - off, d)) for p in loc)
                pairs += [(h[j], h[j + 1]) for j in range(0, len(h) - 1, 2)]
        plane = float(np.dot(at - o, d))
        stack = [p for p in pairs if p[0] - 0.01 <= plane <= p[1] + 0.01]   # the sheet the hole is in
        while True:                                                  # merge stacked sheets (touching, or within 1 mm: the kit CAD leaves small gaps between stacked tabs)
            lo_, hi_ = min(q[0] for q in stack), max(q[1] for q in stack)
            grown = [p for p in pairs if p not in stack and (abs(p[0] - hi_) < 1.0 or abs(p[1] - lo_) < 1.0 or (p[0] >= lo_ - 0.01 and p[1] <= hi_ + 0.01))]
            if not grown: break
            stack += grown
        nsheets = len(set((round(p[0], 2), round(p[1], 2)) for p in stack))
        top, bot = min(s[0] for s in stack), max(s[1] for s in stack)
        bear = o + d * top; face = o + d * bot
        axis_out = (R @ d)                                           # into the machine (head side -> nut side)
        out.append(dict(bearing=np.round(to_glb(bear)[0], 5).tolist(), contact=np.round(to_glb(face)[0], 5).tolist(),
                        axis=np.round(axis_out, 4).tolist(), gripM=round((bot - top) / 1000, 5), holeDiaMm=round(2 * r, 2),
                        sheets=nsheets))
    return out


def nut_glb(path):
    _, parts = read_kit(f'{SRC}/M05SIK-0026-XD.STEP')
    p = [x for x in parts if x['pn'] == '099MHN-0001'][0]
    V, F = mesh_of(p['shape'], True)
    cyl = [c for c in cylinders(p['shape']) if abs(c['r'] - 3.175) < 0.05]
    axis = cyl[0]['axis']; ctr = cyl[0]['at']
    t = (V - ctr) @ axis; lo, hi = t.min(), t.max()
    radial = np.linalg.norm((V - ctr) - np.outer(t, axis), axis=1)
    r_lo = radial[t < lo + 0.15 * (hi - lo)].max(); r_hi = radial[t > hi - 0.15 * (hi - lo)].max()
    z = axis if r_lo >= r_hi else -axis                            # +z away from the bearing face (the full hex end)
    base = lo if r_lo >= r_hi else hi
    x = np.cross([0, 1, 0] if abs(z[1]) < 0.9 else [1, 0, 0], z); x /= np.linalg.norm(x); y = np.cross(z, x)
    P = (V - (ctr + axis * base)) @ np.array([x, y, z]).T
    P[:, 2] -= P[:, 2].min()
    m = trimesh.Trimesh(P / 1000.0, F, process=True)
    m.visual = trimesh.visual.TextureVisuals(material=trimesh.visual.material.PBRMaterial(name='zinc', baseColorFactor=[0.8, 0.82, 0.85, 1], metallicFactor=0.9, roughnessFactor=0.3))
    sc = trimesh.Scene(); sc.add_geometry(m, node_name='hex-nut', geom_name='hex-nut'); sc.export(path)
    rr = radial.max()
    return dict(part='099MHN-0001', thicknessM=round((hi - lo) / 1000, 5), acrossCornersMm=round(2 * rr, 2),
                threadDiaMm=round(2 * 3.175, 2), triangles=int(len(m.faces)))


if __name__ == '__main__':
    root = os.path.dirname(HERE)
    os.makedirs(f'{root}/assets/models/hardware', exist_ok=True)
    res = {'units': 'm', 'frame': 'base frame of data/bases/<mounting>.json (seat origin, Y up)',
           'axis': 'unit vector from the bolt-head side into the machine', 'mountings': {}}
    for m in KITS:
        parts = kit_parts(m)
        h = holes(m, parts=parts); res['mountings'][m] = dict(kit=KITS[m][0], part=KITS[m][2], holes=h)
        print(m, len(h), 'holes', h[0] if h else None)
        for ex in EXTRA.get(m, []):
            hx = holes(m, ex, parts=parts); res['mountings'][m][ex[0]] = dict(part=ex[1], holes=hx)
            print(m, ex[0], len(hx), 'holes', hx)
    res['nut'] = nut_glb(f'{root}/assets/models/hardware/hex-nut-1-4-20.glb')
    print('nut', res['nut'])
    json.dump(res, open(f'{root}/data/hardware/holes.json', 'w'), indent=1)
