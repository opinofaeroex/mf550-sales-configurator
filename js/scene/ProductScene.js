import * as THREE from 'three';
import { ASSETS, mountingOf, HEPA, HEPA_TITLE } from '../config/catalog.js';

const SLOTS = ['base', 'product', 'hepa', 'carbon', 'prefilter'];   // prefilter: no CAD yet (stays empty)

/**
 * The configured product in the 3D view: one assembly group with four slots — mounting base, Mist-Fit 550, HEPA filter,
 * Carbon Filter Unit. `apply(view)` changes only the slots whose asset changed, so every slot holds at most one object
 * and nothing is ever duplicated. A slot whose asset is pending stays empty: no stand-in geometry is drawn.
 * HEPA filter: the selected filter's own model (95 % or 99 %) in the unit's HEPA seat; the HEPA filter that is part of
 * the unit CAD (ASSETS.mf550.hepaNode) is hidden, so there is always exactly one filter in the unit.
 * Camera: a filter change never moves it; a mounting change re-frames the new assembly (a Floor Stand is 2.2 m tall, a
 * Standard base 0.7 m) from the direction the user is looking.
 */
export class ProductScene {
  constructor(viewer, library) {
    this.viewer = viewer; this.library = library;
    this.root = new THREE.Group(); this.root.name = 'product-assembly';
    viewer.content.add(this.root);
    this.slots = Object.fromEntries(SLOTS.map((s) => [s, { assetId: null, object: null }]));
    this.seq = 0; this.framed = false;
    this.ready = Promise.resolve();
    this.names = null;             // data/components/mf550.json (verified part names), set by the app
    this.view = null;
    // the impeller turns all the time (display speed; one animation for the scene, never restarted by a change)
    this.impeller = null; this.impellerRps = 1.0; this.impellerOn = true;
    viewer.animators.add((dt) => this.tickImpeller(dt));
  }

