import * as THREE from 'three';

/**
 * Filtration illustration (v1.0): three contaminants carried from the machining zone of the machine (or the unit inlet)
 * through the Mist-Fit 550 — Filter Stage 1 (mechanical element), Filter Stage 2 (demister element), the motorised
 * impeller, the HEPA filter of the selected option (with the Carbon Filter Unit on it when selected) — and clean air
 * leaving at the top. One direction only (machine → unit → filter stages → HEPA → outlet), with one exception: the
 * condensate coolant that drains back to the machine.
 *
 *   brown  — metal shavings / swarf (the largest): caught at Stage 1, never beyond it;
 *   yellow — coolant droplets (bubbles, smaller): exactly 1 in 10 is caught on the Stage 1 element and drains back
 *            down into the machine along the wall ("Condensate coolant draining back"); the other 9 go up with the air
 *            and are caught at Stage 2, never beyond it;
 *   grey   — fine airborne contaminants (the smallest): through Stages 1 and 2, caught in the HEPA filter (the top filter
 *            section; the Fibrebed filter of the technology sheet is not modelled yet), never in the outlet;
 *   blue   — clean air: from the top of the HEPA filter (through the carbon canisters when fitted) out of the outlet.
 *
 * The assignment is deterministic (a fixed repeating sequence of kinds, and a counter for the coolant: every 10th one
 * drains), so the shares are the same after every restart and on every base. This is an ILLUSTRATION of the filtration
 * principle, not a flow or efficiency simulation: speeds are qualitative, and no measured value is shown.
 *
 * Geometry: the air path is built from the unit CAD (stage filter boxes n29 / n66, impeller n190 and its bellmouth
 * n202, filter base n3, the selected HEPA filter model) in the unit's own frame and placed with the unit every frame,
 * so it follows the unit wherever it stands; the machine part of the path comes from the installation data (opening,
 * hose). Particles move inside the cross-section of each part of the path — they never cross a wall.
 *
 * Rendering: one THREE.Points object (a fixed pool, typed arrays, one draw call, no allocation per frame) with a small
 * shader: shaded brown spheres, yellow bubbles, small grey spheres, soft blue tracers; caught particles stay where they
 * were caught (on the filter faces, in their own colour, darker) and fade out slowly. They are never picked (no raycast).
 */
export const KIND = Object.freeze({ METAL: 0, COOLANT: 1, FINE: 2, CLEAN: 3 });
export const KIND_NAMES = Object.freeze(['metal', 'coolant', 'fine', 'clean']);
// where each contaminant is caught (and nowhere else); the draining coolant is caught at stage 1, then runs back down
export const CAPTURE = Object.freeze({ [KIND.METAL]: 'stage1', [KIND.COOLANT]: 'stage2', [KIND.FINE]: 'hepa' });
export const DRAIN_EVERY = 10;                                   // 1 coolant droplet in 10 drains back to the machine
// a fixed repeating sequence of kinds (20 particles: 5 shavings, 8 coolant droplets, 7 fine particles), interleaved
const PATTERN = [1, 2, 0, 1, 2, 1, 0, 2, 1, 2, 1, 0, 2, 1, 2, 1, 0, 1, 2, 0];
const COLORS = {
  [KIND.METAL]: new THREE.Color(0xa86c38), [KIND.COOLANT]: new THREE.Color(0xffe23a), [KIND.FINE]: new THREE.Color(0xaab1ba),
  [KIND.CLEAN]: new THREE.Color(0x9fd8ff), drain: new THREE.Color(0xffb21e),
};
const SIZE = { [KIND.METAL]: [0.0048, 0.0020], [KIND.COOLANT]: [0.0030, 0.0012], [KIND.FINE]: [0.0016, 0.0008] };   // min, spread (m)
const SPEED = { [KIND.METAL]: 0.62, [KIND.COOLANT]: 0.85, [KIND.FINE]: 1.05 };
const DRAIN = { speed: 0.26, dwell: [0.4, 1.0], lane: 0.9, fade: 0.08 };   // draining condensate: along the front wall
const N = 2600, NT = 260, LANE_N = 48;                          // particles, clean-air tracers, condensate guide points
let seed = 1234567;                                             // one seeded sequence, restarted with the illustration
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const reseed = () => { seed = 1234567; };
const freshStats = () => ({
  emitted: { metal: 0, coolant: 0, fine: 0, total: 0 },
  caught: { stage1: { metal: 0, coolant: 0, fine: 0 }, stage2: { metal: 0, coolant: 0, fine: 0 }, hepa: { metal: 0, coolant: 0, fine: 0 } },
  drain: { assigned: 0, started: 0, out: 0 }, escaped: { metal: 0, coolant: 0, fine: 0 }, leaks: 0,
  clean: 0, frames: 0, updateMs: 0,
});

