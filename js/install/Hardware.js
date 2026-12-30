import * as THREE from 'three';
import { FastenerKit, FastenSequence, freezeObstacles } from './Fastening.js';

/**
 * Installation hardware of a mounting (data/hardware/<mounting>.json): the bolted joints and their fastening
 * animation (Fastening.js), for every mounting.
 *
 *   stage 3 "Mounting base" — base to machine (or the Standard tray to the stand top): the clearance holes measured in
 *     the kit CAD (data/hardware/holes.json, pipeline/base_fixings.py); bolts, sealing washers and nuts as the AEROEX
 *     installation drawings show them (M05SIK-0001-XE, M05SIK-0005-XG, M05SIK-0004-XF sheet 2; the Offset Pedestal and
 *     the stands as agreed with AEROEX). Nothing that is not on a drawing is drawn: it is listed as "to be confirmed".
 *   stage 4 "Mist-Fit 550" — unit to tray, the same on all six bases (their trays have the same 8 flange slots,
 *     measured): 8 hex flange bolts 1/4-20 × 3/4 (ERP CS-640, confirmed by AEROEX) with bonded sealing washers (per the
 *     drawings), through the slots into the unit's 8 clip nuts.
 *
 * Positions are computed from measured data only (slot axes, clip-nut holes, hole centres and sheet stacks).
 */
export const HW = Object.freeze({ start: 3.8, baseStart: 4.0 });
const STAGE_OF = { base: 2, unit: 3 };

export class HardwareAnimation {
  constructor({ product, resolveUrl = (p) => p }) {
    this.product = product; this.resolveUrl = resolveUrl;
    this.data = new Map();                                    // mounting -> hardware json (or null)
    this.kit = new FastenerKit({ resolveUrl });
    this.built = null;                                        // { mounting, base, seqs: { base, unit }, data, nuts }
    this.plans = new Map();                                   // checked tool choices and paths per mounting and joint
  }

