import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * Fastening animation: one controller for every bolted joint of the installation (base to machine, unit to base),
 * with the supplied tool models of the Mist-Fit 550 assembly app (cordless drill; 3/8 in drive ratchet where the drill
 * does not fit). Every pose is a pure function of the time t, so play, pause, replay, stage selection and the video
 * renderer all show the same motion.
 *
 * For each sequence (the bolts of one joint):
 *   REVEAL  — the hardware appears in rows in front of the joint, named with quantities (tags);
 *   PLACE   — one after another, each bolt (with its sealing washer when it goes under the head) travels to its hole
 *             and is started by hand: the thread is engaged, the head stands off by the run left for the tool;
 *   FASTEN  — the tool comes in along a path clear of the parts, lines up with the bolt axis 40 mm out, engages the
 *             head (or the nut), and holds still while the bolt is driven home (turns = run / thread pitch: 1/4-20 UNC):
 *             a blue turning arrow around the fastener shows the tightening (clockwise seen from the tool side, right-hand
 *             thread) — the tool itself does not spin; the fastener lights up once it is seated; the tool backs off and
 *             travels to the next; nuts and washers on the far side (inside the machine, under a stand top) are held there;
 *   VERIFY  — the tool leaves; every bolt stays seated.
 *
 * Tool choice and orientation are CHECKED, not assumed: the tool is approximated by boxes fitted to its own mesh (one
 * per 16 mm slice along its axis) and every candidate pose — 8 turns of the handle about the bolt axis, engaged and at
 * the start of the drive (and, for the ratchet, at both ends of its stroke) — is tested triangle by triangle against
 * the machine, the base and the unit. The first clear pose of the drill is used; else the ratchet; else the bolt is
 * driven by hand and the joint is reported as "no tool access" (data, panel, tests). Travel paths are checked the same
 * way and lifted further out until clear.
 */
export const FT = Object.freeze({
  reveal: 1.6, place: 0.7, placeGap: 0.2,
  first: 0.9, travel: 0.65, engage: 0.25, drive: 0.85, ratchetDrive: 1.4, handDrive: 1.0, retract: 0.25, leave: 0.6, verify: 1.0,
  runDrill: 0.012,            // thread left for the drill: the bolt is started by hand (about 2 turns)
  runRatchet: 0.002,          // thread left for the ratchet: threaded in by hand first
  approach: 0.04,             // the tool lines up this far out along the axis before it engages
  strokeDeg: 72,              // ratchet: the swing checked for room (±36° about the bolt axis); it is not animated
  arrowR: 0.016,              // turning arrow: radius (clear of the socket), turns per second, fade, seated flash
  arrowTurns: 0.9, arrowFade: 0.15, seated: 0.6,
});
export const ARROW_COLOR = 0x2f8fff;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const smooth = (u) => u * u * (3 - 2 * u);
const Y = new THREE.Vector3(0, 1, 0), Zp = new THREE.Vector3(0, 0, 1);
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

// ---------------------------------------------------------------------------------------------------------------------
// kit: fastener models (from the unit CAD and the kit CAD), tool models (supplied), data
// ---------------------------------------------------------------------------------------------------------------------

export class FastenerKit {
  constructor({ resolveUrl = (p) => p } = {}) { this.resolveUrl = resolveUrl; this.ready = null; }

  /** Load everything once (the unit must be loaded: the bolt and the washer are its CAD parts). */
  load(unit) {
    if (this.ready) return this.ready;
    const json = (p) => fetch(this.resolveUrl(p)).then((r) => { if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); });
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    this.ready = (async () => {
      const [fasteners, tools, holes] = await Promise.all([json('data/hardware/fasteners.json'), json('data/tools.json'), json('data/hardware/holes.json')]);
      this.fasteners = fasteners.items; this.toolInfo = tools.tools; this.holes = holes;
      const F = this.fasteners;
      this.bolt = boltGeometry(unit, F['hex-bolt'].model.unitNode, F['hex-bolt'].underHeadM);
      this.pitch = F['hex-bolt'].pitchM;
      this.washer = washerGeometry(unit, F['sealing-washer'].model.unitNode);
      const nutG = await loader.loadAsync(this.resolveUrl(F['hex-nut'].model.file));
      let nm = null; nutG.scene.traverse((o) => { if (!nm && o.isMesh) nm = o; });
      nm.updateMatrixWorld(true);
      const ng = nm.geometry.clone().applyMatrix4(nm.matrixWorld); ng.computeBoundingBox();
      this.nut = { geometry: ng, material: this.bolt.material, thickness: ng.boundingBox.max.z - ng.boundingBox.min.z, afMm: Math.round(holes.nut.acrossCornersMm * Math.cos(Math.PI / 6) * 100) / 100 };
      this.tools = {};
      await Promise.all(Object.entries(this.toolInfo).map(async ([id, info]) => {
        const g = await loader.loadAsync(this.resolveUrl(info.file));
        const root = g.scene; root.name = `tool:${id}`;
        root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.raycast = () => {}; o.userData.tool = id; } });
        colourFixes(root, info.colourFixes || []);
        const k = this.bolt.afMm / info.socket.acrossFlatsMm;          // socket resized radially to the bolt's hex
        this.tools[id] = { id, info, template: root, socketScale: k, slices: toolSlices(root, info, k), byScale: new Map() };
      }));
      return this;
    })().catch((e) => { this.ready = null; throw e; });
    return this.ready;
  }

  name(id) { return this.fasteners[id].name; }

  /** Tool boxes with the socket resized to a hex across flats (bolt head or nut). */
  slicesFor(id, afMm) {
    const T = this.tools[id], k = afMm / T.info.socket.acrossFlatsMm, key = k.toFixed(4);
    if (!T.byScale.has(key)) T.byScale.set(key, toolSlices(T.template, T.info, k));
    return T.byScale.get(key);
  }
}

/** The CAD bolt as one geometry: flange bearing face at z = 0, tip at z = +underHead; flange thickness and hex measured. */
function boltGeometry(unit, name, underHead) {
  const g = merged(unit, name); if (!g) return null;
  const { P, N, idx, material } = g;
  const pts = []; for (let i = 0; i < P.length; i += 3) pts.push(new THREE.Vector3(P[i], P[i + 1], P[i + 2]));
  const box = new THREE.Box3().setFromPoints(pts), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const ax = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
  const along = (p) => p.getComponent(ax), radial = (p) => { const q = p.clone().sub(c); q.setComponent(ax, 0); return q.length(); };
  const lo = box.min.getComponent(ax), hi = box.max.getComponent(ax), L = hi - lo;
  const rAt = (from, to) => pts.filter((p) => along(p) >= from && along(p) <= to).reduce((r, p) => Math.max(r, radial(p)), 0);
  const headHigh = rAt(hi - 0.2 * L, hi) > rAt(lo, lo + 0.2 * L);
  const tip = headHigh ? lo : hi, dirTip = headHigh ? -1 : 1, bear = tip - dirTip * underHead;
  const e = [0, 1, 2].filter((i) => i !== ax);
  const zv = new THREE.Vector3().setComponent(ax, dirTip), xv = new THREE.Vector3().setComponent(e[0], 1), yv = new THREE.Vector3().crossVectors(zv, xv);
  const R = new THREE.Matrix4().makeBasis(xv, yv, zv).invert(), origin = c.clone().setComponent(ax, bear);
  const geometry = framed(P, N, idx, origin, R);
  // flange thickness: the bolt is wider than 6 mm in radius only on its flange; hex across corners above it
  const pa = geometry.attributes.position; let flangeT = 0, hexR = 0;
  for (let i = 0; i < pa.count; i++) { _v.fromBufferAttribute(pa, i); const r = Math.hypot(_v.x, _v.y); if (_v.z < 0 && r > 0.006) flangeT = Math.max(flangeT, -_v.z); }
  for (let i = 0; i < pa.count; i++) { _v.fromBufferAttribute(pa, i); const r = Math.hypot(_v.x, _v.y); if (_v.z < -flangeT - 0.0005) hexR = Math.max(hexR, r); }
  return { geometry, material, underHead, flangeT, afMm: Math.round(2 * hexR * Math.cos(Math.PI / 6) * 1000 * 100) / 100, headM: -geometry.boundingBox.min.z };
}

