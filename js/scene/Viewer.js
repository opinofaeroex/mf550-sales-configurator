import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/**
 * The configurator's 3D view: renderer, studio lighting (room environment + one shadow-casting key light), a shadow
 * floor with the blue stage ring of the design reference, orbit / zoom / pan, camera reset. Renders on demand (a
 * change, a control move, a resize) — an idle page uses no GPU.
 */
export class Viewer {
  constructor(container) {
    this.container = container;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(r.domElement);
    r.domElement.setAttribute('aria-label', 'Mist-Fit 550 configuration, 3D view (drag to rotate, scroll to zoom, right-drag to pan)');

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.85;

    this.camera = new THREE.PerspectiveCamera(32, 1, 0.01, 60);
    this.controls = new OrbitControls(this.camera, r.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.09, minDistance: 0.6, maxDistance: 12, maxPolarAngle: Math.PI * 0.495 });
    this.controls.addEventListener('change', () => this.requestRender());

    const key = this.key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(2.2, 4.2, 2.8);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 12 });
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
    this.scene.add(key, key.target, new THREE.HemisphereLight(0xdde8ff, 0x0b1626, 0.35));

    // floor: shadow catcher + the stage ring (the design reference's glowing ellipse)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.38 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.name = 'floor';
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x2f8cff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 0.875, 128), ringMat);
    const glow = new THREE.Mesh(new THREE.RingGeometry(0.8, 0.95, 128), new THREE.MeshBasicMaterial({ color: 0x2f8cff, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false }));
    for (const m of [ring, glow]) { m.rotation.x = -Math.PI / 2; m.position.y = 0.001; m.name = 'stage-ring'; }
    this.stage = new THREE.Group(); this.stage.name = 'stage';
    this.stage.add(floor, ring, glow);
    this.scene.add(this.stage);

    this.content = new THREE.Group(); this.content.name = 'content';
    this.scene.add(this.content);

    this.home = { position: new THREE.Vector3(2.6, 1.55, 3.3), target: new THREE.Vector3(0, 0.4, 0) };
    this.frames = 0; this.needs = true;
    this.afterRender = new Set();                                  // overlays drawn over the canvas (selection label)
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(container);
    this.resize();
    this.resetCamera(false);
    const loop = () => { if (this.disposed) return; requestAnimationFrame(loop); if (this.xrActive || this.manual) return; if (this.controls.update() || this.needs) this.render(); };
    loop();
  }

  requestRender() { this.needs = true; }

  /** Stop and free an extra viewer (the video renderer). */
  dispose() {
    this.disposed = true; this.ro.disconnect(); this.controls.dispose();
    this.renderer.dispose(); this.renderer.forceContextLoss(); this.renderer.domElement.remove();
  }

  render() {
    this.needs = false;
    this.renderer.render(this.scene, this.camera);
    this.frames++;
    for (const fn of this.afterRender) fn();
  }

  /**
   * Distance from `target` along `dir` (unit) at which every corner of `box` is inside the view, with `margin`
   * (0.9 = 10 % free at the tightest edge). Uses the real box corners, not its bounding sphere, so a long machine
   * fills a wide view.
   */
  fitDistance(box, target, dir, margin = 0.9) {
    const cam = this.camera, up = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(up, dir).normalize(), camUp = new THREE.Vector3().crossVectors(dir, right).normalize();
    const tv = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * margin, th = tv * cam.aspect;
    let d = 0;
    for (let i = 0; i < 8; i++) {
      const c = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(target);
      const along = c.dot(dir);
      d = Math.max(d, along + Math.abs(c.dot(right)) / th, along + Math.abs(c.dot(camUp)) / tv);
    }
    return d;
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%'; this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  /**
   * Frame a bounding box (world). The default view looks at the product from the front-right, slightly above;
   * `keepDirection` keeps the direction the user is looking from (a mounting change) and only fits the distance.
   */
  frameBox(box, { animate = true, keepDirection = false } = {}) {
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const fov = THREE.MathUtils.degToRad(this.camera.fov), fitH = sphere.radius / Math.sin(fov / 2);
    const fitW = sphere.radius / Math.sin(Math.atan(Math.tan(fov / 2) * this.camera.aspect));
    const dist = Math.max(fitH, fitW) * 1.08;
    const dir = keepDirection ? this.camera.position.clone().sub(this.controls.target).normalize()
      : new THREE.Vector3(0.5, 0.34, 0.8).normalize();             // front (+Z) first, the right side in view
    if (dir.lengthSq() < 0.5) dir.set(0.5, 0.34, 0.8).normalize();
    const home = { position: sphere.center.clone().addScaledVector(dir, dist), target: sphere.center.clone() };
    if (!keepDirection) this.home = home;
    else this.home = { position: sphere.center.clone().addScaledVector(new THREE.Vector3(0.5, 0.34, 0.8).normalize(), dist), target: sphere.center.clone() };
    this.controls.maxDistance = Math.max(12, dist * 3);
    this.moveTo(home, animate);
  }

  /** Back to the default view (the Reset view button). */
  resetCamera(animate = true) { this.moveTo(this.home, animate); }

  /** Drop the orbit controls' leftover drag momentum (damping), so an app camera move lands exactly where it was sent. */
  stopInertia() { const c = this.controls, d = c.enableDamping; c.enableDamping = false; c.update(); c.enableDamping = d; }

  moveTo({ position, target }, animate = true) {
    this.moves = (this.moves || 0) + 1;                            // camera moves made by the app (tests)
    this.stopInertia();
    if (!animate) { this.camera.position.copy(position); this.controls.target.copy(target); this.controls.update(); this.requestRender(); return; }
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone(), start = performance.now(), dur = 650;
    const id = (this.moveId = (this.moveId || 0) + 1);
    const step = (now) => {
      if (id !== this.moveId) return;                              // a newer move took over
      const u = Math.min(1, (now - start) / dur), e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
      this.camera.position.lerpVectors(p0, position, e); this.controls.target.lerpVectors(t0, target, e); this.requestRender();
      if (u < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** The stage ring follows the footprint of what stands on it. */
  fitStage(box) {
    const s = box.getSize(new THREE.Vector3()), r = Math.max(0.35, Math.hypot(s.x, s.z) * 0.95);
    for (const m of this.stage.children) if (m.name === 'stage-ring') m.scale.setScalar(r / 0.87);
    const c = box.getCenter(new THREE.Vector3());
    this.stage.position.set(c.x, 0, c.z);
    const h = Math.max(1, s.y, Math.hypot(s.x, s.z)), sc = this.key.shadow.camera;
    sc.left = sc.bottom = -1.1 * h; sc.right = sc.top = 1.1 * h; sc.far = 12 * h; sc.updateProjectionMatrix();
    this.key.target.position.copy(c); this.key.position.set(c.x + 2.2 * h, c.y + 4.2 * h, c.z + 2.8 * h);
    this.requestRender();
  }
}