  async load(mounting) {
    if (!this.data.has(mounting)) {
      this.data.set(mounting, fetch(this.resolveUrl(`data/hardware/${mounting}.json`)).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    }
    return this.data.get(mounting);
  }

  /** Load the fastener and tool models (the unit must be in the scene: the bolt and washer are its CAD parts). */
  async prepareKit() { const u = this.product.slots.product.object; return u ? this.kit.load(u) : null; }

  seq(stage) { const B = this.built; if (!B) return null; return stage === 2 ? B.seqs.base : stage === 3 ? B.seqs.unit : null; }
  start(stage) { return stage === 2 ? HW.baseStart : HW.start; }
  /** Length of the fastening part of a stage (0 without one). */
  durationOf(stage) { const s = this.seq(stage); return s ? s.duration : 0; }

  /**
   * Build both joints for the mounting on screen. The scene must be in its installed pose (InstallationView calls
   * this after putting it there): tool access and travel paths are checked against the machine, base and unit.
   * `seated` = { base0, unit0 }: base and unit positions of the product layout (the unit seated on the base).
   * Asynchronous: the scene is captured synchronously (before this returns its promise), then the tool poses and
   * paths are checked in short slices so the page stays responsive. Resolves to the built joints, or null when another
   * build or a dispose() took over meanwhile.
   */
  build(mounting, d, baseManifest, seated, fixings, opts = {}) {
    const b = this.product.slots.base.object;
    if (this.built && this.built.mounting === mounting && this.built.base === b) return Promise.resolve(this.built);
    if (this.building && this.building.mounting === mounting && this.building.base === b) return this.building.promise;   // already being checked
    this.dispose();
    const job = { mounting, base: b };
    job.promise = this.buildNow(mounting, d, baseManifest, seated, fixings, opts).finally(() => { if (this.building === job) this.building = null; });
    this.building = job;
    return job.promise;
  }

  async buildNow(mounting, d, baseManifest, seated, fixings, { machine, onProgress = null } = {}) {
    const b = this.product.slots.base.object, u = this.product.slots.product.object;
    const gen = this.gen;
    if (!d || !b || !u || !baseManifest || !seated || !seated.base0 || !seated.unit0 || !this.kit.bolt) return null;
    const K = this.kit, ops = Object.fromEntries(d.operations.map((o) => [o.id, o]));
    b.updateMatrixWorld(true);
    const specs = {}, cache = new Map();                     // world triangles of the scene, computed once for both joints
    // the unit's parts inside its body shell can never meet a tool outside it: left out of the collision checks
    const shell = u.getObjectByName('n2');
    if (shell) {
      u.updateMatrixWorld(true);
      const inner = new THREE.Box3().setFromObject(shell).expandByScalar(-0.004);
      u.traverse((m) => { if (m.isMesh && m !== shell && !shell.getObjectById(m.id)) m.userData.enclosed = inner.containsBox(new THREE.Box3().setFromObject(m)); });
    }
    // the installed pose, captured now: the checks below run against this snapshot while the view shows any stage
    const frozen = new Map([machine, b, u].filter(Boolean).map((r) => [r, freezeObstacles(r)]));
    b.updateMatrixWorld(true); const toWorld = b.matrixWorld.clone();      // the base in that pose (the joints' parent)
    // ---- unit to tray: the bolt line through each clip-nut hole along its slot's axis; bearing on the flange's outer face
    {
      const rel = new THREE.Matrix4().compose(seated.unit0.clone().sub(seated.base0), u.quaternion, new THREE.Vector3(1, 1, 1));
      const holes = fixings.map((f) => new THREE.Vector3(...f).applyMatrix4(rel));
      const half = baseManifest.seat.insideHalfWidth + d.flange.thicknessM;
      const list = baseManifest.seat.slots.map((s) => {
        const c = new THREE.Vector3(...s.centre), a = new THREE.Vector3(...s.axis);
        const out = a.clone().multiplyScalar(Math.sign(c.dot(a)) || 1);
        const hole = holes.reduce((best, h) => (h.distanceTo(c) < best.distanceTo(c) ? h : best), holes[0]);
        return { seat: hole.clone().addScaledVector(out, half - hole.dot(out)), out };
      });
      // sides in the order front (+z), right (+x), back (-z), left (-x)
      const order = [[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0]].flatMap((n) => list.filter((x) => x.out.dot(new THREE.Vector3(...n)) > 0.9));
      const o = ops.unit;
      specs.unit = {
        id: 'unit', title: o.title, parent: b, obstacles: [machine, b, u], frozen, toWorld, cache, plans: this.plans, planKey: `${mounting}:unit`, centre: new THREE.Vector3(0, order[0].seat.y, 0),
        ops: order.map((x) => ({ seat: x.seat.toArray(), axis: x.out.clone().negate().toArray(), washer: o.washer, nut: 'clip' })),
        grid: { centre: new THREE.Vector3(0, order[0].seat.y + 0.1, half + 0.17), along: new THREE.Vector3(1, 0, 0), toward: new THREE.Vector3(0, 0, 1) },
      };
    }
    // ---- base to machine / tray to stand top: holes measured in the kit CAD
    const H = K.holes.mountings[mounting], o = ops.base;
    if (o && H && H.holes.length) {
      // order: around the joint, starting at the front, clockwise seen from above (or top to bottom on a wall)
      const pts = H.holes.map((h) => ({ ...h, p: new THREE.Vector3(...h.bearing) }));
      const c = pts.reduce((a, h) => a.add(h.p), new THREE.Vector3()).divideScalar(pts.length);
      const wall = Math.abs(pts[0].axis[1]) < 0.7;
      pts.sort(wall ? (p, q) => (q.p.y - p.p.y) || (p.p.z - q.p.z) : (p, q) => Math.atan2(p.p.x - c.x, p.p.z - c.z) - Math.atan2(q.p.x - c.x, q.p.z - c.z));
      const bb = new THREE.Box3().setFromObject(b); const bmax = b.worldToLocal(bb.max.clone());
      const front = Math.max(bmax.z, ...pts.map((h) => h.p.z)) + 0.16;
      specs.base = {
        id: 'base', title: o.title, parent: b, obstacles: [machine, b], frozen, toWorld, cache, plans: this.plans, planKey: `${mounting}:base`, centre: c,
        ops: pts.map((h) => ({ seat: h.bearing, axis: h.axis, contact: h.contact, grip: h.gripM, washer: o.washer, nut: o.nut })),
        grid: { centre: new THREE.Vector3(c.x, (wall ? Math.max(...pts.map((h) => h.p.y)) : c.y) + 0.06, front), along: new THREE.Vector3(1, 0, 0), toward: new THREE.Vector3(0, 0, 1) },
      };
    }
    // check both joints (base first: it is installed first), in slices
    const signal = { get aborted() { return gen !== this.owner.gen; }, owner: this };
    const seqs = {}, n = Object.values(specs).reduce((a, sp) => a + sp.ops.length, 0); let before = 0;
    for (const id of ['base', 'unit']) {
      if (!specs[id]) continue;
      const k0 = before;                                             // progress: half a bolt for its tool, half for its path
      seqs[id] = await FastenSequence.create(K, specs[id], { signal, onProgress: onProgress && ((p) => onProgress({ joint: id, done: k0 + p.i + (p.phase === 'path' ? 1 : 0.5), n })) });
      before += specs[id].ops.length;
      if (gen !== this.gen || !seqs[id]) { for (const q of Object.values(seqs)) if (q) q.dispose(); return null; }
    }
    // the unit's clip nuts (highlighted while the unit bolts go in)
    const F = K.fasteners, nuts = [];
    for (const n of F['clip-nut'].model.unitNodes) { const x = u.getObjectByName(n); if (x) x.traverse((m) => { if (m.isMesh && !m.userData.selOverlay) nuts.push(m); }); }
    this.built = { mounting, base: b, data: d, seqs, nuts };
    return this.built;
  }

  /** Panel rows: per joint the bolts, washers, nuts and the tool(s) checked for it; flags for what is not supplied. */
  items() {
    const B = this.built; if (!B) return [];
    const F = this.kit.fasteners, T = this.kit.toolInfo, rows = [];
    for (const op of B.data.operations) {
      const s = B.seqs[op.id]; if (!s) continue;
      const n = s.ops.length, used = [...new Set(s.ops.map((x) => x.tool))];
      const short = op.id === 'unit' ? 'Fastener confirmed by AEROEX; sealing washer per the installation drawings' : B.data.drawing ? `Installation drawing ${B.data.drawing}` : 'No drawing for this kit: as agreed with AEROEX';
      rows.push({ group: op.id, kind: 'title', name: op.title, stage: STAGE_OF[op.id], source: short, detail: [op.source, op.note].filter(Boolean).join(' ') });
      rows.push({ group: op.id, id: `${op.id}:bolt`, role: 'bolt', qty: n, name: F['hex-bolt'].name, part: F['hex-bolt'].part, where: op.where, note: F['hex-bolt'].lengthNote });
      if (op.washer) rows.push({ group: op.id, id: `${op.id}:washer`, role: 'washer', qty: n, name: F['sealing-washer'].name, part: F['sealing-washer'].part, where: op.washer === 'head' ? 'under each bolt head' : 'under each nut' });
      if (op.nut === 'clip' || op.nut === 'clip-nut') rows.push({ group: op.id, id: `${op.id}:nut`, role: 'nut', qty: n, name: F['clip-nut'].name, part: F['clip-nut'].part, where: F['clip-nut'].where });
      else rows.push({ group: op.id, id: `${op.id}:nut`, role: 'nut', qty: n, name: F['hex-nut'].name, part: F['hex-nut'].part, where: op.nut === 'machine' ? 'inside the machine, on each bolt' : 'under the stand top, on each bolt' });
      const nutSide = s.ops.filter((x) => x.side === 'nut').length, hand = s.ops.filter((x) => x.tool === 'hand').length;
      const sock = (side) => (side === 'nut' ? `${this.nutSocketLabel()} socket on the nuts` : `${this.socketLabel()} socket`);
      const toolName = (t) => (t === 'hand' ? 'By hand (no tool access)' : `${T[t].name} \u00b7 ${sock(s.ops.find((x) => x.tool === t).side)}`);
      const where = [
        nutSide ? `${nutSide === n ? 'Every nut' : `${nutSide} nuts`} turned from inside the machine while the bolt head is held (no room for a tool at the heads)` : 'Clear at every bolt (checked in the CAD)',
        hand ? `${hand} bolt${hand > 1 ? 's' : ''} without room for the supplied drill or ratchet: turned by hand in the animation \u2014 to be confirmed by AEROEX` : '',
      ].filter(Boolean).join('. ');
      rows.push({ group: op.id, id: `${op.id}:tool`, role: 'tool', qty: null, name: used.map(toolName).join(' / '), where, tools: used, flagged: hand > 0 });
    }
    for (const f of B.data.flags || []) rows.push({ group: 'flag', kind: 'flag', name: f.title, where: f.text });
    return rows;
  }

  socketLabel() { const af = this.kit.bolt ? this.kit.bolt.afMm : 9.44; return Math.abs(af - 9.525) < 0.3 ? '3/8 in' : `${af.toFixed(1)} mm`; }
  nutSocketLabel() { const af = this.kit.nut ? this.kit.nut.afMm : 11; return Math.abs(af - 11.11) < 0.3 ? '7/16 in' : `${af.toFixed(1)} mm`; }

  /** Tag names (the rows' wording). */
  names(id) {
    const F = this.kit.fasteners, op = this.built.data.operations.find((o) => o.id === id);
    return {
      bolt: F['hex-bolt'].name, boltPart: F['hex-bolt'].part, washer: F['sealing-washer'].name,
      nut: op && (op.nut === 'clip' || op.nut === 'clip-nut') ? F['clip-nut'].name : F['hex-nut'].name,
      nutWhere: op && op.nut === 'machine' ? 'held inside the machine' : op && op.nut === 'below' ? 'under the stand top' : 'on the unit',
      where: op ? op.where : '', drillName: this.kit.toolInfo.drill.name, ratchetName: this.kit.toolInfo.ratchet.name, boltSocket: this.socketLabel(), nutSocket: this.nutSocketLabel(),
    };
  }

  /** Put the hardware where it is at (stage, t). Returns the panel state of the stage's joint. */
  poseAt(stage, t) {
    const B = this.built; if (!B) return null;
    const pulse = 0.5 + 0.5 * Math.sin(t * 6);
    let state = null;
    for (const [id, s] of Object.entries(B.seqs)) {
      if (!s) continue;
      const st = STAGE_OF[id];
      if (stage < st) { s.hide(); continue; }
      const r = s.poseAt(stage === st ? t - this.start(st) : 1e9);
      if (stage === st) state = r;
    }
    const unitActive = stage === 3 && state && (state.phase === 'reveal' || state.active >= 0);
    this.highlightNuts(unitActive ? pulse : 0);
    return state;
  }

  tagsAt(stage, state) {
    const s = this.seq(stage); if (!s || !state) return [];
    return s.tagsAt(state, this.names(s.id));
  }

  highlightNuts(k) {
    const B = this.built; if (!B) return;
    for (const m of B.nuts) {
      if (!m.userData.hwOwn) { m.material = m.material.clone(); m.userData.hwOwn = true; }
      m.material.emissive.setRGB(0.05 * k, 0.25 * k, 0.6 * k);
    }
  }

  /** Camera pose that follows the fastening (null outside it). */
  cameraPose(stage, t, opts) {
    const s = this.seq(stage); if (!s) return null;
    const lt = t - this.start(stage); if (lt < -0.4) return null;
    return s.cameraPose(lt, opts);
  }

  /** World box of a panel item, for its "show" action. */
  boxOf(id) {
    const B = this.built; if (!B) return null;
    const [op, role] = id.split(':'); const s = B.seqs[op]; if (!s) return null;
    if (op === 'unit' && role === 'nut') { const b = new THREE.Box3(); for (const m of B.nuts) b.expandByObject(m); return b; }
    return s.box(role === 'tool' ? 'all' : role);
  }

  /** Selection resolver: bolts, washers and nuts of the installation. */
  resolvePick(mesh) {
    const B = this.built; if (!B || !mesh.userData.hardware || !mesh.userData.seq) return null;
    const F = this.kit.fasteners, role = mesh.userData.hardware, op = B.data.operations.find((o) => o.id === mesh.userData.seq);
    const name = role === 'bolt' ? F['hex-bolt'].name : role === 'washer' ? F['sealing-washer'].name : F['hex-nut'].name;
    return { key: `hw:${mesh.userData.seq}:${role}`, target: mesh.parent, title: name, sub: op ? op.title : '' };
  }

  hide() { const B = this.built; if (!B) return; for (const s of Object.values(B.seqs)) if (s) s.hide(); this.highlightNuts(0); }

  dispose() {
    this.gen = (this.gen || 0) + 1; this.building = null;            // a build still being checked stops
    const B = this.built; if (!B) return;
    for (const s of Object.values(B.seqs)) if (s) s.dispose();
    this.highlightNuts(0);
    this.built = null;
  }
}