/** The CAD washer: axis = its thinnest extent, z from 0 (the face under the bolt head) to +thickness. */
function washerGeometry(unit, name) {
  const g = merged(unit, name); if (!g) return null;
  const { P, N, idx, material } = g;
  const pts = []; for (let i = 0; i < P.length; i += 3) pts.push(new THREE.Vector3(P[i], P[i + 1], P[i + 2]));
  const box = new THREE.Box3().setFromPoints(pts), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const ax = size.x <= size.y && size.x <= size.z ? 0 : size.y <= size.z ? 1 : 2;
  const e = [0, 1, 2].filter((i) => i !== ax);
  const zv = new THREE.Vector3().setComponent(ax, 1), xv = new THREE.Vector3().setComponent(e[0], 1), yv = new THREE.Vector3().crossVectors(zv, xv);
  const R = new THREE.Matrix4().makeBasis(xv, yv, zv).invert(), origin = c.clone().setComponent(ax, box.min.getComponent(ax));
  const geometry = framed(P, N, idx, origin, R);
  return { geometry, material, thickness: size.getComponent(ax) };
}

function merged(unit, name) {
  const node = unit.getObjectByName(name); if (!node) return null;
  unit.updateMatrixWorld(true);
  const toUnit = new THREE.Matrix4().copy(unit.matrixWorld).invert();
  const P = [], N = [], idx = []; let material = null;
  node.traverse((m) => {
    if (!m.isMesh || m.userData.selOverlay) return;
    material = material || m.material;
    const M = new THREE.Matrix4().multiplyMatrices(toUnit, m.matrixWorld), Nm = new THREE.Matrix3().getNormalMatrix(M);
    const g = m.geometry, pa = g.attributes.position, na = g.attributes.normal, base = P.length / 3;
    for (let i = 0; i < pa.count; i++) {
      _v.fromBufferAttribute(pa, i).applyMatrix4(M); P.push(_v.x, _v.y, _v.z);
      if (na) { _v.fromBufferAttribute(na, i).applyMatrix3(Nm).normalize(); N.push(_v.x, _v.y, _v.z); }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
    else for (let i = 0; i < pa.count; i++) idx.push(base + i);
  });
  return P.length ? { P, N, idx, material } : null;
}

function framed(P, N, idx, origin, R) {
  const out = new Float32Array(P.length), nout = new Float32Array(N.length);
  for (let i = 0; i < P.length; i += 3) { _v.set(P[i], P[i + 1], P[i + 2]).sub(origin).applyMatrix4(R); out[i] = _v.x; out[i + 1] = _v.y; out[i + 2] = _v.z; }
  for (let i = 0; i < N.length; i += 3) { _v.set(N[i], N[i + 1], N[i + 2]).applyMatrix4(R).normalize(); nout[i] = _v.x; nout[i + 1] = _v.y; nout[i + 2] = _v.z; }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(out, 3));
  if (N.length) geometry.setAttribute('normal', new THREE.BufferAttribute(nout, 3)); else geometry.computeVertexNormals();
  geometry.setIndex(idx); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

/** Colour fixes of the supplied drill (assembly app v4.4): a coplanar plate takes its twins' colour. */
function colourFixes(root, fixes) {
  const meshOf = (n) => { const o = root.getObjectByName(n); if (!o) return null; if (o.isMesh) return o; let m = null; o.traverse((x) => { if (!m && x.isMesh) m = x; }); return m; };
  for (const f of fixes) {
    const dst = meshOf(f.node), src = meshOf(f.colourOf); if (!dst || !src) continue;
    const cs = src.geometry.attributes.color, cd = dst.geometry.attributes.color;
    if (cs && cd) {
      const a = cd.clone(); for (let i = 0; i < a.count; i++) a.setXYZ(i, cs.getX(0), cs.getY(0), cs.getZ(0));
      dst.geometry = dst.geometry.clone(); dst.geometry.setAttribute('color', a);
    } else if (src.material) dst.material = src.material;
  }
}

/**
 * Boxes fitted to the tool mesh (tool frame, socket resized): one per 16 mm slice along its axis, each refined into
 * 10 mm cells across it (a round socket or ratchet head is not taken for its square box).
 */
function toolSlices(root, info, k) {
  root.updateMatrixWorld(true);
  const sockets = new Set(info.socket.nodes), pts = [];
  root.traverse((m) => {
    if (!m.isMesh) return;
    let inSocket = false; for (let o = m; o; o = o.parent) if (sockets.has(o.name)) inSocket = true;
    const pa = m.geometry.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      _v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld);
      if (inSocket) { _v.x *= k; _v.z *= k; }
      pts.push(_v.x, _v.y, _v.z);
    }
  });
  let ymax = 0; for (let i = 1; i < pts.length; i += 3) ymax = Math.max(ymax, pts[i]);
  const n = Math.max(4, Math.ceil(ymax / 0.016)), boxes = [], C = 0.01;
  for (let s = 0; s < n; s++) {
    const y0 = (s * ymax) / n, y1 = ((s + 1) * ymax) / n, b = new THREE.Box3(), cells = new Map();
    for (let i = 0; i < pts.length; i += 3) {
      if (pts[i + 1] < y0 || pts[i + 1] > y1) continue;
      _v.set(pts[i], pts[i + 1], pts[i + 2]); b.expandByPoint(_v);
      const key = `${Math.floor(pts[i] / C)},${Math.floor(pts[i + 2] / C)}`;
      if (!cells.has(key)) cells.set(key, new THREE.Box3());
      cells.get(key).expandByPoint(_v);
    }
    if (b.isEmpty()) continue;
    // a cell box spans its whole slice height and at least the cell (the mesh is a surface: its inside is solid too)
    const cl = [...cells.entries()].map(([key, cb]) => { const [i, j] = key.split(',').map(Number); return new THREE.Box3(new THREE.Vector3(Math.max(b.min.x, i * C), y0, Math.max(b.min.z, j * C)), new THREE.Vector3(Math.min(b.max.x, (i + 1) * C), y1, Math.min(b.max.z, (j + 1) * C))); });
    // fill the cells between occupied ones on each row and column (closed outlines: the inside is part of the tool)
    const occ = new Set(cells.keys()), I = [...occ].map((q) => q.split(',').map(Number));
    const rows = new Map(); for (const [i, j] of I) { const r = rows.get(j) || [i, i]; rows.set(j, [Math.min(r[0], i), Math.max(r[1], i)]); }
    for (const [j, [i0, i1]] of rows) for (let i = i0 + 1; i < i1; i++) if (!occ.has(`${i},${j}`)) { occ.add(`${i},${j}`); cl.push(new THREE.Box3(new THREE.Vector3(Math.max(b.min.x, i * C), y0, Math.max(b.min.z, j * C)), new THREE.Vector3(Math.min(b.max.x, (i + 1) * C), y1, Math.min(b.max.z, (j + 1) * C)))); }
    b.cells = cl;
    boxes.push(b);
  }
  return boxes;
}

// ---------------------------------------------------------------------------------------------------------------------
// collision: triangles of the scene near a joint against the tool boxes (separating axis test)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * World triangles of `objects` within `radius` of `centre` (visible meshes only; hardware and tools excluded).
 * `front` = { p, n }: keep only triangles reaching in front of the plane through p with normal n (the tool's side of the
 * joint). `cache` (Map, one per build): the world triangles of each mesh, computed once.
 */
