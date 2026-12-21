import * as THREE from 'three';

/**
 * Hardware animation of a mounting (data/hardware/<mounting>.json; only the Standard Base has verified hardware, so
 * the other mountings show none — never the Standard's).
 *
 * Standard Base: the 8 serrated flange bolts 1/4-20 × 3/4 in (fastener confirmed by AEROEX; drawn with the hex flange
 * bolt of the Mist-Fit 550 CAD, node n91) go through the tray's 8 flange slots into the unit's 8 clip nuts.
 * Every position is computed from measured data, nothing is placed by hand:
 *   - the bolt line: through the centre of the unit's clip-nut hole (catalog ASSETS.mf550.frame.fixings), along the
 *     axis of the tray's flange slot it lies in (data/bases/standard.json, seat.slots);
 *   - the bolt seat: flange face of the bolt on the outer face of the tray flange (inner face + sheet thickness);
 *   - the bolt geometry: the CAD bolt, re-framed so its flange bearing face is at z = 0 and its tip at +z.
 *
 * Time line inside stage 4 ("Mist-Fit 550"), after the unit has landed (all deterministic functions of t):
 *   INTRO  — the 8 bolts appear in a row in front of the unit (exploded arrangement), named with their quantity;
 *   GROUPS — side by side (front, right, back, left), two bolts at a time travel around the unit (never through it),
 *            line up with their slot 60 mm out, and are driven in along their axis with 3 turns;
 *   HOLD   — all 8 seated.
 */
export const HW = Object.freeze({ start: 3.8, intro: 1.8, group: 1.7, travel: 0.9, hold: 1.0, approachM: 0.06, turns: 3, aroundR: 0.37, aroundUp: 0.16 });
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const smooth = (u) => u * u * (3 - 2 * u);

export class HardwareAnimation {
  constructor({ product, resolveUrl = (p) => p }) {
    this.product = product; this.resolveUrl = resolveUrl;
    this.data = new Map();                                   // mounting -> hardware json (or null)
    this.built = null;                                       // { mounting, base, bolts: [...], groups }
  }

  /** Hardware data of a mounting, or null when none is verified for it. */
  async load(mounting) {
    if (!this.data.has(mounting)) {
      const p = mounting === 'standard'
        ? fetch(this.resolveUrl(`data/hardware/${mounting}.json`)).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        : Promise.resolve(null);
      this.data.set(mounting, p);
    }
    return this.data.get(mounting);
  }

  /** Length of the hardware part of stage 4 (0 when the mounting has no verified hardware). */
  duration(d) { return d ? HW.intro + 4 * HW.group + HW.hold : 0; }

