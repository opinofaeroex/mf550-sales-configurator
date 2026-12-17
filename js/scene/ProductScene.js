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
      b.position.set(0, 0, 0); b.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(b);
      b.position.set(0, -bb.min.y, 0);
      seat.copy(b.position);
    }
    if (p) {
      const f = ASSETS.mf550.frame;
      p.rotation.set(0, -Math.PI / 2, 0);                        // CAD front (+X) towards the viewer (+Z)
      const cadSeat = new THREE.Vector3(f.seat[0], f.bottomY, f.seat[1]).applyEuler(p.rotation);
      p.position.copy(seat).sub(cadSeat);
    }
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.root);
    if (box.isEmpty()) return;
    this.viewer.fitStage(box);
    if (!this.framed) { this.viewer.frameBox(box, { animate: false }); this.framed = true; }
    else if (reframe) this.viewer.frameBox(box, { animate: true, keepDirection: true });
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