export function trianglesNear(objects, centre, radius, { front = null, cache = null } = {}) {
  const tris = [], sph = new THREE.Sphere(centre, radius), r2 = radius * radius;
  const cx = centre.x, cy = centre.y, cz = centre.z;
  const fp = front && front.p, fn = front && front.n;
  for (const root of objects) {
    if (!root) continue;
    for (const { m, mw, ws: ws0 } of (root.frozen ? root.items : freezeObstacles(root).items)) {
      const g = m.geometry;
      const ws = ws0 || g.boundingSphere.clone().applyMatrix4(mw); if (!ws.intersectsSphere(sph)) continue;
      if (fn && ws.center.clone().sub(fp).dot(fn) < -ws.radius) continue;
      let W = cache && cache.get(m);
      if (!W) {
        const pa = g.attributes.position, ix = g.index, n = ix ? ix.count : pa.count, e = mw.elements;
        W = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          _v.fromBufferAttribute(pa, ix ? ix.getX(i) : i);
          const x = _v.x, y = _v.y, z = _v.z;
          W[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; W[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; W[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        }
        if (cache) cache.set(m, W);
      }
      for (let o = 0; o < W.length; o += 9) {
        if (fn) {
          const d0 = (W[o] - fp.x) * fn.x + (W[o + 1] - fp.y) * fn.y + (W[o + 2] - fp.z) * fn.z;
          const d1 = (W[o + 3] - fp.x) * fn.x + (W[o + 4] - fp.y) * fn.y + (W[o + 5] - fp.z) * fn.z;
          const d2 = (W[o + 6] - fp.x) * fn.x + (W[o + 7] - fp.y) * fn.y + (W[o + 8] - fp.z) * fn.z;
          if (Math.max(d0, d1, d2) < -0.002) continue;
        }
        // near the centre: a corner inside the sphere, or (big triangles) the closest point of the triangle
        let near = false;
        for (let k = 0; k < 9 && !near; k += 3) { const dx = W[o + k] - cx, dy = W[o + k + 1] - cy, dz = W[o + k + 2] - cz; near = dx * dx + dy * dy + dz * dz <= r2; }
        if (!near) {
          const mnx = Math.min(W[o], W[o + 3], W[o + 6]), mxx = Math.max(W[o], W[o + 3], W[o + 6]), mny = Math.min(W[o + 1], W[o + 4], W[o + 7]), mxy = Math.max(W[o + 1], W[o + 4], W[o + 7]);
          const mnz = Math.min(W[o + 2], W[o + 5], W[o + 8]), mxz = Math.max(W[o + 2], W[o + 5], W[o + 8]);
          const qx = Math.max(mnx, Math.min(cx, mxx)) - cx, qy = Math.max(mny, Math.min(cy, mxy)) - cy, qz = Math.max(mnz, Math.min(cz, mxz)) - cz;
          if (qx * qx + qy * qy + qz * qz > r2) continue;
          if (!triNearSphere(_ta.set(W[o], W[o + 1], W[o + 2]), _tb.set(W[o + 3], W[o + 4], W[o + 5]), _tc.set(W[o + 6], W[o + 7], W[o + 8]), centre, radius)) continue;
        }
        for (let k = 0; k < 9; k++) tris.push(W[o + k]);
      }
    }
  }
  return new Float32Array(tris);
}

/**
 * The meshes of `root` that can meet a tool, with their world matrices and bounding spheres as they are now (visible
 * meshes only; hardware, tools, selection overlays, fully transparent and enclosed parts left out). A fastening plan
 * is checked against such a snapshot of the installed pose, so the view can show another stage while it is checked.
 */
export function freezeObstacles(root) {
  const items = [];
  const visible = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
  root.updateMatrixWorld(true);
  root.traverse((m) => {
    if (!m.isMesh || m.userData.selOverlay || m.userData.hardware || m.userData.tool || m.userData.enclosed || !visible(m)) return;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    if (mat && mat.transparent && mat.opacity < 0.05) return;
    const g = m.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
    const mw = m.matrixWorld.clone();
    items.push({ m, mw, ws: g.boundingSphere.clone().applyMatrix4(mw) });
  });
  return { frozen: true, root, items };
}
const _ta = new THREE.Vector3(), _tb = new THREE.Vector3(), _tc = new THREE.Vector3(), _tri = new THREE.Triangle(), _cp = new THREE.Vector3();
function triNearSphere(a, b, c, p, r) {   // a big triangle can pass near the centre with all its corners far away
  _tri.set(a, b, c); _tri.closestPointToPoint(p, _cp); return _cp.distanceTo(p) <= r;
}

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Triangle (box frame, box centred at 0 with half sizes h) overlaps the box? (Akenine-Möller.) */
function triBox(h, a, b, c) {
  for (let i = 0; i < 3; i++) { if (Math.min(a[i], b[i], c[i]) > h[i] || Math.max(a[i], b[i], c[i]) < -h[i]) return false; }
  const e = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - b[0], c[1] - b[1], c[2] - b[2]], [a[0] - c[0], a[1] - c[1], a[2] - c[2]]];
  const test = (ax) => {
    const pa = dot3(ax, a), pb = dot3(ax, b), pc = dot3(ax, c), r = h[0] * Math.abs(ax[0]) + h[1] * Math.abs(ax[1]) + h[2] * Math.abs(ax[2]);
    return !(Math.min(pa, pb, pc) > r || Math.max(pa, pb, pc) < -r);
  };
  for (const v of e) { if (!test([0, -v[2], v[1]]) || !test([v[2], 0, -v[0]]) || !test([-v[1], v[0], 0])) return false; }
  const n = [e[0][1] * e[1][2] - e[0][2] * e[1][1], e[0][2] * e[1][0] - e[0][0] * e[1][2], e[0][0] * e[1][1] - e[0][1] * e[1][0]];
  return test(n);
}

/** Does the tool (boxes in tool frame) at world matrix M hit any triangle? Returns the number of hits (0 = clear). */
export function toolHits(slices, M, tris, { shrink = 0.0005, any = false } = {}) {
  if (!tris.length) return 0;
  const inv = new THREE.Matrix4().copy(M).invert(), boxes = [];
  const bx = (b) => { const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()); return { c: [c.x, c.y, c.z], h: [Math.max(0, s.x / 2 - shrink), Math.max(0, s.y / 2 - shrink), Math.max(0, s.z / 2 - shrink)] }; };
  for (const b of slices) boxes.push({ ...bx(b), cells: (b.cells || [b]).map(bx) });
  const all = new THREE.Box3(); for (const b of slices) all.union(b);
  const wb = all.clone().applyMatrix4(M);                          // world box of the tool: rejects most triangles untransformed
  if (!tris.aabb) {                                                // per-triangle world boxes, once per triangle set
    const n = tris.length / 9, A = new Float32Array(n * 6);
    for (let i = 0, o = 0; i < n; i++, o += 9) {
      A[i * 6] = Math.min(tris[o], tris[o + 3], tris[o + 6]); A[i * 6 + 1] = Math.min(tris[o + 1], tris[o + 4], tris[o + 7]); A[i * 6 + 2] = Math.min(tris[o + 2], tris[o + 5], tris[o + 8]);
      A[i * 6 + 3] = Math.max(tris[o], tris[o + 3], tris[o + 6]); A[i * 6 + 4] = Math.max(tris[o + 1], tris[o + 4], tris[o + 7]); A[i * 6 + 5] = Math.max(tris[o + 2], tris[o + 5], tris[o + 8]);
    }
    tris.aabb = A;
  }
  const AB = tris.aabb;
  const e = inv.elements, A = [0, 0, 0], B = [0, 0, 0], C = [0, 0, 0];
  const tx = (o, out) => { const x = tris[o], y = tris[o + 1], z = tris[o + 2]; out[0] = e[0] * x + e[4] * y + e[8] * z + e[12]; out[1] = e[1] * x + e[5] * y + e[9] * z + e[13]; out[2] = e[2] * x + e[6] * y + e[10] * z + e[14]; };
  let hits = 0;
  for (let i = 0, o = 0; o < tris.length; i++, o += 9) {
    const k = i * 6;
    if (AB[k] > wb.max.x || AB[k + 3] < wb.min.x || AB[k + 1] > wb.max.y || AB[k + 4] < wb.min.y || AB[k + 2] > wb.max.z || AB[k + 5] < wb.min.z) continue;
    tx(o, A); tx(o + 3, B); tx(o + 6, C);
    if (Math.min(A[0], B[0], C[0]) > all.max.x || Math.max(A[0], B[0], C[0]) < all.min.x || Math.min(A[1], B[1], C[1]) > all.max.y || Math.max(A[1], B[1], C[1]) < all.min.y
      || Math.min(A[2], B[2], C[2]) > all.max.z || Math.max(A[2], B[2], C[2]) < all.min.z) continue;
    let hit = false;
    for (const sl of boxes) {
      const a = [A[0] - sl.c[0], A[1] - sl.c[1], A[2] - sl.c[2]], b = [B[0] - sl.c[0], B[1] - sl.c[1], B[2] - sl.c[2]], c = [C[0] - sl.c[0], C[1] - sl.c[1], C[2] - sl.c[2]];
      if (!triBox(sl.h, a, b, c)) continue;
      for (const ce of sl.cells) {                                   // the slice box is touched: test its cells
        const a2 = [A[0] - ce.c[0], A[1] - ce.c[1], A[2] - ce.c[2]], b2 = [B[0] - ce.c[0], B[1] - ce.c[1], B[2] - ce.c[2]], c2 = [C[0] - ce.c[0], C[1] - ce.c[1], C[2] - ce.c[2]];
        if (triBox(ce.h, a2, b2, c2)) { hit = true; break; }
      }
      if (hit) break;
    }
    if (hit) { hits++; if (any) return hits; }
  }
  return hits;
}

