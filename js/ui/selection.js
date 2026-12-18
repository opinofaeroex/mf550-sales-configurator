import * as THREE from 'three';
import { Selection } from '../scene/Selection.js';

/**
 * Component identification for a page (configurator or customer page): one Selection on the page's viewer, the
 * installation view's resolver first (CNC Machine, hoses), then the product's (base, unit parts, HEPA element).
 * The unit's part names come from data/components/mf550.json (the assembly app's names, pipeline/component_names.py).
 */
export function componentLabels({ viewer, product, install, store, layer, base = '' }) {
  const sel = new Selection(viewer, layer);
  if (install) sel.addResolver((m) => install.resolvePick(m));
  sel.addResolver((m) => product.resolvePick(m));
  fetch(`${base}data/components/mf550.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((d) => { product.names = d.names; })
    .catch((e) => console.error('[labels] component names could not be loaded:', e.message));
  // a new configuration: the HEPA filter or the base may have changed — rename what is selected, move the selection to
  // the newly shown HEPA filter (its model is swapped with the option), or drop it
  if (store) store.subscribe(() => product.ready.then(() => {
    const c = sel.current; if (!c) return;
    if (c.key.startsWith('hepa:')) {
      const o = product.slots.hepa.object;
      if (!o) { sel.clear(); return; }
      if (o === c.target) return;
      let mesh = null; o.traverse((m) => { if (!mesh && m.isMesh && !m.userData.selOverlay) mesh = m; });
      const r = mesh && product.resolvePick(mesh); if (!r) { sel.clear(); return; }
      o.updateMatrixWorld(true);
      const point = new THREE.Box3().setFromObject(o).clampPoint(c.target.localToWorld(c.anchorLocal.clone()), new THREE.Vector3());
      sel.select({ ...r, point });
      return;
    }
    sel.relabel((x) => (x.key.startsWith('part:') ? product.labelFor(x.target) : null));
  }));
  return sel;
}
