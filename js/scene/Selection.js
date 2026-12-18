import * as THREE from 'three';

/**
 * Component identification: click or tap an object in the 3D view to highlight it and name it.
 * One instance per Viewer, shared by the configurator and the installation view (each adds a resolver).
 *
 *   resolver(mesh) -> { key, target: Object3D, title, sub? } | null
 *     the first resolver that knows the mesh decides what is selected (a whole base, the CNC machine, one unit part).
 *
 * Behaviour: a click / tap (not a drag) selects; the target gets an electric-blue highlight and a label with a leader
 * to the point that was clicked; the label follows the object while the camera or the object moves (re-projected on
 * every rendered frame); another click replaces it; a click on empty space clears it. Hidden objects, and objects whose
 * material is mostly transparent (the filter view's shell), are not picked — a transparent shell lets the click through.
 */
const HIGHLIGHT = new THREE.MeshBasicMaterial({
  color: 0x2f8cff, transparent: true, opacity: 0.42, depthWrite: false,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
});
const noRaycast = () => {};

/** Is the object (and every parent) visible? */
export function shown(o) { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; }

export class Selection {
  constructor(viewer, layer) {
    this.viewer = viewer; this.layer = layer;
    this.resolvers = [];
    this.current = null;           // { key, target, title, sub, anchorLocal, overlays }
    this.enabled = true;
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.listeners = new Set();
    this.picks = 0;

    this.el = document.createElement('div');
    this.el.className = 'sel-callout'; this.el.hidden = true;
    this.el.innerHTML = '<div class="sel-line"></div><div class="sel-dot"></div><div class="sel-label" role="status" aria-live="polite"><b class="sel-title"></b><small class="sel-sub"></small></div>';
    this.line = this.el.querySelector('.sel-line'); this.dot = this.el.querySelector('.sel-dot');
    this.label = this.el.querySelector('.sel-label'); this.titleEl = this.el.querySelector('.sel-title'); this.subEl = this.el.querySelector('.sel-sub');
    layer.append(this.el);

    // a click is a press and release close together in place and time (a drag rotates the camera instead)
    const canvas = viewer.renderer.domElement; let down = null;
    canvas.addEventListener('pointerdown', (e) => { if (e.isPrimary) down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; });
    canvas.addEventListener('pointerup', (e) => {
      if (!down || e.pointerId !== down.id) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t; down = null;
      if (moved > (e.pointerType === 'touch' ? 12 : 6) || dt > 700 || (e.pointerType === 'mouse' && e.button !== 0)) return;
      this.clickAt(e.clientX, e.clientY);
    });
    canvas.addEventListener('pointercancel', () => { down = null; });
    viewer.afterRender.add(() => this.update());
  }

  addResolver(fn) { this.resolvers.push(fn); return () => { this.resolvers = this.resolvers.filter((f) => f !== fn); }; }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this.state()); }

  /** What is selected (tests, UI). */
  state() {
    const c = this.current;
    return c ? { key: c.key, title: c.title, sub: c.sub || '', highlighted: c.overlays.length } : null;
  }

  /** Select whatever is under a screen point, or clear the selection when nothing selectable is there. */
  clickAt(x, y) {
    if (!this.enabled) return null;
    this.picks++;
    const hit = this.pick(x, y);
    if (hit) this.select(hit); else this.clear();
    return hit;
  }

  pick(x, y) {
    const r = this.viewer.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.viewer.camera);
    const hits = this.raycaster.intersectObject(this.viewer.content, true);
    let seeThrough = null;
    for (const h of hits) {
      const o = h.object;
      if (!o.isMesh || o.userData.selOverlay || !shown(o)) continue;
      const mats = [].concat(o.material);
      const clear = mats.every((m) => m.transparent && m.opacity < 0.5);
      const found = this.resolve(o);
      if (!found) continue;
      if (clear) { seeThrough = seeThrough || { ...found, point: h.point.clone() }; continue; }
      return { ...found, point: h.point.clone() };
    }
    return seeThrough;
  }

  resolve(mesh) {
    for (const fn of this.resolvers) { const r = fn(mesh); if (r) return r; }
    return null;
  }

  select({ key, target, title, sub = '', point }) {
    if (this.current && this.current.target === target) {          // same object: keep the highlight, move the leader
      this.current.anchorLocal = target.worldToLocal(point.clone()); this.current.title = title; this.current.sub = sub;
      this.render(); this.emit(); return;
    }
    this.clear(false);
    const overlays = [];
    target.traverse((m) => {
      if (!m.isMesh || m.userData.selOverlay || !m.visible) return;
      const ov = new THREE.Mesh(m.geometry, HIGHLIGHT);
      ov.userData.selOverlay = true; ov.raycast = noRaycast; ov.renderOrder = 5; ov.castShadow = false; ov.receiveShadow = false;
      ov.name = ''; m.add(ov); overlays.push(ov);
    });
    target.updateMatrixWorld(true);
    this.current = { key, target, title, sub, overlays, anchorLocal: target.worldToLocal(point.clone()) };
    this.render(); this.emit();
  }

  /** Re-label the current selection (e.g. the HEPA grade changed while the element is selected). */
  relabel(fn) {
    if (!this.current) return;
    const r = fn(this.current); if (!r) return;
    Object.assign(this.current, r); this.render(); this.emit();
  }

  clear(notify = true) {
    const c = this.current; this.current = null;
    if (c) for (const ov of c.overlays) ov.removeFromParent();
    this.el.hidden = true;
    this.viewer.requestRender();
    if (notify && c) this.emit();
  }

  render() {
    const c = this.current; if (!c) return;
    this.titleEl.textContent = c.title; this.subEl.textContent = c.sub || ''; this.subEl.hidden = !c.sub;
    this.el.hidden = false; this.viewer.requestRender();
  }

  /** Every rendered frame: follow the object; drop the selection if its object left the scene or was hidden. */
  update() {
    const c = this.current; if (!c) return;
    let root = c.target; while (root.parent) root = root.parent;
    if (root !== this.viewer.scene || !shown(c.target)) { this.clear(); return; }
    const w = this.layer.clientWidth, h = this.layer.clientHeight;
    const p = c.target.localToWorld(c.anchorLocal.clone()).project(this.viewer.camera);
    if (p.z > 1 || p.z < -1) { this.el.style.opacity = '0'; return; }
    this.el.style.opacity = '1';
    const x = (p.x * 0.5 + 0.5) * w, y = (-p.y * 0.5 + 0.5) * h;
    const lw = this.label.offsetWidth || 160, lh = this.label.offsetHeight || 34;
    const side = x > w - lw - 90 ? -1 : 1;                           // label to the right unless it would leave the view
    let lx = side > 0 ? x + 46 : x - 46 - lw, ly = y - 58 - lh / 2;
    lx = Math.max(8, Math.min(w - lw - 8, lx)); ly = Math.max(8, Math.min(h - lh - 8, ly));
    this.dot.style.transform = `translate(${x - 5}px, ${y - 5}px)`;
    this.label.style.transform = `translate(${lx}px, ${ly}px)`;
    const ex = side > 0 ? lx : lx + lw, ey = ly + lh / 2, len = Math.hypot(ex - x, ey - y), ang = Math.atan2(ey - y, ex - x);
    this.line.style.width = `${len}px`;
    this.line.style.transform = `translate(${x}px, ${y}px) rotate(${ang}rad)`;
    c.screen = { x, y };                                             // tests: where the leader points
  }
}
