import * as THREE from 'three';

/**
 * Hotspots on the unit, as on the AEROEX Mist-Fit product page (aeroex.com): a lock button on the access door and
 * "+" buttons on the filter stages; "+" brings the stage out and shows its description with a leader line, "−" puts
 * it back. Buttons fade when the unit hides them (the camera looks at the other side).
 *
 * The movements use the unit CAD as it is — no hinge or part is invented:
 *   access door  — held by 4 hex flange bolts with bonded washers (CAD n204–n211): the bolts back out, the door comes
 *                  off forwards and is laid down in front of the unit;
 *   stage 1 / 2  — the filter drawers (n29, n66) slide out of the door opening, forwards along their tracks; while a
 *                  drawer is out, the access door (laid down in front) and the door frame (n158, the plate in front of the
 *                  drawers) are hidden so the drawer and the inside are in clear view — shown again when both are back;
 *   HEPA filter  — the filter clamp with its knobs, bolts and nuts lifts, then the selected HEPA filter lifts out.
 * Product view only (closed in the installation and filtration views).
 */
const DOOR = ['n157'], FRAME = ['n158'], DOOR_HW = ['n204', 'n205', 'n206', 'n207', 'n208', 'n209', 'n210', 'n211'];
const CLAMP = ['n165', 'n102', 'n103', 'n98', 'n100', 'n99', 'n101'];
const TEXT = {
  stage1: { title: 'Filter Stage 1 \u00b7 Mechanical Element', text: 'Separates up to 90% of coolant and oil mist and swarf, draining fluid back to the sump through smooth metal surfaces.' },
  stage2: { title: 'Filter Stage 2 \u00b7 Demister Element', text: 'Supports the first stage, removing up to 95% of mist and swarf with washable filters.' },
};
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

export class Hotspots {
  constructor({ viewer, product, store, layer, hepaText }) {
    Object.assign(this, { viewer, product, store, layer, hepaText });
    this.state = { door: 0, stage1: 0, stage2: 0, hepa: 0 };      // 0 closed … 1 open (animated)
    this.target = { door: 0, stage1: 0, stage2: 0, hepa: 0 };
    this.enabled = true; this.orig = new Map(); this.buttons = {}; this.raycaster = new THREE.Raycaster();
    for (const id of ['door', 'stage1', 'stage2', 'hepa']) {
      const b = document.createElement('button'); b.type = 'button'; b.className = `hs hs-${id === 'door' ? 'lock' : 'plus'}`; b.dataset.hs = id;
      b.setAttribute('aria-label', id === 'door' ? 'Open the access door' : `Show ${id === 'hepa' ? 'the HEPA filter' : `filter stage ${id.slice(-1)}`}`);
      b.addEventListener('click', (e) => { e.stopPropagation(); this.toggle(id); });
      layer.append(b); this.buttons[id] = b;
    }
    this.panel = document.createElement('div'); this.panel.className = 'hs-panel'; this.panel.hidden = true;
    this.panel.innerHTML = '<i class="hs-line"></i><div class="hs-box"><b></b><p></p></div>';
    layer.append(this.panel);
    viewer.afterRender.add(() => this.update());
    store.subscribe(() => { this.reset(); });
  }

  setEnabled(on) {
    if (this.enabled === on && this.layer.hidden === !on) return;   // called on every view change: only a real change redraws
    this.enabled = on; if (!on) this.reset(); this.layer.hidden = !on; this.viewer.requestRender();
  }

  /** Which unit parts the hotspots have hidden now (tests). */
  hiddenParts() { return [...this.nodes(DOOR), ...this.nodes(FRAME)].filter((o) => !o.visible).map((o) => o.name); }

  /** Open / close one hotspot (the stages need the door open; opening one stage closes the other). */
  toggle(id) {
    const open = this.target[id] < 0.5;
    if (id === 'door' && !open) { this.target.stage1 = this.target.stage2 = 0; }
    if ((id === 'stage1' || id === 'stage2') && open) { this.target.door = 1; this.target[id === 'stage1' ? 'stage2' : 'stage1'] = 0; }
    this.target[id] = open ? 1 : 0;
    this.focus = open && id !== 'door' ? id : this.focus === id ? null : this.focus;
    this.animate();
  }

