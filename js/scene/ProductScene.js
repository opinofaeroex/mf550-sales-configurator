import * as THREE from 'three';
import { ASSETS } from '../config/catalog.js';

const SLOTS = ['base', 'product', 'hepa', 'carbon'];

/**
 * The configured product in the 3D view: one assembly group with four slots — mounting base, Mist-Fit 550, HEPA element,
 * Carbon Filter Unit. `apply(view)` changes only the slots whose asset changed, so every slot holds at most one object
 * and nothing is ever duplicated. A slot whose asset is pending stays empty: no stand-in geometry is drawn.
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
  }

  /** Bring the scene to the configuration `view` (from catalog.resolve). Resolves once the scene matches it. */
  apply(view) {
    const seq = ++this.seq;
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
        if (obj) { obj.name = `slot:${s}`; this.root.add(obj); }
        if (s === 'base') baseChanged = true;
      }
      this.layout({ reframe: baseChanged });
      const hepa = view.selection.hepa;
      if (this.lastHepa && this.lastHepa !== hepa) this.highlight(view.slots.hepa);   // show which element the option is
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
    }
    this.root.updateMatrixWorld(true);
    if (this.installMode) { if (this.onLayout) this.onLayout(); return; }   // the installation view places the group
    const box = new THREE.Box3().setFromObject(this.root);
    if (box.isEmpty()) return;
    this.viewer.fitStage(box);
    if (!this.framed) { this.viewer.frameBox(box, { animate: false }); this.framed = true; }
    else if (reframe) this.viewer.frameBox(box, { animate: true, keepDirection: true });
  }

  /** The unit's meshes under the given GLB node names (parts that are in the unit CAD, e.g. the HEPA element). */
  partMeshes(names) {
    const p = this.slots.product.object, out = []; if (!p) return out;
    for (const n of names) { const o = p.getObjectByName(n); if (o) o.traverse((m) => { if (m.isMesh) out.push(m); }); }
    return out;
  }

  /** Briefly light up a part that lives in the unit model (the HEPA element when its option changes). */
  highlight(slot, { ms = 1800 } = {}) {
    if (!slot || slot.status !== 'in-product') return;
    const meshes = this.partMeshes([slot.element]); if (!meshes.length) return;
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

  /** Filter view: the unit's shell goes translucent so the HEPA element (in the unit CAD) is seen in place. */
  setFilterView(on) {
    this.filterView = on;
    const p = this.slots.product.object; if (!p) return;
    const hepa = ASSETS['hepa-95'], keep = new Set(this.partMeshes([hepa.element, 'n65']));   // element + gasket solid
    const housing = new Set(this.partMeshes(hepa.nodes.filter((n) => n !== hepa.element && n !== 'n65')));
    p.traverse((m) => {
      if (!m.isMesh || keep.has(m)) return;
      if (on) {
        if (!m.userData.xray) { m.userData.solid = m.material; m.userData.xray = Object.assign(m.material.clone(), { transparent: true, opacity: housing.has(m) ? 0.32 : 0.14, depthWrite: false }); }
        m.material = m.userData.xray; m.castShadow = false;
      } else if (m.userData.solid) { m.material = m.userData.solid; m.castShadow = true; }
    });
    this.viewer.requestRender();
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