  /**
   * Build the bolts for the mounting on screen (bolts are children of the base: they follow it, exploded included).
   * `seated` = { base0, unit0 }: the base and unit positions of the product layout (the unit seated on the base), so
   * the holes are where the seated unit has them, whatever the stage shows now.
   */
  build(mounting, d, baseManifest, seated, fixings) {
    const b = this.product.slots.base.object, u = this.product.slots.product.object;
    if (this.built && this.built.mounting === mounting && this.built.base === b) return this.built;
    this.dispose();
    if (!d || !b || !u || !baseManifest || !seated || !seated.base0 || !seated.unit0) return null;
    const boltItem = d.items.find((i) => i.model), geo = boltGeometry(u, boltItem.model, boltItem.underHeadM);
    if (!geo) return null;
    // slots (base frame) and the unit's fixing holes: CAD frame -> seated unit -> base frame (the base is not turned)
    const rel = new THREE.Matrix4().compose(seated.unit0.clone().sub(seated.base0), u.quaternion, new THREE.Vector3(1, 1, 1));
    const holes = fixings.map((f) => new THREE.Vector3(...f).applyMatrix4(rel));
    const half = baseManifest.seat.insideHalfWidth + d.flange.thicknessM;
    const src = geo.material;
    const bolts = baseManifest.seat.slots.map((s, i) => {
      const c = new THREE.Vector3(...s.centre), a = new THREE.Vector3(...s.axis);
      const out = a.clone().multiplyScalar(Math.sign(c.dot(a)) || 1);                       // slot face normal, outwards
      const hole = holes.reduce((best, h) => (h.distanceTo(c) < best.distanceTo(c) ? h : best), holes[0]);
      const seat = hole.clone().addScaledVector(out, half - hole.dot(out));                  // bearing face on the flange
      const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
        new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), out.clone().negate()).normalize(), new THREE.Vector3(0, 1, 0), out.clone().negate()));
      const g = new THREE.Group(); g.name = `hardware:flange-bolt:${i}`; g.userData.hardware = 'flange-bolt';
      const mesh = new THREE.Mesh(geo.geometry, src.clone()); mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.userData.hardware = 'flange-bolt';
      g.add(mesh); g.visible = false; b.add(g);
      return { i, g, mesh, out, seat, q, hole, az: Math.atan2(out.x, out.z), slot: s };
    });
    // sides in the order front (+z), right (+x), back (-z), left (-x); the grid in front of the unit
    const order = [[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0]].map((n) => bolts.filter((x) => x.out.dot(new THREE.Vector3(...n)) > 0.9));
    const groups = order.filter((g) => g.length);
    const seq = groups.flat();
    const qGrid = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0));   // tip down
    seq.forEach((x, k) => {
      x.order = k; x.group = groups.findIndex((g) => g.includes(x));
      x.gridPos = new THREE.Vector3(-0.0875 + 0.025 * k, 0.11, half + 0.17);                  // a row in front of the tray
      x.gridQ = qGrid;
      x.path = this.pathFor(x, half);
    });
    // the unit's clip nuts (for the highlight)
    const nutItem = d.items.find((i) => i.nodes);
    const nuts = [];
    if (nutItem) for (const n of nutItem.nodes) { const o = u.getObjectByName(n); if (o) o.traverse((m) => { if (m.isMesh && !m.userData.selOverlay) nuts.push(m); }); }
    this.built = { mounting, base: b, data: d, bolts: seq, groups, nuts, half };
    return this.built;
  }

  /** Path from the grid to 60 mm in front of the slot: up, around the unit at a safe radius, down, in. */
  pathFor(x, half) {
    const R = HW.aroundR, up = HW.aroundUp, y = x.seat.y;
    const lateral = x.seat.clone().sub(x.out.clone().multiplyScalar(x.seat.dot(x.out)));          // along the face
    const a0 = Math.atan2(x.gridPos.x, x.gridPos.z), a1 = x.az;
    let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const pts = [x.gridPos.clone(), x.gridPos.clone().add(new THREE.Vector3(0, up - x.gridPos.y + y, 0))];
    const n = Math.max(2, Math.ceil(Math.abs(da) / 0.5));
    for (let k = 1; k <= n; k++) { const a = a0 + (da * k) / n; pts.push(new THREE.Vector3(Math.sin(a) * R, y + up, Math.cos(a) * R)); }
    const outer = lateral.clone().addScaledVector(x.out, R);
    pts.push(outer.clone().setY(y + up * 0.4), outer.clone().setY(y));
    pts.push(x.seat.clone().addScaledVector(x.out, HW.approachM));
    return new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.3);
  }

  /** Put the hardware where it is at time t of stage 4 (t from the stage start). Returns the panel state. */
  poseAt(t, { visible = true } = {}) {
    const B = this.built; if (!B) return null;
    const T0 = HW.start, tIntro = T0 + HW.intro, tEnd = tIntro + B.groups.length * HW.group;
    let installed = 0, activeGroup = -1;
    for (const x of B.bolts) {
      const appear = T0 + 0.12 * x.order;
      const g0 = tIntro + x.group * HW.group, u = t - g0;
      x.g.visible = visible && t >= appear;
      if (!x.g.visible) continue;
      let pos, q = new THREE.Quaternion(), spin = 0;
      if (t < g0) {                                                         // in the row, appearing
        const k = smooth(clamp01((t - appear) / 0.4));
        pos = x.gridPos.clone().add(new THREE.Vector3(0, 0.05 * (1 - k), 0)); q.copy(x.gridQ);
        x.g.scale.setScalar(0.6 + 0.4 * k);
      } else if (u < HW.travel) {                                           // around the unit to the slot
        const k = ease(clamp01(u / HW.travel));
        pos = x.path.getPointAt(k); q.copy(x.gridQ).slerp(x.q, smooth(clamp01((k - 0.15) / 0.7)));
        x.g.scale.setScalar(1);
      } else {                                                              // driven in along its axis
        const k = ease(clamp01((u - HW.travel) / (HW.group - HW.travel - 0.1)));
        pos = x.seat.clone().addScaledVector(x.out, HW.approachM * (1 - k)); q.copy(x.q);
        spin = -k * HW.turns * 2 * Math.PI; x.g.scale.setScalar(1);
        if (k >= 1) installed++;
      }
      x.g.position.copy(pos);
      x.g.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), spin));
      x.state = t < g0 ? 'ready' : u < HW.group - 0.1 ? 'installing' : 'installed';
      if (x.state === 'installing') activeGroup = x.group;
    }
    const phase = t < T0 ? 'before' : t < tIntro ? 'intro' : t < tEnd ? 'fastening' : 'done';
    // highlights: the active group's bolts and their clip nuts; all hardware during the introduction
    const pulse = 0.5 + 0.5 * Math.sin(t * 6);
    for (const x of B.bolts) {
      const on = (phase === 'intro') || (x.group === activeGroup);
      x.mesh.material.emissive.setRGB(on ? 0.05 + 0.18 * pulse : 0, on ? 0.18 + 0.3 * pulse : 0, on ? 0.45 + 0.4 * pulse : 0);
    }
    this.highlightNuts(phase === 'intro' || activeGroup >= 0 ? pulse : 0);
    return { phase, activeGroup, installed: phase === 'done' ? B.bolts.length : installed, total: B.bolts.length,
      active: phase === 'intro' ? ['flange-bolt', 'clip-nut'] : activeGroup >= 0 ? ['flange-bolt', 'clip-nut'] : [] };
  }

  /** Tags to show at time t: name + quantity of the hardware, pinned to it in 3D (InstallationView draws them). */
  tagsAt(state) {
    const B = this.built; if (!B || !state || state.phase === 'before' || state.phase === 'done') return [];
    const bolt = B.data.items.find((i) => i.id === 'flange-bolt'), nut = B.data.items.find((i) => i.id === 'clip-nut');
    const wp = (x) => x.g.getWorldPosition(new THREE.Vector3());
    if (state.phase === 'intro') {
      const row = B.bolts.filter((x) => x.g.visible);
      return [
        { id: 'hw:bolts', at: () => row.reduce((a, x) => a.add(wp(x)), new THREE.Vector3()).divideScalar(Math.max(1, row.length)), title: `${bolt.qty} × ${bolt.name}`, sub: bolt.part, dx: 40, dy: -70 },
        { id: 'hw:nuts', at: () => (B.nuts[0] ? new THREE.Box3().setFromObject(B.nuts[0]).getCenter(new THREE.Vector3()) : null), title: `${nut.qty} × ${nut.name}`, sub: 'on the unit\u2019s base flange', dx: 70, dy: -150 },
      ];
    }
    const g = B.groups[state.activeGroup]; if (!g) return [];
    const first = B.bolts.indexOf(g[0]) + 1;
    return [{ id: 'hw:active', at: () => wp(g[0]).lerp(wp(g[g.length - 1]), 0.5), title: `Bolts ${first}\u2013${first + g.length - 1} of ${B.bolts.length}`, sub: 'through the flange slot into the clip nut', dx: 40, dy: -60 }];
  }

  highlightNuts(k) {
    const B = this.built; if (!B) return;
    for (const m of B.nuts) {
      if (!m.userData.hwOwn) { m.material = m.material.clone(); m.userData.hwOwn = true; }
      m.material.emissive.setRGB(0.05 * k, 0.25 * k, 0.6 * k);
    }
  }

  /** Camera pose that shows the hardware at time t (null outside the hardware part). */
  cameraPose(t, seatWorld) {
    const B = this.built; if (!B || t < HW.start - 0.4) return null;
    const tIntro = HW.start + HW.intro;
    // the tray at the right of the view (the stage card covers the left): the target is shifted to the camera's left
    const pose = (az, el, dist) => {
      const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      const left = new THREE.Vector3(-Math.cos(az), 0, Math.sin(az));
      const target = seatWorld.clone().add(new THREE.Vector3(0, 0.07, 0)).addScaledVector(left, 0.2 * dist / 1.8);
      return { position: target.clone().addScaledVector(dir, dist), target };
    };
    // key views: the row of bolts, then each side as it is fastened, then the whole tray; the camera reaches each key
    // view as its part starts (a 0.7 s glide before it)
    const keys = [{ t: HW.start, p: pose(0.3, 0.42, 1.4) }];
    B.groups.forEach((g, i) => keys.push({ t: tIntro + i * HW.group, p: pose(g[0].az + 0.55, 0.36, 1.25) }));
    keys.push({ t: tIntro + B.groups.length * HW.group + 0.3, p: pose(0.6, 0.42, 1.7) });
    let k = 0; while (k < keys.length - 1 && t >= keys[k + 1].t - 0.7) k++;
    if (k === 0) return keys[0].p;
    const a = keys[k - 1].p, b = keys[k].p, w = smooth(clamp01((t - (keys[k].t - 0.7)) / 0.7));
    return { position: a.position.clone().lerp(b.position, w), target: a.target.clone().lerp(b.target, w) };
  }

  /** Where an item is (world box), for the panel's "show" action. */
  boxOf(id) {
    const B = this.built; if (!B) return null;
    const box = new THREE.Box3();
    if (id === 'flange-bolt') for (const x of B.bolts) if (x.g.visible) box.expandByObject(x.g);
    if (id === 'clip-nut') for (const m of B.nuts) box.expandByObject(m);
    return box.isEmpty() ? null : box;
  }

  /** Selection resolver for the bolts. */
  resolvePick(mesh) {
    const B = this.built; if (!B || mesh.userData.hardware !== 'flange-bolt') return null;
    const it = B.data.items.find((i) => i.id === 'flange-bolt');
    return { key: 'hw:flange-bolt', target: mesh.parent, title: it.name, sub: `${it.qty} × · ${it.where}` };
  }

  hide() { if (this.built) { for (const x of this.built.bolts) x.g.visible = false; this.highlightNuts(0); } }

  dispose() {
    if (!this.built) return;
    for (const x of this.built.bolts) { x.g.removeFromParent(); x.mesh.material.dispose(); }
    this.highlightNuts(0);
    this.built = null;
  }
}