  reset() {
    for (const k of Object.keys(this.target)) this.target[k] = this.state[k] = 0;
    this.focus = null; this.apply();
  }

  animate() {
    const id = (this.loop = (this.loop || 0) + 1); let last = performance.now();
    const tick = (now) => {
      if (id !== this.loop) return;
      const dt = Math.min(0.25, (now - last) / 1000); last = now; let moving = false;
      for (const k of Object.keys(this.state)) {
        const d = this.target[k] - this.state[k]; if (Math.abs(d) < 1e-3) { this.state[k] = this.target[k]; continue; }
        // the door waits for the stages to go back in before it closes
        if (k === 'door' && d < 0 && (this.state.stage1 > 0.01 || this.state.stage2 > 0.01)) { moving = true; continue; }
        if ((k === 'stage1' || k === 'stage2') && d > 0 && this.state.door < 0.99) { moving = true; continue; }
        this.state[k] += Math.sign(d) * Math.min(Math.abs(d), dt / (k === 'door' ? 1.6 : 1.1)); moving = true;
      }
      this.apply();
      if (moving) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  nodes(names) { const u = this.product.slots.product.object; return u ? names.map((n) => u.getObjectByName(n)).filter(Boolean) : []; }
  base(o) { if (!this.orig.has(o)) this.orig.set(o, { p: o.position.clone(), q: o.quaternion.clone() }); return this.orig.get(o); }

  /** Put the parts where the hotspot states say (unit CAD frame: +X front, +Y up). */
  apply() {
    const u = this.product.slots.product.object; if (!u) return;
    // door: bolts back out (0–0.35), door forwards 6 cm (0.35–0.6), then laid down in front, turned about its lower edge
    const s = this.state.door;
    const back = ease(clamp01(s / 0.35)) * 0.03, fwd = ease(clamp01((s - 0.35) / 0.25)) * 0.06, lay = ease(clamp01((s - 0.6) / 0.4));
    const door = this.nodes(DOOR)[0];
    const hinge = new THREE.Vector3(0.0098, -0.2837, 0);                 // lower outer edge of the door (CAD n157 box)
    const R = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -lay * Math.PI / 2);
    const move = (o, extra) => {
      const b = this.base(o);
      const p = b.p.clone().add(extra).sub(hinge).applyQuaternion(R).add(hinge).add(new THREE.Vector3(fwd + lay * 0.03, -lay * 0.03, 0));
      o.position.copy(p); o.quaternion.copy(R).multiply(b.q);
    };
    if (door) move(door, new THREE.Vector3());
    // a filter drawer out (or coming out): the door and the door frame are put out of the way (hidden), so nothing stands
    // in front of the drawers; back when both drawers are in
    const drawerOut = Math.max(this.state.stage1, this.state.stage2, this.target.stage1, this.target.stage2) > 0.001;
    for (const o of [...this.nodes(DOOR), ...this.nodes(FRAME)]) o.visible = !drawerOut;
    // the 4 bolts and washers back out of the clip nuts, then are set aside (hidden) before the door comes off
    for (const o of this.nodes(DOOR_HW)) { const b = this.base(o); o.position.copy(b.p).add(new THREE.Vector3(back, 0, 0)); o.quaternion.copy(b.q); o.visible = s < 0.38; }
    // drawers slide out forwards
    for (const [k, n] of [['stage1', 'n29'], ['stage2', 'n66']]) {
      const o = this.nodes([n])[0]; if (!o) continue;
      const b = this.base(o); o.position.copy(b.p).add(new THREE.Vector3(ease(this.state[k]) * 0.3, 0, 0));
    }
    // HEPA: clamp up 7 cm (first 40 %), then the filter up 26 cm
    const hs = this.state.hepa, clampUp = ease(clamp01(hs / 0.4)) * 0.07, filterUp = ease(clamp01((hs - 0.35) / 0.65)) * 0.26;
    for (const o of this.nodes(CLAMP)) { const b = this.base(o); o.position.copy(b.p).add(new THREE.Vector3(0, clampUp + filterUp, 0)); }
    const h = this.product.slots.hepa.object;
    if (h) { const b = this.base(h); h.position.copy(b.p).add(new THREE.Vector3(0, filterUp, 0)); }
    const c = this.product.slots.carbon.object, cs = this.product.carbonSeat();   // the carbon unit rests on the filter
    if (c && cs) c.position.copy(cs).add(new THREE.Vector3(0, filterUp, 0));
    u.updateMatrixWorld(true);
    this.viewer.requestRender();
  }

  /** Where each button sits (world): on the part, at its front. */
  anchors() {
    const u = this.product.slots.product.object; if (!u) return {};
    const box = (names) => { const b = new THREE.Box3(); for (const o of this.nodes(names)) b.expandByObject(o); return b; };
    const front = (b) => { const c = b.getCenter(new THREE.Vector3()); return c; };
    const out = {};
    const d = box(DOOR); if (!d.isEmpty()) out.door = front(d);
    for (const [k, n] of [['stage1', 'n29'], ['stage2', 'n66']]) {
      const b = box([n]); if (b.isEmpty()) continue;
      // the drawer's front face, at its centre (unit +X)
      const q = u.getWorldQuaternion(new THREE.Quaternion()), fx = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      const c = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3());
      out[k] = c.addScaledVector(fx, Math.abs(fx.dot(size)) / 2);
    }
    const h = this.product.slots.hepa.object; if (h) { const b = new THREE.Box3().setFromObject(h); out.hepa = b.getCenter(new THREE.Vector3()).setY(b.max.y); }
    const c = this.product.slots.carbon.object;                       // with the carbon unit on it: on the carbon plate
    if (h && c) { const b = new THREE.Box3().setFromObject(c); out.hepa = b.getCenter(new THREE.Vector3()).setY(b.min.y + 0.045); }
    return out;
  }

