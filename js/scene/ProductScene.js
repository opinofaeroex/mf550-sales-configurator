import * as THREE from 'three';
import { ASSETS } from '../config/catalog.js';

const SLOTS = ['base', 'product', 'hepa', 'carbon'];

/**
 * The configured product in the 3D view: one assembly group with four slots — mounting base, Mist-Fit 550, HEPA element,
 * Carbon Filter Unit. `apply(view)` changes only the slots whose asset changed (the camera is not touched), so every
 * slot holds at most one object and nothing is ever duplicated. A slot whose asset is pending stays empty: no stand-in
 * geometry is drawn.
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
      for (const s of SLOTS) {
        const want = view.slots[s] && view.slots[s].status === 'available' ? view.slots[s].id : null;
        const slot = this.slots[s];
        if (slot.assetId === want) continue;
        const obj = want ? await this.library.instance(want) : null;
        if (seq !== this.seq) return;                          // a newer selection arrived while loading: it wins
        if (slot.object) slot.object.removeFromParent();       // shared buffers stay cached in the library
        slot.assetId = want; slot.object = obj;
        if (obj) { obj.name = `slot:${s}`; this.root.add(obj); }
      }
      this.layout();
      this.viewer.requestRender();
    })();
    return this.ready;
  }

  /** Place the slots: the base on the floor, the product on the base's seat (or on the floor while the base is pending). */
  layout() {
    const p = this.slots.product.object, b = this.slots.base.object;
    if (p) {
      const f = ASSETS.mf550.frame;
      p.rotation.set(0, -Math.PI / 2, 0);                        // CAD front (+X) towards the viewer (+Z)
      const seat = b && b.userData.seatY !== undefined ? b.userData.seatY : 0;   // base files will carry their seat height
      p.position.set(0, seat - f.bottomY, 0);
    }
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.root);
    if (box.isEmpty()) return;
    this.viewer.fitStage(box);
    if (!this.framed) { this.viewer.frameBox(box, { animate: false }); this.framed = true; }
  }

  /** What the scene holds now (tests, diagnostics). */
  inspect() {
    const assets = []; this.root.traverse((o) => { if (o.userData.assetId) assets.push(o.userData.assetId); });
    return { slots: Object.fromEntries(SLOTS.map((s) => [s, this.slots[s].assetId])), assets, children: this.root.children.length };
  }
}
