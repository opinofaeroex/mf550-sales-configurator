import * as THREE from 'three';

/**
 * Inside views of the unit (and of the machine in the full process), without touching the models: materials are
 * swapped for view copies and swapped back.
 *
 *   'xray'    — the enclosure (powder-coated panels, door, frame) and the machine turn translucent; the inside — filter
 *               stages, impeller, HEPA filter — stays solid.
 *   'section' — a clipping plane through the middle of the unit removes the front half of the enclosure and of the
 *               filter stages (a cut), so the particles are seen passing through them; impeller and motor stay whole.
 *   'off'     — original materials.
 *
 * Highlights (emissive pulse) of a group of nodes use their own material copies too.
 */
const ENCLOSURE = new Set(['powder']);                           // material classes of the enclosure (Materials.js)
const CUT_NODES = ['n29', 'n66'];                                // filter stages: cut in the section view

export class Cutaway {
  constructor({ viewer, product }) {
    this.viewer = viewer; this.product = product; this.mode = 'off'; this.touched = new Set();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
    this.hl = new Map();                                          // mesh -> { mat, k }
  }

  /** Swap a mesh's material for a view copy (kept until reset). */
  own(m) {
    if (!m.userData.cutOrig) { m.userData.cutOrig = m.material; m.material = m.material.clone(); this.touched.add(m); }
    return m.material;
  }

  set(mode, { machine = null } = {}) {
    this.reset({ keepHighlights: true });
    this.mode = mode; if (mode === 'off') { this.viewer.requestRender(); return; }
    const u = this.product.slots.product.object, h = this.product.slots.hepa.object; if (!u) return;
    u.updateMatrixWorld(true);
    // cut plane through the unit's centre, facing the unit's front (CAD +X): the front half is removed
    const box = new THREE.Box3().setFromObject(u), c = box.getCenter(new THREE.Vector3());
    const front = new THREE.Vector3(1, 0, 0).applyQuaternion(u.getWorldQuaternion(new THREE.Quaternion())).normalize();
    this.plane.setFromNormalAndCoplanarPoint(front.clone().negate(), c);
    const under = (m, names) => { for (let o = m; o && o !== u; o = o.parent) if (names.includes(o.name)) return true; return false; };
    const inHepa = (m) => { for (let o = m; o; o = o.parent) if (o === h) return true; return false; };
    u.traverse((m) => {
      if (!m.isMesh || m.userData.selOverlay || inHepa(m)) return;
      const enclosure = ENCLOSURE.has(m.userData.surfClass);
      // x-ray: the enclosure almost clear; the filter stages and the impeller see-through, so the particles in them show
      if (mode === 'xray') Object.assign(this.own(m), { transparent: true, opacity: enclosure ? 0.08 : under(m, CUT_NODES) ? 0.32 : 0.55, depthWrite: false });
      if (mode === 'section' && (enclosure || under(m, CUT_NODES))) Object.assign(this.own(m), { clippingPlanes: [this.plane], side: THREE.DoubleSide });
    });
    const part = (m, names) => { for (let o = m; o && o !== h; o = o.parent) if (names.includes(o.name)) return true; return false; };
    if (h && mode === 'xray') h.traverse((m) => { if (m.isMesh && part(m, ['housing', 'element'])) Object.assign(this.own(m), { transparent: true, opacity: part(m, ['element']) ? 0.4 : 0.3, depthWrite: false }); });
    if (h && mode === 'section') h.traverse((m) => { if (m.isMesh && part(m, ['housing', 'element', 'rivets'])) Object.assign(this.own(m), { clippingPlanes: [this.plane], side: THREE.DoubleSide }); });
    // the Carbon Filter Unit (child of the unit): see-through in X-ray, cut in Section, so the air in its canisters shows
    const cb = this.product.slots.carbon.object;
    if (cb && mode === 'xray') cb.traverse((m) => { if (m.isMesh && !m.userData.selOverlay) Object.assign(this.own(m), { transparent: true, opacity: 0.28, depthWrite: false }); });
    if (cb && mode === 'section') cb.traverse((m) => { if (m.isMesh && !m.userData.selOverlay) Object.assign(this.own(m), { clippingPlanes: [this.plane], side: THREE.DoubleSide }); });
    if (machine) {
      machine.traverse((m) => { if (m.isMesh && !m.userData.selOverlay) Object.assign(this.own(m), { transparent: true, opacity: 0.12, depthWrite: false }); });
    }
    this.viewer.requestRender();
  }

  /** Light up the meshes under the given nodes of the unit (or whole objects) with strength k (0 = off). */
  highlight(targets, k) {
    const u = this.product.slots.product.object; if (!u) return;
    const meshes = [];
    for (const t of targets) {
      const o = typeof t === 'string' ? u.getObjectByName(t) : t; if (!o) continue;
      o.traverse((m) => { if (m.isMesh && !m.userData.selOverlay) meshes.push(m); });
    }
    for (const [m, e] of this.hl) if (!meshes.includes(m)) { e.mat.emissive.setRGB(0, 0, 0); this.hl.delete(m); }
    for (const m of meshes) {
      const mat = this.own(m);
      if (!mat.emissive) continue;
      mat.emissive.setRGB(0.04 * k, 0.22 * k, 0.55 * k); this.hl.set(m, { mat, k });
    }
    this.viewer.requestRender();
  }

  /** Every view copy back to the original material. */
  reset({ keepHighlights = false } = {}) {
    for (const m of this.touched) { if (m.userData.cutOrig) { m.material.dispose(); m.material = m.userData.cutOrig; delete m.userData.cutOrig; } }
    this.touched.clear(); this.hl.clear(); void keepHighlights;
    this.mode = 'off';
    this.viewer.requestRender();
  }
}