// ---------------------------------------------------------------------------------------------------------------------
// one joint: its bolts, washers, nuts, tool, time line
// ---------------------------------------------------------------------------------------------------------------------

/**
 * spec: { id, title, ops: [{ seat, axis, washer: 'head' | 'nut' | null, nut: 'machine' | 'below' | 'clip', grip, contact }],
 *         parent (Object3D, the base), obstacles: [Object3D], grid: { centre, along, up } (where the rows appear, parent frame),
 *         centre (parent frame: the middle of the joint, for paths around it) }
 * All positions in the parent's frame (the base frame; the base is only translated in the scene).
 */
export class FastenSequence {
  constructor(kit, spec) {
    this.kit = kit; this.spec = spec; this.id = spec.id; this.parent = spec.parent;
    this.items = []; this.flags = []; this.tools = {}; this.ops = [];
    if (!spec.deferred) this.build();
  }

  /**
   * Build and check the sequence in slices of `budget` ms, so the page stays responsive while the tool poses and paths
   * are checked (about 1–4 s on a laptop for a base). `signal.aborted` stops it (another mounting was chosen).
   * Resolves to the sequence, or null when aborted.
   */
  static async create(kit, spec, { budget = 12, signal = null, onProgress = null } = {}) {
    const s = new FastenSequence(kit, { ...spec, deferred: true });
    const it = s.steps(); let t0 = performance.now();
    for (;;) {
      const r = it.next(); if (r.done) break;
      if (onProgress) onProgress(r.value);
      if (performance.now() - t0 > budget) {
        await new Promise((res) => setTimeout(res, 0));
        if (signal && signal.aborted) { s.dispose(); return null; }
        t0 = performance.now();
      }
    }
    return s;
  }

  /** The whole build at once (no slices). */
  build() { const it = this.steps(); while (!it.next().done) { /* next slice */ } }

  /** Obstacles as checked: the snapshot of the installed pose when there is one (spec.frozen: root -> snapshot). */
  obs(roots) { const F = this.spec.frozen; return F ? roots.map((r) => (r && F.get(r)) || r) : roots; }

  *steps() {
    const K = this.kit, S = this.spec, P = this.parent;
    const tw = K.washer.thickness, uh = K.bolt.underHead, nt = K.nut.thickness;
    P.updateMatrixWorld(true);
    // the parent's place in the snapshot the checks run against (spec.toWorld), else where it is now
    const toWorld = this.toWorld = S.toWorld ? S.toWorld.clone() : P.matrixWorld.clone();
    this.ops = S.ops.map((o, i) => {
      const seat = new THREE.Vector3(...o.seat), axis = new THREE.Vector3(...o.axis).normalize(), out = axis.clone().negate();
      const bear = seat.clone().addScaledVector(axis, o.washer === 'head' ? -tw : 0);     // bolt flange bearing face
      const tip = bear.clone().addScaledVector(axis, uh);
      const q = new THREE.Quaternion().setFromUnitVectors(Zp, axis);                     // bolt +z = into the material
      const x = { i, seat, axis, out, bear, tip, q, washer: o.washer, nutKind: o.nut };
      // far side: the nut on the bolt end (1.5 mm of thread showing), its washer against it on the panel side
      if (o.nut === 'machine') x.nutAt = tip.clone().addScaledVector(axis, -0.0015 - nt);
      else if (o.nut === 'below') x.nutAt = new THREE.Vector3(...o.contact);
      if (x.nutAt && o.washer === 'nut') x.farWasherAt = x.nutAt.clone().addScaledVector(axis, -tw);   // washer under the nut
      x.work = bear.clone().addScaledVector(out, K.bolt.flangeT);                         // socket mouth on the hex
      return x;
    });
    // tool and pose for every bolt (checked against the scene); a plan checked before for the same mounting is reused
    // only if it was made for the same bolts (positions and axes to 0.1 mm), else it is checked again
    const sig = this.ops.map((x) => [...x.seat.toArray(), ...x.axis.toArray(), x.nutAt ? 1 : 0].map((v) => Math.round(v * 1e4)).join(',')).join(';');
    let plan = S.plans && S.plans.get(S.planKey);
    if (plan && plan.sig !== sig) { console.info('[hardware] checked plan out of date, checking again:', S.planKey); plan = null; }
    for (const x of this.ops) {
      if (plan) Object.assign(x, plan.ops[x.i]); else { yield* this.chooseToolSteps(x, toWorld); yield { id: this.id, phase: 'tool', i: x.i, n: this.ops.length }; }
      x.handTurns = x.tool === 'ratchet' ? 6 : 2;
    }
    if (plan) this.flags = plan.flags.slice();
    // meshes (children of the parent; never picked as scene parts, named for the panel)
    const mat = (m) => { const c = m.clone(); c.emissive = new THREE.Color(0, 0, 0); return c; };
    for (const x of this.ops) {
      x.bolt = new THREE.Mesh(K.bolt.geometry, mat(K.bolt.material)); x.bolt.userData.hardware = 'bolt'; x.bolt.userData.seq = this.id;
      x.boltG = new THREE.Group(); x.boltG.add(x.bolt); x.boltG.name = `hardware:${this.id}:bolt:${x.i}`; x.boltG.visible = false; P.add(x.boltG);
      if (x.washer) {
        x.wm = new THREE.Mesh(K.washer.geometry, mat(K.washer.material)); x.wm.userData.hardware = 'washer'; x.wm.userData.seq = this.id;
        x.washerG = new THREE.Group(); x.washerG.add(x.wm); x.washerG.name = `hardware:${this.id}:washer:${x.i}`; x.washerG.visible = false; P.add(x.washerG);
      }
      if (x.nutAt) {
        x.nm = new THREE.Mesh(K.nut.geometry, mat(K.nut.material)); x.nm.userData.hardware = 'nut'; x.nm.userData.seq = this.id;
        x.nutG = new THREE.Group(); x.nutG.add(x.nm); x.nutG.name = `hardware:${this.id}:nut:${x.i}`; x.nutG.visible = false; P.add(x.nutG);
      }
      for (const m of [x.bolt, x.wm, x.nm]) if (m) { m.castShadow = true; m.receiveShadow = true; }
    }
    // the rows where the hardware is shown first: bolts (with head washers), then nuts and far washers
    const G = S.grid, n = this.ops.length;
    this.ops.forEach((x, k) => {
      const off = (k - (n - 1) / 2) * 0.026;
      x.gridBolt = G.centre.clone().addScaledVector(G.along, off);
      x.gridNut = G.centre.clone().addScaledVector(G.along, off).addScaledVector(G.toward, -0.05);
      x.gridQ = new THREE.Quaternion().setFromUnitVectors(Zp, new THREE.Vector3(0, -1, 0));
    });
    // the blue turning arrow: shown around the fastener being tightened (every bolt, whichever tool or by hand)
    this.arrow = turnArrow(FT.arrowR); this.arrow.name = `hardware:${this.id}:turn-arrow`; P.add(this.arrow);
    // tools: one instance per tool used in this sequence
    this.tools = {};
    for (const id of new Set(this.ops.map((x) => x.tool).filter((t) => t && t !== 'hand'))) this.tools[id] = this.makeTool(id);
    // time line
    let t = FT.reveal + (n - 1) * FT.placeGap + FT.place;
    this.tFasten = t;
    let prev = null;
    for (const x of this.ops) {
      x.tTravel = t; x.travelDur = prev && prev.tool === x.tool && prev.side === x.side ? FT.travel : FT.first;
      x.tEngage = t + x.travelDur; x.tDrive = x.tEngage + FT.engage;
      x.driveDur = x.tool === 'ratchet' ? FT.ratchetDrive : x.tool === 'hand' ? FT.handDrive : FT.drive;
      x.tRetract = x.tDrive + x.driveDur; x.tDone = x.tRetract + FT.retract;
      t = x.tDone; prev = x;
    }
    this.tEnd = t + FT.leave; this.duration = this.tEnd + FT.verify;
    if (plan) for (const x of this.ops) Object.assign(x, plan.paths[x.i]);
    else {
      yield* this.pathSteps();
      if (S.plans) S.plans.set(S.planKey, {
        sig, ops: this.ops.map((x) => ({ tool: x.tool, roll: x.roll, run: x.run, side: x.side, drive: x.drive, checks: x.checks, trisN: x.trisN })),
        paths: this.ops.map((x) => ({ path: x.path, A: x.A, qTool: x.qTool, leave: x.leave })), flags: this.flags.slice(),
      });
    }
  }

