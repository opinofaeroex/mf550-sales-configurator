import * as THREE from 'three';
import { Filtration, setUnitSeat } from '../sim/Filtration.js';
import { Cutaway } from '../sim/Cutaway.js';
import { ASSETS, HEPA, HEPA_TITLE, PREFILTER_TITLE, mountingOf, pendingReason } from '../config/catalog.js';

/**
 * Filtration view: the inside of the Mist-Fit 550 with the particle illustration (sim/Filtration.js), the inside views
 * (sim/Cutaway.js), stage labels pinned in 3D, and a step-by-step presentation — like the AEROEX explainer videos:
 * a numbered step, its title and text, a progress line, the camera moving to each stage.
 *
 *   'unit'    — the configured product (base + unit), the air entering at the unit's inlet;
 *   'machine' — the full process on the demonstration CNC lathe (installation view, installed state): mist and smoke
 *               start in the machine enclosure and are drawn out through the opening into the unit.
 *
 * Texts: the stages of AEROEX's Mist-Fit filter technology sheet (1 mechanical element, 2 demister element, 3 depth
 * loading fibrebed filter — not modelled yet, 4 HEPA filter, 5 pre-filter box — option, not modelled yet, carbon filter
 * stage — option), in its own words, kept short. No airflow, efficiency or particle figure is computed or shown.
 *
 * 'machine' mode opened from a mounting pick starts "in operation" (overview step, held): the particles run, the camera
 * shows the machine and the unit, and the step presentation starts when a step is chosen. Opened at the end of a played
 * installation (`fromInstall`), it presents the whole process at once: the pathway, then every step to the outlet.
 */
const STEP_T = 7.0;                                                // seconds per presentation step while playing
export const DISCLAIMER = 'Illustration of the filtration principle \u2014 not an airflow or efficiency simulation.';
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (u) => u * u * (3 - 2 * u);

export function stepsFor(view, machine, { overview = false } = {}) {
  const h = HEPA.find((x) => x.id === view.selection.hepa), m = mountingOf(view.selection.mounting);
  const hose = m.id === 'floor-stand' || m.id === 'machine-stand';
  const steps = [];
  if (machine && overview === 'pass') steps.push({ id: 'overview', short: 'Pathway', title: 'The filtration process', sub: `${m.long} \u00b7 demonstration CNC machine`, text: 'From the cutting zone to the clean-air outlet: brown metal shavings, yellow coolant droplets and grey fine contaminants are caught stage by stage, and clean air (blue) leaves at the top.' });
  else if (machine && overview) steps.push({ id: 'overview', short: 'In operation', title: 'Mist-Fit 550 in operation', sub: `${m.long} \u00b7 demonstration CNC machine`, text: 'Metal shavings (brown), coolant droplets (yellow) and fine contaminants (grey) are drawn from the machine into the Mist-Fit 550 and caught stage by stage; clean air (blue) leaves at the top. Choose a step to follow the air.' });
  if (machine) {
    steps.push({ id: 'source', short: 'Source', title: 'Cutting zone', sub: 'Demonstration CNC machine', text: 'Machining produces metal shavings, coolant droplets and fine airborne contaminants.' });
    steps.push({ id: 'inlet', short: 'Inlet', title: 'Into the Mist-Fit 550', sub: `${m.long} \u00b7 unit inlet`, text: `The unit draws the air out of the machine through the opening${hose ? ' and the hose' : ''} into its inlet at the bottom.` });
  } else {
    steps.push({ id: 'inlet', short: 'Inlet', title: 'Inlet', sub: `${m.long} \u00b7 unit inlet`, text: 'The air from the machine enters the Mist-Fit 550 at the bottom of the unit, through the mounting base.' });
  }
  if (view.selection.prefilter) steps.push({ id: 'prefilter', short: 'Pre-filter', title: PREFILTER_TITLE, sub: 'Selected option \u00b7 3D model to follow', text: 'A filtration module with a non-consumable mechanical element and demister filters, recommended for oil and heavy mist. It is not shown in the 3D view yet.' });
  steps.push({ id: 'stage1', short: 'Stage 1', title: 'Filter Stage 1', sub: 'Mechanical Element', text: 'Metal particles are captured in the first filtration stage. The mechanical element separates up to 90% of coolant mist and swarf; condensate coolant drains back to the machine over its smooth metal surfaces.' });
  steps.push({ id: 'stage2', short: 'Stage 2', title: 'Filter Stage 2', sub: 'Demister Element', text: 'Coolant droplets are separated in the second stage: its washable demister filters remove up to 95% of mist and swarf.' });
  steps.push({ id: 'impeller', short: 'Impeller', title: 'Motorized Impeller', sub: 'Draws the air through the unit', text: 'The impeller draws the air up through the unit to the final filter stages.' });
  steps.push({ id: 'fibrebed', short: 'Stage 3', title: 'Filter Stage 3', sub: 'Depth Loading Fibrebed Filter \u00b7 3D model to follow', text: 'A MERV 15 depth-loading filter in the top section of the unit, under the HEPA filter. It is not shown in the 3D view yet.' });
  steps.push({ id: 'hepa', short: 'HEPA', title: HEPA_TITLE, sub: `${h.label} \u00b7 ${h.size}`, text: 'Fine contaminants are captured by the HEPA filter of this configuration.' });
  if (view.selection.carbon) steps.push({ id: 'carbon', short: 'Carbon', title: 'Carbon Filter Unit', sub: 'Selected option', text: 'Activated carbon absorbs oil vapours, odours and light chemical fumes: the air leaving the HEPA filter passes up through its four canisters.' });
  steps.push({ id: 'outlet', short: 'Outlet', title: 'Clean Air Outlet', sub: view.selection.carbon ? 'Top of the carbon canisters' : 'Top of the unit', text: view.selection.carbon ? 'Clean air exits at the top of the carbon canisters.' : 'Clean air exits through the final outlet at the top of the unit.' });
  return steps;
}