  update() {
    if (!this.enabled || !this.product.slots.product.object) { for (const b of Object.values(this.buttons)) b.hidden = true; this.panel.hidden = true; return; }
    const w = this.layer.clientWidth, h = this.layer.clientHeight, cam = this.viewer.camera, A = this.anchors();
    const unit = this.product.slots.product.object;
    for (const [id, btn] of Object.entries(this.buttons)) {
      const p = A[id];
      const show = !!p && (id === 'door' || id === 'hepa' || this.state.door > 0.99 || this.target.door > 0.5);
      btn.hidden = !show; if (!show) continue;
      const v = p.clone().project(cam);
      if (v.z > 1) { btn.hidden = true; continue; }
      btn.style.transform = `translate(${(v.x * 0.5 + 0.5) * w - 15}px, ${(-v.y * 0.5 + 0.5) * h - 15}px)`;
      // faded when something of the unit is in front of the point
      const dir = p.clone().sub(cam.position), dist = dir.length(); this.raycaster.set(cam.position, dir.normalize()); this.raycaster.far = dist - 0.02;
      const hit = this.raycaster.intersectObject(unit, true).find((x) => x.object.isMesh && x.object.visible && !x.object.userData.selOverlay);
      btn.classList.toggle('is-behind', !!hit);
      const open = this.target[id] > 0.5;
      btn.classList.toggle('is-open', open);
      btn.setAttribute('aria-pressed', String(open));
      if (id !== 'door') btn.setAttribute('aria-label', `${open ? 'Put back' : 'Show'} ${id === 'hepa' ? 'the HEPA filter' : `filter stage ${id.slice(-1)}`}`);
      else btn.setAttribute('aria-label', open ? 'Close the access door' : 'Open the access door');
    }
    // description of the stage that is out, with a leader line from its button
    const f = this.focus && this.state[this.focus] > 0.6 ? this.focus : null;
    this.panel.hidden = !f; if (!f || !A[f]) return;
    const t = f === 'hepa' ? this.hepaText() : TEXT[f];
    this.panel.querySelector('b').textContent = t.title; this.panel.querySelector('p').textContent = t.text;
    const v = A[f].clone().project(cam), x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
    const box = this.panel.querySelector('.hs-box'), bw = box.offsetWidth || 300, bh = box.offsetHeight || 90;
    const top = this.layer.closest('.viewport').classList.contains('is-expanded') ? 84 : 10;
    const bx = Math.max(10, Math.min(w - bw - 10, x - bw - 120 > 10 ? x - bw - 120 : x + 120)), by = Math.max(top, Math.min(h - bh - 10, y - bh / 2));
    box.style.transform = `translate(${bx}px, ${by}px)`;
    const ex = bx + (bx < x ? bw : 0), ey = by + bh / 2, len = Math.hypot(ex - x, ey - y), ang = Math.atan2(ey - y, ex - x);
    const line = this.panel.querySelector('.hs-line'); line.style.width = `${len}px`; line.style.transform = `translate(${x}px, ${y}px) rotate(${ang}rad)`;
  }
}