/** Unit-local bounding box of named nodes of the unit (meshes under them). */
export function localBox(unit, names) {
  unit.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(unit.matrixWorld).invert(), box = new THREE.Box3(), b = new THREE.Box3();
  for (const n of names) {
    const o = unit.getObjectByName(n); if (!o) continue;
    o.traverse((m) => { if (m.isMesh && !m.userData.selOverlay) { m.geometry.computeBoundingBox(); b.copy(m.geometry.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)); box.union(b); } });
  }
  return box;
}

/**
 * The carbon canisters (one merged mesh): their common box, centre (x, z), and per quadrant the canister's centre
 * offset (index: +x = 1, +z = 2) and radius, from the mesh vertices (unit-local frame).
 */
function canisterSections(unit, name) {
  const o = unit.getObjectByName(name); if (!o) return null;
  unit.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(unit.matrixWorld).invert(), v = new THREE.Vector3(), all = new THREE.Box3();
  const pts = [];
  o.traverse((m) => { if (m.isMesh) { const M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld), pa = m.geometry.attributes.position; for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(M); all.expandByPoint(v); pts.push(v.x, v.y, v.z); } } });
  if (all.isEmpty()) return null;
  const cx = (all.min.x + all.max.x) / 2, cz = (all.min.z + all.max.z) / 2, q = [0, 1, 2, 3].map(() => new THREE.Box3());
  for (let i = 0; i < pts.length; i += 3) q[(pts[i] >= cx ? 1 : 0) + (pts[i + 2] >= cz ? 2 : 0)].expandByPoint(v.set(pts[i], pts[i + 1], pts[i + 2]));
  const cs = q.map((b) => [(b.min.x + b.max.x) / 2 - cx, (b.min.z + b.max.z) / 2 - cz]);
  const r = Math.min(...q.map((b) => Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2));
  return { box: all, c: [cx, cz], cs, r };
}

/** Smallest radius of the bellmouth at its throat (vertices in its top 15 %), measured from the CAD mesh. */
function throatRadius(unit, name, axis) {
  const o = unit.getObjectByName(name); if (!o) return null;
  const inv = new THREE.Matrix4().copy(unit.matrixWorld).invert(), v = new THREE.Vector3();
  const pts = [];
  o.traverse((m) => { if (!m.isMesh) return; const M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld), p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(M).clone()); });
  if (!pts.length) return null;
  const ys = pts.map((p) => p.y), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const top = pts.filter((p) => p.y > y1 - 0.15 * (y1 - y0));
  return top.reduce((r, p) => Math.min(r, Math.hypot(p.x - axis.x, p.z - axis.y)), Infinity);
}

export class Filtration {
  constructor({ viewer, product }) {
    this.viewer = viewer; this.product = product;
    this.running = false; this.visible = true; this.speed = 1; this.time = 0;
    this.hepa = 'h95'; this.machinePath = null;              // world-space nodes from the machine to the unit inlet
    this.unitNodes = null;                                    // unit-local nodes (built from the CAD)
    this.stats = freshStats(); this.seqN = 0; this.coolantN = 0;
    this.makePoints();
  }

  // -------------------------------------------------------------------------------------------------------------
  // path
  // -------------------------------------------------------------------------------------------------------------

