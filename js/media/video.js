import * as THREE from 'three';
import { Muxer, ArrayBufferTarget } from '../../vendor/mp4-muxer/mp4-muxer.mjs';
import { Viewer } from '../scene/Viewer.js';
import { ProductScene } from '../scene/ProductScene.js';
import { InstallationView } from '../install/InstallationView.js';
import { ASSETS } from '../config/catalog.js';

/**
 * Configuration video (Phase 5): rendered in the browser, frame by frame, from the SAME scene code and CAD models as
 * the configurator — so it shows the selected configuration, never a generic product — and encoded to an MP4 file
 * with WebCodecs (H.264 where the browser has it, else VP9 / AV1) and mp4-muxer. No server, no external service.
 *
 * Deterministic: every frame is computed from its time (camera path, captions), not from the display's frame rate,
 * so the same configuration always gives the same video.
 */
const CODECS = [
  { codec: 'avc1.640028', mux: 'avc', label: 'H.264' }, { codec: 'avc1.4d0028', mux: 'avc', label: 'H.264' },
  { codec: 'vp09.00.40.08', mux: 'vp9', label: 'VP9' }, { codec: 'av01.0.08M.08', mux: 'av1', label: 'AV1' },
];

export function videoSupported() { return typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function'; }

export async function pickCodec(width, height, fps, bitrate) {
  if (!videoSupported()) return null;
  for (const c of CODECS) {
    const config = { codec: c.codec, width, height, bitrate, framerate: fps, latencyMode: 'quality' };
    try { const r = await VideoEncoder.isConfigSupported(config); if (r.supported) return { ...c, config: r.config }; } catch { /* next */ }
  }
  return null;
}

const smooth = (u) => u * u * (3 - 2 * u);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

/** The storyboard: scenes in seconds (scaled by `speed`), each with a caption. */
export function storyboard(view, { installation = true } = {}) {
  const carbonAsset = view.slots.carbon && ASSETS[view.slots.carbon.id];
  const carbonLine = view.selection.carbon ? (carbonAsset && carbonAsset.status === 'available' ? 'Included' : 'Included · 3D model to be supplied') : 'Not included';
  const s = [
    { id: 'title', dur: 3.5, kicker: 'AEROEX Technologies', title: 'Mist-Fit 550', sub: `Configuration ${view.key}` },
    { id: 'mounting', dur: 4.5, kicker: 'Mounting', title: view.labels.mountingLong, sub: `AEROEX kit ${view.labels.kits}` },
    { id: 'hepa', dur: 4.0, kicker: 'HEPA filter', title: view.labels.hepa.replace('HEPA ', ''), sub: 'Pleated HEPA element, shown inside the unit' },
    { id: 'carbon', dur: 3.0, kicker: 'Carbon Filter Unit', title: carbonLine, sub: '' },
    { id: 'complete', dur: 5.0, kicker: 'Your Mist-Fit 550', title: `${view.labels.mountingLong} · HEPA ${view.labels.hepa.replace('HEPA ', '')}`, sub: `Carbon filter: ${view.labels.carbon.toLowerCase()} · ${view.key}` },
  ];
  if (installation) s.push({ id: 'install', dur: 4.0, kicker: 'Installation', title: 'On a CNC lathe', sub: 'Demonstration machine and layout' });
  s.push({ id: 'end', dur: 2.5, kicker: '', title: 'AEROEX Technologies', sub: 'aeroex.com' });
  let t = 0; for (const x of s) { x.start = t; t += x.dur; x.end = t; }
  return { scenes: s, duration: t };
}

/**
 * Render the video. `library` = the app's AssetLibrary (models already loaded are reused); `view` = store.view.
 * Returns { blob, mime, codec, width, height, fps, frames, duration, bytes, filename }.
 */
export async function renderVideo({ library, view, width = 1280, height = 720, fps = 30, speed = 1, bitrate = 6e6, installation = true,
  onProgress = () => {}, signal, logoUrl = 'assets/brand/aeroex-symbol.png' }) {
  const codec = await pickCodec(width, height, fps, bitrate);
  if (!codec) throw new Error('This browser cannot encode video (WebCodecs). Use a current Chrome, Edge, Safari or Firefox.');
  const board = storyboard(view, { installation });
  const frames = Math.round(board.duration / speed * fps);

  // an off-screen viewer with its own product scene (shares the loaded models through the library)
  const box = document.createElement('div');
  Object.assign(box.style, { position: 'fixed', left: '-20000px', top: '0', width: `${width}px`, height: `${height}px` });
  document.body.append(box);
  const viewer = new Viewer(box); viewer.renderer.setPixelRatio(1); viewer.resize();
  viewer.scene.background = new THREE.Color(0x0b1a30);
  const product = new ProductScene(viewer, library);
  const inst = installation ? new InstallationView({ viewer, product, library, store: { view, subscribe: () => () => {} } }) : null;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  const logo = whiten(await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = logoUrl; }));

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: codec.mux, width, height, frameRate: fps }, fastStart: 'in-memory' });
  let encErr = null;
  const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { encErr = e; } });
  encoder.configure(codec.config);
  try {
    await product.apply(view);
    const productBox = new THREE.Box3().setFromObject(product.root);
    const sphere = productBox.getBoundingSphere(new THREE.Sphere()), R = sphere.radius;
    const base = product.slots.base.object ? new THREE.Box3().setFromObject(product.slots.base.object) : productBox;
    const unit = new THREE.Box3().setFromObject(product.slots.product.object);
    const fov = THREE.MathUtils.degToRad(viewer.camera.fov);
    const fit = (r) => (r / Math.sin(fov / 2)) * 1.05;
    let installedBox = null;

    for (let f = 0; f < frames; f++) {
      if (signal && signal.aborted) throw new DOMException('Video cancelled', 'AbortError');
      if (encErr) throw encErr;
      const t = (f / fps) * speed, sc = board.scenes.find((x) => t < x.end) || board.scenes[board.scenes.length - 1];
      const u = clamp01((t - sc.start) / sc.dur);
      // ---- scene state + camera --------------------------------------------------------------------------------
      let target3 = sphere.center.clone(), dist = fit(R), az = 0.5 + 0.35 * t / board.duration * Math.PI, el = 0.32;
      if (sc.id === 'install' && inst) {
        if (!inst.active) { await inst.enter(); inst.machine.updateMatrixWorld(true); installedBox = new THREE.Box3().setFromObject(inst.machine).expandByObject(product.root); }
        const s2 = installedBox.getBoundingSphere(new THREE.Sphere()); target3 = s2.center; dist = fit(s2.radius) * 0.9; az = 0.35 + 0.25 * smooth(u); el = 0.38;
      } else {
        if (inst && inst.active) inst.exit();
        product.setFilterView(sc.id === 'hepa');
        if (sc.id === 'mounting') { const c = base.getCenter(new THREE.Vector3()); target3 = sphere.center.clone().lerp(c, smooth(Math.min(1, u * 2))); dist = fit(R) * (1 - 0.35 * smooth(Math.min(1, u * 2))); el = 0.22; }
        if (sc.id === 'hepa') { const c = unit.getCenter(new THREE.Vector3()); c.y = unit.max.y - 0.15; target3 = c; dist = fit(0.42); el = 0.55; }
        if (sc.id === 'end') { dist = fit(R) * 1.15; }
      }
      const cam = viewer.camera;
      cam.position.set(target3.x + dist * Math.sin(az) * Math.cos(el), target3.y + dist * Math.sin(el), target3.z + dist * Math.cos(az) * Math.cos(el));
      viewer.controls.target.copy(target3); cam.lookAt(target3); cam.updateMatrixWorld();
      viewer.fitStage(inst && inst.active ? installedBox : productBox);
      if (inst && inst.active) for (const r of viewer.stage.children) if (r.name === 'stage-ring') r.visible = false;
      viewer.render();
      // ---- 2D composite: frame + captions + branding ------------------------------------------------------------
      ctx.drawImage(viewer.renderer.domElement, 0, 0, width, height);
      drawCaption(ctx, sc, u, width, height, logo);
      const frame = new VideoFrame(canvas, { timestamp: Math.round((f / fps) * 1e6), duration: Math.round(1e6 / fps) });
      encoder.encode(frame, { keyFrame: f % (fps * 2) === 0 }); frame.close();
      if (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 0));
      if (f % 4 === 0) { onProgress((f + 1) / frames); await new Promise((r) => setTimeout(r, 0)); }
    }
    await encoder.flush(); muxer.finalize();
    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    onProgress(1);
    return { blob, mime: 'video/mp4', codec: codec.label, codecString: codec.codec, width, height, fps, frames, duration: frames / fps, bytes: blob.size,
      filename: `AEROEX_Mist-Fit-550_${view.key}.mp4` };
  } finally {
    try { if (encoder.state !== 'closed') encoder.close(); } catch { /* closed */ }
    viewer.dispose(); box.remove();
  }
}

