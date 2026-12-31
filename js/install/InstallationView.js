import * as THREE from 'three';
import { ASSETS, mountingOf } from '../config/catalog.js';
import { HardwareAnimation, HW } from './Hardware.js';

/**
 * Installation view: the configured Mist-Fit 550 on the demonstration CNC lathe, in five stages —
 * machine as supplied, installation location, mounting base, Mist-Fit 550, installed.
 *
 * Everything placed here comes from data/installation/tt1800sy-demo.json, written by pipeline/cnc_demo.py, which also
 * checks that no base, unit or hose intersects the machine. The machine adaptations (openings, hoses) and the
 * positions are a DEMONSTRATION agreed with AEROEX, not an installation drawing — the panel says so on every stage.
 *
 * Time model: every stage is a short animation that depends only on its time `t` (seconds). `poseAt(stage, t)` puts
 * the machine parts, base, unit, marker and (when the camera follows the stages) the camera where they are at that
 * moment. The live view advances `t` with the clock (play / pause / resume / replay); the installation videos sample the
 * same function frame by frame, so the videos show exactly the animation of the app.
 *
 * Hardware (Hardware.js, Fastening.js): stage 3 continues after the base has landed — its fixing bolts are shown,
 * placed and driven with the drill (or the ratchet where the drill does not fit) — and stage 4 after the unit has
 * landed — the 8 unit bolts the same way; those stages are longer, `durOf(stage)` gives the length.
 *
 * Roof-bolted bases (Standard, Pedestal, Offset Pedestal, Machine Stand: their nuts are inside the machine) show the
 * machine in X-ray for the whole "Mounting base" stage (data/hardware/<mounting>.json, `xray`), so the fixing through
 * the roof can be followed. A new installation (entering the view, or a base change) starts a new `process`: the panel
 * asks the user to confirm the knockout-hole preparation before it plays (ui/installation.js); `onComplete` is called
 * when the whole installation, played from stage 1, reaches the end of its last stage (the app then starts the
 * filtration demonstration; playing one stage on its own does not).
 */
export const STAGES = Object.freeze([
  { id: 'machine', title: 'Machine as supplied', dur: 4.5 },
  { id: 'location', title: 'Installation location', dur: 4.5 },
  { id: 'base', title: 'Mounting base', dur: 5.0 },
  { id: 'unit', title: 'Mist-Fit 550', dur: 5.0 },
  { id: 'done', title: 'Installed', dur: 5.0 },
]);
export const STEPS = STAGES;                                      // the name used by earlier versions
export const TOTAL = STAGES.reduce((a, s) => a + s.dur, 0);

// timing inside a stage (s)
export const CAM_T = 1.6;            // camera travels to the stage's view
const OPEN_T = 1.2;                  // stage 2: the opening is cut / marked
const MOVE = [1.0, 3.6];             // stages 3 and 4: the base / unit travels to its seat
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const smooth = (u) => u * u * (3 - 2 * u);

export class InstallationView {
  constructor({ viewer, product, library, store, resolveUrl = (p) => p }) {
    Object.assign(this, { viewer, product, library, store, resolveUrl });
    this.active = false; this.stage = STAGES.length - 1; this.t = STAGES[STAGES.length - 1].dur;
    this.playing = false; this.sequence = false; this.exploded = false; this.autoCamera = true;
    this.listeners = new Set(); this.machine = null; this.data = null; this.ring = null; this.moves = 0;
    this.hw = new HardwareAnimation({ product, resolveUrl }); this.hwData = null; this.hwState = null; this.manifests = new Map();
    this.from = null;                                             // camera pose the current stage starts from
    this.process = 0;                                             // a new installation process: entering, or a base change
    this.onRestart = null; this.onComplete = null;                // set by the panel and the app
    // the user turned, zoomed or panned the view (not a click): stop steering the camera until Refocus or a stage change
    const c = viewer.controls; let gesture = false;
    c.addEventListener('start', () => { gesture = true; });
    c.addEventListener('end', () => { gesture = false; });
    c.addEventListener('change', () => {
      if (!gesture || this.settingCamera || !this.active || !this.autoCamera) return;
      this.autoCamera = false; this.blend = null; this.emit();
    });
  }

