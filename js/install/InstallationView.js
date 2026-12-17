import * as THREE from 'three';
import { ASSETS, mountingOf } from '../config/catalog.js';

/**
 * Installation view (Phase 3): the configured Mist-Fit 550 on the demonstration CNC lathe, in five steps —
 * the machine as supplied, the installation location, the mounting base, the unit, installed.
 *
 * Everything placed here comes from data/installation/tt1800sy-demo.json, written by pipeline/cnc_demo.py, which also
 * checks that no base, unit or hose intersects the machine. The machine adaptations (openings, hoses) and the
 * positions are a DEMONSTRATION agreed with AEROEX, not an installation drawing — the panel says so on every step.
 *
 * The product (base + unit, from ProductScene) is moved as one group onto the installation seat; the machine's
 * original parts are swapped for their adapted versions (<part>__<mounting>) from step 2.
 */
export const STEPS = Object.freeze([
  { id: 'machine', title: 'The machine as supplied' },
  { id: 'location', title: 'Installation location' },
  { id: 'base', title: 'Mounting base' },
  { id: 'unit', title: 'Mist-Fit 550' },
  { id: 'done', title: 'Installed' },
]);

const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);

export class InstallationView {
  constructor({ viewer, product, library, store, resolveUrl = (p) => p }) {
    Object.assign(this, { viewer, product, library, store, resolveUrl });
    this.active = false; this.step = STEPS.length - 1; this.exploded = false; this.listeners = new Set();
    this.machine = null; this.data = null; this.ring = null; this.moves = 0;
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this.state()); }

  /** What the panel shows for the current mounting and step (also used by the tests). */
  state() {
    const v = this.store.view, m = mountingOf(v.selection.mounting), d = this.data && this.data.mountings[m.id];
    return { active: this.active, step: this.step, steps: STEPS, mounting: m, place: d, machine: this.data && this.data.machine, note: this.data && this.data.note };
  }

  async load() {
    if (!this.loading) {
      const a = ASSETS.cnc;
      this.loading = Promise.all([
        this.library.instance('cnc'),
        fetch(this.resolveUrl(a.data)).then((r) => { if (!r.ok) throw new Error(`installation data: HTTP ${r.status}`); return r.json(); }),
      ]).then(([machine, data]) => {
        this.machine = machine; machine.name = 'installation:machine'; this.data = data;
        machine.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        const ringGeo = new THREE.TorusGeometry(1, 0.06, 12, 96);
        this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.9, depthTest: false }));
        this.ring.renderOrder = 10; this.ring.name = 'installation:opening-marker';
      }).catch((e) => { this.loading = null; throw e; });
    }
    return this.loading;
  }

  async enter() {
    await this.load();
    this.active = true; this.product.installMode = true;
    this.viewer.content.add(this.machine); this.viewer.content.add(this.ring);
    for (const r of this.viewer.stage.children) if (r.name === 'stage-ring') r.visible = false;
    this.product.onLayout = () => { this.capture(); this.place(); };
    await this.product.ready;
    this.capture(); this.place(); await this.go(STEPS.length - 1, { animate: false });
    this.emit();
  }

  exit() {
    this.active = false; this.product.installMode = false; this.product.onLayout = null;
    this.machine.removeFromParent(); this.ring.removeFromParent();
    for (const r of this.viewer.stage.children) if (r.name === 'stage-ring') r.visible = true;
    const root = this.product.root; root.position.set(0, 0, 0); root.visible = true;
    for (const o of [this.product.slots.base.object, this.product.slots.product.object]) if (o) o.visible = true;
    this.product.framed = false; this.product.layout();
    this.emit();
  }

  /** The base and unit positions ProductScene gave them (the offsets of the steps are added to these). */
  capture() {
    const b = this.product.slots.base.object, u = this.product.slots.product.object;
    this.base0 = b ? b.position.clone() : null; this.unit0 = u ? u.position.clone() : null;
  }

  /** Put the product on its installation seat and show the machine parts of the current mounting and step. */
  place() {
    if (!this.active) return;
    const st = this.state(), d = st.place, b = this.product.slots.base.object;
    if (!d || !b || !this.base0) return;
    this.product.root.position.set(...d.seat).sub(this.base0);           // root is not rotated: local seat = base position
    this.product.root.updateMatrixWorld(true);
    const mid = st.mounting.id, adapted = new Set(d.adaptedParts);
    const showAdapted = this.step >= 1;
    this.machine.traverse((o) => {
      if (o === this.machine || !o.name) return;
      const [part, variant] = o.name.split('__');
      if (variant) o.visible = variant === mid && showAdapted && (!part.startsWith('DEMO_Hose') || this.step >= 2);
      else o.visible = !(adapted.has(part) && showAdapted);
    });
    // opening marker: a ring on the surface, shown at the "location" step
    const c = new THREE.Vector3(...d.opening.centre), r = d.opening.diameterMm / 2000;
    this.ring.scale.setScalar(r + 0.012); this.ring.position.copy(c);
    this.ring.rotation.set(0, 0, 0);
    if (d.opening.surface === 'roof') { this.ring.rotation.x = -Math.PI / 2; this.ring.position.y += 0.004; }
    else { this.ring.rotation.y = Math.PI / 2; this.ring.position.x += d.opening.surface.startsWith('right') ? 0.004 : -0.004; }
    this.ring.visible = this.step === 1;
    this.applyOffsets(1);
    this.product.root.updateMatrixWorld(true);
    this.viewer.requestRender();
  }

  /** Base / unit offsets for the step (animated in from above or from the wall side); exploded view on top. */
  offsets() {
    const d = this.state().place, wall = d && d.surface.startsWith('wall');
    const away = wall ? new THREE.Vector3(0.5, 0, 0) : new THREE.Vector3(0, 0.5, 0);
    const ex = this.exploded ? (wall ? [new THREE.Vector3(0.18, 0, 0), new THREE.Vector3(0.18, 0.45, 0)] : [new THREE.Vector3(0, 0.18, 0), new THREE.Vector3(0, 0.6, 0)]) : [new THREE.Vector3(), new THREE.Vector3()];
    return {
      base: { from: away.clone(), to: ex[0], visible: this.step >= 2 },
      unit: { from: new THREE.Vector3(0, 0.6, 0).add(ex[0]), to: ex[1], visible: this.step >= 3 },
    };
  }

  applyOffsets(u) {
    const b = this.product.slots.base.object, p = this.product.slots.product.object, o = this.offsets();
    if (b) { b.visible = o.base.visible; b.position.copy(this.base0).add(o.base.to.clone().lerp(o.base.from, 1 - u)); }
    if (p) { p.visible = o.unit.visible; p.position.copy(this.unit0).add(o.unit.to.clone().lerp(o.unit.from, 1 - u)); }
  }

  /** Go to a step: machine parts, offsets (animated), marker, camera. */
  async go(i, { animate = true } = {}) {
    this.step = Math.max(0, Math.min(STEPS.length - 1, i));
    const id = (this.anim = (this.anim || 0) + 1);
    this.place();
    const animated = animate && (this.step === 2 || this.step === 3);
    if (animated) {
      const t0 = performance.now(), dur = 1100;
      await new Promise((res) => {
        const tick = (now) => {
          if (id !== this.anim) return res();
          const u = Math.min(1, (now - t0) / dur);
          if (this.step === 2) this.applyOffsets(ease(u)); else this.animateUnit(ease(u));
          this.viewer.requestRender();
          if (u < 1) requestAnimationFrame(tick); else res();
        };
        this.applyOffsets(0); if (this.step === 3) this.animateUnit(0);
        requestAnimationFrame(tick);
      });
    }
    this.camera(animate);
    this.emit();
  }

  animateUnit(u) {                                       // only the unit moves at step 4; the base stays in place
    const p = this.product.slots.product.object, o = this.offsets(); if (!p) return;
    p.visible = true; p.position.copy(this.unit0).add(o.unit.to.clone().lerp(o.unit.from, 1 - u));
  }

  setExploded(on) { this.exploded = on; this.place(); this.camera(true); this.emit(); }

  /** Camera for the step: the whole machine, or the location / product close up. */
  camera(animate) {
    const d = this.state().place; if (!d) return;
    const box = new THREE.Box3(), seat = new THREE.Vector3(...d.seat);
    const side = d.opening.surface.startsWith('left') ? -1 : 1;
    let dir, target, dist;
    if (this.step === 0 || this.step === 4) {
      this.machine.updateMatrixWorld(true); box.setFromObject(this.machine);
      if (this.step === 4) for (const o of [this.product.slots.base.object, this.product.slots.product.object]) if (o) box.expandByObject(o);
      const s = box.getBoundingSphere(new THREE.Sphere());
      dir = new THREE.Vector3(0.55 * side, 0.42, 0.85).normalize(); target = s.center; dist = s.radius / Math.sin(THREE.MathUtils.degToRad(this.viewer.camera.fov / 2)) * 0.95;
    } else {
      target = this.step === 1 ? new THREE.Vector3(...d.opening.centre) : seat.clone().add(new THREE.Vector3(0, this.step === 2 ? -0.1 : 0.2, 0));
      const where = this.step === 1 ? d.opening.surface : d.surface;                 // look at the surface from outside
      dir = where === 'roof' ? new THREE.Vector3(0.45, 0.75, 0.75)
        : where.startsWith('left') || where === 'floor' ? new THREE.Vector3(-0.8, 0.35, 0.85) : new THREE.Vector3(0.9, 0.3, 0.7);
      dir.normalize(); dist = this.step === 1 ? 2.0 : 2.6;
    }
    this.moves++;
    this.viewer.moveTo({ position: target.clone().addScaledVector(dir, dist), target: target.clone() }, animate);
    this.viewer.controls.maxDistance = Math.max(this.viewer.controls.maxDistance, dist * 3);
    box.makeEmpty(); this.machine.updateMatrixWorld(true); box.setFromObject(this.machine);
    this.viewer.fitStage(box);
    for (const r of this.viewer.stage.children) if (r.name === 'stage-ring') r.visible = false;
  }

  /** Where the unit's fixings are now (tests). */
  fixingsWorld() { return this.product.fixingsWorld(); }
}