  /** The pose of the tool engaged on bolt x for a handle turn `roll` about the axis (parent frame). */
  toolQuat(id, x, roll, d = x.drive) {
    const h = this.handleDir(x, d).applyAxisAngle(d.out, roll);
    const yv = d.out.clone();                                        // tool +Y: from the working point into the tool
    if (id === 'ratchet') { const xv = h, zv = new THREE.Vector3().crossVectors(xv, yv).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xv, yv, zv)); }
    const zv = h.clone().negate(), xv = new THREE.Vector3().crossVectors(yv, zv).normalize();   // drill: handle along tool -Z
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xv, yv, zv.crossVectors(xv, yv)));
  }

  /** Default handle direction: up for a horizontal bolt; away from the middle of the joint for a vertical one. */
  handleDir(x, d = x.drive) {
    if (Math.abs(d.out.y) < 0.7) return Y.clone().addScaledVector(d.out, -d.out.y).normalize();
    const r = x.seat.clone().sub(this.spec.centre); r.y = 0;
    if (r.lengthSq() < 1e-6) r.set(0, 0, 1);
    return r.normalize();
  }

  /**
   * Tool for bolt x: on the bolt head (drill, else ratchet), else — where there is a nut on the far side — on the nut
   * while the head is held (drill, else ratchet), else by hand (flagged). Every candidate pose is checked.
   * Inside the demonstration machine nothing is modelled (its panels are solid blocks): on that side only the base is
   * an obstacle, and the panel is shown transparent while the tool works there.
   */
  chooseTool(x, toWorld) { const it = this.chooseToolSteps(x, toWorld); while (!it.next().done) { /* next */ } }

  *chooseToolSteps(x, toWorld) {
    const K = this.kit, sides = [{ side: 'head', work: x.work, out: x.out, af: K.bolt.afMm, obstacles: this.obs(this.spec.obstacles) }];
    if (x.nutAt && (x.nutKind === 'machine' || x.nutKind === 'below')) {
      sides.push({ side: 'nut', work: x.nutAt.clone(), out: x.axis.clone(), af: K.nut.afMm, obstacles: this.obs(x.nutKind === 'machine' ? [this.parent] : this.spec.obstacles) });
    }
    const rolls = [0, 45, -45, 90, -90, 135, -135, 180].map((d) => THREE.MathUtils.degToRad(d));
    const tries = [];
    for (const d of sides) {
      const w = d.work.clone().applyMatrix4(toWorld), n = d.out.clone().transformDirection(toWorld);
      const tris = trianglesNear(d.obstacles, w.clone().addScaledVector(n, 0.14), 0.36, { front: { p: w.clone().addScaledVector(n, -0.004), n }, cache: this.spec.cache });
      x.trisN = (x.trisN || 0) + tris.length / 9;
      yield { id: this.id, phase: 'scene', i: x.i, n: this.ops.length };
      for (const id of ['drill', 'ratchet']) {
        const sl = K.slicesFor(id, d.af), run = id === 'drill' ? FT.runDrill : FT.runRatchet, sw = id === 'ratchet' ? THREE.MathUtils.degToRad(FT.strokeDeg / 2) : 0;
        const M = (roll, extra = 0, strokeRad = 0) => new THREE.Matrix4().multiplyMatrices(toWorld, new THREE.Matrix4().compose(d.work.clone().addScaledVector(d.out, extra), this.toolQuat(id, x, roll + strokeRad, d), new THREE.Vector3(1, 1, 1)));
        for (const roll of rolls) {
          const poses = [M(roll, 0), M(roll, run), M(roll, run + FT.approach)];
          if (sw) poses.push(M(roll, 0, sw), M(roll, 0, -sw));
          let hits = 0; for (const m of poses) { hits += toolHits(sl, m, tris, { any: true }); if (hits) break; }
          tries.push({ side: d.side, id, roll, hits });
          if (!hits) { x.tool = id; x.roll = roll; x.run = run; x.side = d.side; x.drive = { work: d.work, out: d.out, af: d.af, obstacles: d.obstacles }; x.checks = tries; return; }
        }
        yield { id: this.id, phase: 'pose', i: x.i, n: this.ops.length };
      }
    }
    x.tool = 'hand'; x.roll = 0; x.run = FT.runDrill; x.side = 'head'; x.drive = { work: x.work, out: x.out, af: K.bolt.afMm, obstacles: this.obs(this.spec.obstacles) }; x.checks = tries;
    this.flags.push({ op: x.i, text: 'no tool access with the supplied drill or ratchet (checked in the CAD)' });
  }

  makeTool(id) {
    const T = this.kit.tools[id], root = T.template.clone(true), g = new THREE.Group();
    g.name = `tool:${this.id}:${id}`; g.add(root); g.visible = false; this.parent.add(g);
    const nodes = {}; root.traverse((o) => { if (o.name) nodes[o.name] = o; });
    // own materials (fade in / out)
    root.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.raycast = () => {}; o.userData.tool = id; } });
    const movers = [];
    const add = (names, pivot, scale) => {
      for (const n of names) {
        const o = nodes[n]; if (!o) continue;
        o.updateMatrix(); const base = o.matrix.clone();
        root.updateMatrixWorld(true);
        const Pm = new THREE.Matrix4().copy(o.parent.matrixWorld).premultiply(new THREE.Matrix4().copy(root.matrixWorld).invert());
        movers.push({ o, base, P: Pm, Pi: Pm.clone().invert(), pivot: new THREE.Vector3(...pivot), scale });
        o.matrixAutoUpdate = false;
      }
    };
    const sock = new Set(T.info.socket.nodes);
    if (T.info.spin) for (const s of T.info.spin) add(s.nodes, s.pivot, 1);
    else add(T.info.socket.nodes, [0, 0, 0], 1);
    for (const m of movers) m.socket = sock.has(m.o.name);
    const tool = { id, g, root, movers, mats: [], opacity: -1, info: T.info };
    root.traverse((o) => { if (o.isMesh) tool.mats.push(o.material); });
    this.spinTool(tool, 0, this.kit.bolt.afMm);
    return tool;
  }

  /** Turn the tool's spinning parts by angle a (socket radially resized), about their own pivots on the tool axis. */
  spinTool(tool, a, afMm) {
    const k = afMm / tool.info.socket.acrossFlatsMm;
    for (const m of tool.movers) {
      const sc = m.socket ? k : 1;
      const X = new THREE.Matrix4().makeTranslation(m.pivot.x, m.pivot.y, m.pivot.z)
        .multiply(new THREE.Matrix4().makeRotationY(a)).multiply(new THREE.Matrix4().makeScale(sc, 1, sc))
        .multiply(new THREE.Matrix4().makeTranslation(-m.pivot.x, -m.pivot.y, -m.pivot.z));
      m.o.matrix.copy(m.Pi).multiply(X).multiply(m.P).multiply(m.base);
      m.o.matrixWorldNeedsUpdate = true;
    }
  }

  setOpacity(tool, k) {
    if (Math.abs(tool.opacity - k) < 1e-3) return;
    tool.opacity = k;
    for (const m of tool.mats) { const tr = k < 0.999; if (m.transparent !== tr) { m.transparent = tr; m.depthWrite = !tr; m.needsUpdate = true; } m.opacity = k; }
  }

  /** Travel paths between bolts (parent frame), lifted out until the tool clears the scene. */
  *pathSteps() {
    const toWorld = this.toWorld || this.parent.matrixWorld;
    const engagedQ = (x) => this.toolQuat(x.tool === 'ratchet' ? 'ratchet' : 'drill', x, x.roll);
    const D = (x) => x.drive;
    let prev = null;
    for (const x of this.ops) {
      if (x.tool === 'hand') { x.path = null; prev = null; continue; }
      const A = D(x).work.clone().addScaledVector(D(x).out, x.run + FT.approach);         // lined up, before engaging
      x.qTool = engagedQ(x); x.A = A;
      const sl = this.kit.slicesFor(x.tool, D(x).af);
      let best = null, tris = null;
      const from = prev && prev.tool === x.tool && prev.side === x.side ? prev.A : null;
      const q0 = from ? prev.qTool : x.qTool;
      const cands = [];
      if (!from) for (const C of [0.06, 0.14, 0.26]) cands.push(lineRoute([A.clone().addScaledVector(D(x).out, 0.35 + C), A.clone().addScaledVector(D(x).out, C), A], q0, x.qTool, 0));
      else {
        if (D(prev).out.dot(D(x).out) > 0.95) cands.push(lineRoute([from, A], q0, x.qTool, 0));   // same face: straight across
        for (const [C, up] of [[0.06, 0.08], [0.14, 0.12], [0.14, 0.3], [0.26, 0.2]]) cands.push(splineRoute(this.route(from, D(prev).out, A, D(x).out, C, up), q0, x.qTool, C));
        // another face with little room in front of it: turn in the open space in front of the first face, then slide in
        // parallel to the second face, already lined up
        if (D(prev).out.dot(D(x).out) < 0.95) {
          for (const [C, S] of [[0.06, 0.12], [0.06, 0.3], [0.14, 0.45]]) cands.push(this.slideRoute(from, D(prev).out, A, D(x).out, C, S, q0, x.qTool));
          // leaving a face with little room in front of it: slide along it past the next face, turn there, then in
          for (const S of [0.12, 0.3]) {
            const p1 = from.clone().addScaledVector(D(x).out, A.clone().sub(from).dot(D(x).out) + S), p2 = A.clone().addScaledVector(D(x).out, S);
            const r = lineRoute([from, p1, p2, A], q0, x.qTool, 0, [1, 2]); r.S = S; cands.push(r);
          }
        }
      }
      // the scene's triangles around all candidate routes (the tool reaches 0.3 m from its working point)
      let reach = 0; for (const r of cands) for (let k = 0; k <= 16; k++) reach = Math.max(reach, r.curve.getPointAt(k / 16).distanceTo(A));
      tris = trianglesNear(D(x).obstacles, A.clone().applyMatrix4(toWorld), Math.min(0.9, reach + 0.3), { cache: this.spec.cache });
      for (const r of cands) {
        let hits = 0;
        for (let k = 1; k < 16 && !hits; k++) {
          const u = k / 16, p = r.curve.getPointAt(u), q = r.qAt(u);
          hits += toolHits(sl, new THREE.Matrix4().multiplyMatrices(toWorld, new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1))), tris, { any: true });
        }
        r.hits = hits; r.from = !!from;
        if (!best || hits < best.hits) best = r;
        if (!hits) break;
        yield { id: this.id, phase: 'route', i: x.i, n: this.ops.length };
      }
      x.path = best; if (best.hits) this.flags.push({ op: x.i, text: 'travel path touches the scene' });
      prev = x;
      yield { id: this.id, phase: 'path', i: x.i, n: this.ops.length };
    }
    // a tool leaves after its last bolt before another tool (or none) takes over: out along the axis, fading
    this.ops.forEach((x, k) => {
      const nx = this.ops[k + 1];
      if (x.path && (!nx || nx.tool !== x.tool || nx.side !== x.side)) x.leave = new THREE.CatmullRomCurve3([x.A, x.A.clone().addScaledVector(D(x).out, 0.2), x.A.clone().addScaledVector(D(x).out, 0.45)]);
    });
  }

  /** Waypoints from one lined-up point to the next: out, across (around the joint when the faces differ), in. */
  route(a, outA, b, outB, C, lift = 0.08) {
    const rise = (o) => (Math.abs(o.y) < 0.7 ? 0.02 : 0);           // horizontal bolts: rise as the tool backs out (no dip)
    const a1 = a.clone().addScaledVector(outA, C).add(new THREE.Vector3(0, rise(outA), 0)), b1 = b.clone().addScaledVector(outB, C).add(new THREE.Vector3(0, rise(outB), 0));
    if (outA.dot(outB) > 0.95) return [a, a1, b1, b];
    const c = this.spec.centre, up = Math.max(a1.y, b1.y) + lift;
    const ra = Math.hypot(a1.x - c.x, a1.z - c.z), rb = Math.hypot(b1.x - c.x, b1.z - c.z), R = Math.max(ra, rb) + 0.04;
    const a0 = Math.atan2(a1.x - c.x, a1.z - c.z), b0 = Math.atan2(b1.x - c.x, b1.z - c.z);
    let d = b0 - a0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    const pts = [a, a1, a1.clone().setY(up)];
    const k = Math.max(2, Math.ceil(Math.abs(d) / 0.5));
    for (let s = 1; s < k; s++) { const ang = a0 + (d * s) / k; pts.push(new THREE.Vector3(c.x + Math.sin(ang) * R, up, c.z + Math.cos(ang) * R)); }
    pts.push(b1.clone().setY(up), b1, b);
    return pts;
  }

  /** Out of bolt a, further out by S into open space, across to in front of bolt b (turning), then in along b's face. */
  slideRoute(a, outA, b, outB, C, S, q0, q1) {
    const a1 = a.clone().addScaledVector(outA, C), a2 = a1.clone().addScaledVector(outA, S);
    const p2 = b.clone().addScaledVector(outA, a2.clone().sub(b).dot(outA));                   // in front of b, as far out as a2
    const r = lineRoute([a, a1, a2, p2, b], q0, q1, 0, [2, 3]);
    r.C = C; r.S = S; return r;
  }

  // -------------------------------------------------------------------------------------------------------------------
  // the scene at time t (seconds from the start of this sequence)
  // -------------------------------------------------------------------------------------------------------------------

  poseAt(t, { visible = true } = {}) {
    const n = this.ops.length, pulse = 0.5 + 0.5 * Math.sin(t * 6), pitch = this.kit.pitch;
    let installed = 0, active = -1, placing = -1, phase = t < 0 ? 'before' : t < FT.reveal ? 'reveal' : t < this.tFasten ? 'place' : t < this.tEnd ? 'fasten' : 'done';
    for (const x of this.ops) {
      const appear = 0.1 * x.i, tPlace = FT.reveal + x.i * FT.placeGap, nutSide = x.side === 'nut';
      const shown = visible && t >= appear;
      x.boltG.visible = shown; if (x.washerG) x.washerG.visible = shown;
      if (x.nutG) x.nutG.visible = shown && (t < tPlace + 0.3 || t >= x.tTravel);
      if (!shown) { x.state = 'hidden'; continue; }
      // drive progress (0 before, 1 after) and the turns already made by hand
      const k = t < x.tDrive ? 0 : ease(clamp01((t - x.tDrive) / x.driveDur));
      const turns = k * (x.run / pitch) * 2 * Math.PI, hand = x.handTurns * 2 * Math.PI;
      let pos, q = new THREE.Quaternion(), spin = 0, sc = 1;
      const seatedBolt = nutSide ? x.bear : x.bear.clone().addScaledVector(x.out, x.run);    // where the bolt waits for the tool
      if (t < tPlace) {                                                     // in the row
        const a = smooth(clamp01((t - appear) / 0.4)); sc = 0.6 + 0.4 * a;
        pos = x.gridBolt.clone().add(new THREE.Vector3(0, 0.04 * (1 - a), 0)); q.copy(x.gridQ); x.state = 'ready';
      } else if (t < tPlace + FT.place) {                                     // to the hole: up, across, in along the axis
        const u = ease(clamp01((t - tPlace) / FT.place)), pre = seatedBolt.clone().addScaledVector(x.out, 0.05);
        const mid = x.gridBolt.clone().lerp(pre, 0.5).add(new THREE.Vector3(0, 0.08, 0));
        pos = u < 0.8 ? quad(x.gridBolt, mid, pre, u / 0.8) : pre.clone().lerp(seatedBolt, (u - 0.8) / 0.2);
        q.copy(x.gridQ).slerp(x.q, smooth(clamp01(u / 0.7)));
        if (!nutSide && u > 0.8) spin = ((u - 0.8) / 0.2) * hand;              // threaded in by hand (clockwise)
        placing = x.i; x.state = 'placing';
      } else if (nutSide) {                                                  // the head is held; the nut is driven
        pos = x.bear.clone(); q.copy(x.q); x.state = t < x.tDrive ? 'started' : t < x.tRetract ? 'fastening' : 'installed';
      } else {                                                              // started by hand, then driven home
        pos = x.bear.clone().addScaledVector(x.out, x.run * (1 - k)); q.copy(x.q); spin = hand + turns;
        x.state = t < x.tDrive ? 'started' : t < x.tRetract ? 'fastening' : 'installed';
      }
      if (t >= x.tDrive && k >= 1) installed++;
      x.boltG.position.copy(pos); x.boltG.quaternion.copy(q).multiply(_q.setFromAxisAngle(Zp, spin)); x.boltG.scale.setScalar(sc);
      if (x.washerG) {
        if (x.washer === 'head') { x.washerG.position.copy(pos); x.washerG.quaternion.copy(q); x.washerG.scale.setScalar(sc); }
        else this.farPose(x.washerG, x, x.farWasherAt, t, { washer: true });
      }
      if (x.nutG) this.farPose(x.nutG, x, x.nutAt, t, { driven: nutSide, k, turns, hand });
      if (x.state === 'fastening' || (t >= x.tTravel && t < x.tDrive)) active = x.i;
      const on = phase === 'reveal' || x.i === active;
      // seated: a short flash as the drive ends (the fastener goes from "started" to "installed")
      const flash = t >= x.tRetract ? 1 - smooth(clamp01((t - x.tRetract) / FT.seated)) : 0;
      const e = on && !flash ? 1 : 0;
      for (const m of [x.bolt, x.wm, x.nm]) if (m) m.material.emissive.setRGB(e * (0.05 + 0.18 * pulse) + 0.12 * flash, e * (0.18 + 0.3 * pulse) + 0.45 * flash, e * (0.45 + 0.4 * pulse) + 0.95 * flash);
    }
    if (phase === 'done') installed = n;
    const tool = this.poseTool(t, active);
    if (this.arrow) this.poseArrow(t, active, visible);
    // inside the demonstration machine (solid panels): shown transparent while a tool works there
    const inside = this.ops.some((x) => x.side === 'nut' && x.nutKind === 'machine');
    const xray = inside ? smooth(clamp01((t - (this.tFasten - 0.8)) / 0.6)) * (1 - smooth(clamp01((t - this.tEnd) / 0.6))) : 0;
    this.state = { id: this.id, phase, active, placing, installed, total: n, tool, flags: this.flags, xray, side: active >= 0 ? this.ops[active].side : null };
    return this.state;
  }

  /**
   * Far side (nut, washer under it): in its row during the reveal, then where it is held — appearing as its bolt's
   * tool arrives; a driven nut starts the run out (threaded on by hand) and is turned home with the tool.
   */
  farPose(g, x, at, t, { washer = false, driven = false, k = 0, turns = 0, hand = 0 } = {}) {
    const tPlace = FT.reveal + x.i * FT.placeGap;
    if (t < x.tTravel) {
      const a = 1 - clamp01((t - tPlace) / 0.3);
      g.position.copy(x.gridNut).add(new THREE.Vector3(washer ? 0.014 : 0, 0, 0)); g.quaternion.copy(x.gridQ); g.scale.setScalar(Math.max(0.001, a));
      return;
    }
    const a = smooth(clamp01((t - x.tTravel) / 0.3));
    g.scale.setScalar(Math.max(0.001, a));
    if (washer) {                                                           // rubber face towards the panel
      g.position.copy(at).addScaledVector(x.axis, this.kit.washer.thickness); g.quaternion.copy(x.q).multiply(_q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI));
      return;
    }
    g.position.copy(at); g.quaternion.copy(x.q);
    if (driven) { g.position.addScaledVector(x.axis, x.run * (1 - k)); g.quaternion.multiply(_q.setFromAxisAngle(Zp, -(hand + turns))); }   // clockwise seen from the nut side
  }

  /** The tool at time t: travel, engage, drive (holding still on the fastener), retract; returns which tool is working (for the panel). */
  poseTool(t, active) {
    let id = null;
    for (const tool of Object.values(this.tools)) {
      tool.g.visible = false;
      const x = this.ops.find((o) => o.tool === tool.id && t >= o.tTravel && t < o.tDone);
      if (x) {
        const d = x.drive; id = x.tool; tool.g.visible = true;
        let pos, q = x.qTool.clone(), fade = 1;
        if (t < x.tEngage) {
          const u = ease(clamp01((t - x.tTravel) / x.travelDur));
          pos = x.path.curve.getPointAt(u); q = x.path.qAt(u);
          if (!x.path.from) fade = smooth(clamp01(u / 0.35));
        } else if (t < x.tDrive) {
          pos = x.A.clone().lerp(d.work.clone().addScaledVector(d.out, x.run), smooth(clamp01((t - x.tEngage) / FT.engage)));
        } else if (t < x.tRetract) {
          // the tool holds still on the fastener (it follows the head as the bolt seats); the blue arrow shows the turning
          const k = ease(clamp01((t - x.tDrive) / x.driveDur));
          pos = d.work.clone().addScaledVector(d.out, x.run * (1 - k));
        } else pos = d.work.clone().lerp(x.A, smooth(clamp01((t - x.tRetract) / FT.retract)));
        tool.g.position.copy(pos); tool.g.quaternion.copy(q);
        this.spinTool(tool, 0, d.af); this.setOpacity(tool, fade);           // socket sized to the hex; no spin
        continue;
      }
      const l = this.ops.find((o) => o.tool === tool.id && o.leave && t >= o.tDone && t < o.tDone + FT.leave);
      if (l) {
        tool.g.visible = true; if (!id) id = tool.id;
        const u = clamp01((t - l.tDone) / FT.leave);
        tool.g.position.copy(l.leave.getPointAt(ease(u))); tool.g.quaternion.copy(l.qTool);
        this.spinTool(tool, 0, l.drive.af); this.setOpacity(tool, 1 - smooth(clamp01((u - 0.4) / 0.6)));
      }
    }
    if (active >= 0 && this.ops[active].tool === 'hand') id = 'hand';
    return id;
  }

  /** Labels for the moment (InstallationView pins them in 3D). */
  tagsAt(state, names) {
    if (!state || state.phase === 'before' || state.phase === 'done') return [];
    const wp = (o) => o.getWorldPosition(new THREE.Vector3());
    const n = this.ops.length;
    if (state.phase === 'reveal' || state.phase === 'place') {
      const bolts = this.ops.filter((x) => x.boltG.visible), nuts = this.ops.filter((x) => x.nutG && x.nutG.visible && x.nutG.scale.x > 0.5);
      const out = [];
      if (state.phase === 'reveal' && bolts.length) out.push({ id: `hw:${this.id}:bolts`, at: () => bolts.reduce((a, x) => a.add(wp(x.boltG)), new THREE.Vector3()).divideScalar(bolts.length), title: `${n} \u00d7 ${names.bolt}`, sub: this.ops[0].washer === 'head' ? `with ${names.washer.toLowerCase()}` : names.boltPart, dx: 40, dy: -70 });
      if (state.phase === 'reveal' && nuts.length) out.push({ id: `hw:${this.id}:nuts`, at: () => nuts.reduce((a, x) => a.add(wp(x.nutG)), new THREE.Vector3()).divideScalar(nuts.length), title: `${n} \u00d7 ${names.nut}${this.ops[0].washer === 'nut' ? ` + ${names.washer.toLowerCase()}` : ''}`, sub: names.nutWhere, dx: 60, dy: 50 });
      if (state.phase === 'place' && state.placing >= 0) { const x = this.ops[state.placing]; out.push({ id: `hw:${this.id}:place`, at: () => wp(x.boltG), title: `Bolt ${x.i + 1} of ${n} placed`, sub: 'started by hand', dx: 50, dy: -60 }); }
      return out;
    }
    const x = this.ops[state.active]; if (!x) return [];
    const toolName = x.tool === 'hand' ? 'turned by hand \u2014 no room for a tool (flagged)' : `${x.tool === 'ratchet' ? names.ratchetName : names.drillName} \u00b7 ${x.side === 'nut' ? `${names.nutSocket} socket on the nut, head held` : `${names.boltSocket} socket`}`;
    return [{ id: `hw:${this.id}:active`, at: () => wp(x.side === 'nut' && x.nutG ? x.nutG : x.boltG), title: `Bolt ${x.i + 1} of ${n}`, sub: toolName, dx: 46, dy: -64 }];
  }

  /** World box of the joint (all seats), or of one item kind. */
  box(kind = 'all') {
    const b = new THREE.Box3();
    for (const x of this.ops) {
      if (kind === 'all' || kind === 'bolt') if (x.boltG.visible) b.expandByObject(x.boltG);
      if ((kind === 'all' || kind === 'washer') && x.washerG && x.washerG.visible) b.expandByObject(x.washerG);
      if ((kind === 'all' || kind === 'nut') && x.nutG && x.nutG.visible) b.expandByObject(x.nutG);
    }
    if (b.isEmpty()) for (const x of this.ops) b.expandByPoint(x.seat.clone().applyMatrix4(this.parent.matrixWorld));
    return b;
  }

  /** Camera for time t: the rows, the joint, each bolt close up (the camera glides 0.6 s into each view). */
  cameraPose(t, { clamp = (p) => p } = {}) {
    const P = this.parent; P.updateMatrixWorld(true);
    const W = (v) => v.clone().applyMatrix4(P.matrixWorld);
    const all = new THREE.Box3(); for (const x of this.ops) { all.expandByPoint(W(x.seat)); all.expandByPoint(W(x.gridBolt)); }
    const centre = all.getCenter(new THREE.Vector3()), size = all.getSize(new THREE.Vector3()).length();
    const overview = (el) => { const dir = new THREE.Vector3(0.55, el, 0.85).normalize(); return { position: clamp(centre.clone().addScaledVector(dir, Math.max(0.9, size * 1.25))), target: centre }; };
    const close = (x) => {
      const nutSide = x.side === 'nut', seat = nutSide ? W(x.nutAt) : W(x.seat), out = x.out.clone().transformDirection(P.matrixWorld);
      let dir;
      // horizontal bolt: from the side of the tool (its profile, the bolt and the flange in view), a little above
      if (Math.abs(out.y) < 0.7) dir = out.clone().applyAxisAngle(Y, 1.1).add(new THREE.Vector3(0, 0.42, 0)).normalize();
      else { const r = W(x.seat).sub(W(this.spec.centre)); r.y = 0; if (r.lengthSq() < 1e-6) r.set(0, 0, 1); r.normalize().applyAxisAngle(Y, 0.5); dir = r.multiplyScalar(nutSide ? 0.9 : x.tool === 'ratchet' ? 0.94 : 0.6).add(new THREE.Vector3(0, nutSide ? 0.44 : x.tool === 'ratchet' ? 0.34 : 0.8, 0)).normalize(); }
      // on the nut side the tool works inside the machine (shown transparent): look in from outside, low, under any tray
      const target = seat.clone().addScaledVector(out, nutSide ? -0.04 : 0.07);
      const dist = nutSide ? 0.85 : x.tool === 'ratchet' ? 0.62 : Math.abs(out.y) < 0.7 ? 0.78 : 0.68;
      target.addScaledVector(new THREE.Vector3().crossVectors(Y, dir).normalize(), 0.1 * dist);   // subject right of centre (the card is on the left)
      return { position: clamp(target.clone().addScaledVector(dir, dist)), target };
    };
    const keys = [{ t: -0.4, p: overview(0.5) }];
    for (const x of this.ops) keys.push({ t: x.tTravel + 0.15, p: close(x) });
    keys.push({ t: this.tEnd, p: overview(0.6) });
    let k = 0; while (k < keys.length - 1 && t >= keys[k + 1].t - 0.6) k++;
    if (k === 0) return keys[0].p;
    const a = keys[k - 1].p, b = keys[k].p, w = smooth(clamp01((t - (keys[k].t - 0.6)) / 0.6));
    return { position: a.position.clone().lerp(b.position, w), target: a.target.clone().lerp(b.target, w) };
  }

  /**
   * The blue turning arrow around the fastener being driven: from the moment the tool engages (or the hand starts) to
   * the end of the drive, on the turned element (the bolt head, or the nut when it is turned from the far side), in the
   * plane across the bolt axis; it turns clockwise seen from the tool side (tightening, right-hand thread).
   */
  poseArrow(t, active, visible = true) {
    const a = this.arrow, x = active >= 0 ? this.ops[active] : null;
    const on = !!x && visible && t >= x.tEngage && t < x.tRetract + FT.arrowFade;
    a.visible = on; if (!on) return;
    const d = x.drive, into = d.out.clone().negate();
    const k = t < x.tDrive ? 0 : ease(clamp01((t - x.tDrive) / x.driveDur));
    // on the hex being turned (it moves in with the bolt as it seats), a little out towards the tool
    a.position.copy(d.work).addScaledVector(d.out, x.run * (1 - k) + 0.004);
    a.quaternion.setFromUnitVectors(Zp, into).multiply(_q.setFromAxisAngle(Zp, (t - x.tEngage) * FT.arrowTurns * 2 * Math.PI));
    const fade = Math.min(smooth(clamp01((t - x.tEngage) / FT.arrowFade)), 1 - smooth(clamp01((t - x.tRetract) / FT.arrowFade)));
    a.userData.mat.opacity = 0.95 * fade;
  }

  hide() {
    for (const x of this.ops) { x.boltG.visible = false; if (x.washerG) x.washerG.visible = false; if (x.nutG) x.nutG.visible = false; }
    for (const tool of Object.values(this.tools)) tool.g.visible = false;
    if (this.arrow) this.arrow.visible = false;
    this.state = null;
  }

  dispose() {
    for (const x of this.ops) for (const g of [x.boltG, x.washerG, x.nutG]) if (g) { g.removeFromParent(); g.traverse((m) => { if (m.isMesh) m.material.dispose(); }); }
    for (const tool of Object.values(this.tools)) { tool.g.removeFromParent(); for (const m of tool.mats) m.dispose(); }
    if (this.arrow) { this.arrow.removeFromParent(); this.arrow.traverse((m) => { if (m.isMesh) m.geometry.dispose(); }); this.arrow.userData.mat.dispose(); this.arrow = null; }
    this.tools = {}; this.ops = [];
  }
}