  /**
   * The unit's impeller: its turning parts (blades, shroud, back plate; ASSETS.mf550.impeller) go into one pivot on the
   * impeller axis — the unit's vertical (CAD Y) through the centre of the back plate, measured from its geometry. The
   * motor and the inlet bellmouth stay. Sense: a backward-curved blade's tip trails its root, measured on the 8 blades.
   */
  setupImpeller(u) {
    const R = ASSETS.mf550.impeller, hub = u.getObjectByName(R.assembly);
    const rotor = R.rotor.map((n) => u.getObjectByName(n));
    if (!hub || rotor.some((o) => !o)) { this.impeller = null; return; }
    u.updateMatrixWorld(true);
    const toUnit = new THREE.Matrix4().copy(u.matrixWorld).invert(), toHub = new THREE.Matrix4().copy(hub.matrixWorld).invert();
    const boxIn = (o, inv) => { const b = new THREE.Box3(); o.traverse((m) => { if (m.isMesh) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); b.union(m.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld))); } }); return b; };
    const cU = boxIn(u.getObjectByName(R.centre), toUnit).getCenter(new THREE.Vector3());   // unit (CAD) frame
    // sense from the blades (unit frame): angle of the vertex nearest the axis (root) and farthest (tip)
    let sum = 0; const v = new THREE.Vector3();
    for (const n of R.blades) {
      let rMin = Infinity, rMax = -1, aIn = 0, aOut = 0;
      u.getObjectByName(n).traverse((m) => {
        if (!m.isMesh) return; const M = new THREE.Matrix4().multiplyMatrices(toUnit, m.matrixWorld), pa = m.geometry.attributes.position;
        for (let i = 0; i < pa.count; i++) {
          v.fromBufferAttribute(pa, i).applyMatrix4(M); const dx = v.x - cU.x, dz = v.z - cU.z, r = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
          if (r < rMin) { rMin = r; aIn = a; } if (r > rMax) { rMax = r; aOut = a; }
        }
      });
      let d = aOut - aIn; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; sum += d;
    }
    // tips behind roots in +atan2(z, x) means the wheel turns that way, i.e. negative about +Y (right-hand rule)
    const sense = sum < 0 ? -1 : 1;
    const pivot = new THREE.Group(); pivot.name = 'impeller-rotor';
    const axisHub = new THREE.Vector3(0, 1, 0).transformDirection(new THREE.Matrix4().multiplyMatrices(toHub, u.matrixWorld)).normalize();
    pivot.position.copy(cU.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toHub, u.matrixWorld)));
    hub.add(pivot); pivot.updateMatrixWorld(true);
    for (const o of rotor) pivot.attach(o);
    this.impeller = { u, hub, pivot, axis: axisHub, sense, centre: cU.toArray(), angle: 0, rotor, bladeCurve: sum / R.blades.length };
  }

  /** Turn the impeller to `angle` (rad, positive = its turning sense). */
  setImpellerAngle(angle) {
    const I = this.impeller; if (!I) return;
    I.angle = angle; I.pivot.quaternion.setFromAxisAngle(I.axis, I.sense * angle); I.pivot.updateMatrixWorld(true);
  }

  /** One frame of the impeller; draws a frame only when the inside of the unit can be seen. */
  tickImpeller(dt) {
    const I = this.impeller; if (!I || !this.impellerOn || !I.u.parent) return false;
    this.setImpellerAngle((I.angle + dt * this.impellerRps * 2 * Math.PI) % (2 * Math.PI));
    return this.impellerExposed();
  }

  /** The inside of the unit is visible: shell see-through (filter view, filtration X-ray or section) or the door off. */
  impellerExposed() {
    const I = this.impeller, u = I.u; if (!u.visible) return false;
    if (this.filterView) return true;
    const now = performance.now(); if (this.exposedAt && now - this.exposedAt.t < 250) return this.exposedAt.v;   // checked 4× a second
    let v = false;
    const shell = u.getObjectByName('n2');
    if (shell) shell.traverse((m) => { if (!v && m.isMesh) { const mat = m.material; v = (mat.transparent && mat.opacity < 0.99) || !!(mat.clippingPlanes && mat.clippingPlanes.length); } });
    const door = u.getObjectByName('n157');
    if (!v && door) { if (!this.doorPos) this.doorPos = door.position.clone(); v = door.position.distanceTo(this.doorPos) > 0.002; }
    this.exposedAt = { t: now, v };
    return v;
  }

  /** Bring the scene to the configuration `view` (from catalog.resolve). Resolves once the scene matches it. */
  apply(view) {
    const seq = ++this.seq; this.view = view;
    this.ready = (async () => {
      let baseChanged = false;
      for (const s of SLOTS) {
        const want = view.slots[s] && view.slots[s].status === 'available' ? view.slots[s].id : null;
        const slot = this.slots[s];
        if (slot.assetId === want) continue;
        const obj = want ? await this.library.instance(want) : null;
        if (seq !== this.seq) return;                          // a newer selection arrived while loading: it wins
        if (slot.object) slot.object.removeFromParent();       // shared buffers stay cached in the library
        slot.assetId = want; slot.object = obj;
        if (obj) {
          obj.name = `slot:${s}`;
          if (s === 'product') { this.doorPos = null; this.setupImpeller(obj); }
          // a filter authored in the unit CAD frame is a child of the unit: it takes the unit's place, turn, motion
          // (installation view) and visibility, and is never left behind
          if (ASSETS[want].frame === 'unit' && this.slots.product.object) this.slots.product.object.add(obj); else this.root.add(obj);
        }
        if (s === 'base') baseChanged = true;
      }
      this.layout({ reframe: baseChanged });
      const hepa = view.selection.hepa;
      if (this.lastHepa && this.lastHepa !== hepa) this.highlight();   // show which filter the option is
      this.lastHepa = hepa;
      if (this.filterView) this.setFilterView(true);
      this.viewer.requestRender();
    })();
    return this.ready;
  }

  /**
   * Place the slots. Base: lowest point on the floor (its GLB origin is its seat). Product: its seat — the centre of
   * its 8 bottom clip nuts, on the underside of the Unit Body (catalog ASSETS.mf550.frame) — on the base's seat, front
   * towards the viewer. Both seats are measured from the CAD, so the unit's clip nuts line up with the tray's flange
   * slots (checked by the tests). Without a base the unit stands on the floor.
   */
  layout({ reframe = false } = {}) {
    const p = this.slots.product.object, b = this.slots.base.object;
    const seat = new THREE.Vector3();
    if (b) {
      b.position.set(0, 0, 0); this.root.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(b);                // world box; the root is only ever translated
      b.position.set(0, -(bb.min.y - this.root.position.y), 0);
      seat.copy(b.position);
    }
    if (p) {
      const f = ASSETS.mf550.frame;
      p.rotation.set(0, -Math.PI / 2, 0);                        // CAD front (+X) towards the viewer (+Z)
      const cadSeat = new THREE.Vector3(f.seat[0], f.bottomY, f.seat[1]).applyEuler(p.rotation);
      p.position.copy(seat).sub(cadSeat);
      const own = p.getObjectByName(ASSETS.mf550.hepaNode);        // the unit CAD's own HEPA filter: hidden while the
      if (own) own.visible = !this.slots.hepa.object;             // selected filter's model is shown
      // Carbon Filter Unit: its HEPA housing gasket on the top face of the selected HEPA filter, centred on it; the
      // filter clamp (bar, bolts, nuts, knobs) is not drawn while it is there
      const c = this.slots.carbon.object, cs = this.carbonSeat();
      if (c && cs) c.position.copy(cs);
      for (const n of ASSETS.mf550.clampNodes) { const o = p.getObjectByName(n); if (o) o.visible = !c; }
    }
    this.root.updateMatrixWorld(true);
    // where the layout put them (the installation view moves them per stage and adds its offsets to these)
    this.layoutPos = { base: b ? b.position.clone() : null, unit: p ? p.position.clone() : null, baseObj: b, unitObj: p };
    if (this.installMode) { if (this.onLayout) this.onLayout(); return; }   // the installation view places the group
    const box = new THREE.Box3().setFromObject(this.root);
    if (box.isEmpty()) return;
    this.viewer.fitStage(box);
    if (!this.framed) { this.viewer.frameBox(box, { animate: false }); this.framed = true; }
    else if (reframe) this.viewer.frameBox(box, { animate: true, keepDirection: true });
    else this.viewer.frameBox(box, { move: false });                 // a filter change (the carbon unit is 30 cm tall) keeps the
                                                                      // camera, and Reset view frames the whole unit again
  }

  /** Where the Carbon Filter Unit's origin (gasket face centre) goes for the selected HEPA filter (unit CAD frame). */
  carbonSeat() {
    const c = this.slots.carbon.object, h = this.view && this.view.selection.hepa;
    const seats = c && (c.userData.seats || (c.children[0] && c.children[0].userData.seats));
    return seats && seats[h] ? new THREE.Vector3(...seats[h]) : null;
  }

  /** The unit's meshes under the given GLB node names (parts that are in the unit CAD, e.g. the HEPA element). */
  partMeshes(names) {
    const p = this.slots.product.object, out = []; if (!p) return out;
    for (const n of names) { const o = p.getObjectByName(n); if (o) o.traverse((m) => { if (m.isMesh && !m.userData.selOverlay) out.push(m); }); }
    return out;
  }

  /** Briefly light up the HEPA filter's pleated element (when its option changes). */
  highlight({ ms = 1800 } = {}) {
    const o = this.slots.hepa.object; if (!o) return;
    const meshes = []; o.traverse((m) => { if (m.isMesh && !m.userData.selOverlay && (m.name === 'element' || m.parent.name === 'element')) meshes.push(m); });
    if (!meshes.length) return;
    for (const m of meshes) if (!m.userData.ownMaterial) { m.material = m.material.clone(); m.userData.ownMaterial = true; }
    const t0 = performance.now(), id = (this.hlId = (this.hlId || 0) + 1);
    this.highlights = (this.highlights || 0) + 1;
    const step = (now) => {
      if (id !== this.hlId) return;
      const u = Math.min(1, (now - t0) / ms), k = Math.sin(u * Math.PI) ** 2;
      for (const m of meshes) { m.material.emissive.setRGB(0.18 * k, 0.5 * k, 1.0 * k); }
      this.viewer.requestRender();
      if (u < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** Filter view: the unit's shell goes translucent so the HEPA filter (a separate model, solid) is seen in its seat. */
  setFilterView(on) {
    this.filterView = on;
    const p = this.slots.product.object; if (!p) return;
    const xray = (m, opacity) => {
      if (on) {
        if (!m.userData.xray) { m.userData.solid = m.material; m.userData.xray = Object.assign(m.material.clone(), { transparent: true, opacity, depthWrite: false }); }
        m.material = m.userData.xray; m.castShadow = false;
      } else if (m.userData.solid) { m.material = m.userData.solid; m.castShadow = true; }
    };
    const f = this.slots.hepa.object, inFilter = (m) => { for (let o = m; o && o !== p; o = o.parent) if (o === f) return true; return false; };
    p.traverse((m) => { if (m.isMesh && !m.userData.selOverlay && !(f && inFilter(m))) xray(m, 0.14); });
    this.viewer.requestRender();
  }

  /**
   * Selection resolver: what a picked mesh of the configured product is called. The base is named by its mounting
   * (the base on screen is always the selected one); a unit part by its verified name (data/components/mf550.json,
   * from the assembly app); the HEPA filter by the selected option.
   */
  resolvePick(mesh) {
    const v = this.view; if (!v) return null;
    const under = (o, root) => { for (let x = o; x; x = x.parent) if (x === root) return true; return false; };
    const base = this.slots.base.object, unit = this.slots.product.object, carbon = this.slots.carbon.object, hepa = this.slots.hepa.object;
    if (base && under(mesh, base)) {
      const m = mountingOf(v.selection.mounting);
      return { key: `base:${m.id}`, target: base, title: m.label, sub: 'Mounting base' };
    }
    if (hepa && under(mesh, hepa)) {
      const h = HEPA.find((x) => x.id === v.selection.hepa);
      return { key: `hepa:${h.id}`, target: hepa, title: HEPA_TITLE, sub: `${h.label} · ${h.size} · Mist-Fit 550 option` };
    }
    if (carbon && under(mesh, carbon)) return { key: 'carbon', target: carbon, title: 'Carbon Filter Unit', sub: 'Mist-Fit 550 option' };
    if (unit && under(mesh, unit)) {
      for (let o = mesh; o && o !== unit.parent; o = o.parent) {
        const l = this.labelFor(o); if (l) return { key: `part:${o.name}`, target: o, ...l };
      }
      return { key: 'product', target: unit, title: 'Mist-Fit 550', sub: '' };
    }
    return null;
  }

  /** Label of a unit node (null if the node has no verified name). */
  labelFor(o) {
    const n = this.names && this.names[o.name]; if (!n) return null;
    // part numbers in a group name (e.g. "Fibre Bed Filter (MF55-F005)") stay off the screen
    const group = n.group ? n.group.replace(/\s*\([A-Z0-9]{2,}-[A-Z0-9-]+\)/g, '').trim() : '';
    return { title: n.name, sub: group ? `${group} · Mist-Fit 550` : 'Mist-Fit 550' };
  }

  /** World positions of the unit's 8 fixing holes (tests: each must sit in a tray flange slot). */
  fixingsWorld() {
    const p = this.slots.product.object; if (!p) return [];
    p.updateMatrixWorld(true);
    return ASSETS.mf550.frame.fixings.map((q) => new THREE.Vector3(...q).applyMatrix4(p.matrixWorld).toArray());
  }

  /** World position of the base's seat (its GLB origin). */
  seatWorld() {
    const b = this.slots.base.object; if (!b) return null;
    b.updateMatrixWorld(true); return new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).toArray();
  }

  /** What the scene holds now (tests, diagnostics). */
  inspect() {
    const assets = []; this.root.traverse((o) => { if (o.userData.assetId) assets.push(o.userData.assetId); });
    return { slots: Object.fromEntries(SLOTS.map((s) => [s, this.slots[s].assetId])), assets, children: this.root.children.length };
  }
}