export class FiltrationView {
  constructor({ viewer, product, install, store, tags, resolveUrl = (p) => p }) {
    Object.assign(this, { viewer, product, install, store, tags, resolveUrl });
    setUnitSeat([...ASSETS.mf550.frame.seat]);
    this.sim = new Filtration({ viewer, product });
    this.cut = new Cutaway({ viewer, product });
    this.active = false; this.mode = 'unit'; this.view = 'xray'; this.particles = true;
    this.playing = false; this.step = 0; this.t = 0; this.speed = 1; this.steps = [];
    this.listeners = new Set(); this.glide = null; this.autoCamera = true;
    const c = viewer.controls; let gesture = false;
    c.addEventListener('start', () => { gesture = true; });
    c.addEventListener('end', () => { gesture = false; });
    c.addEventListener('change', () => { if (gesture && this.active && !this.settingCamera && this.autoCamera) { this.autoCamera = false; this.glide = null; this.emit(); } });
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this.state()); }

  state() {
    const v = this.store.view;
    return {
      active: this.active, mode: this.mode, view: this.view, particles: this.particles, playing: this.playing, speed: this.speed,
      step: this.step, t: this.t, steps: this.steps, autoCamera: this.autoCamera,
      carbon: [v.selection.carbon && pendingReason('carbon-unit') ? `${ASSETS['carbon-unit'].label}: selected, not shown \u2014 ${pendingReason('carbon-unit')}.` : '',
        v.selection.prefilter && pendingReason('prefilter-box') ? `${PREFILTER_TITLE}: selected, not shown in 3D \u2014 ${pendingReason('prefilter-box')}.` : ''].filter(Boolean).join(' '),
      stats: this.sim.stats,
    };
  }

  /** Open the filtration view ('unit' or 'machine'). */
  async open(mode = 'unit', { overview = false, fromInstall = false } = {}) {
    if (this.active && this.mode === mode) return;
    if (this.active) this.teardown({ keepInstall: mode === 'machine' });
    this.mode = mode; this.fromInstall = fromInstall && mode === 'machine';
    this.overview = mode !== 'machine' ? false : this.fromInstall ? 'pass' : overview ? 'hold' : false;
    await this.product.ready;
    if (mode === 'machine' && !this.sim.zone) {
      this.sim.zone = await fetch(this.resolveUrl('data/installation/machining-zone.json')).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    }
    if (mode === 'machine') {
      this.enteredInstall = this.enteredInstall || !this.install.active;
      if (!this.install.active) await this.install.enter();
      this.install.held = true;                                      // a base change keeps the unit installed here
      this.install.pause(false);
      await this.install.go(4, { play: false });
      this.install.autoCamera = false;
    } else if (this.install.active) {
      if (this.enteredInstall) { this.install.exit(); this.enteredInstall = false; }
    }
    this.active = true; this.step = 0; this.t = 0; this.autoCamera = true; this.shownMounting = this.store.view.selection.mounting;
    this.steps = stepsFor(this.store.view, mode === 'machine', { overview: this.overview });
    this.viewer.setLightingMode('internal');
    this.cut.set(this.view, { machine: mode === 'machine' ? this.install.machine : null });
    this.sim.setVisible(this.particles);
    this.sim.start({ hepa: this.store.view.selection.hepa, machinePlace: mode === 'machine' ? this.install.state().place : null });
    this.updateTags();
    this.goto(0, { play: true });
    // configuration changes while open: same step, new HEPA / base
    if (!this.unsub) this.unsub = this.store.subscribe(() => this.reconfigure());
    this.emit();
  }

  async reconfigure() {
    if (!this.active) return;
    const id = (this.cfgId = (this.cfgId || 0) + 1);
    await this.product.ready; if (this.install.active) await this.install.product.ready;
    if (!this.active || id !== this.cfgId) return;                   // closed (or changed again) while the models loaded
    // the demonstration that followed an installation: a new base restarts the installation (stage 1, preparation first)
    if (this.fromInstall && this.install.active && this.install.shownMounting !== undefined && this.store.view.selection.mounting !== this.shownMounting) { this.close(); return; }
    const step = this.steps[this.step] && this.steps[this.step].id;
    this.steps = stepsFor(this.store.view, this.mode === 'machine', { overview: this.overview });
    this.step = Math.max(0, this.steps.findIndex((s) => s.id === step));
    this.cut.set(this.view, { machine: this.mode === 'machine' ? this.install.machine : null });
    this.sim.refresh({ hepa: this.store.view.selection.hepa, machinePlace: this.mode === 'machine' ? this.install.state().place : null });
    this.updateTags(); this.focus(true); this.emit();
  }

  /** Leave the filtration view: original materials, no particles, no labels; the scene as it was. */
  close() { this.teardown(); this.emit(); }

  teardown({ keepInstall = false } = {}) {
    this.playing = false; this.loopId = (this.loopId || 0) + 1; this.cfgId = (this.cfgId || 0) + 1;
    this.active = false;                                             // first: the installation is on screen again for what follows
    this.sim.stop(); this.cut.reset(); this.tags.clear('flt:');
    this.viewer.setLightingMode('product');
    if (!keepInstall) { this.install.held = false; this.fromInstall = false; }
    if (!keepInstall && this.mode === 'machine' && this.enteredInstall && this.install.active) { this.install.exit(); this.enteredInstall = false; }
    else if (this.install.active && !keepInstall && this.install.pendingRestart) this.install.restart();   // the base changed meanwhile
    else if (this.install.active) { this.install.autoCamera = true; this.install.focus(true); }
    if (!this.install.active) this.viewer.resetCamera(true);
  }

  // --------------------------------------------------------------------------------------------------------------
  // playback
  // --------------------------------------------------------------------------------------------------------------

  goto(i, { play = this.playing } = {}) {
    this.step = Math.max(0, Math.min(this.steps.length - 1, i)); this.t = 0; this.autoCamera = true;
    this.focus(true);
    if (play) this.resume(); else { this.highlight(); this.emit(); }
  }

  next() { this.goto(this.step + 1); }
  prev() { this.goto(this.step - 1); }
  replay() { this.sim.refresh({}); this.goto(this.overview === 'hold' ? 1 : 0, { play: true }); }

  /** Back to the start: particles cleared, first step, paused. */
  reset() { this.pause(); this.sim.refresh({}); this.goto(0, { play: false }); }

  pause() { this.playing = false; this.loopId = (this.loopId || 0) + 1; this.emit(); }

  resume() {
    if (!this.active) return;
    this.playing = true; this.emit();
    const id = (this.loopId = (this.loopId || 0) + 1); let last = performance.now();
    const tick = (now) => {
      if (id !== this.loopId || !this.playing || !this.active) return;
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      this.advance(dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** Move the illustration and the presentation on by dt seconds (the live loop; tests call it directly). */
  advance(dt) {
    this.sim.frame(dt);
    this.t += dt * this.speed;
    if (this.overview === 'hold' && this.steps[this.step] && this.steps[this.step].id === 'overview') this.t = Math.min(this.t, STEP_T * 0.999);   // in operation: holds
    if (this.t >= STEP_T) {
      if (this.step < this.steps.length - 1) { this.step++; this.t = 0; this.focus(true); this.emit(); } else this.t = STEP_T;
    }
    this.highlight();
    this.applyCamera();
    if (Math.floor(this.t * 5) !== this.lastTick) { this.lastTick = Math.floor(this.t * 5); this.emit(); }
  }

  setSpeed(x) { this.speed = x; this.sim.speed = x; this.emit(); }
  setView(v) { this.view = v; if (this.active) this.cut.set(v, { machine: this.mode === 'machine' ? this.install.machine : null }); this.highlight(); this.emit(); }
  setParticles(on) { this.particles = on; this.sim.setVisible(on); this.emit(); }

  // --------------------------------------------------------------------------------------------------------------
  // camera, labels, highlight
  // --------------------------------------------------------------------------------------------------------------

  /** The view of a step: the stage it presents, from the front-right, close enough to see the particles. */
  poseOf(id) {
    const A = this.sim.anchors(); if (!A) return null;
    const u = this.product.slots.product.object, q = u.getWorldQuaternion(new THREE.Quaternion());
    const front = new THREE.Vector3(1, 0, 0).applyQuaternion(q), side = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const dirFor = (f, s, up) => front.clone().multiplyScalar(f).addScaledVector(side, s).add(new THREE.Vector3(0, up, 0)).normalize();
    if (id === 'overview') {                                         // the machine and the unit together, from the front-right
      const box = new THREE.Box3(); for (const p of [A.source, A.inlet, A.outlet]) if (p) box.expandByPoint(p);
      box.expandByObject(this.product.slots.product.object); box.expandByScalar(0.25);
      const target = box.getCenter(new THREE.Vector3()), dir = new THREE.Vector3(0.5, 0.42, 0.85).normalize();
      const dist = this.viewer.fitDistance(box, target, dir, 0.95);
      const left = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
      const t2 = target.clone().addScaledVector(left, 0.06 * dist);
      return { position: t2.clone().addScaledVector(dir, dist), target: t2 };
    }
    const P = {
      source: () => ({ target: A.source, dir: dirFor(0.8, 0.55, 0.5), dist: 2.4 }),
      inlet: () => ({ target: this.mode === 'machine' && A.source ? A.inlet.clone().lerp(new THREE.Vector3(...this.install.state().place.opening.centre), 0.5) : A.inlet, dir: dirFor(0.8, 0.6, 0.35), dist: this.mode === 'machine' ? 1.9 : 1.3 }),
      stage1: () => ({ target: A.stage1, dir: dirFor(0.85, 0.5, 0.4), dist: 1.05 }),
      stage2: () => ({ target: A.stage2, dir: dirFor(0.85, 0.5, 0.42), dist: 1.05 }),
      impeller: () => ({ target: A.impeller, dir: dirFor(0.8, 0.55, 0.45), dist: 1.1 }),
      hepa: () => ({ target: A.hepa, dir: dirFor(0.8, 0.55, 0.6), dist: 1.15 }),
      fibrebed: () => ({ target: A.fibrebed || A.hepa, dir: dirFor(0.8, 0.55, 0.55), dist: 1.2 }),
      prefilter: () => ({ target: A.inlet, dir: dirFor(0.8, 0.6, 0.35), dist: 1.3 }),
      carbon: () => ({ target: A.carbon, dir: dirFor(0.8, 0.55, 0.5), dist: 1.5 }),
      outlet: () => ({ target: A.outlet, dir: dirFor(0.75, 0.6, 0.5), dist: 1.5 }),
    }[id];
    if (!P) return null;
    const p = P(); if (!p.target) return null;
    // keep the stage at the right of the view (the step card is on the left)
    const left = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), p.dir).normalize();
    const target = p.target.clone().addScaledVector(left, 0.11 * p.dist);
    return { position: target.clone().addScaledVector(p.dir, p.dist), target };
  }

  focus(animate = true) {
    const s = this.steps[this.step]; if (!s) return;
    const to = this.poseOf(s.id); if (!to) return;
    this.autoCamera = true;
    const from = { position: this.viewer.camera.position.clone(), target: this.viewer.controls.target.clone() };
    this.glide = animate ? { from, to, start: performance.now() } : null;
    if (!animate) this.setCamera(to);
    if (!this.playing) this.viewer.moveTo(to, animate);
  }

  applyCamera() {
    if (!this.autoCamera || !this.glide) return;
    const k = smooth(clamp01((performance.now() - this.glide.start) / 1400));
    this.setCamera({ position: this.glide.from.position.clone().lerp(this.glide.to.position, k), target: this.glide.from.target.clone().lerp(this.glide.to.target, k) });
    if (k >= 1) this.glide = null;
  }

  setCamera({ position, target }) {
    const v = this.viewer; v.moveId = (v.moveId || 0) + 1; this.settingCamera = true; v.stopInertia();
    v.camera.position.copy(position); v.controls.target.copy(target); v.camera.lookAt(target); v.controls.update();
    this.settingCamera = false; v.requestRender();
  }

  highlight() {
    const s = this.steps[this.step]; if (!s) return;
    const k = 0.55 + 0.45 * Math.sin(performance.now() / 260);
    const h = this.product.slots.hepa.object;
    const cb = this.product.slots.carbon.object;
    const map = { stage1: ['n29'], stage2: ['n66'], impeller: ['n190'], hepa: h ? [h] : [], carbon: cb ? [cb] : [] };   // fibrebed, pre-filter: no model
    this.cut.highlight(map[s.id] || [], map[s.id] ? k : 0);
    for (const [id] of this.tags.items) if (id.startsWith('flt:')) this.tags.items.get(id).el.classList.toggle('is-current', id === `flt:${s.id}`);
  }

  updateTags() {
    this.tags.clear('flt:');
    const A = () => this.sim.anchors() || {};
    const sideOf = (box) => () => { const a = A(); return a.boxes && a[box] ? a[box] : null; };
    const h = HEPA.find((x) => x.id === this.store.view.selection.hepa);
    const at = (id) => () => A()[id] || null;
    // label sides chosen so neighbouring stages never overlap: stage 1 below-right, stage 2 above-right, impeller left
    const T = [
      ['stage1', 'Filter Stage 1', 'Mechanical Element', 80, 55],
      ['stage2', 'Filter Stage 2', 'Demister Element', 80, -75],
      ['impeller', 'Motorized Impeller', '', -80, -30],
      ['fibrebed', 'Filter Stage 3 \u00b7 Fibrebed Filter', 'model pending \u2014 not shown', -96, 34],
      ['hepa', HEPA_TITLE, `${h.label} \u00b7 ${h.size}`, 80, -40],
      ['outlet', 'Clean Air Outlet', '', 60, -60],
      ['drain', 'Condensate coolant draining back', '', -110, 30],
    ];
    if (this.product.slots.carbon.object) T.push(['carbon', 'Carbon Filter Unit', 'option, on the HEPA filter', -90, -40]);
    if (this.mode === 'machine') T.unshift(['source', 'Cutting zone', 'demonstration CNC machine', 70, -50]);
    T.push(['inlet', 'Inlet', '', -80, 45]);
    void sideOf;
    for (const [id, title, sub, dx, dy] of T) this.tags.set(`flt:${id}`, { at: at(id), title, sub, dx, dy, cls: 'tag-flt' });
  }
}