/** The AEROEX symbol in white (it is drawn on the dark video). */
function whiten(img) {
  if (!img) return null;
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  return c;
}

/** Captions: kicker + title + sub, fading in and out; logo bottom-right; a branded end card. */
function drawCaption(ctx, sc, u, W, H, logo) {
  const k = H / 720, a = Math.min(smooth(clamp01(u * 5)), smooth(clamp01((1 - u) * 6)));
  ctx.save();
  if (sc.id === 'end' || sc.id === 'title') {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, `rgba(5,11,22,${sc.id === 'end' ? 0.78 * a : 0})`); g.addColorStop(1, `rgba(5,11,22,${sc.id === 'end' ? 0.92 * a : 0.55 * a})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  const x = 64 * k, y = sc.id === 'end' ? H / 2 - 30 * k : H - 150 * k;
  if (sc.id !== 'end') { ctx.fillStyle = `rgba(5,12,26,${0.62 * a})`; ctx.fillRect(x - 20 * k, y - 46 * k, Math.max(520 * k, measure(ctx, sc, k) + 40 * k), 136 * k); ctx.fillStyle = `rgba(47,140,255,${a})`; ctx.fillRect(x - 20 * k, y - 46 * k, 5 * k, 136 * k); }
  ctx.globalAlpha = a; ctx.textBaseline = 'alphabetic';
  if (sc.id === 'end' && logo) { const h = 120 * k; ctx.drawImage(logo, W / 2 - (logo.width / logo.height) * h / 2, y - 170 * k, (logo.width / logo.height) * h, h); }
  ctx.textAlign = sc.id === 'end' ? 'center' : 'left';
  const cx = sc.id === 'end' ? W / 2 : x;
  ctx.fillStyle = '#5aa6ff'; ctx.font = `700 ${18 * k}px "Segoe UI", Roboto, Arial, sans-serif`; if (sc.kicker) ctx.fillText(sc.kicker.toUpperCase(), cx, y - 14 * k);
  ctx.fillStyle = '#ffffff'; ctx.font = `700 ${40 * k}px "Segoe UI", Roboto, Arial, sans-serif`; ctx.fillText(sc.title, cx, y + 30 * k);
  ctx.fillStyle = '#c3cfe0'; ctx.font = `500 ${21 * k}px "Segoe UI", Roboto, Arial, sans-serif`; if (sc.sub) ctx.fillText(sc.sub, cx, y + 66 * k);
  ctx.globalAlpha = 1;
  if (sc.id !== 'end' && logo) { const h = 46 * k; ctx.globalAlpha = 0.9; ctx.drawImage(logo, W - 40 * k - (logo.width / logo.height) * h, 30 * k, (logo.width / logo.height) * h, h); ctx.globalAlpha = 1; ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = `700 ${16 * k}px "Segoe UI", Roboto, Arial, sans-serif`; ctx.fillText('AEROEX', W - 40 * k, 30 * k + h + 22 * k); }
  ctx.restore();
}
function measure(ctx, sc, k) {
  ctx.save(); ctx.font = `700 ${40 * k}px "Segoe UI", Roboto, Arial, sans-serif`; const a = ctx.measureText(sc.title).width;
  ctx.font = `500 ${21 * k}px "Segoe UI", Roboto, Arial, sans-serif`; const b = ctx.measureText(sc.sub || '').width; ctx.restore(); return Math.max(a, b);
}