/**
 * The CAD bolt (node `name` of the unit) as one geometry in a bolt frame: flange bearing face at z = 0, tip at
 * z = +underHead, axis through x = y = 0. The head end is the end with the larger radius (the flange).
 */
function boltGeometry(unit, name, underHead) {
  const node = unit.getObjectByName(name); if (!node) return null;
  unit.updateMatrixWorld(true);
  const toUnit = new THREE.Matrix4().copy(unit.matrixWorld).invert();
  const P = [], N = [], idx = []; let material = null;
  node.traverse((m) => {
    if (!m.isMesh || m.userData.selOverlay) return;
    material = material || m.material;
    const M = new THREE.Matrix4().multiplyMatrices(toUnit, m.matrixWorld), Nm = new THREE.Matrix3().getNormalMatrix(M);
    const g = m.geometry, pa = g.attributes.position, na = g.attributes.normal, base = P.length / 3, v = new THREE.Vector3();
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(M); P.push(v.x, v.y, v.z);
      if (na) { v.fromBufferAttribute(na, i).applyMatrix3(Nm).normalize(); N.push(v.x, v.y, v.z); }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
    else for (let i = 0; i < pa.count; i++) idx.push(base + i);
  });
  if (!P.length) return null;
  // axis = the longest extent of the bolt (the CAD bolt stands vertical)
  const pts = []; for (let i = 0; i < P.length; i += 3) pts.push(new THREE.Vector3(P[i], P[i + 1], P[i + 2]));
  const box = new THREE.Box3().setFromPoints(pts), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const ax = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
  const along = (p) => p.getComponent(ax), radial = (p) => { const q = p.clone().sub(c); q.setComponent(ax, 0); return q.length(); };
  const lo = box.min.getComponent(ax), hi = box.max.getComponent(ax), L = hi - lo;
  const rAt = (from, to) => pts.filter((p) => along(p) >= from && along(p) <= to).reduce((r, p) => Math.max(r, radial(p)), 0);
  const headHigh = rAt(hi - 0.2 * L, hi) > rAt(lo, lo + 0.2 * L);
  const tip = headHigh ? lo : hi, dirTip = headHigh ? -1 : 1, bear = tip - dirTip * underHead;
  // bolt frame: z = distance from the bearing face towards the tip; x, y = the two other CAD axes (right-handed)
  const e = [0, 1, 2].filter((i) => i !== ax);
  const zv = new THREE.Vector3().setComponent(ax, dirTip), xv = new THREE.Vector3().setComponent(e[0], 1);
  const yv = new THREE.Vector3().crossVectors(zv, xv);
  const R = new THREE.Matrix4().makeBasis(xv, yv, zv).invert();          // CAD -> bolt frame (rotation)
  const origin = c.clone().setComponent(ax, bear);
  const out = new Float32Array(P.length), nout = new Float32Array(N.length), v = new THREE.Vector3();
  for (let i = 0; i < P.length; i += 3) { v.set(P[i], P[i + 1], P[i + 2]).sub(origin).applyMatrix4(R); out[i] = v.x; out[i + 1] = v.y; out[i + 2] = v.z; }
  for (let i = 0; i < N.length; i += 3) { v.set(N[i], N[i + 1], N[i + 2]).applyMatrix4(R).normalize(); nout[i] = v.x; nout[i + 1] = v.y; nout[i + 2] = v.z; }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(out, 3));
  if (N.length) geometry.setAttribute('normal', new THREE.BufferAttribute(nout, 3)); else geometry.computeVertexNormals();
  geometry.setIndex(idx); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return { geometry, material, headHigh, lengthM: L };
}