  get step() { return this.stage; }                               // earlier API (tests)
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this.state()); }

  /** What the panel shows (also used by the tests). */
  state() {
    const v = this.store.view, m = mountingOf(v.selection.mounting), d = this.data && this.data.mountings[m.id];
    let before = 0; for (let i = 0; i < this.stage; i++) before += this.durOf(i);
    const hwd = this.hwData && this.hwData.mounting === m.id ? this.hwData : null;
    return {
      active: this.active, step: this.stage, stage: this.stage, t: this.t, steps: STAGES, mounting: m, place: d,
      machine: this.data && this.data.machine, note: this.data && this.data.note,
      playing: this.playing, sequence: this.sequence, autoCamera: this.autoCamera, exploded: this.exploded,
      finished: this.t >= this.durOf(this.stage), progress: (before + this.t) / this.total(), durations: STAGES.map((_, i) => this.durOf(i)),
      process: this.process,
      hardware: { mounting: m.id, data: hwd, state: this.hwState, joints: (hwd && this.hw.jointStates) || {}, items: hwd ? this.hw.items() : [], status: this.hwStatus && this.hwStatus.mounting === m.id ? this.hwStatus : { mounting: m.id, phase: 'loading' } },
    };
  }

  /** Length of a stage for the mounting on screen (stages 3 and 4 include the fastening of their joint). */
  durOf(i) {
    const m = this.store.view.selection.mounting, hwd = this.hwData && this.hwData.mounting === m ? this.hwData : null;
    const f = hwd && (i === 2 || i === 3) ? this.hw.durationOf(i) : 0;
    return f ? Math.max(STAGES[i].dur, this.hw.start(i) + f) : STAGES[i].dur;
  }

  total() { let t = 0; for (let i = 0; i < STAGES.length; i++) t += this.durOf(i); return t; }

  /**
   * Hardware data and base manifest of the mounting on screen, and the bolts built for it. The status (loading,
   * checking the tool access, ready, error, none) is in state().hardware.status for the panel. Resolves when the
   * hardware is ready (or failed); the view is usable meanwhile (`this.hardwareReady` is the same promise).
   */
  prepareHardware() {
    const p = this.hardwareReady = this.buildHardware().catch((e) => {
      console.error('[hardware]', e);
      this.hwStatus = { mounting: this.store.view.selection.mounting, phase: 'error', reason: 'The fastening animation could not be prepared.' };
      this.emit();
    });
    return p;
  }

  async buildHardware() {
    const m = this.store.view.selection.mounting, setStatus = (phase, extra = {}) => { this.hwStatus = { mounting: m, phase, ...extra }; };
    if (!(this.hw.built && this.hw.built.mounting === m && this.hw.built.base === this.product.slots.base.object)) { setStatus('loading'); this.emit(); }
    const d = await this.hw.load(m);
    this.hwData = d ? { ...d, mounting: m } : null;
    if (m !== this.store.view.selection.mounting) return;
    if (!d) { this.hw.dispose(); setStatus('none'); this.emit(); return; }
    const a = ASSETS[mountingOf(m).asset];
    if (!this.manifests.has(m)) this.manifests.set(m, fetch(this.resolveUrl(a.manifest)).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    await this.product.ready;
    const [man, kitErr] = await Promise.all([this.manifests.get(m), this.hw.prepareKit().then(() => null, (e) => e)]);
    if (m !== this.store.view.selection.mounting || !this.active) return;
    if (kitErr || !this.hw.kit.bolt || !man) {
      // a model or data file did not load (e.g. a deployment without the tool models): say so, never "loading" forever
      if (kitErr) console.error('[hardware]', kitErr);
      setStatus('error', { reason: kitErr ? `A fastening model could not be loaded (${String(kitErr.message || kitErr).slice(0, 120)}).` : 'The base data could not be loaded.' });
      this.emit(); return;
    }
    const base = this.product.slots.base.object;
    if (this.hw.built && this.hw.built.mounting === m && this.hw.built.base === base) { setStatus('ready'); this.emit(); return; }
    const wasEnd = this.t >= this.durOf(this.stage) - 1e-6;
    let job;
    if (this.hw.building && this.hw.building.mounting === m && this.hw.building.base === base) job = this.hw.building.promise;   // already being checked
    else {
      // tool access and paths are checked in the installed pose: the scene is captured there, then shown as before
      this.poseAt(STAGES.length - 1, 1e9); this.machine.updateMatrixWorld(true);
      setStatus('checking', { done: 0, n: 0 });
      job = this.hw.build(m, d, man, { base0: this.base0, unit0: this.unit0 }, ASSETS.mf550.frame.fixings, {
        machine: this.machine, onProgress: (p) => { if (this.store.view.selection.mounting === m) { this.hwStatus = { mounting: m, phase: 'checking', done: p.done, n: p.n }; this.emitThrottled(); } },
      });
      this.apply({ camera: false });
    }
    const B = await job;
    if (!B || m !== this.store.view.selection.mounting || !this.active) return;
    setStatus('ready');
    if (wasEnd) this.t = this.durOf(this.stage);                      // the end of a stage stays its end (stages 3, 4 grew)
    this.apply({ camera: false }); this.emit();
  }

  async load() {
    if (!this.loading) {
      const a = ASSETS.cnc;
      // the hardware data (and its base manifest) load with the machine, so entering the view never waits for them
      const m0 = this.store.view.selection.mounting;
      this.hw.load(m0);
      if (!this.manifests.has(m0)) this.manifests.set(m0, fetch(this.resolveUrl(ASSETS[mountingOf(m0).asset].manifest)).then((r) => (r.ok ? r.json() : null)).catch(() => null));
      this.product.ready.then(() => this.hw.prepareKit()).catch(() => {});
      this.loading = Promise.all([
        this.library.instance('cnc'), this.hw.load(m0), this.manifests.get(m0),
        fetch(this.resolveUrl(a.data)).then((r) => { if (!r.ok) throw new Error(`installation data: HTTP ${r.status}`); return r.json(); }),
      ]).then(([machine, , , data]) => {
        this.machine = machine; machine.name = 'installation:machine'; this.data = data;
        machine.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        // the demonstration hoses fade in once the base has landed (their own material copies)
        this.hoseMeshes = [];
        machine.traverse((o) => { if (o.name && o.name.startsWith('DEMO_Hose')) o.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); this.hoseMeshes.push(m); } }); });
        this.ringMat = new THREE.MeshBasicMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.9, depthTest: false });
        this.ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 12, 96), this.ringMat);
        this.ring.renderOrder = 10; this.ring.name = 'installation:opening-marker';
      }).catch((e) => { this.loading = null; throw e; });
    }
    return this.loading;
  }

  /** Selection resolver: the machine is "CNC Machine", the demonstration hoses are named as such; the marker is not selectable. */
  resolvePick(mesh) {
    if (!this.active || !this.machine) return null;
    const hw = this.hw.resolvePick(mesh); if (hw) return hw;
    let hose = null;
    for (let o = mesh; o; o = o.parent) {
      if (o.name && o.name.startsWith('DEMO_Hose')) hose = o;
      if (o === this.machine) {
        return hose ? { key: 'hose', target: hose, title: 'Connection hose', sub: 'Demonstration layout' }
          : { key: 'machine', target: this.machine, title: 'CNC Machine', sub: '' };
      }
    }
    return null;
  }

  async enter() {
    await this.load();
    this.active = true; this.product.installMode = true; this.autoCamera = true;
    this.viewer.content.add(this.machine); this.viewer.content.add(this.ring);
    for (const r of this.viewer.stage.children) if (r.name === 'stage-ring') r.visible = false;
    this.product.onLayout = () => { this.capture(); this.apply(); };
    await this.product.ready;
    this.capture();
    this.machine.updateMatrixWorld(true);
    this.viewer.fitStage(new THREE.Box3().setFromObject(this.machine));   // light and shadows sized for the machine
    for (const r of this.viewer.stage.children) if (r.name === 'stage-ring') r.visible = false;
    // the complete installation first: machine, base and unit together, centred in the isometric view (a smooth move);
    // Play then runs the installation from stage 1
    this.shownMounting = this.store.view.selection.mounting; this.process++;
    this.stage = STAGES.length - 1; this.t = this.durOf(this.stage); this.sequence = false; this.playing = false;
    this.from = this.cameraNow();
    this.apply({ camera: false });
    this.focus(true);
    this.prepareHardware();                                           // checked in the background (status in the panel)
    this.emit();
  }

  exit() {
    this.pause(false); this.setMachineXray(0);
    this.active = false; this.product.installMode = false; this.product.onLayout = null;
    this.machine.removeFromParent(); this.ring.removeFromParent(); this.hw.dispose(); this.hwState = null;
    this.held = false; this.pendingRestart = false; this.shownMounting = undefined;
    if (this.tags) this.tags.clear('hw:');
    for (const r of this.viewer.stage.children) if (r.name === 'stage-ring') r.visible = true;
    const root = this.product.root; root.position.set(0, 0, 0); root.visible = true;
    const b = this.product.slots.base.object, u = this.product.slots.product.object;
    for (const o of [b, u]) if (o) o.visible = true;
    this.product.framed = false; this.product.layout();
    this.emit();
  }

  /**
   * The base and unit positions ProductScene's layout gave them (the stage offsets are added to these). Read from the
   * layout, not from the objects: those may be posed at a stage (a unit half-way down would give wrong bolt seats).
   */
  capture() {
    const b = this.product.slots.base.object, u = this.product.slots.product.object, L = this.product.layoutPos;
    this.base0 = b ? (L && L.baseObj === b ? L.base.clone() : b.position.clone()) : null;
    this.unit0 = u ? (L && L.unitObj === u ? L.unit.clone() : u.position.clone()) : null;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // the scene at (stage, t)
  // ---------------------------------------------------------------------------------------------------------------

  /** Place everything for (this.stage, this.t); the camera too when it follows the stages. */
  apply({ camera = this.autoCamera } = {}) {
    if (!this.active) return;
    this.poseAt(this.stage, this.t);
    if (camera) {
      let pose = this.cameraAt(this.stage, this.t, this.from);
      if (this.blend) {                                                  // Refocus while playing: glide back in 0.7 s
        const k = smooth(clamp01((performance.now() - this.blend.start) / 700));
        pose = { position: this.blend.pose.position.clone().lerp(pose.position, k), target: this.blend.pose.target.clone().lerp(pose.target, k) };
        if (k >= 1) this.blend = null;
      }
      this.setCamera(pose);
    }
    this.viewer.requestRender();
  }

  /** Machine parts, base, unit and marker at time t of a stage (no camera). Deterministic. */
  poseAt(stage, t) {
    const st = this.state(), d = st.place, b = this.product.slots.base.object, u = this.product.slots.product.object;
    if (!d || !b || !this.base0) return;
    this.product.root.position.set(...d.seat).sub(this.base0);           // the group is only translated
    const opened = stage > 1 || (stage === 1 && t >= OPEN_T);
    const landed = stage > 2 || (stage === 2 && t >= MOVE[1]);
    const hoseIn = stage > 2 ? 1 : stage === 2 ? smooth(clamp01((t - MOVE[1]) / 0.7)) : 0;
    const mid = st.mounting.id, adapted = new Set(d.adaptedParts);
    this.machine.traverse((o) => {
      if (o === this.machine || !o.name || o.userData.selOverlay) return;
      const [part, variant] = o.name.split('__');
      if (variant) o.visible = variant === mid && opened && (!part.startsWith('DEMO_Hose') || landed);
      else o.visible = !(adapted.has(part) && opened);
    });
    for (const m of this.hoseMeshes || []) {
      const fading = hoseIn < 1;
      if (m.material.transparent !== fading) { m.material.transparent = fading; m.material.depthWrite = !fading; m.material.needsUpdate = true; }
      m.material.opacity = hoseIn;
    }
    // opening marker: shown and pulsing while the location is identified, until the base covers it
    const c = new THREE.Vector3(...d.opening.centre), r = d.opening.diameterMm / 2000;
    this.ring.position.copy(c); this.ring.rotation.set(0, 0, 0);
    if (d.opening.surface === 'roof') { this.ring.rotation.x = -Math.PI / 2; this.ring.position.y += 0.004; }
    else { this.ring.rotation.y = Math.PI / 2; this.ring.position.x += d.opening.surface.startsWith('right') ? 0.004 : -0.004; }
    const ringOn = (stage === 1 && t >= OPEN_T) || (stage === 2 && t < MOVE[1]);
    const pulse = 0.5 + 0.5 * Math.sin((t - OPEN_T) * Math.PI * 1.6);
    this.ring.visible = ringOn;
    this.ring.scale.setScalar(r + 0.012 + (stage === 1 ? 0.025 * pulse : 0));
    this.ringMat.opacity = stage === 1 ? 0.55 + 0.4 * pulse : 0.9 * (1 - clamp01((t - MOVE[0]) / (MOVE[1] - MOVE[0])));
    // base and unit travel to their seats
    const o = this.offsets(), mv = (s) => (stage > s ? 1 : stage < s ? 0 : ease(clamp01((t - MOVE[0]) / (MOVE[1] - MOVE[0]))));
    b.visible = stage >= 2; b.position.copy(this.base0).add(o.base.to.clone().lerp(o.base.from, 1 - mv(2)));
    if (u) { u.visible = stage >= 3; u.position.copy(this.unit0).add(o.unit.to.clone().lerp(o.unit.from, 1 - mv(3))); }
    // hardware: the base's fixings in stage 3, the unit's in stage 4, seated from then on
    if (this.hw.built) this.hwState = this.hw.poseAt(stage, t);
    this.setMachineXray(this.xrayAt(stage, t));
    if (this.tags) {                                                   // hardware names pinned to the parts
      const want = this.hw.built && (stage === 2 || stage === 3) ? this.hw.tagsAt(stage, this.hwState) : [];
      for (const id of [...this.tags.items.keys()]) if (id.startsWith('hw:') && !want.some((w) => w.id === id)) this.tags.remove(id);
      for (const w of want) this.tags.set(w.id, { ...w, cls: 'tag-hw' });
    }
    this.product.root.updateMatrixWorld(true);
  }

  /**
   * Machine X-ray at (stage, t): roof-bolted bases — the whole "Mounting base" stage (in from 0.4 s, out over the first
   * 0.6 s of the next stage); other bases — while a tool works on a nut inside the machine (Fastening.js).
   */
  xrayAt(stage, t) {
    const m = this.store.view.selection.mounting, d = this.hwData && this.hwData.mounting === m ? this.hwData : null;
    const roof = !!d && d.operations.some((o) => o.xray && o.stage === 2);
    if (roof && stage === 2) return smooth(clamp01((t - 0.4) / 0.8));
    if (roof && stage === 3) return 1 - smooth(clamp01(t / 0.6));
    let k = 0;
    if (stage === 2 && this.hw.built) for (const st of Object.values(this.hw.jointStates || {})) if (st && st.xray) k = Math.max(k, st.xray);
    return k;
  }

  /**
   * The demonstration machine's panels are solid blocks (no inside): while a tool works on a nut inside the machine,
   * they are shown transparent (k 0 … 1). Own material copies; the originals come back at k = 0.
   */
  setMachineXray(k) {
    if (!this.machine || Math.abs((this.xrayK || 0) - k) < 1e-3) return;
    this.xrayK = k; if (!this.xrayMats) this.xrayMats = new Map();
    this.machine.traverse((m) => {
      if (!m.isMesh || m.userData.selOverlay) return;
      if (k <= 0) { const o = this.xrayMats.get(m); if (o) { m.material = o.orig; } return; }
      let e = this.xrayMats.get(m);
      if (!e) { e = { orig: m.material, x: m.material.clone() }; e.x.transparent = true; e.x.depthWrite = false; this.xrayMats.set(m, e); }
      if (m.material !== e.x) { if (m.material !== e.orig) e.orig = m.material; m.material = e.x; }
      e.x.opacity = (e.orig.transparent ? e.orig.opacity : 1) * (1 - 0.8 * k);
    });
  }

  /** Base / unit start and end offsets: from above (roof, floor) or from the wall side; exploded view on top. */
  offsets() {
    const d = this.state().place, wall = d && d.surface.startsWith('wall');
    const away = wall ? new THREE.Vector3(0.5, 0, 0) : new THREE.Vector3(0, 0.55, 0);
    const ex = this.exploded ? (wall ? [new THREE.Vector3(0.18, 0, 0), new THREE.Vector3(0.18, 0.45, 0)] : [new THREE.Vector3(0, 0.18, 0), new THREE.Vector3(0, 0.6, 0)]) : [new THREE.Vector3(), new THREE.Vector3()];
    return { base: { from: away.add(ex[0]), to: ex[0] }, unit: { from: new THREE.Vector3(0, 0.6, 0).add(ex[1]), to: ex[1] } };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // camera
  // ---------------------------------------------------------------------------------------------------------------

  cameraNow() { return { position: this.viewer.camera.position.clone(), target: this.viewer.controls.target.clone() }; }

  /** The view a stage settles on at time t (stages 1 and 5 drift slowly around the machine). */
  stagePose(stage, t) {
    const d = this.state().place; if (!d) return this.cameraNow();
    const side = d.opening.surface.startsWith('left') || d.surface === 'floor' ? -1 : 1;
    if (stage === 0 || stage === 4) {
      // isometric view (45° round, 35.26° down) of the machine — at stage 5 of machine, base and unit together — with
      // the machine centred across the view and the whole set framed (combined bounding box). The view drifts 10°
      // while the stage plays: it starts stage 1 and ends stage 5 exactly isometric.
      return this.isoPose(stage === 4, stage === 0 ? 10 * (t / this.durOf(0)) : -10 * (1 - t / this.durOf(4)));
    }
    const seat = new THREE.Vector3(...d.seat);
    const target = stage === 1 ? new THREE.Vector3(...d.opening.centre) : seat.clone().add(new THREE.Vector3(0, stage === 2 ? -0.1 : 0.42, 0));
    const where = stage === 1 ? d.opening.surface : d.surface;          // look at the surface from outside
    const dir = (where === 'roof' ? new THREE.Vector3(0.45, 0.75, 0.75)
      : where.startsWith('left') || where === 'floor' ? new THREE.Vector3(-0.8, 0.35, 0.85) : new THREE.Vector3(0.9, 0.3, 0.7)).normalize();
    const dist = (stage === 1 ? 2.0 : stage === 2 ? 2.6 : 3.3) * (this.exploded && stage > 1 ? 1.2 : 1);
    const pose = { position: target.clone().addScaledVector(dir, dist), target };
    if ((stage === 2 || stage === 3) && this.hw.built && !this.exploded) {   // the fastening: each bolt close up
      const hp = this.hw.cameraPose(stage, t, { clamp: (p) => this.clampCamera(p) });
      if (hp) {
        const w = smooth(clamp01((t - (this.hw.start(stage) - 0.4)) / 0.8));
        return { position: pose.position.clone().lerp(hp.position, w), target: pose.target.clone().lerp(hp.target, w) };
      }
    }
    return pose;
  }

  /**
   * The isometric view: from the front corner on the side the unit is fitted (45° round, 35.26° down; `yawDeg` turns it
   * about the vertical), aimed at the machine's centre across the view and at the middle of everything shown
   * vertically, at the distance that fits the machine — with `all`, also the base and the unit with its filters — in
   * the view (combined bounding box, perspective camera).
   */
  isoPose(all = true, yawDeg = 0) {
    const d = this.state().place, side = d && (d.opening.surface.startsWith('left') || d.surface === 'floor') ? -1 : 1;
    // boxes of what is drawn: hidden parts (the machine's other mounting variants), the hardware rows and the tools
    // are left out, so the view does not change when the fastening hardware is added
    const vbox = (o) => {
      const bx = new THREE.Box3(); o.updateMatrixWorld(true);
      o.traverse((m) => {
        if (!m.isMesh || m.userData.selOverlay || m.userData.hardware || m.userData.tool) return;
        for (let x = m; x; x = x.parent) if (!x.visible) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        bx.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));
      });
      return bx;
    };
    const mbox = vbox(this.machine), box = mbox.clone();
    if (all) for (const o of [this.product.slots.base.object, this.product.slots.product.object]) if (o && o.visible) box.union(vbox(o));
    const mc = mbox.getCenter(new THREE.Vector3()), target = new THREE.Vector3(mc.x, box.getCenter(new THREE.Vector3()).y, mc.z);
    const dir = new THREE.Vector3(side, 1, 1).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(yawDeg) * side);
    const dist = this.viewer.fitDistance(box, target, dir, 0.9);
    return { position: target.clone().addScaledVector(dir, dist), target, box };
  }

  /** Keep a camera position out of the machine: above its roof, or outside the wall the base hangs on. */
  clampCamera(p) {
    const d = this.state().place; if (!d || !this.machine) return p;
    if (!this.machineBox) {
      const enc = this.machine.getObjectByName('Main_Enclosure'); this.machineBox = new THREE.Box3().setFromObject(enc || this.machine);
    }
    const B = this.machineBox, q = p.clone(), m = 0.12;
    if (d.surface === 'floor') q.y = Math.max(q.y, 0.15);
    if (q.x > B.min.x - m && q.x < B.max.x + m && q.z > B.min.z - m && q.z < B.max.z + m && q.y < B.max.y + m) {
      if (d.surface.startsWith('wall')) q.x = d.surface === 'wall+x' ? Math.max(q.x, B.max.x + m) : Math.min(q.x, B.min.x - m);
      else q.y = Math.max(q.y, B.max.y + m);
    }
    return q;
  }

  /** Camera at (stage, t): from `from` (the previous view) to the stage's view in CAM_T seconds, then the stage's view. */
  cameraAt(stage, t, from) {
    const to = this.stagePose(stage, t);
    if (!from) return to;
    const k = smooth(clamp01(t / CAM_T));
    return { position: from.position.clone().lerp(to.position, k), target: from.target.clone().lerp(to.target, k) };
  }

  /** Where the previous stage ended (a played sequence continues from there, so it is the same every time). */
  endOf(stage) { return stage < 0 ? null : this.stagePose(stage, this.durOf(stage)); }

  setCamera({ position, target }) {
    const v = this.viewer; v.moveId = (v.moveId || 0) + 1;              // cancel an animated move in progress
    this.settingCamera = true; v.stopInertia();
    v.camera.position.copy(position); v.controls.target.copy(target); v.camera.lookAt(target);
    v.controls.update(); this.settingCamera = false; v.requestRender();
  }

  /** Back to the stage's view and let the camera follow the stages again (the Refocus button). */
  focus(animate = true) {
    this.autoCamera = true; this.moves++;
    if (this.playing) { this.blend = { pose: this.cameraNow(), start: performance.now() }; this.emit(); return; }
    this.viewer.moveTo(this.cameraAt(this.stage, this.t, this.from), animate);
    this.emit();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // playback
  // ---------------------------------------------------------------------------------------------------------------

  /** Go to a stage and play its animation (direct selection, previous / next). */
  go(i, { play = true } = {}) {
    this.stage = Math.max(0, Math.min(STAGES.length - 1, i));
    this.t = play ? 0 : this.durOf(this.stage); this.sequence = false; this.autoCamera = true; this.blend = null;
    this.from = this.cameraNow(); this.moves++;
    if (!play) { this.playing = false; this.apply({ camera: false }); this.viewer.moveTo(this.stagePose(this.stage, this.t), true); this.emit(); return Promise.resolve(); }
    this.apply(); this.resume();
    return this.done();
  }

  /** Play the whole installation from stage 1. */
  playAll() {
    this.stage = 0; this.t = 0; this.sequence = true; this.autoCamera = true; this.blend = null;
    this.from = this.cameraNow(); this.moves++;
    this.apply(); this.resume();
    return this.done();
  }

  replay() { return this.go(this.stage); }

  pause(notify = true) { this.playing = false; if (notify) this.emit(); }

  resume() {
    if (!this.active) return;
    if (this.t >= this.durOf(this.stage)) { this.t = 0; this.from = this.cameraNow(); }
    this.playing = true; this.emit();
    const id = (this.loopId = (this.loopId || 0) + 1);
    let last = performance.now();
    const tick = (now) => {
      if (id !== this.loopId || !this.playing || !this.active) return;
      this.advance(Math.min(0.1, (now - last) / 1000)); last = now;
      if (this.playing) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** Move the clock on by dt seconds (the live loop; tests can call it directly). */
  advance(dt) {
    this.t += dt;
    const dur = this.durOf(this.stage);
    if (this.t >= dur) {
      const wholeRun = this.sequence;                                    // played from stage 1 (Play), not one stage
      if (this.sequence && this.stage < STAGES.length - 1) {
        this.from = this.autoCamera ? this.endOf(this.stage) : null;
        this.stage += 1; this.t = Math.min(this.t - dur, 0.05);
      } else { this.t = dur; this.playing = false; this.sequence = false; }
      this.apply(); this.emit();
      if (!this.playing) {
        this.resolveDone();
        // the whole installation has been played to its end: the app goes on to the filtration demonstration
        if (wholeRun && this.stage === STAGES.length - 1 && this.onComplete) this.onComplete();
      }
      return;
    }
    this.apply();
    this.emitThrottled();
  }

  emitThrottled() { const now = performance.now(); if (!this.lastEmit || now - this.lastEmit > 100) { this.lastEmit = now; this.emit(); } }

  /** A promise for the end of the current playback (tests). */
  done() { if (!this.doneP) this.doneP = new Promise((r) => { this.doneR = r; }); return this.doneP; }
  resolveDone() { const r = this.doneR; this.doneP = null; this.doneR = null; if (r) r(); }

  setExploded(on) { this.exploded = on; this.apply({ camera: false }); if (this.autoCamera) this.focus(true); this.emit(); }

  /**
   * A configuration change while the view is open. A new mounting restarts the installation: stage 1 at time 0, no
   * fastener fitted, the tool put away, the previous base's hardware removed, the new base's hardware loaded, and the
   * CNC machine alone in the isometric view. A filter change keeps the stage and its time (the unit is the same).
   */
  async relayout() {
    if (!this.active) return;
    const m = this.store.view.selection.mounting, restart = this.shownMounting !== undefined && this.shownMounting !== m;
    this.shownMounting = m;
    this.capture(); this.playing = false; this.sequence = false; this.loopId = (this.loopId || 0) + 1; this.resolveDone();
    if (restart) {
      if (this.held) {                                               // the filtration shows the unit at work in this scene:
        this.clearHardware(); this.pendingRestart = true;            // it stays installed; the installation restarts when
        this.stage = STAGES.length - 1; this.t = this.durOf(this.stage);   // it is shown again
        this.apply({ camera: false }); this.emit(); this.prepareHardware(); return;
      }
      this.restart(); return;
    }
    const wasEnd = this.t >= this.durOf(this.stage) - 1e-6;
    this.apply({ camera: false });
    this.emit();
    await this.prepareHardware(); if (!this.active) return;
    if (wasEnd) this.t = this.durOf(this.stage);
    this.from = this.cameraNow(); this.apply({ camera: false });
    if (this.autoCamera) this.viewer.moveTo(this.stagePose(this.stage, this.t), true);
    this.emit();
  }

  /** The previous mounting's hardware off the scene (bolts, washers, nuts, tools, labels, machine x-ray). */
  clearHardware() {
    this.hw.dispose(); this.hwState = null; this.setMachineXray(0);
    if (this.tags) this.tags.clear('hw:');
  }

  /** The installation from the beginning: stage 1 at time 0, the CNC machine alone in the isometric view. */
  restart() {
    if (!this.active) return;
    this.pendingRestart = false; this.clearHardware();
    this.playing = false; this.sequence = false; this.loopId = (this.loopId || 0) + 1; this.resolveDone();
    this.stage = 0; this.t = 0; this.autoCamera = true; this.blend = null; this.restarts = (this.restarts || 0) + 1; this.process++;
    this.from = this.cameraNow(); this.apply({ camera: false });
    this.viewer.moveTo(this.stagePose(0, 0), true);
    this.emit();
    this.prepareHardware();
    if (this.onRestart) this.onRestart();                             // a new installation: the panel asks for the preparation
  }

  /** Where the unit's fixings are now (tests). */
  fixingsWorld() { return this.product.fixingsWorld(); }
}

/** Show a hardware item: frame it (the camera stops following the stages until Refocus). */
InstallationView.prototype.focusHardware = function focusHardware(id) {
  const box = this.hw.boxOf(id); if (!box) return false;
  this.autoCamera = false; this.blend = null;
  const v = this.viewer, c = box.getCenter(new THREE.Vector3());
  const dir = v.camera.position.clone().sub(v.controls.target).normalize();
  const dist = Math.max(0.3, v.fitDistance(box.expandByScalar(0.03), c, dir, 0.6));
  v.moveTo({ position: c.clone().addScaledVector(dir, dist), target: c }, true);
  this.emit(); return true;
};