/** The filtration controls: entry button, step card, control bar. */
export function filtrationPanel(fv, { refit = () => {} } = {}) {
  const $ = (id) => document.getElementById(id);
  const vp = $('viewport'), btn = $('btn-filtration'), bar = $('flt-bar'), card = $('flt-card'), steps = $('flt-steps');
  btn.addEventListener('click', async () => {
    if (fv.active) { fv.close(); return; }
    btn.disabled = true;
    try { await fv.open(fv.install.active ? 'machine' : 'unit'); } catch (e) { console.error('[filtration]', e); }
    btn.disabled = false;
  });
  $('flt-prev').addEventListener('click', () => fv.prev());
  $('flt-next').addEventListener('click', () => fv.next());
  $('flt-play').addEventListener('click', () => (fv.playing ? fv.pause() : fv.resume()));
  $('flt-replay').addEventListener('click', () => fv.replay());
  $('flt-reset').addEventListener('click', () => fv.reset());
  $('flt-focus').addEventListener('click', () => fv.focus(true));
  $('flt-exit').addEventListener('click', () => fv.close());
  $('flt-xray').addEventListener('click', () => fv.setView(fv.view === 'xray' ? 'off' : 'xray'));
  $('flt-section').addEventListener('click', () => fv.setView(fv.view === 'section' ? 'off' : 'section'));
  $('flt-particles').addEventListener('click', () => fv.setParticles(!fv.particles));
  $('flt-speed').addEventListener('change', (e) => fv.setSpeed(Number(e.target.value)));
  $('flt-machine').addEventListener('click', async (e) => { e.currentTarget.disabled = true; try { await fv.open(fv.mode === 'machine' ? 'unit' : 'machine'); } finally { e.currentTarget.disabled = false; } });
  let shownSteps = '';
  fv.onChange(render);
  function render(st) {
    btn.setAttribute('aria-pressed', String(st.active));
    vp.classList.toggle('is-filtration', st.active);
    bar.hidden = card.hidden = !st.active;
    if (!st.active) { refit(); return; }
    const key = st.steps.map((s) => s.id + s.title).join();
    if (key !== shownSteps) {
      shownSteps = key;
      steps.replaceChildren(...st.steps.map((s, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'flt-step'; b.dataset.step = String(i); b.textContent = `${String(i + 1).padStart(2, '0')} ${s.short || s.title}`; b.title = s.sub ? `${s.title} \u00b7 ${s.sub}` : s.title; b.addEventListener('click', () => fv.goto(i, { play: true })); return b; }));
    }
    for (const b of steps.children) b.setAttribute('aria-current', String(Number(b.dataset.step) === st.step));
    const s = st.steps[st.step];
    $('flt-num').textContent = `${String(st.step + 1).padStart(2, '0')}`; $('flt-of').textContent = `/ ${String(st.steps.length).padStart(2, '0')}`;
    $('flt-title').textContent = s.title; $('flt-sub').textContent = s.sub || ''; $('flt-text').textContent = s.text;
    $('flt-cite').textContent = s.cite ? `Source: ${s.cite}` : ''; $('flt-cite').hidden = !s.cite;
    $('flt-carbon').textContent = st.carbon; $('flt-carbon').hidden = !st.carbon;
    $('flt-disclaimer').textContent = DISCLAIMER;
    $('flt-play').textContent = st.playing ? 'Pause' : 'Play';
    $('flt-xray').setAttribute('aria-pressed', String(st.view === 'xray'));
    $('flt-section').setAttribute('aria-pressed', String(st.view === 'section'));
    $('flt-particles').setAttribute('aria-pressed', String(st.particles));
    $('flt-machine').setAttribute('aria-pressed', String(st.mode === 'machine'));
    $('flt-machine').textContent = st.mode === 'machine' ? 'Unit only' : 'With CNC machine';
    $('flt-focus').setAttribute('aria-pressed', String(st.autoCamera));
    $('flt-prev').disabled = st.step === 0; $('flt-next').disabled = st.step === st.steps.length - 1;
    const prog = $('flt-progress');
    if (prog.children.length !== st.steps.length) prog.replaceChildren(...st.steps.map(() => { const i = document.createElement('span'); i.append(document.createElement('i')); return i; }));
    [...prog.children].forEach((seg, i) => { seg.firstChild.style.width = `${i < st.step ? 100 : i > st.step ? 0 : Math.round(100 * Math.min(1, st.t / STEP_T))}%`; });
    refit();
  }
  return { render };
}