  /**
   * Build the air path inside the unit from its CAD (unit-local frame: metres, Y up, front +X). Each node: y (height
   * along the flow), centre (x, z), section (rect half-widths, circle radius or annulus), and the stage it starts.
   */
  buildUnitPath() {
    const u = this.product.slots.product.object, h = this.product.slots.hepa.object; if (!u) return null;
    const s1 = localBox(u, ['n29']), s2 = localBox(u, ['n66']), imp = localBox(u, ['n190']), fb = localBox(u, ['n3']);
    const body = localBox(u, ['n2']), bell = localBox(u, ['n202']);
    const hepa = h ? new THREE.Box3().setFromObject(h).applyMatrix4(new THREE.Matrix4().copy(u.matrixWorld).invert()) : localBox(u, ['n51']);
    const axis = new THREE.Vector2((imp.min.x + imp.max.x) / 2, (imp.min.z + imp.max.z) / 2);
    const rImp = (imp.max.x - imp.min.x) / 2, rThroat = Math.max(0.04, Math.min(rImp * 0.7, throatRadius(u, 'n202', axis) || rImp * 0.5));
    const c = (b) => [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
    const rect = (b, m = 0.006) => ({ type: 'rect', hx: (b.max.x - b.min.x) / 2 - m, hz: (b.max.z - b.min.z) / 2 - m });
    const inner = { type: 'rect', hx: (body.max.x - body.min.x) / 2 - 0.02, hz: (body.max.z - body.min.z) / 2 - 0.02 };
    const seatXZ = [ASSETS_SEAT[0], ASSETS_SEAT[1]];
    // the air turns with the impeller (its sense measured on the blades, ProductScene): + = from unit +X towards +Z
    const spin = this.product.impeller ? -this.product.impeller.sense : 1;
    const yBot = body.min.y, inletR = 0.045;
    const nodes = [
      { y: yBot - 0.004, c: seatXZ, sec: { type: 'circle', r: inletR }, zone: 'inlet' },
      { y: yBot + 0.02, c: seatXZ, sec: { type: 'circle', r: inletR * 1.6 }, zone: 'inlet' },
      { y: s1.min.y - 0.012, c: c(s1), sec: rect(s1, 0.012), zone: 'chamber' },
      { y: s1.min.y, c: c(s1), sec: rect(s1), zone: 'stage1', stage: 'stage1', thick: s1.max.y - s1.min.y },
      { y: s1.max.y, c: c(s1), sec: rect(s1), zone: 'stage1' },
      { y: s2.min.y, c: c(s2), sec: rect(s2), zone: 'stage2', stage: 'stage2', thick: s2.max.y - s2.min.y },
      { y: s2.max.y, c: c(s2), sec: rect(s2), zone: 'stage2' },
      { y: (s2.max.y + bell.min.y) / 2, c: c(s2), sec: rect(s2, 0.02), zone: 'plenum' },
      { y: bell.min.y, c: [axis.x, axis.y], sec: { type: 'circle', r: rImp * 0.92 }, zone: 'bellmouth' },
      { y: bell.max.y, c: [axis.x, axis.y], sec: { type: 'circle', r: rThroat }, zone: 'bellmouth' },
      { y: bell.max.y + 0.02, c: [axis.x, axis.y], sec: { type: 'annulus', r0: rThroat * 0.5, r1: rImp * 0.6 }, zone: 'impeller', swirl: spin },
      { y: imp.max.y - 0.07, c: [axis.x, axis.y], sec: { type: 'annulus', r0: rImp * 0.75, r1: rImp * 1.02 }, zone: 'impeller', swirl: spin },
      { y: fb.min.y - 0.005, c: [axis.x, axis.y], sec: { type: 'annulus', r0: rImp * 0.8, r1: Math.min(inner.hx, inner.hz) }, zone: 'impeller', swirl: 0.4 * spin },
      { y: fb.max.y - 0.004, c: c(hepa), sec: rect(hepa, 0.02), zone: 'base' },
      { y: hepa.min.y + 0.004, c: c(hepa), sec: rect(hepa, 0.02), zone: 'hepa', stage: 'hepa', thick: hepa.max.y - hepa.min.y - 0.008 },
      { y: hepa.max.y, c: c(hepa), sec: rect(hepa, 0.02), zone: 'hepa' },
    ];
    // Carbon Filter Unit (option, on the HEPA filter): up through its four canisters (measured from its mesh), then out
    // at their tops. It takes nothing out of the illustration: no capture is claimed for it.
    const can = this.product.slots.carbon.object ? canisterSections(u, 'canisters') : null;
    if (can) {
      const K = can.box, q = (k) => ({ type: 'quad', cs: can.cs, r: can.r * k });
      nodes.push(
        { y: hepa.max.y + 0.012, c: c(hepa), sec: rect(hepa, 0.02), zone: 'carbon' },
        { y: K.min.y + 0.01, c: can.c, sec: q(0.8), zone: 'carbon' },
        { y: K.max.y - 0.01, c: can.c, sec: q(0.8), zone: 'carbon' },
        { y: K.max.y + 0.06, c: can.c, sec: q(0.95), zone: 'outlet' },
        { y: K.max.y + 0.34, c: can.c, sec: { type: 'rect', hx: (K.max.x - K.min.x) * 0.75, hz: (K.max.z - K.min.z) * 0.75 }, zone: 'outlet', end: 1 },
      );
    } else {
      nodes.push(
        { y: hepa.max.y + 0.05, c: c(hepa), sec: rect(hepa, 0.01), zone: 'outlet' },
        { y: hepa.max.y + 0.34, c: c(hepa), sec: { type: 'rect', hx: (hepa.max.x - hepa.min.x) * 0.75, hz: (hepa.max.z - hepa.min.z) * 0.75 }, zone: 'outlet', end: 1 },
      );
    }
    this.unitNodes = nodes;
    this.parts = { s1, s2, imp, fb, hepa, body, axis, rThroat, carbon: can && can.box };
    return nodes;
  }

  /**
   * The machine part of the path (installation view): from the machining zone (data/installation/machining-zone.json)
   * through the machine to the opening (and the hose), in world space. Particles start in the zone only.
   */
  setMachinePath(place, zone = this.zone) {
    if (zone) this.zone = zone;
    if (!place) { this.machinePath = null; return; }
    const op = new THREE.Vector3(...place.opening.centre), roof = place.opening.surface === 'roof';
    const nrm = roof ? new THREE.Vector3(0, 1, 0) : place.opening.surface.startsWith('left') ? new THREE.Vector3(-1, 0, 0) : new THREE.Vector3(1, 0, 0);
    const r = place.opening.diameterMm / 2000 * 0.8;
    const Z = this.zone, zc = Z ? new THREE.Vector3(...Z.centre) : op.clone().addScaledVector(nrm, -0.55);
    const zr = Z ? Math.min(Z.half[0], Z.half[1], Z.half[2]) * 1.15 : 0.3;
    const inside = op.clone().addScaledVector(nrm, -0.16);
    const pts = [
      { p: zc.clone().add(new THREE.Vector3(0, -0.08, 0)), r: zr, zone: 'source' },
      { p: zc.clone(), r: zr * 0.85, zone: 'source' },
      { p: zc.clone().lerp(inside, 0.55), r: Math.max(r * 2.2, zr * 0.6), zone: 'toInlet' },
      { p: inside, r: r * 1.6, zone: 'toInlet' },
      { p: op.clone(), r, zone: 'toInlet' },
    ];
    if (place.hose) for (const h of [...place.hose].reverse()) pts.push({ p: new THREE.Vector3(...h), r: place.hoseDiameterMm / 2000 * 0.8, zone: 'hose' });
    this.machinePath = pts;
  }

  /** World-space nodes of the whole path now: machine part (if any) + the unit part placed with the unit. */
  worldNodes() {
    const u = this.product.slots.product.object; if (!u || !this.unitNodes) return null;
    u.updateMatrixWorld(true);
    const M = u.matrixWorld, R = new THREE.Matrix3().setFromMatrix4(M);
    const ax = new THREE.Vector3(1, 0, 0).applyMatrix3(R).normalize(), az = new THREE.Vector3(0, 0, 1).applyMatrix3(R).normalize();
    const out = [];
    if (this.machinePath) {
      const pts = this.machinePath;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)].p, b = pts[Math.min(pts.length - 1, i + 1)].p, t = b.clone().sub(a).normalize();
        const e1 = Math.abs(t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(t).normalize(), e2 = t.clone().cross(e1).normalize();
        out.push({ p: pts[i].p, e1, e2, sec: { type: 'circle', r: pts[i].r }, zone: pts[i].zone });
      }
    }
    for (const n of this.unitNodes) {
      out.push({ p: new THREE.Vector3(n.c[0], n.y, n.c[1]).applyMatrix4(M), e1: ax, e2: az, sec: n.sec, zone: n.zone, stage: n.stage, thick: n.thick, swirl: n.swirl, end: n.end });
    }
    // arc length
    let s = 0; out[0].s = 0;
    for (let i = 1; i < out.length; i++) { s += out[i].p.distanceTo(out[i - 1].p); out[i].s = s; }
    this.length = s;
    for (const n of out) n.area = areaOf(n.sec);
    // drained condensate leaves the illustration once it is back inside the machine: just past the opening (or, without
    // the machine, at the unit inlet); it fades over the last few centimetres before that point
    const opening = this.machinePath ? out.findIndex((n, k) => n.zone === 'toInlet' && (k + 1 >= out.length || out[k + 1].zone !== 'toInlet')) : -1;
    this.drainEnd = opening >= 0 ? Math.max(0.01, out[opening].s - 0.06) : 0.01;
    const s1 = out.find((n) => n.stage === 'stage1');
    this.drainMid = s1 ? (s1.s + this.drainEnd) / 2 : this.drainEnd;
    return out;
  }

  // -------------------------------------------------------------------------------------------------------------
  // particles
  // -------------------------------------------------------------------------------------------------------------

  makePoints() {
    const n = N + NT;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n); this.kind = new Float32Array(n);
    // per-particle state
    this.st = Array.from({ length: N }, () => ({ alive: false }));
    this.tr = Array.from({ length: NT }, () => ({ alive: false }));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aKind', new THREE.BufferAttribute(this.kind, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 500 } },
      vertexShader: /* glsl */`
        attribute vec3 aColor; attribute float aSize, aAlpha, aKind; uniform float uScale;
        varying vec3 vColor; varying float vAlpha, vKind;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uScale / max(0.05, -mv.z), 0.0, 96.0);
          vColor = aColor; vAlpha = aAlpha * smoothstep(0.0, 1.2, gl_PointSize); vKind = aKind;
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vColor; varying float vAlpha, vKind;
        void main() {
          vec2 c = gl_PointCoord * 2.0 - 1.0; float r2 = dot(c, c); if (r2 > 1.0) discard;
          float a; vec3 col = vColor;
          if (vKind < 0.5) {                                         // brown shaving: a shaded sphere with a small glint
            a = smoothstep(1.0, 0.8, r2);
            col *= 0.62 + 0.55 * smoothstep(0.9, 0.0, length(c - vec2(-0.3, -0.35)));
            col += 0.22 * smoothstep(0.18, 0.0, length(c - vec2(-0.35, -0.4)));
          } else if (vKind < 1.5) {                                  // yellow coolant: a bubble (bright rim, clear-ish middle, highlight)
            float rim = smoothstep(0.45, 0.95, r2);
            a = smoothstep(1.0, 0.86, r2) * (0.55 + 0.45 * rim);
            col = mix(col * 0.9, col * 1.15, rim) + 0.55 * smoothstep(0.22, 0.0, length(c - vec2(-0.3, -0.34)));
          } else if (vKind < 2.5) {                                  // grey fine particle: a small soft sphere
            a = smoothstep(1.0, 0.55, r2); col *= 0.8 + 0.35 * smoothstep(0.8, 0.0, length(c - vec2(-0.25, -0.3)));
          } else a = exp(-4.0 * r2);                                 // clean air: a soft blue tracer
          gl_FragColor = vec4(col, a * vAlpha);
        }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.name = 'filtration:particles'; this.points.frustumCulled = false; this.points.renderOrder = 6;
    this.points.raycast = () => {};
    // the condensate return: a faint dashed amber guide along its lane (Stage 1 down to the machine opening), so the
    // return flow reads as its own trajectory, apart from the air going up; a child of the particles (shown with them)
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LANE_N * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.lane = new THREE.Line(lg, new THREE.LineDashedMaterial({ color: COLORS.drain, dashSize: 0.018, gapSize: 0.012, transparent: true, opacity: 0.7, depthWrite: false, depthTest: false }));
    this.lane.name = 'filtration:condensate-lane'; this.lane.frustumCulled = false; this.lane.renderOrder = 6; this.lane.raycast = () => {};
    this.points.add(this.lane);
  }

  /** Start (or restart) the illustration for the configuration on screen. */
  start({ hepa = 'h95', machinePlace = null } = {}) {
    this.hepa = hepa; this.setMachinePath(machinePlace);
    this.buildUnitPath();
    this.nodes = this.worldNodes();
    if (!this.nodes) return false;
    for (const p of this.st) p.alive = false; for (const p of this.tr) p.alive = false;
    this.alpha.fill(0); this.time = 0; this.spawnAcc = 0; this.trAcc = 0;
    this.stats = freshStats(); this.seqN = 0; this.coolantN = 0; reseed();   // the same sequence after every restart
    if (!this.points.parent) this.viewer.content.add(this.points);
    this.points.visible = this.visible;
    // warm up: fill the path so the first frame already shows the flow
    for (let i = 0; i < 90; i++) this.step(1 / 15);
    this.upload();
    this.running = true;
    return true;
  }

  stop() { this.running = false; if (this.points.parent) this.points.removeFromParent(); this.viewer.requestRender(); }
  setVisible(on) { this.visible = on; this.points.visible = on; this.viewer.requestRender(); }

  /** Rebuild the path (the unit moved, the HEPA option changed). */
  refresh({ hepa, machinePlace } = {}) {
    if (hepa) this.hepa = hepa;
    if (machinePlace !== undefined) this.setMachinePath(machinePlace);
    this.buildUnitPath(); this.nodes = this.worldNodes();
    for (const p of this.st) p.alive = false; for (const p of this.tr) p.alive = false; this.alpha.fill(0);
    this.stats = freshStats(); this.seqN = 0; this.coolantN = 0; this.spawnAcc = 0; this.trAcc = 0; reseed();
    for (let i = 0; i < 60; i++) this.step(1 / 15);
    this.upload();
  }

  /** Advance by dt seconds of illustration time (× speed is applied by the caller). */
  step(dt) {
    const t0 = performance.now(), nodes = this.nodes; if (!nodes) return;
    this.time += dt;
    // emission: a steady stream; the pool size limits it
    const rate = this.machinePath ? 260 : 210;
    this.spawnAcc += rate * dt;
    for (let i = 0; i < this.st.length && this.spawnAcc >= 1; i++) if (!this.st[i].alive) { this.spawn(this.st[i]); this.spawnAcc -= 1; }
    this.spawnAcc = Math.min(this.spawnAcc, 5);
    const S = this.stats;
    for (let i = 0; i < this.st.length; i++) {
      const p = this.st[i]; if (!p.alive) continue;
      if (p.caught) {
        p.age += dt;
        if (p.drain && p.age > p.dwell) {                               // condensate: down the front wall, back to the machine
          if (!p.draining) { p.draining = true; p.th = 0; p.a = p.aL; p.b = p.bL; S.drain.started++; }
          p.s -= DRAIN.speed * dt;
          if (p.s < this.drainEnd) { p.alive = false; S.drain.out++; }
          continue;
        }
        if (!p.drain && p.age > p.life) p.alive = false;
        continue;
      }
      // speed: inversely to the section area (qualitative), between limits
      let k = p.seg; while (k < nodes.length - 2 && p.s > nodes[k + 1].s) k++; p.seg = k;
      const a = nodes[k], b = nodes[k + 1], w = (p.s - a.s) / Math.max(1e-6, b.s - a.s);
      const area = a.area + (b.area - a.area) * w;
      const v = Math.min(1.1, Math.max(0.16, 0.02 / Math.max(0.004, area))) * p.vf;
      const s0 = p.s; p.s += v * dt;
      // swirl in the impeller
      const sw = (a.swirl || 0) + ((b.swirl || 0) - (a.swirl || 0)) * w; if (sw) p.th += sw * 5.5 * dt;
      // the stage it is caught at: reached in this step → it stops there (at its depth in the element)
      const n = p.at >= 0 ? nodes[p.at] : null, face = n ? n.s + p.depth * (n.thick || 0) : Infinity;
      if (n && s0 < face && p.s >= face) {
        p.caught = true; p.age = 0; p.life = 7 + 6 * rand(); p.s = face;
        S.caught[n.stage][KIND_NAMES[p.kind]]++;
        // condensate: it runs across the element to the front wall while it collects (dwell), then drains down that wall
        if (p.drain) { p.dwell = DRAIN.dwell[0] + (DRAIN.dwell[1] - DRAIN.dwell[0]) * rand(); p.a0 = p.a; p.b0 = p.b; p.aL = DRAIN.lane; p.bL = (rand() * 2 - 1) * 0.3; }
        continue;
      }
      if (n && p.s > n.s + (n.thick || 0) + 1e-6) S.leaks++;          // never: past the stage that catches it
      if (p.s >= this.length) { S.escaped[KIND_NAMES[p.kind]]++; p.alive = false; }
    }
    // clean-air tracers: from the top of the HEPA filter (through the carbon canisters when fitted) out of the outlet
    const hn = nodes.findIndex((n) => n.zone === 'carbon' || n.zone === 'outlet');
    if (hn > 0) {
      this.trAcc += 70 * dt;
      for (let i = 0; i < this.tr.length && this.trAcc >= 1; i++) if (!this.tr[i].alive) { const q = this.tr[i]; q.alive = true; q.s = nodes[hn - 1].s; q.seg = hn - 1; q.a = rand() * 2 - 1; q.b = rand() * 2 - 1; q.th = 0; q.vf = 0.7 + 0.5 * rand(); q.s0 = q.s; this.trAcc -= 1; S.clean++; }
      this.trAcc = Math.min(this.trAcc, 3);
      for (const q of this.tr) {
        if (!q.alive) continue;
        q.s += 0.32 * q.vf * dt; if (q.s >= this.length) q.alive = false;
      }
    }
    S.updateMs = performance.now() - t0;
  }

  /** A new particle: its kind from the fixed sequence; its capture stage from its kind; every 10th coolant drains. */
  spawn(p) {
    const kind = PATTERN[this.seqN++ % PATTERN.length];
    let drain = false;
    if (kind === KIND.COOLANT) { drain = this.coolantN % DRAIN_EVERY === DRAIN_EVERY - 1; this.coolantN++; }
    const stage = drain ? 'stage1' : CAPTURE[kind];
    const [s0, ds] = SIZE[kind];
    Object.assign(p, {
      alive: true, caught: false, drain, draining: false, kind, s: this.machinePath ? rand() * 0.25 : rand() * 0.02, seg: 0,
      at: this.nodes.findIndex((n) => n.stage === stage),             // index of the node where it is caught
      a: rand() * 2 - 1, b: rand() * 2 - 1, th: rand() * Math.PI * 2,
      vf: SPEED[kind] * (0.8 + 0.4 * rand()),
      depth: kind === KIND.METAL ? 0.03 + 0.15 * rand() : kind === KIND.COOLANT ? 0.06 + 0.5 * rand() : 0.08 + 0.84 * rand(),
      ph: rand() * 100, size: s0 + ds * rand(),
    });
    const S = this.stats, name = KIND_NAMES[kind]; S.emitted[name]++; S.emitted.total++;
    if (drain) S.drain.assigned++;
  }

  /** Position of a path point: node interpolation + section offset (+ a gentle turbulence). */
  place(out, s, seg, a, b, th, ph, turb) {
    const nodes = this.nodes;
    let k = Math.min(seg, nodes.length - 2); while (k < nodes.length - 2 && s > nodes[k + 1].s) k++;
    while (k > 0 && s < nodes[k].s) k--;                                 // draining liquid moves back down the path
    const A = nodes[k], B = nodes[k + 1], w = Math.min(1, Math.max(0, (s - A.s) / Math.max(1e-6, B.s - A.s)));
    const oa = offset(A.sec, a, b, th), ob = offset(B.sec, a, b, th);
    const ox = oa[0] + (ob[0] - oa[0]) * w, oz = oa[1] + (ob[1] - oa[1]) * w;
    const tw = turb * 0.006 * Math.min(1, (1 - Math.max(Math.abs(a), Math.abs(b))) * 8);   // calmer next to the walls: never through one
    out.x = A.p.x + (B.p.x - A.p.x) * w + (A.e1.x + (B.e1.x - A.e1.x) * w) * ox + (A.e2.x + (B.e2.x - A.e2.x) * w) * oz + tw * Math.sin(ph + s * 9.0);
    out.y = A.p.y + (B.p.y - A.p.y) * w + (A.e1.y + (B.e1.y - A.e1.y) * w) * ox + (A.e2.y + (B.e2.y - A.e2.y) * w) * oz + tw * Math.sin(ph * 1.7 + s * 7.0);
    out.z = A.p.z + (B.p.z - A.p.z) * w + (A.e1.z + (B.e1.z - A.e1.z) * w) * ox + (A.e2.z + (B.e2.z - A.e2.z) * w) * oz + tw * Math.cos(ph + s * 8.0);
    return k;
  }

  /** Write the particle buffers for the current state. */
  upload() {
    const v = new THREE.Vector3(), col = new THREE.Color();
    for (let i = 0; i < this.st.length; i++) {
      const p = this.st[i], j = i * 3;
      if (!p.alive) { this.alpha[i] = 0; continue; }
      let pa = p.a, pb = p.b;
      if (p.drain && p.caught && !p.draining) { const u = Math.min(1, p.age / p.dwell), e = u * u * (3 - 2 * u); pa = p.a0 + (p.aL - p.a0) * e; pb = p.b0 + (p.bL - p.b0) * e; }
      p.seg = this.place(v, p.s, p.seg, pa, pb, p.th, p.ph, p.caught ? 0 : p.kind === KIND.FINE ? 1.6 : p.kind === KIND.METAL ? 0.4 : 1);
      this.pos[j] = v.x; this.pos[j + 1] = v.y; this.pos[j + 2] = v.z;
      if (p.draining) {                                                  // draining condensate: deeper yellow, in its lane
        col.copy(COLORS.drain); this.alpha[i] = Math.min(1, (p.s - this.drainEnd) / DRAIN.fade); this.size[i] = p.size * 1.35; this.kind[i] = KIND.COOLANT;
      } else if (p.caught) {                                             // caught: where it stopped, its own colour, darker
        col.copy(COLORS[p.kind]).multiplyScalar(p.kind === KIND.COOLANT ? 0.95 : 0.86);
        const f = p.drain ? 1 : 1 - Math.max(0, (p.age - p.life + 2.5) / 2.5);
        this.alpha[i] = 0.95 * f; this.size[i] = p.size * 0.92; this.kind[i] = p.kind;
      } else {
        col.copy(COLORS[p.kind]);
        if (p.kind === KIND.METAL) col.multiplyScalar(0.9 + 0.4 * Math.pow(Math.max(0, Math.sin(this.time * 11 + p.ph)), 8));   // glints
        const fadeIn = Math.min(1, p.s / 0.12);
        this.alpha[i] = (p.kind === KIND.FINE ? 0.85 : 0.95) * fadeIn; this.size[i] = p.size; this.kind[i] = p.kind;
      }
      this.col[j] = col.r; this.col[j + 1] = col.g; this.col[j + 2] = col.b;
    }
    for (let i = 0; i < this.tr.length; i++) {
      const q = this.tr[i], n = this.st.length + i, j = n * 3;
      if (!q.alive) { this.alpha[n] = 0; continue; }
      q.seg = this.place(v, q.s, q.seg, q.a, q.b, 0, i, 0.5);
      this.pos[j] = v.x; this.pos[j + 1] = v.y; this.pos[j + 2] = v.z;
      const life = (q.s - q.s0) / Math.max(0.01, this.length - q.s0);
      this.alpha[n] = 0.7 * Math.sin(Math.PI * Math.min(1, Math.max(0, life))); this.size[n] = 0.009; this.kind[n] = KIND.CLEAN;
      this.col[j] = COLORS[KIND.CLEAN].r; this.col[j + 1] = COLORS[KIND.CLEAN].g; this.col[j + 2] = COLORS[KIND.CLEAN].b;
    }
    this.updateLane();
    const g = this.points.geometry;
    for (const k of ['position', 'aColor', 'aSize', 'aAlpha', 'aKind']) g.attributes[k].needsUpdate = true;
    const r = this.viewer.renderer, h = r.domElement.height;
    this.material.uniforms.uScale.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(this.viewer.camera.fov) / 2));
    this.stats.frames++;
    this.viewer.requestRender();
  }

  /** The condensate guide along the drain lane, from the Stage 1 face to where the condensate leaves (world). */
  updateLane() {
    const nodes = this.nodes, s1 = nodes && nodes.find((n) => n.stage === 'stage1'); if (!s1) { this.lane.visible = false; return; }
    const a = this.lane.geometry.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < LANE_N; i++) { const s = s1.s + (this.drainEnd - s1.s) * (i / (LANE_N - 1)); this.place(v, s, 0, DRAIN.lane, 0, 0, 0, 0); a.setXYZ(i, v.x, v.y, v.z); }
    a.needsUpdate = true; this.lane.computeLineDistances(); this.lane.visible = true;
  }

  /** One live frame: re-place the path with the unit, advance, upload. */
  frame(dt) {
    if (!this.running) return;
    this.nodes = this.worldNodes() || this.nodes;
    this.step(dt * this.speed);
    this.upload();
  }

  /** Where the parts of the path are (world), for labels and the camera. */
  anchors() {
    const u = this.product.slots.product.object, P = this.parts; if (!u || !P) return null;
    const M = u.matrixWorld, at = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(M);
    const mid = (b) => [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2];
    const out = {
      stage1: at(...mid(P.s1)), stage2: at(...mid(P.s2)), impeller: at(P.axis.x, (P.imp.min.y + P.imp.max.y) / 2, P.axis.y),
      hepa: at(...mid(P.hepa)), outlet: P.carbon ? at((P.carbon.min.x + P.carbon.max.x) / 2, P.carbon.max.y + 0.12, (P.carbon.min.z + P.carbon.max.z) / 2) : at((P.hepa.min.x + P.hepa.max.x) / 2, P.hepa.max.y + 0.12, (P.hepa.min.z + P.hepa.max.z) / 2),
      inlet: at(ASSETS_SEAT[0], P.body.min.y + 0.02, ASSETS_SEAT[1]),
      // the top filter section, at the HEPA filter's lower face (the Fibrebed filter of the technology sheet: not modelled)
      fibrebed: at((P.hepa.min.x + P.hepa.max.x) / 2, P.hepa.min.y, (P.hepa.min.z + P.hepa.max.z) / 2),
    };
    if (this.machinePath) out.source = this.machinePath[1].p.clone();
    // the condensate lane, half way between Stage 1 and where it re-enters the machine (the label's point)
    if (this.nodes && this.drainMid !== undefined) { const v = new THREE.Vector3(); this.place(v, this.drainMid, 0, DRAIN.lane, 0, 0, 0, 0); out.drain = v; }
    if (P.carbon) out.carbon = at(...mid(P.carbon));
    out.boxes = { stage1: P.s1, stage2: P.s2, impeller: P.imp, hepa: P.hepa, body: P.body, carbon: P.carbon || null };
    return out;
  }

  dispose() { this.stop(); this.points.geometry.dispose(); this.material.dispose(); this.lane.geometry.dispose(); this.lane.material.dispose(); }

  /** Particles alive now, per kind and state (tests, diagnostics). */
  census() {
    const c = { moving: { metal: 0, coolant: 0, fine: 0 }, caught: { metal: 0, coolant: 0, fine: 0 }, draining: 0 };
    for (const p of this.st) { if (!p.alive) continue; if (p.draining) c.draining++; else c[p.caught ? 'caught' : 'moving'][KIND_NAMES[p.kind]]++; }
    return c;
  }
}

// the unit's seat (centre of its bottom fixings) in the CAD frame: the inlet is under the unit at the seat
let ASSETS_SEAT = [-0.1905, 0];
export function setUnitSeat(xz) { ASSETS_SEAT = xz; }

function areaOf(sec) {
  if (sec.type === 'rect') return 4 * sec.hx * sec.hz;
  if (sec.type === 'quad') return 4 * Math.PI * sec.r * sec.r;
  if (sec.type === 'circle') return Math.PI * sec.r * sec.r;
  return Math.PI * (sec.r1 * sec.r1 - sec.r0 * sec.r0);
}

/** Offset (along e1, e2) of a particle with square coordinates (a, b) and swirl angle th in a section. */
function offset(sec, a, b, th) {
  if (sec.type === 'rect') return [a * sec.hx, b * sec.hz];
  if (sec.type === 'quad') {                                        // four circles (the carbon canisters): a particle keeps
    const [cx, cz] = sec.cs[(a >= 0 ? 1 : 0) + (b >= 0 ? 2 : 0)];   // its quadrant, inside that canister's circle
    const [ox, oz] = offset({ type: 'circle', r: sec.r }, Math.abs(a) * 2 - 1, Math.abs(b) * 2 - 1, th);
    return [cx + ox, cz + oz];
  }
  // square -> disc (concentric mapping), then the swirl angle
  let r, phi;
  if (Math.abs(a) > Math.abs(b)) { r = a; phi = (Math.PI / 4) * (b / (a || 1e-9)); } else { r = b; phi = Math.PI / 2 - (Math.PI / 4) * (a / (b || 1e-9)); }
  const rr = Math.abs(r), ang = phi + (r < 0 ? Math.PI : 0) + th;
  const R = sec.type === 'circle' ? rr * sec.r : sec.r0 + rr * (sec.r1 - sec.r0);
  return [Math.cos(ang) * R, Math.sin(ang) * R];
}