/**
 * Layout state of the 3D view: normal (in the configurator grid) or expanded (the view fills the window, black, with
 * the configuration bar over it — mountings, HEPA, carbon, configuration ID, exit). One mechanism for the whole app:
 * "Explore in 3D", picking a mounting base and opening the installation all expand it; "Exit 3D view" or Escape go
 * back. The content of the view (product, installation, filtration), its stage, time and camera are not touched: only
 * the layout changes, with a short transition from the old frame to the new one (FLIP).
 */
export function expandedView({ viewer, mounts = true, onChange = () => {} }) {
  const $ = (id) => document.getElementById(id), vp = $('viewport'), bar = $('xbar');
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const set = (on, { animate = true } = {}) => {
    if (vp.classList.contains('is-expanded') === on) return;
    const r0 = vp.getBoundingClientRect();
    vp.classList.toggle('is-expanded', on); document.body.classList.toggle('has-expanded', on);
    $('btn-expand').setAttribute('aria-pressed', String(on)); bar.hidden = !on;
    const vm = $('vp-mounts'); if (vm) vm.hidden = !on || !mounts;
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    viewer.resize(); viewer.requestRender(); onChange(on);
    if (animate && !reduce && r0.width > 0) {
      const r1 = vp.getBoundingClientRect();
      vp.style.transformOrigin = '0 0'; vp.style.transition = 'none';
      vp.style.transform = `translate(${r0.left - r1.left}px, ${r0.top - r1.top}px) scale(${r0.width / r1.width}, ${r0.height / r1.height})`;
      void vp.offsetWidth;                                            // the old frame is painted, then eased to the new one
      vp.style.transition = 'transform 280ms cubic-bezier(.2,.7,.2,1)'; vp.style.transform = '';
      setTimeout(() => { vp.style.transition = ''; vp.style.transformOrigin = ''; }, 320);
    }
  };
  $('btn-expand').addEventListener('click', () => set(!vp.classList.contains('is-expanded')));
  $('vp-exit').addEventListener('click', () => set(false));
  $('btn-fullscreen').addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else { if (!vp.classList.contains('is-expanded')) set(true, { animate: false }); await vp.requestFullscreen(); }
    } catch { /* not allowed here: the expanded view stays */ }
  });
  document.addEventListener('fullscreenchange', () => { $('btn-fullscreen').setAttribute('aria-pressed', String(!!document.fullscreenElement)); viewer.resize(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && vp.classList.contains('is-expanded') && !document.fullscreenElement && !document.querySelector('dialog[open]')) set(false); });
  return { set, expand: () => set(true), collapse: () => set(false), get active() { return vp.classList.contains('is-expanded'); } };
}