/**
 * The turning arrow: a 270° arc in the XY plane (radius r) with its arrowhead at the end, pointing the way of a positive
 * turn about +Z — the group is turned so that +Z runs from the tool into the material, so the arrow reads clockwise from
 * the tool side. Drawn over the scene (no depth test) so it stays readable around the tool.
 */
function turnArrow(r) {
  const mat = new THREE.MeshBasicMaterial({ color: ARROW_COLOR, depthTest: false, depthWrite: false, transparent: true, opacity: 0.95 });
  const g = new THREE.Group(), arc = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.11, 8, 48, Math.PI * 1.5), mat);
  const head = new THREE.Mesh(new THREE.ConeGeometry(r * 0.3, r * 0.7, 16), mat);
  head.position.set(r * 0.35, -r, 0); head.rotation.z = -Math.PI / 2;      // at the arc's end (270°), along its tangent (+X)
  g.add(arc, head); g.renderOrder = 12; g.visible = false; g.userData.mat = mat;
  g.traverse((m) => { if (m.isMesh) { m.renderOrder = 12; m.raycast = () => {}; m.userData.tool = 'arrow'; } });
  return g;
}

/** A spline route; the tool turns over its middle 60 %. */
function splineRoute(pts, q0, q1, C) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.3);
  return { curve, C, q0, qAt: (u) => q0.clone().slerp(q1, smooth(clamp01((u - 0.2) / 0.6))) };
}
/** A route of straight moves; the tool turns between waypoints turn[0] and turn[1] (or over the middle if not given). */
function lineRoute(pts, q0, q1, C, turn = null) {
  const curve = new THREE.CurvePath(); for (let i = 0; i < pts.length - 1; i++) curve.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
  const L = curve.getCurveLengths(), total = L[L.length - 1] || 1, at = (i) => (i <= 0 ? 0 : L[i - 1] / total);
  const u0 = turn ? at(turn[0]) : 0.2, u1 = turn ? at(turn[1]) : 0.8;
  return { curve, C, q0, qAt: (u) => q0.clone().slerp(q1, smooth(clamp01((u - u0) / Math.max(1e-3, u1 - u0)))) };
}
function quad(a, b, c, u) { const p = a.clone().lerp(b, u), q = b.clone().lerp(c, u); return p.lerp(q, u); }
